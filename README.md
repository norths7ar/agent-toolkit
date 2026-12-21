# agent-toolkit

个人 AI 工作流工具集。

## 指令与 Skills

| 内容 | 用法 |
| --- | --- |
| [Codex 全局指令](codex/instructions/AGENTS.md) | 按需修改后放入 Codex 配置目录的 `AGENTS.md` |
| [模型基础指令](codex/instructions/base-instructions/) | Astra、Sol、Terra、Luna 的提示词，供取用和修改 |
| [项目指令模板](AGENTS.project-template.md) | 作为项目根目录 `AGENTS.md` 的起点 |
| [Skills](skills/) | 将需要的 Skill 目录复制到 `~/.agents/skills/`，用法见各自的 `SKILL.md` |
| [Codex 专用 Skills](codex/skills/) | 将需要的 Skill 目录复制到 `~/.codex/skills/`，不加入跨工具共享目录 |
| [Antigravity 配置](antigravity/) | 包含 `skills.json` 共享声明、差异化覆盖 Skills 与全局规则/Hooks/Plugins 清单；换机恢复时先恢复 `~/.agents/skills/`，再将 `antigravity/` 复制到 `~/.gemini/config/`（若含 `GEMINI.md` 则放回 `~/.gemini/`） |
| [DSH 指令](deepseek-harness/instructions/) | DSH 全局指令和模型提示词，供参考和取用 |

## DeepSeek Harness 插件

### [模型更新](https://github.com/norths7ar/dsh-model-updater)

从提供商获取模型列表，对比并更新本地模型配置，也可以离线检查失效配置。

**按需维护** · 适配 DSH Desktop `0.3.0-rc.1`

### [提示词](https://github.com/norths7ar/dsh-model-guidance)

在标准模式下，按提供商和模型分别设置提示词与行为偏好。

**按需维护** · 适配 DSH Desktop `0.3.0-rc.1`

### [第二意见](deepseek-harness/plugins/dsh-second-opinion/)

针对已有回复邀请其他模型提供独立意见，预览后再决定是否创建分支继续对话。

**停止维护** · 最后适配 DSH Desktop `0.2.2-rc.3`

### [最新消息撤回与修改](deepseek-harness/plugins/dsh-latest-message-edit/)

将最新一条用户消息带回输入框修改。如果模型已经调用工具，修改后会保留已执行的操作及结果。

**停止维护** · 最后适配 DSH Desktop `0.2.2-rc.3`

### [任务通知](https://github.com/norths7ar/dsh-task-notifications)

任务结束、等待审批或需要回答问题时发送系统通知，点击通知即可打开对应会话。

**已归档** · 最后适配 DSH Desktop `0.2.2-rc.5` · 新版 DSH 推荐使用 [dsh-notify-me](https://github.com/chromoany/dsh-notify-me)。

### 安装与源码

在 DSH 的“插件 → 添加插件”中，输入上方标题链接指向的独立 GitHub 仓库地址，或选择下载到本地的插件目录。

模型更新、提示词和任务通知通过 Git 子模块收录。克隆本仓库后，运行以下命令获取这三个插件的源码：

```sh
git submodule update --init --recursive
```

相关文档：[前端设计约定](deepseek-harness/docs/frontend-design.md)、[DSH 已知问题](deepseek-harness/docs/known-issues.md)。

## 配置维护

以下命令在仓库根目录使用 PowerShell 7 运行。

### 备份本机配置

[Backup-AgentConfig.ps1](Backup-AgentConfig.ps1) 将本机 Codex、DSH、Antigravity 的指令与 Skills 收集到仓库，排除凭据和对话记录；恢复时按上方目录说明复制回对应位置。共享 Skills 与 Codex 专用 Skills 分开维护，移动归属时需同步清理旧目录，采集脚本不会自动删除旧备份。

```powershell
pwsh -File ./Backup-AgentConfig.ps1 -Check
pwsh -File ./Backup-AgentConfig.ps1
```

DSH“提示词”插件中保存的正文和模型绑定，通过 [Backup-DshModelGuidance.ps1](Backup-DshModelGuidance.ps1) 单独导出，需要 uv：

```powershell
pwsh -File ./Backup-DshModelGuidance.ps1 -Check
pwsh -File ./Backup-DshModelGuidance.ps1
```

Codex 模型提示词与 `bindings.json` 直接在仓库维护，不从本机生成目录反向收集。

### Codex 模型目录

模型目录面向 **Codex Desktop**，使用 `Originator: Codex Desktop` 获取官方数据。不同客户端标识可能返回不同提示词与工具配置，因此不能将 CLI 目录当作 Desktop 目录使用。

在 [base-instructions](codex/instructions/base-instructions/) 编辑提示词 Markdown，并通过 `bindings.json` 绑定完整模型 ID。生成时仅替换 `instructions_template`，其他字段沿用官方目录；官方提示词变化供人工审阅和选择性吸收，不自动合并到自定义正文。新增可见模型需先补齐绑定；隐藏模型保持官方内容。

日常通过 Service Desk 的“Codex 模型目录”操作，或运行 [Update-ModelCatalog.ps1](codex/scripts/Update-ModelCatalog.ps1)：

```powershell
# 检查并预览差异，不改动生效目录
pwsh -NoProfile -File ./codex/scripts/Update-ModelCatalog.ps1 -Check

# 需要最新官方数据时，跳过 12 小时检查缓存
pwsh -NoProfile -File ./codex/scripts/Update-ModelCatalog.ps1 -Check -ForceCheck

# 确认后，用已检查的官方快照和当前仓库提示词生成并应用目录
pwsh -NoProfile -File ./codex/scripts/Update-ModelCatalog.ps1
```

检查与应用分开：刷新不重新联网，以便审阅和应用同一份官方快照。客户端来源或版本变化时必须重新检查。脚本使用本机 ChatGPT 登录，需要 Git 生成差异；登录过期后在 Codex 中重新登录即可。

生成结果位于 `~/.codex/model-catalog.json`，需在 Codex 配置中用 `model_catalog_json` 指向该文件，更新后重启 Codex。仓库 Markdown 是编辑源，不直接修改生成文件。官方快照与生成记录保存在 `codex/.local/`，与客户端维护的 `models_cache.json` 分开。

差异报告在 `codex/.local/model-catalog-reports-*/` 中保留最新检查（`latest-check`）和最近成功刷新（`last-refresh`），分别展示官方变化与自定义目录变化。普通检查不会推进已应用基线，也不会覆盖刷新记录；来源切换会单独标明。异常时保留诊断材料，路径见报错。

需要离线生成或指定来源目录时，使用 [Prepare-ModelCatalog.ps1](codex/scripts/Prepare-ModelCatalog.ps1)。它负责生成，不修改 Codex 配置；日常检查与刷新使用上述统一入口。

## MCP 原型（已全部停用）

- [MiMo-MCP](mcp/MiMo-MCP/)：使用 MiMo 分析图片。
- [local-vision-mcp](mcp/local-vision-mcp/)：基于 Ollama 的视觉工具。
- [local-translate-mcp](mcp/local-translate-mcp/)：基于 Ollama 的翻译工具。

安装与配置见各项目 README。

## 许可证

本仓库的原创内容采用 [MIT + NO CLAUDE（MITNC-1.0）](LICENSE)，包括提示词、Skills、配置和代码。

Git 子模块和第三方内容沿用各自的许可。[Playwright Skill](codex/skills/playwright/) 的授权和来源见 [Apache-2.0 许可证](codex/skills/playwright/LICENSE.txt) 和 [NOTICE](codex/skills/playwright/NOTICE.txt)。
