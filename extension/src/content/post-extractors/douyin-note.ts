// 抖音图文（图文稿件）提取器。
//
// 抖音图文一般在 www.douyin.com/note/{id}（偶有 /video/{id} 下的图文）。
// 图片列表与文案在注入状态里，DOM 抽取不到，统一由 platform-state 解析。

import { IPostExtractor, ExtractedContent, PostExtractionError } from './base';
import { buildImageTextHtml, makeExcerpt } from './helpers';
import {
  getDouyinAweme,
  isDouyinImagePost,
  pickDouyinImages,
  pickDouyinCover,
  type DouyinAweme,
} from '../platform-state';

const POLL_TIMEOUT_MS = 3000;
const POLL_INTERVAL_MS = 100;

async function waitForImagePost(): Promise<DouyinAweme | null> {
  const start = Date.now();
  let aweme = getDouyinAweme();
  while ((!aweme || !isDouyinImagePost(aweme)) && Date.now() - start < POLL_TIMEOUT_MS) {
    await new Promise((r) => setTimeout(r, POLL_INTERVAL_MS));
    aweme = getDouyinAweme();
  }
  return aweme;
}

export class DouyinNoteExtractor implements IPostExtractor {
  platform = 'douyin' as const;

  matches(url: string, doc: Document): boolean {
    if (!/douyin\.com\/(note|video)\//.test(url)) return false;
    const aweme = getDouyinAweme(doc);
    if (aweme) return isDouyinImagePost(aweme);
    // 状态未就绪：/note/ 默认按图文尝试（extract 会再轮询）；/video/ 不接管
    return /douyin\.com\/note\//.test(url);
  }

  async extract(): Promise<ExtractedContent> {
    const url = window.location.href;
    const aweme = await waitForImagePost();

    const images = aweme ? pickDouyinImages(aweme) : [];
    const caption = aweme?.desc?.trim() || '';

    if (images.length === 0 && !caption) {
      throw new PostExtractionError(this.platform, '未能从页面状态解析到图文内容');
    }

    const title =
      caption.split('\n')[0]?.trim().slice(0, 80) ||
      document.title ||
      '抖音图文';

    return {
      url,
      title,
      excerpt: makeExcerpt(caption),
      contentHtml: buildImageTextHtml(caption, images),
      contentText: caption,
      coverImageUrl: images[0] || (aweme ? pickDouyinCover(aweme) : undefined) || null,
      author: aweme?.author?.nickname?.trim() || null,
      siteName: '抖音',
      publishedAt:
        typeof aweme?.create_time === 'number'
          ? new Date(aweme.create_time * 1000).toISOString()
          : null,
      contentType: 'article',
    };
  }
}
