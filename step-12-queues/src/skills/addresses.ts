// Where this server's skills live (specs/step-10-skills-over-mcp/contracts/mcp-skills.md). It has no
// imports, so the build script (scripts/skill-files.ts) and the Worker share it.
//
// The addresses are the same for every company: none of them names a company (research R3). The
// company playbook's content depends on the caller, never its address, so there is no address of
// "another company's playbook" to guess, parse or check.

/** Every skill file's address starts with this. */
export const SKILL_BASE_URI = "skill://stockroom/";

/** The skill shared by every member and admin of every company, kept in src/skills/monthly-sales-review/. */
export const SHARED_SKILL_NAME = "monthly-sales-review";

/** The skill built on each request for the caller's company (src/skills/company-playbook.ts). */
export const PLAYBOOK_SKILL_NAME = "company-playbook";

/** The address of the shared skill's only file. */
export const SHARED_SKILL_URI = `${SKILL_BASE_URI}${SHARED_SKILL_NAME}/SKILL.md`;

/** The address of the company playbook's only file. */
export const PLAYBOOK_SKILL_URI = `${SKILL_BASE_URI}${PLAYBOOK_SKILL_NAME}/SKILL.md`;
