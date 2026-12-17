#!/usr/bin/env bash
# The architecture check (ARCHITECTURE.md).
#
#   bash scripts/check-architecture.sh      (or: npm run check:architecture)
#
# It searches the Worker's code (src/) for every rule in ARCHITECTURE.md, and prints
# "R<n> <rule>: <file>:<line>: <the line>" for each place that crosses one. It exits 1 if any rule is
# crossed, and 2 if a folder or an allowed file it needs is missing or a search fails, so a broken check
# never passes quietly. CI runs it on every push (.github/workflows/step-21-release.yml).
#
# It reads text and doesn't understand the code. ARCHITECTURE.md, "What the check can't catch", says what
# that leaves to the tests.
set -euo pipefail

cd "$(dirname "$0")/.."

crossings=0

# Stops the check: something it needs isn't there, so it can't say the code is fine.
broken() {
  echo "check-architecture: $1" >&2
  exit 2
}

for folder in src src/tools src/auth db; do
  [ -d "$folder" ] || broken "the folder $folder is missing."
done
for file in db/tenant.ts src/index.ts src/tenancy/db.ts src/tenancy/members.ts src/auth/auth.ts \
  src/auth/page-routes.ts src/inventory/movements.ts src/inventory/orders.ts src/security/confirm.ts \
  src/security/limits.ts src/imports/queue.ts; do
  [ -f "$file" ] || broken "$file is missing, so a rule's allowed list is out of date. Update ARCHITECTURE.md first."
done

# Prints every "file:line:text" in the code under the given paths that matches the pattern, skipping
# lines that are comments, and the screens' built pages, which never run in the Worker. grep's exit 1 means
# no match; anything above 1 is a failed search.
search() {
  local pattern="$1"
  shift
  local found code
  set +e
  found=$(grep -rnHE --include='*.ts' --include='*.tsx' --include='*.js' --include='*.mjs' --include='*.cjs' \
    --exclude='*.generated.ts' -e "$pattern" "$@" 2>&1)
  code=$?
  set -e
  [ "$code" -le 1 ] || broken "the search for '$pattern' in $* failed: $found"
  [ -n "$found" ] || return 0
  # The text after "file:line:"; a line that starts with // or * (or /*) is a comment.
  printf '%s\n' "$found" | awk '{ text = $0; sub(/^[^:]*:[0-9]+:/, "", text); if (text !~ /^[[:space:]]*(\/\/|\*|\/\*)/) print }'
}

# Reports each match outside the allowed places as a crossing of the rule. An allowed place is a file, or a
# folder written with a slash at its end. The search runs in an assignment, not in a pipe, so a failed
# search stops the whole check (set -e) instead of only a subshell.
# Usage: check <rule label> <pattern> <paths, space-separated> [allowed places...]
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
      case "$allowed" in
        */) [[ "$file" == "$allowed"* ]] && ok=1 ;;
        *) [ "$file" = "$allowed" ] && ok=1 ;;
      esac
    done
    if [ "$ok" -eq 0 ]; then
      echo "$rule: $line"
      crossings=$((crossings + 1))
    fi
  done <<< "$found"
}

# R1: in the Worker, only src/tenancy/db.ts imports the database driver.
check "R1 database-driver" "(from|require\(|import\()[[:space:]]*['\"]pg(/[^'\"]*)?['\"]" "src" src/tenancy/db.ts

# R2: in the Worker, only src/tenancy/db.ts starts a transaction and calls setCompany, and only db/tenant.ts
# (which db.ts imports) calls set_config. The owner's scripts in db/ may do both.
check "R2 transactions" "['\"\`][[:space:]]*(BEGIN|START TRANSACTION)\b" "src" src/tenancy/db.ts
check "R2 transactions" "\bsetCompany[[:space:]]*\(" "src" src/tenancy/db.ts
check "R2 transactions" "set_config[[:space:]]*\(" "src db" db/tenant.ts

# R3: only src/tenancy/db.ts reads the Hyperdrive binding.
check "R3 hyperdrive" "\bHYPERDRIVE\b" "src" src/tenancy/db.ts

# R4: no tool's input names a company or a person; both come from the verified token.
check "R4 tool-inputs" "\b(org|user|company|tenant)_?[iI]d[[:space:]]*:[[:space:]]*z\." "src/tools"

# R5: only the sign-in code and the members module query D1.
check "R5 people" "\.prepare[[:space:]]*\(" "src" src/auth/ src/tenancy/members.ts

# R6 and R7: the stock ledger and the orders' history each have one writer.
writes="(INSERT INTO|UPDATE|DELETE FROM)[[:space:]]+(public\.)?"
check "R6 stock-ledger" "${writes}stock_movements\b" "src" src/inventory/movements.ts
check "R7 order-history" "${writes}purchase_order(s|_lines|_events)\b" "src" src/inventory/orders.ts

# R8: only the confirmation module touches the spent confirmations.
check "R8 confirmations" "\bused_confirmations\b" "src" src/security/confirm.ts

# R9: only limits.ts uses the rate-limit bindings, and there every key comes from tenantKey.
check "R9 limits" "\b(CALL_LIMIT|CHANGE_LIMIT)\b" "src" src/security/limits.ts
keys=$(search "\bkey:" src/security/limits.ts)
[ -n "$keys" ] || broken "src/security/limits.ts sets no key. Update ARCHITECTURE.md first."
while IFS= read -r line; do
  case "$line" in
    *"key: tenantKey("*) ;;
    *) echo "R9 limits: $line (the key must come from tenantKey)"; crossings=$((crossings + 1)) ;;
  esac
done <<< "$keys"

# R10: only queue.ts sends to a queue, and it builds each message's envelope from the verified context.
check "R10 queue" "\.send(Batch)?[[:space:]]*\(" "src" src/imports/queue.ts
[ -n "$(search "\benvelopeFor[[:space:]]*\(" src/imports/queue.ts)" ] || {
  echo "R10 queue: src/imports/queue.ts sends messages without envelopeFor"
  crossings=$((crossings + 1))
}

# R11: each secret is read only where it is needed.
check "R11 secrets" "\bBETTER_AUTH_SECRET\b" "src" src/auth/auth.ts src/auth/page-routes.ts src/index.ts
check "R11 secrets" "\bCONFIRM_STATE_KEY\b" "src" src/security/confirm.ts

if [ "$crossings" -gt 0 ]; then
  echo "check-architecture: $crossings place(s) cross a rule in ARCHITECTURE.md." >&2
  exit 1
fi
echo "check-architecture: all 11 rules hold."
