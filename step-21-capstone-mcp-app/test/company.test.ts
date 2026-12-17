import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { HOW_TO_SWITCH } from "../src/tenancy/members";
import type { OrderCard } from "../src/screens/order-card";
import { callOnce, confirmationIn } from "./helpers/mcp-client";
import { addMembership, createCompany } from "./helpers/seed";
import { type Caller, type Shop, callerFor, closeCallers, data, newShop, refusal } from "./helpers/shop";

// The company itself: what get_company says about it, and the settings a manager can change.

interface Company {
  name: string;
  your_role: string;
  currency: string;
  approval_limit: string;
  playbook: { reorder_rules: string[]; approval_rules: string[] };
  other_companies: { name: string; your_role: string }[];
  how_to_switch: string;
}

let shop: Shop;
let manager: Caller;
let staff: Caller;

beforeEach(async () => {
  shop = await newShop({ name: "Al-Noor General Store" });
  manager = await callerFor(shop.manager);
  staff = await callerFor(shop.staff);
});
afterAll(closeCallers);

describe("get_company", () => {
  it("says where the person is, what they are there, and the rules, with the defaults of a company that set none", async () => {
    const answer = await staff("get_company");
    expect(data<Company>(answer)).toEqual({
      name: "Al-Noor General Store",
      your_role: "staff",
      currency: "PKR",
      approval_limit: "0.00",
      playbook: { reorder_rules: [], approval_rules: [] },
      other_companies: [],
      how_to_switch: HOW_TO_SWITCH,
    });
    expect(answer.text).toBe(
      'You are staff at "Al-Noor General Store".\nAmounts are in PKR. Every purchase order waits for a manager\'s approval.',
    );
    expect((await manager("get_company")).text).toContain('You are a manager at "Al-Noor General Store".');
  });

  it("names the person's other companies with the role there, and nothing else about them", async () => {
    const { userId } = shop.staff.identity;
    const [zebra, apex] = [await createCompany("Zebra Supplies"), await createCompany("Apex Wholesale")];
    await addMembership(userId, zebra, "staff");
    await addMembership(userId, apex, "manager");
    const answer = await staff("get_company");
    expect(data<Company>(answer).other_companies).toEqual([
      { name: "Apex Wholesale", your_role: "manager" },
      { name: "Zebra Supplies", your_role: "staff" },
    ]);
    expect(answer.text).toContain(`You also belong to "Apex Wholesale" (manager), "Zebra Supplies" (staff). ${HOW_TO_SWITCH}`);
    // No company's or person's ID is ever shown.
    for (const id of [zebra, apex, userId, shop.orgId]) expect(answer.texts.join() + JSON.stringify(answer.structured)).not.toContain(id);
  });
});

describe("update_company_settings", () => {
  /** A caller that confirms nothing by itself. */
  let asking: Caller;
  beforeEach(async () => {
    asking = await callerFor(shop.manager, callOnce);
  });

  it("raises the approval limit after the person confirmed it, and orders follow it from the next one", async () => {
    const asked = await asking("update_company_settings", { approval_limit: "20000" });
    expect(asked.text).toBe(
      "Not done yet: this needs the person's confirmation. This changes the settings for everyone in the company: " +
        "the approval limit goes up from 0.00 to 20,000.00 PKR, so staff can make orders up to that amount that no manager has approved.",
    );
    const answer = await asking("update_company_settings", { approval_limit: "20000", confirmation: confirmationIn(asked) });
    expect(data(answer)).toEqual({ name: "Al-Noor General Store", currency: "PKR", approval_limit: "20000.00" });
    expect(answer.text).toBe('Saved. "Al-Noor General Store" has its amounts in PKR. A purchase order above 20,000.00 PKR waits for a manager\'s approval.');
    const order = data<OrderCard>(await staff("create_purchase_order", { supplier: "1", lines: [{ product: "RICE", quantity: 2 }] }));
    expect(order.status).toBe("approved");
  });

  it("asks before it changes the currency, and converts nothing", async () => {
    const asked = await asking("update_company_settings", { currency: "AED" });
    expect(asked.text).toContain("the label on every amount changes from PKR to AED, and no number is converted.");
    data(await manager("update_company_settings", { currency: "AED" }));
    const supplier = data<{ currency: string; minimum_order: string }>(await staff("get_supplier", { supplier: "1" }));
    expect([supplier.currency, supplier.minimum_order]).toEqual(["AED", "5000.00"]);
  });

  it("asks nothing for a new name, a lower limit or what is there already", async () => {
    data(await manager("update_company_settings", { approval_limit: "20000" }));
    expect(data<Company>(await asking("update_company_settings", { approval_limit: "5000", currency: "PKR" })).approval_limit).toBe("5000.00");
    const renamed = await asking("update_company_settings", { company_name: "  Al-Noor   Super Store " });
    expect(data<Company>(renamed).name).toBe("Al-Noor Super Store");
    expect(data<Company>(await staff("get_company"))).toMatchObject({ name: "Al-Noor Super Store", approval_limit: "5000.00" });
  });

  it("refuses a call with nothing to change, an amount that isn't one, and a currency it doesn't have", async () => {
    expect(refusal(await manager("update_company_settings"))).toContain("Give at least one of company_name, currency or approval_limit.");
    for (const approval_limit of ["-1", "1e6", "12,000", "10.005", "99999999999"]) {
      expect(refusal(await manager("update_company_settings", { approval_limit })), approval_limit).toContain("approval_limit must be an amount as text");
    }
    expect(refusal(await manager("update_company_settings", { currency: "INR" }))).toContain("currency must be one of PKR");
  });

  it("isn't for staff, and changes one company only", async () => {
    const other = await newShop();
    expect(refusal(await staff("update_company_settings", { approval_limit: "999999" }))).toBe(
      "Only a manager can change the company's settings. Your role in this company is staff. Nothing was changed.",
    );
    data(await manager("update_company_settings", { approval_limit: "999999", company_name: "Renamed" }));
    const theirs = data<Company>(await (await callerFor(other.manager))("get_company"));
    expect([theirs.name, theirs.approval_limit]).toEqual([other.name, "0.00"]);
  });
});
