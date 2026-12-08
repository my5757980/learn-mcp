import type { z } from "zod";
import type { CreatedOrderOutput } from "../../src/tools/create-order";
import type { SalesSummaryOutput } from "../../src/tools/get-sales-summary";
import type { ListOrdersOutput } from "../../src/tools/list-orders";
import type { OpenOrderFormOutput } from "../../src/tools/open-order-form";
import type { FormData, SavedOrder } from "../../widgets/order-form/form-state";
import type { OrdersOutput } from "../../widgets/orders-table/paging";
import type { SalesSummaryView } from "../../widgets/sales-chart/bars";

// The screens read the tools' structured results through types of their own, kept in widgets/ so a
// screen never imports the server's code. These lines keep the two in step: `npm run typecheck`
// fails if a tool's output no longer fits what its screen reads. Nothing here runs.

/** Compiles only when a tool's Output can be used where its screen expects Screen. */
type Fits<Screen, Output extends Screen> = Output;

export type OrdersTableFits = Fits<OrdersOutput, z.infer<typeof ListOrdersOutput>>;
export type SalesChartFits = Fits<SalesSummaryView, z.infer<typeof SalesSummaryOutput>>;
export type OrderFormFits = Fits<FormData, z.infer<typeof OpenOrderFormOutput>>;
export type SavedOrderFits = Fits<SavedOrder, z.infer<typeof CreatedOrderOutput>>;
