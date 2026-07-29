// lib/services/notes-write.ts
// 笔记写入（新建 / 更新）与打标签。由 `/api/extension/save` 与 MCP save_url/save_note/tag_note 共享。
// 约定：所有函数显式按 userId 过滤，既适配 RLS 客户端也适配 service-role 客户端。
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/database.types";

type Db = SupabaseClient<Database>;

export interface UpsertNoteInput {
  source_url: string;
  title?: string | null;
  excerpt?: string | null;
  content_html?: string | null;
  content_text?: string | null;
  cover_image_url?: string | null;
  author?: string | null;
  site_name?: string | null;
  published_at?: string | null;
  content_type?: string;
  folder_id?: string | null;
  media_url?: string | null;
}

/**
 * 按 (user_id, source_url) 唯一约束 upsert 一条笔记。
 * 命中既有行（含软删除残留）会重置 deleted_at，避免"看似保存成功却被过滤"。
 */
export async function upsertNote(
  db: Db,
  userId: string,
  input: UpsertNoteInput
): Promise<{ noteId: string; isNew: boolean }> {
  const noteData: Record<string, unknown> = {
    source_url: input.source_url,
    title: input.title || null,
    excerpt: input.excerpt || null,
    content_html: input.content_html || null,
    content_text: input.content_text ? input.content_text.substring(0, 5000) : null,
    cover_image_url: input.cover_image_url || null,
    author: input.author || null,
    site_name: input.site_name || null,
    published_at: input.published_at || null,
    content_type: input.content_type || "article",
    captured_at: new Date().toISOString(),
    source_type: "url",
  };
  if (input.folder_id) noteData.folder_id = input.folder_id;
  if (input.media_url) noteData.media_url = input.media_url;

  const { data: existing } = await db
    .from("notes")
    .select("id")
    .eq("user_id", userId)
    .eq("source_url", input.source_url)
    .maybeSingle();

  if (existing) {
    const { error } = await db
      .from("notes")
      .update({ ...noteData, deleted_at: null })
      .eq("id", existing.id)
      .eq("user_id", userId);
    if (error) throw error;
    return { noteId: existing.id, isNew: false };
  }

  const { data, error } = await db
    .from("notes")
    .insert({ user_id: userId, status: "unread", ...noteData })
    .select("id")
    .single();
  if (error) throw error;
  return { noteId: data.id, isNew: true };
}

/**
 * 给笔记关联标签。replace=true 时先清空既有关联（用于"更新时覆盖标签"）。
 * 会先校验 noteId 属于 userId，避免越权打标签。
 */
export async function attachTags(
  db: Db,
  userId: string,
  noteId: string,
  tagIds: string[],
  replace = false
): Promise<void> {
  if (!tagIds.length && !replace) return;

  const { data: note } = await db
    .from("notes")
    .select("id")
    .eq("id", noteId)
    .eq("user_id", userId)
    .maybeSingle();
  if (!note) throw new Error("笔记不存在或无权访问");

  if (replace) {
    await db.from("note_tags").delete().eq("note_id", noteId);
  }
  if (tagIds.length) {
    const rows = tagIds.map((tag_id) => ({ note_id: noteId, tag_id }));
    const { error } = await db.from("note_tags").insert(rows);
    if (error) throw error;
  }
}
