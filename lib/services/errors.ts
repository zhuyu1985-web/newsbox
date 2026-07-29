// lib/services/errors.ts
// 供 service 层抛出带 HTTP 语义的业务错误；路由与 MCP 层据此映射状态码 / 工具错误。
export class ServiceError extends Error {
  status: number;
  code?: string;
  constructor(message: string, status = 400, code?: string) {
    super(message);
    this.name = "ServiceError";
    this.status = status;
    this.code = code;
  }
}

export function statusFromError(err: unknown): number {
  return err instanceof ServiceError ? err.status : 500;
}
