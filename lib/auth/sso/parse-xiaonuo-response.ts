import type { BusinessSsoUser } from "./types";
import { getSsoEmailDomain, getSsoEmailSuffix } from "./config";
import { isBusinessApiSuccess, mobileToSystemEmail } from "./parse-response";

type XiaoNuoUserData = {
  id?: string | number;
  email?: string;
  phone?: string;
  name?: string;
  nickname?: string;
  avatar?: string;
  account?: string;
};

function pickString(...values: Array<string | null | undefined>): string | null {
  for (const value of values) {
    const trimmed = value?.trim();
    if (trimmed) return trimmed;
  }
  return null;
}

/** 跳过 base64 data URI，避免写入 profiles.avatar_url */
function normalizeAvatarUrl(raw: string | null | undefined): string | null {
  const value = raw?.trim();
  if (!value) return null;
  if (value.startsWith("data:")) return null;
  if (value.startsWith("http://") || value.startsWith("https://")) return value;
  return null;
}

function resolveEmail(data: XiaoNuoUserData, loginId: string): string {
  const directEmail = pickString(data.email);
  if (directEmail) {
    return directEmail.toLowerCase();
  }

  const phone = pickString(data.phone);
  if (phone) {
    return mobileToSystemEmail(phone);
  }

  return `${loginId}@${getSsoEmailDomain()}`;
}

/**
 * 解析小诺 getLoginUser 返回报文。
 * 成功：code === 200；用户信息在 data 节点。
 */
export function parseXiaoNuoAuthResponse(json: unknown): BusinessSsoUser {
  if (!json || typeof json !== "object") {
    throw new Error("小诺系统返回了无效的用户信息");
  }

  const root = json as Record<string, unknown>;

  if (root.code !== undefined || root.success !== undefined) {
    const code = root.code ?? root.success;
    if (!isBusinessApiSuccess(code) && root.success !== true) {
      const message =
        pickString(
          typeof root.msg === "string" ? root.msg : null,
          typeof root.message === "string" ? root.message : null,
          typeof root.error === "string" ? root.error : null
        ) ?? "小诺系统验票失败";
      throw new Error(message);
    }
  }

  const data =
    root.data && typeof root.data === "object"
      ? (root.data as XiaoNuoUserData)
      : null;

  if (!data) {
    throw new Error("小诺系统返回缺少 data 节点");
  }

  const login_id = pickString(
    data.id != null ? String(data.id) : null,
    data.account
  );
  if (!login_id) {
    throw new Error("小诺系统未返回有效的用户 id");
  }

  return {
    login_id,
    email: resolveEmail(data, login_id),
    full_name: pickString(data.nickname, data.name, data.account),
    avatar_url: normalizeAvatarUrl(data.avatar),
  };
}
