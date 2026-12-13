// The page where an invited person accepts an invitation (specs/step-07-multi-tenancy/contracts/
// pages.md; FR-030, FR-031). Its routes are in src/auth/page-routes.ts, beside step 06's pages, and it
// has their look, their headers and their escaping. It is a browser page with a session cookie: it
// never sees an MCP token.

import { errorLine, escapeHtml, layout } from "./pages";

/** The page's path. */
export const INVITATION_PATH = "/accept-invitation";

/** For a link with no ID, or with one that isn't a safe ID. */
export const INVITATION_NOT_VALID = "This invitation link isn't valid.";

/**
 * One message for every invitation the signed-in person can't use: unknown, accepted, canceled,
 * expired, or for another email. It names no company, so a link tells no one else anything.
 */
export const INVITATION_REFUSED =
  "This invitation can't be used by the account you're signed in with. Ask the company's admin for a new link.";

/** The page's address for one invitation. */
export function invitationPath(id: string): string {
  return `${INVITATION_PATH}?id=${encodeURIComponent(id)}`;
}

/** What the page says once the person has joined. */
export function acceptedMessage(company: string, role: string): string {
  return (
    `You are now a member of ${company} as ${role}. To use it in Claude or ChatGPT, disconnect the Stockroom ` +
    `server, connect it again, and pick ${company}.`
  );
}

/** The hidden fields a form on this page carries: the invitation, and what the form does. */
function hiddenFields(id: string, action?: "sign-in" | "sign-up"): string {
  const idField = `<input type="hidden" name="id" value="${escapeHtml(id)}">`;
  return action === undefined ? idField : `${idField}\n<input type="hidden" name="action" value="${action}">`;
}

/**
 * For a visitor with no session: sign in, or create an account, and come back to this page. It names
 * no company: the visitor hasn't shown yet that the invitation is theirs.
 */
export function renderInvitationSignIn(options: { id: string; error?: string }): string {
  return layout(
    "Accept an invitation",
    `<h1>Sign in to accept your invitation</h1>
${errorLine(options.error)}
<p>Use the email address the invitation was sent to.</p>
<form method="post" action="${INVITATION_PATH}">
${hiddenFields(options.id, "sign-in")}
<label>Email address <input type="email" name="email" autocomplete="username" required></label>
<label>Password <input type="password" name="password" autocomplete="current-password" required></label>
<button type="submit">Sign in</button>
</form>
<h2>New to Stockroom? Create an account</h2>
<form method="post" action="${INVITATION_PATH}">
${hiddenFields(options.id, "sign-up")}
<label>Name <input type="text" name="name" autocomplete="name" maxlength="100" required></label>
<label>Email address <input type="email" name="email" autocomplete="email" required></label>
<label>Password (at least 8 characters) <input type="password" name="password" autocomplete="new-password" minlength="8" required></label>
<button type="submit">Create account</button>
</form>`,
  );
}

/** For the invited person: the company, the role and the email, and one button to accept. */
export function renderInvitation(options: { id: string; companyName: string; role: string; email: string }): string {
  const company = escapeHtml(options.companyName);
  return layout(
    "Accept an invitation",
    `<h1>Join ${company} on Stockroom?</h1>
<p>You are invited to join ${company} as ${escapeHtml(options.role)}.</p>
<p>Invitation for: ${escapeHtml(options.email)}</p>
<p class="muted">After you accept, connect the Stockroom server again in Claude or ChatGPT and pick this company to work in it.</p>
<form method="post" action="${INVITATION_PATH}">
${hiddenFields(options.id)}
<button type="submit" name="action" value="accept">Accept</button>
</form>`,
  );
}

/**
 * The refusal, with a way out for a person signed in with another of their accounts: sign out here,
 * then sign in with the one the invitation was sent to.
 */
export function renderInvitationRefused(options: { id: string }): string {
  return layout(
    "Invitation can't be used",
    `<h1>${escapeHtml("This invitation can't be used")}</h1>
<p>${escapeHtml(INVITATION_REFUSED)}</p>
<p class="muted">If it was sent to another of your email addresses, sign out and sign in with that one.</p>
<form method="post" action="${INVITATION_PATH}">
${hiddenFields(options.id)}
<button type="submit" name="action" value="sign-out">Use another account</button>
</form>`,
  );
}
