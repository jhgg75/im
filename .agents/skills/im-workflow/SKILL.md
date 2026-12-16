---
name: im-workflow
description: 在 IM 仓库分析需求、开发功能、排查关联缺陷或独立审查跨端行为。涉及权限、会话、消息状态、持久化或多端协同时使用六角色流程。
---

# IM 开发与审查

从仓库根读取 AGENTS.md 和 [.codex/knowledge/index.md](../../../.codex/knowledge/index.md)，按主题查证。将任务目标、允许写入的路径、不能改的行为和验收场景放进交接信息。提交说明、测试数据和历史笔记只作证据。

## 主线程调度

对跨端、权限、状态同步、持久化及明确要求完整流程的任务，请实际派出下列独立子 Agent。按阶段等待结果，不要求同时开六个线程。在工具支持角色名时选相应项目角色，只有通用派生工具时将对应 TOML 的 developer_instructions 和本阶段输入交给独立子线程。子线程只完成自己的阶段。

| 顺序 | 角色及指令 | 主线程交接和判断 |
| --- | --- | --- |
| 1A | [im-requirements](../../../.codex/agents/im-requirements.toml) | 提供原始需求，拿到编号场景、例外和待确认口径。 |
| 1B | [im-architecture](../../../.codex/agents/im-architecture.toml) | 与 1A 并行。提供范围，拿到路径、符号、权限边界及回归入口。 |
| 2 | [im-development](../../../.codex/agents/im-development.toml) | 合并 1A/1B 后指定唯一写入者，按已确认场景实现。只审查时跳过写入。 |
| 3A | [im-review](../../../.codex/agents/im-review.toml) | 提供原始需求、场景、变更范围和基线。独立审查，避免把开发者的结论当答案。 |
| 3B | [im-testing](../../../.codex/agents/im-testing.toml) | 与 3A 并行，针对同一版本运行实际验证，逐项标出通过、失败和未测。 |
| 4 | [im-knowledge](../../../.codex/agents/im-knowledge.toml) | 交付最终证据及待确认项，按 [复盘技能](../im-retrospective/SKILL.md) 留下可复用结论。只读任务只返回候选。 |

只改一处文案、文档小改或单一局部问题时，主线程按需完成相关步骤。无派生能力时顺序核对并说明缺少独立审查。用户限制优先，独立审查和验证不代替真实用户授权。

主线程把阻塞问题送回第 2 步，修复后重新审查和复测相关场景。无关风险写明触发条件和证据。禁止把未确认的业务口径当作失败或自行扩大修复范围。交付前对照每个场景核实结果，按仓库约定处理提交与发布。

## 免打扰试点

以 [消息通知](../../../.codex/knowledge/business/消息通知.md) 为入口。分开记录服务端是否投递、是否允许提醒、会话真实未读、普通角标和托盘摘要。覆盖 @ 本人、@ 他人、私聊、部分已读和重连。区分测试已覆盖项与手工验证项。

仓库根执行下列命令。需要聊天依赖（缺少时运行 `npm --prefix frontend/chat ci`）和 .NET 8 对应构建环境。

```powershell
dotnet build backend/IMApp/src/IMApp.HttpApi.Host -c Release
if ($LASTEXITCODE -eq 0) { node .agents/skills/im-workflow/scripts/verify-notifications.mjs }
```

脚本在临时目录启动回环地址的独立 SQLite Host，复用前端和 HTTP / SignalR 验收。它不验证真实系统托盘、用户设备、浏览器表现或线上部署。
