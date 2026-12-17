// The skills build's pure parts (specs/step-10-skills-over-mcp/research.md R8), kept apart from
// scripts/build-skills.ts so the Node tests can check them (test/build/skills-build.test.ts):
// reading the skill folders, the checks on each skill, and the text of the generated module
// src/skills/shared-skills.generated.ts, which the Worker imports.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { skillEntry } from "@modelcontextprotocol/server/ext/skills";
import { SKILL_BASE_URI } from "../src/skills/addresses.ts";

/** Each skill folder's files: by folder name, then by path inside the folder, such as `SKILL.md`. */
export type SkillFolders = Record<string, Record<string, string>>;

/**
 * The text with LF line endings only. A Windows checkout may hold CRLF. The SDK's parser accepts
 * either, but a digest covers the raw bytes, so this gives the same bytes, and the same digests, on
 * every machine.
 */
export function normalizeLineEndings(text: string): string {
  return text.replace(/\r\n?/g, "\n");
}

/**
 * Every folder directly inside `root`, each with all of its files as UTF-8 text with LF line endings.
 * Every folder counts as a skill, so checkSkills refuses a folder with no SKILL.md rather than the
 * build skipping it. Files directly inside `root`, such as this step's .ts modules, are not skills.
 */
export function readSkillFolders(root: string): SkillFolders {
  const folders: SkillFolders = {};
  for (const name of readdirSync(root).sort()) {
    const path = join(root, name);
    if (statSync(path).isDirectory()) folders[name] = readFiles(path, "");
  }
  return folders;
}

/** The files under `dir`, keyed by their path from the skill's folder, with `/` between parts. */
function readFiles(dir: string, prefix: string): Record<string, string> {
  const files: Record<string, string> = {};
  for (const name of readdirSync(dir).sort()) {
    const path = join(dir, name);
    const key = prefix === "" ? name : `${prefix}/${name}`;
    if (statSync(path).isDirectory()) Object.assign(files, readFiles(path, key));
    else files[key] = normalizeLineEndings(readFileSync(path, "utf8"));
  }
  return files;
}

/**
 * Checks each skill as the SDK will serve it: a SKILL.md whose frontmatter it can read, a name that
 * is the folder's, and a `metadata.version`, because the shared skills are versioned with the code.
 * Throws on the first problem, naming the folder.
 */
export async function checkSkills(folders: SkillFolders): Promise<void> {
  for (const [name, files] of Object.entries(folders)) {
    if (!Object.hasOwn(files, "SKILL.md")) throw new Error(`src/skills/${name}: the folder has no SKILL.md`);
    let metadata: unknown;
    try {
      // The same checks the server's entries pass: frontmatter, name, description and file list.
      const entry = await skillEntry(name, files, { baseUri: SKILL_BASE_URI });
      metadata = entry.frontmatter["metadata"];
    } catch (error) {
      throw new Error(`src/skills/${name}: ${error instanceof Error ? error.message : String(error)}`);
    }
    const version = typeof metadata === "object" && metadata !== null ? (metadata as Record<string, unknown>)["version"] : undefined;
    if (typeof version !== "string" || version === "") {
      throw new Error(`src/skills/${name}: the frontmatter has no metadata.version`);
    }
  }
}

/** The text of src/skills/shared-skills.generated.ts: every skill folder's files, as one constant. */
export function skillsModule(folders: SkillFolders): string {
  return [
    "// Made by `npm run build:skills` (scripts/build-skills.ts) from the folders in src/skills/. Don't",
    "// edit it: edit the folder and build again. Git ignores this file.",
    `export const SHARED_SKILL_FILES: Readonly<Record<string, Readonly<Record<string, string>>>> = ${JSON.stringify(folders, null, 2)};`,
    "",
  ].join("\n");
}
