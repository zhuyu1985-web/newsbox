// lib/services/highlights-write.ts
// 高亮/标注的创建与读取。由 `/api/highlights` 与 MCP add_highlight 工具共享。
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/database.types";
import { ServiceError } from "@/lib/services/errors";

type Db = SupabaseClient<Database>;

export interface CreateHighlightInput {
  note_id: string;
  quote: string;
  color: string;
  range_data?: unknown;
  range_start?: number | null;
  range_end?: number | null;
  timecode?: number | null;
  screenshot_url?: string | null;
}

/** 创建高亮：先校验 note 归属，再插入。缺字段抛 400，无权访问抛 403。 */
export async function createHighlight(
  db: Db,
  userId: string,
  input: CreateHighlightInput
) {
  if (!input.note_id || !input.quote || !input.color) {
    throw new ServiceError("缺少必填字段", 400);
  }

  const { data: note } = await db
    .from("notes")
    .select("id")
    .eq("id", input.note_id)
    .eq("user_id", userId)
    .maybeSingle();
  if (!note) throw new ServiceError("笔记不存在或无权访问", 403);

  const { data: highlight, error } = await db
    .from("highlights")
    .insert({
      user_id: userId,
      note_id: input.note_id,
      quote: input.quote,
      range_start: typeof input.range_start === "number" ? input.range_start : null,
      range_end: typeof input.range_end === "number" ? input.range_end : null,
      range_data: (input.range_data ?? null) as never,
      color: input.color,
      timecode: typeof input.timecode === "number" ? input.timecode : null,
      screenshot_url: input.screenshot_url || null,
    })
    .select()
    .single();

  if (error) throw new ServiceError(`创建高亮失败: ${error.message}`, 500);
  return highlight;
}

/** 列出某条笔记的全部高亮（按创建时间升序）。 */
export async function listHighlights(db: Db, userId: string, noteId: string) {
  const { data, error } = await db
    .from("highlights")
    .select("*")
    .eq("note_id", noteId)
    .eq("user_id", userId)
    .order("created_at", { ascending: true });
  if (error) throw new ServiceError(`获取高亮失败: ${error.message}`, 500);
  return data ?? [];
}
