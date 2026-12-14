import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { SERVER_VERSION } from "../../src/version";

// Step 18 (RELEASE.md, "Versioning"): one release number everywhere. The server tells clients the
// version in serverInfo, package.json holds it, each deploy tags its Worker version with it, and the
// changelog has an entry for it, so a version seen in a client or in `cf workers versions list` can
// always be traced to what changed.
const STEP = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const read = (file: string) => readFileSync(join(STEP, file), "utf8");

describe("the release version", () => {
  it("is a plain semantic version", () => {
    expect(SERVER_VERSION).toMatch(/^\d+\.\d+\.\d+$/);
  });

  it("is the same in serverInfo and package.json", () => {
    expect((JSON.parse(read("package.json")) as { version: string }).version).toBe(SERVER_VERSION);
  });

  it("has an entry in CHANGELOG.md, and it is the newest one", () => {
    const entries = [...read("CHANGELOG.md").matchAll(/^## (\d+\.\d+\.\d+)\b/gm)].map((match) => match[1]);
    expect(entries[0]).toBe(SERVER_VERSION);
  });
});
