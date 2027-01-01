# bot-clotho 下一阶段开发方向：Bug 修复与 Core 抽取

状态：已创建 7 个互不依赖、可并行推进的 GitHub Issues（#17–#23）；本轮已落地 A1、A2、A4、A6，完成 A3 运行时关闭协调器抽取与 A5 Engine/Delivery/Correction/Self-message/Typing/Interaction 生命周期收窄；已将普通会话回复、事件去重、桥接模块选择、OneBot 模块门面和 managed bridges 门面、禁用 QQ 门面、阶段 3 晚绑定视图、配置控制器、迁移预览提供者、状态根解析、Qzone 工具发布器、模块适配器选择器、持久化启动、预算、provider capability host、资源/媒体、人格、治理、社交状态启动装配以及场景投递边界、场景运行时、命令边界、模板运行时的短期状态/纯逻辑抽取到 `src/runtime/` 并纳入 shutdown 或单元测试；最新受控全量测试为 1243 tests、1236 pass、0 fail、7 skipped，`npm run check` 通过；已新增 `src/gateway/state-registry.js`，统一登记 delivery、typing、conversation reply、self-message、interactions、corrections 的关闭生命周期；更深的业务组合拆分仍需后续独立重构。

## 1. 目标与非目标

### 目标

在不改变现有用户可见契约、权限边界和数据事实模型的前提下，修复已确认的安全/测试问题，并把当前模块化单体逐步收敛为可脱离 QQ、OneBot、Qzone、Web 和具体模型 provider 的可复用 Core。

### 非目标

- 本阶段不重写全部业务，不追求一次性拆成微服务。
- 不改变默认汐人格、历史数据格式、权限语义、真实发送回执语义或现有平台行为。
- 不在未验证前删除仍被生产路径使用的 compat/legacy 契约。
- 不启动正式账号、不读取真实凭据、不做真实平台联调。

## 2. 现状与约束

- `src/index.js:1036-4189` 的 `main()` 约 3150 行，集中组装配置、存储、治理、桥接、场景、Web 和关闭流程。
- `src/engine.js:220-264` 持有多类运行时状态；`src/engine.js:2685-2749` 同时承担兼容提交转发与记忆证据协调。
- `src/config.js:2080-2204` 混合配置校验、迁移和 secret 回填；`2143-2187` 依靠手工 secret 字段清单。
- `src/web-search.js:19-31,154-186` 允许 HTTP Base URL 并发送 Bearer API Key。
- `src/resources/download.js:49-93` 在 DNS 检查和实际 fetch 之间存在 DNS rebinding 窗口。
- `package.json:11-16` 的 `node --test` 会递归发现工作区测试，未跟踪 `verify-main/` 会污染默认基线。
- 显式 `node --test test/*.test.js` 已验证 1178/1178 通过；不得把此前递归测试结果误报为主线回归结论。
- 项目目标是未来抽取 Core 到其他项目，因此依赖方向比单纯目录拆分更重要。

## 3. 硬约束

- 保持本地优先、单进程、原生 HTTP/SQLite 方向（来源：`docs/ARCHITECTURE.md:1-4`）。
- Core 不得依赖 QQ、OneBot、Qzone、Web 控制台、人格包或具体模型 provider（来源：用户原话“未来会抽取核心core用来做其他项目”及当前架构目标）。
- 真实发送只有在 transport settle 后才能形成 sent 事实；unknown 不得盲重发或伪造成功（来源：`docs/ARCHITECTURE.md:54-58`）。
- 不提交 `data/`、`napcat/`、备份目录、密钥、运行数据或内部编排缓存（来源：`AGENTS.md`）。
- 不强推、不改历史；普通 GitHub Issue/提交操作必须保留现有署名和许可范围（来源：`AGENTS.md`）。
- 本阶段先并行产出独立 Issues，不把 Issue 互相设置为前置依赖（来源：用户原话“拆一些issue（不串联只并联）”）。

## 4. 已澄清

| 问题 | 结论 | 影响 |
|---|---|---|
| 是否修改业务代码 | 本轮已实施 A1/A2/A4/A6，小范围落地 A3 shutdown coordinator 与 A5 Engine close；Gateway 状态注册和更深组合拆分仍独立推进 | 已落地项有定向回归与全量测试证据 |
| Issue 是否串联 | 不串联，全部并行 | 每个 Issue 必须有独立范围、独立测试和独立回滚边界 |
| Core 抽取目标 | 是未来跨项目复用的可独立 Core，而非仅调整目录 | 必须把依赖方向和 package 边界写入验收 |

## 5. 方案主体

### A1 安全边界与依赖漏洞修复

升级 `ws` 到修复版本；限制 Web Search 的凭据传输；修复资源下载的连接级地址校验，避免 HTTP 明文密钥和 DNS rebinding。只改安全边界与必要测试，不扩展功能。

### A2 固定测试基线与失败归属

将默认测试入口固定到受控主测试目录；明确 `verify-main/` 是否属于主线；若纳入则独立修复其真实失败，否则隔离该目录并保留单独验证命令。CI、本地脚本和文档必须使用同一口径。

### A3 运行时组合根拆分

把 `src/index.js` 的初始化和关闭流程拆为 storage、governance、conversation、bridge、scheduler、web 等 runtime builders。保持启动顺序、恢复门、关闭顺序和外部行为不变；入口只负责组装。

### A4 Core 依赖方向与可抽取边界

定义 `core-domain` 的允许依赖：contracts、keys、route/identity/source、authorization、conversation、budget、action state、delivery state 和 persistence ports。当前仓库已用 `src/core/ports.js` 固化最小结构契约：persistence 需要 `read`/`write`/`transaction`，transport 需要 `send`/`typing`；平台能力仍由 adapter 注入，Core 不导入 QQ/OneBot/Qzone/Web/persona/provider。先在当前仓库内形成 package 边界，不立即拆微服务。

### A5 Engine、Gateway 与状态生命周期收窄

Engine 只保留生成协调；历史提交、记忆证据、动作执行和兼容入口移至独立 coordinator。Gateway 分离领域投递状态与 OneBot/媒体/typing adapter。统一登记进程内 Map、队列和 timer 的容量、TTL、关闭清理和可观测性。

### A6 配置 secret registry 与 compat 退役治理

用声明式 secret registry 替代 `preserveBlankSecrets` 的手工字段清单，使校验、保存、回填和脱敏共用路径定义。为 compat/legacy 入口记录消费者、删除条件、复核版本、负责人和关联测试；未满足条件不得删除。

### A7 剩余旧版兼容路径退役与分支对账

先对账本地与远端主线，确认已合并的 Context 兼容门面退役当前可见；再逐项处理剩余 `compat`/legacy 入口：迁移测试、脚本和文档后删除可退役的纯转发路径，不能删除的兼容项必须记录保留理由、负责人、删除条件和复核版本，并加入未登记入口检查。

## 6. 拆分锚点清单

| 锚点 | 一句话目标 | 执行角色 | 预估影响文件 | 依赖锚点 |
|---|---|---|---|---|
| A1 | 修复依赖与网络安全边界 | implementer | `package.json`、`package-lock.json`、`src/web-search.js`、`src/resources/download.js`、相关测试 | 无 |
| A2 | 固定主测试基线并归属 verify-main 失败 | implementer | `package.json`、测试脚本/文档、`verify-main` 相关测试 | 无 |
| A3 | 拆分启动组合根且保持生命周期不变 | implementer | `src/index.js`、新增 `src/runtime/**`、启动/关闭测试 | 无 |
| A4 | 建立可抽取 Core 的依赖规则与 package 边界 | implementer | `src/core/**`、新增 package 入口/依赖检查、架构测试/文档 | 无 |
| A5 | 收窄 Engine/Gateway 并统一状态生命周期 | implementer | `src/engine.js`、`src/gateway/**`、新增 coordinator/state registry、测试 | 无 |
| A6 | 声明式管理 secrets 并治理兼容退役 | implementer | `src/config.js`、`src/compat/**`、退役清单/测试/文档 | 无 |
| A7 | 完成剩余旧版兼容退役并同步退役提交 | implementer | `src/compat/**`、相关测试/脚本/文档、分支基线 | 无 |

## 7. 全局验收标准

- A1：`npm audit --omit=dev` 不再报告当前已知 `ws` high severity；Web Search 默认拒绝非 HTTPS 凭据传输；下载器在重绑定测试下不能连接到私网地址。
- A2：默认 `npm test` 只运行受控主测试集；测试数量稳定；主线测试与 verify-main 验证口径分离并有文档说明。
- A3：启动、恢复门、桥接启动、Web 启停、定时器关闭和 storage 关闭顺序保持现有行为；组合根不再承载具体业务流程。
- A4：依赖检查证明 Core 不导入 QQ/OneBot/Qzone/Web/persona/provider；Core 可在无 bot-clotho 平台适配器时独立测试。
- A5：Engine 不直接负责历史持久化、平台发送或动作执行；所有进程内状态均有 close/TTL/容量策略；既有投递状态和 unknown 语义不变。
- A6：新增 provider secret 只需注册 schema/path，不再修改多处手工清单；每个 compat 入口都有可审计退役条件和关联测试。
- A7：当前目标分支包含 Context 兼容门面退役；剩余每个 compat/legacy 项都有删除或暂保留的明确处置，纯转发入口不再被主线测试和脚本直接依赖。
- 每个 Issue 都必须运行其范围内的定向测试、`npm run check`，并报告真实退出码；未重跑全量不得声称全量通过。

## 8. 风险与开放问题

- `verify-main/` 是否正式纳入主线测试仍需在 A2 中明确，不能假设。
- `ws` 的最终升级版本需以官方 registry 当前审计结果为准，不在文档中预先写死版本号。
- A3/A5 可能触及大量现有集成测试，必须采用保持行为的渐进迁移，不做一次性重写。
- A4 的 package 拆分先在仓库内完成边界验证，是否发布独立 npm 包另行评估。
- compat/legacy 中部分路径是用户可见数据兼容契约，不能因“看起来旧”直接删除。
- A7 与 A6 都涉及 compat 文档/检查，实施时需要协调写范围，但 Issue 本身不设置串联前置。
- 本阶段 Issue 创建后不代表已修复；修复需要后续单独授权和逐项验收。
