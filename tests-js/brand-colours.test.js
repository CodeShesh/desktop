"use strict";

const fs = require("fs");
const path = require("path");
const vm = require("vm");

const UI_DIR = path.resolve(__dirname, "../ui");
const COLOUR_AND_INK_FLAG = /^[0-9a-f]{6}[LD]?$/;

const failures = [];
function check(ok, label, detail) {
  console.log(`  ${ok ? "PASS" : "FAIL"}  ${label}${ok ? "" : "  " + JSON.stringify(detail)}`);
  if (!ok) failures.push(label);
}

function onlyInFirst(first, second) {
  const known = new Set(second);
  return first.filter((name) => !known.has(name));
}

const page = { window: {} };
vm.createContext(page);
for (const script of ["brand-colours.js", "brands.js"]) {
  vm.runInContext(fs.readFileSync(path.join(UI_DIR, script), "utf8"), page, { filename: script });
}

const colours = page.window.BRAND_COLOURS;
const coloured = Object.keys(colours);
const listed = [...page.window.Brands.BUNDLED_BRANDS];
const files = fs
  .readdirSync(path.join(UI_DIR, "assets", "brands"))
  .filter((file) => file.endsWith(".svg"))
  .map((file) => file.slice(0, -".svg".length));

console.log(`Brand colours: ${coloured.length} colours, ${listed.length} listed icons, ${files.length} icon files`);

check(onlyInFirst(files, listed).length === 0, "every icon file is in the list of brands.js", onlyInFirst(files, listed));
check(onlyInFirst(listed, files).length === 0, "every icon in the list of brands.js has a file", onlyInFirst(listed, files));
check(onlyInFirst(files, coloured).length === 0, "every icon file has a colour", onlyInFirst(files, coloured));
check(onlyInFirst(coloured, files).length === 0, "every colour belongs to an icon file", onlyInFirst(coloured, files));

const malformed = coloured.filter((name) => !COLOUR_AND_INK_FLAG.test(colours[name]));
check(malformed.length === 0, "every colour is six hex digits, with L or D after it when the icon turns to the text colour on that theme", malformed);

if (failures.length) {
  console.log(`\n${failures.length} failed`);
  process.exit(1);
}
console.log("\nall passed");
