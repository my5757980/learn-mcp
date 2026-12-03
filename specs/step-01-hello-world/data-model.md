# Data Model: Step 01 Hello World

This step stores no data. There is no database, no KV and nothing in memory between requests.
The only "data" is each tool's input and output, which are value objects defined by Zod schemas.

## GreetInput

| Field | Type | Rules |
| --- | --- | --- |
| `name` | string | Required. 1 to 100 characters, not only whitespace. Kept exactly as given (any script, emoji allowed) |

## GreetOutput (`structuredContent`)

| Field | Type | Meaning |
| --- | --- | --- |
| `name` | string | The name exactly as received |
| `greeting` | string | A friendly greeting that contains `name`, for example "Hello, Ayesha! Welcome to Stockroom." |

## GetTimeInput

| Field | Type | Rules |
| --- | --- | --- |
| `timezone` | string, optional | An IANA time zone name, 1 to 64 characters, for example "Asia/Karachi". If omitted, UTC is used |

## GetTimeOutput (`structuredContent`)

| Field | Type | Meaning |
| --- | --- | --- |
| `timezone` | string | The zone used, for example "Asia/Karachi" or "UTC" |
| `iso` | string | The current time in ISO 8601 with offset, for example `2026-12-03T10:42:05+05:00` |
| `utcOffset` | string | The offset, for example `+05:00`, or `Z` for UTC |
| `readable` | string | A readable form, for example "Thursday, December 3, 2026 at 10:42:05 AM GMT+5" |

## Error result (both tools)

`isError: true`, with a single text block that names the problem and gives a valid example. No
`structuredContent`.

| Case | Message (essence) |
| --- | --- |
| Missing or empty name | A name is required, for example "Ayesha". |
| Name over 100 characters | The name must be 100 characters or fewer. |
| Whitespace-only name | The name can't be only spaces. |
| Unknown time zone | Unknown time zone "<value>". Use an IANA name such as "Asia/Karachi" or "UTC". |

## State transitions

None. Every request is independent (FR-009).
