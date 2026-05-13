#!/usr/bin/env bash
# Local-development orchestration script.
# Wraps the pnpm invocations that show up most often in `docs/demo-script.md`
# and the README Quickstart, so the operator types one command instead of five.
#
# Environment variables (optional):
#   ANTHROPIC_API_KEY (or MODEL_API_KEY)
#     Enables the model-driven paths: golden-case evals, the "Regenerate with
#     model" button in the operator app, and the `regenerate` subcommand.
#     Set in your shell (export ANTHROPIC_API_KEY=sk-…) *or* drop a `.env`
#     file at the repo root with the same KEY=VALUE shape. Shell exports win
#     over `.env` values; missing-key paths exit cleanly without a stack trace.
#
# Usage:
#   ./scripts/local.sh                       # equivalent to `dev`
#   ./scripts/local.sh setup                 # install deps + build the OSDK fixture
#   ./scripts/local.sh dev                   # start the operator app on :5173 (default)
#   ./scripts/local.sh example               # run the terminal walkthrough end-to-end
#   ./scripts/local.sh gates                 # what CI runs: typecheck + lint + tests + policy evals
#   ./scripts/local.sh data                  # regenerate synthetic CSVs + rebuild fixture
#   ./scripts/local.sh build                 # production vite build of the operator app
#   ./scripts/local.sh regenerate EX-XXXXX   # call the model for one exception (needs API key)
#   ./scripts/local.sh eval-full             # full eval suite (needs API key)
#   ./scripts/local.sh help                  # show this help

set -euo pipefail

# Anchor every command to the repo root so the script works from any cwd.
REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$REPO_ROOT"

# Colours only when stdout is a TTY — keeps CI logs clean.
if [[ -t 1 ]]; then
  C_RESET=$'\033[0m'
  C_BOLD=$'\033[1m'
  C_DIM=$'\033[2m'
  C_BLUE=$'\033[34m'
  C_GREEN=$'\033[32m'
  C_RED=$'\033[31m'
  C_YELLOW=$'\033[33m'
else
  C_RESET=''; C_BOLD=''; C_DIM=''; C_BLUE=''; C_GREEN=''; C_RED=''; C_YELLOW=''
fi

step() { printf "%s» %s%s\n" "$C_BLUE" "$1" "$C_RESET"; }
ok()   { printf "%s✓ %s%s\n" "$C_GREEN" "$1" "$C_RESET"; }
warn() { printf "%s! %s%s\n" "$C_YELLOW" "$1" "$C_RESET"; }
info() { printf "%s%s%s\n" "$C_DIM" "$1" "$C_RESET"; }
die()  { printf "%sx %s%s\n" "$C_RED" "$1" "$C_RESET" >&2; exit 1; }

require_cmd() {
  command -v "$1" >/dev/null 2>&1 || die "Required command not found: $1"
}

check_prereqs() {
  require_cmd node
  require_cmd pnpm
  # Soft-warn on Node major version — repo targets 22 per .nvmrc.
  local node_major
  node_major="$(node -p 'process.versions.node.split(".")[0]')"
  if [[ "$node_major" -lt 22 ]]; then
    warn "Node ${node_major} detected; this repo targets Node 22 (.nvmrc). Continuing anyway."
  fi
}

# Auto-load `.env` from the repo root. Only sets a variable if it is not
# already exported in the shell — so `export ANTHROPIC_API_KEY=...` in your
# session always wins over the `.env` file. Quoted values are unquoted; lines
# starting with `#` and blank lines are skipped. `.env` is gitignored.
load_dotenv() {
  local env_file="$REPO_ROOT/.env"
  [[ -f "$env_file" ]] || return 0
  local line key value
  while IFS='' read -r line || [[ -n "$line" ]]; do
    # Skip blank lines and comments.
    [[ -z "$line" || "$line" =~ ^[[:space:]]*# ]] && continue
    if [[ "$line" =~ ^[[:space:]]*([A-Za-z_][A-Za-z0-9_]*)[[:space:]]*=[[:space:]]*(.*)$ ]]; then
      key="${BASH_REMATCH[1]}"
      value="${BASH_REMATCH[2]}"
      # Strip optional surrounding double or single quotes.
      if [[ "$value" =~ ^\"(.*)\"$ ]] || [[ "$value" =~ ^\'(.*)\'$ ]]; then
        value="${BASH_REMATCH[1]}"
      fi
      # Only export if not already set in the environment.
      if [[ -z "${!key:-}" ]]; then
        export "$key=$value"
      fi
    fi
  done < "$env_file"
}

# Reports whether the model-driven paths are usable. Returns 0 if a key is
# present (in either env var), 1 if neither is set.
has_api_key() {
  [[ -n "${ANTHROPIC_API_KEY:-}" || -n "${MODEL_API_KEY:-}" ]]
}

print_ai_status() {
  if has_api_key; then
    ok "Model API key detected — AI-driven paths enabled (logic/run-flow.ts → Anthropic Messages API)."
  else
    warn "No ANTHROPIC_API_KEY (or MODEL_API_KEY) set. The app still runs, but the 'Regenerate with model' button will return 400 and golden_cases evals will exit 1. See .env.example to enable."
  fi
}

usage() {
  sed -n '2,25p' "$0" | sed 's/^# \{0,1\}//'
}

cmd_setup() {
  check_prereqs
  step "pnpm install"
  pnpm install
  step "Building the OSDK fixture from sample-data/ CSVs"
  pnpm --filter @yopa/app build-fixture
  ok "Setup complete."
}

cmd_dev() {
  cmd_setup
  print_ai_status
  step "Starting the operator app on http://localhost:5173/"
  info "Ctrl-C to stop the dev server."
  pnpm --filter @yopa/app dev
}

cmd_example() {
  check_prereqs
  step "Running examples/01-status-conflict.ts"
  pnpm --filter @yopa/examples 01-status-conflict
}

cmd_gates() {
  check_prereqs
  step "Typecheck (all workspaces)"
  pnpm -r typecheck
  step "Lint (all workspaces)"
  pnpm -r lint
  step "Functions unit tests"
  pnpm --filter @yopa/functions test
  step "Logic unit tests"
  pnpm --filter @yopa/logic test
  step "Policy regression evals"
  pnpm --filter @yopa/evals eval:policy
  ok "All deterministic gates passed."
}

cmd_data() {
  check_prereqs
  step "Regenerating synthetic CSVs (seeded; output is byte-stable)"
  pnpm --filter @yopa/sample-data generate
  step "Rebuilding the OSDK fixture"
  pnpm --filter @yopa/app build-fixture
  ok "sample-data and fixture refreshed."
}

cmd_build() {
  check_prereqs
  step "Production vite build of the operator app"
  pnpm --filter @yopa/app build
  ok "Build artefacts at app/dist/"
}

cmd_regenerate() {
  check_prereqs
  local exception_id="${1:-}"
  if [[ -z "$exception_id" ]]; then
    die "Missing exception id. Usage: ./scripts/local.sh regenerate EX-00001"
  fi
  if ! has_api_key; then
    die "ANTHROPIC_API_KEY (or MODEL_API_KEY) is not set. Add it to .env or \`export\` it before running."
  fi
  step "Calling logic/recommend_action for $exception_id"
  pnpm --filter @yopa/app regenerate "$exception_id"
}

cmd_eval_full() {
  check_prereqs
  if ! has_api_key; then
    die "ANTHROPIC_API_KEY (or MODEL_API_KEY) is not set. The full eval needs one; run \`local.sh gates\` for the deterministic subset."
  fi
  step "Running full eval suite (policy + golden cases)"
  pnpm --filter @yopa/evals eval
}

main() {
  load_dotenv
  local cmd="${1:-dev}"
  # Shift past the subcommand so cmd_* can receive remaining args.
  if [[ $# -gt 0 ]]; then shift; fi
  case "$cmd" in
    setup)        cmd_setup ;;
    dev|app)      cmd_dev ;;
    example)      cmd_example ;;
    gates|ci)     cmd_gates ;;
    data)         cmd_data ;;
    build)        cmd_build ;;
    regenerate)   cmd_regenerate "$@" ;;
    eval-full)    cmd_eval_full ;;
    help|-h|--help) usage ;;
    *)
      printf "Unknown subcommand: %s\n\n" "$cmd" >&2
      usage
      exit 2
      ;;
  esac
}

main "$@"
