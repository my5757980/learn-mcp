import { describe, expect, it } from "vitest";
import { ApprovalEvent, ReportParams, reportInstanceId, reportYear } from "../../src/reports/params";

// What a run carries and the year rule (specs/step-13-cloudflare-workflows/research.md R3, R4, R12;
// step 14: the period, specs/step-14-tasks/research.md R8). Pure: no database, no Workflow.

const RUN = "3f6c1e2a-9b4d-4c8e-a1f0-5d2b7c9e0a11";
const good = {
  envelope: { orgId: "acme-traders", userId: "user_123", requestId: "req-1" },
  runId: RUN,
  period: { start: "2026-01", end: "2026-12" },
};

describe("ReportParams: the envelope, the run ID and the period, nothing more", () => {
  it("accepts a good run", () => {
    expect(ReportParams.safeParse(good).success).toBe(true);
  });

  it("accepts 24 months across a year boundary, and a period that is now in the past", () => {
    expect(ReportParams.safeParse({ ...good, period: { start: "2025-01", end: "2026-12" } }).success).toBe(true);
    expect(ReportParams.safeParse({ ...good, period: { start: "2001-03", end: "2001-03" } }).success).toBe(true);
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
    ["a year instead of a period", { envelope: good.envelope, runId: RUN, year: 2026 }],
    ["a year beside the period", { ...good, year: 2026 }],
    ["a period before 2000-01", { ...good, period: { start: "1999-12", end: "2000-06" } }],
    ["an end before its start", { ...good, period: { start: "2026-06", end: "2026-05" } }],
    ["25 months", { ...good, period: { start: "2024-12", end: "2026-12" } }],
    ["a month that isn't YYYY-MM", { ...good, period: { start: "2026-1", end: "2026-12" } }],
    ["a day in the period", { ...good, period: { start: "2026-01-01", end: "2026-12-01" } }],
    ["an unknown key in the period", { ...good, period: { ...good.period, days: 31 } }],
    ["no period", { envelope: good.envelope, runId: RUN }],
    ["no envelope", { runId: RUN, period: good.period }],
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
