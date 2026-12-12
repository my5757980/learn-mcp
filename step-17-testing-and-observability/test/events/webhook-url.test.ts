// The webhook URL rules (specs/step-15-events/research.md R10; contracts/event-delivery.md "URL rules";
// FR-012). Pure: the rules on the URL's text, and the rule on each address its name resolves to. The
// lookup itself is in src/events/webhook/resolve.ts.
import { describe, expect, it } from "vitest";
import { checkWebhookUrl, isGloballyRoutable } from "../../src/events/webhook/url";

describe("a webhook URL", () => {
  it("is accepted with https and a domain name", () => {
    for (const text of [
      "https://hooks.example.com/mcp/events",
      "https://example.com",
      "https://Hooks.Example.COM/a?b=c",
      "https://hooks.example.com:8443/x",
      "https://xn--caf-dma.example/hook",
    ]) {
      const checked = checkWebhookUrl(text);
      expect(checked.ok, text).toBe(true);
    }
  });

  it("gives back the URL as the parser writes it, which keys the subscription", () => {
    const checked = checkWebhookUrl("https://Hooks.Example.COM/a");
    expect(checked).toEqual({ ok: true, url: new URL("https://hooks.example.com/a") });
  });

  it.each([
    ["http", "http://hooks.example.com/x"],
    ["another scheme", "ftp://hooks.example.com/x"],
    ["a user name", "https://user@hooks.example.com/x"],
    ["a user name and password", "https://user:secret@hooks.example.com/x"],
    ["text that isn't a URL", "hooks.example.com/x"],
    ["an empty URL", ""],
    ["an IPv4 address", "https://10.0.0.5/x"],
    ["a public IPv4 address", "https://8.8.8.8/x"],
    ["an IPv6 address", "https://[::1]/x"],
    ["a public IPv6 address", "https://[2606:4700:4700::1111]/x"],
    ["an IPv4 address written as one decimal number", "https://167772165/x"],
    ["an IPv4 address written in hex", "https://0x0a000005/x"],
    ["an IPv4 address with hex parts", "https://0x0a.0.0.5/x"],
    ["an IPv4 address written in octal", "https://012.0.0.5/x"],
    ["an IPv4 address with a trailing dot", "https://10.0.0.5./x"],
    ["localhost", "https://localhost/x"],
    ["localhost with a trailing dot", "https://localhost./x"],
    ["a name under localhost", "https://app.localhost/x"],
    ["a .local name", "https://printer.local/x"],
    ["an .internal name", "https://db.internal/x"],
    ["a .home.arpa name", "https://router.home.arpa/x"],
    ["a one-word name", "https://intranet/x"],
    ["a URL over 2,048 characters", `https://hooks.example.com/${"a".repeat(2048)}`],
  ])("is refused: %s", (_name, text) => {
    const checked = checkWebhookUrl(text);
    expect(checked.ok).toBe(false);
    if (!checked.ok) expect(checked.reason.length).toBeGreaterThan(0);
  });

  it("never echoes the URL in its reason", () => {
    const checked = checkWebhookUrl("https://user:hunter2@hooks.example.com/private/path?token=abc");
    expect(checked.ok).toBe(false);
    if (!checked.ok) expect(checked.reason).not.toMatch(/hunter2|private|token|abc/);
  });
});

describe("an address a webhook's name resolves to", () => {
  it.each([
    ["0.0.0.0/8", ["0.0.0.0", "0.255.255.255"]],
    ["10/8", ["10.0.0.0", "10.255.255.255", "10.0.0.5"]],
    ["100.64/10", ["100.64.0.0", "100.127.255.255"]],
    ["127/8", ["127.0.0.1", "127.255.255.255"]],
    ["169.254/16", ["169.254.0.0", "169.254.169.254"]],
    ["172.16/12", ["172.16.0.0", "172.31.255.255"]],
    ["192.0.0/24", ["192.0.0.0", "192.0.0.255"]],
    ["192.0.2/24", ["192.0.2.1"]],
    ["192.168/16", ["192.168.0.0", "192.168.255.255"]],
    ["198.18/15", ["198.18.0.0", "198.19.255.255"]],
    ["198.51.100/24", ["198.51.100.7"]],
    ["203.0.113/24", ["203.0.113.9"]],
    ["224/4 and above", ["224.0.0.1", "239.255.255.255", "240.0.0.1", "255.255.255.255"]],
    ["::/128", ["::"]],
    ["::1", ["::1", "0:0:0:0:0:0:0:1"]],
    ["IPv4-mapped IPv6", ["::ffff:10.0.0.5", "::ffff:8.8.8.8", "::ffff:0a00:0005"]],
    ["64:ff9b::/96", ["64:ff9b::a00:5"]],
    ["100::/64", ["100::1"]],
    ["2001:db8::/32", ["2001:db8::1"]],
    ["fc00::/7", ["fc00::1", "fd12:3456::1"]],
    ["fe80::/10", ["fe80::1", "febf::1"]],
    ["ff00::/8", ["ff02::1"]],
  ])("is refused in %s", (_range, addresses) => {
    for (const address of addresses) expect(isGloballyRoutable(address), address).toBe(false);
  });

  it("is refused just inside each edge of 10/8, 172.16/12 and 100.64/10, and accepted just outside", () => {
    expect(isGloballyRoutable("9.255.255.255")).toBe(true);
    expect(isGloballyRoutable("11.0.0.0")).toBe(true);
    expect(isGloballyRoutable("172.15.255.255")).toBe(true);
    expect(isGloballyRoutable("172.32.0.0")).toBe(true);
    expect(isGloballyRoutable("100.63.255.255")).toBe(true);
    expect(isGloballyRoutable("100.128.0.0")).toBe(true);
  });

  it("is accepted when it is a public address", () => {
    for (const address of ["8.8.8.8", "1.1.1.1", "104.16.132.229", "2606:4700:4700::1111", "2001:4860:4860::8888", "2a00:1450:4001:80b::200e"]) {
      expect(isGloballyRoutable(address), address).toBe(true);
    }
  });

  it("is refused when it isn't an address at all, so a strange answer fails closed", () => {
    for (const address of ["", "example.com", "10.0.0", "10.0.0.256", "1.2.3.4.5", "::g", "1:2:3:4:5:6:7:8:9", "01.2.3.4"]) {
      expect(isGloballyRoutable(address), address).toBe(false);
    }
  });
});
