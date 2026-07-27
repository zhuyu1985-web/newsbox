export interface SsoLoginParams {
  login_id: string;
  login_tid: string;
}

export interface BusinessSsoUser {
  login_id: string;
  email: string;
  full_name?: string | null;
  avatar_url?: string | null;
  /** 覆盖全局 SSO_EXTERNAL_SOURCE，用于多 provider 并存 */
  external_source?: string;
}

export interface XiaoNuoLoginParams {
  xiaonuo_token: string;
}

export interface SsoLoginResult {
  userId: string;
  email: string;
  isNewUser: boolean;
  redirectTo: string;
}
