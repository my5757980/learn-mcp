import { describe, expect, it } from "vitest";
import { APPROVER_NOT_ADMIN, APPROVER_NOT_MEMBER, STARTER_NOT_MEMBER, refusalReason } from "../../src/reports/authority";

// Why a report isn't published (specs/step-13-cloudflare-workflows/research.md R11): from the
// approver's and the starter's roles as D1 holds them right before publishing, the first right that
// is gone, in R11's order, or none.

describe("refusalReason", () => {
  it.each([
    ["admin", "member", null],
    ["admin", "admin", null],
    [null, "member", APPROVER_NOT_MEMBER],
    [null, null, APPROVER_NOT_MEMBER],
    ["member", "admin", APPROVER_NOT_ADMIN],
    ["member", null, APPROVER_NOT_ADMIN],
    ["admin", null, STARTER_NOT_MEMBER],
  ] as const)("approver %s and starter %s: %s", (approver, starter, reason) => {
    expect(refusalReason(approver, starter)).toBe(reason);
  });

  it("words the reasons as the contract does, so status and approve_report can show them", () => {
    expect([APPROVER_NOT_MEMBER, APPROVER_NOT_ADMIN, STARTER_NOT_MEMBER]).toEqual([
      "the approver is no longer a member",
      "the approver is no longer an admin",
      "the person who started it is no longer a member",
    ]);
  });
});
