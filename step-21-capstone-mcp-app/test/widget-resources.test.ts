import type { Client } from "@modelcontextprotocol/client";
import { EXTENSION_ID, RESOURCE_MIME_TYPE } from "@modelcontextprotocol/ext-apps/server";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { SCREENS } from "../src/widgets/bundles.generated";
import { ONLY_A, ONLY_B } from "./fixtures/sales";
import { call, connectClient } from "./helpers/mcp-client";
import { COMPANY_NAMES, DEDICATED_ORG, SHARED_ORG, tokenFor } from "./helpers/tenancy";

// Step 09 (FR-004, FR-020; contracts/mcp-tools.md, "UI resources"): the server serves its three
// screens as ui:// resources. Each is one HTML file, the same for every company and every person, so
// a screen can't carry one company's data to another: its data comes only from tool calls, which
// check the caller's company each time (research R6). Step 14 adds a fourth, the TaskStatus screen,
// step 19 the dashboard, and step 20 the plan and usage screen.

const NAMES = ["dashboard", "order-form", "orders-table", "plan-usage", "sales-chart", "task-status"] as const;

/** The names and places that belong to one fixture company only, without the amounts. */
const COMPANY_WORDS = [
  SHARED_ORG,
  DEDICATED_ORG,
  COMPANY_NAMES[SHARED_ORG],
  COMPANY_NAMES[DEDICATED_ORG],
  ...[...ONLY_A, ...ONLY_B].filter((word) => /[A-Za-z]/.test(word)),
];

let sharedToken: string;
let shared: Client;
let dedicated: Client;

beforeAll(async () => {
  sharedToken = await tokenFor(SHARED_ORG);
  shared = await connectClient("modern", { token: sharedToken });
  dedicated = await connectClient("modern", { token: await tokenFor(DEDICATED_ORG) });
});

afterAll(async () => {
  await shared?.close();
  await dedicated?.close();
});

describe("the screens, served as resources", () => {
  it("lists exactly the six screens, as MCP Apps HTML", async () => {
    const { resources } = await shared.listResources();
    expect(resources.map((resource) => resource.uri).sort()).toEqual(NAMES.map((name) => SCREENS[name].uri).sort());
    for (const resource of resources) {
      expect(resource.mimeType, resource.uri).toBe(RESOURCE_MIME_TYPE);
      expect(resource.description, resource.uri).toMatch(/\w/);
    }
  });

  it.each(NAMES)("serves %s's HTML as it was built, asking for no network access", async (name) => {
    const { contents } = await shared.readResource({ uri: SCREENS[name].uri });
    expect(contents).toHaveLength(1);
    expect(contents[0]).toMatchObject({ uri: SCREENS[name].uri, mimeType: RESOURCE_MIME_TYPE, text: SCREENS[name].html });
    // No CSP domains are declared, so the host's default applies: the screen can reach nothing.
    const meta = contents[0]._meta as { ui?: { csp?: unknown; domain?: unknown } } | undefined;
    expect(meta?.ui?.csp).toBeUndefined();
    expect(meta?.ui?.domain).toBeUndefined();
  });

  it("serves the same screens to a shared-tier company and to the dedicated one, naming neither", async () => {
    for (const name of NAMES) {
      const fromShared = await shared.readResource({ uri: SCREENS[name].uri });
      const fromDedicated = await dedicated.readResource({ uri: SCREENS[name].uri });
      expect(fromDedicated).toEqual(fromShared);
      for (const word of COMPANY_WORDS) expect(SCREENS[name].html, `${name}: ${word}`).not.toContain(word);
    }
  });

  it("refuses to read anything that isn't one of the screens", async () => {
    await expect(shared.readResource({ uri: `stockroom://companies/${DEDICATED_ORG}/orders` })).rejects.toThrow();
    // An address without the current build's hash is not served either.
    await expect(shared.readResource({ uri: "ui://stockroom/orders-table.html" })).rejects.toThrow();
  });

  it("offers one resource template, the skills' own, with no company in it, the same for every company", async () => {
    // Step 10: the skills extension reads its files through skill://stockroom/{+path}. The company
    // comes from the token, never from the address, so there is still no company to fill in.
    const { resourceTemplates } = await shared.listResourceTemplates();
    expect(resourceTemplates).toEqual([
      expect.objectContaining({ name: "io.modelcontextprotocol/skills", uriTemplate: "skill://stockroom/{+path}" }),
    ]);
    expect((await dedicated.listResourceTemplates()).resourceTemplates).toEqual(resourceTemplates);
  });
});

describe("a client that shows no screens (FR-015, research R8)", () => {
  // The test clients above declare no MCP Apps support. A client that declares it gets exactly the
  // same results: the screens are only a picture of the answer, never the only place it is.
  it.each([
    ["list_orders", {}],
    ["get_sales_summary", { group_by: "product" }],
    ["open_order_form", {}],
    ["show_sales_dashboard", { parts: ["kpis", "top_products"], from_month: "2026-01", to_month: "2026-03" }],
    ["get_my_plan", {}],
  ] as const)("gets the same text and structured result from %s as a client that shows screens", async (name, args) => {
    const withScreens = await connectClient("modern", {
      token: sharedToken,
      capabilities: { extensions: { [EXTENSION_ID]: { mimeTypes: [RESOURCE_MIME_TYPE] } } },
    });
    try {
      const plain = await call(shared, name, args);
      expect(plain.isError, plain.text).toBe(false);
      expect(plain.text).toMatch(/\S/);
      expect(await call(withScreens, name, args)).toEqual(plain);
    } finally {
      await withScreens.close();
    }
  });
});
