import { ERRORS, type ErrorCode } from "@/domain/errors";

export class ApiError extends Error {
  status: number;
  code: ErrorCode;

  constructor(code: ErrorCode, status = 400, message?: string) {
    super(message || ERRORS[code]);
    this.code = code;
    this.status = status;
  }
}

export function apiFail(error: unknown) {
  if (error instanceof ApiError) {
    return { status: error.status, body: { ok: false as const, error: { code: error.code, message: error.message } } };
  }
  const message = error instanceof Error ? error.message : "未知错误";
  return { status: 500, body: { ok: false as const, error: { code: "ERR-VERSION-001" as const, message } } };
}
