import { NextResponse } from "next/server";
import {
  establishSupabaseSession,
  fetchXiaoNuoUserInfo,
  findOrCreateSsoUser,
  formatSsoError,
  isXiaoNuoSsoEnabled,
  sanitizeRedirectPath,
} from "@/lib/auth/sso";

export async function POST(request: Request) {
  if (!isXiaoNuoSsoEnabled()) {
    return NextResponse.json(
      { error: "小诺 SSO 登录未启用，请配置 SSO_XIAONUO_ENABLED=true" },
      { status: 503 }
    );
  }

  let body: { xiaonuo_token?: string; redirect?: string };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const xiaonuo_token = body.xiaonuo_token?.trim();
  if (!xiaonuo_token) {
    return NextResponse.json(
      { error: "缺少 xiaonuo_token" },
      { status: 400 }
    );
  }

  const redirectTo = sanitizeRedirectPath(body.redirect);

  try {
    const businessUser = await fetchXiaoNuoUserInfo({ xiaonuo_token });
    const { userId, email, isNewUser } = await findOrCreateSsoUser(businessUser);
    await establishSupabaseSession(email);

    return NextResponse.json({
      ok: true,
      userId,
      email,
      isNewUser,
      redirectTo,
    });
  } catch (error) {
    const message = formatSsoError(error);
    return NextResponse.json({ error: message }, { status: 401 });
  }
}
