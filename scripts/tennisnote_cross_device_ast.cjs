// Node에 포함된 Acorn으로 함수 경계를 읽습니다. 문자열/주석/중첩 템플릿은 parser가 처리합니다.
const vm = require("node:vm");
const fs = require("node:fs");
const native = process.binding("natives")["internal/deps/acorn/acorn/dist/acorn"];
if (!native) throw new Error("Node Acorn parser unavailable");
const moduleScope = { exports: {} };
vm.runInNewContext(native, { exports: moduleScope.exports, module: moduleScope });
const acorn = moduleScope.exports;
function functions(source) {
  const ast = acorn.parse(source, { ecmaVersion: "latest", sourceType: "script", allowHashBang: true });
  const result = {};
  for (const node of ast.body) {
    if (node.type !== "FunctionDeclaration") continue;
    const name = node.id.name;
    if (result[name]) throw new Error("Duplicate function: " + name);
    result[name] = { start: node.start, end: node.end, text: source.slice(node.start, node.end) };
  }
  return result;
}
module.exports = { functions, acorn };
if (require.main === module) {
  const source = fs.readFileSync(0, "utf8");
  const result = functions(source);
  if (process.argv.includes("--python")) {
    const offsets = [...new Set(Object.values(result).flatMap(item => [item.start, item.end]))].sort((a, b) => a - b);
    const converted = new Map();
    let cursor = 0, count = 0;
    for (const offset of offsets) {
      while (cursor < offset) {
        cursor += source.codePointAt(cursor) > 0xffff ? 2 : 1;
        count += 1;
      }
      converted.set(offset, count);
    }
    for (const item of Object.values(result)) {
      item.start = converted.get(item.start);
      item.end = converted.get(item.end);
    }
  }
  process.stdout.write(JSON.stringify(result));
}
