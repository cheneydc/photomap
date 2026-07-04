# AGENTS.md

## 项目概要

CLI/GUI 工具：扫描照片目录 → 提取 EXIF GPS/时间 → 生成 Leaflet 地图 HTML。

## 技术栈

- TypeScript (Node.js)，纯脚本无打包工具
- 地图：Leaflet.js + OpenStreetMap（免费，无需 API Key）
- EXIF：`exifr`
- 图片处理：`sharp`
- AI 地点推断（可选）：通用 OpenAI 兼容 API（支持 OpenAI / Gemini / Ollama 等）

## 核心模块与接口

```
PhotoScanner.scan(dir)           → Photo[]
GeoResolver.resolve(photos, cfg) → Photo[]    // 可选，需 AiConfig
RouteBuilder.buildRoute(photos)  → DayGroup[]
HtmlGenerator.generate(groups, output) → void
```

类型定义见 `PRD.md:63-79`。

## 命令

```bash
# CLI 模式
npx tsx src/index.ts <photo-dir> [--ai-endpoint <url>] [--ai-model <name>] [--ai-key <key>]

# GUI 模式（浏览器）
npx tsx src/index.ts --serve [--port <port>]

# 桌面窗口模式（Electron）
npm run electron
```

## AI 配置

三个参数同时提供才启用 AI 地点推断，`--ai-key` 可选（本地模型可不填）：

| 参数 | 示例 |
|------|------|
| `--ai-endpoint` | `https://api.openai.com/v1/chat/completions` |
| `--ai-model` | `gpt-4o-mini` / `gemini-2.0-flash` / `llama3.2-vision` |
| `--ai-key` | `sk-...`（可选） |

## 关键约束

- AI 地点推断是可选功能，默认关闭；无 GPS 且无 AI 的照片标记为"位置未知"
- 输出为单 HTML 文件，Leaflet 资源通过 CDN 加载（需联网）
- 生成的 HTML 和游记记录存储在 `~/PhotoMap/`
- 不支持视频、反向地理编码
- GeoResolver 结果缓存到本地 `.photomap-cache.json`，避免重复调用 AI API

## GUI 快捷键

| 快捷键 | 操作 |
|--------|------|
| `Cmd+O` / `Ctrl+O` | 打开游记目录 |
| `Cmd+Enter` / `Ctrl+Enter` | 触发生成 |
| `Esc` | 清空日志 |
