#!/bin/sh
# Start BREACHPOINT on http://localhost:8080
cd "$(dirname "$0")" && echo "Open http://localhost:8080" && exec python3 tools/serve.py 8080
