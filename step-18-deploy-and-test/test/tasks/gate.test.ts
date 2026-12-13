import type { Client } from "@modelcontextprotocol/client";
import { exports } from "cloudflare:workers";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { MCP_CORS } from "../../src/auth/mcp-guard";
import { refuseWithoutTasks } from "../../src/tasks/gate";
import { GENERATE_TOOL, NEEDS_TASKS, TASKS_EXTENSION } from "../../src/tasks/names";
import { connectClient } from "../helpers/mcp-client";
import { RESOURCE } from "../helpers/oauth-flow";
import { ownerClient } from "../helpers/pg";
import { type TasksClient, tasksClient } from "../helpers/tasks-client";
import { type NewCompany, newSharedCompany, personIn } from "../helpers/tenancy";

// Step 14: the gate that answers -32021 for a 2026-07-28 call of generate_sales_report from a client
// that didn't declare Tasks (specs/step-14-tasks/contracts/tasks-extension.md "The gate"; research
// R4). First the gate on its own, with requests the raw tasks client builds but doesn't send; then
// through the Worker, behind the /mcp guard.

/** The error data that names what the client must declare. */
const REQUIRED = { requiredCapabilities: { extensions: { [TASKS_EXTENSION]: {} } } };

/** The request's JSON-RPC id, which the refusal must repeat. */
async function idOf(request: Request): Promise<number> {
  return ((await request.clone().json()) as { id: number }).id;
}

/** The same request with its headers changed. */
function withHeaders(request: Request, change: (headers: Headers) => void): Request {
  const headers = new Headers(request.headers);
  change(headers);
  return new Request(request, { headers });
}

describe("the Tasks gate on its own (research R4)", () => {
  let without: TasksClient;
  let declaring: TasksClient;

  beforeAll(async () => {
    without = await tasksClient({ withoutTasks: true });
    declaring = await tasksClient();
  });

  it("refuses a 2026 tools/call of generate_sales_report without Tasks: HTTP 400, -32021, the data and the request's id", async () => {
    const request = without.build("tools/call", { name: GENERATE_TOOL, arguments: { start_month: "2025-01" } });
    const id = await idOf(request);
    const refused = await refuseWithoutTasks(request);
    expect(refused?.status).toBe(400);
    expect(refused?.headers.get("Content-Type")).toMatch(/^application\/json/);
    expect(await refused?.json()).toEqual({ jsonrpc: "2.0", id, error: { code: -32021, message: NEEDS_TASKS, data: REQUIRED } });
    // The gate reads a copy: the request itself can still be read in full.
    expect(((await request.json()) as { params: { name: string } }).params.name).toBe(GENERATE_TOOL);
  });

  it("refuses one whose declaration names other things, such as form elicitation, but not Tasks", async () => {
    const request = without.build("tools/call", { name: GENERATE_TOOL, arguments: {} }, { capabilities: { elicitation: { form: {} }, extensions: {} } });
    expect((await refuseWithoutTasks(request))?.status).toBe(400);
  });

  it("catches the name in its =?base64?…?= form", async () => {
    const request = without.build("tools/call", { name: GENERATE_TOOL, arguments: {} }, { base64Name: true });
    expect(request.headers.get("Mcp-Name")).toMatch(/^=\?base64\?/);
    expect((await refuseWithoutTasks(request))?.status).toBe(400);
  });

  it("lets through a call that declares Tasks", async () => {
    expect(await refuseWithoutTasks(declaring.build("tools/call", { name: GENERATE_TOOL, arguments: {} }))).toBeNull();
  });

  it.each([
    ["another tool", () => without.build("tools/call", { name: "start_sales_report", arguments: {} })],
    ["another method", () => without.build("tools/list", {})],
    ["a task method", () => without.build("tasks/get", { taskId: "fixture-a-00000000-0000-4000-8000-000000000001" })],
    [
      "a GET",
      () => new Request(RESOURCE, { method: "GET", headers: { "Mcp-Method": "tools/call", "Mcp-Name": GENERATE_TOOL, Accept: "text/event-stream" } }),
    ],
    ["no Mcp-Method", () => withHeaders(without.build("tools/call", { name: GENERATE_TOOL, arguments: {} }), (headers) => headers.delete("Mcp-Method"))],
    ["no Mcp-Name", () => without.build("tools/call", { name: GENERATE_TOOL, arguments: {} }, { name: null })],
    [
      "the tool's name in the header but another tool in the body (the SDK refuses that pair)",
      () => without.build("tools/call", { name: "start_sales_report", arguments: {} }, { name: GENERATE_TOOL }),
    ],
    [
      "a base64 form that isn't valid UTF-8",
      () => without.build("tools/call", { name: GENERATE_TOOL, arguments: {} }, { name: "=?base64?/w==?=" }),
    ],
  ])("lets through %s", async (_label, build) => {
    expect(await refuseWithoutTasks(build())).toBeNull();
  });

  it("lets through a body over 64 KiB, unread past the limit, for the SDK's own limit", async () => {
    const request = without.build("tools/call", { name: GENERATE_TOOL, arguments: { start_month: "x".repeat(70_000) } });
    expect(await refuseWithoutTasks(request)).toBeNull();
    expect((await request.text()).length).toBeGreaterThan(64 * 1024);
  });

  it("lets through a body that isn't JSON, or isn't a tools/call", async () => {
    const built = without.build("tools/call", { name: GENERATE_TOOL, arguments: {} });
    expect(await refuseWithoutTasks(new Request(built, { body: "not json" }))).toBeNull();
    expect(await refuseWithoutTasks(new Request(built, { body: JSON.stringify([{ jsonrpc: "2.0", id: 1, method: "tools/call" }]) }))).toBeNull();
    expect(await refuseWithoutTasks(new Request(built, { body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }) }))).toBeNull();
  });
});

describe("the Tasks gate behind the /mcp guard (User Story 1)", () => {
  let company: NewCompany;
  let owner: pg.Client;
  let token: string;
  const opened: Client[] = [];

  beforeAll(async () => {
    company = await newSharedCompany();
    owner = await ownerClient();
    token = (await personIn(company.orgId, "member")).token;
  });

  afterAll(async () => {
    for (const client of opened) await client.close().catch(() => {});
    await owner.end();
  });

  async function runCount(): Promise<number> {
    return (await owner.query("SELECT count(*)::int AS n FROM public.sales_reports WHERE org_id = $1", [company.orgId])).rows[0].n;
  }

  it("answers the SDK's own modern client, which declares no Tasks, with -32021, and saves nothing", async () => {
    const before = await runCount();
    const client = await connectClient("modern", { token });
    opened.push(client);
    await expect(client.callTool({ name: GENERATE_TOOL, arguments: { start_month: "2025-01", end_month: "2025-12" } })).rejects.toMatchObject({
      code: -32021,
      message: NEEDS_TASKS,
      data: REQUIRED,
    });
    expect(await runCount()).toBe(before);
  });

  it("answers with HTTP 400 and the guard's CORS headers", async () => {
    const without = await tasksClient({ token, withoutTasks: true });
    const request = without.build("tools/call", { name: GENERATE_TOOL, arguments: {} });
    const id = await idOf(request);
    const response = await exports.default.fetch(request);
    expect(response.status).toBe(400);
    expect(response.headers.get("Access-Control-Allow-Origin")).toBe(MCP_CORS.origin);
    expect(response.headers.get("Access-Control-Allow-Headers")).toBe(MCP_CORS.headers);
    expect(response.headers.get("Access-Control-Allow-Methods")).toBe(MCP_CORS.methods);
    expect(response.headers.get("Access-Control-Expose-Headers")).toBe(MCP_CORS.exposeHeaders);
    expect(await response.json()).toEqual({ jsonrpc: "2.0", id, error: { code: -32021, message: NEEDS_TASKS, data: REQUIRED } });
  });

  it("logs one line for its answer, as the tool logs each call: the company and request first, tasks_declared false", async () => {
    // research R2: `cf observability tail` shows what each client declared, so the gate's answer, which never
    // reaches the tool, still logs the tool's line.
    const lines: string[] = [];
    const logged = vi.spyOn(console, "log").mockImplementation((line: unknown) => {
      lines.push(String(line));
    });
    try {
      const without = await tasksClient({ token, withoutTasks: true });
      const response = await exports.default.fetch(without.build("tools/call", { name: GENERATE_TOOL, arguments: {} }));
      expect(response.status).toBe(400);
    } finally {
      logged.mockRestore();
    }
    const mine = lines.filter((line) => line.includes(GENERATE_TOOL));
    expect(mine).toHaveLength(1);
    const entry = JSON.parse(mine[0] ?? "{}") as Record<string, unknown>;
    expect(Object.keys(entry).slice(0, 2)).toEqual(["org", "request"]);
    expect(entry).toEqual({
      org: company.orgId,
      request: expect.any(String),
      method: "tools/call",
      tool: GENERATE_TOOL,
      tasks_declared: false,
      outcome: "needs_tasks",
    });
    expect(mine[0]).not.toMatch(/@/);
  });

  it("still checks the token first: no token gets the guard's 401, not the gate's answer", async () => {
    const without = await tasksClient({ token, withoutTasks: true });
    const request = withHeaders(without.build("tools/call", { name: GENERATE_TOOL, arguments: {} }), (headers) => headers.delete("Authorization"));
    const response = await exports.default.fetch(request);
    expect(response.status).toBe(401);
    expect(response.headers.get("WWW-Authenticate")).toMatch(/^Bearer /);
  });

  it("can't be passed by naming another tool in Mcp-Name: the SDK refuses the pair with -32020, and nothing is saved", async () => {
    const before = await runCount();
    const without = await tasksClient({ token, withoutTasks: true });
    const answer = await without.callTool(GENERATE_TOOL, { start_month: "2025-01" }, { name: "list_orders" });
    expect(answer.status, answer.raw).toBe(400);
    expect(answer.error?.code, answer.raw).toBe(-32020);
    expect(await runCount()).toBe(before);
  });

  it("lets every other tool through for a client without Tasks", async () => {
    const without = await tasksClient({ token, withoutTasks: true });
    const answer = await without.callTool("view_draft");
    expect(answer.status, answer.raw).toBe(200);
    expect(answer.result?.isError ?? false, answer.raw).toBe(false);
  });
});
