# Changelog

Every release of the step 18 server, newest first. The version is the one in `package.json` and in
the server's `serverInfo`, and each deploy tags its Worker version `v<version>` ([RELEASE.md](RELEASE.md)).
Versions follow semantic versioning: a patch fixes, a minor adds without breaking a client, and a major
renames or removes a tool or changes its schema in a way a connected client would notice.

## 1.0.1

No change for people using a client: only `serverInfo` reports 1.0.1. This release rehearsed the
gradual rollout and the rollback on production (RELEASE.md, NOTES.md).

The scripts that release and check the server changed with it. They run on the computer that releases,
not in the Worker (added on 21 December 2026, after the review of this release,
[verification/review-1.0.1.md](verification/review-1.0.1.md)):

- `scripts/isolation-live.ts` no longer compares order numbers across the two companies, because they
  repeat by design (each company counts its own orders). It places a new order in company A instead and
  checks that company B never sees it.
- `scripts/live-sign-in.ts` sends its page requests the way a browser does, not with `fetch`, so Better
  Auth answers with the same redirects that people get.
- The deploy and rollout scripts drop the `^` that npm on Windows leaves in an argument.
- `environments.ts` holds the IDs of the staging and production resources in place of the `NOT_CREATED`
  placeholders.

## 1.0.0

The first release on staging and production: step 17's server, moved to the Cloudflare CLI.

- Three modes in `cloudflare.config.ts`: development and test on this computer, staging, and
  production. Each has its own Worker, D1 sign-in database, KV cache, Hyperdrive configurations, Neon
  branch, queues and Workflow, and none of them is shared with another mode or with step 17.
- Builds go through Cloudflare's Vite plugin, deploys through `cf deploy`, and Wrangler is gone.
- `serverInfo` now reports the release version.
- For clients nothing else changes: the same 28 tools, 4 widgets and skills as step 17.
