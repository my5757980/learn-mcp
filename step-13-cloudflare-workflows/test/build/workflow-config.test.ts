// The sales-report Workflow in wrangler.jsonc against src/reports/names.ts
// (specs/step-13-cloudflare-workflows/contracts/sales-report-workflow.md), in Node: the tools and the
// tests reach the Workflow through these names, so the configuration and the code must never differ.
import { readFileSync } from "node:fs";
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
  WORKFLOW_NAME,
} from "../../src/reports/names.ts";

/** wrangler.jsonc as an object: its comments are removed first, leaving the strings as they are. */
function readJsonc(path: string): unknown {
  const text = readFileSync(path, "utf8");
  let out = "";
  let inString = false;
  for (let i = 0; i < text.length; i += 1) {
    const char = text[i];
    if (inString) {
      out += char;
      if (char === "\\") out += text[(i += 1)] ?? "";
      else if (char === '"') inString = false;
    } else if (char === '"') {
      inString = true;
      out += char;
    } else if (char === "/" && text[i + 1] === "/") {
      while (i < text.length && text[i] !== "\n") i += 1;
      out += "\n";
    } else if (char === "/" && text[i + 1] === "*") {
      i = text.indexOf("*/", i + 2) + 1;
    } else {
      out += char;
    }
  }
  return JSON.parse(out.replace(/,(\s*[}\]])/g, "$1"));
}

const config = readJsonc("wrangler.jsonc") as { name: string; workflows?: Record<string, unknown>[] };

describe("the sales-report Workflow in wrangler.jsonc", () => {
  it("binds one Workflow, SALES_REPORT, to the class in this Worker", () => {
    expect(config.workflows).toEqual([{ name: WORKFLOW_NAME, binding: WORKFLOW_BINDING, class_name: WORKFLOW_CLASS }]);
    expect(WORKFLOW_BINDING).toBe("SALES_REPORT");
    expect(WORKFLOW_CLASS).toBe("SalesReportWorkflow");
  });

  it("names it after the Worker, so a copied step gets its own Workflow (AGENTS.md)", () => {
    expect(WORKFLOW_NAME.startsWith(`${config.name}-`)).toBe(true);
    // The platform's limit on a Workflow's name (research R1).
    expect(WORKFLOW_NAME.length).toBeLessThanOrEqual(64);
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
