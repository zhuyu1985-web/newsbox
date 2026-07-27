export * from "./types";
export {
  isSsoEnabled,
  isXiaoNuoSsoEnabled,
} from "./config";
export { fetchBusinessUserInfo } from "./business-client";
export { fetchXiaoNuoUserInfo } from "./xiaonuo-client";
export { parseXiaoNuoAuthResponse } from "./parse-xiaonuo-response";
export {
  parseCmcAuthResponse,
  mobileToSystemEmail,
  isBusinessApiSuccess,
} from "./parse-response";
export { findOrCreateSsoUser } from "./user-service";
export { formatSsoError } from "./errors";
export { establishSupabaseSession } from "./session";

export function sanitizeRedirectPath(path: string | null | undefined): string {
  if (!path) return "/dashboard";
  if (!path.startsWith("/")) return "/dashboard";
  if (path.startsWith("//")) return "/dashboard";
  if (path.startsWith("/auth/sso")) return "/dashboard";
  return path;
}
