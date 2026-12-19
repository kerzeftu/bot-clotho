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

PORT=3210
CONFIG_FILE="$SCRIPT_DIR/data/config.json"
if [ -f "$CONFIG_FILE" ]; then
  CONFIG_PORT=""
  if [ -x /usr/bin/plutil ]; then
    CONFIG_PORT="$(/usr/bin/plutil -extract port raw -o - "$CONFIG_FILE" 2>/dev/null || true)"
  else
    CONFIG_PORT="$(sed -n 's/.*"port"[[:space:]]*:[[:space:]]*\([0-9][0-9]*\).*/\1/p' "$CONFIG_FILE" | head -n 1)"
  fi
  case "$CONFIG_PORT" in
    ''|*[!0-9]*) ;;
    *)
      if [ "$CONFIG_PORT" -ge 1 ] && [ "$CONFIG_PORT" -le 65535 ]; then
        PORT="$CONFIG_PORT"
      fi
      ;;
  esac
fi

if ! command -v lsof >/dev/null 2>&1; then
  echo "未找到 lsof，无法按端口定位 bot-clotho。"
  pause_if_terminal
  exit 1
fi

listener_pids() {
  lsof -nP -iTCP:"$PORT" -sTCP:LISTEN -t 2>/dev/null | sort -u || true
}

process_is_alive() {
  check_pid="$1"
  if ! kill -0 "$check_pid" 2>/dev/null; then
    return 1
  fi
  check_state="$(ps -p "$check_pid" -o stat= 2>/dev/null | tr -d '[:space:]')"
  case "$check_state" in
    Z*) return 1 ;;
  esac
  return 0
}

PIDS="$(listener_pids)"
if [ -z "$PIDS" ]; then
  echo "bot-clotho 未运行（端口 $PORT 没有监听）。"
  pause_if_terminal
  exit 0
fi

TARGETS=""
REFUSED=0
for pid in $PIDS; do
  COMMAND="$(ps -p "$pid" -o comm= 2>/dev/null || true)"
  NAME="$(basename "$COMMAND" 2>/dev/null || true)"
  case "$NAME" in
    node|nodejs) ;;
    *)
      echo "端口 $PORT 由非 Node.js 进程占用（PID $pid），未关闭。"
      REFUSED=1
      continue
      ;;
  esac
  CWD="$(lsof -a -p "$pid" -d cwd -Fn 2>/dev/null | sed -n 's/^n//p' | head -n 1)"
  if [ -z "$CWD" ]; then
    echo "无法确认 PID $pid 的项目目录，未关闭。"
    REFUSED=1
    continue
  fi
  if [ "$CWD" != "$SCRIPT_DIR" ]; then
    echo "端口 $PORT 被其他目录的 Node.js 占用（PID $pid），未关闭。"
    REFUSED=1
    continue
  fi
  TARGETS="$TARGETS $pid"
done

if [ -z "$TARGETS" ]; then
  echo "没有关闭任何进程。"
  pause_if_terminal
  exit 1
fi

for pid in $TARGETS; do
  if process_is_alive "$pid"; then
    echo "正在请求 bot-clotho 优雅停止（PID $pid）..."
    kill -TERM "$pid" 2>/dev/null || true
  fi
done

WAITED=0
while [ "$WAITED" -lt 30 ]; do
  ALIVE=0
  for pid in $TARGETS; do
    if process_is_alive "$pid"; then
      ALIVE=1
      break
    fi
  done
  if [ "$ALIVE" -eq 0 ]; then
    if [ -n "$(listener_pids)" ]; then
      echo "bot-clotho 进程已退出，但端口 $PORT 仍被占用，请手动检查。"
      pause_if_terminal
      exit 1
    fi
    echo "bot-clotho 已停止。"
    if [ "$REFUSED" -eq 1 ]; then
      echo "注意：端口 $PORT 上还有进程被拒绝关闭，请手动检查。"
      pause_if_terminal
      exit 1
    fi
    pause_if_terminal
    exit 0
  fi
  sleep 1
  WAITED=$((WAITED + 1))
done

echo "已等待 30 秒，bot-clotho 仍在运行；本次未强制结束。"
echo "它可能在等待在途发送结算。请查看原终端日志后重试。"
pause_if_terminal
exit 1
