import { env } from "cloudflare:workers";
import { type TenantContext, tenantObjectName } from "../tenant";
import type { UserState } from "./user-state";

/**
 * The caller's own object: the only code that turns a context into a UserState object (research
 * R2, FR-004). The name comes from step 07's helper, `org:<orgId>:user:<userId>`, and the context
 * comes only from the verified token, so the same person in two companies gets two objects, and no
 * tool input can choose one.
 *
 * `namespace` is the Worker's own binding; a test passes another only to make the object
 * unreachable (research R7).
 */
export function userState(
  ctx: Pick<TenantContext, "orgId" | "userId">,
  namespace: DurableObjectNamespace<UserState> = env.USER_STATE,
): DurableObjectStub<UserState> {
  return namespace.getByName(tenantObjectName(ctx));
}
