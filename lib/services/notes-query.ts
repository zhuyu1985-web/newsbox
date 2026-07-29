// lib/services/notes-query.ts
// 笔记的列表查询与单条读取。供 MCP list_notes / get_note 工具使用。
// 所有查询显式按 userId 过滤并排除软删除。
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/database.types";

type Db = SupabaseClient<Database>;

export interface ListNotesFilters {
  status?: string; // unread | reading | archived
  folderId?: string;
  tagId?: string;
  contentType?: string; // article | video | audio
  query?: string; // 标题/摘要/正文 模糊匹配
  since?: string; // created_at 下界（ISO）
  until?: string; // created_at 上界（ISO）
  limit?: number; // 默认 20，上限 50
  cursor?: string; // keyset 分页：上一页最后一条的 created_at
}

export interface NoteSummary {
  id: string;
  title: string | null;
  source_url: string | null;
  excerpt: string | null;
  site_name: string | null;
  author: string | null;
  content_type: string | null;
  status: string | null;
  folder_id: string | null;
  cover_image_url: string | null;
  created_at: string;
  published_at: string | null;
}

const SUMMARY_COLS =
  "id, title, source_url, excerpt, site_name, author, content_type, status, folder_id, cover_image_url, created_at, published_at";

/**
 * 列出笔记，支持按状态/文件夹/标签/类型/关键词/时间过滤，keyset 分页。
 * 返回 notes 与 nextCursor（为 null 表示已到末页）。
 */
export async function listNotes(
  db: Db,
  userId: string,
  filters: ListNotesFilters = {}
): Promise<{ notes: NoteSummary[]; nextCursor: string | null }> {
  const limit = Math.min(Math.max(filters.limit ?? 20, 1), 50);

  // 按标签过滤需 inner join note_tags
  const selectCols = filters.tagId
    ? `${SUMMARY_COLS}, note_tags!inner(tag_id)`
    : SUMMARY_COLS;

  let query = db
    .from("notes")
    .select(selectCols)
    .eq("user_id", userId)
    .is("deleted_at", null)
    .order("created_at", { ascending: false })
    .limit(limit + 1); // 多取一条判断是否有下一页

  if (filters.tagId) query = query.eq("note_tags.tag_id", filters.tagId);
  if (filters.status) query = query.eq("status", filters.status as never);
  if (filters.folderId) query = query.eq("folder_id", filters.folderId);
  if (filters.contentType) query = query.eq("content_type", filters.contentType as never);
  if (filters.since) query = query.gte("created_at", filters.since);
  if (filters.until) query = query.lte("created_at", filters.until);
  if (filters.cursor) query = query.lt("created_at", filters.cursor);
  if (filters.query) {
    const q = `%${filters.query.replace(/\\/g, "\\\\").replace(/%/g, "\\%").replace(/_/g, "\\_")}%`;
    query = query.or(
      [`title.ilike.${q}`, `excerpt.ilike.${q}`, `content_text.ilike.${q}`].join(",")
    );
  }

  const { data, error } = await query;
  if (error) throw error;

  const rows = (data ?? []) as any[];
  const hasMore = rows.length > limit;
  const page = hasMore ? rows.slice(0, limit) : rows;
  const notes = page.map((n) => {
    const { note_tags, ...rest } = n; // 去掉 join 辅助列
    void note_tags;
    return rest as NoteSummary;
  });
  const nextCursor = hasMore ? page[page.length - 1].created_at : null;
  return { notes, nextCursor };
}

export interface GetNoteOptions {
  withContent?: boolean; // 含 content_text / content_html
  withTags?: boolean;
  withMarkers?: boolean;
}

/** 读取单条笔记；不存在或无权访问返回 null。 */
export async function getNote(
  db: Db,
  userId: string,
  noteId: string,
  opts: GetNoteOptions = {}
): Promise<Record<string, unknown> | null> {
  const cols = opts.withContent
    ? `${SUMMARY_COLS}, content_text, content_html, media_url, updated_at, captured_at`
    : `${SUMMARY_COLS}, media_url, updated_at, captured_at`;

  const { data: note, error } = await db
    .from("notes")
    .select(cols)
    .eq("id", noteId)
    .eq("user_id", userId)
    .is("deleted_at", null)
    .maybeSingle();

  if (error || !note) return null;
  const result: Record<string, unknown> = {
    ...(note as unknown as Record<string, unknown>),
  };

  if (opts.withTags) {
    const { data: tagRows } = await db
      .from("note_tags")
      .select("tags(id, name, color)")
      .eq("note_id", noteId);
    result.tags = (tagRows ?? []).map((r: any) => r.tags).filter(Boolean);
  }

  if (opts.withMarkers) {
    const { data: markers } = await db
      .from("transcript_markers")
      .select("id, marker_kind, target_type, segment_idx, anchor_time, selection_text")
      .eq("note_id", noteId)
      .eq("user_id", userId)
      .order("anchor_time", { ascending: true });
    result.markers = markers ?? [];
  }

  return result;
}
