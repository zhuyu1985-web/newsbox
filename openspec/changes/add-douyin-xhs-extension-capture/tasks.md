## 1. 类型与注册表基座
- [x] 1.1 `video-extractors/base.ts`：`Platform` 联合类型新增 `'xiaohongshu'`
- [x] 1.2 新增 `content/post-extractors/base.ts`：定义 `IPostExtractor { platform; matches(url, doc); extract(): Promise<ExtractedContent> }` 与 `PostExtractionError`（复用 `ExtractedContent` 类型）
- [x] 1.3 新增 `content/post-extractors/index.ts`：`REGISTRY` + `findPostExtractor(url, doc)` + `extractPost(url, doc)`
- [x] 1.4 新增 `content/platform-state.ts`：集中解析抖音（`_ROUTER_DATA_`/`RENDER_DATA`）与小红书（`__INITIAL_STATE__`）注入状态，供视频/图文提取器共用

## 2. 视频提取器
- [x] 2.1 重写 `video-extractors/douyin.ts`：读注入状态解析 `play_addr` 真实地址 + 元数据；匹配 `/video/` 及含视频的 `/note/`；图文让位给图文提取器；带 `Referer` 头；`browser` 策略
- [x] 2.2 新增 `video-extractors/xiaohongshu.ts`：读 `__INITIAL_STATE__` 判定 `note.type==='video'` 并取视频流；`matches()` 仅在视频笔记时 true
- [x] 2.3 `video-extractors/index.ts`：注册 `XiaohongshuExtractor`

## 3. 图文提取器
- [x] 3.1 新增 `post-extractors/douyin-note.ts`：抖音图文 → 文案 + 全部图片（no-referrer）组装 `content_html`，`contentType: 'article'`
- [x] 3.2 新增 `post-extractors/xiaohongshu-note.ts`：小红书图文笔记 → 同上；`matches()` 仅在非视频笔记时 true
- [x] 3.3 `post-extractors/index.ts`：注册两个图文提取器
- [x] 3.4 新增 `post-extractors/helpers.ts`：`buildImageTextHtml` / `makeExcerpt`（图片一律 `referrerpolicy="no-referrer"`）

## 4. 内容脚本路由
- [x] 4.1 `content/index.ts`：`EXTRACT_CONTENT` 改为异步，先 `await extractPost()`，命中返回，否则回退 `extractPageContent()`
- [x] 4.2 `CHECK_VIDEO_PLATFORM` 依据注入状态判定形态（视频/图文互斥路由）

## 5. 弹窗、标签与权限
- [x] 5.1 `VideoSaveView.tsx`：`platformLabels` 新增 `xiaohongshu: '小红书'`
- [x] 5.2 图文命中走 `SaveView`（文章路径），复用其封面/标题/作者预览
- [x] 5.3 `manifests/{chrome,firefox,safari}.json` + 根 `manifest.json`：`host_permissions` 增加 `*.douyinvod.com` / `*.xhscdn.com`（视频下载需 SW 主机权限 + DNR Referer）

## 6. 构建与验证（真实页面）
- [x] 6.1 `cd extension && npm run build` 通过（`tsc` 无类型错误）
- [ ] 6.2 抖音视频页：验证解析到非 `blob:` 地址、可保存、后台处理正常
- [ ] 6.3 抖音图文页：验证文案 + 全部图片入库、图片可加载（no-referrer）
- [ ] 6.4 小红书视频笔记：验证路由到视频流程并可保存
- [ ] 6.5 小红书图文笔记：验证路由到文章流程、图文完整入库
- [ ] 6.6 降级路径：状态不可用/需登录时错误可读；图文解析失败回退通用抽取
- [ ] 6.7 依据真实注入状态结构修正字段路径与下载策略（server/browser）

## 7. 收尾
- [x] 7.1 `openspec validate add-douyin-xhs-extension-capture --strict` 通过
- [ ] 7.2 视需要更新 `extension/.env.example` 或 README 说明支持的平台
