import type { Client } from "@modelcontextprotocol/client";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type FormData, edit, initialState, startSending } from "../widgets/order-form/form-state";
import { type OrdersOutput, nextPageArguments } from "../widgets/orders-table/paging";
import { type SalesSummaryView, nextSummaryArguments } from "../widgets/sales-chart/bars";
import { loadFixtureCompany } from "./fixtures/sales";
import { call, connectClient } from "./helpers/mcp-client";
import { ownerClient, uniqueOrgId } from "./helpers/pg";
import { seedPerson } from "./helpers/seed";

// The screens' own calls (contracts/screens-and-ci.md): the arguments each screen builds from a
// tool's result go to the real tool here, through a real MCP client, so a renamed key, a wrong
// type or a cursor the tool can't read fails a test instead of a click in a live chat. One company
// made for this file from fixture A (test/fixtures/sales.ts); nothing else changes.

let owner: pg.Client;
let rep: Client;

beforeAll(async () => {
  owner = await ownerClient();
  const orgId = uniqueOrgId("screen-args");
  await loadFixtureCompany(owner, orgId, "A");
  const { token } = await seedPerson({ userId: "screen_args_rep", orgId, role: "member" });
  rep = await connectClient("modern", { token });
});

afterAll(async () => {
  await rep?.close().catch(() => {});
  await owner?.end();
});

describe("the arguments the screens build, sent to the real tools", () => {
  it("Show more: the next page's arguments get the next page from list_orders, with the same filters", async () => {
    // Fixture A's customer 1 has orders 105, 103 and 101, newest first.
    const first = await call(rep, "list_orders", { customer_id: 1, page_size: 1 });
    expect(first.isError, first.text).toBe(false);
    const page = first.structured as unknown as OrdersOutput;
    expect(page.orders.map((order) => order.order_id)).toEqual([105]);
    const next = await call(rep, "list_orders", nextPageArguments(page));
    expect(next.isError, next.text).toBe(false);
    const more = next.structured as unknown as OrdersOutput;
    expect(more.orders.map((order) => order.order_id)).toEqual([103]);
    expect(more.filters).toEqual(page.filters);
  });

  it("Regrouping: get_sales_summary takes another grouping over the same months, with the model's limit", async () => {
    const first = await call(rep, "get_sales_summary", { group_by: "month", from_month: "2026-01", to_month: "2026-02", limit: 2 });
    expect(first.isError, first.text).toBe(false);
    const view = first.structured as unknown as SalesSummaryView;
    const next = await call(rep, "get_sales_summary", nextSummaryArguments(view, "customer", 2));
    expect(next.isError, next.text).toBe(false);
    const regrouped = next.structured as unknown as SalesSummaryView;
    expect(regrouped.group_by).toBe("customer");
    expect(regrouped.period).toEqual(view.period);
    // January and February: Ali Traders 3000 + 3600, then Bano Store 2800.
    expect(regrouped.groups.map((group) => ("customer_id" in group ? group.customer_id : null))).toEqual([1, 2]);
  });

  it("Record: the form's one create_order call records the order as the form showed it", async () => {
    const opened = await call(rep, "open_order_form");
    expect(opened.isError, opened.text).toBe(false);
    const form = opened.structured as unknown as FormData;
    let state = initialState(form);
    state = edit(state, { kind: "customer", value: "2" });
    state = edit(state, { kind: "product", key: 0, value: "P-3" });
    state = edit(state, { kind: "quantity", key: 0, value: "2" });
    state = edit(state, { kind: "add-line" });
    state = edit(state, { kind: "product", key: 1, value: "P-4" });
    state = edit(state, { kind: "quantity", key: 1, value: "3" });
    const { call: args } = startSending(state);
    expect(args).toBeDefined();
    const saved = await call(rep, "create_order", args ?? {});
    expect(saved.isError, saved.text).toBe(false);
    // Black Tea 2 × 800.00 and Bath Soap 3 × 150.00, dated the day the form showed.
    expect(saved.structured).toMatchObject({ customer_id: 2, order_date: form.today, total: "2050.00" });
  });
});
