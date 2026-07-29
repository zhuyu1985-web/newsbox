import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

/** DELETE /api/settings/tokens/[id] — 吊销（删除）一枚 PAT。 */
export async function DELETE(
  _request: Request,
  ctx: { params: Promise<{ id: string }> }
) {
  const { id } = await ctx.params;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: "未登录" }, { status: 401 });
  }

  // RLS 已限制只能删自己的行，这里再显式过滤一次做纵深防御
  const { error } = await supabase
    .from("access_tokens")
    .delete()
    .eq("id", id)
    .eq("user_id", user.id);

  if (error) {
    return NextResponse.json({ error: "吊销令牌失败" }, { status: 500 });
  }
  return NextResponse.json({ success: true });
}
