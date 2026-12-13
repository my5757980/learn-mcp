# Changelog

Every release of the step 18 server, newest first. The version is the one in `package.json` and in
the server's `serverInfo`, and each deploy tags its Worker version `v<version>` ([RELEASE.md](RELEASE.md)).
Versions follow semantic versioning: a patch fixes, a minor adds without breaking a client, and a major
renames or removes a tool or changes its schema in a way a connected client would notice.

## 1.0.1

No change for people using a client: only `serverInfo` reports 1.0.1. This release rehearsed the
gradual rollout and the rollback on production (RELEASE.md, NOTES.md).

## 1.0.0

The first release on staging and production: step 17's server, moved to the Cloudflare CLI.

- Three modes in `cloudflare.config.ts`: development and test on this computer, staging, and
  production. Each has its own Worker, D1 sign-in database, KV cache, Hyperdrive configurations, Neon
  branch, queues and Workflow, and none of them is shared with another mode or with step 17.
- Builds go through Cloudflare's Vite plugin, deploys through `cf deploy`, and Wrangler is gone.
- `serverInfo` now reports the release version.
- For clients nothing else changes: the same 28 tools, 4 widgets and skills as step 17.
