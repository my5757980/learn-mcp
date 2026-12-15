// The webhook URL rules (specs/step-15-events/research.md R10; contracts/event-delivery.md "URL
// rules"; FR-012). A client names the URL, and the server sends requests to it, so a URL must never
// become a way to reach something private: checked when given, and again before every request.
//
// - checkWebhookUrl: the rules on the text, the same as step 04's client document fetcher, plus the
//   private name suffixes and a length limit.
// - isGloballyRoutable: the rule on each address the name resolves to (src/events/webhook/resolve.ts),
//   from the IANA special-purpose registries, as the extension asks.
//
// A Worker can't pin the address it checked, so DNS rebinding isn't fully closed; that is safe while
// this Worker has no Workers VPC binding (research R10, NOTES.md's known limits).

/** The longest URL accepted. */
export const MAX_URL_LENGTH = 2048;

/** A URL that passed the rules, as the parser writes it, or why it didn't. Never the URL itself. */
export type UrlCheck = { ok: true; url: URL } | { ok: false; reason: string };

/** Name suffixes that only resolve inside a private network. */
const PRIVATE_SUFFIXES = [".localhost", ".local", ".internal", ".home.arpa"];

/** The rules on a URL's text. The reason never repeats the URL, which may hold a token. */
export function checkWebhookUrl(text: string): UrlCheck {
  if (text.length > MAX_URL_LENGTH) return refused(`the URL is over ${MAX_URL_LENGTH.toLocaleString("en-US")} characters`);
  if (!URL.canParse(text)) return refused("it isn't an absolute URL");
  // The parser normalizes hosts: other spellings of an IPv4 address become dotted form.
  const url = new URL(text);
  if (url.protocol !== "https:") return refused("it must use https");
  if (url.username !== "" || url.password !== "") return refused("it must not contain a user name or password");
  const host = url.hostname.toLowerCase().replace(/\.$/, "");
  if (host.startsWith("[") || parseIpv4(host) !== null) return refused("it must name a host, not an IP address");
  if (host === "localhost" || PRIVATE_SUFFIXES.some((suffix) => host.endsWith(suffix))) {
    return refused("it must not name a host on a private network");
  }
  if (!host.includes(".")) return refused("it must name a full domain name");
  return { ok: true, url };
}

function refused(reason: string): UrlCheck {
  return { ok: false, reason: `The webhook URL is not allowed: ${reason}.` };
}

/** IPv4 blocks that are not globally routable, as [first address, prefix length]. */
const IPV4_BLOCKED: readonly [string, number][] = [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  ["224.0.0.0", 3], // multicast (224/4), reserved (240/4) and broadcast
];

/**
 * Whether an address (text, as DNS gives it) is globally routable. Anything that doesn't parse is
 * refused, so a strange answer fails closed.
 *
 * IPv6 is accepted only in global unicast, 2000::/3, minus its special blocks (2001::/23 protocol
 * assignments, 2001:db8::/32 documentation, 2002::/16 6to4, 3fff::/20 documentation). That refuses
 * every IPv6 range research R10 lists (::, ::1, IPv4-mapped, 64:ff9b::/96, 100::/64, fc00::/7,
 * fe80::/10, ff00::/8) and anything else outside global unicast.
 */
export function isGloballyRoutable(address: string): boolean {
  const v4 = parseIpv4(address);
  if (v4 !== null) return !IPV4_BLOCKED.some(([first, prefix]) => inBlock(v4, parseIpv4(first) as number, prefix));
  const v6 = parseIpv6(address);
  if (v6 === null) return false;
  const [a, b] = v6;
  if ((a & 0xe000) !== 0x2000) return false; // outside 2000::/3
  if (a === 0x2001 && b < 0x0200) return false; // 2001::/23
  if (a === 0x2001 && b === 0x0db8) return false; // 2001:db8::/32
  if (a === 0x2002) return false; // 2002::/16
  if (a === 0x3fff && b < 0x1000) return false; // 3fff::/20
  return true;
}

function inBlock(address: number, first: number, prefix: number): boolean {
  const mask = prefix === 0 ? 0 : (0xffffffff << (32 - prefix)) >>> 0;
  return ((address & mask) >>> 0) === ((first & mask) >>> 0);
}

/** A dotted IPv4 address as a number, or null. Leading zeros are refused, as DNS never writes them. */
function parseIpv4(text: string): number | null {
  const parts = text.split(".");
  if (parts.length !== 4) return null;
  let value = 0;
  for (const part of parts) {
    if (!/^(0|[1-9]\d{0,2})$/.test(part)) return null;
    const n = Number(part);
    if (n > 255) return null;
    value = value * 256 + n;
  }
  return value;
}

/** An IPv6 address as its eight 16-bit groups, or null. Takes "::" and a dotted IPv4 tail. */
function parseIpv6(text: string): number[] | null {
  if (text.length === 0 || text.length > 45 || !/^[0-9A-Fa-f:.]+$/.test(text)) return null;
  let groupsText = text;
  const tail: number[] = [];
  if (text.includes(".")) {
    // A dotted IPv4 tail, as in ::ffff:10.0.0.5: the last 32 bits.
    const lastColon = text.lastIndexOf(":");
    const v4 = lastColon < 0 ? null : parseIpv4(text.slice(lastColon + 1));
    if (v4 === null) return null;
    tail.push(v4 >>> 16, v4 & 0xffff);
    groupsText = text.slice(0, lastColon + 1);
    // Keep a "::" before the tail; drop a single separating ":".
    if (!groupsText.endsWith("::")) groupsText = groupsText.slice(0, -1);
  }
  const halves = groupsText.split("::");
  if (halves.length > 2) return null;
  const groupsOf = (part: string) => (part === "" ? [] : part.split(":"));
  const left = groupsOf(halves[0]);
  const right = halves.length === 2 ? groupsOf(halves[1]) : [];
  if ([...left, ...right].some((group) => !/^[0-9A-Fa-f]{1,4}$/.test(group))) return null;
  const known = left.length + right.length + tail.length;
  if (halves.length === 1 ? known !== 8 : known > 7) return null;
  const hex = (group: string) => Number.parseInt(group, 16);
  return [...left.map(hex), ...Array.from({ length: 8 - known }, () => 0), ...right.map(hex), ...tail];
}
