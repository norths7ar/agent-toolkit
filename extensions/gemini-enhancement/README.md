# Gemini Notebook Dock

轻量、与原生侧边栏完全解耦的 `gemini.google.com` Notebook 悬浮面板扩展（Chrome Manifest V3）。

## 设计目标

- **不修改原生侧边栏 DOM**：使用独立的 Shadow DOM 悬浮面板，不影响 Google 原生侧边栏演进与虚拟滚动性能。
- **URL 直达替代模拟点击**：打开历史对话直接跳转 `/app/<chatId>`，在指定 Notebook 内新建对话直接跳转 `/notebook/<notebookId>`，支持 `Ctrl+Click` / 中键新标签页打开。
- **按职责采集**：DOM 读取已挂载的 Notebook 链接、名称和图标；`MAIN` world 被动读取页面自己的 `MaZiqc` 请求及响应，仅接受请求体明确限定 Notebook、且每条记录归属一致的列表。不会主动请求 Gemini 接口。
- **完整分页才同步删除**：从首页沿游标收齐、确认下一页游标为空后，按服务端顺序更新缓存并移除已删除对话。加载中空 DOM、单独续页、请求失败不清缓存；长列表需等待页面加载完其分页。当前面板缓存最多保留每个 Notebook 最近 60 条。
- **跨标签页一致性**：所有写入由后台统一排队，完整快照按请求开始时间防止旧结果回滚，面板按存储修订号接收更新。保留现有 v4 缓存，无须清空重建。

## 构建与本地加载

```powershell
pnpm install
pnpm build
```

构建产物位于 `dist/`：

1. 在 Chrome 打开 `chrome://extensions/`
2. 打开右上角 **开发者模式（Developer mode）**
3. 点击 **加载已解压的扩展程序（Load unpacked）**，选择本目录下的 `dist/`
4. 打开或刷新 `https://gemini.google.com/`

## 使用方式

- 点击页面右侧边缘的细长入口，或按 **`Alt+K`**（或点击浏览器工具栏扩展图标）呼出面板。
- 所有 Notebook 默认展开并列出最近对话；点击标题右侧 **`+ New`** 直接在该 Notebook 下开启新对话。
- 面板支持关键词过滤与上下方向键 + 回车跳转；点击对话后默认自动收起（可点右上角图钉临时固定）。
- 如需排查某次接口未命中，点面板右下角 **`Debug`** 后在 DevTools Console 查看 `[GND]` 日志。

## 开发命令

```powershell
pnpm typecheck
pnpm lint
pnpm test
pnpm format:check
pnpm build
```
