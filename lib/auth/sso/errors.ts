function getFetchCause(error: Error): string {
  if (error.cause instanceof Error) return error.cause.message;
  if (error.cause != null) return String(error.cause);
  return "";
}

function isConnectionFailure(message: string, cause: string): boolean {
  const combined = `${message} ${cause}`;
  return /ECONNRESET|ECONNREFUSED|ETIMEDOUT|ENOTFOUND|ECONNABORTED|EHOSTUNREACH/i.test(
    combined
  );
}

export function formatSsoError(error: unknown): string {
  if (!(error instanceof Error)) {
    return "SSO 登录失败，请稍后重试";
  }

  const cause = getFetchCause(error);
  const message = error.message;

  if (message === "fetch failed" || isConnectionFailure(message, cause)) {
    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
    const hostHint = supabaseUrl.includes("sealos")
      ? "Sealos Supabase 实例可能已停止，请在 Sealos 控制台重启应用"
      : "请检查 .env.local 中的 Supabase 地址是否有效";
    return `无法连接 Supabase 服务（${hostHint}）`;
  }

  return message;
}
