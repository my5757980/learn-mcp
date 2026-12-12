// The outbound seam (specs/step-15-events/tasks.md T020). Every request the events code sends to a
// client's URL, and every lookup of its host, goes through this one object, so a test can stand in
// for the network: test/setup.ts installs a transport that refuses everything, and a test that needs
// an endpoint installs a fake (test/helpers/webhook-fake.ts). Only tests replace it; nothing in env
// switches it, so a deployed Worker always uses the real network.

import { resolveHost } from "./resolve";

export type Transport = {
  /** Sends one request. The caller sets redirect: "manual" and its own time limit. */
  fetch: (url: string, init: RequestInit) => Promise<Response>;
  /** Every A and AAAA address of a host, or a ResolveError. */
  resolve: (host: string) => Promise<string[]>;
};

/** The real network: the Worker's fetch, and DNS over HTTPS. */
export const realTransport: Transport = {
  fetch: (url, init) => fetch(url, init),
  resolve: (host) => resolveHost(host),
};

/** The transport the events code uses. Tests assign its fields; the Worker never does. */
export const transport: Transport = { ...realTransport };
