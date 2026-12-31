# Compat / legacy 退役清单

本清单只记录内部实现路径；用户可见的数据兼容和历史键不是“看起来旧”就删除。

| 路径 | 当前状态 | 生产消费者/用途 | 删除条件 | 复核节点 |
|---|---|---|---|---|
| `src/compat/context.js` | 已退役 | 无；仅旧专属测试引用 | 已确认无生产引用，专属测试已删除 | 2026-12-31 |
| `src/compat/delivery.js` | 保留 | 旧 delivery 导出契约，转发至 `src/gateway/`；主线测试已迁移到 gateway 直接入口 | 全部外部调用迁移到 gateway 且导出兼容不再被插件/脚本使用 | 下一次主版本 |
| `src/compat/typing.js` | 保留 | 旧 typing 导出契约，转发至 `src/gateway/`；主线测试已迁移到 gateway 直接入口 | 同上 | 下一次主版本 |
| `src/compat/conversation.js` | 保留 | 旧会话/表达计划入口，仍被 Engine/跟进能力消费 | Engine、follow-up、测试均改用独立 coordinator 后再删 | A5 完成后复核 |
| `src/compat/memory.js` | 保留 | 旧 memory key 到受限 access 的兼容投影 | 所有调用点改用显式 access，且历史导入完成 | A4/A5 完成后复核 |
| `src/compat/profile.js` | 保留 | profile 旧 API/数据投影 | profile service 与后台任务完成迁移 | A5 完成后复核 |
| `src/compat/bridge-ingress.js` | 保留 | 旧 Bridge 事件适配到标准事件 | 所有 Bridge adapter 原生输出标准事件 | Bridge adapter 迁移完成后复核 |
| `src/memory-store/legacy.js` | 保留 | 明确的一次性旧记忆导入 | 导入窗口关闭且发布说明明确不可再导入 | 发布策略确认后复核 |
| `src/storage/legacy-import.js` | 保留 | 旧 JSON 只读/一次性迁移 | 迁移工具和备份文档确认停止支持旧格式 | 下一次大版本 |
| `persona.runtimeMode=legacy-global` | 保留 | 未绑定账号时的显式人格兼容模式 | 所有运行入口提供 account binding，且用户配置迁移完成 | 人格绑定项目完成后复核 |
| `bridges.mode=legacy` / `bridges.controlPlane=legacy` | 保留 | 现有默认配置与旧 Bridge 控制面 | modules 控制面覆盖生产实例并完成回滚演练 | Bridge 多实例稳定后复核 |

## 规则

1. 删除前先用 `grep`/架构测试证明没有生产消费者，不能只看测试是否通过。
2. 兼容层必须保持薄：不得在 compat 中新增领域状态、权限判断或第二套持久化。
3. 每次删除要同时删除仅绑定旧实现的测试、脚本和文档，并保留本清单的历史记录。
