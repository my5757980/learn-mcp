# Contract: MCP Tools and UI Resources (Step 09)

Everything from step 08's contracts stays, except where this file says otherwise. Every tool below
takes its company, person and role from the verified token, never from an argument.

## New tool: `open_order_form`

- **Title**: Open the order form
- **Description** (for the model): Opens a form in the chat for recording a new order: the person
  picks one of this company's customers and products, and the form records the order itself with
  `create_order` and tells you its number. Use it when the person wants to enter or place an order
  and hasn't given every customer number, product code and quantity. Don't call `create_order` for an
  order the person is entering in the form. Clients that show no form get the customers and products
  as text. Amounts are in the company's currency.
- **Input**: `z.strictObject({})`: no arguments.
- **Output** (`structuredContent`):

  | Field | Type |
  | --- | --- |
  | `currency` | the company's currency code |
  | `today` | `YYYY-MM-DD`, UTC |
  | `customers` | `{ customer_id: int, name: string, city: string }[]`, at most 100, by name |
  | `customers_left_out` | int |
  | `products` | `{ product_code: string, name: string, category: string, unit_price: string }[]`, at most 100, by name |
  | `products_left_out` | int |
  | `message` | string, optional: why a list is empty or cut short |

- **Text**: one line per customer and per product ("12 Ali Traders, Karachi"; "P-03 Black Tea,
  Beverages, PKR 450.00"), the counts left out, and: "To record an order without the form, give a
  customer number and product codes with quantities." Names are wrapped as data, as in step 06.
- **Annotations**: `readOnlyHint: true`, `destructiveHint: false`, `idempotentHint: true`,
  `openWorldHint: false`.
- **Roles**: every member.
- **Errors**: as step 08's read tools: a database that can't be reached gives the retryable message
  with a reference; nothing else is expected.
- **UI**: `_meta.ui.resourceUri` = the order form's URI.

## Changed tools

| Tool | Change | Unchanged |
| --- | --- | --- |
| `list_orders` | `_meta.ui.resourceUri` = the orders table; the description starts "Shows the orders in a table, newest first, …" | inputs, outputs, text, annotations |
| `get_sales_summary` | `_meta.ui.resourceUri` = the sales chart; the description starts "Shows a bar chart of this company's sales …" | inputs, outputs, text, annotations |
| `create_order` | one sentence added: "If the person wants to pick from a list, call `open_order_form` instead." Its limits now come from `src/shared/order-rules.ts`, with the same values and messages | inputs, outputs, text, annotations |

## UI resources

| Name | URI | Linked from |
| --- | --- | --- |
| Orders table | `ui://stockroom/orders-table-<hash>.html` | `list_orders` |
| Sales chart | `ui://stockroom/sales-chart-<hash>.html` | `get_sales_summary` |
| Order form | `ui://stockroom/order-form-<hash>.html` | `open_order_form` |

- **MIME type**: `text/html;profile=mcp-app` (`RESOURCE_MIME_TYPE`).
- **Content**: the screen's single HTML file from the generated module, the same for every company
  and person; no CSP domains are declared, so the host's default (no network) applies.
- `<hash>` is the first characters of the file's content hash, so every build that changes a screen
  changes its address (research R3).

## Calls a screen makes (through the host, over the person's own connection)

| Screen | Tool | Arguments |
| --- | --- | --- |
| Orders table | `list_orders` | the opening call's filters and page size, plus `cursor` = the last `next_cursor` |
| Sales chart | `get_sales_summary` | the new `group_by`, and the shown period's `from_month` and `to_month` |
| Order form | `create_order` | `customer_id`, `lines`, and `order_date` when not today |

A refused call (an expired connection, a removed member, a wrong argument) comes back as the tool's
error result, and the screen shows its text.

## Changed while building

- **Two keys for each link.** `registerAppTool` writes the screen's URI both as `_meta.ui.resourceUri`
  and as the older flat key `_meta["ui/resourceUri"]`, for hosts that still read that one. The tests
  check both on `list_orders`, `get_sales_summary` and `open_order_form`.
- **`open_order_form`'s text** follows the other tools' text rather than the example above: it opens
  with "The order form for this company (PKR), dated today, YYYY-MM-DD (UTC).", lists "Customers, by
  name:" and "Products, by name:", quotes names and cities as data (`1 "Ali Traders", "Karachi"`),
  leaves product codes unquoted as `create_order` does, and writes amounts as `2,000.00 PKR`.
- **`open_order_form`'s description** ends with the same sentence as the other sales tools: "Amounts
  are in the company's currency, named in `currency`, and are never converted."
- **The resources capability** is declared with `listChanged: false`, since the screens are fixed at
  build time (the SDK would otherwise announce list changes it never sends).
- **The test client** takes a `capabilities` option, so `test/widget-resources.test.ts` can connect
  once as a client that declares the MCP Apps extension and once as one that doesn't, and show the
  three linked tools return the same results to both.
- **The screens' calls, after review round 1 (2026-12-08).**
  - **`create_order`** always gets `order_date`, today's included.
  - **`get_sales_summary`** also gets the `limit` of the model's own call, when it gave one.
  - **A removed member** isn't refused with a tool error result: the guard answers with HTTP 403 and
    a JSON-RPC error, so the screen's call throws. The screen then says no answer came back, with
    the error's words when the host passes them on (contracts/screens-and-ci.md).
  - **`test/screen-arguments.test.ts`** sends the arguments each screen builds to these tools.
