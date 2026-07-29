// lib/auth/access-token.ts
// 个人访问令牌（PAT）的生成、哈希与校验。
// 设计要点：
//   - 明文形如 `nbx_<43 位 base64url>`，只在生成时返回一次；
//   - 数据库只存 sha256(明文)（token_hash），无法从库反推明文；
//   - 校验走 service-role 客户端（绕 RLS），因为请求此时尚未认证到具体用户。
import { createHash, randomBytes } from "crypto";
import { createServiceClient } from "@/lib/supabase/server-service";

export const ACCESS_TOKEN_PREFIX = "nbx_";

/** 判断一个 bearer 值是否是本系统的 PAT（用于 verifyAuth 分流）。 */
export function isAccessToken(token: string | null | undefined): boolean {
  return !!token && token.startsWith(ACCESS_TOKEN_PREFIX);
}

/** sha256(明文) 的十六进制串，用作 token_hash。 */
export function hashToken(raw: string): string {
  return createHash("sha256").update(raw).digest("hex");
}

/**
 * 生成一枚新令牌。
 * 返回明文 raw（仅此一次可见）、入库用的 hash，以及展示用的 prefix。
 */
export function generateToken(): { raw: string; hash: string; prefix: string } {
  const secret = randomBytes(32).toString("base64url"); // 43 字符，无需 URL 编码
  const raw = `${ACCESS_TOKEN_PREFIX}${secret}`;
  return {
    raw,
    hash: hashToken(raw),
    prefix: raw.slice(0, 12), // 如 "nbx_ab12cd34"，仅用于 UI 区分
  };
}

/**
 * 校验明文令牌 → 返回其所属 userId（无效则 null）。
 * 校验过期与吊销，并异步刷新 last_used_at（不阻塞、忽略失败）。
 */
export async function resolveTokenToUser(
  raw: string
): Promise<{ userId: string } | null> {
  if (!isAccessToken(raw)) return null;

  const hash = hashToken(raw);
  const db = createServiceClient();
  const { data, error } = await db
    .from("access_tokens")
    .select("id, user_id, expires_at, revoked_at")
    .eq("token_hash", hash)
    .maybeSingle();

  if (error || !data) return null;
  if (data.revoked_at) return null;
  if (data.expires_at && new Date(data.expires_at).getTime() < Date.now()) {
    return null;
  }

  // fire-and-forget：刷新最近使用时间，失败无所谓
  void db
    .from("access_tokens")
    .update({ last_used_at: new Date().toISOString() })
    .eq("id", data.id)
    .then(
      () => {},
      () => {}
    );

  return { userId: data.user_id };
}
