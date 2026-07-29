// lib/workers/video-pipeline/step-download.ts
import { getStorageProvider, buildStorageKey } from '@/lib/storage';
import { createServiceClient } from '@/lib/supabase/server-service';
import { markStep, isStale } from './db';
import type { VideoJob } from './types';

const STALENESS_MS = 30 * 60_000;

// B 路径自愈阈值：插件已把媒体直传 COS，但收尾回调 /api/extension/video-upload-done
// 丢失（网页关闭 / 网络抖动无重试 / cred→done 之间 session 过期 401）时，download 会永久
// 卡在 in_progress。留一段窗口避开正在进行的上传，之后服务端用 HEAD 校验 COS 对象存在即补收尾。
const BROWSER_SELFHEAL_MS = 5 * 60_000;

export async function runDownloadStep(job: VideoJob): Promise<void> {
  // Skip terminal or deferred statuses
  if (
    job.download_status === 'done' ||
    job.download_status === 'failed' ||
    job.download_status === 'need_browser_fallback'
  ) {
    return;
  }

  // B 路径：由插件下载 + 直传 COS，服务端不主动拉流。
  // 但插件的收尾回调可能丢失 → 对 stale 的未完成 job 做自愈补收尾（详见 selfHealBrowserDownload）。
  if (job.download_strategy === 'browser') {
    if (isStale(job.updated_at, BROWSER_SELFHEAL_MS)) {
      await selfHealBrowserDownload(job);
    }
    return;
  }

  // Another worker is already processing and it's not stale — skip
  if (job.download_status === 'in_progress' && !isStale(job.updated_at, STALENESS_MS)) {
    return;
  }

  await markStep(job.id, 'download', 'in_progress');

  try {
    const res = await fetch(job.source_video_url, {
      headers: job.request_headers ?? {},
    });

    if (res.status === 403) {
      // 反盗链或 IP 拦截 — 降级给插件处理，不计 retry
      await markStep(job.id, 'download', 'need_browser_fallback', {
        download_error: `HTTP 403 (likely anti-hotlink) — needs browser fallback`,
      });
      return;
    }

    if (!res.ok) {
      throw new Error(`HTTP ${res.status} ${res.statusText}`);
    }

    const buf = Buffer.from(await res.arrayBuffer());
    const contentType = res.headers.get('content-type') ?? 'video/mp4';
    const ext = guessExt(contentType, job.source_video_url);
    const key = buildStorageKey({ userId: job.user_id, kind: 'videos', ext });

    const result = await getStorageProvider().upload({ key, body: buf, contentType });

    await markStep(job.id, 'download', 'done', {
      cos_key: result.key,
      cos_url: result.url,
      size_bytes: result.size,
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    await markStep(job.id, 'download', 'failed', { download_error: msg }, { incrementRetry: true });
  }
}

/**
 * B 路径自愈：插件把媒体（DASH 场景含视频轨 + 音频轨）直传 COS 后，本应回调
 * /api/extension/video-upload-done 把 download 标 done 并写 cos_url。该回调一旦丢失，
 * job 永久卡 in_progress 而文件其实已在 COS。这里做服务端补收尾，逻辑与 video-upload-done 对齐：
 *   - cos_key 缺失（连凭证都没签发）→ 无从自愈，交给用户重试
 *   - 视频对象不存在 → 插件确实没传成功，不硬失败（保留 in_progress，等重试 / 用户手动降级）
 *   - DASH 双轨：audio_cos_key 声明了却缺对象 → 合流会出无声视频，不收尾
 *   - 视频（+音频）都在 → 写 cos_url / audio_cos_url，标 download done，同步 notes.media_url
 * 收尾后 worker 下一 tick 自然推进 probe → transcode(remux + AudioMix) → audio → frame → visual。
 */
async function selfHealBrowserDownload(job: VideoJob): Promise<void> {
  if (!job.cos_key) return;

  const storage = getStorageProvider();

  const videoExists = await storage.exists(job.cos_key).catch(() => false);
  if (!videoExists) return;

  if (job.audio_cos_key) {
    const audioExists = await storage.exists(job.audio_cos_key).catch(() => false);
    if (!audioExists) return;
  }

  const cosUrl = storage.getPublicUrl(job.cos_key);
  const extra: Record<string, unknown> = { cos_url: cosUrl };
  if (job.audio_cos_key) {
    extra.audio_cos_url = storage.getPublicUrl(job.audio_cos_key);
  }

  await markStep(job.id, 'download', 'done', extra);

  // 与 video-upload-done 一致：同步 notes.media_url（player 仍走 transcoded > cos > media 优先级）
  const supabase = createServiceClient();
  await supabase.from('notes').update({ media_url: cosUrl }).eq('id', job.note_id);

  console.log(`[video-worker] self-healed browser download (job=${job.id}, note=${job.note_id})`);
}

/**
 * Guess file extension from Content-Type header, falling back to URL path.
 */
function guessExt(contentType: string, url: string): string {
  const lower = contentType.toLowerCase();
  if (lower.includes('mp4')) return 'mp4';
  if (lower.includes('webm')) return 'webm';
  if (lower.includes('quicktime')) return 'mov';
  if (lower.includes('mpegurl')) return 'm3u8';
  if (lower.includes('ogg')) return 'ogg';
  if (lower.includes('avi')) return 'avi';
  // URL fallback: strip query string, take last extension
  const urlPath = url.split('?')[0];
  const urlExt = urlPath.split('.').pop()?.toLowerCase();
  if (urlExt && urlExt.length >= 2 && urlExt.length <= 5) return urlExt;
  return 'mp4';
}
