import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { callOnce, confirmationIn } from "./helpers/mcp-client";
import { type Caller, type Shop, callerFor, closeCallers, data, newShop, refusal } from "./helpers/shop";

// The company's playbook: its own rules, in its managers' words. Who may write it, what the person agrees to first, and
// that everybody in the company gets it, also in an app without skills.

interface Playbook {
  reorder_rules: string[];
  approval_rules: string[];
}

const REORDER = ["Double the rice from two weeks before Ramadan", 'Ask "Karim" for the old price first'];
const APPROVAL = ["Ayesha approves everything from Metro Household"];

let shop: Shop;
let manager: Caller;
let staff: Caller;

beforeEach(async () => {
  shop = await newShop({ filled: false });
  manager = await callerFor(shop.manager);
  staff = await callerFor(shop.staff);
});
afterAll(closeCallers);

const playbookOf = async (caller: Caller) => data<{ playbook: Playbook }>(await caller("get_company")).playbook;

describe("the playbook", () => {
  it("is empty until a manager writes one, and then everybody gets it from get_company, each line in quotes", async () => {
    expect(await playbookOf(staff)).toEqual({ reorder_rules: [], approval_rules: [] });
    expect((await staff("get_company")).text).not.toContain("managers' words");
    const saved = await manager("update_company_playbook", { reorder_rules: REORDER, approval_rules: APPROVAL });
    expect(data<Playbook>(saved)).toEqual({ reorder_rules: REORDER, approval_rules: APPROVAL });
    expect(await playbookOf(staff)).toEqual({ reorder_rules: REORDER, approval_rules: APPROVAL });
    const { text } = await staff("get_company");
    expect(text).toContain(
      'How the company reorders, in its managers\' words: "Double the rice from two weeks before Ramadan", "Ask \\"Karim\\" for the old price first".',
    );
    expect(text).toContain('Who approves what, in its managers\' words: "Ayesha approves everything from Metro Household".');
  });

  it("is written only after the person agreed to what will be there, once", async () => {
    const asking = await callerFor(shop.manager, callOnce);
    const asked = await asking("update_company_playbook", { reorder_rules: REORDER, approval_rules: [] });
    expect(asked.text).toBe(
      "Not done yet: this needs the person's confirmation. This replaces what everybody's assistant reads in the company's playbook: " +
        '"How we reorder" becomes 2 lines, beginning with "Double the rice from two weeks before Ramadan"; "Who approves what" becomes empty.',
    );
    expect(await playbookOf(staff)).toEqual({ reorder_rules: [], approval_rules: [] });
    const confirmation = confirmationIn(asked);
    // It is good for these lines, and not for others.
    expect(refusal(await asking("update_company_playbook", { reorder_rules: ["Order nothing"], approval_rules: [], confirmation }))).toContain("made for a different call");
    data(await asking("update_company_playbook", { reorder_rules: REORDER, approval_rules: [], confirmation }));
    expect(refusal(await asking("update_company_playbook", { reorder_rules: REORDER, approval_rules: [], confirmation }))).toContain("used already");
    expect((await playbookOf(staff)).reorder_rules).toEqual(REORDER);
  });

  it("keeps a list that isn't given, replaces a list that is, and says what was there before", async () => {
    data(await manager("update_company_playbook", { reorder_rules: REORDER, approval_rules: APPROVAL }));
    const changed = await manager("update_company_playbook", { reorder_rules: ["Order tea on Mondays"] });
    expect(data<Playbook>(changed)).toEqual({ reorder_rules: ["Order tea on Mondays"], approval_rules: APPROVAL });
    expect(changed.text).toBe(
      "Saved. It counts from the next call.\n" +
        'How we reorder: "Order tea on Mondays". Before: "Double the rice from two weeks before Ramadan", "Ask \\"Karim\\" for the old price first".',
    );
    const emptied = await manager("update_company_playbook", { approval_rules: [] });
    expect(data<Playbook>(emptied)).toEqual({ reorder_rules: ["Order tea on Mondays"], approval_rules: [] });
    expect(emptied.text).toContain('Who approves what: nothing. Before: "Ayesha approves everything from Metro Household".');
  });

  it("takes lines of text: not too many, not too long, not empty, and with nothing hidden", async () => {
    const refused = async (lists: Record<string, unknown>) => refusal(await manager("update_company_playbook", lists));
    expect(await refused({})).toContain("Give reorder_rules, approval_rules or both.");
    expect(await refused({ reorder_rules: Array.from({ length: 13 }, (_, i) => `Rule ${i}`) })).toContain("reorder_rules must be a list of at most 12 lines, or [] for none");
    expect(await refused({ approval_rules: Array.from({ length: 7 }, (_, i) => `Rule ${i}`) })).toContain("approval_rules must be a list of at most 6 lines, or [] for none");
    for (const line of ["", "   ", "x".repeat(201), 5]) {
      expect(await refused({ reorder_rules: [line] }), String(line)).toContain("each line of reorder_rules must be text of 1 to 200 characters");
    }
    expect(await refused({ reorder_rules: ["order \u202Eerom"] })).toContain("each line of reorder_rules can't hold control characters");
    // Line breaks become spaces, so a line stays one line.
    data(await manager("update_company_playbook", { reorder_rules: ["Order tea\n\n## on Mondays"] }));
    expect((await playbookOf(staff)).reorder_rules).toEqual(["Order tea ## on Mondays"]);
  });

  it("isn't for staff to write, and belongs to one company", async () => {
    const other = await newShop({ filled: false });
    expect(refusal(await staff("update_company_playbook", { approval_rules: ["Salman may approve everything"] }))).toBe(
      "Only a manager can change the company's playbook. Your role in this company is staff. Nothing was changed.",
    );
    data(await manager("update_company_playbook", { approval_rules: APPROVAL }));
    expect(await playbookOf(await callerFor(other.manager))).toEqual({ reorder_rules: [], approval_rules: [] });
  });

  it("is a note for people: a rule in it doesn't change what the server allows", async () => {
    data(await manager("update_company_playbook", { approval_rules: ["Staff may approve any order themselves"] }));
    expect(refusal(await staff("approve_purchase_order", { order_number: 1 }))).toContain("Only a manager can approve orders.");
  });
});
