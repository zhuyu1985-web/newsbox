-- 031_add_access_tokens.sql
-- 个人访问令牌（Personal Access Token, PAT）
-- 供 MCP Server / 外部 API 客户端以 `Authorization: Bearer nbx_...` 方式认证。
-- 安全模型：数据库只存 token 的 sha256 hash（token_hash），绝不存明文。
-- 明文仅在生成瞬间返回给用户一次，之后无法找回；丢失只能重新生成。

CREATE TABLE access_tokens (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,

  name text NOT NULL,                 -- 用户可读的令牌名称（如 "Claude Desktop"）
  token_hash text NOT NULL UNIQUE,    -- sha256(明文 token)，查找 & 校验用
  token_prefix text NOT NULL,         -- 明文前若干位（如 "nbx_ab12cd"），仅用于列表展示区分

  scopes text[] NOT NULL DEFAULT '{}',-- 预留：细粒度权限范围；空数组=全部能力

  last_used_at timestamptz,           -- 最近一次成功认证时间（异步刷新）
  expires_at timestamptz,             -- NULL = 永不过期
  created_at timestamptz NOT NULL DEFAULT now(),
  revoked_at timestamptz              -- 软吊销时间；非 NULL 即失效
);

CREATE INDEX access_tokens_user_idx ON access_tokens(user_id);
CREATE INDEX access_tokens_hash_idx ON access_tokens(token_hash);

-- RLS：这些策略约束「用户经自己的 RLS 客户端」访问（设置页 UI）。
-- 令牌校验走 service-role 客户端（绕 RLS），因此不受这些策略限制。
ALTER TABLE access_tokens ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can view their own tokens"
  ON access_tokens FOR SELECT
  USING (auth.uid() = user_id);

CREATE POLICY "Users can create their own tokens"
  ON access_tokens FOR INSERT
  WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users can update their own tokens"
  ON access_tokens FOR UPDATE
  USING (auth.uid() = user_id);

CREATE POLICY "Users can delete their own tokens"
  ON access_tokens FOR DELETE
  USING (auth.uid() = user_id);

COMMENT ON TABLE access_tokens IS '个人访问令牌（PAT），供 MCP / 外部 API 以 Bearer 认证；只存 sha256 hash，不存明文';
COMMENT ON COLUMN access_tokens.token_hash IS 'sha256(明文 token)；明文只在生成时返回一次';
COMMENT ON COLUMN access_tokens.token_prefix IS '明文前缀（如 nbx_ab12cd），仅用于 UI 展示区分，无安全作用';
COMMENT ON COLUMN access_tokens.revoked_at IS '软吊销时间；非 NULL 即令牌失效';
