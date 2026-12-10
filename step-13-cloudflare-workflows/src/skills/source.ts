// The skills this server serves (specs/step-10-skills-over-mcp/contracts/mcp-skills.md), as the
// SkillSource that the SDK's SkillsExtension calls for skills/list, skills/get and resources/read.
//
// createServer builds a new source for every request, with that request's tenant context, so the
// company playbook is built for the caller's company and no one else (research R2). Nothing is kept
// between requests: the playbook is read from the company's own database each time (research R5),
// and the shared skill comes from the files the build embedded.
import { ProtocolError, ProtocolErrorCode } from "@modelcontextprotocol/server";
import { type Skill, type SkillSource, skillEntry } from "@modelcontextprotocol/server/ext/skills";
import { env } from "cloudflare:workers";
import { DatabaseUnavailableError } from "../sales/db";
import { readPlaybook } from "../tenancy/playbook";
import { TenantSetupError } from "../tenancy/router";
import type { TenantContext } from "../tenant";
import { PLAYBOOK_SKILL_NAME, PLAYBOOK_SKILL_URI, SHARED_SKILL_NAME, SHARED_SKILL_URI, SKILL_BASE_URI } from "./addresses";
import { renderPlaybook } from "./company-playbook";
import { SHARED_SKILL_FILES } from "./shared-skills.generated";

/** What skills/get and resources/read answer for the playbook when the company's database is down. */
export const PLAYBOOK_UNAVAILABLE =
  "The company playbook can't be read right now: the company's database didn't answer. Try again in a moment.";

/** The shared skill's files, by path inside its folder, as the build embedded them. */
const SHARED_FILES = SHARED_SKILL_FILES[SHARED_SKILL_NAME];

/**
 * The shared skill's entry: its frontmatter, and each file's address, size and SHA-256 digest. The
 * files are the same in every request, so the entry is too, for every member of every company.
 */
function sharedEntry(): Promise<Skill> {
  return skillEntry(SHARED_SKILL_NAME, SHARED_FILES, { baseUri: SKILL_BASE_URI });
}

/** The shared skill's file at exactly this address, or undefined. */
function sharedFile(uri: string): string | undefined {
  for (const [path, text] of Object.entries(SHARED_FILES)) {
    if (uri === `${SKILL_BASE_URI}${SHARED_SKILL_NAME}/${path}`) return text;
  }
  return undefined;
}

/**
 * The error for a playbook that couldn't be built, logged with the company and the request first.
 * The message never holds a connection detail: the database's own errors stay in the log.
 */
function playbookFailure(ctx: TenantContext, error: unknown): ProtocolError {
  if (error instanceof DatabaseUnavailableError) {
    // The database layer has logged the failure itself, under this same reference.
    console.error(JSON.stringify({ org: ctx.orgId, request: ctx.requestId, event: "playbook_unavailable", ref: error.reference }));
    return new ProtocolError(ProtocolErrorCode.InternalError, PLAYBOOK_UNAVAILABLE);
  }
  // The company's record names a database this server doesn't know: the router's own message,
  // already logged with its reference.
  if (error instanceof TenantSetupError) return new ProtocolError(ProtocolErrorCode.InternalError, error.message);
  const ref = crypto.randomUUID();
  const kind = error instanceof Error ? error.name : typeof error;
  console.error(JSON.stringify({ org: ctx.orgId, request: ctx.requestId, event: "playbook_error", kind, ref }));
  return new ProtocolError(ProtocolErrorCode.InternalError, `The company playbook can't be read because of a problem on the server. (ref ${ref})`);
}

/**
 * The skills for the caller in `ctx`: the company-playbook skill, built from the caller's company's
 * playbook, and the shared monthly-sales-review skill.
 *
 * Addresses are matched exactly, as the entries give them. Any other spelling (another case, a
 * percent-encoded or `..` path, a query, a company's ID anywhere in it) is a skill this server
 * doesn't serve: skills/get answers -32602, and resources/read "not found", with no data. The one
 * exception is resources/read of an address the URL rules fold into one of the two, such as a `..`
 * path or `SKILL://`: the SDK reads the folded address, which is the caller's own file. No address
 * names a company, so there is no other company's playbook to ask for (research R3).
 */
export function skillSource(ctx: TenantContext): SkillSource {
  /**
   * The caller's playbook, read from the company's own database now: its SKILL.md, and its entry,
   * built from that same text. Any failure is logged once and becomes a ProtocolError.
   */
  async function playbook(): Promise<{ text: string; entry: Skill }> {
    try {
      const read = await readPlaybook(ctx, env);
      const text = renderPlaybook(read.playbook, read.currency);
      return { text, entry: await skillEntry(PLAYBOOK_SKILL_NAME, { "SKILL.md": text }, { baseUri: SKILL_BASE_URI }) };
    } catch (error) {
      throw playbookFailure(ctx, error);
    }
  }

  return {
    // One page with every skill, so there is never a next cursor to follow. When the playbook can't
    // be read, the list goes out without it: the extension allows a partial list, and the failure
    // is already logged. The shared skill never needs the database.
    async list() {
      const shared = await sharedEntry();
      const own = await playbook().catch(() => undefined);
      return { skills: own === undefined ? [shared] : [own.entry, shared] };
    },
    async get(uri) {
      if (uri === PLAYBOOK_SKILL_URI) return (await playbook()).entry;
      if (uri === SHARED_SKILL_URI) return sharedEntry();
      return undefined;
    },
    async read(uri) {
      if (uri === PLAYBOOK_SKILL_URI) return { text: (await playbook()).text, mimeType: "text/markdown" };
      const shared = sharedFile(uri);
      return shared === undefined ? undefined : { text: shared, mimeType: "text/markdown" };
    },
  };
}
