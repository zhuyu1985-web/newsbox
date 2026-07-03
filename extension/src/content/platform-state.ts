// 集中解析抖音 / 小红书页面注入状态，供视频提取器与图文提取器共用。
//
// 这两个平台是反爬 SPA：真实播放地址、图片列表、正文都在页面注入的 JSON 里，
// 而 DOM `<video>.src` 是 blob:（MSE），服务端无法据此下载。
//
// 注入 JSON 的字段路径会随平台版本、登录态、AB 分桶漂移。把所有平台相关的
// 字段路径集中在本文件，便于按真实页面样本快速修正，不污染各提取器主逻辑。

// ===================== 抖音 =====================

export interface DouyinAweme {
  aweme_id?: string;
  desc?: string;
  video?: {
    play_addr?: { url_list?: string[]; uri?: string };
    cover?: { url_list?: string[] };
    origin_cover?: { url_list?: string[] };
    duration?: number; // 毫秒
  };
  // 图文稿件：images 非空
  images?: Array<{ url_list?: string[] }> | null;
  author?: { nickname?: string; sec_uid?: string };
  create_time?: number; // 秒
}

function readRouterData(): unknown {
  return (window as unknown as { _ROUTER_DATA_?: unknown })._ROUTER_DATA_ ?? null;
}

function readRenderData(doc: Document): unknown {
  const el = doc.getElementById('RENDER_DATA');
  if (!el?.textContent) return null;
  try {
    // 老页面把 JSON 做了 encodeURIComponent
    return JSON.parse(decodeURIComponent(el.textContent));
  } catch {
    return null;
  }
}

/** 从 _ROUTER_DATA_（新）或 RENDER_DATA（老）里取出当前作品的 aweme 详情。 */
export function getDouyinAweme(doc: Document = document): DouyinAweme | null {
  // 1) _ROUTER_DATA_.loaderData[<动态 key>].videoInfoRes.item_list[0]
  const rd = readRouterData() as { loaderData?: Record<string, unknown> } | null;
  const loaderData = rd?.loaderData;
  if (loaderData && typeof loaderData === 'object') {
    for (const v of Object.values(loaderData)) {
      const item = (v as { videoInfoRes?: { item_list?: unknown[] } })
        ?.videoInfoRes?.item_list?.[0];
      if (item) return item as DouyinAweme;
    }
  }

  // 2) RENDER_DATA（老页面）——在各 key 下找 item_list / detail / videoDetail
  const render = readRenderData(doc) as Record<string, unknown> | null;
  if (render && typeof render === 'object') {
    for (const v of Object.values(render)) {
      const holder = v as {
        videoInfoRes?: { item_list?: unknown[] };
        aweme?: { detail?: unknown };
        videoDetail?: unknown;
      };
      const item =
        holder?.videoInfoRes?.item_list?.[0] ??
        holder?.aweme?.detail ??
        holder?.videoDetail;
      if (item) return item as DouyinAweme;
    }
  }

  return null;
}

/** 抖音是否图文稿件：images 非空数组。 */
export function isDouyinImagePost(aweme: DouyinAweme): boolean {
  return Array.isArray(aweme.images) && aweme.images.length > 0;
}

/** 取抖音图文的图片直链列表。 */
export function pickDouyinImages(aweme: DouyinAweme): string[] {
  const urls: string[] = [];
  for (const img of aweme.images ?? []) {
    const u = img?.url_list?.find(Boolean);
    if (u) urls.push(normalizeUrl(u));
  }
  return urls;
}

/** 取抖音视频直链（取 url_list 最后一个，通常清晰度/可用性更好）。 */
export function pickDouyinVideoUrl(aweme: DouyinAweme): string | undefined {
  const list = aweme.video?.play_addr?.url_list?.filter(Boolean) ?? [];
  const u = list[list.length - 1] ?? list[0];
  return u ? normalizeUrl(u) : undefined;
}

export function pickDouyinCover(aweme: DouyinAweme): string | undefined {
  const u =
    aweme.video?.cover?.url_list?.find(Boolean) ??
    aweme.video?.origin_cover?.url_list?.find(Boolean);
  return u ? normalizeUrl(u) : undefined;
}

// ===================== 小红书 =====================

export interface XhsNote {
  type?: 'video' | 'normal' | string;
  title?: string;
  desc?: string;
  imageList?: Array<{
    urlDefault?: string;
    urlPre?: string;
    url?: string;
    infoList?: Array<{ name?: string; url?: string }>;
  }>;
  video?: {
    media?: {
      stream?: Record<string, Array<{ masterUrl?: string; backupUrls?: string[] }>>;
    };
  };
  user?: { nickname?: string; userId?: string };
  time?: number; // 毫秒
}

function noteIdFromUrl(url: string): string | null {
  return /\/(?:explore|discovery\/item)\/([0-9a-zA-Z]+)/.exec(url)?.[1] ?? null;
}

// 小红书部分字段可能被 mobx 包成 { value }，做一次解包
function unwrap(v: unknown): unknown {
  if (v && typeof v === 'object' && 'value' in (v as Record<string, unknown>)) {
    return (v as { value: unknown }).value;
  }
  return v;
}

/** 从 __INITIAL_STATE__ 取出当前笔记详情。 */
export function getXhsNote(
  url: string = window.location.href,
  _doc: Document = document,
): XhsNote | null {
  const state = (window as unknown as { __INITIAL_STATE__?: unknown }).__INITIAL_STATE__;
  const noteRoot = (state as { note?: Record<string, unknown> } | null)?.note;
  if (!noteRoot) return null;

  const map = noteRoot.noteDetailMap as Record<string, { note?: unknown }> | undefined;
  if (!map || typeof map !== 'object') return null;

  const id =
    noteIdFromUrl(url) ??
    (unwrap(noteRoot.firstNoteId) as string | undefined) ??
    (unwrap(noteRoot.currentNoteId) as string | undefined);

  const entry = (id && map[id]) || Object.values(map)[0];
  const note = entry?.note;
  return note ? (note as XhsNote) : null;
}

/** 小红书是否视频笔记。 */
export function isXhsVideo(note: XhsNote): boolean {
  if (note.type === 'video') return true;
  // 兜底：type 缺失时看是否有可解析的视频流
  return !!pickXhsVideoUrl(note);
}

/** 取小红书视频直链（h264 优先，其次 h265/av1；master 优先 backup）。 */
export function pickXhsVideoUrl(note: XhsNote): string | undefined {
  const stream = note.video?.media?.stream;
  if (!stream) return undefined;
  for (const codec of ['h264', 'h265', 'av1']) {
    const first = stream[codec]?.[0];
    if (first?.masterUrl) return normalizeUrl(first.masterUrl);
    const backup = first?.backupUrls?.find(Boolean);
    if (backup) return normalizeUrl(backup);
  }
  return undefined;
}

/** 取小红书图文的图片直链列表。 */
export function pickXhsImages(note: XhsNote): string[] {
  const urls: string[] = [];
  for (const img of note.imageList ?? []) {
    const u =
      img.urlDefault ||
      img.url ||
      img.infoList?.[img.infoList.length - 1]?.url ||
      img.infoList?.[0]?.url ||
      img.urlPre;
    if (u) urls.push(normalizeUrl(u));
  }
  return urls;
}

// ===================== 共用 =====================

export function normalizeUrl(u: string): string {
  if (u.startsWith('//')) return 'https:' + u;
  return u;
}
