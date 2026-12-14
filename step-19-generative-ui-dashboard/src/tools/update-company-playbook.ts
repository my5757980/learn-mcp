import type { McpServer } from "@modelcontextprotocol/server";
import { env } from "cloudflare:workers";
import { z } from "zod";
import { OrderOutcomeUnknownError } from "../sales/db";
import { type CompanyPlaybook, PLAYBOOK_LIMITS, PLAYBOOK_PARTS, type PlaybookPart, type SavedPlaybook, savePlaybook } from "../tenancy/playbook";
import { CURRENCIES, type Currency, THRESHOLD_PATTERN } from "../tenancy/settings";
import type { TenantContext } from "../tenant";
import { errorResult, failedCallResult, formatMoney, needsAdmin } from "./results";
import { refuseOverLimit } from "./write-limit";
import { confirm, confirmationInput } from "../security/confirm";

// Changes the caller's company's playbook (User Story 3, FR-013 to FR-016; contracts/mcp-tools.md;
// research R9 and R10). Only an admin can: the role is the one the /mcp guard read from D1 on this
// request, so a demotion shows on the next call. The company and the person who made the change
// come from the verified token, never from an argument. Saving the same values twice leaves the same
// playbook, so the tool is idempotent, but it overwrites values, so it is destructive.
//
// The terms and steps are text an admin types, which the company-playbook skill then shows to the
// model, so each one is checked before anything is saved (research R9): trimmed, one line of 1 to
// 200 characters, well-formed, and free of control characters, line and paragraph separators and
// bidirectional controls. A refusal names the field, the item and the limit, never the text itself.

const NAME = "update_company_playbook";
const TITLE = "Change the company playbook";

/** The last line of every answer that saved, or found nothing to save. */
const NEXT_REQUEST = "The company-playbook skill shows the new values from the next request.";

const REVENUE_ERROR =
  'monthly_revenue_target must be an amount above 0, as text with up to 12 digits and up to 2 decimals, such as "2500000" or ' +
  '"2500000.50", or null to clear it';
const ORDERS_ERROR = "monthly_order_target must be a whole number from 1 to 100,000, or null to clear it";

/** Unicode tag characters, U+E0000 to U+E007F: no one sees them, but a model can read them as text. */
const TAG_CHARACTERS = new RegExp(`[${String.fromCodePoint(0xe0000)}-${String.fromCodePoint(0xe007f)}]`, "u");

/** What an item may not hold, and what the refusal says about it. Checked after well-formedness. */
const FORBIDDEN: readonly [pattern: RegExp, says: string][] = [
  [/\p{Cc}/u, "has a control character, such as a line break or a tab; each must be one line of text"],
  [/[\p{Zl}\p{Zp}]/u, "has a line or paragraph separator; each must be one line of text"],
  [
    /\p{Bidi_Control}/u,
    "has a bidirectional text control, such as U+202E or U+200F, which can make text show differently from what it says",
  ],
  [TAG_CHARACTERS, "has an invisible tag character (U+E0000 to U+E007F), which no one sees but a model can read"],
];

/** The first rule a trimmed item breaks, or undefined. `others` are the items before it. */
function itemProblem(item: string, others: readonly string[]): string | undefined {
  if (!item.isWellFormed()) return "isn't well-formed Unicode: it has a lone surrogate";
  // Characters, as the database's char_length counts them: an emoji is one, not two.
  const length = [...item].length;
  if (length === 0) return `is empty; each needs 1 to ${PLAYBOOK_LIMITS.entryCharacters} characters`;
  if (length > PLAYBOOK_LIMITS.entryCharacters) return `is ${length} characters; the most is ${PLAYBOOK_LIMITS.entryCharacters}`;
  for (const [pattern, says] of FORBIDDEN) if (pattern.test(item)) return says;
  const first = others.indexOf(item);
  return first === -1 ? undefined : `repeats item ${first + 1}; each must be different`;
}

/** One of the two lists: its items trimmed, then each checked. */
function entryList(field: "product_terms" | "sign_off_steps", most: number, description: string) {
  const notAList = `${field} must be a list of text items, or [] to clear it`;
  return z
    .array(z.string({ error: notAList }).trim(), { error: notAList })
    .max(most, { error: (issue) => `${field} has ${(issue.input as unknown[]).length} items; the most is ${most}` })
    .superRefine((items, ctx) => {
      for (const [index, item] of items.entries()) {
        const problem = itemProblem(item, items.slice(0, index));
        if (problem !== undefined) ctx.addIssue({ code: "custom", message: `${field} item ${index + 1} ${problem}`, input: items });
      }
    })
    .optional()
    .describe(description);
}

// Strict: an argument the tool doesn't have, such as org_id, is refused instead of silently dropped.
export const UpdateCompanyPlaybookInput = z
  .strictObject({
    monthly_revenue_target: z
      .string({ error: REVENUE_ERROR })
      .regex(THRESHOLD_PATTERN, { error: REVENUE_ERROR })
      // Above zero: at least one digit that isn't 0.
      .refine((amount) => /[1-9]/.test(amount), { error: REVENUE_ERROR })
      .nullable()
      .optional()
      .describe(
        `The company's monthly revenue target, in its own currency: text with up to two decimals, such as "2500000". null clears it.`,
      ),
    monthly_order_target: z
      .int({ error: ORDERS_ERROR })
      .min(1, { error: ORDERS_ERROR })
      .max(PLAYBOOK_LIMITS.orderTarget, { error: ORDERS_ERROR })
      .nullable()
      .optional()
      .describe("The company's monthly target for the number of orders: a whole number from 1 to 100,000. null clears it."),
    product_terms: entryList(
      "product_terms",
      PLAYBOOK_LIMITS.productTerms,
      'The product terms, in order: at most 10, each one line of at most 200 characters, such as "Net 30 for distributors". ' +
        "The list replaces the stored one, and [] clears it.",
    ),
    sign_off_steps: entryList(
      "sign_off_steps",
      PLAYBOOK_LIMITS.signOffSteps,
      'Who must approve what, in order: at most 8 steps, each one line of at most 200 characters, such as "The regional manager ' +
        'approves any order over 500,000". The list replaces the stored one, and [] clears it.',
    ),
    // Step 16: for clients without forms, the second call's confirmation (src/security/confirm.ts).
    confirmation: confirmationInput,
  })
  .refine((input) => PLAYBOOK_PARTS.some((part) => input[part] !== undefined), {
    error: "Give at least one of monthly_revenue_target, monthly_order_target, product_terms or sign_off_steps.",
  });

export const UpdateCompanyPlaybookOutput = z.object({
  monthly_revenue_target: z.string().nullable().describe("The monthly revenue target, with two decimals, in `currency`; null when not set."),
  monthly_order_target: z.int().nullable().describe("The monthly target for the number of orders; null when not set."),
  product_terms: z.array(z.string()).describe("The product terms, in order, as the company typed them."),
  sign_off_steps: z.array(z.string()).describe("The sign-off steps, in order, as the company typed them."),
  currency: z.enum(CURRENCIES).describe("The currency of the revenue target, from the company's settings. Nothing is converted."),
  updated_at: z.string().nullable().describe("The UTC date (YYYY-MM-DD) of the last change; null when the playbook was never set."),
  changed: z.array(z.enum(PLAYBOOK_PARTS)).describe("The parts whose value changed. Empty when they already had these values."),
});

/** Registers `update_company_playbook`, which only an admin of the caller's company may use. */
export function registerUpdateCompanyPlaybook(server: McpServer, ctx: TenantContext): void {
  server.registerTool(
    NAME,
    {
      title: TITLE,
      description:
        "Changes this company's playbook: its monthly targets, product terms and sign-off steps, which the company-playbook " +
        "skill shows to everyone in the company. Only an admin can. Send only the parts that change: a part left out keeps " +
        "its value, null clears a target, and a list you send replaces that whole list, so load the company-playbook skill " +
        "first (or ask the person) to keep the entries that stay. Each term or step is one line of at most 200 characters, " +
        "stored and shown as the company's data. Confirm the new values with the person before calling. " +
        "monthly_revenue_target is also the threshold of the sales.threshold_reached event: the first order or import " +
        "that takes the current month's sales to it raises that event once for the month and target.",
      inputSchema: UpdateCompanyPlaybookInput,
      outputSchema: UpdateCompanyPlaybookOutput,
      // It overwrites values, so destructive; the same call twice leaves the same playbook, so
      // idempotent. Only the company's own data, so not open world.
      annotations: { title: TITLE, readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
    },
    async ({ confirmation, ...input }, extra) => {
      // Step 11: the change limit first (src/tools/write-limit.ts).
      const refused = await refuseOverLimit(ctx, NAME);
      if (refused) return refused;
      // Refused before any database work.
      if (ctx.role !== "admin") return errorResult(`${needsAdmin("change this company's playbook", ctx.role)} Nothing was changed.`);
      // Step 16: the playbook is the whole company's, so the person confirms the change first.
      const parts = PLAYBOOK_PARTS.filter((part) => input[part] !== undefined);
      const confirmed = await confirm(extra, ctx, {
        tool: NAME,
        args: input,
        confirmation,
        word: "CHANGE",
        summary: `This replaces these parts of the company playbook, which everyone's assistant follows: ${parts.join(", ")}.`,
      });
      if (!confirmed.confirmed) return confirmed.result;
      try {
        const saved = await savePlaybook(ctx, env, input);
        return {
          content: [{ type: "text", text: summarize(saved) }],
          structuredContent: { ...saved.playbook, currency: saved.currency, changed: saved.changed },
        };
      } catch (error) {
        // The answer to COMMIT was lost, so the save may or may not have happened. Saving the same
        // values again is harmless, so the message says to check or simply retry.
        if (error instanceof OrderOutcomeUnknownError) {
          return errorResult(
            "The sales database stopped answering while the playbook was being saved, so it may or may not have been " +
              `saved. Load the company-playbook skill to check, or send the same change again. (ref ${error.reference})`,
          );
        }
        return failedCallResult(NAME, ctx, error);
      }
    },
  );
}

/** The text summary: each changed part, its new value and what it was; or that nothing changed. */
function summarize({ before, playbook, currency, changed }: SavedPlaybook): string {
  if (changed.length === 0) return `Nothing changed: those are already this company's playbook values. ${NEXT_REQUEST}`;
  return `Saved. ${changed.map((part) => describeChange(part, before, playbook, currency)).join(" ")} ${NEXT_REQUEST}`;
}

/**
 * One changed part, in words: its new value and what it was. A list shows every entry, old and new,
 * so a list sent without some of its entries can be put back by sending the old ones again.
 */
function describeChange(part: PlaybookPart, before: CompanyPlaybook, after: CompanyPlaybook, currency: Currency): string {
  if (part === "monthly_revenue_target") {
    const was = before.monthly_revenue_target === null ? "was not set" : `was ${formatMoney(before.monthly_revenue_target, currency)}`;
    return after.monthly_revenue_target === null
      ? `Monthly revenue target cleared (${was}).`
      : `Monthly revenue target: ${formatMoney(after.monthly_revenue_target, currency)} (${was}).`;
  }
  if (part === "monthly_order_target") {
    const was = before.monthly_order_target === null ? "was not set" : `was ${orders(before.monthly_order_target)}`;
    return after.monthly_order_target === null
      ? `Monthly order target cleared (${was}).`
      : `Monthly order target: ${orders(after.monthly_order_target)} (${was}).`;
  }
  const label = part === "product_terms" ? "Product terms" : "Sign-off steps";
  const was = before[part].length === 0 ? "none" : quotedList(before[part]);
  if (after[part].length === 0) return `${label} cleared (was ${was}).`;
  return `${label}: ${quotedList(after[part])} (was ${was}).`;
}

/**
 * A list's entries, each quoted as JSON, as the company-playbook skill shows them, so no entry can
 * pass for the answer's own words: "Net 30", "2% 10, net 30".
 */
function quotedList(items: readonly string[]): string {
  return items.map((item) => JSON.stringify(item)).join(", ");
}

/** An order count with its noun: "1 order", "40 orders". */
function orders(count: number): string {
  return count === 1 ? "1 order" : `${count} orders`;
}
