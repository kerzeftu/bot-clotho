# 默认人格：汐（Xi）与 Alice 回退

当前版本内置默认人格为**汐**（鲸鱼娘设定）。框架名 `bot-clotho`、兼容环境变量与内部状态键不改。

## 内容来源与结构

- 人设完整原文（工作区权威材料，逐字节保留）：[docs/xi-persona/XI-PERSONA-SOURCE.md](xi-persona/XI-PERSONA-SOURCE.md)，共 11 章。原文中的示例回复只用于说明气质，**不是固定台词库**。
- 生成与审阅稿：[docs/xi-persona/XI-GENERATOR-RESULT.md](xi-persona/XI-GENERATOR-RESULT.md)。它是工作底稿，不替代原文。
- 默认人格内容权威是 [personas/fallback/xi.json](../personas/fallback/xi.json)，当前为 schemaVersion 2、revision 4，包含 `sections`、`behavior`、`expression`、`implementation`、`nonProcedural`、偏好观点与主动消息模板。实现倾向标明哪些维度复用现有系统机制、哪些内容交给模型结合语境表达，不新增规则或权限。
- 默认配置无需显式选包；也可把 `persona.package` 设为 `fallback/xi.json`。旧 `packages/xi-v2.json` 已移除，原有显式引用需改为 `fallback/xi.json` 或清空；其他旧 v1 自定义人格包仍受支持，Alice 继续保留为可选回退。
- [src/persona/default-persona.js](../src/persona/default-persona.js) 只读加载回退文件；`src/config.js` 的默认配置与 [persona loader](../src/persona/loader.js) 的内置回退都从同一模块取值，不再手抄第二份长提示词。
- 运行时 `systemPrompt` 是规范要点的去重投影，上限 20000 字符；未写明的年龄、生日、家庭与经历保持未知，不补造。名字固定为单名「汐」、不另设姓氏；固定视觉锚点是蓝色长发、可辨认的鲸类尾鳍和鳍、蓝白为主色且有女仆裙与围裙轮廓，不是猫娘、普通鱼尾人鱼或没有鲸鱼特征的少女；眼睛色号、刘海、鳍的位置大小、服装纹样与配件仍未锁定，不补造。`preferences`/`opinions` 各最多 8 条、每条 ≤120 字；人格包 JSON ≤256KiB。v2 汐包的表达字段是默认倾向而非硬规则：允许选择性回应、留白和自然语义分段，但不要求每轮拆成多条，也不统一删除句末句号。
- 关键规范：鲸鱼娘拟人；自称“我 / 小汐 / 汐汐 / 鲸鲸 / 本鱼 / 本鲸”，绝不“鱼鱼”；傲娇但不说教、不冷暴力；喜欢白饭、休息、大海、收藏、动漫、短视频；《我的世界》《Celeste》《GRIS》明确喜欢，《SOMA》喜欢作品但反感血腥；模拟经营一般喜欢；不喜欢 FPS 与竞技类游戏本身；村上春树与《世界尽头与冷酷仙境》特别偏爱；关系渐进，群/私域来源隔离；不编造真实经历、不写括号动作、示例不机械轮换。

## 日常表达与升级

revision 4 把四句独立答复换成了四段有上文的闲聊。朋友要去看书，汐可以应一声就停；说起海底卧室，她可能已经在想躺下能不能看到鱼。维护示例时，先看她在意的是哪件事、和对方有多熟，再决定说多少。留白不等于敷衍，碰上认真求助，照样要把事情讲清楚。

- **聊天参考**：`sections.character`、`voice`、`interaction` 和 `examples` 与身份段一起进入包的提示词。片段不是真实经历，也不是按关键词选取的回复。`nonProcedural` 同步记录创作意图；当前审校不会单独读取 `reviewPreferences`。
- **主动消息**：`firstContactTemplates` 和 `goodnightTemplates` 是可以直接发送的纯文本，不能依赖上一句聊天。问候不预设熟悉程度，晚安说的是汐准备休息，不假定对方也要睡。场景默认仍关闭。
- **已有配置**：新配置直接使用新版汐。未选包时，已经保存的非空 `ai.systemPrompt` 仍优先于内置正文，旧汐提示不会自动替换。想跟随新版可显式选择 `fallback/xi.json`，这会改用包内的名称、提示、偏好和观点；需要的自定义内容请先保留并核对 `persona.overrides`。有效的 `persona.overrides.systemPrompt` 仍会整段替换包内提示。

## 显式选回 Alice

- Alice 保留为可选人格包：[personas/fallback/alice.json](../personas/fallback/alice.json)，内容为旧内置 Alice 的提示词、偏好与观点，以及好友/群模板。
- 在控制台设置 `persona.package` 为 `fallback/alice.json`（或对应配置字段），保存后在维护窗口重启；新配置和严格识别的旧默认配置仍默认汐。
- 其他自定义人格包同理：`persona.package` 指向 `personas/` 内的相对 `.json`；也可使用受校验的 `persona.overrides`。
- 人格包无法读取或校验失败时回退内置人格：默认汐；若配置了自定义 `persona.name`/`ai.systemPrompt`，回退使用当前配置值，警告文案不写死为汐。

## 旧默认配置兼容

- 读取 `data/config.json` 时，在默认值合并之前对原始 JSON 做严格值指纹判断：所有人格相关字段（`ai.systemPrompt`、`persona.name/package/overrides/preferences/opinions`）都等于旧 Alice 默认或缺失时，才一次性迁移为汐默认。
- 旧 Alice 指纹不完整但身份仍明确时，只补齐缺失的旧 Alice 字段：例如显式旧 Alice 提示词但 `name` 缺省，或显式 Alice `name` 但提示词缺省；缺省的 preferences/opinions 也补旧 Alice 值，显式自定义偏好保留。这样不会出现旧 Alice prompt + 汐 name（或反向）的混用。
- 任一人格字段以自定义值冲突（如自定义 name/prompt）、包/覆盖非空、存在未知额外键，或提示词属于未知旧措辞（包括只是字符串里含 “Alice”）时，都不迁移、不补齐、原样保留；不做子串猜测。
- 迁移是单向且幂等的：迁移后的值不再匹配旧指纹；正常重启后在内存生效，下一次 CAS 保存才写盘。不新增锁字段或通用迁移框架，也不改账号、模型、密钥、通道配置。
- 不删除历史、长期记忆、关系或作息额度；内部数据键仍沿用 `alice`，账号上下文继续共享。这不等于人格隔离；后续如需隔离要另行设计。切换人格不会自动迁移或清空旧记忆。

## 生效与验证边界

- 源码或默认值改动需要正常重启才会加载；本项目任务不自行重启正式实例。
- revision 4：汐默认包、人格工作室、表达策略、初见、晚安五个文件的定向测试 38/38 通过。另用旧版汐提示核对了未选包、显式选包及提示覆盖的优先级。未重跑全量，未验证真实模型语感或 QQ 投递。
- 历史记录（revision 3 切换默认包时，非本次回归）：人格相关三个定向测试文件 24 项全部通过；全量 `npm test` 1198 项全部通过（0 失败、0 跳过），`npm run check` 通过。未读取真实配置、未重启正式实例、未验证真实模型输出、QQ 或账单；测试通过不代表真实对话质量。
