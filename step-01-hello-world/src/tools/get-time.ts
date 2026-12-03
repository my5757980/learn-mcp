import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";

export const GetTimeInput = z.object({
  timezone: z
    .string()
    .min(1, {
      error: 'The time zone is empty. Use an IANA name such as "Asia/Karachi", or leave it out for UTC.',
    })
    .max(64, { error: "The time zone name must be 64 characters or fewer." })
    .optional()
    .describe(
      'Optional IANA time zone name, for example "Asia/Karachi" or "Europe/London". Defaults to UTC.',
    ),
});

export const GetTimeOutput = z.object({
  timezone: z.string().describe('The time zone used, for example "Asia/Karachi" or "UTC".'),
  iso: z.string().describe("The current time in ISO 8601, with its UTC offset."),
  utcOffset: z.string().describe('The UTC offset, for example "+05:00", or "Z" for UTC.'),
  readable: z.string().describe("The current date and time in a readable form."),
});

type TimeNow = z.infer<typeof GetTimeOutput>;

/**
 * Describes the moment `now` in `timeZone`. Throws a RangeError if the zone is unknown.
 *
 * Only Intl is used: the Workers runtime ships full time-zone data, so no date library is needed.
 */
export function timeIn(timeZone: string, now: Date): TimeNow {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    // "h23" counts hours 00 to 23. `hour12: false` can print "24" at midnight.
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    timeZoneName: "longOffset",
  }).formatToParts(now);
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((candidate) => candidate.type === type)?.value ?? "";

  // "longOffset" prints "GMT+05:00". A zero offset prints "GMT" or "GMT+00:00", depending on the
  // ICU version (the Workers runtime prints the second), so both become ISO 8601's "Z".
  const offset = part("timeZoneName").replace("GMT", "");
  const utcOffset = offset === "" || offset === "+00:00" || offset === "-00:00" ? "Z" : offset;
  const date = `${part("year")}-${part("month")}-${part("day")}`;
  const time = `${part("hour")}:${part("minute")}:${part("second")}`;

  const readable = new Intl.DateTimeFormat("en-US", { timeZone, dateStyle: "full", timeStyle: "long" });
  return {
    timezone: readable.resolvedOptions().timeZone,
    iso: `${date}T${time}${utcOffset}`,
    utcOffset,
    readable: readable.format(now),
  };
}

/** Registers the `get_time` tool on a server. Called by createServer() for every request. */
export function registerGetTime(server: McpServer): void {
  server.registerTool(
    "get_time",
    {
      title: "Get the current time",
      description:
        'Returns the current date and time, optionally in a given IANA time zone such as "Asia/Karachi". ' +
        "Use when the user asks what time or date it is anywhere. Without a time zone it returns UTC.",
      inputSchema: GetTimeInput,
      outputSchema: GetTimeOutput,
      annotations: {
        title: "Get the current time",
        readOnlyHint: true,
        destructiveHint: false,
        openWorldHint: false,
      },
    },
    async ({ timezone = "UTC" }) => {
      let now: TimeNow;
      try {
        now = timeIn(timezone, new Date());
      } catch (error) {
        // Intl throws a RangeError for a zone it doesn't know. Turn it into an error the model
        // can recover from, with a valid example, instead of a generic failure.
        if (!(error instanceof RangeError)) throw error;
        return {
          isError: true,
          content: [
            {
              type: "text",
              text: `Unknown time zone "${timezone}". Use an IANA name such as "Asia/Karachi" or "UTC".`,
            },
          ],
        };
      }
      return {
        content: [{ type: "text", text: `It is ${now.readable} in ${now.timezone}.` }],
        structuredContent: now,
      };
    },
  );
}
