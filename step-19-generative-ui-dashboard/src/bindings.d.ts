// Step 18: the class behind USER_STATE. cloudflare.config.ts binds the Durable Object by this
// Worker's name, and cf types a binding that names its Worker by a string without the class (only a
// Worker's definition carries it, and a Worker's config can't hold its own definition). The class is
// this Worker's own UserState (src/index.ts exports it), so it is named here, once.
declare namespace Cloudflare {
  interface Env {
    USER_STATE: DurableObjectNamespace<import("./state/user-state").UserState>;
  }
}
