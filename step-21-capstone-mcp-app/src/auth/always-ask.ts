// Every connection asks the person. Better Auth remembers an Allow per app, person and company, and skips its consent
// page the next time an app doesn't ask for it. A person who connects again should still see which company they give
// access to and what the app may do, so the authorize endpoint's requests and answers pass through here.

/**
 * Adds `consent` to an authorization request's prompt, so that the consent page shows. A request with prompt=none is
 * left as it is: it asks for no page at all, and refuseSilentCode answers it. Only GET is changed, because the
 * authorize endpoint answers GET only.
 */
export function withConsentPrompt(request: Request): Request {
  const url = new URL(request.url);
  const prompts = new Set((url.searchParams.get("prompt") ?? "").split(" ").filter(Boolean));
  if (request.method !== "GET" || prompts.has("none") || prompts.has("consent")) return request;
  prompts.add("consent");
  url.searchParams.set("prompt", [...prompts].join(" "));
  return new Request(url, request);
}

/**
 * A prompt=none request asks for no page, so nobody can be asked. When Better Auth would still answer it with a code,
 * from an Allow it remembers, the server sends consent_required to the same return address instead, which Better Auth
 * has already checked against the app's registered ones. The code is never sent, and expires unused.
 */
export async function refuseSilentCode(request: Request, response: Response): Promise<Response> {
  const prompts = (new URL(request.url).searchParams.get("prompt") ?? "").split(" ");
  if (!prompts.includes("none")) return response;
  const location = response.headers.get("Location");
  if (location !== null) {
    const target = new URL(location, request.url);
    if (!target.searchParams.has("code")) return response;
    const headers = new Headers(response.headers);
    headers.set("Location", consentRequired(target));
    return new Response(null, { status: response.status, headers });
  }
  // A fetch from a page gets the redirect as JSON instead: { redirect: true, url }.
  if ((response.headers.get("Content-Type") ?? "").includes("application/json")) {
    const body: unknown = await response.clone().json().catch(() => null);
    const url = typeof body === "object" && body !== null && "url" in body ? body.url : undefined;
    if (typeof url === "string" && new URL(url).searchParams.has("code")) {
      return Response.json({ redirect: true, url: consentRequired(new URL(url)) }, { status: response.status });
    }
  }
  return response;
}

/** The return address with consent_required in place of the code, keeping state and iss. */
function consentRequired(target: URL): string {
  const url = new URL(target);
  url.searchParams.delete("code");
  url.searchParams.set("error", "consent_required");
  url.searchParams.set("error_description", "End-User consent is required");
  return url.toString();
}
