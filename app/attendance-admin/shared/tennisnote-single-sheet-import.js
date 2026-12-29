(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.TennisNoteSingleSheetImport = api;
})(typeof globalThis === "object" ? globalThis : this, function () {
  "use strict";

  // Preview only: no database, storage, network, payment or apply dependency.
  const VERSION = "single-sheet-preview/1";
  const SHEET = "회원등록";
  const HEADERS = Object.freeze(["회원명", "연락처", "코치", "회원권", "시작일", "총횟수", "사용횟수", "요일1", "시간1", "요일2", "시간2", "요일3", "시간3", "그룹코드"]);
  const TEMPLATE_FILE_NAME = "tennis-note-member-ticket-schedule-import.xlsx";
  const PRODUCT_SHEET = "상품목록", PRODUCT_NAME = "TN_ProductOptions", PRODUCT_LIMIT = 500;
  const COACH_NAME = "TN_CoachOptions";
  const DAY_NAME = "TN_DayOptions", TIME_NAME = "TN_TimeOptions";
  const LIMITS = Object.freeze({ rows: 500, physicalRows: 5001, bytes: 5 * 1024 * 1024, cells: 70014, sessions: 1000, horizonDays: 1096 });
  const DAY = 86400000;
  const DAYS = ["일", "월", "화", "수", "목", "금", "토"];
  const TIMES = Array.from({ length: 144 }, (_, i) => `${String(Math.floor(i / 6)).padStart(2, "0")}:${String(i % 6 * 10).padStart(2, "0")}`);
  const parsedState = new WeakMap();
  const previewState = new WeakMap();
  const text = value => String(value ?? "").normalize("NFC").trim();
  const canonical = value => JSON.stringify(value, function (_key, item) {
    return item && typeof item === "object" && !Array.isArray(item)
      ? Object.fromEntries(Object.keys(item).sort().map(key => [key, item[key]])) : item;
  });
  const clone = value => JSON.parse(JSON.stringify(value));
  const frozen = value => {
    if (value && typeof value === "object" && !Object.isFrozen(value)) {
      Object.values(value).forEach(frozen);
      Object.freeze(value);
    }
    return value;
  };
  async function hash(value) {
    const bytes = typeof value === "string" ? new TextEncoder().encode(value) : value;
    const digest = await globalThis.crypto.subtle.digest("SHA-256", bytes);
    return Array.from(new Uint8Array(digest), n => n.toString(16).padStart(2, "0")).join("");
  }
  function fail(code) { throw new Error(code); }
  function date(value, epoch1904 = false) {
    if (typeof value === "number") {
      if (!Number.isInteger(value) || value < (epoch1904 ? 0 : 61) || value > 2958465) return null;
      value = new Date(Date.UTC(epoch1904 ? 1904 : 1899, epoch1904 ? 0 : 11, epoch1904 ? 1 : 30) + value * DAY).toISOString().slice(0, 10);
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(text(value))) return null;
    const result = Date.parse(`${text(value)}T00:00:00Z`);
    return Number.isFinite(result) && new Date(result).toISOString().slice(0, 10) === text(value) ? text(value) : null;
  }
  function time(value) {
    if (typeof value === "number") {
      if (value < 0 || value >= 1 || Math.abs(value * 1440 - Math.round(value * 1440)) > 0.000001) return null;
      const minutes = Math.round(value * 1440);
      value = `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
    }
    return /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(text(value)) ? text(value) : null;
  }
  const minutes = value => Number(value.slice(0, 2)) * 60 + Number(value.slice(3));
  function phone(value) {
    if (typeof value !== "string" || !/^(?:\+82|0)[\d -]+$/.test(text(value))) return null;
    const normalized = text(value).replace(/[ -]/g, "").replace(/^\+82/, "0");
    return /^0\d{8,10}$/.test(normalized) ? normalized : null;
  }
  function count(value) {
    if (!/^\d+$/.test(text(value))) return null;
    const n = Number(value);
    return Number.isSafeInteger(n) && n <= LIMITS.sessions ? n : null;
  }
  const unsafeCell = cell => cell && (cell.f != null || cell.F != null || cell.l != null || cell.t === "e");
  const occupied = cell => Boolean(cell && (unsafeCell(cell) || text(cell.v) !== ""));
  function productNames(snapshot) {
    if (!snapshot || snapshot.complete !== true || typeof snapshot.branchId !== "string" || !snapshot.branchId || !Array.isArray(snapshot.products) || !snapshot.products.length || snapshot.products.length > PRODUCT_LIMIT) fail("TEMPLATE_PRODUCTS_REQUIRED");
    const names = [], ids = new Set();
    for (const p of snapshot.products) {
      if (!p || p.branch_id !== snapshot.branchId || p.is_active !== true || typeof p.id !== "string" || !p.id || ids.has(p.id)) fail("TEMPLATE_PRODUCTS_INVALID");
      const name = typeof p.name === "string" ? text(p.name) : "";
      if (!name || name.length > 160 || /[\p{Cc}\p{Cf}<>]/u.test(name) || /^[=+@]/.test(name)) fail("TEMPLATE_PRODUCTS_INVALID");
      if (names.includes(name)) fail("TEMPLATE_PRODUCTS_AMBIGUOUS");
      ids.add(p.id); names.push(name);
    }
    return names;
  }
  function coachNames(snapshot) {
    if (!snapshot?.complete || !snapshot.branchId || !Array.isArray(snapshot.coaches) || !snapshot.coaches.length || snapshot.coaches.length > PRODUCT_LIMIT) fail("TEMPLATE_COACHES_REQUIRED");
    const names = [], ids = new Set();
    for (const c of snapshot.coaches) {
      if (!c || c.branch_id !== snapshot.branchId || c.status !== "approved" || c.employment_status !== "active" || c.archived_at != null || c.deleted_at != null || typeof c.id !== "string" || !c.id || ids.has(c.id)) fail("TEMPLATE_COACHES_INVALID");
      const name = typeof c.display_name === "string" ? text(c.display_name) : "";
      if (!name || name.length > 160 || /[\p{Cc}\p{Cf}<>]/u.test(name) || /^[=+@]/.test(name)) fail("TEMPLATE_COACHES_INVALID");
      if (names.includes(name)) fail("TEMPLATE_COACHES_AMBIGUOUS");
      ids.add(c.id); names.push(name);
    }
    return names;
  }
  function buildTemplateWorkbook(xlsx, snapshot) {
    if (typeof xlsx?.utils?.book_new !== "function" || typeof xlsx?.utils?.aoa_to_sheet !== "function" || typeof xlsx?.utils?.book_append_sheet !== "function") fail("XLSX_WRITER_REQUIRED");
    const workbook = xlsx.utils.book_new();
    const sheet = xlsx.utils.aoa_to_sheet([HEADERS]);
    // Preserve leading zeroes and the text type of HH:mm dropdown options.
    // Automatic formatting can coerce a selected time into a numeric serial,
    // which fails strict validation against the text-valued time catalog.
    for (let row = 2; row <= LIMITS.rows + 1; row += 1) {
      for (const column of ["B", "I", "K", "M"]) sheet[`${column}${row}`] = { t: "s", v: "", z: "@" };
    }
    sheet["!ref"] = `A1:N${LIMITS.rows + 1}`;
    sheet["!cols"] = HEADERS.map((header, index) => ({ wch: index === 1 ? 18 : index === 3 ? 22 : index === 13 ? 18 : header.includes("시간") || header.includes("요일") ? 10 : 14 }));
    xlsx.utils.book_append_sheet(workbook, sheet, SHEET);
    if (snapshot !== undefined) {
      const names = productNames(snapshot);
      const coaches = snapshot.coaches === undefined ? null : coachNames(snapshot);
      const catalogRows = coaches ? [["회원권", "코치", "요일", "시간"], ...Array.from({ length: Math.max(names.length, coaches.length, TIMES.length) }, (_, i) => [names[i] ?? null, coaches[i] ?? null, DAYS[i] ?? null, TIMES[i] ?? null])] : [["회원권"], ...names.map(name => [name])];
      const catalog = xlsx.utils.aoa_to_sheet(catalogRows);
      catalog["!cols"] = coaches ? [{ wch: 48 }, { wch: 24 }, { wch: 10 }, { wch: 12 }] : [{ wch: 48 }];
      xlsx.utils.book_append_sheet(workbook, catalog, PRODUCT_SHEET);
      workbook.Workbook = { Names: [{ Name: PRODUCT_NAME, Ref: `'${PRODUCT_SHEET}'!$A$2:$A$${names.length + 1}` }] };
      if (coaches) workbook.Workbook.Names.push({ Name: COACH_NAME, Ref: `'${PRODUCT_SHEET}'!$B$2:$B$${coaches.length + 1}` });
      if (coaches) workbook.Workbook.Names.push({ Name: DAY_NAME, Ref: `'${PRODUCT_SHEET}'!$C$2:$C$8` }, { Name: TIME_NAME, Ref: `'${PRODUCT_SHEET}'!$D$2:$D$145` });
    }
    return workbook;
  }
  // SheetJS CE does not write data validation. Patch only our freshly generated
  // worksheet's ZIP entry; never rewrite a user's upload or trust ignored XML.
  // Only for a newly generated, already checked, branch-specific blank template.
  // Never called by the upload path. Formulas refer to catalog cells, not user strings.
  function groupAuthoringCopy(xlsx, blank, snapshot) {
    const names = productNames(snapshot);
    const flags = snapshot.products.map(p => {
      if (!Object.prototype.hasOwnProperty.call(p,"group_size")) fail("TEMPLATE_PRODUCTS_INVALID");
      return p.group_size === 2 && ["regular", "group"].includes(p.product_kind) ? "1" : "0";
    }).join("");
    if (!flags.includes("1")) return blank;
    const mask = flags.match(/.{1,180}/g).map(v => '"' + v + '"').join("&");
    const catalogue = "'" + PRODUCT_SHEET + "'!$A$2:$A$" + (names.length + 1);
    const x = s => s.replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;");
    const key = i => '"TN2-"&TEXT(' + i + ',"000")';
    const phone = i => 'SUBSTITUTE(SUBSTITUTE(TRIM(B'+i+'),"-","")," ","")';
    function pair(i,j) {
      const cells = ["C","D","E","F","G","H","I","J","K","L","M"].map(c =>
        ["C","D"].includes(c) ? "EXACT("+c+i+","+c+j+")" : c+i+"="+c+j);
      return 'AND(A'+j+'<>"",ISTEXT(B'+j+'),B'+j+'<>"",'+phone(i)+'<>'+phone(j)+','+cells.join(",")+')';
    }
    const rowLast = LIMITS.rows + 1;
    const archive = xlsx.CFB.read(blank,{type:"array"});
    const path = "Root Entry/xl/worksheets/sheet1.xml";
    const original = xlsx.CFB.find(archive,path);
    if (!original) fail("TEMPLATE_STRUCTURE_INVALID");
    const source = new TextDecoder("utf-8",{fatal:true}).decode(original.content);
    let count = 0;
    const after = source.replace(/<row\b([^>]*\br="(\d+)"[^>]*)>([\s\S]*?)<\/row>/g,(row,attrs,r,body) => {
      const i=Number(r);
      if (i===1) return row;
      if (i!==count+2 || i>rowLast || /<c\b[^>]*\br="N\d+"/.test(body)) fail("TEMPLATE_STRUCTURE_INVALID");
      count++;
      // EXACT is literal and case-sensitive. Position 1 is a permanent zero for an unknown product.
      const allowed='MID("0"&'+mask+',1+SUMPRODUCT(--EXACT(D'+i+','+catalogue+'),ROW('+catalogue+')-1),1)="1"';
      let choice=i===rowLast?'""':'IF('+pair(i,i+1)+','+key(i)+',"")';
      if(i>2) choice='IF(AND(N'+(i-1)+'=('+key(i-1)+'),'+pair(i,i-1)+'),N'+(i-1)+','+choice+')';
      const f='IF(OR(A'+i+'="",B'+i+'="",NOT(ISTEXT(B'+i+')),C'+i+'="",D'+i+'="",E'+i+'="",F'+i+'="",NOT('+allowed+')),"",'+choice+')';
      return row.slice(0,-6)+'<c r="N'+i+'" t="str"><f>'+x(f)+'</f><v></v></c></row>';
    });
    if (count!==LIMITS.rows) fail("TEMPLATE_STRUCTURE_INVALID");
    xlsx.CFB.utils.cfb_add(archive,path,new TextEncoder().encode(after));
    return new Uint8Array(xlsx.CFB.write(archive,{type:"array",fileType:"zip",compression:false}));
  }

  function buildProductTemplateBytes(xlsx, snapshot) {
    productNames(snapshot);
    const workbook = buildTemplateWorkbook(xlsx, snapshot);
    if (!xlsx.CFB?.read || !xlsx.CFB?.write || !xlsx.CFB?.utils?.cfb_add) fail("XLSX_WRITER_REQUIRED");
    const archive = xlsx.CFB.read(new Uint8Array(xlsx.write(workbook, { type: "array", bookType: "xlsx", compression: false })), { type: "array" });
    const entry = xlsx.CFB.find(archive, "Root Entry/xl/worksheets/sheet1.xml");
    if (!entry) fail("TEMPLATE_STRUCTURE_INVALID");
    const source = new TextDecoder("utf-8", { fatal: true }).decode(entry.content);
    if (!source.endsWith("</worksheet>") || source.split("</sheetData>").length !== 2 || /dataValidation/.test(source)) fail("TEMPLATE_STRUCTURE_INVALID");
    const coachValidation = snapshot.coaches === undefined ? "" : `<dataValidation type="list" allowBlank="1" showErrorMessage="1" errorStyle="stop" sqref="C2:C501"><formula1>${COACH_NAME}</formula1></dataValidation>`;
    const scheduleValidation = coachValidation ? `<dataValidation type="list" allowBlank="1" showErrorMessage="1" errorStyle="stop" sqref="H2:H501 J2:J501 L2:L501"><formula1>${DAY_NAME}</formula1></dataValidation><dataValidation type="list" allowBlank="1" showErrorMessage="1" errorStyle="stop" sqref="I2:I501 K2:K501 M2:M501"><formula1>${TIME_NAME}</formula1></dataValidation>` : "";
    const validation = `<dataValidations count="${coachValidation ? 4 : 1}"><dataValidation type="list" allowBlank="1" showErrorMessage="1" errorStyle="stop" sqref="D2:D501"><formula1>${PRODUCT_NAME}</formula1></dataValidation>${coachValidation}${scheduleValidation}</dataValidations>`;
    // OOXML order: validation precedes ignoredErrors/page options, not last.
    xlsx.CFB.utils.cfb_add(archive, "Root Entry/xl/worksheets/sheet1.xml", new TextEncoder().encode(source.replace("</sheetData>", "</sheetData>" + validation)));
    return new Uint8Array(xlsx.CFB.write(archive, { type: "array", fileType: "zip", compression: false }));
  }
  function xmlText(workbook, path) {
    const value = workbook.files?.[path]?.content;
    if (value == null) fail("PRODUCT_CATALOG_UNSAFE");
    const xml = typeof value === "string" ? value : new TextDecoder("utf-8", { fatal: true }).decode(value);
    if (/<!DOCTYPE|<!ENTITY|<!\[CDATA\[/i.test(xml)) fail("PRODUCT_CATALOG_UNSAFE");
    return xml;
  }
  function xmlAttrs(source) {
    const attrs = Object.create(null);
    const rest = source.replace(/([\w:.-]+)\s*=\s*(["'])(.*?)\2/gs, (_m, key, _q, value) => {
      if (key in attrs || /[<&]/.test(value)) fail("PRODUCT_CATALOG_UNSAFE");
      attrs[key] = value; return "";
    });
    if (rest.trim()) fail("PRODUCT_CATALOG_UNSAFE");
    return attrs;
  }
  // Canonicalize only verified package namespaces, never the uploaded bytes.
  // Both default SpreadsheetML and artifact_tool's exact x: spelling are valid.
  // Extra declarations emitted by Google are inert only while unused.
  // Prefixed content/attributes still require an explicit rule below.
  const OFFICE_DECLARATIONS = new Set([
    "http://schemas.microsoft.com/office/excel/2006/main",
    "http://schemas.microsoft.com/office/mac/excel/2008/main",
    "http://schemas.microsoft.com/office/spreadsheetml/2009/9/ac",
    "http://schemas.microsoft.com/office/spreadsheetml/2009/9/main",
    "http://schemas.microsoft.com/office/spreadsheetml/2010/11/main",
    "http://schemas.openxmlformats.org/markup-compatibility/2006",
    "urn:schemas-microsoft-com:mac:vml"
  ]);
  const GOOGLE_DATA_NS = "http://customooxmlschemas.google.com/";
  function packageXml(xml, rootName, namespace) {
    const relationshipNS = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
    const stack = []; let roots = 0, prefix = null; const declarations = new Map();
    const body = xml.replace(/^\s*<\?xml\s+[^?]*\?>/, "");
    if (/<[!?]/.test(body)) fail("PRODUCT_CATALOG_UNSAFE");
    const canonical = body.replace(/<([^<>]*)>/g, (_tag, content) => {
      const closing = content.startsWith("/"), selfClosing = /\/\s*$/.test(content);
      const match = /^(\/?)([A-Za-z_][\w.-]*(?::[A-Za-z_][\w.-]*)?)([\s\S]*)$/.exec(content);
      if (!match || (closing && (selfClosing || match[3].trim()))) fail("PRODUCT_CATALOG_UNSAFE");
      const qname = match[2], parts = qname.split(":"), local = parts.pop(), usedPrefix = parts.join(":");
      if (closing) {
        if (stack.pop()?.qname !== qname) fail("PRODUCT_CATALOG_UNSAFE");
        return `</${local}>`;
      }
      const attrs = xmlAttrs(match[3].replace(/\/\s*$/, ""));
      const root = stack.length === 0;
      if (root) {
        if (++roots !== 1 || local !== rootName || !["", "x"].includes(usedPrefix)) fail("PRODUCT_CATALOG_UNSAFE");
        prefix = usedPrefix;
        if (attrs[prefix ? "xmlns:x" : "xmlns"] !== namespace) fail("PRODUCT_CATALOG_UNSAFE");
      }
      const googleLeaf = rootName === "workbook" && local === "sheetsCustomData"
        && (declarations.get(usedPrefix) === GOOGLE_DATA_NS || attrs[`xmlns:${usedPrefix}`] === GOOGLE_DATA_NS) && selfClosing
        && stack.length === 3 && stack[0].qname === `${prefix ? prefix + ":" : ""}workbook`
        && stack[1].local === "extLst" && stack[2].local === "ext"
        && stack[2].attrs.uri === "GoogleSheetsCustomDataVersion2"
        && Object.keys(attrs).every(k => ["r:id", "roundtripDataChecksum", `xmlns:${usedPrefix}`].includes(k)) && /^rId[0-9]+$/.test(attrs["r:id"] || "")
        && /^[A-Za-z0-9+/]{43}=$/.test(attrs.roundtripDataChecksum || "");
      if (usedPrefix !== prefix && !googleLeaf) fail("PRODUCT_CATALOG_UNSAFE");
      let rBound = stack[stack.length - 1]?.rBound || false;
      for (const [key, value] of Object.entries(attrs)) {
        if (key === "xmlns:r") {
          if (value !== relationshipNS) fail("PRODUCT_CATALOG_UNSAFE");
          rBound = true;
        } else if (key === "xmlns" || key.startsWith("xmlns:")) {
          if (root && key === (prefix ? "xmlns:x" : "xmlns") && value === namespace) continue;
          if (googleLeaf && key === `xmlns:${usedPrefix}` && value === GOOGLE_DATA_NS) continue;
          if (!root || !key.startsWith("xmlns:") || key === "xmlns:x" || key === "xmlns:r"
            || (!OFFICE_DECLARATIONS.has(value) && !(rootName === "workbook" && value === GOOGLE_DATA_NS))) fail("PRODUCT_CATALOG_UNSAFE");
          declarations.set(key.slice(6), value);
        } else if (key.includes(":") && key !== "r:id") fail("PRODUCT_CATALOG_UNSAFE");
      }
      if ("r:id" in attrs && !rBound) fail("PRODUCT_CATALOG_UNSAFE");
      if (!selfClosing) stack.push({ qname, local, attrs, rBound });
      const attributes = Object.entries(attrs).filter(([k]) => k !== "xmlns" && !k.startsWith("xmlns:")).map(([k, v]) => ` ${k}="${v.replace(/"/g, "&quot;")}"`).join("");
      return `<${local}${attributes}${selfClosing ? "/" : ""}>`;
    });
    if (roots !== 1 || stack.length || /<[^>]*$/.test(canonical)) fail("PRODUCT_CATALOG_UNSAFE");
    return canonical;
  }
  function verifiedDrawingView(workbook, path, xml, claimed) {
    const drawings = [...xml.matchAll(/<drawing\s+([^<>]*?)\/\s*>/g)];
    if (!drawings.length) return xml;
    if (drawings.length !== 1) fail("PRODUCT_CATALOG_UNSAFE");
    const attrs = xmlAttrs(drawings[0][1]);
    if (Object.keys(attrs).length !== 1 || !/^rId[0-9]+$/.test(attrs["r:id"] || "")) fail("PRODUCT_CATALOG_UNSAFE");
    const relPath = path.replace(/([^/]+)$/, "_rels/$1.rels");
    const relXml = packageXml(xmlText(workbook, relPath), "Relationships", "http://schemas.openxmlformats.org/package/2006/relationships");
    const relations = [...relXml.matchAll(/<Relationship\s+([^<>]*?)\/?\s*>/g)].map(m => xmlAttrs(m[1]));
    if (relations.length !== 1) fail("PRODUCT_CATALOG_UNSAFE");
    const rel = relations[0];
    if (Object.keys(rel).length !== 3 || rel.Id !== attrs["r:id"] || rel.Type !== "http://schemas.openxmlformats.org/officeDocument/2006/relationships/drawing"
      || !/^\.\.\/drawings\/drawing[1-9][0-9]*\.xml$/.test(rel.Target)) fail("PRODUCT_CATALOG_UNSAFE");
    const target = `xl/${rel.Target.slice(3)}`;
    if (claimed.has(target)) fail("PRODUCT_CATALOG_UNSAFE");
    const raw = xmlText(workbook, target).replace(/^\s*<\?xml\s+[^?]*\?>/, "").trim();
    const match = /^<((?:[A-Za-z_][\w.-]*:)?wsDr)\s+([^<>]*?)\/\s*>$/.exec(raw);
    if (!match) fail("PRODUCT_CATALOG_UNSAFE");
    const drawingAttrs = xmlAttrs(match[2]);
    const drawingNS = "http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing";
    const drawingPrefix = match[1].includes(":") ? match[1].split(":")[0] : "";
    const allowed = new Set([drawingNS,
      "http://schemas.openxmlformats.org/drawingml/2006/main",
      "http://schemas.openxmlformats.org/drawingml/2006/chart",
      "http://schemas.openxmlformats.org/drawingml/2006/diagram",
      "http://schemas.openxmlformats.org/officeDocument/2006/relationships",
      "http://schemas.openxmlformats.org/markup-compatibility/2006",
      "http://schemas.microsoft.com/office/drawing/2010/slicer",
      "http://schemas.microsoft.com/office/drawing/2012/slicer",
      "http://schemas.microsoft.com/office/drawing/2014/chartex",
      "http://schemas.microsoft.com/office/drawing/2015/9/8/chartex"]);
    if (drawingAttrs[drawingPrefix ? `xmlns:${drawingPrefix}` : "xmlns"] !== drawingNS
      || Object.entries(drawingAttrs).some(([key, value]) => !(key === "xmlns" || key.startsWith("xmlns:")) || !allowed.has(value))) fail("PRODUCT_CATALOG_UNSAFE");
    claimed.add(target);
    return xml.replace(drawings[0][0], "");
  }
  function validationRangeSafe(actual, expected, sheet) {
    if (typeof actual !== "string") return false;
    const wanted = expected.split(" ").map(r => r[0]);
    const ranges = actual.trim().split(/\s+/);
    if (ranges.length !== wanted.length) return false;
    const seen = new Set();
    for (const range of ranges) {
      const m = /^([A-N])2:([A-N])(496|500|501)$/.exec(range);
      if (!m || m[1] !== m[2] || !wanted.includes(m[1]) || seen.has(m[1])) return false;
      if (m[3] !== "501" && Object.keys(sheet).some(k => /^[A-N][1-9]\d*$/.test(k) && Number(k.slice(1)) > Number(m[3]) && occupied(sheet[k]))) return false;
      seen.add(m[1]);
    }
    return true;
  }
  function catalogSafe(workbook) {
    try {
      const catalog = workbook.Sheets[PRODUCT_SHEET];
      if (!catalog || catalog["!merges"]?.length || catalog["!rows"]?.some(r => r?.hidden) || catalog["!cols"]?.some(c => c?.hidden)) return false;
      const cells = Object.keys(catalog).filter(k => !k.startsWith("!"));
      const defined = workbook.Workbook?.Names;
      if (!Array.isArray(defined) || ![1, 2, 4].includes(defined.length)) return false;
      const columns = [{ column: "A", header: "회원권", name: PRODUCT_NAME, input: "D2:D501" }];
      if (defined.length >= 2) columns.push({ column: "B", header: "코치", name: COACH_NAME, input: "C2:C501" });
      if (defined.length === 4) columns.push({ column: "C", header: "요일", name: DAY_NAME, input: "H2:H501 J2:J501 L2:L501", values: DAYS }, { column: "D", header: "시간", name: TIME_NAME, input: "I2:I501 K2:K501 M2:M501", values: TIMES });
      // Excel 2007은 이름을 정렬하고 불필요한 시트 따옴표를 제거한다.
      // 허용된 내부 시트의 표기만 정규화하며 외부 참조/수식/범위는 그대로 검증한다.
      const normalizeRef = ref => typeof ref === "string" && ref.startsWith(`${PRODUCT_SHEET}!`)
        ? `'${PRODUCT_SHEET}'!${ref.slice(PRODUCT_SHEET.length + 1)}` : ref;
      const definedByName = new Map();
      for (const item of defined) {
        if (!item || !columns.some(c => c.name === item.Name) || definedByName.has(item.Name) || Object.keys(item).some(k => !["Name", "Ref"].includes(k))) return false;
        definedByName.set(item.Name, normalizeRef(item.Ref));
      }
      if (cells.length < columns.length * 2 || cells.length > columns.length * (PRODUCT_LIMIT + 1) || cells.some(k => !columns.some(c => new RegExp(`^${c.column}[1-9]\\d*$`).test(k)))) return false;
      for (let n = 0; n < columns.length; n++) {
        const c = columns[n], columnCells = cells.filter(k => k.startsWith(c.column));
        if (columnCells.length < 2 || columnCells.length > PRODUCT_LIMIT + 1) return false;
        const names = [];
        for (let i = 0; i < columnCells.length; i++) {
          const cell = catalog[`${c.column}${i + 1}`];
          if (!cell || cell.t !== "s" || unsafeCell(cell) || typeof cell.v !== "string" || cell.v !== text(cell.v) || !cell.v || cell.v.length > 160 || /[\p{Cc}\p{Cf}<>]/u.test(cell.v) || /^[=+@]/.test(cell.v)) return false;
          if (i === 0) { if (cell.v !== c.header) return false; }
          else { if (names.includes(cell.v)) return false; names.push(cell.v); }
        }
        const start = `'${PRODUCT_SHEET}'!$${c.column}$2`, ref = definedByName.get(c.name);
        // Google may serialize the sole product or coach as one absolute cell.
        const singleton = (c.name === PRODUCT_NAME || c.name === COACH_NAME) && names.length === 1 && ref === start;
        if (!singleton && ref !== `${start}:$${c.column}$${names.length + 1}`) return false;
        if (c.values && canonical(names) !== canonical(c.values)) return false;
      }
      if (!HEADERS.every((h, i) => { const c = workbook.Sheets[SHEET][`${String.fromCharCode(65 + i)}1`]; return c && !unsafeCell(c) && text(c.v).replace(/\s*\*$/, "") === h; })) return false;
      // Require raw package proof: the reader drops validation/extension XML.
      const sheetNS = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
      const book = packageXml(xmlText(workbook, "xl/workbook.xml"), "workbook", sheetNS);
      const rels = packageXml(xmlText(workbook, "xl/_rels/workbook.xml.rels"), "Relationships", "http://schemas.openxmlformats.org/package/2006/relationships");
      const rawNames = [...book.matchAll(/<definedName\s+([^<>]*)>([^<>]*)<\/definedName>/g)];
      if (rawNames.length !== columns.length) return false;
      let bookWithoutNames = book;
      const seenRawNames = new Set();
      for (let i = 0; i < rawNames.length; i++) {
        const attrs = xmlAttrs(rawNames[i][1]);
        if (Object.keys(attrs).length !== 1 || !definedByName.has(attrs.name) || seenRawNames.has(attrs.name) || normalizeRef(rawNames[i][2].replace(/&apos;/g, "'")) !== definedByName.get(attrs.name)) return false;
        seenRawNames.add(attrs.name);
        bookWithoutNames = bookWithoutNames.replace(rawNames[i][0], "");
      }
      if (/<definedName\b/.test(bookWithoutNames)) return false;
      const sheets = [...book.matchAll(/<sheet\s+([^<>]*?)\/?\s*>/g)].map(m => xmlAttrs(m[1]));
      if (sheets.length !== 2 || sheets[0].name !== SHEET || sheets[1].name !== PRODUCT_SHEET) return false;
      const relationships = [...rels.matchAll(/<Relationship\s+([^<>]*?)\/?\s*>/g)].map(m => xmlAttrs(m[1]));
      const googleLeaves = [...book.matchAll(/<sheetsCustomData\s+([^<>]*?)\/\s*>/g)];
      const googleRelations = relationships.filter(r => r.Type === "http://customschemas.google.com/relationships/workbookmetadata");
      if (googleLeaves.length || googleRelations.length) {
        if (googleLeaves.length !== 1 || googleRelations.length !== 1) return false;
        const attrs = xmlAttrs(googleLeaves[0][1]), rel = googleRelations[0];
        if (Object.keys(rel).length !== 3 || rel.Id !== attrs["r:id"] || rel.Target !== "metadata" || !workbook.files?.["xl/metadata"]?.content) return false;
      }
      const paths = sheets.map(s => {
        const matches = relationships.filter(r => r.Id === s["r:id"] && r.Type === "http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" && !r.TargetMode);
        if (matches.length !== 1 || !/^(?:\/xl\/)?worksheets\/sheet\d+\.xml$/.test(matches[0].Target)) fail("PRODUCT_CATALOG_UNSAFE");
        return matches[0].Target.startsWith("/") ? matches[0].Target.slice(1) : `xl/${matches[0].Target}`;
      });
      if (new Set(paths).size !== 2) return false;
      for (const path of Object.keys(workbook.files || {})) {
        if (/\.rels$/i.test(path) && /TargetMode\s*=\s*["']External["']/i.test(xmlText(workbook, path))) return false;
        if (/^xl\/worksheets\/[^/]+\.xml$/i.test(path) && !paths.includes(path)) return false;
      }
      const claimed = new Set();
      const inputXml = verifiedDrawingView(workbook, paths[0], packageXml(xmlText(workbook, paths[0]), "worksheet", sheetNS), claimed);
      const catalogXml = verifiedDrawingView(workbook, paths[1], packageXml(xmlText(workbook, paths[1]), "worksheet", sheetNS), claimed);
      if (Object.keys(workbook.files || {}).some(p => /^xl\/drawings\//.test(p) && !claimed.has(p))) return false;
      if (/<(?:\w+:)?(?:extLst|AlternateContent|drawing|legacyDrawing|oleObjects|controls|hyperlinks|tableParts)\b/i.test(inputXml + catalogXml) || /dataValidation/i.test(catalogXml)) return false;
      const blocks = [...inputXml.matchAll(/<dataValidations\b([^<>]*)>([\s\S]*?)<\/dataValidations>/g)];
      if (blocks.length !== 1) return false;
      const blockAttrs = xmlAttrs(blocks[0][1]);
      if (Object.keys(blockAttrs).some(k => k !== "count") || ("count" in blockAttrs && blockAttrs.count !== String(columns.length))) return false;
      const validations = [...blocks[0][2].matchAll(/<dataValidation\s+([^<>]*)>\s*<formula1>\s*(TN_ProductOptions|TN_CoachOptions|TN_DayOptions|TN_TimeOptions)\s*<\/formula1>\s*<\/dataValidation>/g)];
      if (validations.length !== columns.length) return false;
      // The original roster's dropdowns all end at row 496. Reject mixed shortened ranges.
      const ranges = validations.flatMap(v => (xmlAttrs(v[1]).sqref || "").trim().split(/\s+/));
      if (ranges.some(r => r.endsWith("496")) && !ranges.every(r => r.endsWith("496"))) return false;
      let remainder = blocks[0][2];
      for (let i = 0; i < validations.length; i++) {
        const v = validations[i], attrs = xmlAttrs(v[1]);
        const column = columns.find(c => c.name === v[2]);
        if (!column || validations.filter(other => other[2] === v[2]).length !== 1 || attrs.type !== "list" || !validationRangeSafe(attrs.sqref, column.input, workbook.Sheets[SHEET]) || attrs.showErrorMessage !== "1" || (attrs.errorStyle && attrs.errorStyle !== "stop") || (attrs.showDropDown && attrs.showDropDown !== "0") || ["allowBlank", "showInputMessage"].some(k => k in attrs && !["0", "1"].includes(attrs[k])) || Object.keys(attrs).some(k => !["type", "sqref", "allowBlank", "showErrorMessage", "showInputMessage", "showDropDown", "errorStyle"].includes(k))) return false;
        remainder = remainder.replace(v[0], "");
      }
      if (remainder.trim()) return false;
      if (/dataValidation/i.test(inputXml.replace(blocks[0][0], ""))) return false;
      return true;
    } catch { return false; }
  }
  function normalizeRow(values, epoch1904) {
    const problems = [];
    const problem = code => { if (!problems.includes(code)) problems.push(code); };
    HEADERS.slice(0, 6).forEach(key => { if (text(values[key]) === "") problem("REQUIRED_VALUE_MISSING"); });
    const row = {
      name: text(values["회원명"]), phone: phone(values["연락처"]), coach: text(values["코치"]),
      product: text(values["회원권"]), startDate: date(values["시작일"], epoch1904),
      total: count(values["총횟수"]), used: text(values["사용횟수"]) === "" ? 0 : count(values["사용횟수"]), group: text(values["그룹코드"]), slots: [],
    };
    if (!row.phone) problem(typeof values["연락처"] === "number" ? "PHONE_TEXT_REQUIRED" : "PHONE_INVALID");
    if (!row.startDate) problem("DATE_INVALID");
    if (row.total === null || row.total === 0 || row.used === null || row.used > row.total) problem("SESSION_COUNTS_INVALID");
    for (const key of ["name", "coach", "product", "group"]) {
      if (row[key].length > 160 || /[\p{Cc}\p{Cf}<>]/u.test(row[key]) || /^[=+@]/.test(row[key])) problem("TEXT_UNSAFE");
    }
    for (let i = 1; i <= 3; i += 1) {
      const dayValue = text(values[`요일${i}`]);
      const timeValue = values[`시간${i}`];
      if (!dayValue && text(timeValue) === "") continue;
      if (!dayValue || text(timeValue) === "") { problem("SLOT_PAIR_INCOMPLETE"); continue; }
      const day = dayValue.replace(/요일$/, "");
      const slotTime = time(timeValue);
      if (!DAYS.includes(day) || !slotTime) { problem("SLOT_INVALID"); continue; }
      if (row.slots.some(slot => slot.day === day && slot.time === slotTime)) problem("SLOT_DUPLICATE");
      row.slots.push({ day, time: slotTime });
    }
    row.slots.sort((a, b) => DAYS.indexOf(a.day) - DAYS.indexOf(b.day) || a.time.localeCompare(b.time));
    return { row, problems };
  }
  function packageSafe(workbook, productTemplate = false) {
    if (workbook.vbaraw || workbook.Workbook?.Sheets?.some(s => s.Hidden)) return false;
    if (workbook.Workbook?.Names?.length && !productTemplate) return false;
    return !Object.keys(workbook.files || {}).some(name => /externalLinks|vbaProject|embeddings|connections\.xml/i.test(name));
  }
  // In the original roster, column N contains a ticket type, not a shared ticket ID.
  // Never infer a pair from row order, names, time alone, or a matching filename.
  function resolveRosterTypes(rows) {
    const matched = new Map();
    for (const item of rows) {
      const { row } = item;
      if (!["개인", "그룹", "쿠폰"].includes(row.group)) continue;
      const coupon = row.group === "쿠폰";
      const paired = row.group === "그룹" || (coupon && row.product.includes("그룹"));
      if (!row.product.includes(row.group) || coupon === Boolean(row.slots.length) ||
          (row.group === "개인" && row.product.includes("그룹"))) item.reasons.push("ROSTER_TYPE_CONFLICT");
      row.group = "";
      if (!paired) continue;
      const key = canonical([coupon, row.coach, row.product, row.startDate, row.total, row.used, row.slots]);
      if (!matched.has(key)) matched.set(key, []);
      matched.get(key).push(item);
    }
    const taken = new Set(rows.map(item => item.row.group).filter(Boolean));
    for (const pair of matched.values()) {
      if (pair.length !== 2 || new Set(pair.map(x => x.row.phone)).size !== 2 ||
          pair.some(x => x.reasons.length)) {
        for (const item of pair) item.reasons.push("ROSTER_PAIR_UNCLEAR");
        continue;
      }
      const label = "TN-PAIR-" + pair.map(x => x.rowNumber).join("-");
      if (taken.has(label)) {
        for (const item of pair) item.reasons.push("ROSTER_PAIR_UNCLEAR");
        continue;
      }
      taken.add(label);
      for (const item of pair) item.row.group = label;
    }
  }

  async function parseWorkbook(workbook, fileHash) {
    if (!/^[a-f0-9]{64}$/.test(fileHash || "")) fail("FILE_HASH_REQUIRED");
    const errors = [];
    const rows = [];
    const privateRows = [];
    const staged = [];
    const block = code => { if (!errors.includes(code)) errors.push(code); };
    const productTemplate = workbook?.SheetNames?.length === 2 && workbook.SheetNames[0] === SHEET && workbook.SheetNames[1] === PRODUCT_SHEET && Object.keys(workbook.Sheets || {}).length === 2;
    if (!productTemplate && (workbook?.SheetNames?.length !== 1 || workbook.SheetNames[0] !== SHEET || Object.keys(workbook.Sheets || {}).length !== 1)) block("SINGLE_SHEET_REQUIRED");
    if (!workbook || !packageSafe(workbook, productTemplate)) block("WORKBOOK_UNSAFE");
    if (productTemplate && !catalogSafe(workbook)) block("PRODUCT_CATALOG_UNSAFE");
    const sheet = workbook?.Sheets?.[SHEET];
    if (!sheet || errors.length) return finish();
    if (sheet["!merges"]?.length || sheet["!rows"]?.some(r => r?.hidden) || sheet["!cols"]?.some(c => c?.hidden)) block("HIDDEN_OR_MERGED_CELLS");
    const addresses = Object.keys(sheet).filter(key => /^[A-Z]+\d+$/.test(key));
    if (addresses.length > LIMITS.cells) block("WORKBOOK_LIMIT");
    // Never offer the manual subset of a partly converted authoring workbook.
    if (addresses.some(key => /^N[1-9]\d*$/.test(key) && (sheet[key]?.f != null || sheet[key]?.F != null))) {
      block("FORMULA_OR_LINK_FORBIDDEN"); return finish();
    }
    const cellRows = new Map();
    for (const address of addresses) {
      const cell = sheet[address];
      if (!occupied(cell)) continue;
      const [, column, number] = /^([A-Z]+)(\d+)$/.exec(address);
      const rowNumber = Number(number);
      if (rowNumber > LIMITS.physicalRows || rowNumber < 1 || !/^[A-N]$/.test(column)) { block("ROW_OR_COLUMN_LIMIT"); continue; }
      if (!cellRows.has(rowNumber)) cellRows.set(rowNumber, {});
      cellRows.get(rowNumber)[column] = cell;
    }
    const headers = Object.create(null);
    for (const [column, cell] of Object.entries(cellRows.get(1) || {})) {
      const key = text(cell.v).replace(/\s*\*$/, "");
      if (unsafeCell(cell) || !HEADERS.includes(key)) block("HEADER_UNKNOWN");
      if (Object.values(headers).includes(key)) block("HEADER_DUPLICATE");
      headers[column] = key;
    }
    if (HEADERS.slice(0, 7).some(key => !Object.values(headers).includes(key))) block("HEADER_MISSING");
    const data = [...cellRows.entries()].filter(([n]) => n > 1).sort(([a], [b]) => a - b);
    if (data.length > LIMITS.rows) block("ROW_LIMIT");
    if (data.length === 0) block("EMPTY_DATA");
    if (errors.length) return finish();
    for (const [rowNumber, cells] of data) {
      const values = Object.create(null);
      const reasons = [];
      for (const [column, cell] of Object.entries(cells)) {
        if (!headers[column]) reasons.push("UNHEADED_CELL");
        if (unsafeCell(cell)) reasons.push("FORMULA_OR_LINK_FORBIDDEN");
        values[headers[column]] = cell.v;
      }
      const normalized = normalizeRow(values, Boolean(workbook.Workbook?.WBProps?.date1904));
      if (productTemplate) {
        const catalog = workbook.Sheets[PRODUCT_SHEET];
        for (const [field, column, code] of [["product", "A", "PRODUCT_NOT_IN_TEMPLATE"], ["coach", "B", "COACH_NOT_IN_TEMPLATE"]]) {
          if (!catalog[`${column}1`]) continue;
          const names = Object.keys(catalog).filter(k => new RegExp(`^${column}[2-9]$|^${column}[1-9]\\d+$`).test(k)).map(k => text(catalog[k].v));
          if (!names.includes(normalized.row[field])) normalized.problems.push(code);
        }
      }
      staged.push({ row: normalized.row, rowNumber, reasons: [...reasons, ...normalized.problems] });
    }
    if (productTemplate && headers.N === "그룹코드") resolveRosterTypes(staged);
    for (const { row, rowNumber, reasons } of staged) {
      const rowHash = await hash(canonical(row));
      const operationKey = await hash(canonical([VERSION, fileHash, SHEET, rowNumber, rowHash]));
      privateRows.push({ ...row, rowNumber, rowHash, operationKey, reasons: [...new Set(reasons)] });
    }
    const seen = new Map();
    const identityNames = new Map();
    for (const row of privateRows) {
      const key = canonical([row.phone, row.coach, row.product]);
      if (row.phone && seen.has(key)) {
        row.reasons.push("DUPLICATE_TICKET_INTENT");
        seen.get(key).reasons.push("DUPLICATE_TICKET_INTENT");
      } else seen.set(key, row);
      if (row.phone) {
        if (!identityNames.has(row.phone)) identityNames.set(row.phone, []);
        identityNames.get(row.phone).push(row);
      }
    }
    for (const sameIdentity of identityNames.values()) {
      if (new Set(sameIdentity.map(row => row.name)).size > 1) sameIdentity.forEach(row => row.reasons.push("IDENTITY_NAME_CONFLICT"));
    }
    return finish();
    function finish() {
      for (const row of privateRows) rows.push({ rowNumber: row.rowNumber, rowHash: row.rowHash, operationKey: row.operationKey, status: row.reasons.length ? "HOLD" : "PARSED", reasons: [...new Set(row.reasons)], display: `행 ${row.rowNumber} · 식별정보 비공개` });
      const result = frozen({ contractVersion: VERSION, sheet: SHEET, fileHash, errors, rows, canApply: false });
      parsedState.set(result, privateRows);
      return result;
    }
  }
  async function readFile(bytes, xlsx) {
    if (!(bytes instanceof Uint8Array) || bytes.byteLength === 0 || bytes.byteLength > LIMITS.bytes) fail("FILE_SIZE_INVALID");
    // XLSX only; reject CSV/HTML/legacy binary auto-detection by the vendor reader.
    if (bytes[0] !== 0x50 || bytes[1] !== 0x4b || bytes[2] !== 3 || bytes[3] !== 4) fail("XLSX_REQUIRED");
    if (typeof xlsx?.read !== "function") fail("XLSX_READER_REQUIRED");
    let workbook;
    try { workbook = xlsx.read(bytes, { type: "array", cellFormula: true, cellDates: false, cellStyles: true, bookFiles: true, bookVBA: true }); }
    catch { fail("XLSX_PARSE_FAILED"); }
    return parseWorkbook(workbook, await hash(bytes));
  }
  const validStamp = value => typeof value === "string" && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{3})?(?:Z|[+-]\d\d:\d\d)$/.test(value) && Number.isFinite(Date.parse(value));
  function contextError(context, now) {
    if (!context || !context.expected || !["development", "production"].includes(context.environment)) return "CONTEXT_REQUIRED";
    for (const key of ["environment", "projectFingerprint", "branchId", "revision"]) {
      if (!text(context[key]) || context[key] !== context.expected[key]) return "TARGET_OR_REVISION_MISMATCH";
    }
    if (!validStamp(now) || !validStamp(context.expiresAt) || Date.parse(now) >= Date.parse(context.expiresAt)) return "STALE_PREVIEW";
    if (context.snapshotComplete !== true || context.policy?.confirmed !== true || context.policy.timezone !== "Asia/Seoul" || !["skip", "hold"].includes(context.policy.closureMode)) return "POLICY_UNCONFIRMED";
    for (const key of ["members", "coaches", "products", "tickets", "reservations", "availability", "closures", "receipts"]) {
      if (!Array.isArray(context[key])) return "SNAPSHOT_INCOMPLETE";
    }
    for (const key of ["members", "coaches", "products", "tickets", "reservations"]) {
      if (context[key].some(item => !text(item.id) || !text(item.branchId)) || new Set(context[key].map(item => item.id)).size !== context[key].length) return "SNAPSHOT_AMBIGUOUS";
    }
    if (context.members.some(m => !phone(m.phone)) || context.tickets.some(t => !t.memberId || !t.coachId || !t.productId || !["active", "expired", "void", "cancelled"].includes(t.status))) return "SNAPSHOT_INVALID";
    if (context.reservations.some(r => !date(r.date) || !time(r.time) || !Number.isInteger(r.durationMinutes) || r.durationMinutes <= 0 || !r.coachId || !Array.isArray(r.memberIds) || !["scheduled", "completed", "absence", "no_show", "cancelled"].includes(r.status))) return "SNAPSHOT_INVALID";
    if (context.availability.some(a => !a.branchId || !a.coachId || !Array.isArray(a.days) || a.days.some(d => !DAYS.includes(d)) || !time(a.start) || !time(a.end) || a.start >= a.end || (a.from && !date(a.from)) || (a.to && !date(a.to)))) return "SNAPSHOT_INVALID";
    if (context.closures.some(c => !c.branchId || !date(c.date)) || context.receipts.some(r => !/^[a-f0-9]{64}$/.test(r.operationKey || "") || r.status !== "applied" || r.branchId !== context.branchId)) return "SNAPSHOT_INVALID";
    return null;
  }
  function overlaps(a, b) { return a.date === b.date && minutes(a.time) < minutes(b.time) + b.durationMinutes && minutes(b.time) < minutes(a.time) + a.durationMinutes; }
  function planUnit(unit, context, now) {
    const first = unit[0];
    const product = first.product;
    // Same ceil(duration / ticketDuration) meaning as existing lessonTicketUnits.
    const units = Math.max(1, Math.ceil(product.lessonMinutes / product.unitMinutes));
    const remaining = first.source.total - first.source.used;
    const required = remaining / units;
    const start = Date.parse(`${first.source.startDate}T00:00:00Z`);
    const end = start + (product.validityDays - 1) * DAY;
    const today = Date.parse(`${new Date(Date.parse(now) + 9 * 3600000).toISOString().slice(0, 10)}T00:00:00Z`);
    if (end < today) return { error: "TICKET_PERIOD_EXPIRED" };
    if (!first.source.slots.length) return { plans: [], manual: true };
    if (remaining % units !== 0) return { error: "SESSION_UNIT_REMAINDER" };
    const plans = [];
    for (let cursor = Math.max(start, today); cursor <= end && plans.length < required; cursor += DAY) {
      const dt = new Date(cursor);
      const day = DAYS[dt.getUTCDay()];
      const dateValue = dt.toISOString().slice(0, 10);
      for (const slot of first.source.slots.filter(s => s.day === day)) {
        if (plans.length === required) break;
        if (Date.parse(`${dateValue}T${slot.time}:00+09:00`) <= Date.parse(now)) continue;
        const closed = context.closures.some(c => c.branchId === context.branchId && c.date === dateValue && (!c.coachId || c.coachId === first.coach.id));
        if (closed) { if (context.policy.closureMode === "hold") return { error: "CLOSED_DATE" }; continue; }
        if (minutes(slot.time) + product.lessonMinutes > 1440) return { error: "CROSS_DAY_SLOT" };
        const available = context.availability.some(a => a.branchId === context.branchId && a.coachId === first.coach.id && a.days.includes(day) && a.start <= slot.time && minutes(a.end) >= minutes(slot.time) + product.lessonMinutes && (!a.from || a.from <= dateValue) && (!a.to || a.to >= dateValue));
        if (!available) return { error: "AVAILABILITY_UNCONFIRMED" };
        const plan = { date: dateValue, time: slot.time, durationMinutes: product.lessonMinutes, unitsPerParticipant: units, participantRows: unit.map(r => r.source.rowNumber) };
        const conflict = context.reservations.some(r => r.status !== "cancelled" && overlaps(plan, r) && (r.coachId === first.coach.id || unit.some(u => u.member && r.memberIds.includes(u.member.id))));
        if (conflict || plans.some(p => overlaps(p, plan))) return { error: "SCHEDULE_CONFLICT" };
        plans.push(plan);
      }
    }
    return plans.length === required ? { plans, manual: false } : { error: "INSUFFICIENT_FUTURE_SLOTS" };
  }
  async function buildPreview(parsed, inputContext, now) {
    if (!parsedState.has(parsed)) fail("PARSED_INPUT_REQUIRED");
    const context = clone(inputContext || {});
    const error = contextError(context, now);
    const errors = [...parsed.errors, ...(error ? [error] : [])];
    const result = { contractVersion: VERSION, canApply: false, serverRevalidationRequired: true, errors, rows: [], plans: [] };
    previewState.set(result, { parsed, contextHash: null, identities: [] });
    if (errors.length) return frozen(result);
    const contextHash = await hash(canonical(context));
    const records = parsedState.get(parsed).map(source => ({ source, reasons: [...source.reasons], memberKind: null, ticketKind: null, plans: [], manual: false, replay: false }));
    const hold = (record, reason) => { if (!record.reasons.includes(reason)) record.reasons.push(reason); record.plans = []; record.manual = false; };
    for (const record of records) {
      const row = record.source;
      const members = context.members.filter(m => m.branchId === context.branchId && phone(m.phone) === row.phone);
      const coaches = context.coaches.filter(c => c.branchId === context.branchId && text(c.name) === row.coach && c.active === true);
      const products = context.products.filter(p => p.branchId === context.branchId && text(p.name) === row.product && p.active === true);
      if (members.length > 1) hold(record, "MEMBER_AMBIGUOUS");
      else { record.member = members[0]; record.memberKind = members.length ? "EXISTING" : "NEW"; }
      if (coaches.length !== 1) hold(record, "COACH_NOT_EXACT"); else record.coach = coaches[0];
      if (products.length !== 1) hold(record, "PRODUCT_NOT_EXACT"); else record.product = products[0];
      const product = record.product;
      if (product && (![1, 2].includes(product.groupSize) || ![20, 30, 40, 60].includes(product.lessonMinutes) || ![20, 30, 40, 60].includes(product.unitMinutes) || product.validityKind !== "days_inclusive" || !Number.isInteger(product.validityDays) || product.validityDays < 1 || product.validityDays > LIMITS.horizonDays)) hold(record, "PRODUCT_POLICY_UNCONFIRMED");
      if (record.reasons.length) continue;
      const tickets = context.tickets.filter(t => record.member && t.memberId === record.member.id && t.branchId === context.branchId && t.coachId === record.coach.id && t.productId === product.id && t.status === "active");
      record.ticketKind = tickets.length ? "RENEWAL_CANDIDATE" : "NEW_CANDIDATE";
      if (tickets.length > 1) hold(record, "ACTIVE_TICKET_AMBIGUOUS");
      else if (context.receipts.some(r => r.operationKey === row.operationKey)) record.replay = true;
      else if (tickets.length === 1) hold(record, "RENEWAL_SERVER_DECISION_REQUIRED");
      if (product.groupSize === 2 && !row.group) hold(record, "GROUP_CODE_REQUIRED");
      if (product.groupSize === 1 && row.group) hold(record, "GROUP_PRODUCT_MISMATCH");
    }
    const groups = new Map();
    for (const record of records) {
      const key = record.source.group ? `group:${record.source.group}` : `row:${record.source.rowNumber}`;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(record);
    }
    const units = [...groups.values()];
    for (const unit of units) {
      const first = unit[0];
      if (first.source.group) {
        const signatures = unit.map(r => canonical([r.source.coach, r.source.product, r.source.startDate, r.source.total, r.source.used, r.source.slots]));
        if (unit.length !== 2 || new Set(unit.map(r => r.source.phone)).size !== 2 || new Set(signatures).size !== 1) unit.forEach(r => hold(r, "GROUP_MISMATCH"));
        if (unit.some(r => r.reasons.length)) unit.forEach(r => hold(r, "GROUP_ATOMIC_HOLD"));
        if (unit.some(r => r.replay) && !unit.every(r => r.replay)) unit.forEach(r => hold(r, "GROUP_REPLAY_MISMATCH"));
      }
      if (unit.some(r => r.reasons.length) || unit.every(r => r.replay)) continue;
      const plan = planUnit(unit, context, now);
      if (plan.error) unit.forEach(r => hold(r, plan.error));
      else unit.forEach(r => { r.plans = plan.plans; r.manual = plan.manual; });
    }
    // Compare proposed units before invalidating either one; never privilege file order.
    const conflicts = new Set();
    for (let i = 0; i < units.length; i += 1) for (let j = i + 1; j < units.length; j += 1) {
      const a = units[i], b = units[j];
      if (a[0].plans.some(x => b[0].plans.some(y => overlaps(x, y))) && (a[0].coach.id === b[0].coach.id || a.some(x => b.some(y => x.source.phone === y.source.phone)))) { conflicts.add(a); conflicts.add(b); }
    }
    for (const unit of conflicts) unit.forEach(r => hold(r, "PROPOSED_SCHEDULE_CONFLICT"));
    for (const record of records) {
      result.rows.push({ rowNumber: record.source.rowNumber, operationKey: record.source.operationKey, display: `행 ${record.source.rowNumber} · 식별정보 비공개`, status: record.reasons.length ? "HOLD" : record.replay ? "NO_OP" : "SERVER_REVIEW_REQUIRED", memberKind: record.memberKind, ticketKind: record.ticketKind, reasons: record.reasons, remaining: record.source.total === null || record.source.used === null ? null : record.source.total - record.source.used, manualSchedule: record.manual, plannedLessons: record.plans.length });
    }
    for (const unit of units) {
      const operationKey = await hash(canonical([VERSION, ...unit.map(r => r.source.operationKey).sort()]));
      for (const plan of unit[0].plans) result.plans.push({ ...plan, operationKey });
    }
    previewState.set(result, { parsed, contextHash, identities: records.map(r => r.source.phone) });
    return frozen(result);
  }
  async function checkFresh(preview, context, now) {
    const state = previewState.get(preview);
    if (!state?.contextHash || contextError(context, now) || preview.plans.some(p => Date.parse(`${p.date}T${p.time}:00+09:00`) <= Date.parse(now))) return { ok: false, reason: "STALE_PREVIEW", canApply: false };
    const same = state.contextHash === await hash(canonical(context));
    return { ok: same, reason: same ? "SERVER_REVALIDATION_REQUIRED" : "STALE_PREVIEW", canApply: false };
  }
  function safeSummary(preview) {
    if (!previewState.has(preview)) fail("PREVIEW_REQUIRED");
    const reasons = Object.create(null);
    for (const row of preview.rows) for (const reason of row.reasons) reasons[reason] = (reasons[reason] || 0) + 1;
    const identities = previewState.get(preview)?.identities || [];
    const members = kind => new Set(preview.rows.filter(r => r.status === "SERVER_REVIEW_REQUIRED" && r.memberKind === kind).map(r => identities[preview.rows.indexOf(r)])).size;
    return frozen({ contractVersion: VERSION, canApply: false, errors: preview.errors, totalRows: preview.rows.length, newMembers: members("NEW"), existingMembers: members("EXISTING"), newTickets: preview.rows.filter(r => r.status === "SERVER_REVIEW_REQUIRED" && r.ticketKind === "NEW_CANDIDATE").length, renewalCandidates: preview.rows.filter(r => r.ticketKind === "RENEWAL_CANDIDATE").length, plannedLessons: preview.plans.length, manualSchedule: preview.rows.filter(r => r.manualSchedule).length, holdRows: preview.rows.filter(r => r.status === "HOLD").length, noOpRows: preview.rows.filter(r => r.status === "NO_OP").length, reasons });
  }
  // Explicit ephemeral transport projection. Never return raw cells in presentation,
  // logs or storage; invalid groups travel as HOLD metadata, not partial input.
  async function serverUnits(parsed) {
    if (!parsedState.has(parsed) || parsed.errors.length) fail("PARSED_INPUT_REQUIRED");
    const groups = new Map();
    for (const row of parsedState.get(parsed)) {
      const key = row.group ? `group:${row.group}` : `row:${row.rowNumber}`;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(row);
    }
    const units = [], held = [];
    for (const rows of groups.values()) {
      const reasons = [...new Set(rows.flatMap(r => r.reasons))];
      if (rows[0].group && rows.length !== 2) reasons.push("GROUP_MISMATCH");
      if (reasons.length) { held.push(...rows.map(r => ({ rowNumber: r.rowNumber, reasons }))); continue; }
      units.push({ rowNumbers: rows.map(r => r.rowNumber), operationKey: await hash(canonical([VERSION, ...rows.map(r => r.operationKey).sort()])),
        unit: { rows: rows.map(({ name, phone, coach, product, startDate, total, used, group, slots }) => ({ name, phone, coach, product, startDate, total, used, group, slots })) } });
    }
    return { protocol: "local-synthetic/1", fileHash: parsed.fileHash, units, held };
  }
  return Object.freeze({ VERSION, SHEET, HEADERS, LIMITS, TEMPLATE_FILE_NAME, buildTemplateWorkbook, buildProductTemplateBytes, groupAuthoringCopy, productNames, coachNames, readFile, parseWorkbook, buildPreview, checkFresh, safeSummary, serverUnits });
});
