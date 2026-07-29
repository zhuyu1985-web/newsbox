import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { generateToken } from "@/lib/auth/access-token";

/** GET /api/settings/tokens — 列出当前用户的 PAT（不含明文/hash）。 */
export async function GET() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: "未登录" }, { status: 401 });
  }

  const { data, error } = await supabase
    .from("access_tokens")
    .select(
      "id, name, token_prefix, scopes, last_used_at, expires_at, created_at, revoked_at"
    )
    .eq("user_id", user.id)
    .order("created_at", { ascending: false });

  if (error) {
    return NextResponse.json({ error: "读取令牌失败" }, { status: 500 });
  }
  return NextResponse.json({ tokens: data ?? [] });
}

/**
 * POST /api/settings/tokens — 生成一枚新 PAT。
 * body: { name: string, expiresInDays?: number | null }
 * 响应里的 `token` 是明文，仅此一次返回。
 */
export async function POST(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: "未登录" }, { status: 401 });
  }

  let body: { name?: string; expiresInDays?: number | null };
  try {
    body = await request.json();
  } catch {
    body = {};
  }

  const name = (body.name ?? "").trim();
  if (!name) {
    return NextResponse.json({ error: "请填写令牌名称" }, { status: 400 });
  }
  if (name.length > 100) {
    return NextResponse.json({ error: "名称过长" }, { status: 400 });
  }

  let expires_at: string | null = null;
  if (body.expiresInDays != null && Number.isFinite(body.expiresInDays)) {
    const days = Math.max(1, Math.floor(body.expiresInDays));
    expires_at = new Date(Date.now() + days * 24 * 60 * 60 * 1000).toISOString();
  }

  const { raw, hash, prefix } = generateToken();

  const { data, error } = await supabase
    .from("access_tokens")
    .insert({
      user_id: user.id,
      name,
      token_hash: hash,
      token_prefix: prefix,
      expires_at,
    })
    .select(
      "id, name, token_prefix, scopes, last_used_at, expires_at, created_at, revoked_at"
    )
    .single();

  if (error || !data) {
    return NextResponse.json({ error: "生成令牌失败" }, { status: 500 });
  }

  // 明文只在此返回一次
  return NextResponse.json({ token: raw, meta: data }, { status: 201 });
}
