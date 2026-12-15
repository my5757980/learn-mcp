// Step 16: one spelling of a tool's arguments (plan.md, decision 2). A confirmation binds to what the
// arguments mean, so the same arguments with their keys in another order bind the same, and anything
// else, even one changed letter, binds differently.

/** The JSON of `value` with every object's keys sorted, at every depth, and undefined fields left out. */
export function canonicalJson(value: unknown): string {
  return JSON.stringify(sortKeys(value));
}

function sortKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortKeys);
  if (typeof value !== "object" || value === null) return value;
  const sorted: Record<string, unknown> = {};
  for (const key of Object.keys(value).sort()) {
    const item = (value as Record<string, unknown>)[key];
    if (item !== undefined) sorted[key] = sortKeys(item);
  }
  return sorted;
}
