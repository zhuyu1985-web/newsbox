# Change: 浏览器扩展支持抖音/小红书的视频与图文抓取

## Why
当前浏览器扩展对抖音、小红书的支持缺失或不可用：抖音视频提取器直接读 DOM `<video>.src`，而这两个平台的 `<video>` 是 `blob:` MSE 地址，服务端无法据此下载（微信视频号提取器已注明同类坑）；小红书完全无支持；抖音 `/note/` 与小红书的图文（图文稿件）走通用 DOM 抽取，在这两个反爬 SPA 上抓不到正文与图片。用户希望能一键把抖音、小红书的**视频**和**图文稿件**都收藏进 NewsBox。

## What Changes
- **新增小红书视频提取器**：识别小红书视频笔记，从页面注入状态（`window.__INITIAL_STATE__`）解析可播放视频源与元数据，走视频保存流程（A/B 路径）。
- **重写抖音视频提取器**：改为读页面注入状态（`window._ROUTER_DATA_` / `<script id="RENDER_DATA">`）拿真实 CDN 播放地址与元数据，替代不可用的 `blob:` `<video>.src`；匹配 `/video/` 及含视频的 `/note/`。
- **新增图文（image-text）提取器注册表**：镜像现有 `video-extractors/` 结构，新增 `content/post-extractors/`，为抖音图文（`/note/`）与小红书图文笔记产出富图文内容（文案 + 全部图片），走现有文章保存路径 `saveNote`。
- **内容形态路由**：URL 无法区分视频/图文时（如小红书 `/explore/{id}`），扩展依据页面注入状态判定内容形态并路由到正确的保存流程。
- **弹窗与类型适配**：`Platform` 类型新增 `xiaohongshu`；`VideoSaveView` 平台标签新增「小红书」。
- **优雅降级**：平台状态不可用/需登录时给出清晰错误；图文提取器无法解析时回退到通用抽取。

## Impact
- **Affected specs**: `capture` —— 新增扩展侧平台专用视频/图文抓取与形态路由能力
- **Affected code**:
  - `extension/src/content/video-extractors/base.ts`（`Platform` 增加 `xiaohongshu`）
  - `extension/src/content/video-extractors/douyin.ts`（重写）、新增 `xiaohongshu.ts`、`video-extractors/index.ts`（注册）
  - 新增 `extension/src/content/post-extractors/`（`base.ts` / `index.ts` / `douyin-note.ts` / `xiaohongshu-note.ts`）
  - `extension/src/content/index.ts`（`EXTRACT_CONTENT` 先试图文提取器）
  - `extension/src/popup/components/VideoSaveView.tsx`（平台标签）
  - 无数据库/后端 API 变更（复用现有 `/api/extension/save`、`/api/extension/save-video`、`video-upload-cred`）
