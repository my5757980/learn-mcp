import { McpServer } from "@modelcontextprotocol/server";
import { SkillsExtension } from "@modelcontextprotocol/server/ext/skills";
import { INTRODUCTION } from "./introduction";
import { auditEveryTool } from "./security/audit";
import { SKILL_BASE_URI, skillSource } from "./skills/source";
import type { TenantContext } from "./tenant";
import { registerAddProduct } from "./tools/add-product";
import { registerAddSupplier } from "./tools/add-supplier";
import { registerApprovePurchaseOrder } from "./tools/approve-purchase-order";
import { registerCancelPurchaseOrder } from "./tools/cancel-purchase-order";
import { registerCreatePurchaseOrder } from "./tools/create-purchase-order";
import { registerGetCompany } from "./tools/get-company";
import { registerGetImportStatus } from "./tools/get-import-status";
import { registerGetProduct } from "./tools/get-product";
import { registerGetSupplier } from "./tools/get-supplier";
import { registerImportFromCsv } from "./tools/import-from-csv";
import { registerInviteMember } from "./tools/invite-member";
import { registerListCompanyMembers } from "./tools/list-company-members";
import { registerListPurchaseOrders } from "./tools/list-purchase-orders";
import { registerListStockMovements } from "./tools/list-stock-movements";
import { registerListSuppliers } from "./tools/list-suppliers";
import { registerMarkOrderSent } from "./tools/mark-order-sent";
import { registerOpenReorderForm } from "./tools/open-reorder-form";
import { registerReceiveDelivery } from "./tools/receive-delivery";
import { registerRecordStockCount } from "./tools/record-stock-count";
import { registerRecordStockMovements } from "./tools/record-stock-movements";
import { registerRemoveMember } from "./tools/remove-member";
import { registerSetSupplierPrices } from "./tools/set-supplier-prices";
import { registerShowInventoryDashboard } from "./tools/show-inventory-dashboard";
import { registerShowPurchaseOrder } from "./tools/show-purchase-order";
import { registerShowStock } from "./tools/show-stock";
import { registerUpdateCompanyPlaybook } from "./tools/update-company-playbook";
import { registerUpdateCompanySettings } from "./tools/update-company-settings";
import { registerUpdateProduct } from "./tools/update-product";
import { registerUpdateSupplier } from "./tools/update-supplier";
import { SERVER_VERSION } from "./version";
import { registerScreens } from "./widgets/resources";

/** Every tool, in the order the model reads them: the everyday ones first. */
const TOOLS = [
  // Stock.
  registerShowStock,
  registerGetProduct,
  registerListStockMovements,
  registerRecordStockMovements,
  registerRecordStockCount,
  // Purchase orders.
  registerOpenReorderForm,
  registerCreatePurchaseOrder,
  registerListPurchaseOrders,
  registerShowPurchaseOrder,
  registerApprovePurchaseOrder,
  registerMarkOrderSent,
  registerReceiveDelivery,
  registerCancelPurchaseOrder,
  // Suppliers and the catalog.
  registerListSuppliers,
  registerGetSupplier,
  registerSetSupplierPrices,
  registerAddProduct,
  registerUpdateProduct,
  registerAddSupplier,
  registerUpdateSupplier,
  registerImportFromCsv,
  registerGetImportStatus,
  // The whole picture.
  registerShowInventoryDashboard,
  // The company and its people.
  registerGetCompany,
  registerUpdateCompanySettings,
  registerUpdateCompanyPlaybook,
  registerListCompanyMembers,
  registerInviteMember,
  registerRemoveMember,
] as const;

/**
 * Builds a brand-new MCP server for one request. Nothing about one request can leak into another, because nothing is
 * shared between them: the data is in Neon and D1, not here.
 *
 * `ctx` is who calls, as the /mcp guard verified it: the company, the person, their role and the request's ID. Every
 * tool works for that company only, through src/tenancy/db.ts, and none of them takes a company or a person as input.
 */
export function createServer(ctx: TenantContext): McpServer {
  const server = new McpServer(
    { name: "learn-mcp-step-21", version: SERVER_VERSION },
    {
      // Both lists are fixed when the server is deployed, so neither announces changes.
      capabilities: { tools: { listChanged: false }, resources: { listChanged: false } },
      instructions: INTRODUCTION,
    },
  );
  // First, because it wraps every tool registered after it: the limits before it, the audit row after it.
  auditEveryTool(server, ctx);
  for (const register of TOOLS) register(server, ctx);
  registerScreens(server);
  // Private and never kept: one of the two is written for the caller's company, as it is at this moment.
  new SkillsExtension({ source: skillSource(ctx), baseUri: SKILL_BASE_URI, cacheHint: { ttlMs: 0, cacheScope: "private" } }).attach(server);
  return server;
}
