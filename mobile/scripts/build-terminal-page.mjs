import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const mobileRoot = join(dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(join(mobileRoot, "package.json"));
const OUTPUT = join(mobileRoot, "src/hive/terminalPage.generated.ts");
const SCRIPT_CLOSE = /<\/script/gi;
const PAGE_STYLE = `
html, body { margin: 0; height: 100%; background: #0e0e0e; overflow: hidden; }
#terminal { position: absolute; top: 4px; left: 6px; right: 2px; bottom: 0; }
`;

function source(specifier) {
  return readFileSync(require.resolve(specifier), "utf8");
}

function inlineScript(code) {
  return `<script>${code.replace(SCRIPT_CLOSE, "<\\/script")}</script>`;
}

const page = [
  '<!doctype html><html><head><meta charset="utf-8">',
  '<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no">',
  `<style>${source("@xterm/xterm/css/xterm.css")}${PAGE_STYLE}</style>`,
  '</head><body><div id="terminal"></div>',
  inlineScript(source("@xterm/xterm/lib/xterm.js")),
  inlineScript(source("@xterm/addon-fit/lib/addon-fit.js")),
  inlineScript(readFileSync(join(mobileRoot, "terminal-page/bridge.js"), "utf8")),
  "</body></html>",
].join("");

mkdirSync(dirname(OUTPUT), { recursive: true });
writeFileSync(OUTPUT, `export const TERMINAL_PAGE_HTML = ${JSON.stringify(page)};\n`);
