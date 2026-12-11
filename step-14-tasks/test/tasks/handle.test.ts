// A task's handle (specs/step-14-tasks/research.md R5; FR-006, FR-019). Pure: the company prefix is
// compared before any query, so another company's handle never reaches a database.
import { describe, expect, it } from "vitest";
import { runIdFor, taskHandle } from "../../src/tasks/handle";

const RUN = "6f1c0b52-7d0e-4b8e-9a51-2f6a1d9c4e17";

describe("a task's handle", () => {
  it("is the run's Workflow instance ID: the company, then the run", () => {
    expect(taskHandle("acme-traders", RUN)).toBe(`acme-traders-${RUN}`);
  });

  it("gives back the run ID for the caller's own company", () => {
    expect(runIdFor(`acme-traders-${RUN}`, "acme-traders")).toBe(RUN);
    expect(runIdFor(taskHandle("org_9", RUN), "org_9")).toBe(RUN);
  });

  it.each([
    ["another company's handle", `saffron-retail-${RUN}`, "acme-traders"],
    ["a company whose ID only starts the same", `acme-traders-x-${RUN}`, "acme-traders"],
    ["a company whose ID is the start of the caller's", `acme-${RUN}`, "acme-traders"],
    ["a handle with no company", RUN, "acme-traders"],
    ["a run ID that isn't a UUID", "acme-traders-run-1", "acme-traders"],
    ["a run ID in capitals", `acme-traders-${RUN.toUpperCase()}`, "acme-traders"],
    ["a run ID cut short", `acme-traders-${RUN.slice(0, 35)}`, "acme-traders"],
    ["extra characters after the run ID", `acme-traders-${RUN}x`, "acme-traders"],
    ["extra characters before the company", `x-acme-traders-${RUN}`, "acme-traders"],
    ["a handle over 100 characters", `${"a".repeat(64)}-${RUN}`, "a".repeat(64)],
    ["an empty handle", "", "acme-traders"],
  ])("gives nothing for %s", (_name, handle, orgId) => {
    expect(runIdFor(handle, orgId)).toBeNull();
  });

  it.each([[undefined], [null], [42], [{ taskId: RUN }], [[RUN]]])("gives nothing for a handle that isn't text (%s)", (handle) => {
    expect(runIdFor(handle, "acme-traders")).toBeNull();
  });
});
