import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const wasm = join(dirname(fileURLToPath(import.meta.url)), "..", "public", "wasm", "space_core_bg.wasm");
if (!existsSync(wasm)) {
  console.error("\npublic/wasm/space_core_bg.wasm is missing. Build the physics core first:\n\n  npm run build:wasm\n");
  process.exit(1);
}
