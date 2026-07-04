# PhotoMap

CLI/GUI 工具：扫描照片目录 → 提取 EXIF GPS/时间 → 生成 Leaflet 地图 HTML。

将旅行照片按地理位置标注在地图上，形成可视化的旅行路线，生成一个交互式 HTML 网页，方便回忆和分享。

## 功能

- **EXIF GPS 提取** — 自动读取照片的 GPS 坐标和拍摄时间
- **AI 地点推断** — 对无 GPS 的照片，通过 AI 分析内容推断拍摄地点（可选）
- **Leaflet 地图** — 照片按地理位置标注，按日期分色，路线连线
- **照片堆叠** — 同地点多张照片自动堆叠，点击展开逐张查看
- **Lightbox 预览** — 点击照片弹出大图，支持键盘切换
- **游记展示** — 生成记录保存在 `~/PhotoMap/`，缩略图层叠展示
- **中英文切换** — 右上角 `中/EN` 按钮
- **原生窗口** — Tauri v2 桌面应用，双击即可运行

## 技术栈

| 组件 | 技术 |
|------|------|
| 语言 | TypeScript (Node.js) |
| 桌面窗口 | Tauri v2（Rust + 系统 WebKit） |
| 地图 | Leaflet.js + OpenStreetMap（免费，无需 API Key） |
| EXIF 解析 | `exifr` |
| 图片处理 | `sharp` |
| AI 地点推断 | 通用 OpenAI 兼容 API（支持 OpenAI / Anthropic / Gemini / Ollama 等） |

## 快速开始

### 前置条件

- Node.js >= 18
- Rust（仅 Tauri 桌面模式需要）

### 安装

```bash
git clone <repo-url>
cd photomap
npm install
```

### CLI 模式

```bash
# 仅使用 EXIF GPS
npx tsx src/index.ts <photo-dir>

# 启用 AI 地点推断
npx tsx src/index.ts <photo-dir> \
  --ai-endpoint https://ark.cn-beijing.volces.com/api/coding/v3 \
  --ai-model deepseek-v4-flash \
  --ai-key <your-api-key>
```

### GUI 模式（浏览器）

```bash
npx tsx src/index.ts --serve
# 打开 http://localhost:3456
```

### 桌面窗口模式（Tauri）

```bash
# 开发模式
npm run tauri dev

# 构建独立 .app
npm run tauri build
```

构建产物：`src-tauri/target/release/bundle/macos/PhotoMap.app`

## AI 配置

三个参数同时提供才启用 AI 地点推断，`--ai-key` 可选（本地模型可不填）：

| 参数 | 示例 |
|------|------|
| `--ai-endpoint` | `https://api.openai.com/v1/chat/completions` |
| `--ai-model` | `gpt-4o-mini` / `deepseek-v4-flash` / `claude-sonnet-4-20250514` |
| `--ai-key` | `sk-...`（可选） |

### 支持的 API 格式

程序自动检测 endpoint 中的 `anthropic.com` 切换为 Anthropic 格式，否则使用 OpenAI 格式：

| | OpenAI 格式 | Anthropic 格式 |
|---|---|---|
| 认证 | `Authorization: Bearer <key>` | `x-api-key: <key>` |
| 端点 | `/chat/completions` | `/messages` |
| 图片 | `image_url` | `image.source` |

### AI 测试按钮

GUI 中 AI 配置旁有 **Test** 按钮，点击验证 API 连通性。

### AI 开关

GUI 中可关闭 AI 识图功能，关闭后仅使用 EXIF GPS 信息。

## GUI 快捷键

| 快捷键 | 操作 |
|--------|------|
| `Cmd+O` / `Ctrl+O` | 打开游记目录 |
| `Cmd+Enter` / `Ctrl+Enter` | 触发生成 |
| `Esc` | 清空日志 |

## 项目结构

```
photomap/
├── src/                    # TypeScript 源码
│   ├── index.ts            # CLI 入口 + 流水线编排
│   ├── server.ts           # HTTP 服务器 + GUI 页面
│   ├── scanner.ts          # 递归扫描 + EXIF 提取
│   ├── router.ts           # 按时间排序 + 按天分组
│   ├── generator.ts        # 生成 Leaflet 地图 HTML
│   ├── resolver.ts         # AI 地点推断（OpenAI/Anthropic）
│   └── types.ts            # 类型定义
├── src-tauri/              # Tauri 桌面窗口
│   ├── src/
│   │   ├── main.rs         # Rust 入口
│   │   └── lib.rs          # 启动 Node 服务器 + 创建窗口
│   ├── tauri.conf.json     # Tauri 配置
│   └── icons/              # 应用图标
├── .stitch/DESIGN.md       # taste-design 设计规范
├── PRD.md                  # 需求文档
└── AGENTS.md               # 开发助手指令
```

## 核心模块

```
PhotoScanner.scan(dir)           → Photo[]
GeoResolver.resolve(photos, cfg) → Photo[]    // 可选，需 AiConfig
RouteBuilder.buildRoute(photos)  → DayGroup[]
HtmlGenerator.generate(groups, output) → void
```

## 关键约束

- AI 地点推断是可选功能，默认关闭；无 GPS 且无 AI 的照片标记为"位置未知"
- 输出为单 HTML 文件，Leaflet 资源通过 CDN 加载（需联网）
- 生成的 HTML 和游记记录存储在 `~/PhotoMap/`
- 不支持视频、反向地理编码
- GeoResolver 结果缓存到本地 `.photomap-cache.json`，避免重复调用 AI API
- 构建时自动编译 TS → JS 并打包依赖到 `server-dist/`，Tauri 运行时用 `node` 直接执行

## 开发

```bash
# 类型检查
npm run typecheck

# 构建 Tauri 桌面应用
npm run tauri build
```

## 许可证

ISC
