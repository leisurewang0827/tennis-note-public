"use strict";
// Synthetic release checks only: no accounts, live services, or registration.
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const test = require("node:test");
const shared = path.join(__dirname, "../app/shared");
const asset = name => path.join(shared, "tennisnote-single-sheet-" + name + ".js");
const vendor = path.join(shared, "vendor/xlsx.full.min.js");
const xlsx = require(vendor);
const api = require(asset("import"));
const fixture = require("./fixtures/tennisnote_excel_google_shape.cjs");
const digest = value => crypto.createHash("sha256").update(value).digest("hex");
const snap = {
  branchId: "synthetic", complete: true,
  products: [["GroupA", 2, "regular"], ["Private1", 1, "regular"], ["Coupon2", 2, "coupon"]].map(([name, group_size, product_kind], i) => ({
    id: "p" + i, branch_id: "synthetic", is_active: true, name, group_size, product_kind,
  })),
  coaches: [{ id: "c", branch_id: "synthetic", status: "approved", employment_status: "active", display_name: "CoachQA" }],
};
const xmlPart = (zip, path) => Buffer.from(xlsx.CFB.find(zip, "Root Entry/" + path).content).toString("utf8");
const part = "xl/worksheets/sheet1.xml";
function edit(bytes, file, patch) {
  const zip = xlsx.CFB.read(bytes, {type: "array"}), source = xmlPart(zip, file), after = patch(source);
  assert.notEqual(after, source);
  xlsx.CFB.utils.cfb_add(zip, "Root Entry/" + file, Buffer.from(after));
  return new Uint8Array(xlsx.CFB.write(zip, {type:"array", fileType:"zip", compression:true}));
}
async function parseWorker(bytes) {
  let message, closed = 0;
  const ctx = vm.createContext({TextDecoder,TextEncoder,Uint8Array,ArrayBuffer,DataView,ReadableStream,DecompressionStream,
    crypto:crypto.webcrypto, location:{origin:"https://tennisnote-admin-dev.pages.dev",hostname:"tennisnote-admin-dev.pages.dev"},
    fetch(){throw Error("Unexpected network request")},postMessage(m){assert.equal(message,undefined);message=m},close(){closed++}});
  const suffix = digest(fs.readFileSync(asset("import"))).slice(0,16);
  ctx.importScripts = (...urls) => {for (const url of urls) {
    assert.ok(["./vendor/xlsx.full.min.js","./tennisnote-single-sheet-import.js?v="+suffix].includes(url));
    vm.runInContext(fs.readFileSync(url.includes("vendor/")?vendor:asset("import"),"utf8"),ctx,{timeout:6000});
  }};
  vm.runInContext(fs.readFileSync(asset("worker"),"utf8"),ctx,{timeout:5000});
  await ctx.onmessage({data:{id:"offline",bytes:Uint8Array.from(bytes).buffer,serverProtocol:"scoped-postgrest-import/2"}});
  assert.equal(closed,1);return message;
}
const readZip = bytes => xlsx.CFB.read(bytes,{type:"array"});
test("branch template: four lists; 500 rows of guarded N formulas; literal HH:mm; unchanged unrelated workbook parts", async () => {
  const blank = api.buildProductTemplateBytes(xlsx,snap), author = api.groupAuthoringCopy(xlsx,blank,snap);
  const w = xlsx.read(author,{type:"array",cellNF:true}), sheet=w.Sheets[api.SHEET];
  assert.equal(w.Workbook.Names.length,4);
  assert.deepEqual((await api.readFile(blank,xlsx)).errors,["EMPTY_DATA"]);
  for(let i=2;i<=501;i++){for(const c of ["B","I","K","M"])assert.equal(sheet[c+i].z,"@");assert.ok(sheet["N"+i].f);}
  const a=readZip(blank), b=readZip(author);assert.deepEqual(a.FullPaths,b.FullPaths);
  for(const f of a.FullPaths.filter(f=>!f.endsWith("/")&&!f.endsWith("/"+part)))assert.deepEqual(Buffer.from(xlsx.CFB.find(a,f).content),Buffer.from(xlsx.CFB.find(b,f).content));
  const original=xmlPart(a,part),updated=xmlPart(b,part);let removed=0;
  assert.equal(updated.replace(/<c r="N(\d+)" t="str"><f>[^<]+<\/f><v><\/v><\/c>/g,(_,r)=>{assert.equal(+r,++removed+1);return ""}),original);assert.equal(removed,500);
  const noPair={...snap,products:snap.products.slice(1)}, other=api.buildProductTemplateBytes(xlsx,noPair);
  assert.strictEqual(api.groupAuthoringCopy(xlsx,other,noPair),other);
  const m=await parseWorker(author);assert.equal(m.type,"result");assert.equal(m.result.canApply,false);assert.ok(m.result.errors.includes("FORMULA_OR_LINK_FORBIDDEN"));assert.equal(m.payload,undefined);
});
test("value-only workbook submitted by Worker: stable keys, exact groups; mixed manual + residual formula is rejected as a whole",async()=>{
  const rows=[["GroupA","TN2-002"],["GroupA","TN2-002"],["GroupA","TN2-004"],["GroupA","TN2-004"],["Private1",""],["Coupon2",""],["GroupA","MANUAL2"],["GroupA","MANUAL2"]].map(([product,group],i)=>[
    "QA"+i,String(i+2).padStart(11,"0"),"CoachQA",product,"2030-01-07",5,0,...(product==="Coupon2"?["","","","","",""]:["월","00:00","수","12:20","금","23:50"]),group]);
  const regular=fixture(api,xlsx,snap,rows,false),google=fixture(api,xlsx,snap,rows,true);
  let signatures;
  for(const bytes of [regular,google]){
    const a=await parseWorker(bytes),b=await parseWorker(bytes);assert.equal(a.type,"remote-preview-units");assert.equal(a.payload.fileHash,digest(bytes));
    assert.equal(JSON.stringify(a.payload),JSON.stringify(b.payload));assert.equal(a.payload.held.length,0);
    assert.deepEqual(Array.from(a.payload.units,u=>u.unit.rows.length),[2,2,1,1,2]);
    const content=JSON.stringify(Array.from(a.payload.units,u=>u.unit.rows));if(signatures)assert.equal(content,signatures);signatures=content;
    for(const u of a.payload.units){for(const r of u.unit.rows)assert.deepEqual(Array.from(r.slots,x=>x.time),r.product==="Coupon2"?[]:["00:00","12:20","23:50"]);}
  }
  const leftover=edit(regular,part,s=>s.replace("</sheetData>",'<row r="501"><c r="N501"><f>1+1</f><v>2</v></c></row></sheetData>'));
  const badRange=edit(google,part,s=>s.replace("I2:I500","I2:I8"));
  for(const [bytes,reason] of [[leftover,"FORMULA_OR_LINK_FORBIDDEN"],[badRange,"PRODUCT_CATALOG_UNSAFE"]]){
    const m=await parseWorker(bytes);assert.equal(m.type,"result");assert.ok(m.result.errors.includes(reason));assert.equal(m.payload,undefined);
  }
});
test("both upload and download entrypoints reference this exact parser",()=>{
  const ui=fs.readFileSync(asset("preview-ui"),"utf8");
  for(const n of ["import","worker"])assert.ok(ui.includes("./tennisnote-single-sheet-"+n+".js?v="+digest(fs.readFileSync(asset(n))).slice(0,16)));
});

test("Google singleton: exact product and coach cells only, with independent raw name proof", async () => {
  const one={...snap, products:[snap.products[1]]}, book="xl/workbook.xml";
  const rows=[["QA","00000000002","CoachQA","Private1","2030-01-07",5,0,"월","12:20","","","","",""]];
  const make=snapshot=>fixture(api,xlsx,snapshot,rows,true);
  const entry=(bytes,name,ref)=>edit(bytes,book,xml=>xml.replace(
    new RegExp('(<definedName name="'+name+'">)[^<]+(</definedName>)'),
    (_,open,close)=>open+ref+close));
  const names=["TN_ProductOptions","TN_CoachOptions"], sheet="&apos;상품목록&apos;!";
  const original=make(one), compact=entry(entry(original,names[0],sheet+"$A$2"),names[1],sheet+"$B$2");
  const validate=async bytes=>{
    const parsed=await api.readFile(bytes,xlsx);
    assert.deepEqual(parsed.errors,[]);assert.equal(parsed.rows.length,1);
    const worker=await parseWorker(bytes);assert.equal(worker.type,"remote-preview-units");
    assert.equal(worker.payload.held.length,0);assert.equal(worker.payload.fileHash,digest(bytes));
    return worker.payload.units[0].unit;
  };
  const reference=await validate(original);
  for(const bytes of [entry(original,names[0],sheet+"$A$2"),entry(original,names[1],sheet+"$B$2"),
    compact,entry(compact,names[1],"상품목록!$B$2")]){
    assert.equal(JSON.stringify(await validate(bytes)),JSON.stringify(reference));
  }
  const denied=async bytes=>{
    const p=await api.readFile(bytes,xlsx);assert.ok(p.errors.includes("PRODUCT_CATALOG_UNSAFE"));assert.equal(p.rows.length,0);
    const w=await parseWorker(bytes);assert.equal(w.type,"result");assert.equal(w.payload,undefined);
  };
  for(const ref of [sheet+"B2",sheet+"$B2",sheet+"B$2",sheet+"$B$3",sheet+"$A$2",sheet+"$B$2:$B$3",
    "Other!$B$2","&apos;[Other]상품목록&apos;!$B$2"]){await denied(entry(original,names[1],ref));}
  await denied(entry(original,names[0],sheet+"$B$2"));
  await denied(entry(make(snap),names[0],sheet+"$A$2"));
  await denied(entry(make({...one,coaches:[...one.coaches,{...one.coaches[0],id:"d",display_name:"CoachQB"}]}),names[1],sheet+"$B$2"));
  for(const [name,cell] of [["TN_DayOptions","$C$2"],["TN_TimeOptions","$D$2"]])await denied(entry(original,name,sheet+cell));
  // A parser object with a different spelling than the underlying XML is not trusted.
  for(const [bytes,ref] of [[compact,"'상품목록'!$B$2:$B$2"],[original,"'상품목록'!$B$2"]]){
    const w=xlsx.read(bytes,{type:"array",cellFormula:true,cellStyles:true,bookFiles:true,bookVBA:true});
    w.Workbook.Names.find(n=>n.Name===names[1]).Ref=ref;
    const result=await api.parseWorkbook(w,digest(bytes));assert.ok(result.errors.includes("PRODUCT_CATALOG_UNSAFE"));assert.equal(result.rows.length,0);
  }
});
