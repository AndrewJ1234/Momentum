#!/bin/bash
# memory.sh — Layer 3: Live Git Context
# Run at the start of every Claude session: bash .claude/memory.sh

echo "╔══════════════════════════════════════════╗"
echo "║         MOMENTUM — LIVE CONTEXT          ║"
echo "╚══════════════════════════════════════════╝"
echo ""

echo "▸ Branch:  $(git rev-parse --abbrev-ref HEAD 2>/dev/null || echo 'not a git repo')"
echo "▸ Date:    $(date '+%Y-%m-%d %H:%M')"
echo ""

echo "── Last 5 commits ──────────────────────────"
git log --oneline -5 2>/dev/null
echo ""

echo "── Modified files ──────────────────────────"
git status --short 2>/dev/null
echo ""

echo "── Staged changes ──────────────────────────"
STAGED=$(git diff --cached --name-only 2>/dev/null)
if [ -z "$STAGED" ]; then
  echo "  (nothing staged)"
else
  echo "$STAGED"
fi
echo ""

echo "── Services status ─────────────────────────"
if lsof -ti:8000 > /dev/null 2>&1; then
  echo "  ✓ API     running on :8000"
else
  echo "  ✗ API     not running  →  cd api && uvicorn main:app --reload --port 8000"
fi

if lsof -ti:3000 > /dev/null 2>&1; then
  echo "  ✓ Dashboard  running on :3000"
else
  echo "  ✗ Dashboard  not running  →  cd dashboard && npm run dev"
fi

if pgrep -f "tracker.main" > /dev/null 2>&1; then
  echo "  ✓ Tracker running"
else
  echo "  ✗ Tracker not running  →  cd digital_habits && python -m tracker.main"
fi
echo ""

echo "── Read next ────────────────────────────────"
echo "  cat .claude/primer.md"
