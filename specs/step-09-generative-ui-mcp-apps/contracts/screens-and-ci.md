# Contract: Screens, Build and CI (Step 09)

## Every screen

- Built from `widgets/<screen>/index.html` into one HTML file with everything inlined (research R2).
- Connects with `useApp`, applies the host's look with `useHostStyles`, and draws from the latest
  tool result's `structuredContent`. Before the first result it shows "Loading…"; a result with
  `isError` shows its text.
- Shows database text as React text, never as markup (no `dangerouslySetInnerHTML`).
- Loads nothing from the network; calls tools only with `app.callServerTool`.
- Reflows from a narrow to a wide chat; only the table scrolls sideways, inside itself.
- Light and dark: the host's variables when given, `styles.css` fallbacks otherwise; text contrast
  at least 4.5 to 1.
- One `aria-live="polite"` status line for loading, errors and success.

## Orders table

- **From**: `list_orders` (`structuredContent` of `ListOrdersOutput`; the tool input for the filters).
- **Shows**: a table with a caption (the company's orders, the filters used), columns number, date,
  customer, city, lines, total (right-aligned, in the currency), and "large" in words and style for
  large orders. Empty: "No orders match these filters."
- **Calls**: "Show more orders" (a button, hidden on the last page) → `list_orders` with the cursor;
  the new rows are added below, the focus stays on the button; a refused call shows its text and
  keeps the rows already shown.

## Sales chart

- **From**: `get_sales_summary` (`SalesSummaryOutput`).
- **Shows**: the period and totals (revenue, orders, units), one horizontal bar per group with its
  label and revenue, "N more groups not shown" when some were left out, and below it the same
  numbers in a table. The SVG has `role="img"` and an `aria-label` naming the biggest group and the
  total. Empty: "No sales in this period."
- **Calls**: a group-by choice (month, product, customer; a radio group) → `get_sales_summary` with
  the same months; the chart redraws when the answer comes.

## Order form

- **From**: `open_order_form` (customers, products, currency, today).
- **Fields**: customer (a select of name and city), lines (product select and quantity, add and
  remove, 1 to 20), date (defaults to today, not after it).
- **Before sending**: the rules of `src/shared/order-rules.ts`; each error is shown next to its field
  and the send button says what is missing.
- **Sending**: one `create_order` call; the button is disabled and says "Recording…" while it runs.
  Saved: the order's number, lines and total, the form locked, and the model told (research R9).
  Refused: the tool's text; the form stays editable.

## Build (`npm run build:widgets`, `scripts/build-widgets.ts`)

1. Runs Vite once per screen into `widgets/dist/`.
2. Fails with "<screen> is <n> KB, over the 500 KB budget" when a file passes 500 KB.
3. Writes `src/widgets/bundles.generated.ts` (data-model.md) and prints each screen's size.

npm scripts: `build:widgets`; `dev`, `test`, `typecheck` and `deploy` run it first. `test` runs
`vitest run`, then `vitest run --config vitest.widgets.config.ts`. `typecheck` also checks
`widgets/` with its own `tsconfig.json`.

## CI: `.github/workflows/step-09-widgets.yml`

- **When**: a push or pull request that changes `step-09-generative-ui-mcp-apps/**` or the workflow.
- **Runner and steps**: as step 08's (Ubuntu 24.04, PostgreSQL 16 with pgvector, `npm ci`,
  `npm run typecheck`, `npm test`).
- **Secrets**: none.

## Changed while building

- **Sizes.** Each screen is about 452 to 459 KB, not research R3's estimate of 250 KB: about 448 KB of
  each is React DOM, the MCP client inside the ext-apps `App`, and Zod. The budget stays at 500 KB,
  checked by `test/widgets/budget.test.ts`.
- **The CSS target.** The build sets `cssTarget` to the first browsers with `light-dark()` (Chrome
  and Edge 123, Firefox 120, Safari 17.5). With Vite 8's default target, its minifier rewrote
  `light-dark()` to follow the computer's theme instead of the host's, so a dark chat got a white
  screen. `test/widgets/budget.test.ts` fails a build that loses `light-dark()`.
- **Colours.** The border fallbacks are `#71717a` (light) and `#8a8a93` (dark), the first that reach 3
  to 1 against both backgrounds (`test/widgets/contrast.test.ts`).
- **Orders table.** The caption is visually hidden and the same words show above the scrolling box, so
  a narrow chat keeps them in view. On the last page the button goes away, and if it had the focus,
  the focus moves to the table.
- **Sales chart.** The bars are sized in percent of the chart's width, with no `viewBox`, so the
  labels keep their size at any width; the chart is 44 pixels tall per group.
- **Order form.** A new line takes the focus at its product; removing a line moves the focus to the
  line that took its place. When a send ends, the focus goes to the saved order's heading, or back to
  the send button after a refusal. The line the model is told quotes the customer's name and city as
  data.
- **Types.** `test/helpers/screen-types.ts` makes `npm run typecheck` fail when a tool's output no
  longer fits the type its screen reads. The status line's `Tone` type moved to
  `widgets/shared/tone.ts`, a file without JSX, so the server's check can read the screens' types.
- **Checked by hand.** Every screen was checked in a stand-in host at 320 and 760 pixels, with the
  keyboard only, and in light and dark (`NOTES.md`).
- **After review round 1 (2026-12-08).**
  - **No answer.** A screen's own call that throws (a timeout, a lost connection, an error the host
    raises, such as a removed member's 403) shows "No answer came back from the server", with the
    words it failed with. The table and the chart add "Try again, or ask in the chat."
  - **The form with no answer.** The form locks for good (`unknown` in data-model.md) and says to ask
    in the chat for the newest orders before recording it again, because `create_order` isn't
    idempotent and the order may have been saved.
  - **The form's date and codes.** The form always sends `order_date`, today's included, so a form
    left open past midnight (UTC) records the date it shows. It applies the product-code rule too.
  - **Chart keys and labels.** Bars and rows are keyed by month, product code or customer number. A
    customer's label starts with their number (`#1 Ali Traders, Karachi`), as in the tool's text, so
    two customers with one name and city stay apart.
  - **Chart limit.** Another grouping keeps the `limit` of the model's own call.
  - **A stopped call.** Each screen listens for `toolcancelled` and says "The call was stopped before
    it finished. Ask again in the chat." instead of "Loading…". The listeners use `addEventListener`:
    the `on…` setters are deprecated in ext-apps 2.0.4.
  - **Tests.** `test/screen-arguments.test.ts` sends the arguments each screen builds to the real
    tools. `test/widgets/call-tool.test.ts` checks the no-answer path.
