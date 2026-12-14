import type { McpServer } from "@modelcontextprotocol/server";
import { env } from "cloudflare:workers";
import { z } from "zod";
import { type EmbedTexts, EmbeddingError, embed } from "../retrieval/embed";
import { LIMITS, SplitError, splitRules } from "../retrieval/split";
import { replaceDocument } from "../retrieval/store";
import { withTenant } from "../tenancy/router";
import type { TenantContext } from "../tenant";
import { type ToolResult, asData, embeddingFailedResult, errorResult, failedCallResult, needsAdmin } from "./results";
import { refuseOverLimit } from "./write-limit";
import { type Confirmation, confirm, confirmationInput } from "../security/confirm";
import type { InputRequiredResult } from "@modelcontextprotocol/server";

// Adds a policy document to the caller's company, or replaces the one with the same ID (FR-016 to
// FR-018; contracts/mcp-tools.md). Admins only: the role is the one read from D1 on this request.
// The order matters: role and limits first, so a refused call costs no embedding; then every rule
// is embedded; then one write transaction deletes the old rules, keeps the document row and adds the
// new rules, so a search never sees a mix, and any failure leaves the previous version as it was.

const NAME = "add_policy_document";
const TITLE = "Add or replace a policy document";

export const AddPolicyDocumentInput = z.strictObject({
  document_id: z
    .string({ error: "document_id must be text" })
    .regex(/^[a-z0-9][a-z0-9-]{0,62}$/, {
      error: "document_id must be lower-case letters, digits and hyphens, at most 63, starting with a letter or digit",
    })
    .describe("The document's ID, such as discounts. A document with the same ID is replaced."),
  title: z
    .string({ error: "title must be text" })
    .trim()
    .min(1, { error: "title must not be empty" })
    .max(120, { error: "title must be at most 120 characters" })
    .describe("The document's title, such as Discount policy."),
  text: z
    .string({ error: "text must be text" })
    .min(1, { error: "text must not be empty" })
    .max(LIMITS.characters, { error: "text must be at most 20,000 characters" })
    .describe("The document: each rule on its own line, numbered 1., 2., 3. At most 50 rules of 1,000 characters."),
  // Step 16: for clients without forms, the second call's confirmation (src/security/confirm.ts).
  confirmation: confirmationInput,
});

export const AddPolicyDocumentOutput = z.object({
  document: z.string().describe("The document's ID."),
  title: z.string(),
  passages: z.int().describe("How many rules were stored, one passage each."),
  replaced: z.boolean().describe("True when a previous version was replaced."),
  previous_passages: z.int().describe("How many rules the previous version had, or 0."),
});

/** Registers `add_policy_document`. Every member sees it; only admins may use it. */
export function registerAddPolicyDocument(server: McpServer, ctx: TenantContext): void {
  server.registerTool(
    NAME,
    {
      title: TITLE,
      description:
        "Adds a policy document to this company, or replaces the one with the same ID. Write each rule on its own " +
        "line, numbered 1., 2., 3. The document is split into one passage per rule for search_sales_policy. Only " +
        "company admins can use this.",
      inputSchema: AddPolicyDocumentInput,
      outputSchema: AddPolicyDocumentOutput,
      annotations: { title: TITLE, readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
    },
    async ({ confirmation, ...args }, extra) => {
      // Step 11: the change limit first (src/tools/write-limit.ts).
      const refused = await refuseOverLimit(ctx, NAME);
      if (refused) return refused;
      // Step 16: the person confirms, once the rules are known to be valid and before anything is embedded.
      return runAddPolicyDocument(args, ctx, (texts) => embed(env, texts), (summary) =>
        confirm(extra, ctx, { tool: NAME, args, confirmation, word: "PUBLISH", summary }),
      );
    },
  );
}

/** The tool's work, with the embedder as an argument so a test can count its calls or make it fail. */
// Without `approve` (a test of the work) the answer is always a tool result.
export function runAddPolicyDocument(
  input: Omit<z.infer<typeof AddPolicyDocumentInput>, "confirmation">,
  ctx: TenantContext,
  embedTexts: EmbedTexts,
): Promise<ToolResult>;
export function runAddPolicyDocument(
  input: Omit<z.infer<typeof AddPolicyDocumentInput>, "confirmation">,
  ctx: TenantContext,
  embedTexts: EmbedTexts,
  approve: (summary: string) => Promise<Confirmation>,
): Promise<ToolResult | InputRequiredResult>;
export async function runAddPolicyDocument(
  { document_id, title, text }: Omit<z.infer<typeof AddPolicyDocumentInput>, "confirmation">,
  ctx: TenantContext,
  embedTexts: EmbedTexts,
  // Step 16: asks the person to confirm; the MCP tool always passes it, a test of the work may leave it out.
  approve?: (summary: string) => Promise<Confirmation>,
): Promise<ToolResult | InputRequiredResult> {
  if (ctx.role !== "admin") return errorResult(needsAdmin("add policy documents", ctx.role));
  let passages: ReturnType<typeof splitRules>["passages"];
  try {
    passages = splitRules(text).passages;
  } catch (error) {
    if (error instanceof SplitError) return errorResult(error.message);
    return failedCallResult(NAME, ctx, error);
  }
  if (approve !== undefined) {
    const rules = passages.length === 1 ? "1 rule" : `${passages.length} rules`;
    const confirmed = await approve(
      `This saves the policy document ${document_id}, titled ${asData(title)}, with ${rules} that search_sales_policy ` +
        `shows everyone in this company, replacing any document with the ID ${document_id}.`,
    );
    if (!confirmed.confirmed) return confirmed.result;
  }
  let vectors: number[][];
  try {
    vectors = await embedTexts(passages.map((p) => p.content));
  } catch (error) {
    if (error instanceof EmbeddingError) {
      return embeddingFailedResult(NAME, ctx, "The document couldn't be embedded, so nothing was changed. Try again in a minute.");
    }
    return failedCallResult(NAME, ctx, error);
  }
  try {
    const result = await withTenant(ctx, env, "write", (db) => replaceDocument(db, document_id, title, passages, vectors));
    const what = result.replaced
      ? `Replaced ${document_id} (it had ${result.previousPassages} rules) with ${result.passages} rules.`
      : `Added ${document_id} with ${result.passages} rules.`;
    return {
      content: [{ type: "text", text: `${what} search_sales_policy can find them now.` }],
      structuredContent: {
        document: document_id,
        title,
        passages: result.passages,
        replaced: result.replaced,
        previous_passages: result.previousPassages,
      },
    };
  } catch (error) {
    return failedCallResult(NAME, ctx, error);
  }
}
