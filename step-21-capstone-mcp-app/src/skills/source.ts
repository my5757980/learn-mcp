// The server's three skills (SEP-2640, Skills over MCP), as the SDK's SkillsExtension asks for them.
//
// everyday-stock-work and weekly-reorder-review are files, the same for everybody. A client that reads skills reads
// their descriptions at the start of every conversation, before any tool: so everyday-stock-work tells it that "cheeni
// kitni bachi hai?" is a question for this server. company-playbook is written for the caller's company on
// each request, from the context that createServer was given. Their addresses name no company, so there is no address
// of another company's playbook to guess or to check. An app without skills loses nothing: get_company gives the same
// playbook, and every tool says for itself how it is used.

import { ProtocolError, ProtocolErrorCode } from "@modelcontextprotocol/server";
import { type Skill, type SkillSource, skillEntry } from "@modelcontextprotocol/server/ext/skills";
import { refuseOverLimits } from "../security/limits";
import { DatabaseUnavailableError, withTenant } from "../tenancy/db";
import { readPlaybook } from "../tenancy/playbook";
import { readSettings } from "../tenancy/settings";
import type { TenantContext } from "../tenant";
import { PLAYBOOK_SKILL, playbookText } from "./company-playbook";
import everydayWork from "./everyday-stock-work/SKILL.md?raw";
import weeklyReview from "./weekly-reorder-review/SKILL.md?raw";

/** Every skill's address starts with this. */
export const SKILL_BASE_URI = "skill://stockroom-inventory/";

const EVERYDAY_SKILL = "everyday-stock-work";
const REVIEW_SKILL = "weekly-reorder-review";
export const EVERYDAY_URI = `${SKILL_BASE_URI}${EVERYDAY_SKILL}/SKILL.md`;
export const REVIEW_URI = `${SKILL_BASE_URI}${REVIEW_SKILL}/SKILL.md`;
export const PLAYBOOK_URI = `${SKILL_BASE_URI}${PLAYBOOK_SKILL}/SKILL.md`;

const MARKDOWN = "text/markdown";

/** A skill's entry: what its first lines say, and its file's address, size and digest. */
const entryOf = (name: string, text: string): Promise<Skill> => skillEntry(name, { "SKILL.md": text }, { baseUri: SKILL_BASE_URI });

/** The playbook's text for the caller's company. It costs a read of the database, so it counts as one of their calls. */
async function ownPlaybook(ctx: TenantContext): Promise<string> {
  const limited = await refuseOverLimits(ctx, "get_company");
  if (limited !== undefined) throw new ProtocolError(ProtocolErrorCode.InternalError, limited.content[0]!.text);
  try {
    return await withTenant(ctx, "read", async (db) => playbookText(await readPlaybook(db), await readSettings(db)));
  } catch (error) {
    if (error instanceof DatabaseUnavailableError) throw new ProtocolError(ProtocolErrorCode.InternalError, error.message);
    const reference = crypto.randomUUID();
    console.error(
      JSON.stringify({ org: ctx.orgId, request: ctx.requestId, event: "playbook.failed", ref: reference, error: error instanceof Error ? error.name : typeof error }),
    );
    throw new ProtocolError(ProtocolErrorCode.InternalError, `The company's playbook can't be read because of a problem on the server. (ref ${reference})`);
  }
}

/** The skills for the caller in `ctx`. An address that is none of the three is answered as not found. */
export function skillSource(ctx: TenantContext): SkillSource {
  return {
    async list() {
      const fixed = [await entryOf(EVERYDAY_SKILL, everydayWork), await entryOf(REVIEW_SKILL, weeklyReview)];
      // Without the database the list is one skill short, and the other two still work.
      const own = await ownPlaybook(ctx).then((text) => entryOf(PLAYBOOK_SKILL, text), () => undefined);
      return { skills: own === undefined ? fixed : [...fixed, own] };
    },
    async get(uri) {
      if (uri === EVERYDAY_URI) return entryOf(EVERYDAY_SKILL, everydayWork);
      if (uri === REVIEW_URI) return entryOf(REVIEW_SKILL, weeklyReview);
      if (uri === PLAYBOOK_URI) return entryOf(PLAYBOOK_SKILL, await ownPlaybook(ctx));
      return undefined;
    },
    async read(uri) {
      if (uri === EVERYDAY_URI) return { text: everydayWork, mimeType: MARKDOWN };
      if (uri === REVIEW_URI) return { text: weeklyReview, mimeType: MARKDOWN };
      if (uri === PLAYBOOK_URI) return { text: await ownPlaybook(ctx), mimeType: MARKDOWN };
      return undefined;
    },
  };
}
