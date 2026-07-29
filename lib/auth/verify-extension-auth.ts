import { createClient } from "@supabase/supabase-js";
import { createClient as createServerClient } from "@/lib/supabase/server";
import { createServiceClient } from "@/lib/supabase/server-service";
import { isAccessToken, resolveTokenToUser } from "@/lib/auth/access-token";

/**
 * Verify authentication from three sources, in priority order:
 *   1. Personal Access Token (PAT)  — Authorization: Bearer nbx_...   （MCP / 外部 API）
 *   2. Supabase access token        — Authorization: Bearer <jwt>     （浏览器扩展）
 *   3. Cookie session               — cookies                          （网页）
 *
 * 返回的 supabase 客户端：
 *   - PAT 命中：service-role 客户端（绕 RLS）——调用方必须显式按 user_id 过滤；
 *   - 其余：RLS 已按用户隔离的客户端。
 */
export async function verifyAuth(request: Request) {
  const authHeader = request.headers.get("Authorization");

  if (authHeader?.startsWith("Bearer ")) {
    const token = authHeader.slice(7);

    // 1. PAT（本系统个人访问令牌）
    if (isAccessToken(token)) {
      const resolved = await resolveTokenToUser(token);
      if (resolved) {
        const service = createServiceClient();
        const { data } = await service.auth.admin.getUserById(resolved.userId);
        if (data?.user) {
          return { user: data.user, supabase: service };
        }
      }
      // PAT 无效则不再往下试 Supabase token（nbx_ 前缀不可能是合法 JWT）
      return null;
    }

    // 2. Supabase access token（扩展登录后拿到的 JWT）
    const supabase = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
      {
        global: {
          headers: { Authorization: `Bearer ${token}` },
        },
      }
    );
    const { data, error } = await supabase.auth.getUser();
    if (!error && data.user) {
      return { user: data.user, supabase };
    }
  }

  // 3. Cookie-based auth（网页）
  const supabase = await createServerClient();
  const { data } = await supabase.auth.getUser();
  if (data.user) {
    return { user: data.user, supabase };
  }

  return null;
}
