// 小红书图文笔记提取器。
//
// 小红书笔记 URL（/explore/{id}、/discovery/item/{id}）不区分视频/图文，
// 读 __INITIAL_STATE__ 判定：非视频（有图片列表）即图文。解析统一在 platform-state。

import { IPostExtractor, ExtractedContent, PostExtractionError } from './base';
import { buildImageTextHtml, makeExcerpt } from './helpers';
import { getXhsNote, isXhsVideo, pickXhsImages, type XhsNote } from '../platform-state';

const POLL_TIMEOUT_MS = 3000;
const POLL_INTERVAL_MS = 100;
const XHS_NOTE_URL = /xiaohongshu\.com\/(?:explore|discovery\/item)\//;

async function waitForNote(): Promise<XhsNote | null> {
  const start = Date.now();
  let note = getXhsNote();
  while (!note && Date.now() - start < POLL_TIMEOUT_MS) {
    await new Promise((r) => setTimeout(r, POLL_INTERVAL_MS));
    note = getXhsNote();
  }
  return note;
}

export class XiaohongshuNoteExtractor implements IPostExtractor {
  platform = 'xiaohongshu' as const;

  matches(url: string, doc: Document): boolean {
    if (!XHS_NOTE_URL.test(url)) return false;
    const note = getXhsNote(url, doc);
    // 状态未就绪时也接管（extract 再轮询）；就绪且为视频则让视频提取器处理
    return note ? !isXhsVideo(note) : true;
  }

  async extract(): Promise<ExtractedContent> {
    const url = window.location.href;
    const note = await waitForNote();

    const images = note ? pickXhsImages(note) : [];
    const caption = note?.desc?.trim() || '';
    const noteTitle = note?.title?.trim() || '';

    if (images.length === 0 && !caption && !noteTitle) {
      throw new PostExtractionError(this.platform, '未能从页面状态解析到图文内容');
    }

    const title =
      noteTitle ||
      caption.split('\n')[0]?.trim().slice(0, 80) ||
      document.title ||
      '小红书图文';

    // 正文：标题若与首行不同，作为首段并入
    const body =
      noteTitle && !caption.startsWith(noteTitle) ? `${noteTitle}\n${caption}` : caption;

    return {
      url,
      title,
      excerpt: makeExcerpt(caption || noteTitle),
      contentHtml: buildImageTextHtml(body, images),
      contentText: body,
      coverImageUrl: images[0] || null,
      author: note?.user?.nickname?.trim() || null,
      siteName: '小红书',
      publishedAt: typeof note?.time === 'number' ? new Date(note.time).toISOString() : null,
      contentType: 'article',
    };
  }
}
