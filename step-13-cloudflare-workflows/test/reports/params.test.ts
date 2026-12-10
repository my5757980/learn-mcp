import { describe, expect, it } from "vitest";
import { ApprovalEvent, ReportParams, reportInstanceId, reportYear } from "../../src/reports/params";

// What a run carries and the year rule (specs/step-13-cloudflare-workflows/research.md R3, R4, R12).
// Pure: no database, no Workflow.

const RUN = "3f6c1e2a-9b4d-4c8e-a1f0-5d2b7c9e0a11";
const good = {
  envelope: { orgId: "acme-traders", userId: "user_123", requestId: "req-1" },
  runId: RUN,
  year: 2026,
};

describe("ReportParams: the envelope, the run ID and the year, nothing more", () => {
  it("accepts a good run", () => {
    expect(ReportParams.safeParse(good).success).toBe(true);
  });

  it.each([
    ["an unknown key", { ...good, note: "x" }],
    ["a role", { ...good, role: "admin" }],
    ["a role in the envelope", { ...good, envelope: { ...good.envelope, role: "admin" } }],
    ["an email in the envelope", { ...good, envelope: { ...good.envelope, email: "a@example.com" } }],
    ["a company ID with a space", { ...good, envelope: { ...good.envelope, orgId: "acme traders" } }],
    ["a person ID with a slash", { ...good, envelope: { ...good.envelope, userId: "a/b" } }],
    ["an empty request ID", { ...good, envelope: { ...good.envelope, requestId: "" } }],
    ["a request ID over 64 characters", { ...good, envelope: { ...good.envelope, requestId: "r".repeat(65) } }],
    ["a run ID that isn't a UUID", { ...good, runId: "run-1" }],
    ["a year before 2000", { ...good, year: 1999 }],
    ["a year after 2100", { ...good, year: 2101 }],
    ["a year that isn't whole", { ...good, year: 2026.5 }],
    ["no envelope", { runId: RUN, year: 2026 }],
  ])("refuses %s", (_name, value) => {
    expect(ReportParams.safeParse(value).success).toBe(false);
  });
});

describe("ApprovalEvent: who approved, nothing more", () => {
  it("accepts the approver's ID", () => {
    expect(ApprovalEvent.parse({ approverId: "user_9" })).toEqual({ approverId: "user_9" });
  });

  it.each([
    ["a role", { approverId: "user_9", role: "admin" }],
    ["no approver", {}],
    ["an approver ID with a space", { approverId: "user 9" }],
  ])("refuses %s", (_name, value) => {
    expect(ApprovalEvent.safeParse(value).success).toBe(false);
  });
});

describe("reportInstanceId: the company first, then the run (research R3)", () => {
  it("joins the company and the run", () => {
    expect(reportInstanceId("acme-traders", RUN)).toBe(`acme-traders-${RUN}`);
  });

  it("stays within the platform's 100 characters for a 32-character company ID", () => {
    expect(reportInstanceId("a".repeat(32), RUN).length).toBeLessThanOrEqual(100);
  });

  it("refuses a name over 100 characters rather than cut it", () => {
    expect(() => reportInstanceId("a".repeat(64), RUN)).toThrow(/100 characters/);
  });
});

describe("reportYear: 2000 to the current year in UTC (FR-004)", () => {
  const midYear = new Date("2026-06-15T12:00:00Z");

  it("gives the current UTC year when none is given", () => {
    expect(reportYear(undefined, midYear)).toEqual({ ok: true, year: 2026 });
  });

  it("accepts 2000 and the current year", () => {
    expect(reportYear(2000, midYear)).toEqual({ ok: true, year: 2000 });
    expect(reportYear(2026, midYear)).toEqual({ ok: true, year: 2026 });
  });

  it("refuses 1999 and next year, and says which years are allowed", () => {
    expect(reportYear(1999, midYear)).toEqual({ ok: false, message: "year must be from 2000 to 2026." });
    expect(reportYear(2027, midYear)).toEqual({ ok: false, message: "year must be from 2000 to 2026." });
  });

  it("goes by UTC at the turn of the year, not local time", () => {
    expect(reportYear(undefined, new Date("2026-12-31T23:59:59Z"))).toEqual({ ok: true, year: 2026 });
    expect(reportYear(undefined, new Date("2027-01-01T00:00:00Z"))).toEqual({ ok: true, year: 2027 });
    expect(reportYear(2027, new Date("2026-12-31T23:59:59Z")).ok).toBe(false);
  });
});
