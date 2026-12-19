#!/bin/sh
set -u

pause_if_terminal() {
  if [ -t 0 ] && [ "${CLOTHO_NO_PAUSE:-}" != "1" ]; then
    printf '\n按回车键关闭窗口…'
    read -r _ || true
  fi
}

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname "$0")" && pwd -P)"
cd "$SCRIPT_DIR" || exit 1

if ! command -v node >/dev/null 2>&1; then
  for dir in /opt/homebrew/bin /usr/local/bin "$HOME/.volta/bin" "$HOME/.local/bin"; do
    if [ -x "$dir/node" ]; then
      PATH="$dir:$PATH"
      export PATH
      break
    fi
  done
fi

if ! command -v node >/dev/null 2>&1; then
  echo "未找到 Node.js。请先安装 Node.js 22.23.2 或更高版本。"
  echo "如果使用 nvm/fnm，请在同一终端确认 node -v 可用后再运行。"
  pause_if_terminal
  exit 1
fi

if ! node -e 'const v=process.versions.node.split(".").map(Number);process.exit(v[0]>22||(v[0]==22&&(v[1]>23||(v[1]==23&&v[2]>=2)))?0:1)' >/dev/null 2>&1; then
  echo "Node.js 版本不满足要求：需要 22.23.2 或更高版本，当前为 $(node -v 2>/dev/null || echo 未知)。"
  echo "请先升级 Node.js；如果使用 nvm/fnm，请在同一终端切到满足要求的版本后再运行。"
  pause_if_terminal
  exit 1
fi

if ! command -v npm >/dev/null 2>&1; then
  echo "未找到 npm。请重新安装包含 npm 的 Node.js。"
  pause_if_terminal
  exit 1
fi

if [ ! -f node_modules/ws/package.json ]; then
  echo "首次运行，正在安装依赖..."
  npm install || {
    echo "依赖安装失败，请检查网络后重试。"
    pause_if_terminal
    exit 1
  }
fi

npm start
STATUS=$?
if [ "$STATUS" -ne 0 ]; then
  echo "程序已退出，状态码：$STATUS"
  pause_if_terminal
fi
exit "$STATUS"
