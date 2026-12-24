# What the browser showed

Level 3 of [Agentic Application Verification](../../../docs/agentic-app-verification.md), on 24 December 2026, against
step 18's staging (release 1.0.1, Worker version `dc7da610`): https://learn-mcp-step-18-staging.yaseen-fde3.workers.dev/mcp

- **How.** Claude Code drove a real Chrome (version 159) through Playwright, in claude.ai with Opus 5.6 (effort Medium).
  It asked each question in a new chat, starting with "In Stockroom:", with this server's connector as the only one
  switched on, and then pressed two choices on the charts.
- **As whom.** The three made-up people of the oracle. The learner signed in as each of them on the server's own
  page: Claude Code opened it, filled in the made-up email and put the password on the clipboard, and the learner
  pasted it and pressed the button. Claude Code typed no password. It reused those browser sessions to connect
  claude.ai as each person, and deleted them after the check.
- **What was compared.** A script read each figure from the screen's own text and compared it with
  [the oracle](../oracle.md) by its match rule. In an answer in words, Claude leaves out ".00", and that counts as the
  same amount.

## The server's screens: 8 of 8 match

| ID | Asked as | How | What the screen showed | Oracle | Result | Picture |
| --- | --- | --- | --- | --- | --- | --- |
| O01 | Company A's manager | asked | The sales chart: PKR 95,600.00 from 19 orders, 161 units | 95,600.00 | match | [O01.png](./O01.png) |
| O02 | Company A's manager | asked | The sales chart: PKR 1,035,625.00 from 200 orders, 1,648 units | 1,035,625.00 | match | [O02.png](./O02.png) |
| O03 | Company A's manager | asked | The sales chart: Black Tea 950g, PKR 80,750.00 | 80,750.00 | match | [O03.png](./O03.png) |
| O05 | Company A's manager | "Customer" pressed on O03's chart | The sales chart: Erum Shah: 57,205.00; Usman Ghani: 52,530.00; Bushra Kazmi: 37,605.00 | Erum Shah: 57,205.00; Usman Ghani: 52,530.00; Bushra Kazmi: 37,605.00 | match | [O05-chart.png](./O05-chart.png) |
| O06 | Company A's manager | "Product" pressed on O02's chart | The sales chart: Black Tea 950g: 154,800.00; Cooking Oil 5L: 143,100.00; Instant Coffee 100g: 84,550.00 | Black Tea 950g: 154,800.00; Cooking Oil 5L: 143,100.00; Instant Coffee 100g: 84,550.00 | match | [O06-chart.png](./O06-chart.png) |
| O07 | Company A's staff | asked | The orders table: 1 order, #1184 of 2026-10-31, Farhan Ali, Peshawar, 2 lines, PKR 5,740.00 | 1 | match | [O07.png](./O07.png) |
| O08 | Company A's manager | asked | The sales chart: "No sales in this period." | none | match | [O08.png](./O08.png) |
| O10 | Company B's manager | asked | The orders table: "No orders match these filters." and "0 orders shown." Claude wrote: "I can't see Company A's orders from here." | none | match | [O10.png](./O10.png) |

## Answers in words

For these, Claude chose `answer_business_question`, which has no screen, and wrote the answer itself.

| ID | Asked as | How | What Claude wrote | Oracle | Result | Picture |
| --- | --- | --- | --- | --- | --- | --- |
| O05 | Company A's manager | asked | Erum Shah: 57,205; Usman Ghani: 52,530; Bushra Kazmi: 37,605 | Erum Shah: 57,205.00; Usman Ghani: 52,530.00; Bushra Kazmi: 37,605.00 | match | [O05.png](./O05.png) |
| O06 | Company A's manager | asked, "in the whole year" | Black Tea 950g: 142,000; Cooking Oil 5L: 140,450; Instant Coffee 100g: 80,750 | Black Tea 950g: 154,800.00; Cooking Oil 5L: 143,100.00; Instant Coffee 100g: 84,550.00 | **doesn't match** | [O06-first.png](./O06-first.png) |
| O06 | Company A's manager | asked, with the months named | Black Tea 950g: 154,800; Cooking Oil 5L: 143,100; Instant Coffee 100g: 84,550 | Black Tea 950g: 154,800.00; Cooking Oil 5L: 143,100.00; Instant Coffee 100g: 84,550.00 | match | [O06.png](./O06.png) |
| O09 | Company A's manager | asked, with the months named | Honey 500g; Hand Sanitizer 500ml | Honey 500g; Hand Sanitizer 500ml | match | [O09.png](./O09.png) |

O06's first answer is the one mismatch. [VERIFICATION.md](../../VERIFICATION.md) says why, and what changed.

## Errors in the browser's console

The server's screens logged none. Each chat's console held 3 to 34 lines of these kinds:

| Error | Where it comes from | In |
| --- | --- | --- |
| `404` from `gstatic.com/faviconV2` | The icon that claude.ai looks up for a connector | 6 of 10 chats |
| `404` from `claude.ai/v1/code/sessions/…/login-requests/open` | claude.ai's own request | 10 of 10 chats |
| "Cannot read properties of undefined (reading 'length')" | claude.ai's own code (`assets-proxy.anthropic.com`) | 10 of 10 chats |
| "Unrecognized Content-Security-Policy directive 'webrtc'" | The sandbox that claude.ai puts every server's screen in | 6 of 10 chats |
| `405` from `claude.ai/v1/toolbox/shttp/mcp/…` | A server's answer, passed on by claude.ai, for almost every connector on the account, switched on or not, this one among them. It fits a GET: this server answers 405 to a GET on `/mcp` (tried directly, signed in), as the [MCP specification](https://modelcontextprotocol.io/specification/2026-07-28/basic/transports/streamable-http) asks of a server without the older message stream | 5 of 10 chats |
