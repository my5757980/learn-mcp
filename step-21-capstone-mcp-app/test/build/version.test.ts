import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { SERVER_VERSION } from "../../src/version";

// One release number everywhere (RELEASE.md). The server tells clients the version, package.json holds it, each deploy
// tags its Worker version with it, and the changelog has an entry for it, so a version seen in a client or in
// `cf workers versions list` can always be traced to what changed.
const PROJECT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const read = (file: string) => readFileSync(join(PROJECT, file), "utf8");

describe("the release version", () => {
  it("is a plain semantic version", () => {
    expect(SERVER_VERSION).toMatch(/^\d+\.\d+\.\d+$/);
  });

  it("is the same for clients, in package.json and in the lockfile", () => {
    expect((JSON.parse(read("package.json")) as { version: string }).version).toBe(SERVER_VERSION);
    const lock = JSON.parse(read("package-lock.json")) as { version: string; packages: Record<string, { version: string }> };
    expect([lock.version, lock.packages[""]?.version]).toEqual([SERVER_VERSION, SERVER_VERSION]);
  });

  it("has an entry in CHANGELOG.md, and it is the newest one", () => {
    const entries = [...read("CHANGELOG.md").matchAll(/^## (\d+\.\d+\.\d+)\b/gm)].map((match) => match[1]);
    expect(entries[0]).toBe(SERVER_VERSION);
  });
});
