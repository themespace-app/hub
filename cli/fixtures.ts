import { writeFileSync } from "node:fs";
import { hubFiles } from "../core/lib/rust-fixtures";

for (const [file, text] of Object.entries(hubFiles())) {
  writeFileSync(new URL(`../${file}`, import.meta.url), text);
  console.log(file);
}
