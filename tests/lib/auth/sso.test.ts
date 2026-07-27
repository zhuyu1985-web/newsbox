import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import { sanitizeRedirectPath } from "@/lib/auth/sso";
import {
  mobileToSystemEmail,
  parseCmcAuthResponse,
} from "@/lib/auth/sso/parse-response";
import { parseXiaoNuoAuthResponse } from "@/lib/auth/sso/parse-xiaonuo-response";
import { buildSignedAuthUrl, urlEncode } from "@/lib/auth/sso/signature";

const SAMPLE_CMC_RESPONSE = {
  code: 10000,
  message: "操作成功",
  data: {
    login_id: "a322c61bbc5503d4f56526972a4863c1",
    login_tid: "38085c4d1ad2723283e2da69f7415e71",
    login_name: "cmc96670a2d",
    user_info: {
      id: "3",
      login_name: "cmc96670a2d",
      user_nick: "开发人员",
      real_name: "开发",
      user_pic: "https://image.xadev.chinamcloud.cn/cmc/default/console/default_header.png",
      user_mobile: "18200121923",
      user_email: "",
    },
  },
};

describe("mobileToSystemEmail", () => {
  it("converts mobile to gmail.com email", () => {
    expect(mobileToSystemEmail("18200121923")).toBe("18200121923@gmail.com");
  });
});

describe("parseCmcAuthResponse", () => {
  it("parses CMC response with user_info node", () => {
    const user = parseCmcAuthResponse(
      SAMPLE_CMC_RESPONSE,
      "fallback-login-id"
    );

    expect(user.login_id).toBe("a322c61bbc5503d4f56526972a4863c1");
    expect(user.email).toBe("18200121923@gmail.com");
    expect(user.full_name).toBe("cmc96670a2d");
    expect(user.avatar_url).toBe(
      "https://image.xadev.chinamcloud.cn/cmc/default/console/default_header.png"
    );
  });

  it("accepts code 10000 as success", () => {
    expect(() =>
      parseCmcAuthResponse(SAMPLE_CMC_RESPONSE, "fallback")
    ).not.toThrow();
  });

  it("throws on non-success code", () => {
    expect(() =>
      parseCmcAuthResponse(
        { code: 401, message: "ticket expired", data: {} },
        "fallback"
      )
    ).toThrow("ticket expired");
  });

  it("falls back to login_id@domain when mobile is missing", () => {
    const user = parseCmcAuthResponse(
      {
        code: 10000,
        data: { login_id: "abc", user_info: { user_mobile: "" } },
      },
      "fallback"
    );
    expect(user.email).toBe("abc@sso.newsbox.local");
  });
});

describe("urlEncode", () => {
  it("matches Java URLEncoder style for common values", () => {
    expect(urlEncode("JSON")).toBe("JSON");
    expect(urlEncode("HMAC-SHA1")).toBe("HMAC-SHA1");
    expect(urlEncode("a b")).toBe("a+b");
  });
});

describe("buildSignedAuthUrl", () => {
  it("builds deterministic signed GET url", () => {
    const url = buildSignedAuthUrl("https://xxx/cmc/login/get-login-auth", {
      login_id: "6512f7335abd96545e1cad69308b036c",
      login_tid: "75a985d410fccf8cbe483e3667e1cab3",
      accessKeyId: "test-ak",
      accessKeySecret: "test-sk",
      serviceKey: "xcgk",
      timestamp: "1710000000",
      signatureNonce: "abc123nonce",
    });

    expect(url).toContain("Signature=");
  });
});

describe("sanitizeRedirectPath", () => {
  it("defaults to dashboard", () => {
    expect(sanitizeRedirectPath(undefined)).toBe("/dashboard");
  });
});

describe("fetchBusinessUserInfo", () => {
  beforeEach(() => {
    vi.stubEnv(
      "SSO_USER_INFO_API_URL",
      "https://biz.example.com/cmc/login/get-login-auth"
    );
    vi.stubEnv("SSO_ACCESS_KEY_ID", "test-ak");
    vi.stubEnv("SSO_ACCESS_KEY_SECRET", "test-sk");
    vi.stubEnv("SSO_SERVICE_KEY", "xcgk");
    vi.stubEnv("SSO_EMAIL_SUFFIX", "gmail.com");
    vi.stubEnv("SSO_API_TIMEOUT_MS", "5000");
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("uses signed GET request and parses CMC payload", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        text: async () => JSON.stringify(SAMPLE_CMC_RESPONSE),
      })
    );

    const { fetchBusinessUserInfo } = await import("@/lib/auth/sso/business-client");
    const user = await fetchBusinessUserInfo({
      login_id: "a322c61bbc5503d4f56526972a4863c1",
      login_tid: "38085c4d1ad2723283e2da69f7415e71",
    });

    expect(user.email).toBe("18200121923@gmail.com");
    expect(user.full_name).toBe("cmc96670a2d");
  });
});

const SAMPLE_XIAONUO_RESPONSE = {
  code: 200,
  msg: "操作成功",
  data: {
    id: "1543837863788879871",
    account: "superAdmin",
    name: "小编",
    nickname: "超级管理员",
    email: "superAdmin@foxmail.com",
    phone: "18117910220",
    avatar: "data:image/png;base64,iVBORw0KGgo",
  },
  success: true,
};

describe("parseXiaoNuoAuthResponse", () => {
  it("parses xiaonuo response with email and nickname", () => {
    const user = parseXiaoNuoAuthResponse(SAMPLE_XIAONUO_RESPONSE);

    expect(user.login_id).toBe("1543837863788879871");
    expect(user.email).toBe("superadmin@foxmail.com");
    expect(user.full_name).toBe("超级管理员");
    expect(user.avatar_url).toBeNull();
  });

  it("falls back to phone email when email is missing", () => {
    const user = parseXiaoNuoAuthResponse({
      code: 200,
      data: {
        id: "99",
        phone: "13000001111",
        nickname: "测试",
      },
    });

    expect(user.email).toBe("13000001111@gmail.com");
  });

  it("throws on non-success code", () => {
    expect(() =>
      parseXiaoNuoAuthResponse({ code: 401, msg: "token invalid", data: {} })
    ).toThrow("token invalid");
  });
});

describe("fetchXiaoNuoUserInfo", () => {
  beforeEach(() => {
    vi.stubEnv(
      "SSO_XIAONUO_USER_INFO_API_URL",
      "https://mms.demo.chinamcloud.cn/api/auth/b/getLoginUser"
    );
    vi.stubEnv("SSO_XIAONUO_EXTERNAL_SOURCE", "xiaonuo");
    vi.stubEnv("SSO_API_TIMEOUT_MS", "5000");
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("sends token header and parses response", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      text: async () => JSON.stringify(SAMPLE_XIAONUO_RESPONSE),
    });
    vi.stubGlobal("fetch", fetchMock);

    const { fetchXiaoNuoUserInfo } = await import("@/lib/auth/sso/xiaonuo-client");
    const user = await fetchXiaoNuoUserInfo({
      xiaonuo_token: "H6XSeK1OaEwATwZYxXpiOV1U9GNXcCN7",
    });

    expect(fetchMock).toHaveBeenCalledWith(
      "https://mms.demo.chinamcloud.cn/api/auth/b/getLoginUser",
      expect.objectContaining({
        method: "GET",
        headers: expect.objectContaining({
          token: "H6XSeK1OaEwATwZYxXpiOV1U9GNXcCN7",
        }),
      })
    );
    expect(user.email).toBe("superadmin@foxmail.com");
    expect(user.external_source).toBe("xiaonuo");
  });
});
