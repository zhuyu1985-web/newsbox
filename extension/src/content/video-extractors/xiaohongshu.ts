// 小红书视频提取器
//
// 小红书笔记（/explore/{id} 或 /discovery/item/{id}）URL 不区分视频/图文，
// 需读页面注入状态 window.__INITIAL_STATE__ 判定 note.type，并取视频流地址。
// 解析逻辑统一在 content/platform-state.ts。注入状态异步填充，先短时轮询。

import { IVideoExtractor, VideoCapture, VideoExtractionError } from './base';
import { getXhsNote, isXhsVideo, pickXhsVideoUrl, type XhsNote } from '../platform-state';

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

export class XiaohongshuExtractor implements IVideoExtractor {
  platform = 'xiaohongshu' as const;

  matches(url: string, doc: Document): boolean {
    if (!XHS_NOTE_URL.test(url)) return false;
    const note = getXhsNote(url, doc);
    return note ? isXhsVideo(note) : false;
  }

  async extract(): Promise<VideoCapture> {
    const url = window.location.href;
    const note = await waitForNote();

    const videoUrl = note ? pickXhsVideoUrl(note) : undefined;
    if (!videoUrl) {
      throw new VideoExtractionError(
        this.platform,
        '未能从页面状态解析到视频地址。可能页面尚未加载完成，或该笔记为图文/需登录后重试。',
      );
    }

    const title =
      note?.title?.trim() ||
      note?.desc?.trim()?.slice(0, 80) ||
      document.querySelector('h1')?.textContent?.trim() ||
      document.title ||
      '小红书视频';

    const authorName = note?.user?.nickname?.trim() || undefined;
    const publishedAt =
      typeof note?.time === 'number' ? new Date(note.time).toISOString() : undefined;

    return {
      platform: this.platform,
      sourceUrl: url,
      videoUrl,
      videoHeaders: { Referer: 'https://www.xiaohongshu.com/' },
      // 小红书视频 CDN 有防盗链，走浏览器上传携带 referer
      recommendedStrategy: 'browser',
      meta: { title, authorName, publishedAt },
    };
  }
}
