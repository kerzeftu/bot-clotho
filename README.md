# bot-clotho

**本地优先的 QQ 机器人框架**

bot-clotho 是一个 Node.js ESM 项目。它连接 QQ/OneBot 通道、聊天模型和本地状态，提供一个只在本机监听的管理控制台。

> 这是源码项目，不是 QQ 账号副本，也不是开箱即用的云服务。真实 QQ 登录、模型输出、供应商账单和正式部署仍需在你自己的环境中验证。

## 多账号与人格

在控制台「连接 → 配置 → 模板连接」读取目录，按需多选或重复添加模板，为每条连接指定已发布人格。默认不选、不启动。保存后须探测账号并确认；同一账号不能同时由两条连接收发。切回原人格会恢复该账号下原人格的历史和关系，不继承其他人格的记忆。

模板模式与旧连接互斥，切换需重启。当前提供本机 OneBot 11 与 QQ 官方文本驱动，不支持直接运行 OneBot 12。迁移前请读[模板标准、操作与回滚指南](docs/bridge-templates/README.md)，尤其注意主动场景限制。

## 先看这里

- [安装与启动](#安装与启动)
- [首次配置](#首次配置)
- [当前能力](#当前能力)
- [重要限制](#重要限制)
- [文档地图](#文档地图)

## 当前能力

### 对话、记忆与权限

- SQLite 保存会话历史、来源、身份、投递和学习状态。
- 读取、生成和发送都会经过来源/受众治理；采集到消息不等于允许互动或外发。
- 私聊、群聊和身份绑定不会自动共享受众。
- 只有真实 `sent` 才会进入已发送历史；`unknown` 不会被当成失败而盲目重发。

### 人格化表达

- 默认人格是汐，可选择 Alice 或其他人格包。
- 人格包的思维方式、语言习惯、社交倾向、示例和运行时情绪/关系/情境共同影响表达。
- 严谨人格可以保留完整论述；随性人格可以更短、更含蓄、更跳跃。表达字段是默认倾向，不是硬编码改写规则。
- 表达策略由人格、Engine 和统一 gateway 协作完成，不额外调用模型做“润色”。

### 有范围的经验学习

经验学习默认关闭。显式启用后，候选仍需经过现有学习与 ApplyService/MemoryService 链路：

- 经验绑定 persona、route、owner（自己/用户/群）和来源证据；
- 失效、未确认或作用域不匹配的经验不会进入上下文；
- ContextBuilder 只注入当前可信范围内的 confirmed 经验；
- 经验是可覆盖的上下文参考，不会变成所有人格共用的说话规则。

### 通道与媒体

- 支持官方 QQ 文本适配器，以及 OneBot 11 标准路径（NapCat、LuckyLilliaBot、Lagrange.OneBot 等）。不同后端的实际能力和版本兼容性需要单独核验。
- OneBot 看图：启用 `inputMedia.enabled`（默认关闭）后，主聊天模型每轮最多接收两张经授权的图片，可能产生模型费用。无需开启额外的 OCR；关闭或读取失败时不转发图片链接。主模型需支持图片。
- **图片自动压缩**：在「配置 → 互动与安全」设置目标大小（默认 512 KiB，范围 32–8192）。旧配置默认关闭，新装且本地 sharp 可用时默认开启。上传、收藏、发图可单独选择；模型副本默认不压缩。不会改写旧图库，超限动图不会被截成静帧。详见[维护说明](docs/MAINTENANCE.md#图片自动压缩)。
- 表情收藏独立于聊天看图。手动上传是公开素材，自动收藏仅限来源有效的原会话；选图不计为发送。PNG 生成和 WAV TTS 默认关闭，不复用聊天 Key 或 Qzone Cookie。
- Qzone 发布与评论通过独立 Edge 处理，默认谨慎；原生 feed、帖子 like 和视频能力不可用或未实现。
- 主动初见、群参与和晚安默认关闭；回访任务有固定过期时间，不会因为重启无限补发。

### 本地管理控制台

控制台是管理工作台，不是 QQ 聊天客户端，也不提供生产本机聊天入口。它包含七个工作区：

| 分组 | 工作区 | 作用 |
| --- | --- | --- |
| 日常 | 总览、连接、活动、对象与记忆 | 看状态、管理连接、查看受权限保护的活动和记忆 |
| 配置与内容 | 配置、空间与表情 | 管模型、人格、互动策略、Qzone 和素材 |
| 维护 | 维护 | 诊断、临时 debug、备份与恢复验证 |

支持 `Ctrl+K` / `⌘K` 命令面板、按中文用途/技术键及近似拼写模糊查找设置、跨页草稿底栏和调试/重启状态提示。控制台只监听 `127.0.0.1`，API 仍要求 Bearer 以及 Host/Origin 校验。

## 安装与启动

### 环境

- Node.js **22.23.2 或更高版本**
- npm
- 项目使用内置 `node:sqlite`，没有前端构建步骤

个人 QQ 路线还需要自行安装并登录 [NapCatQQ](https://github.com/NapNeko/NapCatQQ/releases)。bot-clotho 不附带 NapCat、QQ 登录态、验证码处理或模型密钥。

### 获取源码

```bash
git clone https://github.com/kerzeftu/bot-clotho.git
cd bot-clotho
node -v
npm ci
npm start
```

启动终端会打印一次性管理链接，形式类似：

```text
http://127.0.0.1:3210/#token=...
```

令牌是本次进程的管理凭据，不要分享或上传。首次启动默认是演示模式，外部通道关闭；打开网页不代表已经接入 QQ。

常用命令：

```bash
npm run setup   # 环境检查
npm run check   # 结构、版本和语法检查
npm test        # 全部 Node 测试
```

### macOS 快捷启动

macOS 可在终端运行 `./start.command` 启动，用 `./stop-bot-clotho.command` 停止。若通过 ZIP 下载源码导致执行权限丢失，先运行：

```bash
chmod +x start.command stop-bot-clotho.command
```

启动脚本会检查 Node.js 是否满足 `22.23.2+`。停止脚本从 `data/config.json` 读取控制台端口，只向工作目录为本项目的 Node.js 监听进程发送 `SIGTERM`，最多等待约 30 秒完成优雅退出；端口被其他程序占用时不会关闭。使用 `--no-web` 启动时没有控制台端口，请在启动终端按 `Ctrl+C` 停止。

macOS 上原生 NapCat Shell 注入在部分较新系统和 QQ 组合上可能因代码签名校验失败；更稳妥的部署方式是使用 Docker/Colima 运行 Linux 版 NapCat，再通过 OneBot 连接本机控制台与机器人。

### 无 Web 模式

```bash
node src/index.js --no-web
# 或
CLOTHO_DISABLE_WEB=1 node src/index.js
```

状态根可通过 `CLOTHO_STATE_ROOT` 指定。旧的 `ALICE_*` 变量只用于兼容读取，不建议为新部署继续使用。升级已有实例前先备份，并在维护窗口停止旧进程；不要让两个进程同时写同一状态根。

## 首次配置

1. 打开启动链接，确认当前处于演示模式。
2. 填写兼容 OpenAI Chat Completions 的服务地址、模型和密钥；产品默认模型名为 `deepseek-flash`。
3. 只启用需要的通道。NapCat/OneBot 通常使用 `ws://127.0.0.1:3001`，两端令牌必须一致。
4. 核对身份、名单和群范围。黑名单优先；空白的已启用白名单不会自动授权所有人。
5. 需要真实调用或外发时，再按页面提示关闭演示模式并确认暂停、动作和平台能力。
6. 空间、主动场景和媒体能力分别配置；建议先保持 dry-run/默认关闭。

保存配置不等于 Bridge 已就绪，也不等于消息已经发送。需要重启的变更请安排维护窗口。

## 人格与状态

汐的权威人格文件是 `personas/fallback/xi.json`，默认使用 schemaVersion 2，并携带表达与实现倾向元数据。如需选回 Alice：

```json
{
  "persona": {
    "package": "fallback/alice.json"
  }
}
```

默认空 `persona.package` 即使用汐，也可显式设为 `fallback/xi.json`。修改人格不会清空历史、记忆或关系；人格 JSON 按独立 MIT 许可提供，程序代码仍按项目主许可提供。详见[默认人格与回退](docs/XI-PERSONA.md)。

## 数据、备份与安全

默认状态位于项目根的 `data/`；生产环境建议使用独立的 `CLOTHO_STATE_ROOT`。其中可能包含配置、聊天内容、数据库、撤权记录和媒体资源，**不要提交到 GitHub，也不要当作公开导出**。

默认备份保留线为：每 30 分钟保留 5 份、每天保留 7 份、每个自然月保留 12 份。恢复会写入新目录，先重放最新完整撤权日志；验证通过不等于已经切换正式数据根，恢复完成后仍默认禁止外发。

排障或恢复时请勿：

- 输出或上传 AI Key、Cookie、令牌、QQ 凭证和真实账号信息；
- 擅自启动真实账号、付费模型或正式状态根；
- 绕过来源、名单、受众或 SSRF 安全拒绝；
- 把 `unknown` 发送再次点击成“重试”。

## 重要限制

当前交付不等于线上保证。以下内容尚未由本项目统一证明：真实 QQ 登录与长期运行、所有 OneBot/NapCat 版本、真实模型输出质量、供应商最终账单、Qzone 网页协议长期稳定性、Windows/macOS 实机启动以及正式部署。

定向测试和隔离环境验证只能说明对应代码路径通过了检查，不能替代真实账号或生产联调。使用时请遵守 QQ、模型供应商和素材来源的服务条款，不要将机器人用于骚扰、批量外发或规避风控。

## 文档地图

- [维护指南](docs/MAINTENANCE.md)：启动、升级、配置、备份和恢复
- [架构说明](docs/ARCHITECTURE.md)：事件、权限、Engine、gateway、SQLite 的权威边界
- [排障指南](docs/TROUBLESHOOTING.md)：连接、模型、媒体、记忆、投递和恢复问题
- [默认人格与回退](docs/XI-PERSONA.md)：汐、Alice 和旧配置兼容
- [控制台重设计](docs/CONSOLE-REDESIGN.md)：七工作区和交互约定
- [开发历史](docs/DEVELOPMENT-HISTORY.md)：阶段记录与验证边界
- [Clotho Development v1.0 实施手册](docs/CLOTHO-DEVELOPMENT-V1-IMPLEMENTATION-PLAN.md)：模块边界、接线状态和测试语境
- [许可说明](docs/LICENSING.md)：AGPL-3.0-only、原 MIT 声明和人格数据例外
- [源码发布](docs/PUBLISHING.md)：发布范围与敏感文件规则

## 开发者速览

```text
src/index.js              进程装配与关闭顺序
src/hub/                  采集、动作、预算、关系、场景和 debug
src/chat/ / src/persona/  上下文、生成和人格快照
src/security/ / sources/  来源、名单和 ReadGate
src/memory-store/         SQLite 记忆权威
src/learning/             学习材料、候选和版本水印
src/evolution/            有范围的经验学习
src/gateway/              表达计划、投递和真实 sent 提交
src/storage/              SQLite 迁移、备份和恢复
src/edges/ / adapters/    Qzone、OneBot 和官方 QQ 协议边界
public/                   原生 HTML/CSS/JS，无构建步骤
personas/                 人格数据（独立 MIT）
test/                     Node 内置测试
```

修改服务端后在获准维护窗口重启；修改 `public/` 后刷新浏览器即可。完整维护约定见 [AGENTS.md](AGENTS.md) 和[维护指南](docs/MAINTENANCE.md)。

## 许可

程序和文档使用 [AGPL-3.0-only](LICENSE)，保留[原 MIT 声明](LICENSE-MIT)。仅 `personas/**/*.json` 使用[人格数据 MIT 许可](personas/LICENSE)。第三方依赖、素材和外部服务遵循各自条款。
