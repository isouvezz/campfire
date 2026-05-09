#!/usr/bin/env bash
# scripts/ralph/audit-loop.sh - purpose-built fresh-context loop for the audit-improve pattern
# Replaces ralph.sh's prd.json model with our scoreboard.json domain-score model.
# Spawns a fresh `claude --print` per iteration. Each iteration runs the audit-loop prompt
# at .claude/commands/ralph-loop.md (customized in Phase B2 of the plan).
#
# Usage: scripts/ralph/audit-loop.sh [--max-iterations N] [--stop-at HH:MM] [--verbose]

set -u

MAX_ITERATIONS=60
STOP_AT=""
VERBOSE=false
PROMPT_FILE=".claude/commands/ralph-loop.md"
STATUS_FILE=".claude/audit-loop.local.json"
GUARDRAILS_FILE="plans/guardrails.md"
SCOREBOARD_FILE="plans/scoreboard.json"
PROGRESS_FILE="plans/progress.md"

# CLI parsing
while [[ $# -gt 0 ]]; do
  case "$1" in
    --max-iterations) MAX_ITERATIONS="$2"; shift 2 ;;
    --stop-at) STOP_AT="$2"; shift 2 ;;
    --verbose) VERBOSE=true; shift ;;
    -h|--help)
      echo "Usage: $0 [--max-iterations N] [--stop-at HH:MM] [--verbose]"
      exit 0 ;;
    *) echo "Unknown arg: $1" >&2; exit 2 ;;
  esac
done

# Resolve repo root
REPO_ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
cd "$REPO_ROOT"

# Verify required files
for f in "$PROMPT_FILE" "$SCOREBOARD_FILE"; do
  if [[ ! -f "$f" ]]; then
    echo "Required file missing: $f" >&2
    exit 2
  fi
done

# Compute STOP_AT timestamp (epoch seconds), if given
STOP_EPOCH=""
if [[ -n "$STOP_AT" ]]; then
  # macOS date doesn't accept "07:00" directly — use today's date prefix.
  TODAY=$(date +%Y-%m-%d)
  STOP_EPOCH=$(date -j -f "%Y-%m-%d %H:%M" "$TODAY $STOP_AT" +%s 2>/dev/null || echo "")
  if [[ -z "$STOP_EPOCH" ]]; then
    echo "Could not parse --stop-at '$STOP_AT' (expected HH:MM)" >&2
    exit 2
  fi
  # If STOP_AT is earlier today, assume it means tomorrow.
  NOW=$(date +%s)
  if [[ "$STOP_EPOCH" -le "$NOW" ]]; then
    STOP_EPOCH=$((STOP_EPOCH + 86400))
  fi
  echo "[audit-loop] STOP_AT set to $(date -r "$STOP_EPOCH")"
fi

# Run setup
RUN_ID=$(date +%Y%m%d-%H%M%S)
RUN_DIR="scripts/ralph/runs/$RUN_ID"
mkdir -p "$RUN_DIR"
echo "[audit-loop] run_id=$RUN_ID, max_iterations=$MAX_ITERATIONS"
echo "[audit-loop] logs: $RUN_DIR/"

# Status file
write_status() {
  local iter="$1" status="$2" current_domain="${3:-}"
  cat > "$STATUS_FILE" <<EOF
{
  "run_id": "$RUN_ID",
  "iteration": $iter,
  "max_iterations": $MAX_ITERATIONS,
  "status": "$status",
  "current_domain": "$current_domain",
  "started_at": "$(date -u -r "$LOOP_START_EPOCH" +%FT%TZ 2>/dev/null || date -u +%FT%TZ)",
  "updated_at": "$(date -u +%FT%TZ)",
  "stop_at": "${STOP_AT:-}",
  "log_dir": "$RUN_DIR"
}
EOF
}

LOOP_START_EPOCH=$(date +%s)
write_status 0 "starting"

CONSECUTIVE_BLOCKED=0
ITERATION=0

while [[ "$ITERATION" -lt "$MAX_ITERATIONS" ]]; do
  ITERATION=$((ITERATION + 1))

  # Time check
  if [[ -n "$STOP_EPOCH" ]]; then
    NOW=$(date +%s)
    if [[ "$NOW" -ge "$STOP_EPOCH" ]]; then
      echo "[audit-loop] STOP_AT reached at iteration $ITERATION; exiting."
      write_status "$ITERATION" "stopped_time"
      break
    fi
  fi

  echo ""
  echo "==== ITERATION $ITERATION / $MAX_ITERATIONS ===="
  ITER_START=$(date +%s)
  write_status "$ITERATION" "running"

  ITER_LOG="$RUN_DIR/iteration-$ITERATION.txt"
  ITER_JSON="$RUN_DIR/iteration-$ITERATION.json"

  # Spawn fresh Claude session with our audit-loop prompt.
  # The prompt instructs Claude to read scoreboard.json, pick a domain, run the audit pipeline,
  # commit if score improves, and output <promise>ITERATION_COMPLETE/BLOCKED</promise>.
  # We pass the slash-command path via a brief instruction.
  PROMPT="Read $PROMPT_FILE and follow the audit-loop iteration flow. \
Do not pause for confirmation. When done with this single iteration, output \
<promise>ITERATION_COMPLETE</promise> or <promise>ITERATION_BLOCKED</promise> on the last line."

  if [[ "$VERBOSE" == true ]]; then
    echo "[audit-loop] spawning claude --print..."
  fi

  claude --print --output-format json --dangerously-skip-permissions "$PROMPT" \
    > "$ITER_JSON" 2>&1 || true

  # Extract result text
  if command -v jq >/dev/null 2>&1; then
    jq -r '.result // empty' "$ITER_JSON" > "$ITER_LOG" 2>/dev/null || cp "$ITER_JSON" "$ITER_LOG"
  else
    cp "$ITER_JSON" "$ITER_LOG"
  fi

  ITER_DURATION=$(( $(date +%s) - ITER_START ))
  echo "[audit-loop] iteration $ITERATION done in ${ITER_DURATION}s"

  # ===== Quota / rate-limit detection with auto-resume =====
  QUOTA_HIT=false
  RESET_RAW=""
  if [[ -f "$ITER_JSON" ]]; then
    if grep -qE '"api_error_status":\s*429' "$ITER_JSON" 2>/dev/null; then
      QUOTA_HIT=true
    elif grep -qiE "(hit your limit|rate.?limit|quota|usage limit|exceeded.*limit)" "$ITER_JSON" 2>/dev/null; then
      QUOTA_HIT=true
    fi
    # Try to extract "resets HH:MMam" or "resets HHam"
    RESET_RAW=$(grep -oE "resets [0-9]{1,2}(:[0-9]{2})?(am|pm|AM|PM)" "$ITER_JSON" 2>/dev/null | head -1 | sed 's/^resets //' | tr '[:upper:]' '[:lower:]')
  fi
  if [[ "$QUOTA_HIT" == true ]]; then
    echo "[audit-loop] quota signal detected at iteration $ITERATION"
    # Parse reset time → epoch (best-effort)
    RESET_EPOCH=""
    if [[ "$RESET_RAW" =~ ^([0-9]{1,2}):([0-9]{2})(am|pm)$ ]]; then
      RH="${BASH_REMATCH[1]}" RM="${BASH_REMATCH[2]}" AP="${BASH_REMATCH[3]}"
    elif [[ "$RESET_RAW" =~ ^([0-9]{1,2})(am|pm)$ ]]; then
      RH="${BASH_REMATCH[1]}" RM="00" AP="${BASH_REMATCH[2]}"
    else
      RH="" RM="" AP=""
    fi
    if [[ -n "$RH" ]]; then
      # Convert to 24h
      if [[ "$AP" == "pm" && "$RH" -lt 12 ]]; then RH=$((RH + 12)); fi
      if [[ "$AP" == "am" && "$RH" -eq 12 ]]; then RH=0; fi
      RESET_24H=$(printf "%02d:%02d" "$RH" "$RM")
      TODAY=$(date +%Y-%m-%d)
      RESET_EPOCH=$(date -j -f "%Y-%m-%d %H:%M" "$TODAY $RESET_24H" +%s 2>/dev/null || echo "")
      if [[ -n "$RESET_EPOCH" ]]; then
        NOW=$(date +%s)
        if [[ "$RESET_EPOCH" -le "$NOW" ]]; then
          RESET_EPOCH=$((RESET_EPOCH + 86400))  # assume tomorrow
        fi
      fi
    fi
    # Default fallback: 30 minutes
    NOW=$(date +%s)
    if [[ -z "$RESET_EPOCH" ]]; then
      RESET_EPOCH=$((NOW + 1800))
      echo "[audit-loop] couldn't parse reset time from output; defaulting to 30min sleep"
    fi
    # If sleeping would exceed STOP_EPOCH → break
    if [[ -n "$STOP_EPOCH" ]] && [[ "$RESET_EPOCH" -ge "$STOP_EPOCH" ]]; then
      echo "[audit-loop] quota resets at $(date -r $RESET_EPOCH 2>/dev/null) but STOP_AT is sooner — graceful exit"
      write_status "$ITERATION" "stopped_quota_past_stop"
      break
    fi
    WAIT_SEC=$((RESET_EPOCH - NOW + 60))  # 60s buffer
    if [[ "$WAIT_SEC" -lt 60 ]]; then WAIT_SEC=60; fi
    WAIT_MIN=$((WAIT_SEC / 60))
    echo "[audit-loop] sleeping ${WAIT_MIN} min until quota recovers ($(date -r $((NOW + WAIT_SEC)) 2>/dev/null))"
    write_status "$ITERATION" "waiting_for_quota"
    sleep "$WAIT_SEC"
    echo "[audit-loop] quota should be recovered, retrying iteration $ITERATION"
    # Don't count this as a real iteration — decrement so retry keeps the slot
    ITERATION=$((ITERATION - 1))
    CONSECUTIVE_BLOCKED=0  # quota wait resets the BLOCKED counter
    continue
  fi

  # Promise detection
  if grep -q "ITERATION_COMPLETE" "$ITER_LOG"; then
    CONSECUTIVE_BLOCKED=0
    if [[ "$VERBOSE" == true ]]; then
      tail -5 "$ITER_LOG"
    fi
  elif grep -q "ITERATION_BLOCKED" "$ITER_LOG"; then
    CONSECUTIVE_BLOCKED=$((CONSECUTIVE_BLOCKED + 1))
    echo "[audit-loop] iteration $ITERATION reported BLOCKED ($CONSECUTIVE_BLOCKED consecutive)"
    if [[ "$CONSECUTIVE_BLOCKED" -ge 5 ]]; then
      echo "[audit-loop] 5 consecutive BLOCKED iterations; exiting."
      write_status "$ITERATION" "stopped_blocked"
      break
    fi
  else
    echo "[audit-loop] iteration $ITERATION: no promise detected (treating as soft block)"
    CONSECUTIVE_BLOCKED=$((CONSECUTIVE_BLOCKED + 1))
    if [[ "$CONSECUTIVE_BLOCKED" -ge 5 ]]; then
      echo "[audit-loop] 5 consecutive missing-promise iterations; exiting."
      write_status "$ITERATION" "stopped_blocked"
      break
    fi
  fi
done

if [[ "$ITERATION" -ge "$MAX_ITERATIONS" ]]; then
  echo "[audit-loop] max iterations reached."
  write_status "$ITERATION" "stopped_max"
fi

echo ""
echo "[audit-loop] FINAL: $ITERATION iterations in $(( $(date +%s) - LOOP_START_EPOCH ))s"
echo "[audit-loop] log dir: $RUN_DIR"
