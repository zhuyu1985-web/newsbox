// lib/services/tags-write.ts
// 标签的读取与创建。由 `/api/tags` 与 MCP list_tags/create_tag 工具共享。
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/database.types";
import { ServiceError } from "@/lib/services/errors";

type Db = SupabaseClient<Database>;

export interface TagView {
  id: string;
  user_id: string;
  name: string;
  color: string | null;
  icon: string | null;
  parent_id: string | null;
  position: number;
  archived_at: string | null;
  created_at: string;
  note_count: number;
  children: TagView[];
}

/**
 * 列出用户标签（新 schema）。带 note_tags(count) 统计。
 * 注意：此函数只走新 schema；`/api/tags` 路由保留其对未迁移 DB 的降级兜底。
 */
export async function listTags(
  db: Db,
  userId: string,
  opts: { includeArchived?: boolean; includeCounts?: boolean } = {}
): Promise<TagView[]> {
  const includeCounts = opts.includeCounts !== false;
  const selectCols = includeCounts
    ? `id, user_id, name, color, icon, parent_id, position, archived_at, created_at, note_tags(count)`
    : `id, user_id, name, color, icon, parent_id, position, archived_at, created_at`;

  let query = db
    .from("tags")
    .select(selectCols)
    .eq("user_id", userId)
    .order("position", { ascending: true });

  if (!opts.includeArchived) {
    query = query.is("archived_at", null);
  }

  const { data, error } = await query;
  if (error) throw error;

  return (data ?? []).map((tag: any) => ({
    id: tag.id,
    user_id: tag.user_id,
    name: tag.name,
    color: tag.color,
    icon: tag.icon,
    parent_id: tag.parent_id,
    position: tag.position,
    archived_at: tag.archived_at,
    created_at: tag.created_at,
    note_count: includeCounts ? tag.note_tags?.[0]?.count || 0 : 0,
    children: [],
  }));
}

export interface CreateTagInput {
  name: string;
  color?: string | null;
  icon?: string | null;
  parent_id?: string | null;
}

/**
 * 创建标签：校验名称、父标签归属、同父下重名，计算 position 后插入。
 * 失败抛 ServiceError（400 无效 / 409 重名）。
 */
export async function createTag(
  db: Db,
  userId: string,
  input: CreateTagInput
): Promise<TagView> {
  const name = (input.name ?? "").trim();
  if (!name) throw new ServiceError("Tag name is required", 400);

  const parentId = input.parent_id ?? null;

  if (parentId) {
    const { data: parentTag } = await db
      .from("tags")
      .select("id")
      .eq("id", parentId)
      .eq("user_id", userId)
      .maybeSingle();
    if (!parentTag) throw new ServiceError("Invalid parent tag", 400);
  }

  // 同父下重名检查
  const { data: existingTags } = await db
    .from("tags")
    .select("id, parent_id")
    .eq("user_id", userId)
    .eq("name", name)
    .is("archived_at", null);

  for (const existing of existingTags ?? []) {
    if ((existing.parent_id ?? null) === parentId) {
      throw new ServiceError("Tag name already exists under this parent", 409);
    }
  }

  // 计算 position（追加到末尾）
  const { data: siblings } = await db
    .from("tags")
    .select("position")
    .eq("user_id", userId)
    .order("position", { ascending: false })
    .limit(1);
  const maxPosition = siblings?.[0]?.position || 0;

  const { data: newTag, error } = await db
    .from("tags")
    .insert({
      user_id: userId,
      name,
      color: input.color || null,
      icon: input.icon || null,
      parent_id: parentId,
      position: maxPosition + 1,
    })
    .select("id, user_id, name, color, icon, parent_id, position, archived_at, created_at")
    .single();

  if (error || !newTag) throw new ServiceError("Failed to create tag", 500);

  return { ...(newTag as any), note_count: 0, children: [] };
}
