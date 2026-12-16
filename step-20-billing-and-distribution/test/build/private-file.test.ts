// Step 20: the file that hands secrets to cf (scripts/private-file.ts). Whatever happens while it exists, it is
// gone afterwards.
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { describe, expect, it } from "vitest";
import { withPrivateFile } from "../../scripts/private-file.ts";

const SECRETS = { STRIPE_SECRET_KEY: "made-up" };

describe("a file with secrets in it", () => {
  it("holds them while the command runs, and is removed with its folder when that ends", async () => {
    let file = "";
    const answer = await withPrivateFile(SECRETS, async (path) => {
      file = path;
      return JSON.parse(readFileSync(path, "utf8")) as object;
    });
    expect(answer).toEqual(SECRETS);
    expect(existsSync(dirname(file))).toBe(false);
  });

  it("is removed when the command fails, and the error is still the command's", async () => {
    let file = "";
    const failing = withPrivateFile(SECRETS, async (path) => {
      file = path;
      throw new Error("cf said no");
    });
    await expect(failing).rejects.toThrow("cf said no");
    expect(existsSync(dirname(file))).toBe(false);
  });

  it.each(["SIGINT", "SIGTERM", "SIGHUP"])("is removed when the script is stopped from outside (%s)", (signal) => {
    // A script of its own, stopped while the command that reads the file never ends.
    const script = `
      const { withPrivateFile } = await import(${JSON.stringify(pathToFileURL(join(import.meta.dirname, "../../scripts/private-file.ts")).href)});
      await withPrivateFile({}, async (file) => {
        console.log(file);
        setTimeout(() => process.emit(${JSON.stringify(signal)}), 50);
        await new Promise((resolve) => setTimeout(resolve, 20_000));
      });`;
    const stopped = spawnSync(process.execPath, ["--input-type=module", "-e", script], { encoding: "utf8", timeout: 15_000 });
    const file = stopped.stdout.trim();
    expect(file, stopped.stderr).toMatch(/secrets\.json$/);
    expect(stopped.status).toBe(1);
    expect(existsSync(dirname(file))).toBe(false);
  });
});
