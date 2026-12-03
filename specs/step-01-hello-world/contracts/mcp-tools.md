# Contract: MCP tools served at `/mcp` (Step 01)

- **Transport**: Streamable HTTP, `POST /mcp`
- **Protocol**: MCP 2026-07-28, also serving stateless 2025-era requests (`createMcpHandler`
  default)
- **Server name**: `learn-mcp-step-01`

`tools/list` MUST return exactly these two tools.

## `greet`

- **title**: Greet someone
- **description**: Greets a person by name. Use when the user asks to be greeted, says hello, or
  gives their name and wants a welcome. Returns a friendly greeting that contains the name exactly
  as given.
- **annotations**: `{ "title": "Greet someone", "readOnlyHint": true, "destructiveHint": false, "openWorldHint": false }`. The Anthropic Directory requires `readOnlyHint`, `destructiveHint` and `title` (build-mcp-server skill, tool-design reference)

**inputSchema** (JSON Schema derived from Zod):

```json
{
  "type": "object",
  "properties": {
    "name": {
      "type": "string",
      "minLength": 1,
      "maxLength": 100,
      "description": "The person's name, exactly as they want it written, for example \"Ayesha\"."
    }
  },
  "required": ["name"]
}
```

**outputSchema**:

```json
{
  "type": "object",
  "properties": {
    "name": { "type": "string" },
    "greeting": { "type": "string" }
  },
  "required": ["name", "greeting"]
}
```

**Success example**: for `{ "name": "Ayesha" }`, the result is

```json
{
  "content": [{ "type": "text", "text": "Hello, Ayesha! Welcome to Stockroom." }],
  "structuredContent": { "name": "Ayesha", "greeting": "Hello, Ayesha! Welcome to Stockroom." }
}
```

**Error example**: for `{ "name": "" }`, the result is `isError: true` with the text "A name is
required, for example "Ayesha"."

## `get_time`

- **title**: Get the current time
- **description**: Returns the current date and time, optionally in a given IANA time zone such as
  "Asia/Karachi". Use when the user asks what time or date it is anywhere. Without a time zone it
  returns UTC.
- **annotations**: `{ "title": "Get the current time", "readOnlyHint": true, "destructiveHint": false, "openWorldHint": false }`. The Anthropic Directory requires `readOnlyHint`, `destructiveHint` and `title` (build-mcp-server skill, tool-design reference)

**inputSchema**:

```json
{
  "type": "object",
  "properties": {
    "timezone": {
      "type": "string",
      "minLength": 1,
      "maxLength": 64,
      "description": "Optional IANA time zone name, for example \"Asia/Karachi\" or \"Europe/London\". Defaults to UTC."
    }
  }
}
```

**outputSchema**:

```json
{
  "type": "object",
  "properties": {
    "timezone": { "type": "string" },
    "iso": { "type": "string" },
    "utcOffset": { "type": "string" },
    "readable": { "type": "string" }
  },
  "required": ["timezone", "iso", "utcOffset", "readable"]
}
```

**Success example**: for `{ "timezone": "Asia/Karachi" }`, the result is

```json
{
  "content": [{ "type": "text", "text": "It is Thursday, December 3, 2026 at 10:42:05 AM GMT+5 in Asia/Karachi." }],
  "structuredContent": {
    "timezone": "Asia/Karachi",
    "iso": "2026-12-03T10:42:05+05:00",
    "utcOffset": "+05:00",
    "readable": "Thursday, December 3, 2026 at 10:42:05 AM GMT+5"
  }
}
```

**Error example**: for `{ "timezone": "Mars/Olympus" }`, the result is `isError: true` with the
text: Unknown time zone "Mars/Olympus". Use an IANA name such as "Asia/Karachi" or "UTC".

## Non-functional contract

- No sign-in. Neither tool reads or writes stored data.
- Each request is independent: 20 concurrent `greet` calls return 20 matching greetings.
