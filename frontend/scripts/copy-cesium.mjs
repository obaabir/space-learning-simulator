// Copy CesiumJS static assets (web workers, widgets CSS, sky box, etc.) into
// public/cesium so they can be served at CESIUM_BASE_URL = "/cesium".
import { cpSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const src = join(root, "node_modules", "cesium", "Build", "Cesium");
const dest = join(root, "public", "cesium");
const version = JSON.parse(readFileSync(join(root, "node_modules", "cesium", "package.json"), "utf8")).version;
const stamp = join(dest, ".version");

if (existsSync(stamp) && readFileSync(stamp, "utf8") === version) process.exit(0);
for (const dir of ["Workers", "ThirdParty", "Assets", "Widgets"]) {
  cpSync(join(src, dir), join(dest, dir), { recursive: true });
}
writeFileSync(stamp, version);
console.log(`copied Cesium ${version} assets to public/cesium`);
