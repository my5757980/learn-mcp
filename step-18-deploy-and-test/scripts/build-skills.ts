// npm run build:skills (specs/step-10-skills-over-mcp/research.md R8). Checks every skill folder in
// src/skills/ as the SDK will serve it, then writes src/skills/shared-skills.generated.ts, which the
// Worker imports. The skills reach the Worker as text in the same way under `wrangler deploy` and in
// the tests. `dev`, `test`, `deploy` and `typecheck` run it first, as they run build:widgets.
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { checkSkills, readSkillFolders, skillsModule } from "./skill-files.ts";

const SKILLS = join(import.meta.dirname, "..", "src", "skills");
const MODULE = join(SKILLS, "shared-skills.generated.ts");

const folders = readSkillFolders(SKILLS);
// A bad skill stops the build here, before the module is written, so nothing broken is deployed.
await checkSkills(folders);
writeFileSync(MODULE, skillsModule(folders));
for (const [name, files] of Object.entries(folders)) {
  const bytes = Object.values(files).reduce((total, text) => total + Buffer.byteLength(text), 0);
  console.log(`${name}: ${Object.keys(files).length} file(s), ${bytes} bytes`);
}
