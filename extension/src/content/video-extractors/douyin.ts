// 抖音视频提取器
//
// 抖音 DOM `<video>.src` 是 blob:（MSE），服务端无法据此下载。
// 真实播放地址在页面注入状态里（_ROUTER_DATA_ 新 / RENDER_DATA 老），
// 由 content/platform-state.ts 统一解析。注入状态是异步填充的，先短时轮询等待。

import { IVideoExtractor, VideoCapture, VideoExtractionError } from './base';
import {
  getDouyinAweme,
  isDouyinImagePost,
  pickDouyinVideoUrl,
  pickDouyinCover,
  type DouyinAweme,
} from '../platform-state';

const POLL_TIMEOUT_MS = 3000;
const POLL_INTERVAL_MS = 100;

async function waitForAweme(): Promise<DouyinAweme | null> {
  const start = Date.now();
  let aweme = getDouyinAweme();
  while (!aweme && Date.now() - start < POLL_TIMEOUT_MS) {
    await new Promise((r) => setTimeout(r, POLL_INTERVAL_MS));
    aweme = getDouyinAweme();
  }
  return aweme;
}

export class DouyinExtractor implements IVideoExtractor {
  platform = 'douyin' as const;

  matches(url: string, doc: Document): boolean {
    if (!/douyin\.com\/(video|note)\//.test(url)) return false;
    const aweme = getDouyinAweme(doc);
    // 图文稿件（含 /video/ 下的图文）交给图文提取器
    if (aweme && isDouyinImagePost(aweme)) return false;
    // /video/ 默认视频（状态未就绪时也按视频处理）
    if (/douyin\.com\/video\//.test(url)) return true;
    // /note/ 仅在确有视频源时归为视频
    return !!(aweme && pickDouyinVideoUrl(aweme));
  }

  async extract(): Promise<VideoCapture> {
    const url = window.location.href;
    const aweme = await waitForAweme();

    const videoUrl = aweme ? pickDouyinVideoUrl(aweme) : undefined;
    if (!videoUrl) {
      throw new VideoExtractionError(
        this.platform,
        '未能从页面状态解析到视频地址。可能页面尚未加载完成，或该作品为图文/需登录后重试。',
      );
    }

    const title =
      aweme?.desc?.trim() ||
      document.querySelector('h1')?.textContent?.trim() ||
      document.title ||
      '抖音视频';

    const authorName = aweme?.author?.nickname?.trim() || undefined;
    const coverUrl = aweme ? pickDouyinCover(aweme) : undefined;
    const durationSec =
      typeof aweme?.video?.duration === 'number'
        ? Math.round(aweme.video.duration / 1000)
        : undefined;
    const publishedAt =
      typeof aweme?.create_time === 'number'
        ? new Date(aweme.create_time * 1000).toISOString()
        : undefined;

    return {
      platform: this.platform,
      sourceUrl: url,
      videoUrl,
      videoHeaders: { Referer: 'https://www.douyin.com/' },
      // 抖音 CDN 有 Referer 防盗链，走浏览器上传可携带 referer/cookie
      recommendedStrategy: 'browser',
      meta: { title, authorName, coverUrl, durationSec, publishedAt },
    };
  }
}
