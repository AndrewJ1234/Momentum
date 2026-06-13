#!/usr/bin/env bash
# smoke.sh — launch the Momentum API and hit every endpoint.
# Run from api/ directory: bash .claude/skills/run-api/smoke.sh
# Leaves the server running; Ctrl-C or kill $API_PID to stop.

set -euo pipefail

BASE="http://127.0.0.1:8000"
TOKEN="${API_BEARER_TOKEN:-dev-token-123}"
PASS=0; FAIL=0

# ── helpers ───────────────────────────────────────────────────────────────────

check() {
  local label="$1" url="$2"; shift 2
  local code
  code=$(curl -sf -o /dev/null -w "%{http_code}" "$@" "$url" 2>/dev/null || true)
  if [[ "$code" == 200 ]]; then
    echo "  ✓ $label ($code)"
    PASS=$((PASS+1))
  else
    echo "  ✗ $label ($code)"
    FAIL=$((FAIL+1))
  fi
}

auth=(-H "Authorization: Bearer $TOKEN")

# ── launch ────────────────────────────────────────────────────────────────────

ALREADY_UP=false
if curl -sf -o /dev/null "$BASE/docs" 2>/dev/null; then
  echo "API already running on $BASE"
  ALREADY_UP=true
else
  echo "Starting API…"
  .venv/bin/uvicorn main:app --port 8000 --log-level warning &
  API_PID=$!
  for i in $(seq 1 10); do
    sleep 1
    curl -sf -o /dev/null "$BASE/docs" 2>/dev/null && break
  done
  echo "API up (PID $API_PID)"
fi

# ── smoke tests ───────────────────────────────────────────────────────────────

echo ""
echo "── Read endpoints ───────────────────────────────────────────────────────"
check "GET /scores?period=daily"   "$BASE/scores?period=daily"        "${auth[@]}"
check "GET /scores?period=weekly"  "$BASE/scores?period=weekly"       "${auth[@]}"
check "GET /scores/daily"          "$BASE/scores/daily"               "${auth[@]}"
check "GET /top-domains"           "$BASE/top-domains?period=daily&limit=5" "${auth[@]}"
check "GET /goals"                 "$BASE/goals"                      "${auth[@]}"
check "GET /peak-hours"            "$BASE/peak-hours"                 "${auth[@]}"
check "GET /reminders"             "$BASE/reminders"                  "${auth[@]}"

echo ""
echo "── Write endpoints ──────────────────────────────────────────────────────"
check "POST /sessions/batch (browser event)" "$BASE/sessions/batch" "${auth[@]}" \
  -X POST -H "Content-Type: application/json" \
  -d '{"events":[{"url":"https://github.com","title":"GitHub","timestamp":"2026-01-01T10:00:00","duration_seconds":30}]}'

check "POST /tracker/sessions (desktop event)" "$BASE/tracker/sessions" "${auth[@]}" \
  -X POST -H "Content-Type: application/json" \
  -d '{"events":[{"app_name":"Xcode","window_title":"smoke-test","timestamp":"2026-01-01T10:00:00","duration":30}]}'

echo ""
echo "── Auth ─────────────────────────────────────────────────────────────────"
# Wrong token → 401
code=$(curl -sf -o /dev/null -w "%{http_code}" -H "Authorization: Bearer wrong" "$BASE/scores" 2>/dev/null || true)
if [[ "$code" == 401 ]]; then echo "  ✓ wrong token → 401"; PASS=$((PASS+1)); else echo "  ✗ wrong token → $code"; FAIL=$((FAIL+1)); fi

echo ""
echo "── Result ───────────────────────────────────────────────────────────────"
echo "  passed: $PASS  failed: $FAIL"

if [[ "$ALREADY_UP" == false ]]; then
  echo ""
  echo "Server still running as PID $API_PID. Kill with: kill $API_PID"
fi

[[ $FAIL -eq 0 ]]
