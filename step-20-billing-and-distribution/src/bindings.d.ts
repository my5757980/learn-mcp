// Step 18: the class behind USER_STATE, and from step 20 the one behind COMPANY_USAGE. cloudflare.config.ts
// binds each Durable Object by this
// Worker's name, and cf types a binding that names its Worker by a string without the class (only a
// Worker's definition carries it, and a Worker's config can't hold its own definition). The classes are
// this Worker's own (src/index.ts exports them), so each is named here, once.
declare namespace Cloudflare {
  interface Env {
    USER_STATE: DurableObjectNamespace<import("./state/user-state").UserState>;
    COMPANY_USAGE: DurableObjectNamespace<import("./billing/usage").CompanyUsage>;
  }
}
