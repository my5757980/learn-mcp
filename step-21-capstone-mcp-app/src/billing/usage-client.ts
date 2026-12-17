import { env } from "cloudflare:workers";
import { type TenantContext, tenantObjectName } from "../tenant";
import type { CompanyUsage } from "./usage";

/**
 * The company's own counter: the only code that turns a context into a CompanyUsage object
 * (ARCHITECTURE.md, R5). The name is step 07's company-wide one, `org:<orgId>`, and the company comes
 * only from the verified token, or on the plans page from the signed-in person's own memberships.
 *
 * `namespace` is the Worker's own binding; a test passes another only to make the object unreachable.
 */
export function companyUsage(
  ctx: Pick<TenantContext, "orgId" | "userId">,
  namespace: DurableObjectNamespace<CompanyUsage> = env.COMPANY_USAGE,
): DurableObjectStub<CompanyUsage> {
  return namespace.getByName(tenantObjectName(ctx, "company"));
}
