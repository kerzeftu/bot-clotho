import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (name) => readFileSync(path.join(root, name));

test("Windows 停止入口保留原参数、进程筛选与退出行为", () => {
  const bytes = read("stop-bot-clotho.ps1");
  assert.deepEqual([...bytes.subarray(0, 3)], [0xef, 0xbb, 0xbf], "PowerShell 5.1 需要 UTF-8 BOM");
  const source = bytes.subarray(3).toString("utf8");
  assert.match(source, /^param\(\[switch\]\$WhatIf\)/m);
  assert.match(source, /Get-NetTCPConnection -LocalPort \$port -State Listen/);
  assert.match(source, /\$proc\.Name -eq "node\.exe"/);
  assert.match(source, /& taskkill\.exe \/PID \$ownerPid \/T \/F/);
  assert.match(source, /if \(\$WhatIf\) \{ exit 0 \}/);
  assert.match(source, /exit 1/);
  assert.doesNotMatch(source, /stop-alice/, "新入口不能再依赖旧脚本");
});

test("旧 stop-alice 入口已移除，bat 直达新实现", () => {
  assert.equal(existsSync(path.join(root, "stop-alice.ps1")), false);
  assert.equal(existsSync(path.join(root, "stop-alice.bat")), false);
  const bat = read("stop-bot-clotho.bat").toString("utf8");
  assert.match(bat, /stop-bot-clotho\.ps1/);
  assert.doesNotMatch(bat, /stop-alice/);
});

test("macOS 启动入口检查 Node 版本、保留执行位并使用 LF", () => {
  const file = path.join(root, "start.command");
  const bytes = readFileSync(file);
  const source = bytes.toString("utf8");
  assert.equal(source.startsWith("#!/bin/sh\n"), true);
  assert.doesNotMatch(source, /\r/, "start.command 必须使用 LF 换行");
  assert.match(source, /node -e/);
  assert.match(source, /22\.23\.2/);
  assert.match(source, /npm install/);
  assert.match(source, /npm start/);
  assert.match(source, /CLOTHO_NO_PAUSE/);
  if (process.platform !== "win32") {
    assert.ok(statSync(file).mode & 0o111, "start.command 需要可执行位");
  }
});

test("macOS 停止入口只定位本项目的 node 监听进程并优雅等待", () => {
  const file = path.join(root, "stop-bot-clotho.command");
  const source = readFileSync(file, "utf8");
  assert.equal(source.startsWith("#!/bin/sh\n"), true);
  assert.doesNotMatch(source, /\r/, "stop-bot-clotho.command 必须使用 LF 换行");
  assert.match(source, /plutil -extract port raw/);
  assert.match(source, /lsof -nP -iTCP:"\$PORT" -sTCP:LISTEN -t/);
  assert.match(source, /ps -p "\$pid" -o comm=/);
  assert.match(source, /"\$CWD" != "\$SCRIPT_DIR"/);
  assert.match(source, /kill -TERM "\$pid"/);
  assert.match(source, /sleep 1/);
  assert.match(source, /未强制结束/);
  assert.doesNotMatch(source, /kill -9|kill -KILL/);
  if (process.platform !== "win32") {
    assert.ok(statSync(file).mode & 0o111, "stop-bot-clotho.command 需要可执行位");
  }
});
