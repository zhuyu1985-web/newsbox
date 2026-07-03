// 图文（image-text / 图文稿件）提取器注册表基座。
//
// 与 video-extractors/ 并列：视频走视频保存流程（save-video / upload-cred），
// 图文走文章保存流程（saveNote），产出复用通用的 ExtractedContent 结构。

import type { ExtractedContent } from '../extractor';

export type PostPlatform = 'douyin' | 'xiaohongshu';

export interface IPostExtractor {
  platform: PostPlatform;
  /** 命中当前页面即返回 true。可读注入状态判定内容形态（视频 vs 图文）。 */
  matches(url: string, doc: Document): boolean;
  /** 解析为文章型 ExtractedContent（contentType: 'article'，正文含全部图片）。 */
  extract(): Promise<ExtractedContent>;
}

export class PostExtractionError extends Error {
  constructor(public readonly platform: PostPlatform, message: string) {
    super(`[${platform}] ${message}`);
  }
}

export type { ExtractedContent };
