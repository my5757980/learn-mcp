// The sign-in service: Better Auth, running inside this same Worker as the OAuth authorization server for /mcp.
//
// This file must not import "cloudflare:workers": Better Auth's CLI loads it in Node to generate
// the D1 schema (auth-schema.config.ts), and Node can't load that module.

import { cimd } from "@better-auth/cimd";
import { mcp } from "@better-auth/mcp";
import { betterAuth } from "better-auth";
import { APIError } from "better-auth/api";
import { jwt, organization } from "better-auth/plugins";
import { createClientDocumentFetch } from "./client-document-fetch";
import {
  INVITATION_LIFETIME_SECONDS,
  companyForConnection,
  createPersonalCompany,
  ensurePersonalCompany,
  listMemberships,
} from "./companies";
import { hashPassword, verifyPassword } from "./password";
import { TOOL_SCOPE_SET } from "../security/scopes";

/**
 * What the sign-in service needs from the Worker's environment. It is a plain interface, not the
 * generated `Env`, so the schema CLI can build one in Node.
 */
export interface AuthEnv {
  /** D1, used for auth data only: people, companies, memberships, apps, consents, signing keys. */
  DB: D1Database;
  /** The server's public origin, such as https://learn-mcp-step-21.<subdomain>.workers.dev. */
  BETTER_AUTH_URL: string;
  /** Signs sessions and encrypts the token-signing keys. At least 32 random characters. */
  BETTER_AUTH_SECRET: string;
}

/**
 * The organization plugin's HTTP paths, all turned off except `/organization/set-active`, which
 * the company-choice page uses. No client calls the others:
 * - the member tools invite and remove people through the database adapter, with the token's
 *   company and role (src/tenancy/members.ts)
 * - an invited person accepts on this server's own page, which calls accept-invitation on the
 *   server, never over HTTP (src/auth/page-routes.ts)
 * - a company is made in one way only: each person gets one of their own at sign-up
 */
const ORGANIZATION_PATHS_OFF = [
  "/organization/accept-invitation",
  "/organization/add-team-member",
  "/organization/cancel-invitation",
  "/organization/check-slug",
  "/organization/create",
  "/organization/create-role",
  "/organization/create-team",
  "/organization/delete",
  "/organization/delete-role",
  "/organization/get-active-member",
  "/organization/get-active-member-role",
  "/organization/get-full-organization",
  "/organization/get-invitation",
  "/organization/get-organization",
  "/organization/get-role",
  "/organization/has-permission",
  "/organization/invite-member",
  "/organization/leave",
  "/organization/list",
  "/organization/list-invitations",
  "/organization/list-members",
  "/organization/list-roles",
  "/organization/list-team-members",
  "/organization/list-teams",
  "/organization/list-user-invitations",
  "/organization/list-user-teams",
  "/organization/reject-invitation",
  "/organization/remove-member",
  "/organization/remove-team",
  "/organization/remove-team-member",
  "/organization/set-active-team",
  "/organization/update",
  "/organization/update-member-role",
  "/organization/update-role",
  "/organization/update-team",
];

/**
 * The OAuth provider's API for signed-in people to make, change and delete OAuth apps. This step
 * doesn't use it: apps register only with a client ID metadata document or dynamic registration
 *. Left on, it would let anyone with an account make apps with their own settings, such as
 * key and logout addresses this server would later fetch. Turned off in the security review.
 */
const CLIENT_MANAGEMENT_PATHS_OFF = [
  "/oauth2/client/rotate-secret",
  "/oauth2/create-client",
  "/oauth2/delete-client",
  "/oauth2/get-client",
  "/oauth2/get-clients",
  "/oauth2/update-client",
];

/**
 * Every Better Auth path turned off over HTTP (they answer 404). "/token" is the JWT plugin's
 * session-token endpoint: only the OAuth token endpoint may issue tokens here.
 */
export const DISABLED_PATHS = [...ORGANIZATION_PATHS_OFF, ...CLIENT_MANAGEMENT_PATHS_OFF, "/token"];

/** The company the session chose on the company page, if any (the organization plugin's field). */
function activeCompany(session: Record<string, unknown>): string | undefined {
  const active = session.activeOrganizationId;
  return typeof active === "string" ? active : undefined;
}

/**
 * Builds the Better Auth instance. src/index.ts calls this once per request, so no plugin state
 * (such as a cache of client documents) stays in the Worker's memory between requests.
 */
export function createAuth(env: AuthEnv) {
  const origin = env.BETTER_AUTH_URL;
  return betterAuth({
    // Better Auth lives under the default /api/auth, so the token issuer is <origin>/api/auth.
    baseURL: origin,
    secret: env.BETTER_AUTH_SECRET,
    // The Kysely adapter recognizes a D1 binding and talks to it directly.
    database: env.DB,
    // Nothing about this server's users or setup is reported anywhere.
    telemetry: { enabled: false },
    emailAndPassword: {
      enabled: true,
      // Creating an account signs the person in, so the connection carries on to consent.
      autoSignIn: true,
      minPasswordLength: 8,
      // Web Crypto PBKDF2 instead of the default scrypt, to stay inside 10 ms of CPU.
      password: { hash: (password) => hashPassword(password), verify: verifyPassword },
    },
    // Workers set no NODE_ENV, so Better Auth can't tell it runs in production, where it would
    // turn rate limiting on by itself. It is turned on here, with counts in D1, which every copy of
    // the Worker shares, instead of memory, which each copy would keep alone.
    rateLimit: {
      enabled: true,
      storage: "database",
      customRules: {
        "/sign-in/email": { window: 60, max: 10 },
        "/sign-up/email": { window: 60, max: 5 },
      },
    },
    advanced: {
      // Cloudflare sets cf-connecting-ip itself and overwrites any value a client sends, so it is
      // the one header a rate limit can trust here.
      ipAddress: { ipAddressHeaders: ["cf-connecting-ip"] },
    },
    disabledPaths: DISABLED_PATHS,
    databaseHooks: {
      user: {
        create: {
          // Every new account gets a company of its own, with the person as its manager. If this
          // fails, the account still exists, and the next connection repairs the company
          // (postLogin.shouldRedirect below), so the failure is logged and sign-up goes on.
          after: async (user) => {
            try {
              await createPersonalCompany(env.DB, user);
            } catch (error) {
              console.error(`Could not create a personal company at sign-up: ${error instanceof Error ? error.name : "unknown error"}`);
            }
          },
        },
      },
    },
    plugins: [
      // Signs the OAuth access tokens (EdDSA, keys kept in D1). Its own session-token header is off,
      // as the plugin recommends when an OAuth provider issues the tokens.
      jwt({ disableSettingJwtHeader: true }),
      // Companies (tenants) with the roles staff and manager. People can't create companies over
      // HTTP; each person gets one of their own when they sign up.
      //
      // Invitations last 48 hours. This server sends no email and doesn't verify addresses, so
      // accepting can't require a verified one: the link is the only proof, and a manager must send
      // it only to the person invited (SECURITY.md, "Known limits").
      organization({
        creatorRole: "manager",
        allowUserToCreateOrganization: false,
        invitationExpiresIn: INVITATION_LIFETIME_SECONDS,
        requireEmailVerificationOnInvitation: false,
      }),
      // The OAuth authorization server for /mcp. Every token is bound to <origin>/mcp.
      mcp({
        resource: `${origin}/mcp`,
        loginPage: "/sign-in",
        consentPage: "/consent",
        // The provider's default scopes, plus the tools' three (src/security/scopes.ts).
        scopes: ["openid", "profile", "email", "offline_access", ...TOOL_SCOPE_SET],
        // Dynamic client registration stays on as the fallback for apps that don't publish a
        // client ID metadata document. PKCE is required for these apps by default.
        allowDynamicClientRegistration: true,
        allowUnauthenticatedClientRegistration: true,
        // After sign-in and before consent: which company this connection is for.
        postLogin: {
          page: "/choose-company",
          // true sends the person to the company page. One company needs no question. Two or more
          // are asked about on every new connection, until the page's answer comes back with a
          // company the person still belongs to; the library says to check, not trust, that
          // answer. No company at all also goes to the page, which explains it and stops.
          shouldRedirect: async ({ user, session, isContinuation }) => {
            await ensurePersonalCompany(env.DB, user);
            const companies = await listMemberships(env.DB, user.id);
            if (companies.length === 1) return false;
            if (companies.length === 0) return true;
            const chosen = isContinuation ? activeCompany(session) : undefined;
            return !companies.some((company) => company.orgId === chosen);
          },
          // The company this consent and every token from it are for: the only one, or the chosen
          // one if the person is still a member. Anything else stops the connection.
          consentReferenceId: async ({ user, session }) => {
            const company = companyForConnection(await listMemberships(env.DB, user.id), activeCompany(session));
            if (company === null) {
              throw new APIError("FORBIDDEN", { message: "Choose a company you belong to before connecting." });
            }
            return company.orgId;
          },
        },
        // The company goes into every access token, including refreshed ones, as org_id. /mcp
        // reads it from there, never from a tool argument.
        customAccessTokenClaims: ({ referenceId }) => (referenceId ? { org_id: referenceId } : {}),
      }),
      // Client ID metadata documents: the preferred way for apps to register, fetched with
      // our own checked fetcher.
      cimd({ fetchClientMetadataResource: createClientDocumentFetch(), metadataProfile: "mcp-2026-07-28" }),
    ],
  });
}

/** The type of one Better Auth instance, as createAuth builds it. */
export type Auth = ReturnType<typeof createAuth>;
