import { afterEach, describe, expect, it, vi } from "vitest";
import type { OrderFilters, OrderPosition } from "../src/sales/orders";
import { MARKER_MAX_LENGTH, makeMarker, readMarker } from "../src/sales/page-marker";

// list_orders' page marker (FR-011, research R9): the last order's position, signed with a key
// derived from BETTER_AUTH_SECRET. It reads back only for the company and the filters it was made
// for, and any change to it makes it invalid.

const ORG = "fixture-a";
const FILTERS: OrderFilters = { from_date: "2026-01-01", to_date: "2026-03-31", customer_id: 1, product_code: "P-3" };
const POSITION: OrderPosition = { order_date: "2026-03-20", order_id: 105 };

afterEach(() => {
  vi.restoreAllMocks();
});

describe("a page marker", () => {
  it("reads back the position it was made for", async () => {
    const marker = await makeMarker(ORG, FILTERS, POSITION);
    expect(await readMarker(ORG, FILTERS, marker)).toEqual(POSITION);
  });

  it("reads back when there are no filters at all", async () => {
    const marker = await makeMarker(ORG, {}, POSITION);
    expect(await readMarker(ORG, {}, marker)).toEqual(POSITION);
  });

  it("is base64url, a dot and base64url, and the same every time", async () => {
    const marker = await makeMarker(ORG, FILTERS, POSITION);
    expect(marker).toMatch(/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/);
    expect(await makeMarker(ORG, FILTERS, POSITION)).toBe(marker);
  });

  it("is invalid after any one character changes, in the position or in the signature", async () => {
    const marker = await makeMarker(ORG, FILTERS, POSITION);
    const dot = marker.indexOf(".");
    for (let index = 0; index < marker.length; index++) {
      if (index === dot) continue;
      // Every base64url character, the last one included, whose spare bits decode to nothing.
      const replacement = marker[index] === "A" ? "B" : "A";
      const changed = `${marker.slice(0, index)}${replacement}${marker.slice(index + 1)}`;
      expect(await readMarker(ORG, FILTERS, changed), `character ${index} changed`).toBeUndefined();
    }
  });

  it.each<[string, Partial<OrderFilters>]>([
    ["another from_date", { from_date: "2026-01-02" }],
    ["no from_date", { from_date: undefined }],
    ["another to_date", { to_date: "2026-03-30" }],
    ["no to_date", { to_date: undefined }],
    ["another customer", { customer_id: 2 }],
    ["no customer", { customer_id: undefined }],
    ["another product", { product_code: "P-1" }],
    ["no product", { product_code: undefined }],
  ])("is invalid with %s", async (_case, change) => {
    const marker = await makeMarker(ORG, FILTERS, POSITION);
    expect(await readMarker(ORG, { ...FILTERS, ...change }, marker)).toBeUndefined();
  });

  it("is invalid for another company", async () => {
    const marker = await makeMarker(ORG, FILTERS, POSITION);
    expect(await readMarker("fixture-b", FILTERS, marker)).toBeUndefined();
  });

  it("is invalid under another BETTER_AUTH_SECRET", async () => {
    const otherSecret = "another-test-secret-that-is-not-the-servers";
    const marker = await makeMarker(ORG, FILTERS, POSITION, otherSecret);
    expect(await readMarker(ORG, FILTERS, marker)).toBeUndefined();
    expect(await readMarker(ORG, FILTERS, marker, otherSecret)).toEqual(POSITION);
  });

  it.each([
    ["over 200 characters", `${"a".repeat(150)}.${"b".repeat(MARKER_MAX_LENGTH - 150)}`],
    ["empty", ""],
    ["without a dot", "abcdef"],
    ["with two dots", "abc.def.ghi"],
    ["with a plus sign", "ab+c.def"],
    ["with a slash", "abc.de/f"],
    ["with padding", "abc=.def"],
    ["with a space", "abc .def"],
  ])("is invalid %s, before any cryptography runs", async (_case, marker) => {
    const importKey = vi.spyOn(crypto.subtle, "importKey");
    const verify = vi.spyOn(crypto.subtle, "verify");
    expect(await readMarker(ORG, FILTERS, marker)).toBeUndefined();
    expect(importKey).not.toHaveBeenCalled();
    expect(verify).not.toHaveBeenCalled();
  });

  it("leaves the page size out, so it may change between pages", async () => {
    // The tool may hand over its whole input: a page_size in it changes nothing.
    const withPageSize = { ...FILTERS, page_size: 50 };
    expect(await makeMarker(ORG, withPageSize, POSITION)).toBe(await makeMarker(ORG, FILTERS, POSITION));
  });

  it("stays within 200 characters for the largest order number and date", async () => {
    const largest: OrderPosition = { order_date: "9999-12-31", order_id: 2_147_483_647 };
    const widest: OrderFilters = {
      from_date: "9999-12-31",
      to_date: "9999-12-31",
      customer_id: 2_147_483_647,
      product_code: "X".repeat(32),
    };
    const marker = await makeMarker("a".repeat(64), widest, largest);
    expect(marker.length).toBeLessThanOrEqual(MARKER_MAX_LENGTH);
    expect(await readMarker("a".repeat(64), widest, marker)).toEqual(largest);
  });
});
