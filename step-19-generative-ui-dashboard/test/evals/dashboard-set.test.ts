import type { Client } from "@modelcontextprotocol/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { DashboardPrompt } from "../../evals/dashboard-score";
import dashboardSet from "../../evals/dashboard-intents.json";
import { PART_NAMES } from "../../src/dashboard/catalog";
import { connectClient } from "../helpers/mcp-client";
import { newSharedCompany, personIn } from "../helpers/tenancy";

// Step 19's dashboard eval set (evals/dashboard-intents.json; plan.md, decision 7) checked against the
// server's own tools/list, as the manager and a staff member each get it, so a renamed part, a changed
// argument or a moved widget fails here first, not in a paid run or the manual pass.

const prompts = dashboardSet.prompts as DashboardPrompt[];
const DASHBOARD = "show_sales_dashboard";

/** The parts of a listed tool this test reads. */
interface Property {
  type?: string;
  enum?: unknown[];
  pattern?: string;
  minimum?: number;
  maximum?: number;
  maxItems?: number;
  items?: { enum?: unknown[] };
}
interface ListedTool {
  name: string;
  inputSchema: { properties?: Record<string, Property> };
  annotations?: { readOnlyHint?: boolean };
  _meta?: { ui?: { resourceUri?: string } };
}

const clients: Client[] = [];
const toolsOf: Record<"manager" | "staff", Map<string, ListedTool>> = { manager: new Map(), staff: new Map() };

beforeAll(async () => {
  const company = await newSharedCompany();
  for (const [asker, role] of [["manager", "admin"], ["staff", "member"]] as const) {
    const person = await personIn(company.orgId, role);
    const client = await connectClient("modern", { token: person.token });
    clients.push(client);
    toolsOf[asker] = new Map(((await client.listTools()).tools as unknown as ListedTool[]).map((tool) => [tool.name, tool]));
  }
});

afterAll(async () => {
  for (const client of clients) await client.close().catch(() => {});
});

/** The screen's name in a widget URI such as ui://stockroom/dashboard-14872dcc3f9b.html. */
function screenOf(uri: string | undefined): string | null {
  return uri === undefined ? null : (/^ui:\/\/stockroom\/(.+)-[0-9a-f]{12}\.html$/.exec(uri)?.[1] ?? uri);
}

describe("the dashboard eval set", () => {
  it("has 20 prompts with their own IDs, 10 from the manager and 10 from staff", () => {
    expect(prompts).toHaveLength(20);
    expect(new Set(prompts.map((prompt) => prompt.id)).size).toBe(20);
    expect(prompts.filter((prompt) => prompt.asker === "manager")).toHaveLength(10);
    expect(prompts.filter((prompt) => prompt.asker === "staff")).toHaveLength(10);
    for (const prompt of prompts) expect(prompt.prompt.trim().length, prompt.id).toBeGreaterThan(10);
  });

  it("names only tools in the asker's own tools/list", () => {
    for (const prompt of prompts) expect(toolsOf[prompt.asker].has(prompt.tool), `${prompt.id}: ${prompt.tool}`).toBe(true);
  });

  it("asks for the dashboard 13 times, with parts, and a fixed screen or none 7 times, without", () => {
    const dashboards = prompts.filter((prompt) => prompt.tool === DASHBOARD);
    expect(dashboards).toHaveLength(13);
    for (const prompt of dashboards) expect(prompt.parts?.length, prompt.id).toBeGreaterThan(0);
    for (const prompt of prompts.filter((other) => other.tool !== DASHBOARD)) expect(prompt.parts, prompt.id).toBeUndefined();
  });

  it("names only parts the tool lists, each once and at most as many as it takes, and every part at least once", () => {
    const parts = toolsOf.manager.get(DASHBOARD)?.inputSchema.properties?.["parts"];
    expect(parts?.items?.enum).toEqual([...PART_NAMES]);
    for (const prompt of prompts.filter((other) => other.tool === DASHBOARD)) {
      const named = prompt.parts ?? [];
      for (const part of named) expect(parts?.items?.enum, `${prompt.id}: ${part}`).toContain(part);
      expect(new Set(named).size, prompt.id).toBe(named.length);
      expect(named.length, prompt.id).toBeLessThanOrEqual(parts?.maxItems ?? 0);
    }
    const used = new Set(prompts.flatMap((prompt) => prompt.parts ?? []));
    expect(PART_NAMES.filter((part) => !used.has(part))).toEqual([]);
  });

  it("gives each expected argument a name, type, choice, range and pattern the tool's schema accepts", () => {
    for (const prompt of prompts) {
      const properties = toolsOf[prompt.asker].get(prompt.tool)?.inputSchema.properties ?? {};
      for (const [key, value] of Object.entries(prompt.arguments)) {
        const property = properties[key];
        expect(property, `${prompt.id}: ${key}`).toBeDefined();
        if (property?.type === "integer") expect(Number.isInteger(value), `${prompt.id}: ${key}`).toBe(true);
        if (property?.type === "string") expect(typeof value, `${prompt.id}: ${key}`).toBe("string");
        if (property?.enum) expect(property.enum, `${prompt.id}: ${key}`).toContain(value);
        if (property?.pattern) expect(String(value), `${prompt.id}: ${key}`).toMatch(new RegExp(property.pattern, "u"));
        if (property?.minimum !== undefined) expect(Number(value), `${prompt.id}: ${key}`).toBeGreaterThanOrEqual(property.minimum);
        if (property?.maximum !== undefined) expect(Number(value), `${prompt.id}: ${key}`).toBeLessThanOrEqual(property.maximum);
      }
    }
  });

  it("has each tool's real widget and read-only flag", () => {
    for (const prompt of prompts) {
      const tool = toolsOf[prompt.asker].get(prompt.tool);
      expect(screenOf(tool?._meta?.ui?.resourceUri), `${prompt.id}: widget`).toBe(prompt.widget);
      expect(tool?.annotations?.readOnlyHint === true, `${prompt.id}: readOnly`).toBe(prompt.readOnly);
    }
  });
});
