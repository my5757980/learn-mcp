import type { McpServer } from "@modelcontextprotocol/server";
import { env } from "cloudflare:workers";
import { z } from "zod";
import { companyName } from "../auth/companies";
import { confirm, confirmationInput, spend } from "../security/confirm";
import { asData } from "../shared/text";
import { withTenant } from "../tenancy/db";
import { type NewInvitation, invite, isMember } from "../tenancy/members";
import { ROLES, type TenantContext } from "../tenant";
import { emailInput } from "./inputs";
import { answer, errorResult, failedCallResult, needsManager } from "./results";

// Invites a person to the caller's company, for managers only. The server sends no email: the answer is a link, which
// the manager sends to the person. They accept on this server's page (src/auth/page-routes.ts), signed in with the
// same email. The company and the inviter come from the verified token, never from an argument.

const NAME = "invite_member";
const TITLE = "Invite a person";

const InviteMemberInput = z.strictObject({
  email: emailInput("The person's email address. They accept by signing in, or signing up, with this same address."),
  role: z
    .enum(ROLES, { error: "role must be staff or manager" })
    .default("staff")
    .describe("What they will be: staff (the default) or manager."),
  confirmation: confirmationInput,
});

const InviteMemberOutput = z.object({
  email: z.string().describe("The invited email address."),
  role: z.enum(ROLES).describe("What the person will be when they accept."),
  link: z.string().describe("The link that the manager sends to the person."),
  // ChatGPT told a manager "Invitation sent successfully", although the text said that the server sends no email.
  sent: z.literal(false).describe("Always false: the server sends no email. The person hears nothing until the manager sends them the link."),
  expires_at: z.string().describe("When the link stops working, in ISO 8601: 48 hours after it was made."),
  replaced_earlier: z.boolean().describe("True when an earlier link for this email stopped working."),
});

/** Registers `invite_member`, for managers only. */
export function registerInviteMember(server: McpServer, ctx: TenantContext): void {
  server.registerTool(
    NAME,
    {
      title: TITLE,
      description:
        "Invites a person to this company by email, as staff (the default) or as a manager. Managers only, and it asks " +
        "the manager to confirm first. The server sends no email: the answer is a link that the manager sends themselves, " +
        "good for 48 hours. Inviting the same email again replaces the earlier link.",
      inputSchema: InviteMemberInput,
      outputSchema: InviteMemberOutput,
      // It cancels an earlier link, and every call makes a new one.
      annotations: { title: TITLE, readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: false },
    },
    async ({ email, role, confirmation }, extra) => {
      if (ctx.role !== "manager") return needsManager("invite people", ctx.role);
      const already = errorResult(`${email} already belongs to this company.`);
      try {
        if (await isMember(ctx, env, email)) return already;
        const company = (await companyName(env.DB, ctx.orgId)) ?? "this company";
        const confirmed = await confirm(extra, ctx, {
          tool: NAME,
          args: { email, role },
          confirmation,
          word: "INVITE",
          summary:
            `This invites ${email} to ${asData(company)} as ${role === "manager" ? "a manager" : "staff"}. ` +
            `${role === "manager" ? "A manager can see and change everything, approve orders and invite others." : "Staff can see the stock, suppliers and orders, record stock and make orders."} ` +
            "Whoever opens the link with that email gets in, and an earlier link for it stops working.",
        });
        if (!confirmed.confirmed) return confirmed.result;
        // The people are in another database than the confirmations, so the confirmation is spent first: if the
        // invitation then fails, the person is asked again, and nobody is ever invited twice on one yes.
        await withTenant(ctx, "write", (db) => spend(db, confirmed.id));
        const outcome = await invite(ctx, env, email, role);
        if (outcome.kind === "already_member") return already;
        const { invitation } = outcome;
        const link = new URL("/accept-invitation", env.BETTER_AUTH_URL);
        link.searchParams.set("id", invitation.id);
        return answer(summarize(invitation, link.href, company), {
          email: invitation.email,
          role: invitation.role,
          link: link.href,
          sent: false,
          expires_at: invitation.expiresAt.toISOString(),
          replaced_earlier: invitation.replacedEarlier,
        });
      } catch (error) {
        return failedCallResult(NAME, ctx, error);
      }
    },
  );
}

/** The link has a line of its own, so that no punctuation after it can end up in the address a client links to. */
function summarize(invitation: NewInvitation, link: string, company: string): string {
  const until = `${invitation.expiresAt.toISOString().slice(0, 16).replace("T", " ")} UTC`;
  return [
    `The invitation for ${invitation.email} to ${asData(company)} as ${invitation.role === "manager" ? "a manager" : "staff"} is ready, but nothing has been sent to them: the server sends no email.`,
    "The manager has to send them this link, for example on WhatsApp:",
    link,
    `It works until ${until}. They must sign in or sign up with ${invitation.email} to accept.${invitation.replacedEarlier ? " The earlier link for this email no longer works." : ""}`,
  ].join("\n");
}
