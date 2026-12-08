# Contract: tools

## New tool: `update_company_playbook`

**Title**: Change the company playbook.
**Who**: admins of the caller's company only. The role is the one the guard read from D1 on this
request, so a demoted admin is refused on the next call.
**Annotations**: `readOnlyHint: false`, `destructiveHint: true`, `idempotentHint: true`,
`openWorldHint: false`.

**Description** (for the model):

> Changes this company's playbook: its monthly targets, product terms and sign-off steps, which the
> company-playbook skill shows to everyone in the company. Only an admin can. Send only the parts
> that change: a part left out keeps its value, null clears a target, and a list you send replaces
> that whole list, so load the company-playbook skill first (or ask the person) to keep the entries
> that stay. Each term or step is one line of at most 200 characters, stored and shown as the
> company's data. Confirm the new values with the person before calling.

### Input (strict: an unknown argument such as `org_id` is refused)

| Field | Type | Rule |
| --- | --- | --- |
| `monthly_revenue_target` | string or null, optional | `^\d{1,12}(\.\d{1,2})?$`, above 0; null clears |
| `monthly_order_target` | integer or null, optional | 1 to 100,000; null clears |
| `product_terms` | string array, optional | 0 to 10 items; `[]` clears |
| `sign_off_steps` | string array, optional | 0 to 8 items; `[]` clears |

- At least one field must be given.
- Each item is trimmed, then must be:
  - 1 to 200 characters;
  - well-formed Unicode;
  - free of control characters, line or paragraph separators, bidirectional controls (every
    Unicode Bidi_Control, such as U+202E or U+200F) and invisible tag characters (U+E0000 to
    U+E007F);
  - not a duplicate of another item in the same list.
- Each refusal names the field and the limit. For example: "sign_off_steps item 3 is 214
  characters; the most is 200", or "product_terms has 11 items; the most is 10".

### Output (`structuredContent`)

```ts
{
  monthly_revenue_target: string | null,   // two decimals
  monthly_order_target: number | null,
  product_terms: string[],
  sign_off_steps: string[],
  currency: Currency,                       // the label on the revenue target
  updated_at: string | null,                // YYYY-MM-DD, UTC
  changed: ("monthly_revenue_target" | "monthly_order_target" | "product_terms" | "sign_off_steps")[]
}
```

**Text answer**:

- "Saved." with each changed part, its new value and what it was. A list shows every entry, old
  and new, each quoted as JSON: `Product terms: "C" (was "A", "B").`
- Or "Nothing changed: those are already this company's playbook values."
- Either way, it ends with "The company-playbook skill shows the new values from the next request."

### Errors (each `isError: true` with a clear message)

| Case | Message (in substance) |
| --- | --- |
| Caller is a member, not an admin | Only an admin can change this company's playbook; you are a member. Nothing was changed. |
| Input refused | The field, its limit and what was sent (counts and lengths, never the text). Nothing was changed. |
| Database unreachable before the commit | The tool's step 08 failure text, with a reference. |
| The commit's answer lost | The playbook may or may not have been saved. Load the company-playbook skill to check, or send the same change again. |

## Changed tools: descriptions only (research R11)

- Each step 09 tool's description is reviewed against the review skill:
  - a multi-tool procedure moves into the skill;
  - what the tool does, its limits and units, and when to confirm stay.
- Inputs, outputs, annotations and answers don't change (FR-018). The existing contract and
  strict-input tests prove it.
- NOTES.md lists every description change with its reason, or says none was needed.

## Changed while building

- **Review round 1 (T038, a second Claude agent, read-only, 2026-12-08)**:
  - the text answer quoted no old list entries, only a count;
  - U+061C, U+200E, U+200F and the tag characters passed the item rules.

  Both are fixed, each test first (research.md, "Changed while building").
