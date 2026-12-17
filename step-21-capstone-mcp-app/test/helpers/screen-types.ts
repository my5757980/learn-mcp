import type { z } from "zod";
import type { DashboardOutput } from "../../src/dashboard/schema";
import type { CreatedOrderOutput } from "../../src/tools/create-order";
import type { GetMyPlanOutput, MyUsageOutput } from "../../src/tools/get-my-plan";
import type { GetReportStatusOutput } from "../../src/tools/get-report-status";
import type { SalesSummaryOutput } from "../../src/tools/get-sales-summary";
import type { ListOrdersOutput } from "../../src/tools/list-orders";
import type { OpenOrderFormOutput } from "../../src/tools/open-order-form";
import type { DashboardView } from "../../widgets/dashboard/view";
import type { FormData, SavedOrder } from "../../widgets/order-form/form-state";
import type { OrdersOutput } from "../../widgets/orders-table/paging";
import type { MyPlanView } from "../../widgets/plan-usage/view";
import type { SalesSummaryView } from "../../widgets/sales-chart/bars";
import type { ReportStatusView } from "../../widgets/task-status/view";

// The screens read the tools' structured results through types of their own, kept in widgets/ so a
// screen never imports the server's code. These lines keep the two in step: `npm run typecheck`
// fails if a tool's output no longer fits what its screen reads. Nothing here runs.

/** Compiles only when a tool's Output can be used where its screen expects Screen. */
type Fits<Screen, Output extends Screen> = Output;

export type OrdersTableFits = Fits<OrdersOutput, z.infer<typeof ListOrdersOutput>>;
export type SalesChartFits = Fits<SalesSummaryView, z.infer<typeof SalesSummaryOutput>>;
export type OrderFormFits = Fits<FormData, z.infer<typeof OpenOrderFormOutput>>;
export type SavedOrderFits = Fits<SavedOrder, z.infer<typeof CreatedOrderOutput>>;
// Step 14: the TaskStatus screen reads get_report_status's run.
export type TaskStatusFits = Fits<ReportStatusView, z.infer<typeof GetReportStatusOutput>>;
// Step 19: the dashboard screen reads show_sales_dashboard's parts.
export type DashboardFits = Fits<DashboardView, z.infer<typeof DashboardOutput>>;
// Step 20: the plan and usage screen reads get_my_plan's answer, with the plan or with the month alone.
export type PlanUsageFits = Fits<MyPlanView, z.infer<typeof GetMyPlanOutput>>;
export type UsageAloneFits = Fits<MyPlanView, z.infer<typeof MyUsageOutput>>;
