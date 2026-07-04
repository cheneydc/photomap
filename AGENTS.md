# AGENTS.md

## 项目概要

CLI 工具：扫描照片目录 → 提取 EXIF GPS/时间 → 生成 Leaflet 地图 HTML。

## 技术栈

- TypeScript (Node.js)，纯脚本无打包工具
- 地图：Leaflet.js + OpenStreetMap（免费，无需 API Key）
- EXIF：`exifr`
- AI 地点推断（可选）：Gemini / OpenAI Vision API

## 核心模块与接口

```
PhotoScanner.scan(dir)       → Photo[]
GeoResolver.resolve(photos)  → Photo[]    // 可选，需 --ai-key
RouteBuilder.buildRoute(photos) → DayGroup[]
HtmlGenerator.generate(groups, output) → void
```

类型定义见 `PRD.md:63-79`。

## 命令

```bash
# 基础用法（仅 EXIF GPS）
npx tsx src/index.ts <photo-dir>

# 启用 AI 地点推断
npx tsx src/index.ts <photo-dir> --ai-key <key>
```

## 关键约束

- AI 地点推断是可选功能，默认关闭；无 GPS 且无 AI 的照片标记为"位置未知"
- 输出为单 HTML 文件，Leaflet 资源通过 CDN 加载（需联网）
- 不支持视频、反向地理编码、GUI
- GeoResolver 结果缓存到本地 JSON，避免重复调用 AI API

## 实现顺序建议

1. PhotoScanner + RouteBuilder + HtmlGenerator（核心流程，无 AI 可独立验证）
2. GeoResolver（最后添加，依赖外部 API）
