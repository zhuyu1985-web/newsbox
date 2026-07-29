// lib/services/content-capture.ts
// 从 URL 抓取并解析出结构化内容（不涉及数据库 / 认证）。
// 由 `/api/capture` 路由与 MCP `save_url` 工具共享。
// 策略优先级：平台专用爬虫 → Jina Reader → 基础 fetch + cheerio。
import * as cheerio from "cheerio";
import { sanitizeHtmlContent, formatNewsContent } from "@/lib/services/html-sanitizer";
import { extractWithJinaReader } from "@/lib/services/jina-reader";
import {
  crawlPlatformContent,
  isSupportedPlatform,
  detectPlatform,
} from "@/lib/services/platform-crawlers";

export interface CapturedContent {
  title: string | null;
  excerpt: string | null;
  coverImageUrl: string | null;
  siteName: string | null;
  contentText: string | null;
  contentHtml: string | null;
  author: string | null;
  publishedAt: string | null;
  /** 视频平台的可嵌入地址（无则 null） */
  mediaUrl: string | null;
  contentType: "article" | "video" | "audio";
}

/**
 * 抓取 URL 内容并归一化。失败时抛出错误（由调用方决定如何处理）。
 * 注意：即使抓取失败，视频类 URL 只要能生成 embed 也会返回带 mediaUrl 的结果。
 */
export async function captureContent(url: string): Promise<CapturedContent> {
  // 规范化 URL
  let targetUrl = url;
  if (!url.startsWith("http://") && !url.startsWith("https://")) {
    targetUrl = `https://${url}`;
  }

  let mediaUrl: string | null = null;
  let detectedContentType: "article" | "video" | "audio" = "article";
  const urlObj = new URL(targetUrl);

  // ——— 视频平台识别 + embed 生成 ———
  if (urlObj.hostname.includes("bilibili.com")) {
    detectedContentType = "video";
    const bvMatch = targetUrl.match(/BV[\w]+/);
    const avMatch = targetUrl.match(/av(\d+)/);
    if (bvMatch) {
      mediaUrl = `https://player.bilibili.com/player.html?bvid=${bvMatch[0]}&high_quality=1`;
    } else if (avMatch) {
      mediaUrl = `https://player.bilibili.com/player.html?aid=${avMatch[1]}&high_quality=1`;
    }
  } else if (
    urlObj.hostname.includes("youtube.com") ||
    urlObj.hostname.includes("youtu.be")
  ) {
    detectedContentType = "video";
    let videoId: string | null = null;
    if (urlObj.hostname.includes("youtu.be")) {
      videoId = urlObj.pathname.slice(1);
    } else {
      videoId = urlObj.searchParams.get("v");
    }
    if (videoId) {
      mediaUrl = `https://www.youtube.com/embed/${videoId}`;
    }
  } else if (
    urlObj.hostname.includes("douyin.com") ||
    urlObj.hostname.includes("iesdouyin.com")
  ) {
    detectedContentType = "video";
    mediaUrl = targetUrl;
  } else if (
    urlObj.hostname.includes("kuaishou.com") ||
    urlObj.hostname.includes("kuaishouapp.com")
  ) {
    detectedContentType = "video";
    mediaUrl = targetUrl;
  }

  const headers: HeadersInit = {
    "User-Agent":
      "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
    Accept:
      "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,image/apng,*/*;q=0.8",
    "Accept-Language": "zh-CN,zh;q=0.9,en;q=0.8",
  };
  if (urlObj.hostname.includes("bilibili.com")) {
    headers["Referer"] = "https://www.bilibili.com/";
  }

  let html = "";
  let title: string | null = null;
  let excerpt: string | null = null;
  let coverImageUrl: string | null = null;
  let siteName: string | null = null;
  let contentText = "";
  let contentHtml = "";
  let author: string | null = null;
  let publishedAt: string | null = null;

  // ——— 文章：按优先级选择爬虫策略 ———
  if (detectedContentType === "article") {
    const platform = detectPlatform(targetUrl);
    const isPlatformSupported = isSupportedPlatform(targetUrl);

    if (isPlatformSupported) {
      // 策略1：平台专用爬虫（腾讯新闻 / 微信公众号 / 今日头条）
      try {
        const response = await fetch(targetUrl, {
          headers,
          signal: AbortSignal.timeout(15000),
        });
        if (!response.ok) throw new Error(`HTTP error! status: ${response.status}`);
        html = await response.text();

        const platformResult = crawlPlatformContent(targetUrl, html);
        if (platformResult) {
          title = platformResult.title;
          excerpt = platformResult.description || null;
          contentHtml = sanitizeHtmlContent(platformResult.contentHtml);
          contentText = platformResult.contentText.substring(0, 5000);
          siteName = platformResult.siteName;
          author = platformResult.author || null;
          publishedAt = platformResult.publishedAt || null;
          coverImageUrl = platformResult.coverImageUrl || null;
        } else {
          throw new Error("Platform crawler returned null");
        }
      } catch (platformError) {
        console.error(
          `[capture] platform crawler (${platform}) failed, falling back to Jina Reader:`,
          platformError
        );
        // 回退到 Jina Reader
        try {
          const jinaResult = await extractWithJinaReader(targetUrl);
          title = jinaResult.title || null;
          excerpt = jinaResult.description
            ? jinaResult.description.substring(0, 200)
            : null;
          siteName = jinaResult.siteName || urlObj.hostname;
          author = jinaResult.author || null;
          publishedAt = jinaResult.publishedTime || null;
          if (jinaResult.content) {
            contentHtml = formatNewsContent(jinaResult.content);
            const $clean = cheerio.load(contentHtml);
            contentText = $clean.root().text().replace(/\s+/g, " ").trim().substring(0, 5000);
            if (!excerpt && contentText) excerpt = contentText.substring(0, 200);
          }
        } catch (jinaError) {
          console.error("[capture] Jina Reader fallback also failed, using basic scraper:", jinaError);
          // html 已 fetch，继续走后续基础解析
        }
      }
    } else {
      // 策略2：非平台网站，直接 Jina Reader
      try {
        const jinaResult = await extractWithJinaReader(targetUrl);
        title = jinaResult.title || null;
        excerpt = jinaResult.description
          ? jinaResult.description.substring(0, 200)
          : null;
        siteName = jinaResult.siteName || urlObj.hostname;
        author = jinaResult.author || null;
        publishedAt = jinaResult.publishedTime || null;
        if (jinaResult.content) {
          contentHtml = formatNewsContent(jinaResult.content);
          const $clean = cheerio.load(contentHtml);
          contentText = $clean.root().text().replace(/\s+/g, " ").trim().substring(0, 5000);
          if (!excerpt && contentText) excerpt = contentText.substring(0, 200);
        }
      } catch (jinaError) {
        console.error("[capture] Jina Reader failed, falling back to basic scraper:", jinaError);
        // 回退到基础爬虫
        const response = await fetch(targetUrl, {
          headers,
          signal: AbortSignal.timeout(15000),
        });
        if (!response.ok) throw new Error(`HTTP error! status: ${response.status}`);
        html = await response.text();
      }
    }
  }

  // ——— 视频平台或前面未拿到内容：抓 HTML 兜底 ———
  if (detectedContentType === "video" || !contentHtml) {
    try {
      const response = await fetch(targetUrl, {
        headers,
        signal: AbortSignal.timeout(15000),
      });
      if (!response.ok) {
        if (!mediaUrl) throw new Error(`HTTP error! status: ${response.status}`);
      } else {
        html = await response.text();
      }
    } catch (fetchError) {
      console.error("[capture] HTML fetch error:", fetchError);
      if (!mediaUrl) throw fetchError;
    }
  }

  // ——— cheerio 解析元数据 + 清洗正文 ———
  if (html) {
    const $ = cheerio.load(html);
    title =
      $("title").text().trim() ||
      $('meta[property="og:title"]').attr("content") ||
      $('meta[name="title"]').attr("content") ||
      title ||
      null;

    if (title && urlObj.hostname.includes("bilibili.com")) {
      title = title.replace(/\s*[-_]\s*(哔哩哔哩|bilibili).*$/i, "").trim();
    }

    excerpt =
      $('meta[property="og:description"]').attr("content") ||
      $('meta[name="description"]').attr("content") ||
      excerpt ||
      null;

    coverImageUrl =
      $('meta[property="og:image"]').attr("content") ||
      $('meta[name="twitter:image"]').attr("content") ||
      coverImageUrl ||
      null;

    siteName =
      $('meta[property="og:site_name"]').attr("content") ||
      $('meta[name="application-name"]').attr("content") ||
      siteName ||
      null;

    contentHtml = sanitizeHtmlContent(html);
    const $clean = cheerio.load(contentHtml);
    contentText = $clean.root().text().replace(/\s+/g, " ").trim().substring(0, 5000);
    if (!excerpt && contentText) excerpt = contentText.substring(0, 200);
  }

  // ——— 默认值 ———
  if (!siteName) {
    if (urlObj.hostname.includes("bilibili.com")) siteName = "哔哩哔哩";
    else if (urlObj.hostname.includes("douyin.com")) siteName = "抖音";
    else if (urlObj.hostname.includes("youtube.com")) siteName = "YouTube";
    else siteName = urlObj.hostname;
  }
  if (!title) title = urlObj.hostname;

  const isVideo = !!mediaUrl || detectedContentType === "video";

  return {
    title,
    excerpt: excerpt || null,
    coverImageUrl,
    siteName,
    contentText: contentText || null,
    contentHtml: contentHtml || null,
    author: author || null,
    publishedAt: publishedAt || null,
    mediaUrl: isVideo ? mediaUrl || targetUrl : null,
    contentType: isVideo ? "video" : "article",
  };
}
