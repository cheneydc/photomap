# PRD: PhotoMap — 旅游照片回忆地图生成器

## Problem Statement

用户旅行后积累了大量照片，散落在本地文件夹中。想要一种方式将这些照片按地理位置组织在地图上，形成一条可视化的旅行路线，方便回忆和分享。照片可能包含 GPS 地理位置信息（EXIF），也可能没有。对于没有地理信息的照片，用户希望程序能根据照片内容自动推断拍摄地点。

## Solution

一个命令行工具，读取用户指定目录中的照片，提取地理位置和时间信息，生成一个以地图为背景的交互式 HTML 网页。网页上按时间线展示旅行路线，每张照片标注在地图对应位置，点击可查看大图和详情。

## User Stories

1. 作为用户，我想指定一个照片目录，程序自动扫描该目录下的所有照片，以便批量处理
2. 作为用户，我想程序自动从照片 EXIF 中提取 GPS 坐标（纬度、经度）和拍摄时间，避免手动标注
3. 作为用户，对于没有 GPS 信息的照片，我想程序尝试根据照片内容识别拍摄地点，以补全地理位置
4. 作为用户，我想看到一张以地图为背景的网页，所有照片按地理位置标注在地图上，形成旅行轨迹
5. 作为用户，我想照片按拍摄时间排序，在地图上以连线形式展示旅行路线，直观看到行程
6. 作为用户，我想在地图上点击照片标记时，弹出大图预览，显示拍摄时间、地点名称等信息
7. 作为用户，我想生成的网页是自包含的（单 HTML 文件），可以离线打开，方便分享给他人
8. 作为用户，我想在地图上看到不同日期的照片用不同颜色区分，便于按天浏览行程
9. 作为用户，我想网页支持按时间线滑动浏览，切换日期时地图自动聚焦到对应区域
10. 作为用户，我想程序支持常见的图片格式（JPEG, PNG, HEIC, WebP），避免格式限制
11. 作为用户，我想程序在无法识别拍摄地点时，给出提示而不是静默失败，以便手动补充

## Implementation Decisions

### 技术栈

- **语言**: TypeScript (Node.js)
- **地图渲染**: Leaflet.js + OpenStreetMap 瓦片（免费、无需 API Key）
- **EXIF 解析**: `exifr` 库
- **图片内容识别**: 使用 Google Gemini API 或 OpenAI Vision API 分析图片内容推断地点
- **HTML 生成**: 服务端模板拼接，所有资源内联为单 HTML 文件
- **构建工具**: 无（纯 Node.js 脚本，无需打包）

### 核心模块

1. **PhotoScanner** — 递归扫描目录，过滤图片文件，读取 EXIF
   - 输入：目录路径
   - 输出：`Photo[]`（含文件路径、GPS、时间戳、宽高）
   - 接口：`scan(dir: string): Promise<Photo[]>`

2. **GeoResolver** — 对无 GPS 的照片，调用 AI 分析内容推断地点
   - 输入：`Photo[]`（部分无 GPS）
   - 输出：补充了 `latitude/longitude/placeName` 的 `Photo[]`
   - 接口：`resolve(photos: Photo[]): Promise<Photo[]>`
   - 策略：对每张无 GPS 照片，将图片 base64 发给 AI，要求返回推测的经纬度和地点名
   - 缓存：结果缓存到本地 JSON 文件，避免重复调用 API

3. **RouteBuilder** — 按时间排序，计算路线连线
   - 输入：`Photo[]`
   - 输出：按日期分组的 `DayGroup[]`，含路线坐标数组
   - 接口：`buildRoute(photos: Photo[]): DayGroup[]`

4. **HtmlGenerator** — 生成自包含单 HTML 文件
   - 输入：`DayGroup[]`
   - 输出：`index.html`
   - 接口：`generate(groups: DayGroup[], output: string): Promise<void>`
   - 内联 Leaflet CSS/JS（从 CDN 下载后 base64 内联，或直接引用 CDN 以减小体积）

### 数据类型

```typescript
interface Photo {
  filePath: string
  fileName: string
  timestamp: string          // ISO 8601
  latitude?: number
  longitude?: number
  placeName?: string         // 地点名称（AI 推断或反向地理编码）
  width: number
  height: number
  hasGps: boolean
}

interface DayGroup {
  date: string               // YYYY-MM-DD
  photos: Photo[]
}
```

### 数据流

```
照片目录 → PhotoScanner → Photo[] → GeoResolver → Photo[]（补充 GPS）
         → RouteBuilder → DayGroup[] → HtmlGenerator → index.html
```

## Testing Decisions

- 项目初期以手动测试为主：用真实照片目录运行，验证生成的 HTML 地图是否正确
- PhotoScanner 可用少量含 EXIF 的测试图片验证
- GeoResolver 需 mock AI API 响应进行测试
- HtmlGenerator 验证输出 HTML 是否包含 Leaflet 容器和数据脚本

## Out of Scope

- 不支持视频文件的地理位置提取
- 不提供 GUI 界面（仅 CLI）
- 不实现反向地理编码（将坐标转为地名），地名仅来自 AI 推断
- 不实现照片上传或云端存储
- 不实现地图样式自定义

## Further Notes

- AI 地点识别为可选功能，通过 `--ai-key` 参数传入 API Key 启用
- 默认模式仅使用 EXIF GPS 信息，无 GPS 的照片会标记为"位置未知"但仍显示在时间线上
- 生成的 HTML 文件通过 Leaflet 的 CDN 加载地图瓦片，需要网络才能显示地图
