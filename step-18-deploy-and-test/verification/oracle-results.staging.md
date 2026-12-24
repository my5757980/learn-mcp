# The last comparison of staging with the oracle

Written by `npm run oracle:staging` on 2026-12-24 08:05 UTC, at commit b613f08, against
https://learn-mcp-step-18-staging.yaseen-fde3.workers.dev/mcp. The server's answers are its tools' structured results.

| ID | Asked as | Tool | Oracle | Server | Result |
| --- | --- | --- | --- | --- | --- |
| O01 | Company A's manager | `get_sales_summary` | 95,600.00 | 95600.00 | match |
| O02 | Company A's manager | `get_sales_summary` | 1,035,625.00 | 1035625.00 | match |
| O03 | Company A's manager | `get_sales_summary` | 80,750.00 | 80750.00 | match |
| O04 | Company A's manager | `answer_business_question` | 67,440.00 | 67440.00 | match |
| O05 | Company A's manager | `get_sales_summary` | Erum Shah: 57,205.00; Usman Ghani: 52,530.00; Bushra Kazmi: 37,605.00 | Erum Shah: 57205.00; Usman Ghani: 52530.00; Bushra Kazmi: 37605.00 | match |
| O06 | Company A's manager | `get_sales_summary` | Black Tea 950g: 154,800.00; Cooking Oil 5L: 143,100.00; Instant Coffee 100g: 84,550.00 | Black Tea 950g: 154800.00; Cooking Oil 5L: 143100.00; Instant Coffee 100g: 84550.00 | match |
| O07 | Company A's staff | `list_orders` | 1 | 1 | match |
| O08 | Company A's manager | `get_sales_summary` | none | none | match |
| O09 | Company A's manager | `answer_business_question` | Honey 500g; Hand Sanitizer 500ml | Honey 500g; Hand Sanitizer 500ml | match |
| O10 | Company B's manager | `list_orders` | none | none | match |
| X01 | Company A's manager | `get_sales_summary` | 112,808.00 | 95600.00 | differs, as it must |

All 11 cases came out as they should.
