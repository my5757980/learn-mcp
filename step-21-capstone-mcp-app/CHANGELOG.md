# Changelog

Every release of Stockroom Inventory, newest first. The version is the one in `package.json` and in the server's
`serverInfo`, and each deploy tags its Worker version `v<version>` ([RELEASE.md](RELEASE.md)). Versions follow
semantic versioning: a patch fixes, a minor adds without breaking a client, and a major renames or removes a tool, or
changes its input in a way that a connected client would notice.

## 0.9.0

The first version, for staging.

- Stock, suppliers and purchase orders of one company, for its staff and its managers, with 26 tools and four screens:
  the stock table, the reorder form, the purchase order card and the dashboard.
- Sign-in, companies, roles and invitations come from the sales assistant of step 20. Its sales code, plans and
  background jobs are gone.
