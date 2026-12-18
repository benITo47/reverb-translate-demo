#!/bin/sh
# Installs and starts the Product Fest demo: ./demo.sh, then the page opens in Chrome.
# Needs Node 20 or newer. The first load downloads about 1.5 GB of models into the browser's cache.
set -e
cd "$(dirname "$0")"

command -v node >/dev/null || { echo "Install Node 20 or newer first: https://nodejs.org"; exit 1; }
[ "$(node -p 'process.versions.node.split(".")[0]')" -ge 20 ] || { echo "Node 20 or newer is needed, you have $(node -v)"; exit 1; }

[ -d node_modules ] || npm ci

# the page needs WebGPU: open it in Chrome, not the default browser
[ "$(uname)" = Darwin ] && [ -d "/Applications/Google Chrome.app" ] && export BROWSER="google chrome"
exec npx vite --port 5173 --open /translate.html
