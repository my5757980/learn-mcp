// The sign-in and consent pages: plain HTML forms with no scripts (research R12;
// specs/step-04-auth/contracts/http-and-mcp.md, section 5).
//
// App names, company names and the signed query all come from outside this code, so every value
// is HTML-escaped where it is written. The pages load nothing and run nothing, and the security
// headers keep them that way, and out of other sites' frames.

/** Escapes a value for HTML text or a double-quoted attribute. */
export function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

/**
 * The headers on every page. There is no form-action directive on purpose: Chrome applies it to
 * the redirect after a form post, which would block the redirect back to the app (research R12).
 *
 * Referrer-Policy is same-origin, not no-referrer: under no-referrer, browsers send `Origin: null`
 * on a form post, so the Origin check would refuse every real sign-in. same-origin keeps the real
 * Origin on posts to this server and still sends nothing to any other site.
 */
const SECURITY_HEADERS = {
  "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'",
  "X-Frame-Options": "DENY",
  "Referrer-Policy": "same-origin",
  "Cache-Control": "no-store",
};

/** A page, with the security headers. */
export function pageResponse(html: string, status = 200): Response {
  return new Response(html, {
    status,
    headers: { "Content-Type": "text/html; charset=utf-8", ...SECURITY_HEADERS },
  });
}

/**
 * A 302 to the next step, with the same headers. Referrer-Policy matters here: the browser follows
 * this redirect to the app with its code, and must not tell the app which page it came from
 * (same-origin sends no Referer to another site).
 */
export function redirectResponse(location: string): Response {
  return new Response(null, { status: 302, headers: { Location: location, ...SECURITY_HEADERS } });
}

const STYLE = `
  body { font: 16px/1.5 system-ui, sans-serif; margin: 0; background: #f5f5f4; color: #1c1917; }
  main { max-width: 26rem; margin: 3rem auto; padding: 2rem; background: #fff; border-radius: 0.75rem; }
  h1 { font-size: 1.4rem; margin-top: 0; }
  h2 { font-size: 1.1rem; margin-top: 2rem; }
  label { display: block; margin: 0.75rem 0; }
  input { display: block; width: 100%; box-sizing: border-box; padding: 0.5rem; margin-top: 0.25rem; font: inherit; }
  button { font: inherit; padding: 0.5rem 1.25rem; margin: 0.5rem 0.5rem 0 0; cursor: pointer; }
  .error { color: #b91c1c; font-weight: 600; }
  .choice { display: flex; gap: 0.5rem; align-items: center; }
  .choice input { display: inline; width: auto; margin: 0; }
  .muted { color: #57534e; font-size: 0.9rem; }
`;

/** A whole page in the shared look: the title, the style and the body, inside <main>. */
export function layout(title: string, body: string): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)} · Stockroom</title>
<style>${STYLE}</style>
</head>
<body>
<main>
${body}
</main>
</body>
</html>`;
}

/** The error line above a form, or nothing. */
export function errorLine(error: string | undefined): string {
  return error === undefined ? "" : `<p class="error" role="alert">${escapeHtml(error)}</p>`;
}

/** The hidden field that carries the signed OAuth query from the page back to the server. */
function oauthField(oauthQuery: string): string {
  return `<input type="hidden" name="oauth_query" value="${escapeHtml(oauthQuery)}">`;
}

/** The sign-in page: sign in, or create an account. Both forms carry the signed query. */
export function renderSignIn(options: { oauthQuery: string; error?: string }): string {
  return layout(
    "Sign in",
    `<h1>Sign in to Stockroom</h1>
${errorLine(options.error)}
<form method="post" action="/sign-in">
${oauthField(options.oauthQuery)}
<label>Email address <input type="email" name="email" autocomplete="username" required></label>
<label>Password <input type="password" name="password" autocomplete="current-password" required></label>
<button type="submit">Sign in</button>
</form>
<h2>New to Stockroom? Create an account</h2>
<form method="post" action="/sign-up">
${oauthField(options.oauthQuery)}
<label>Name <input type="text" name="name" autocomplete="name" maxlength="100" required></label>
<label>Email address <input type="email" name="email" autocomplete="email" required></label>
<label>Password (at least 8 characters) <input type="password" name="password" autocomplete="new-password" minlength="8" required></label>
<button type="submit">Create account</button>
</form>`,
  );
}

/**
 * The company page, for a person in more than one company: one radio button per company, none
 * chosen in advance, so the person picks on purpose.
 */
export function renderChooseCompany(options: {
  companies: { orgId: string; name: string }[];
  oauthQuery: string;
  error?: string;
}): string {
  const choices = options.companies
    .map(
      (company) =>
        `<label class="choice"><input type="radio" name="organizationId" value="${escapeHtml(company.orgId)}" required> ${escapeHtml(company.name)}</label>`,
    )
    .join("\n");
  return layout(
    "Choose a company",
    `<h1>Which company is this connection for?</h1>
${errorLine(options.error)}
<p>You belong to more than one company. The app will read sales data and record orders in the company you choose, and in no other.</p>
<form method="post" action="/choose-company">
${oauthField(options.oauthQuery)}
${choices}
<button type="submit">Continue</button>
</form>`,
  );
}

/**
 * The consent page: which app, from where, for which company, and Allow or Deny. The form carries the
 * company it names, so an Allow can be checked against the company the connection would get.
 */
export function renderConsent(options: {
  appName: string;
  host: string;
  companyName: string;
  orgId: string;
  oauthQuery: string;
}): string {
  return layout(
    "Allow access",
    `<h1>Allow access to your sales data?</h1>
<p>${escapeHtml(options.appName)} wants to read your company's Stockroom sales data and record new orders.</p>
<p>From: ${escapeHtml(options.host)}</p>
<p>Company: ${escapeHtml(options.companyName)}</p>
<p class="muted">If you allow it, the app can read this company's sales data and settings, and record new orders in it. If you are an admin, it can also change the company's settings, and invite, list and remove its members. It can't change or delete the orders already there. Access lasts until you disconnect it.</p>
<form method="post" action="/consent">
${oauthField(options.oauthQuery)}
<input type="hidden" name="organizationId" value="${escapeHtml(options.orgId)}">
<button type="submit" name="accept" value="true">Allow</button>
<button type="submit" name="accept" value="false">Deny</button>
</form>`,
  );
}

/** A page with one short message and no form, for refusals and dead ends. */
export function renderMessage(title: string, message: string): string {
  return layout(title, `<h1>${escapeHtml(title)}</h1>\n<p>${escapeHtml(message)}</p>`);
}
