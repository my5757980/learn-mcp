import { describe, expect, it } from "vitest";
import { PART_NAMES, hasPeriod } from "../../src/shared/dashboard-parts";
import { OPEN_STATUSES, ORDER_ACTIONS, ORDER_STATUSES, type OrderAction, type OrderStatus, allowedActions } from "../../src/shared/order-rules";
import { REASONS_IN, REASONS_OUT, comesIn } from "../../src/shared/stock-rules";
import type { Role } from "../../src/tenant";

// The rules that the server enforces and the screens draw from, so a button is there only when it would work.

const allowed = (status: OrderStatus, role: Role) => (Object.keys(ORDER_ACTIONS) as OrderAction[]).filter((action) => allowedActions(status, role)[action]);

describe("a purchase order", () => {
  it.each<[OrderStatus, OrderAction[], OrderAction[]]>([
    // The state, what a manager may do, what staff may do.
    ["waiting_for_approval", ["approve", "cancel"], []],
    ["approved", ["send", "receive", "cancel"], ["send", "receive"]],
    ["sent", ["send", "receive", "cancel"], ["send", "receive"]],
    ["partly_received", ["send", "receive", "cancel"], ["send", "receive"]],
    ["received", [], []],
    ["cancelled", [], []],
  ])("that is %s lets a manager %j and staff %j", (status, manager, staff) => {
    expect(allowed(status, "manager")).toEqual(manager);
    expect(allowed(status, "staff")).toEqual(staff);
  });

  it("is open until its goods have come or it was cancelled", () => {
    expect(ORDER_STATUSES.filter((status) => !(OPEN_STATUSES as readonly OrderStatus[]).includes(status))).toEqual(["received", "cancelled"]);
  });
});

describe("a stock movement", () => {
  it("comes in or goes out by its reason", () => {
    expect(REASONS_IN.every(comesIn)).toBe(true);
    expect(REASONS_OUT.some(comesIn)).toBe(false);
  });
});

describe("a dashboard part", () => {
  it("looks back over a period only when something happens in it", () => {
    expect(PART_NAMES.filter(hasPeriod)).toEqual(["fast_movers", "slow_movers", "spend_by_supplier", "losses"]);
  });
});
