import type { McpServer } from "@modelcontextprotocol/server";
import { env } from "cloudflare:workers";
import { z } from "zod";
import { companyName } from "../auth/companies";
import { type NewInvitation, invite } from "../tenancy/members";
import type { TenantContext } from "../tenant";
import { asData, errorResult, failedCallResult, needsAdmin } from "./results";
import { refuseOverLimit } from "./write-limit";
import { confirm, confirmationInput } from "../security/confirm";

// Invites a person to the caller's company, for admins only (FR-029, FR-031; contracts/mcp-tools.md;
// research R11). The server sends no email: the answer is a link, which the admin sends to the person.
// The person accepts on this server's page (src/auth/page-routes.ts), signed in with the same email.
// The company and the inviter come from the verified token, never from an argument.

const NAME = "invite_member";
const TITLE = "Invite a person";

const NOT_AN_EMAIL = "email must be an email address, such as sara@example.com";
const EMAIL_TOO_LONG = "email must have at most 254 characters";

/**
 * An email address as both member tools take it: trimmed and lowercased first, so " Sara@Example.COM "
 * and "sara@example.com" are the same person, then checked. Better Auth stores emails lowercased.
 */
export function emailInput(description: string) {
  return z
    .string({ error: NOT_AN_EMAIL })
    .trim()
    .toLowerCase()
    .max(254, { error: EMAIL_TOO_LONG })
    .check(z.email({ error: NOT_AN_EMAIL }))
    .describe(description);
}

// Strict: an argument the tool doesn't have, such as org_id, is refused instead of silently dropped.
export const InviteMemberInput = z.strictObject({
  email: emailInput(
    "The email address of the person to invite. They accept by signing in, or signing up, with this same address.",
  ),
  role: z
    .enum(["member", "admin"], { error: "role must be member or admin" })
    .default("member")
    .describe("The role they get when they accept: member (the default) or admin."),
  // Step 16: for clients without forms, the second call's confirmation (src/security/confirm.ts).
  confirmation: confirmationInput,
});

export const InviteMemberOutput = z.object({
  email: z.string().describe("The invited email address, trimmed and lowercased."),
  role: z.enum(["member", "admin"]).describe("The role the person gets when they accept."),
  link: z.string().describe("The link to send to the person. It opens this server's page for accepting."),
  expires_at: z.string().describe("When the link stops working, in ISO 8601: 48 hours after it was made."),
  replaced_earlier: z.boolean().describe("True when an earlier link for this email stopped working."),
  message: z.string().describe("Who sends the link, and which email must sign in to accept."),
});

/** Registers `invite_member`, which only an admin of the caller's company may use. */
export function registerInviteMember(server: McpServer, ctx: TenantContext): void {
  server.registerTool(
    NAME,
    {
      title: TITLE,
      description:
        "Invites a person to this company by email, as a member (the default) or an admin. Only an admin can. The " +
        "server sends no email: the answer is a link that the admin sends to the person themselves. The person " +
        "opens it, signs in or signs up with this same email, and accepts. The link works for 48 hours. Inviting " +
        "the same email again replaces the earlier link.",
      inputSchema: InviteMemberInput,
      outputSchema: InviteMemberOutput,
      // It cancels an earlier pending link, so destructive, and every call makes a new link, so not
      // idempotent. Only the company's own data, so not open world (SC-014).
      annotations: { title: TITLE, readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: false },
    },
    async ({ email, role, confirmation }, extra) => {
      // Step 11: the change limit first (src/tools/write-limit.ts).
      const refused = await refuseOverLimit(ctx, NAME);
      if (refused) return refused;
      // Refused before any database work.
      if (ctx.role !== "admin") return errorResult(needsAdmin("invite people", ctx.role));
      try {
        const company = (await companyName(env.DB, ctx.orgId)) ?? "this company";
        // Step 16: an invitation lets someone into the company's data, so the person confirms it first.
        const confirmed = await confirm(extra, ctx, {
          tool: NAME,
          args: { email, role },
          confirmation,
          word: "INVITE",
          summary:
            `This invites ${email} to ${asData(company)} as ${role === "admin" ? "an admin" : "a member"}. ` +
            "Whoever accepts the link can see this company's data, and an earlier link for this email stops working.",
        });
        if (!confirmed.confirmed) return confirmed.result;
        const outcome = await invite(ctx, env, email, role);
        if (outcome.kind === "already_member") return errorResult(`${email} is already a member of this company.`);
        const { invitation } = outcome;
        const link = new URL("/accept-invitation", env.BETTER_AUTH_URL);
        link.searchParams.set("id", invitation.id);
        const message =
          `Send this link to ${email} yourself: the server sends no email. They must sign in or sign up with ` +
          `${email} to accept, within 48 hours.`;
        return {
          content: [{ type: "text", text: summarize(invitation, link.href, company) }],
          structuredContent: {
            email: invitation.email,
            role: invitation.role,
            link: link.href,
            expires_at: invitation.expiresAt.toISOString(),
            replaced_earlier: invitation.replacedEarlier,
            message,
          },
        };
      } catch (error) {
        return failedCallResult(NAME, ctx, error);
      }
    },
  );
}

/**
 * The text summary: who, which role, until when, the link, and who must sign in. The link has a line
 * of its own, so no punctuation after it can end up in the address a client turns into a link.
 */
function summarize(invitation: NewInvitation, link: string, company: string): string {
  const until = `${invitation.expiresAt.toISOString().slice(0, 16).replace("T", " ")} UTC`;
  const as = invitation.role === "admin" ? "an admin" : "a member";
  const replaced = invitation.replacedEarlier ? " The earlier link for this email no longer works." : "";
  return [
    `Invitation for ${invitation.email} as ${as} of ${asData(company)}, valid until ${until}.`,
    "Send this link to them yourself; the server sends no email:",
    link,
    `They must sign in or sign up with ${invitation.email} to accept.${replaced}`,
  ].join("\n");
}
