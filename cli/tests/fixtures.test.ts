import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { hubFiles } from "../../core/lib/rust-fixtures";

test("the templates and fixtures are what core makes", () => {
  for (const [file, text] of Object.entries(hubFiles()))
    assert.ok(
      readFileSync(new URL(`../../${file}`, import.meta.url), "utf8") === text,
      `${file} is out of date. Run: npm run fixtures`,
    );
});
