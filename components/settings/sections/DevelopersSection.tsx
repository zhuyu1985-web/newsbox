"use client";

import { useEffect, useState } from "react";
import {
  Terminal,
  Plus,
  Copy,
  Check,
  Trash2,
  Loader2,
  KeyRound,
  AlertTriangle,
} from "lucide-react";
import { cn } from "@/lib/utils";

type TokenMeta = {
  id: string;
  name: string;
  token_prefix: string;
  scopes: string[];
  last_used_at: string | null;
  expires_at: string | null;
  created_at: string;
  revoked_at: string | null;
};

function getErrorMessage(error: unknown) {
  return error instanceof Error ? error.message : "操作失败";
}

function formatDate(value: string | null) {
  if (!value) return "—";
  try {
    return new Intl.DateTimeFormat("zh-CN", {
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date(value));
  } catch {
    return "—";
  }
}

const EXPIRY_OPTIONS: Array<{ label: string; days: number | null }> = [
  { label: "永不过期", days: null },
  { label: "30 天", days: 30 },
  { label: "90 天", days: 90 },
  { label: "1 年", days: 365 },
];

export function DevelopersSection() {
  const [tokens, setTokens] = useState<TokenMeta[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [name, setName] = useState("");
  const [expiryIdx, setExpiryIdx] = useState(0);
  const [creating, setCreating] = useState(false);
  const [newToken, setNewToken] = useState<string | null>(null);

  const [origin, setOrigin] = useState("");
  const [copied, setCopied] = useState<string | null>(null);

  useEffect(() => {
    setOrigin(window.location.origin);
    void loadTokens();
  }, []);

  async function loadTokens() {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/settings/tokens");
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error || "加载失败");
      setTokens(json.tokens as TokenMeta[]);
    } catch (e: unknown) {
      setError(getErrorMessage(e));
    } finally {
      setLoading(false);
    }
  }

  async function createToken() {
    const trimmed = name.trim();
    if (!trimmed) {
      setError("请填写令牌名称");
      return;
    }
    setCreating(true);
    setError(null);
    try {
      const res = await fetch("/api/settings/tokens", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: trimmed,
          expiresInDays: EXPIRY_OPTIONS[expiryIdx].days,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error || "生成失败");
      setNewToken(json.token as string);
      setName("");
      setExpiryIdx(0);
      await loadTokens();
    } catch (e: unknown) {
      setError(getErrorMessage(e));
    } finally {
      setCreating(false);
    }
  }

  async function revokeToken(id: string) {
    if (!confirm("吊销后使用此令牌的客户端将立即失效，确定吗？")) return;
    try {
      const res = await fetch(`/api/settings/tokens/${id}`, { method: "DELETE" });
      if (!res.ok) {
        const json = await res.json().catch(() => ({}));
        throw new Error(json?.error || "吊销失败");
      }
      setTokens((prev) => prev.filter((t) => t.id !== id));
    } catch (e: unknown) {
      setError(getErrorMessage(e));
    }
  }

  async function copy(text: string, key: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(key);
      setTimeout(() => setCopied((c) => (c === key ? null : c)), 1500);
    } catch {
      /* 忽略剪贴板错误 */
    }
  }

  const mcpUrl = origin ? `${origin}/api/mcp` : "/api/mcp";
  const configSnippet = `{
  "mcpServers": {
    "newsbox": {
      "url": "${mcpUrl}",
      "headers": { "Authorization": "Bearer nbx_你的令牌" }
    }
  }
}`;

  return (
    <div className="max-w-5xl mx-auto space-y-6">
      {/* MCP 接入说明 */}
      <div className="bg-card rounded-2xl border border-border shadow-sm overflow-hidden">
        <div className="px-6 py-4 border-b border-border">
          <h3 className="text-base font-bold text-card-foreground flex items-center gap-2">
            <Terminal className="h-5 w-5 text-blue-600 dark:text-blue-400" />
            MCP 接入（让其他 AI 工具使用 NewsBox）
          </h3>
        </div>
        <div className="p-6 space-y-4">
          <p className="text-sm text-muted-foreground leading-relaxed">
            NewsBox 提供标准 MCP（Model Context Protocol）Server，支持 Claude Desktop / Claude
            Code、Cursor 等工具接入，可直接采集网页、搜索与读取你的笔记、生成摘要、打标签。
            在支持「远程 MCP」的客户端里填入下方地址与个人访问令牌即可。
          </p>

          <div>
            <div className="text-xs font-medium text-muted-foreground mb-1.5">
              服务器地址（Streamable HTTP）
            </div>
            <div className="flex items-center gap-2">
              <code className="flex-1 px-3 py-2 rounded-lg bg-muted/70 border border-border text-sm text-card-foreground font-mono truncate">
                {mcpUrl}
              </code>
              <button
                onClick={() => copy(mcpUrl, "url")}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-border text-sm text-muted-foreground hover:text-blue-600 hover:border-blue-500/40 transition-colors"
              >
                {copied === "url" ? (
                  <Check className="h-4 w-4 text-green-600" />
                ) : (
                  <Copy className="h-4 w-4" />
                )}
                复制
              </button>
            </div>
          </div>

          <div>
            <div className="text-xs font-medium text-muted-foreground mb-1.5">
              客户端配置示例（mcp.json）
            </div>
            <div className="relative">
              <pre className="px-3 py-3 rounded-lg bg-muted/70 border border-border text-[12px] leading-relaxed text-card-foreground font-mono overflow-x-auto">
                {configSnippet}
              </pre>
              <button
                onClick={() => copy(configSnippet, "config")}
                className="absolute top-2 right-2 inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-border bg-card/80 backdrop-blur text-xs text-muted-foreground hover:text-blue-600 hover:border-blue-500/40 transition-colors"
              >
                {copied === "config" ? (
                  <Check className="h-3.5 w-3.5 text-green-600" />
                ) : (
                  <Copy className="h-3.5 w-3.5" />
                )}
                复制
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* 个人访问令牌 */}
      <div className="bg-card rounded-2xl border border-border shadow-sm overflow-hidden">
        <div className="px-6 py-4 border-b border-border">
          <h3 className="text-base font-bold text-card-foreground flex items-center gap-2">
            <KeyRound className="h-5 w-5 text-blue-600 dark:text-blue-400" />
            个人访问令牌
          </h3>
        </div>

        <div className="p-6 space-y-5">
          {/* 刚生成的明文令牌（仅此一次可见） */}
          {newToken && (
            <div className="rounded-xl border border-amber-500/40 bg-amber-500/5 p-4">
              <div className="flex items-center gap-2 text-sm font-medium text-amber-700 dark:text-amber-400 mb-2">
                <AlertTriangle className="h-4 w-4" />
                请立即复制并妥善保存，此令牌只会显示这一次
              </div>
              <div className="flex items-center gap-2">
                <code className="flex-1 px-3 py-2 rounded-lg bg-background border border-border text-sm text-card-foreground font-mono break-all">
                  {newToken}
                </code>
                <button
                  onClick={() => copy(newToken, "new")}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-border text-sm text-muted-foreground hover:text-blue-600 hover:border-blue-500/40 transition-colors shrink-0"
                >
                  {copied === "new" ? (
                    <Check className="h-4 w-4 text-green-600" />
                  ) : (
                    <Copy className="h-4 w-4" />
                  )}
                  复制
                </button>
              </div>
              <button
                onClick={() => setNewToken(null)}
                className="mt-3 text-xs text-muted-foreground hover:text-card-foreground"
              >
                我已保存，隐藏
              </button>
            </div>
          )}

          {/* 生成表单 */}
          <div className="flex flex-col sm:flex-row gap-2 sm:items-end">
            <div className="flex-1">
              <label className="block text-xs font-medium text-muted-foreground mb-1.5">
                令牌名称
              </label>
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="如：Claude Desktop"
                maxLength={100}
                className="w-full px-3 py-2 rounded-lg bg-background border border-border text-sm text-card-foreground outline-none focus:border-blue-500/60 focus:ring-2 focus:ring-blue-500/15"
              />
            </div>
            <div className="sm:w-40">
              <label className="block text-xs font-medium text-muted-foreground mb-1.5">
                有效期
              </label>
              <select
                value={expiryIdx}
                onChange={(e) => setExpiryIdx(Number(e.target.value))}
                className="w-full px-3 py-2 rounded-lg bg-background border border-border text-sm text-card-foreground outline-none focus:border-blue-500/60 focus:ring-2 focus:ring-blue-500/15"
              >
                {EXPIRY_OPTIONS.map((opt, i) => (
                  <option key={opt.label} value={i}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
            <button
              onClick={createToken}
              disabled={creating}
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-blue-600 text-white text-sm font-medium hover:bg-blue-700 disabled:opacity-60 transition-colors"
            >
              {creating ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Plus className="h-4 w-4" />
              )}
              生成令牌
            </button>
          </div>

          {error && <div className="text-sm text-red-600">{error}</div>}

          {/* 令牌列表 */}
          <div className="border-t border-border pt-4">
            {loading ? (
              <div className="flex items-center gap-2 text-muted-foreground text-sm">
                <Loader2 className="h-4 w-4 animate-spin" />
                加载中…
              </div>
            ) : tokens.length === 0 ? (
              <div className="text-sm text-muted-foreground">
                还没有任何令牌。生成一枚以在 MCP 客户端中接入 NewsBox。
              </div>
            ) : (
              <div className="space-y-2">
                {tokens.map((t) => {
                  const expired =
                    !!t.expires_at &&
                    new Date(t.expires_at).getTime() < Date.now();
                  return (
                    <div
                      key={t.id}
                      className="flex items-center gap-3 px-4 py-3 rounded-xl border border-border bg-muted/40"
                    >
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-medium text-card-foreground truncate">
                            {t.name}
                          </span>
                          <code className="text-[11px] text-muted-foreground font-mono">
                            {t.token_prefix}…
                          </code>
                          {expired && (
                            <span className="text-[11px] px-1.5 py-0.5 rounded bg-red-500/10 text-red-600">
                              已过期
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-muted-foreground mt-0.5">
                          创建 {formatDate(t.created_at)} · 最近使用{" "}
                          {t.last_used_at ? formatDate(t.last_used_at) : "从未"} · 过期{" "}
                          {t.expires_at ? formatDate(t.expires_at) : "永不"}
                        </div>
                      </div>
                      <button
                        onClick={() => revokeToken(t.id)}
                        className={cn(
                          "inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs transition-colors shrink-0",
                          "text-muted-foreground hover:text-red-600 hover:bg-red-500/10"
                        )}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        吊销
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <p className="text-[11px] text-muted-foreground/70 leading-relaxed">
            令牌等同于你的账户凭据，可采集、读写你的笔记。请勿分享或提交到代码仓库；一旦泄露请立即吊销。
            服务端只保存令牌的哈希，明文无法找回。
          </p>
        </div>
      </div>
    </div>
  );
}
