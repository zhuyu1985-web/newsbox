## Context
浏览器扩展已有一套视频提取器注册表 `video-extractors/`（`base.ts` 定义 `IVideoExtractor`/`VideoCapture`，`index.ts` 遍历 `matches()` 选取），B 站提取器是成熟范例：**不读 DOM `<video>`，而是读页面注入的 JSON 状态 + 调平台 API** 拿真实 CDN 地址。图文抓取目前只有通用启发式 `content/extractor.ts::extractPageContent()`。

抖音、小红书是反爬 SPA：
- 视频 `<video>.src` 为 `blob:`（MSE），服务端无法下载；真实播放地址在注入状态里。
- 图文正文与图片列表在注入状态里，通用 DOM 抽取抓不到。
- 注入状态结构随版本、登录态、AB 分桶变化，无法在开发机离线稳定验证。

## Goals / Non-Goals
- Goals：
  - 抖音、小红书的**视频**与**图文**均可通过扩展一键收藏。
  - 复用现有保存链路（视频走 `save-video`/`video-upload-cred`；图文走 `save`）。
  - 沿用现有 registry 模式，不引入新架构风格。
- Non-Goals：
  - 不绕过登录墙、不做去水印、不做批量爬取。
  - 不改后端 API 与数据库 schema。
  - 不承诺一次性适配所有页面变体——预期需在真实页面迭代。

## Decisions
- **Decision: 读注入状态而非 DOM `<video>`。** 抖音读 `window._ROUTER_DATA_`（新）或 `<script id="RENDER_DATA">` 内 URL 编码 JSON（旧）；小红书读 `window.__INITIAL_STATE__.note.noteDetailMap[id].note`。分层兜底：注入状态 → DOM → OG meta。
  - Alternatives：Service Worker 拦截视频分片（微信视频号 Phase 2 思路）——复杂度高，留待后续；纯 DOM 抽取——对反爬 SPA 不可靠。
- **Decision: 新增并列的图文提取器注册表 `post-extractors/`，镜像 `video-extractors/`。** 接口 `IPostExtractor { platform; matches(url, doc); extract(): Promise<ExtractedContent> }`，产出 `ExtractedContent`（`content_html` = 文案 + 全部 `<img referrerpolicy="no-referrer">`，`contentType: 'article'`），复用 `saveNote`。
  - Alternatives：把平台分支塞进 `extractPageContent()`——会让通用抽取器承担平台耦合，违背单一职责。
- **Decision: 形态路由。** `CHECK_VIDEO_PLATFORM` 走视频注册表；小红书/抖音视频提取器 `matches(url, doc)` 依据注入状态 `note.type==='video'` 或 `play_addr` 存在与否判定。未命中视频 → `EXTRACT_CONTENT` 内先试 `extractPost()`（图文注册表），命中返回富图文，否则回退 `extractPageContent()`。`EXTRACT_CONTENT` 改为异步响应（`return true` + Promise），与 `EXTRACT_VIDEO` 一致。
- **Decision: 视频下载策略按平台标注。** 抖音/小红书 CDN 有 Referer 防盗链，默认 `recommendedStrategy: 'browser'` 并带 `videoHeaders.Referer`；具体以真实页面验证结果为准。

## Risks / Trade-offs
- **注入状态结构漂移** → 分层兜底 + 清晰错误信息 + 明确的验证清单；把已知字段路径集中在单文件便于快速修正。
- **视频下载失败（签名/防盗链/分片）** → 优雅降级：仍保存元数据与来源 URL，允许后续重试（复用现有 job 重试）。
- **图片防盗链** → 全部图片加 `referrerpolicy="no-referrer"`（与项目既有约定一致）。
- **登录态依赖** → 需登录才可解析时，返回可读错误提示引导用户登录平台后重试。

## Migration Plan
- 纯增量：新增文件 + 重写抖音提取器 + 注册表登记；无 schema/后端变更，无需数据迁移。
- 回滚：从两个注册表移除对应提取器条目即可，不影响其他平台。

## Open Questions
- 抖音真实 `_ROUTER_DATA_` / `RENDER_DATA` 与小红书 `__INITIAL_STATE__` 的精确字段路径需以真实页面样本确认（视频地址、图片列表、作者、时长、发布时间）。
- 抖音/小红书视频最终走 `server` 还是 `browser` 下载策略，需按真实防盗链/签名行为定。
