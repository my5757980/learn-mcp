// The sales-report Workflow in cloudflare.config.ts against src/reports/names.ts
// (specs/step-13-cloudflare-workflows/contracts/sales-report-workflow.md), in Node: the tools and the
// tests reach the Workflow through these names, so the configuration and the code must never differ.
// Step 18: the Workflow's name starts with each environment's Worker name (workflowName in
// src/shared/resource-names.ts), so this runs for every mode.
import { describe, expect, it } from "vitest";
import {
  APPROVAL_DAYS,
  APPROVAL_WINDOW,
  EVENT_TYPE,
  MAX_PAGES,
  PAGE_SIZE,
  STEP,
  STEP_CONFIG,
  WORKFLOW_BINDING,
  WORKFLOW_CLASS,
} from "../../src/reports/names.ts";
import { workflowName } from "../../src/shared/resource-names.ts";
import { MODES, WORKERS, bindingsOf } from "./config.ts";

describe.each(MODES)("the sales-report Workflow in cloudflare.config.ts, %s mode", (mode) => {
  const worker = WORKERS[mode];

  it("binds one Workflow, SALES_REPORT, to the class this Worker exports", () => {
    expect(bindingsOf(worker, "workflow")).toEqual({
      [WORKFLOW_BINDING]: { type: "workflow", name: workflowName(worker.name), worker: worker.name, exportName: WORKFLOW_CLASS },
    });
    expect(worker.exports[WORKFLOW_CLASS]).toEqual({ type: "workflow", name: workflowName(worker.name) });
    expect(WORKFLOW_BINDING).toBe("SALES_REPORT");
    expect(WORKFLOW_CLASS).toBe("SalesReportWorkflow");
  });

  it("names it after the environment's Worker, so no other environment or step shares it (AGENTS.md)", () => {
    expect(workflowName(worker.name).startsWith(`${worker.name}-`)).toBe(true);
    // The platform's limit on a Workflow's name (research R1).
    expect(workflowName(worker.name).length).toBeLessThanOrEqual(64);
  });
});

describe("the Workflow's settings (research R1, R5, R7, R8)", () => {
  it("uses an event type the platform accepts: letters, digits, - and _, no dot, up to 100", () => {
    expect(EVENT_TYPE).toBe("report-approval");
    expect(EVENT_TYPE).toMatch(/^[A-Za-z0-9_-]{1,100}$/);
  });

  it("waits 7 days for an approval", () => {
    expect(APPROVAL_WINDOW).toBe("7 days");
    expect(APPROVAL_DAYS).toBe(7);
  });

  it("reads 500 orders a page, and at most 200 full pages and one to check for more, far inside 1,024 steps a run", () => {
    expect(PAGE_SIZE).toBe(500);
    expect(MAX_PAGES).toBe(200);
    // Every page is a step (up to MAX_PAGES, plus the one that checks for more), plus start, compute,
    // save, wait, publish (or expiry) and a failure record.
    expect(MAX_PAGES + 1 + 6).toBeLessThan(1024);
  });

  it("tries every step four times, 10, 20 and 40 seconds apart, for 2 minutes a try", () => {
    expect(STEP_CONFIG).toEqual({ retries: { limit: 3, delay: "10 seconds", backoff: "exponential" }, timeout: "2 minutes" });
  });

  it("names the steps as the contract does, one page step per page", () => {
    expect(STEP).toMatchObject({
      start: "start run",
      compute: "compute totals",
      save: "save report",
      wait: "wait for approval",
      publish: "publish report",
      expire: "record expiry",
      fail: "record failure",
    });
    expect(STEP.page(1)).toBe("read orders page 1");
    expect(STEP.page(200)).toBe("read orders page 200");
  });
});
