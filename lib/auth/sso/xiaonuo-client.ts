import type { BusinessSsoUser, XiaoNuoLoginParams } from "./types";
import {
  getSsoApiTimeoutMs,
  getXiaoNuoExternalSource,
  getXiaoNuoUserInfoApiUrl,
} from "./config";
import { parseXiaoNuoAuthResponse } from "./parse-xiaonuo-response";

function pickString(...values: Array<string | null | undefined>): string | null {
  for (const value of values) {
    const trimmed = value?.trim();
    if (trimmed) return trimmed;
  }
  return null;
}

async function fetchWithRetry(
  url: string,
  init: RequestInit,
  retries = 2
): Promise<Response> {
  let lastError: unknown;
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    try {
      return await fetch(url, init);
    } catch (error) {
      lastError = error;
      if (attempt >= retries) break;
      await new Promise((resolve) => setTimeout(resolve, 300 * (attempt + 1)));
    }
  }
  throw lastError;
}

function extractErrorMessage(json: unknown, status: number): string {
  if (json && typeof json === "object") {
    const root = json as Record<string, unknown>;
    const message = pickString(
      typeof root.msg === "string" ? root.msg : null,
      typeof root.message === "string" ? root.message : null,
      typeof root.error === "string" ? root.error : null
    );
    if (message) return message;
  }
  return `小诺系统验票失败（HTTP ${status}）`;
}

/**
 * 携带 token 请求头调用小诺 getLoginUser 接口。
 * GET {SSO_XIAONUO_USER_INFO_API_URL}，Header: token
 */
export async function fetchXiaoNuoUserInfo(
  params: XiaoNuoLoginParams
): Promise<BusinessSsoUser> {
  const token = params.xiaonuo_token.trim();
  if (!token) {
    throw new Error("缺少 xiaonuo_token");
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), getSsoApiTimeoutMs());

  try {
    const response = await fetchWithRetry(getXiaoNuoUserInfoApiUrl(), {
      method: "GET",
      headers: {
        Accept: "application/json",
        "User-Agent": "NewsBox-SSO/1.0",
        token,
      },
      cache: "no-store",
      signal: controller.signal,
    });

    const text = await response.text();
    let json: unknown = null;
    if (text) {
      try {
        json = JSON.parse(text);
      } catch {
        throw new Error("小诺系统返回了非 JSON 响应");
      }
    }

    if (!response.ok) {
      throw new Error(extractErrorMessage(json, response.status));
    }

    const user = parseXiaoNuoAuthResponse(json);
    return {
      ...user,
      external_source: getXiaoNuoExternalSource(),
    };
  } catch (error) {
    if (error instanceof Error && error.name === "AbortError") {
      throw new Error("小诺系统验票超时，请稍后重试");
    }
    if (error instanceof Error && error.message === "fetch failed") {
      const cause =
        error.cause instanceof Error ? error.cause.message : String(error.cause ?? "");
      throw new Error(`小诺系统网络请求失败${cause ? `：${cause}` : ""}`);
    }
    throw error;
  } finally {
    clearTimeout(timeout);
  }
}
