#!/usr/bin/env bash
# The architecture check (ARCHITECTURE.md; specs/step-17-testing-and-observability/spec.md US5, FR-008).
#
#   bash scripts/check-architecture.sh      (or: npm run check:architecture)
#
# It searches the Worker's code (src/) for every rule in ARCHITECTURE.md that a search can check, and
# prints "R<n> <rule>: <file>:<line>: <the line>" for each place that crosses one. It exits 1 if any
# rule is crossed, and 2 if a folder or an allowed file it needs is missing or a search fails, so a
# broken check never passes quietly. CI runs it on every push (.github/workflows/step-20-tests.yml).
#
# What it can't catch, because it reads text and doesn't understand the code:
# - code that reaches the same thing another way: a dynamic import, a renamed re-export of `pg`, a
#   binding read through a variable (env[name]), a secret copied into another variable and passed on;
# - a rule crossed in a trailing comment's place: a line that starts with // or * is skipped as a
#   comment, but any other line counts, even if the match is in a comment at its end;
# - whether an allowed file uses its permission well: db.ts may import pg, and nothing here checks
#   what it does with it (the tests do);
# - a tool's input schema built in another file and imported, or an ID field with an unusual name
#   (R4 looks only for orgId, userId, companyId and tenantId, in either spelling, in src/tools);
# - the scripts in scripts/ and db/, which run on the learner's computer with the owner's connection
#   and are outside the Worker, so these rules don't apply to them.
set -euo pipefail

cd "$(dirname "$0")/.."

crossings=0

# Files the rules already allow but nobody has written yet. A rule and the code it governs never change
# in the same commit, so step 20's rules came first. Each one moves to the list of needed files below
# once it exists.
coming="src/billing/usage-client.ts src/billing/upgrade-link.ts src/billing/stripe.ts src/billing/store.ts src/billing/webhook.ts"

# Stops the check: something it needs isn't there, so it can't say the code is fine.
broken() {
  echo "check-architecture: $1" >&2
  exit 2
}

for folder in src src/tools db; do
  [ -d "$folder" ] || broken "the folder $folder is missing."
done
for file in src/sales/db.ts db/tenant.ts src/tenancy/router.ts src/state/user-state-client.ts \
  src/tenancy/settings.ts src/tenancy/tier.ts src/auth/auth.ts src/auth/page-routes.ts src/index.ts \
  src/sales/page-marker.ts src/security/confirm.ts; do
  [ -f "$file" ] || broken "$file is missing, so a rule's allowed list is out of date. Update ARCHITECTURE.md first."
done

for file in $coming; do
  [ -f "$file" ] || echo "check-architecture: $file isn't written yet; the rules already cover it."
done

# Prints every "file:line:text" in the code under the given paths that matches the pattern, skipping
# lines that are comments. grep's exit 1 means no match; anything above 1 is a failed search.
search() {
  local pattern="$1"
  shift
  local found code
  set +e
  found=$(grep -rnHE --include='*.ts' --include='*.tsx' --include='*.js' --include='*.mjs' --include='*.cjs' -e "$pattern" "$@" 2>&1)
  code=$?
  set -e
  [ "$code" -le 1 ] || broken "the search for '$pattern' in $* failed: $found"
  [ -n "$found" ] || return 0
  # The text after "file:line:"; a line that starts with // or * (or /*) is a comment.
  printf '%s\n' "$found" | awk '{ text = $0; sub(/^[^:]*:[0-9]+:/, "", text); if (text !~ /^[[:space:]]*(\/\/|\*|\/\*)/) print }'
}

# Reports each match outside the allowed files as a crossing of the rule. The search runs in an
# assignment, not in a pipe, so a failed search stops the whole check (set -e) instead of only a subshell.
# Usage: check <rule label> <pattern> <paths, space-separated> [allowed files...]
check() {
  local rule="$1" pattern="$2" paths="$3"
  shift 3
  local found line file allowed ok
  # shellcheck disable=SC2086 # the paths are a fixed, space-free list
  found=$(search "$pattern" $paths)
  [ -n "$found" ] || return 0
  while IFS= read -r line; do
    file="${line%%:*}"
    ok=0
    for allowed in "$@"; do
      [ "$file" = "$allowed" ] && ok=1
    done
    if [ "$ok" -eq 0 ]; then
      echo "$rule: $line"
      crossings=$((crossings + 1))
    fi
  done <<< "$found"
}

# R1: in the Worker, only src/sales/db.ts imports the database driver.
check "R1 database-driver" "(from|require\(|import\()[[:space:]]*['\"]pg(/[^'\"]*)?['\"]" "src" src/sales/db.ts

# R2: in the Worker, only src/sales/db.ts starts a transaction and calls setCompany, and only
# db/tenant.ts (which db.ts imports) calls set_config. The owner's scripts in db/ may do both. Only db.ts
# asks company_for_checkout, the one question that has no company yet.
check "R2 transactions" "['\"\`][[:space:]]*(BEGIN|START TRANSACTION)\b" "src" src/sales/db.ts
check "R2 transactions" "\bsetCompany[[:space:]]*\(" "src" src/sales/db.ts
check "R2 transactions" "set_config[[:space:]]*\(" "src db" db/tenant.ts
check "R2 transactions" "\bcompany_for_checkout\b" "src" src/sales/db.ts

# R3: only the tenant router reads a Hyperdrive binding.
check "R3 hyperdrive" "\bHYPERDRIVE(_[A-Z0-9]+)?\b" "src" src/tenancy/router.ts

# R4: no tool's input names a company or a person; both come from the verified token.
check "R4 tool-inputs" "\b(org|user|company|tenant)_?[iI]d[[:space:]]*:[[:space:]]*z\." "src/tools"

# R5: only the two object clients name a Durable Object, and only with tenantObjectName.
check "R5 object-names" "\b(getByName|idFromName|idFromString|newUniqueId)[[:space:]]*\(" "src" \
  src/state/user-state-client.ts src/billing/usage-client.ts
for file in src/state/user-state-client.ts src/billing/usage-client.ts; do
  [ -f "$file" ] || continue # only a file in the "coming" list can be missing here
  named=$(search "\b(getByName|idFromName|idFromString|newUniqueId)[[:space:]]*\(" "$file")
  [ -n "$named" ] || broken "$file doesn't name a Durable Object. Update ARCHITECTURE.md first."
  while IFS= read -r line; do
    case "$line" in
      *"tenantObjectName("*) ;;
      *) echo "R5 object-names: $line (the name must come from tenantObjectName)"; crossings=$((crossings + 1)) ;;
    esac
  done <<< "$named"
done

# R6: only settings.ts and tier.ts use the KV namespace, and there every key comes from tenantKey.
check "R6 kv-keys" "\bCACHE\b" "src" src/tenancy/settings.ts src/tenancy/tier.ts
for file in src/tenancy/settings.ts src/tenancy/tier.ts; do
  uses=$(search "\bCACHE\b" "$file")
  [ -n "$uses" ] || continue
  while IFS= read -r line; do
    case "$line" in
      *"CACHE: KVNamespace"* | *"tenantKey("* | *", key)"* | *"(key,"*) ;;
      *) echo "R6 kv-keys: $line (the key must come from tenantKey)"; crossings=$((crossings + 1)) ;;
    esac
  done <<< "$uses"
  # A call that passes `key` needs the file's `const key = tenantKey(...)`.
  if [[ "$uses" == *", key)"* || "$uses" == *"(key,"* ]]; then
    made=$(search "const key = tenantKey\(" "$file")
    if [ -z "$made" ]; then
      echo "R6 kv-keys: $file uses a key that isn't made with tenantKey"
      crossings=$((crossings + 1))
    fi
  fi
done

# R7: each secret is read only where it is needed.
check "R7 secrets" "\b(BETTER_AUTH_SECRET|CONFIRM_STATE_KEY)\b" "src" \
  src/auth/auth.ts src/auth/page-routes.ts src/index.ts src/sales/page-marker.ts src/security/confirm.ts \
  src/billing/upgrade-link.ts
check "R7 secrets" "\b(STRIPE_SECRET_KEY|STRIPE_WEBHOOK_SECRET)\b" "src" src/billing/stripe.ts

# R8: only Stripe's webhook changes a company's plan. The statements live in the billing store, the one
# function that changes a plan is called only by the webhook, and nothing in the server writes the plans.
writes="(INSERT INTO|UPDATE|DELETE FROM)[[:space:]]+(public\.)?"
check "R8 plan-changes" "${writes}(company_plans|checkout_sessions|stripe_events)\b" "src" src/billing/store.ts
check "R8 plan-changes" "${writes}plans\b" "src"
check "R8 plan-changes" "\bapplyPlanEvent[[:space:]]*(<[^>]*>)?\(" "src" src/billing/store.ts src/billing/webhook.ts

# R9: only the Stripe client file imports Stripe's library.
check "R9 stripe-client" "(from|require\(|import\()[[:space:]]*['\"]stripe(/[^'\"]*)?['\"]" "src" src/billing/stripe.ts

if [ "$crossings" -gt 0 ]; then
  echo "check-architecture: $crossings place(s) cross a rule in ARCHITECTURE.md." >&2
  exit 1
fi
echo "check-architecture: all 9 rules hold."
