import type { ReorderForm } from "../../src/screens/reorder-form";
import { amountText, formatMoney, lineTotal } from "../../src/shared/money";
import { ORDER_STATUS_WORDS, type OrderStatus } from "../../src/shared/order-rules";
import { STOCK_WORDS } from "../../src/shared/stock-rules";
import { countOf } from "../../src/shared/text";
import { formatQuantity, quantityOf, unitWord } from "../../src/shared/units";
import { Field, errorAttributes } from "../shared/Field";
import { Panel } from "../shared/Panel";
import { type Line, Status } from "../shared/Status";
import { Marked } from "../shared/ToneMark";
import { type Draft, type FormLine, type Group, isReady, readGroup, remarks } from "./draft";

/** How one supplier's order is getting on. Nothing is kept for one that nobody has pressed yet. */
export type Progress =
  | { kind: "sending" }
  | { kind: "made"; number: number; status: OrderStatus; total: string }
  /** The tool said no, in these words. */
  | { kind: "refused"; message: string }
  /** No answer came, so the order may be there. */
  | { kind: "unsure"; message: string };

export interface ReorderFormViewProps {
  form: ReorderForm;
  draft: Draft;
  /** By the supplier's number. */
  progress: Readonly<Record<number, Progress>>;
  line: Line | undefined;
  onDraft: (draft: Draft) => void;
  onOrder: (group: Group) => void;
  onShow: (orderNumber: number) => void;
}

/** What to order, one frame for each supplier. Each frame makes an order of its own. */
export function ReorderFormView(props: ReorderFormViewProps) {
  const { form, line } = props;
  const { groups, without_supplier, more } = form;
  if (groups.length === 0 && without_supplier.length === 0) {
    return (
      <main className="screen">
        <h1>Nothing needs an order</h1>
        <p>Nothing is low that isn't on its way already.</p>
      </main>
    );
  }
  return (
    <main className="screen">
      <div>
        <h1>What to order</h1>
        <p className="muted">Change the quantities, then make each order. Nothing goes to a supplier until you send it.</p>
      </div>
      {groups.map((group) => (
        <SupplierOrder key={group.supplier.number} group={group} {...props} />
      ))}
      {without_supplier.length > 0 && (
        <Panel title="No supplier yet" about="A manager sets a supplier for these first. Ask for it in the chat.">
          <ul className="lines">
            {without_supplier.map((product) => (
              <li key={product.code}>
                {product.name}
                <br />
                <Facts line={product} />
              </li>
            ))}
          </ul>
        </Panel>
      )}
      {more && <p className="muted">More products need an order: these are the most urgent ones.</p>}
      <Status line={line} />
    </main>
  );
}

/** One supplier's order: its products, what it comes to, and the button that makes it. */
function SupplierOrder({ form, group, draft, progress, onDraft, onOrder, onShow }: ReorderFormViewProps & { group: Group }) {
  const { supplier } = group;
  const { currency } = form;
  const state = progress[supplier.number];
  if (state?.kind === "made") {
    return (
      <Panel title={supplier.name}>
        <p>{`Purchase order ${state.number} is made: ${formatMoney(state.total, currency)}, ${ORDER_STATUS_WORDS[state.status]}.`}</p>
        <div className="buttons">
          <button type="button" className="main" onClick={() => onShow(state.number)}>
            {`Show order ${state.number}`}
          </button>
        </div>
      </Panel>
    );
  }
  const read = readGroup(group, draft);
  const locked = state?.kind === "sending" || state?.kind === "unsure";
  const terms = [
    /[1-9]/.test(supplier.minimum_order) ? `smallest order ${formatMoney(supplier.minimum_order, currency)}` : undefined,
    supplier.delivery_days === null ? undefined : `delivers in about ${countOf(supplier.delivery_days, "day")}`,
  ].filter((term) => term !== undefined);
  return (
    <Panel title={supplier.name} about={terms.length === 0 ? undefined : `Their terms: ${terms.join(", ")}.`}>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (!locked && isReady(read)) onOrder(group);
        }}
      >
        <ul className="lines">
          {group.lines.map((line) => (
            <ProductLine
              key={line.code}
              line={line}
              currency={currency}
              draft={draft}
              locked={locked}
              quantityError={read.quantityErrors[line.code]}
              priceError={read.priceErrors[line.code]}
              ordered={read.lines.find((ordered) => ordered.product === line.code)}
              onDraft={onDraft}
            />
          ))}
        </ul>
        <p className="total">{`Total: ${formatMoney(read.total, currency)}`}</p>
        {remarks(form, group, read).map((remark) => (
          <p key={remark} className="muted">
            {remark}
          </p>
        ))}
        <div className="buttons">
          <button type="submit" className="main" disabled={locked || !isReady(read)}>
            {state?.kind === "sending" ? "Making the order…" : "Make this order"}
          </button>
        </div>
        {(state?.kind === "refused" || state?.kind === "unsure") && <Status line={{ message: state.message, tone: "error" }} />}
      </form>
    </Panel>
  );
}

interface ProductLineProps {
  line: FormLine;
  currency: string;
  draft: Draft;
  locked: boolean;
  quantityError: string | undefined;
  priceError: string | undefined;
  /** The line as it would be ordered, or nothing while it isn't. */
  ordered: { quantity: number; unit_price?: string } | undefined;
  onDraft: (draft: Draft) => void;
}

/** One product: what is left of it, how much to order, and what that costs. */
function ProductLine({ line, currency, draft, locked, quantityError, priceError, ordered, onDraft }: ProductLineProps) {
  const quantityId = `quantity-${line.code}`;
  const priceId = `price-${line.code}`;
  const price = ordered?.unit_price ?? line.unit_price;
  return (
    <li className="line">
      <div>
        {line.name}
        <br />
        <Facts line={line} />
      </div>
      <div className="line-entry">
        <Field
          id={quantityId}
          label={
            <>
              {`Order, ${unitWord(2, line.unit)}`}
              <span className="visually-hidden">{` of ${line.name}`}</span>
            </>
          }
          error={quantityError}
        >
          <input
            id={quantityId}
            type="text"
            inputMode="decimal"
            autoComplete="off"
            disabled={locked}
            value={draft.quantities[line.code] ?? ""}
            {...errorAttributes(quantityId, quantityError)}
            onChange={(event) => onDraft({ ...draft, quantities: { ...draft.quantities, [line.code]: event.target.value } })}
          />
        </Field>
        {line.unit_price === null && (
          <Field
            id={priceId}
            label={
              <>
                {`Price for one, ${currency}`}
                <span className="visually-hidden">{`, ${line.name}`}</span>
              </>
            }
            error={priceError}
          >
            <input
              id={priceId}
              type="text"
              inputMode="decimal"
              autoComplete="off"
              disabled={locked}
              value={draft.prices[line.code] ?? ""}
              {...errorAttributes(priceId, priceError)}
              onChange={(event) => onDraft({ ...draft, prices: { ...draft.prices, [line.code]: event.target.value } })}
            />
          </Field>
        )}
        <span className="line-total">
          {line.unit_price !== null && <span className="muted">{`at ${formatMoney(line.unit_price)} `}</span>}
          {ordered !== undefined && price !== null && formatMoney(amountText(lineTotal(ordered.quantity, price)), currency)}
        </span>
      </div>
    </li>
  );
}

/** What is left of a product, and what is coming. */
function Facts({ line }: { line: FormLine }) {
  const facts = [
    `${quantityOf(line.on_hand, line.unit)} left`,
    line.on_order > 0 ? `${formatQuantity(line.on_order)} on the way` : undefined,
    line.days_left === null || line.status === "out" ? undefined : `about ${countOf(line.days_left, "day")}`,
    line.target_level === null ? undefined : `target ${formatQuantity(line.target_level)}`,
  ].filter((fact) => fact !== undefined);
  return (
    <span className="muted">
      <Marked tone={line.status === "out" ? "bad" : line.status === "low" ? "warning" : "plain"}>{STOCK_WORDS[line.status]}</Marked>
      {`: ${facts.join(", ")}`}
    </span>
  );
}
