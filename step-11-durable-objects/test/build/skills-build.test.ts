// The skills build (scripts/skill-files.ts; specs/step-10-skills-over-mcp/research.md R8), in Node:
// line endings, the checks on each skill folder, and the generated module the Worker imports.
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { checkSkills, normalizeLineEndings, readSkillFolders, skillsModule } from "../../scripts/skill-files.ts";
import { SHARED_SKILL_FILES } from "../../src/skills/shared-skills.generated.ts";

const GOOD = [
  "---",
  "name: monthly-sales-review",
  "description: Prepare a monthly sales review.",
  "metadata:",
  '  version: "1.0.0"',
  "---",
  "",
  "# Monthly sales review",
  "",
].join("\n");

/** The object the generated module exports, read back from its text. */
function exported(text: string): unknown {
  return JSON.parse(text.slice(text.indexOf(" = ") + 3, text.lastIndexOf(";")));
}

describe("normalizeLineEndings", () => {
  it("turns CRLF and lone CR into LF, so every machine builds the same bytes and digests", () => {
    expect(normalizeLineEndings("a\r\nb\rc\n")).toBe("a\nb\nc\n");
  });
});

describe("checkSkills", () => {
  it("accepts a skill whose frontmatter is valid, names its folder and has a version", async () => {
    await expect(checkSkills({ "monthly-sales-review": { "SKILL.md": GOOD } })).resolves.toBeUndefined();
  });

  it("refuses a SKILL.md without a frontmatter, naming the folder", async () => {
    await expect(checkSkills({ broken: { "SKILL.md": "# No frontmatter\n" } })).rejects.toThrow(/broken/);
  });

  it("refuses a skill whose name is not its folder's, naming the folder", async () => {
    await expect(checkSkills({ "other-name": { "SKILL.md": GOOD } })).rejects.toThrow(/other-name/);
  });

  it("refuses a folder with no SKILL.md", async () => {
    await expect(checkSkills({ "monthly-sales-review": { "notes.md": "# Notes\n" } })).rejects.toThrow(
      /monthly-sales-review/,
    );
  });

  it("refuses a skill with no metadata.version, because shared skills are versioned", async () => {
    const unversioned = GOOD.replace('metadata:\n  version: "1.0.0"\n', "");
    await expect(checkSkills({ "monthly-sales-review": { "SKILL.md": unversioned } })).rejects.toThrow(/version/);
  });
});

describe("skillsModule", () => {
  it("writes a module that exports exactly the folders' files", () => {
    const folders = { "monthly-sales-review": { "SKILL.md": GOOD } };
    const text = skillsModule(folders);
    expect(text).toContain("export const SHARED_SKILL_FILES");
    expect(exported(text)).toEqual(folders);
  });
});

describe("the step's own skills", () => {
  it("pass the checks, and the generated module holds exactly their files (run npm run build:skills after an edit)", async () => {
    const folders = readSkillFolders(join(import.meta.dirname, "..", "..", "src", "skills"));
    expect(Object.keys(folders)).toEqual(["monthly-sales-review"]);
    await expect(checkSkills(folders)).resolves.toBeUndefined();
    expect(SHARED_SKILL_FILES).toEqual(folders);
  });
});
