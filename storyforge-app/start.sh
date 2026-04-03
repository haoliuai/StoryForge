#!/bin/bash
# StoryForge — One-click launcher
# Usage: ./start.sh

set -e

cd "$(dirname "$0")"

# Colors
GREEN='\033[0;32m'
YELLOW='\033[0;33m'
DIM='\033[2m'
BOLD='\033[1m'
NC='\033[0m'

echo ""
echo -e "${BOLD}  StoryForge${NC}  ${DIM}AI-driven narrative RPG${NC}"
echo -e "${DIM}  ─────────────────────────────────${NC}"
echo ""

# Check node
if ! command -v node &> /dev/null; then
  echo -e "${YELLOW}Node.js not found. Install: https://nodejs.org${NC}"
  exit 1
fi

# Check deps
if [ ! -d "node_modules" ]; then
  echo -e "${DIM}Installing dependencies...${NC}"
  npm install
fi

# Check for Gemini API key
if [ -z "$GEMINI_API_KEY" ]; then
  echo -e "${YELLOW}Tip: Set GEMINI_API_KEY for AI narration.${NC}"
  echo -e "${DIM}     Without it, you can still configure on the start screen.${NC}"
  echo ""
fi

# Kill existing server on port 3000
if lsof -i :3000 &> /dev/null; then
  echo -e "${DIM}Port 3000 in use, stopping old server...${NC}"
  kill $(lsof -t -i :3000) 2>/dev/null || true
  sleep 1
fi

# Start server
echo -e "${GREEN}Starting server...${NC}"
npm run dev &
SERVER_PID=$!

# Wait for server
for i in {1..15}; do
  if curl -s -o /dev/null http://localhost:3000 2>/dev/null; then
    break
  fi
  sleep 1
done

echo ""
echo -e "${BOLD}${GREEN}  Ready!${NC}  Open ${BOLD}http://localhost:3000${NC} in your browser"
echo ""
echo -e "${DIM}  Press Ctrl+C to stop${NC}"
echo ""

# Open browser (macOS)
if command -v open &> /dev/null; then
  open http://localhost:3000
fi

# Wait for Ctrl+C
wait $SERVER_PID
