// app/api/mcp/route.ts
// NewsBox 的标准 MCP（Model Context Protocol）Server —— Streamable HTTP 传输。
// 端点：<origin>/api/mcp （basePath "/api" 派生）。
// 认证：Authorization: Bearer nbx_<PAT>（见 lib/auth/access-token.ts）。
// 设计：每个工具从 authInfo 取 userId → 用 service-role 客户端 + 显式 user_id 过滤，
//       复用 lib/services/* 的共享业务函数（与网页/扩展同源，无逻辑重复）。
import { createMcpHandler, withMcpAuth } from "mcp-handler";
import { z } from "zod";
import { resolveTokenToUser } from "@/lib/auth/access-token";
import { createServiceClient } from "@/lib/supabase/server-service";
import { captureContent } from "@/lib/services/content-capture";
import { upsertNote, attachTags } from "@/lib/services/notes-write";
import { listNotes, getNote } from "@/lib/services/notes-query";
import { searchEvidence } from "@/lib/services/knowledge-search";
import { listTags, createTag } from "@/lib/services/tags-write";
import { createHighlight } from "@/lib/services/highlights-write";
import { exportNote, type ExportFormat } from "@/lib/services/note-export";
import { generateFlashRead, generateDeepAnalysis, chatWithAI } from "@/lib/services/openai";
import { askVideoQuestion } from "@/lib/ai-analysis/qa-service";
import { getMembershipStatus } from "@/lib/services/membership";
import { ServiceError } from "@/lib/services/errors";

// 注：cacheComponents 下不能声明 runtime；Route Handler 默认即 Node.js 运行时（crypto/service 客户端可用）。
export const maxDuration = 120;

// ——— 小工具 ———
type ToolResult = { content: Array<{ type: "text"; text: string }>; isError?: boolean };

function ok(data: unknown): ToolResult {
  const text = typeof data === "string" ? data : JSON.stringify(data, null, 2);
  return { content: [{ type: "text", text }] };
}
function fail(message: string): ToolResult {
  return { content: [{ type: "text", text: message }], isError: true };
}

/** 从 authInfo 提取 userId；withMcpAuth 保证 required，故一般不会缺。 */
function userIdOf(extra: { authInfo?: { extra?: Record<string, unknown> } }): string {
  const uid = extra.authInfo?.extra?.userId;
  if (typeof uid !== "string" || !uid) throw new ServiceError("未认证", 401);
  return uid;
}

/** AI 会员校验：无权限返回提示文案，有权限返回 null。 */
async function aiGate(
  db: ReturnType<typeof createServiceClient>,
  userId: string
): Promise<string | null> {
  try {
    const status = await getMembershipStatus(userId, db);
    if (!status.canAccessAI) {
      return "此功能需要 NewsBox AI 会员。请在设置中升级后再试。";
    }
  } catch {
    // 会员状态查询失败时不阻断（避免误伤）
  }
  return null;
}

function normalizeUrl(url: string): string {
  return /^https?:\/\//i.test(url) ? url : `https://${url}`;
}

/** 累加 chatWithAI 的 SSE 流为完整字符串。 */
async function consumeChatStream(res: Response): Promise<string> {
  if (!res.ok) throw new Error(`AI 服务返回 ${res.status}`);
  const reader = res.body?.getReader();
  if (!reader) return "";
  const decoder = new TextDecoder();
  let buffer = "";
  let out = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split("\n");
    buffer = lines.pop() ?? "";
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed.startsWith("data:")) continue;
      const payload = trimmed.slice(5).trim();
      if (payload === "[DONE]") continue;
      try {
        const json = JSON.parse(payload);
        const delta = json?.choices?.[0]?.delta?.content;
        if (typeof delta === "string") out += delta;
      } catch {
        /* 跳过不完整分片 */
      }
    }
  }
  return out;
}

// ——— MCP Server 定义 ———
const handler = createMcpHandler(
  (server) => {
    // 1) 采集 URL 并保存为笔记
    server.tool(
      "save_url",
      "抓取一个网页/视频 URL 的内容并保存为 NewsBox 笔记。返回 noteId 与是否新建。",
      {
        url: z.string().describe("要采集的网页或视频地址"),
        folder_id: z.string().optional().describe("可选：保存到的收藏夹 id"),
      },
      async (args, extra) => {
        try {
          const userId = userIdOf(extra);
          const db = createServiceClient();
          const sourceUrl = normalizeUrl(args.url);
          const captured = await captureContent(sourceUrl);
          const { noteId, isNew } = await upsertNote(db, userId, {
            source_url: sourceUrl,
            title: captured.title,
            excerpt: captured.excerpt,
            content_html: captured.contentHtml,
            content_text: captured.contentText,
            cover_image_url: captured.coverImageUrl,
            author: captured.author,
            site_name: captured.siteName,
            published_at: captured.publishedAt,
            content_type: captured.contentType,
            media_url: captured.mediaUrl,
            folder_id: args.folder_id ?? null,
          });
          return ok({ noteId, isNew, title: captured.title, contentType: captured.contentType });
        } catch (e) {
          return fail(e instanceof Error ? e.message : "save_url 失败");
        }
      }
    );

    // 2) 直接用给定内容保存笔记（不抓取）
    server.tool(
      "save_note",
      "用给定的标题/正文直接保存一条笔记（不联网抓取）。适合手动录入或从对话中提炼的内容。",
      {
        source_url: z.string().describe("笔记的唯一来源标识（可用原文链接，也可用自定义标识）"),
        title: z.string().optional(),
        content_text: z.string().optional().describe("纯文本正文"),
        excerpt: z.string().optional().describe("摘要"),
        content_type: z.enum(["article", "video", "audio"]).optional(),
      },
      async (args, extra) => {
        try {
          const userId = userIdOf(extra);
          const db = createServiceClient();
          const { noteId, isNew } = await upsertNote(db, userId, {
            source_url: args.source_url,
            title: args.title ?? null,
            content_text: args.content_text ?? null,
            excerpt: args.excerpt ?? null,
            content_type: args.content_type ?? "article",
          });
          return ok({ noteId, isNew });
        } catch (e) {
          return fail(e instanceof Error ? e.message : "save_note 失败");
        }
      }
    );

    // 3) 全文检索
    server.tool(
      "search_notes",
      "在用户的全部笔记、高亮、标注、逐字稿、AI 产物中做关键词检索，返回按相关度排序的证据片段。",
      {
        query: z.string().describe("检索关键词"),
        limit: z.number().int().min(1).max(50).optional().describe("返回条数上限，默认 24"),
      },
      async (args, extra) => {
        try {
          const userId = userIdOf(extra);
          const db = createServiceClient();
          const query = args.query.trim();
          if (!query) return fail("query 不能为空");
          const evidence = await searchEvidence(db, userId, query, args.limit ?? 24);
          return ok({ query, count: evidence.length, evidence });
        } catch (e) {
          return fail(e instanceof Error ? e.message : "search_notes 失败");
        }
      }
    );

    // 4) 按条件列出笔记
    server.tool(
      "list_notes",
      "按状态/收藏夹/标签/类型/关键词/时间范围列出笔记，游标分页。返回 notes 与 nextCursor。",
      {
        status: z.enum(["unread", "reading", "archived"]).optional(),
        folder_id: z.string().optional(),
        tag_id: z.string().optional(),
        content_type: z.enum(["article", "video", "audio"]).optional(),
        query: z.string().optional().describe("标题/摘要/正文模糊匹配"),
        since: z.string().optional().describe("创建时间下界（ISO 8601）"),
        until: z.string().optional().describe("创建时间上界（ISO 8601）"),
        limit: z.number().int().min(1).max(50).optional(),
        cursor: z.string().optional().describe("上一页返回的 nextCursor"),
      },
      async (args, extra) => {
        try {
          const userId = userIdOf(extra);
          const db = createServiceClient();
          const { notes, nextCursor } = await listNotes(db, userId, {
            status: args.status,
            folderId: args.folder_id,
            tagId: args.tag_id,
            contentType: args.content_type,
            query: args.query,
            since: args.since,
            until: args.until,
            limit: args.limit,
            cursor: args.cursor,
          });
          return ok({ count: notes.length, notes, nextCursor });
        } catch (e) {
          return fail(e instanceof Error ? e.message : "list_notes 失败");
        }
      }
    );

    // 5) 读取单条笔记
    server.tool(
      "get_note",
      "读取一条笔记的元数据与内容。可选返回正文、标签、标记。",
      {
        note_id: z.string(),
        with_content: z.boolean().optional().describe("是否返回正文（content_text/html）"),
        with_tags: z.boolean().optional(),
        with_markers: z.boolean().optional(),
      },
      async (args, extra) => {
        try {
          const userId = userIdOf(extra);
          const db = createServiceClient();
          const note = await getNote(db, userId, args.note_id, {
            withContent: args.with_content,
            withTags: args.with_tags,
            withMarkers: args.with_markers,
          });
          if (!note) return fail("笔记不存在或无权访问");
          return ok(note);
        } catch (e) {
          return fail(e instanceof Error ? e.message : "get_note 失败");
        }
      }
    );

    // 6) AI 摘要 / 深读
    server.tool(
      "summarize_note",
      "对一条笔记生成 AI 摘要。mode=flash 速览要点；mode=deep 结构化深度解读。需要 AI 会员。",
      {
        note_id: z.string(),
        mode: z.enum(["flash", "deep"]).optional().describe("默认 flash"),
      },
      async (args, extra) => {
        try {
          const userId = userIdOf(extra);
          const db = createServiceClient();
          const gate = await aiGate(db, userId);
          if (gate) return fail(gate);
          const note = await getNote(db, userId, args.note_id, { withContent: true });
          if (!note) return fail("笔记不存在或无权访问");
          const content = String(note.content_text || note.excerpt || "").trim();
          const title = (note.title as string | null) ?? null;
          if (!content) return fail("笔记暂无正文，无法生成摘要");
          if ((args.mode ?? "flash") === "deep") {
            const result = await generateDeepAnalysis({ title, content });
            return ok(result);
          }
          const result = await generateFlashRead({ title, content });
          return ok(result);
        } catch (e) {
          return fail(e instanceof Error ? e.message : "summarize_note 失败");
        }
      }
    );

    // 7) 就笔记内容问答
    server.tool(
      "ask_note",
      "基于一条笔记的正文回答问题。需要 AI 会员。",
      {
        note_id: z.string(),
        question: z.string(),
      },
      async (args, extra) => {
        try {
          const userId = userIdOf(extra);
          const db = createServiceClient();
          const gate = await aiGate(db, userId);
          if (gate) return fail(gate);
          const note = await getNote(db, userId, args.note_id, { withContent: true });
          if (!note) return fail("笔记不存在或无权访问");
          const content = String(note.content_text || note.excerpt || "").trim();
          if (!content) return fail("笔记暂无正文，无法问答");
          const res = await chatWithAI(content, [{ role: "user", content: args.question }]);
          const answer = await consumeChatStream(res);
          return ok({ answer });
        } catch (e) {
          return fail(e instanceof Error ? e.message : "ask_note 失败");
        }
      }
    );

    // 8) 就视频逐字稿问答
    server.tool(
      "ask_video",
      "基于一条视频笔记的逐字稿回答问题。需要该笔记已完成音频分析，且配置 DASHSCOPE_API_KEY。需要 AI 会员。",
      {
        note_id: z.string(),
        question: z.string(),
      },
      async (args, extra) => {
        try {
          const userId = userIdOf(extra);
          const db = createServiceClient();
          const gate = await aiGate(db, userId);
          if (gate) return fail(gate);
          const { data: note } = await db
            .from("notes")
            .select("id, video_job:video_jobs!notes_video_job_id_fkey(audio_result)")
            .eq("id", args.note_id)
            .eq("user_id", userId)
            .maybeSingle();
          if (!note) return fail("笔记不存在或无权访问");
          const raw = (note as { video_job?: unknown }).video_job;
          const job = Array.isArray(raw) ? raw[0] : raw;
          const transcript = (job as { audio_result?: { transcript?: unknown } } | null)
            ?.audio_result?.transcript;
          if (!Array.isArray(transcript) || transcript.length === 0) {
            return fail("该笔记暂无逐字稿，无法问答");
          }
          const { answer } = await askVideoQuestion({
            transcript: transcript as never,
            question: args.question,
          });
          return ok({ answer });
        } catch (e) {
          return fail(e instanceof Error ? e.message : "ask_video 失败");
        }
      }
    );

    // 9) 列出标签
    server.tool(
      "list_tags",
      "列出用户的所有标签及其笔记计数。",
      { include_archived: z.boolean().optional() },
      async (args, extra) => {
        try {
          const userId = userIdOf(extra);
          const db = createServiceClient();
          const tags = await listTags(db, userId, { includeArchived: args.include_archived });
          return ok({ count: tags.length, tags });
        } catch (e) {
          return fail(e instanceof Error ? e.message : "list_tags 失败");
        }
      }
    );

    // 10) 创建标签
    server.tool(
      "create_tag",
      "创建一个新标签。",
      {
        name: z.string(),
        color: z.string().optional(),
        icon: z.string().optional(),
        parent_id: z.string().optional().describe("父标签 id（可选，用于层级）"),
      },
      async (args, extra) => {
        try {
          const userId = userIdOf(extra);
          const db = createServiceClient();
          const tag = await createTag(db, userId, {
            name: args.name,
            color: args.color ?? null,
            icon: args.icon ?? null,
            parent_id: args.parent_id ?? null,
          });
          return ok(tag);
        } catch (e) {
          if (e instanceof ServiceError) return fail(e.message);
          return fail(e instanceof Error ? e.message : "create_tag 失败");
        }
      }
    );

    // 11) 给笔记打标签
    server.tool(
      "tag_note",
      "给一条笔记关联一个或多个已有标签（追加，不覆盖）。",
      {
        note_id: z.string(),
        tag_ids: z.array(z.string()).min(1),
      },
      async (args, extra) => {
        try {
          const userId = userIdOf(extra);
          const db = createServiceClient();
          await attachTags(db, userId, args.note_id, args.tag_ids, false);
          return ok({ success: true, note_id: args.note_id, tag_ids: args.tag_ids });
        } catch (e) {
          return fail(e instanceof Error ? e.message : "tag_note 失败");
        }
      }
    );

    // 12) 添加高亮
    server.tool(
      "add_highlight",
      "在一条笔记上添加一段高亮/摘录。",
      {
        note_id: z.string(),
        quote: z.string().describe("要高亮的原文片段"),
        color: z.string().optional().describe("高亮颜色，默认 yellow"),
      },
      async (args, extra) => {
        try {
          const userId = userIdOf(extra);
          const db = createServiceClient();
          const highlight = await createHighlight(db, userId, {
            note_id: args.note_id,
            quote: args.quote,
            color: args.color || "yellow",
          });
          return ok(highlight);
        } catch (e) {
          if (e instanceof ServiceError) return fail(e.message);
          return fail(e instanceof Error ? e.message : "add_highlight 失败");
        }
      }
    );

    // 13) 导出笔记
    server.tool(
      "export_note",
      "导出一条笔记为 md / srt / json 文本。",
      {
        note_id: z.string(),
        format: z.enum(["md", "srt", "json"]).optional().describe("默认 md"),
      },
      async (args, extra) => {
        try {
          const userId = userIdOf(extra);
          const db = createServiceClient();
          const format: ExportFormat = args.format ?? "md";
          const { body, filename } = await exportNote(db, userId, args.note_id, format);
          return ok({ filename, content: body });
        } catch (e) {
          if (e instanceof ServiceError) return fail(e.message);
          return fail(e instanceof Error ? e.message : "export_note 失败");
        }
      }
    );
  },
  {
    // serverOptions（能力声明由 SDK 自动汇总，无需手填）
  },
  {
    basePath: "/api", // 端点派生为 /api/mcp
    maxDuration: 120,
    verboseLogs: process.env.NODE_ENV !== "production",
  }
);

// PAT 认证包装：把 nbx_ 令牌解析为 userId 并塞进 authInfo.extra
const authHandler = withMcpAuth(
  handler,
  async (_req, bearerToken) => {
    if (!bearerToken) return undefined;
    const resolved = await resolveTokenToUser(bearerToken);
    if (!resolved) return undefined;
    return {
      token: bearerToken,
      clientId: resolved.userId,
      scopes: [],
      extra: { userId: resolved.userId },
    };
  },
  { required: true }
);

export { authHandler as GET, authHandler as POST, authHandler as DELETE };
