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
| [第三方 Skills 安装清单](third-party-skills.json) | 记录通过上游安装器管理的 Skills，按下方恢复说明重新安装，不收集安装目录 |
| [Antigravity 配置](antigravity/) | 包含 `skills.json` 共享声明、差异化覆盖 Skills 与全局规则/Hooks/Plugins 清单；换机恢复时先恢复 `~/.agents/skills/`，再将 `antigravity/` 复制到 `~/.gemini/config/`（若含 `GEMINI.md` 则放回 `~/.gemini/`） |
| [DSH 指令](deepseek-harness/instructions/) | DSH 全局指令和模型提示词，供参考和取用 |

使用经验见[我如何使用 Codex](docs/how-i-use-codex.md)。

## DeepSeek Harness 插件

### 独立插件

在 DSH 的“插件 → 添加插件”中输入对应 GitHub 仓库链接即可安装。详细用法见各插件 README。

| 插件 | 用途 |
| --- | --- |
| [提示词](https://github.com/norths7ar/dsh-model-guidance) | 为不同模型设置提示词与行为偏好 |
| [任务通知](https://github.com/norths7ar/dsh-task-notifications) | 任务结束或需要处理时提醒，点击通知进入对应会话 |
| [模型更新](https://github.com/norths7ar/dsh-model-updater) | 查询提供商的模型列表，对比并更新 DSH 模型配置 |

本仓库通过 submodule 收录这三个插件。需要源码时，克隆后运行：

```sh
git submodule update --init --recursive
```

### 其他插件

- [第二意见](deepseek-harness/plugins/dsh-second-opinion/README.md)：在回复旁邀请其他模型，先预览意见，再选择是否创建分支继续聊。
- [最新消息撤回与修改](deepseek-harness/plugins/dsh-latest-message-edit/)：将最新用户消息带回输入框修改，保留已经执行的工具操作及结果。

下载仓库后，在 DSH 的“插件 → 添加插件”中选择对应插件目录安装。

相关文档：[前端设计约定](deepseek-harness/docs/frontend-design.md)、[DSH 已知问题](deepseek-harness/docs/known-issues.md)。

## 辅助脚本

以下命令在仓库根目录使用 PowerShell 7 运行。带 `-Check` 时预览变更，去掉后执行。

### 收集指令和 Skills

[Backup-AgentConfig.ps1](Backup-AgentConfig.ps1) 将 Codex、DSH 与 Antigravity 的全局配置和 Skills 备份到本仓库（跳过凭据与对话记录）。模型提示词和 bindings 直接在仓库维护，不参与反向收集。

```powershell
pwsh -File ./Backup-AgentConfig.ps1 -Check
pwsh -File ./Backup-AgentConfig.ps1
```

可通过 `-CodexRoot`、`-DshRoot`、`-SkillsRoot`、`-GeminiRoot` 指定来源目录。默认使用 `CODEX_HOME`、`DSH_HOME`，未设置时分别为 `~/.codex/`、`~/.dsh/`；Skills 默认读取 `~/.agents/skills/`，Antigravity 默认读取 `~/.gemini/` 下的 `GEMINI.md` 与 `config/`（`skills.json`、`plugins.json`、`hooks.json`、`rules/` 及差异化 `skills/`）。

共享 Skills 收集到 `skills/`；`CodexRoot/skills/` 下的用户级 Skills 收集到 `codex/skills/`，跳过 `.system` 和没有 `SKILL.md` 的目录。[第三方安装清单](third-party-skills.json) 中的 `backupPaths` 使用仓库相对路径，脚本在遍历 Skill 内容前精确排除这些目录，并输出 `SKIP (third-party)`；`-Check` 使用相同规则。未列入清单的 Skills（包括用户级目录中安装的官方 Skills）仍按原方式收集。备份只新增或更新文件，不自动删除旧备份；移动 Skill 的归属或改为安装器管理时，应同步清理仓库中的旧目录。

### 恢复第三方 Skills

换机时先按上表恢复个人 Skills 和工具配置，再使用上游安装器恢复第三方 Skills。需要 Node.js 和网络连接；Impeccable 的 Codex 与 Antigravity 版本分别安装到 `~/.agents/skills/impeccable/` 和 `~/.gemini/config/skills/impeccable/`：

```powershell
npx impeccable install --providers=codex,antigravity --scope=global
```

按安装器提示选择是否启用 Hooks，完成后重启对应工具。命令和目标目录见 [Impeccable 官方安装说明](https://github.com/pbakaus/impeccable#installation)。

清单中的 `installedVersion` 是最近确认的本机 Skill 版本，不是版本锁。上游安装器会下载当前发布的 Skill bundle，固定 `npx impeccable@版本` 只固定安装器，不能保证恢复同版 Skill。日常备份不会执行安装或升级；手动安装、升级后确认本机版本并更新清单。

新增安装器管理的 Skill 时，在清单中记录来源、版本、目标工具和要排除的 `backupPaths`，并给 `.gitignore` 增加对应的精确目录规则。自行修改并维护源码的 Skill 继续按普通 Skill 备份，不加入排除清单。

### 导出 DSH 提示词

[Backup-DshModelGuidance.ps1](Backup-DshModelGuidance.ps1) 导出“提示词”插件中已保存的正文和模型绑定，写入 `deepseek-harness/instructions/model-guidance.json`。需要安装 uv。

```powershell
pwsh -File ./Backup-DshModelGuidance.ps1 -Check
pwsh -File ./Backup-DshModelGuidance.ps1
```

使用 `-DshRoot` 可指定 DSH 配置目录。

### 生成 Codex 模型目录

[Prepare-ModelCatalog.ps1](codex/scripts/Prepare-ModelCatalog.ps1) 根据已下载的官方目录（没有时使用 Codex 模型缓存）和仓库提示词生成 `model-catalog.json`。

```powershell
pwsh -File ./codex/scripts/Prepare-ModelCatalog.ps1 -Check
pwsh -File ./codex/scripts/Prepare-ModelCatalog.ps1
```

在本仓库 `codex/instructions/base-instructions/` 中编辑提示词 Markdown 和 `bindings.json`，再运行脚本生成目录。可通过 `-CodexRoot` 指定 Codex 配置目录，或通过 `-SourceCatalog` 指定来源 JSON。

### 手动刷新官方模型目录

[Update-ModelCatalog.ps1](codex/scripts/Update-ModelCatalog.ps1) 使用本机 Codex 的 ChatGPT 登录凭据获取官方目录，再调用上述生成脚本。Service Desk V2 的“Codex 模型目录”维护任务调用同一入口；也可以直接执行：

```powershell
pwsh -NoProfile -File ./codex/scripts/Update-ModelCatalog.ps1
pwsh -NoProfile -File ./codex/scripts/Update-ModelCatalog.ps1 -Check
pwsh -NoProfile -File ./codex/scripts/Update-ModelCatalog.ps1 -Check -Json
```

刷新直接读取仓库中的 Markdown 与 `bindings.json`，不在 `.codex` 保存它们的副本，按完整模型 ID 应用绑定；官方 `visibility: "hide"` 的内部隐藏模型（如 `codex-auto-review`、`gpt-reserve`）原样保留。一旦出现未在 `bindings.json` 中绑定的可见模型，`-Check` 会告警提示具体模型名且不改动任何 Codex 文件，直接刷新则硬拦截并拒绝写入 `model-catalog.json`。官方移除模型后其仓库绑定仍保留；传入 `-Json` 时输出结构化 JSON 供 Service Desk 展示摘要与详情。日志列出新增、移除和更新的模型。`-Check` 获取并预览结果，不写入 Codex 配置目录。

脚本从 `CODEX_CLI_PATH`、Codex 配置中记录的 CLI 路径或 PATH 查找客户端，也可用 `-CodexExecutable` 指定。凭据过期时会提示在 Codex 重新登录，不自行续期或修改凭据。官方原始目录保存为 `official-model-catalog.json`，不覆盖客户端维护的 `models_cache.json`；生成结果写入 `model-catalog.json`，目录变化后需重启 Codex。已有自定义目录应通过 `model_catalog_json` 启用，脚本不修改 `config.toml`。

生成记录保存在仓库 `codex/.local/model-catalog.state.json`，由 `.gitignore` 排除。刷新按 Codex 目录互斥，先生成并校验再替换文件，失败时保留原目录；若生成结果被手动改过，先处理生成脚本报告的冲突。运行期在 `.tmp/YYYYMMDD-refresh-model-catalog-*` 中完成隔离生成与校验（不包含登录凭据）；正常检查或刷新完成后自动清理该临时目录，仅在发现未绑定可见模型或生成/发布异常时保留以便排查。操作为手动触发，不注册计划任务或后台服务。

## MCP 原型（已全部停用）

- [MiMo-MCP](mcp/MiMo-MCP/)：使用 MiMo 分析图片。
- [local-vision-mcp](mcp/local-vision-mcp/)：基于 Ollama 的视觉工具。
- [local-translate-mcp](mcp/local-translate-mcp/)：基于 Ollama 的翻译工具。

安装与配置见各项目 README。
