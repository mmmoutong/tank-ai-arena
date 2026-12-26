#!/bin/zsh
set -eu
cd -- "$(dirname "$0")"
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
if ! command -v node >/dev/null; then
  echo '需要 Node.js 22.12 或更新版本，请参考 README.md'
  exit 1
fi
if [[ ! -f dist/index.html ]]; then
  if [[ ! -x node_modules/.bin/vite ]]; then
    npm ci --no-audit --no-fund
  fi
  npm run build
fi
exec node serve.mjs --open
