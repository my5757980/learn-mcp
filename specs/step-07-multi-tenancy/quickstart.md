# Quickstart: Step 07 Multi-Tenant MCP Servers and Databases

Run every command from `step-07-multi-tenancy/`. Commands that create a resource or touch the live
branch wait for the learner's yes.

## 1. Set up (development)

```bash
npm ci
cp .dev.vars.example .dev.vars        # then put a new random BETTER_AUTH_SECRET in it
npx wrangler d1 migrations apply learn-mcp-step-07-auth --local

# The owner strings, written without printing (project and org IDs as in step 06):
echo "DATABASE_OWNER_URL=$(npx -y neonctl@9.13.0 connection-string step-07-dev --project-id <project> --org-id <org> --role-name neondb_owner --database-name neondb < /dev/null)" > .env
echo "SAFFRON_DATABASE_OWNER_URL=$(npx -y neonctl@9.13.0 connection-string step-07-dev --project-id <project> --org-id <org> --role-name neondb_owner --database-name tenant_saffron < /dev/null)" >> .env

npm run db:migrate:all      # both databases, same migration list
npm run db:connector        # new stockroom_app password; writes both local binding lines
npm run db:seed             # the shared demo companies
npm run db:tenant:saffron -- --admin-email <made-up address>   # after that person signs up locally
npm run dev
```

## 2. Test

```bash
npm run typecheck
npm test          # everything, including test/tenancy/
```

The cross-tenant suite alone: `npx vitest run test/tenancy`. It passes only when every attempt to
cross between the shared company and `saffron-retail` fails.

## 3. Check by hand with the MCP Inspector (local `/mcp`)

1. As a shared company's member:
   - `list_my_companies` shows that company as current
   - `get_company_settings` shows PKR, July and no threshold
   - `update_company_settings` is refused
2. As its admin, set `sales_threshold` to `10000`. `list_orders` then marks the orders of 10,000.00
   or more as large.
3. As `saffron-retail`'s admin, `list_orders` shows only Saffron's orders. Then
   `invite_member sara@example.com` gives a link.
4. Sign up as `sara@example.com` on the link's page and accept. Reconnect, and pick Saffron Retail
   Group.
5. As Saffron's admin, `remove_member sara@example.com`. Sara's next call is refused.

## 4. Deploy and live setup (each step after the learner's yes)

1. `npx wrangler d1 create learn-mcp-step-07-auth --location enam`, then apply the migrations
   `--remote`.
2. Make `tenant_saffron` on `step-07` (and on `step-07-dev` for development) with neonctl
   (`databases create --branch … --name tenant_saffron --owner-name neondb_owner`).
3. `npm run db:migrate:all:live`, then `npm run db:connector:live`. This creates or updates both
   Hyperdrive configurations, with caching off.
4. `npx wrangler kv namespace create learn-mcp-step-07-cache`. Put its ID and both Hyperdrive IDs in
   `wrangler.jsonc`.
5. `npx wrangler secret put BETTER_AUTH_SECRET`, then `npm run deploy`.
6. Sign up the made-up test accounts on the live pages, then run `npm run db:seed:live` and
   `npm run db:tenant:saffron:live -- --admin-email <made-up address>`.

## 5. Live checks (claude.ai and ChatGPT)

- `POST /mcp` without a token gets 401.
- Two people, one in a shared company and one in Saffron:
  - each lists orders and sees only their own company's
  - a member's settings change is refused, and an admin's goes through
  - asking for the other company's order number shows only the caller's own order of that number,
    or none
- A person in both companies connects, picks one, reconnects, picks the other, with no loop.
- Which database each company reached:
  - Hyperdrive metrics per configuration, from the GraphQL Analytics API, which counts only
  - as the owner, read-only:
    `SELECT datname, count(*) FROM pg_stat_activity WHERE application_name = 'Cloudflare Hyperdrive' GROUP BY datname;`
- Steps 01 to 06 still answer.
- Save `claude.png` and `chatgpt.png`, cropped.
