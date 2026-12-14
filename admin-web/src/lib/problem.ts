export type FieldError = { field: string; message: string; row?: number };

/** Lỗi RFC 9457 từ Backend hoặc máy chủ web. Phân nhánh theo `code`. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    readonly detail: string,
    /** Mã dò log (`X-Request-Id`), khác `requestId` idempotency. */
    readonly correlationId: string | null = null,
    readonly errors: FieldError[] = [],
    readonly retryAfterSeconds: number | null = null,
    /** Trường mở rộng ở cấp ngoài cùng (`items`, `skuIds`...). */
    readonly extensions: Record<string, unknown> = {},
  ) {
    super(detail);
    this.name = "ApiError";
  }

  fieldError(field: string): string | undefined {
    const messages = this.errors.filter((item) => item.field === field).map((item) => item.message);
    return messages.length > 0 ? messages.join("; ") : undefined;
  }
}

const STANDARD = new Set(["type", "title", "status", "detail", "instance", "code", "requestId", "errors"]);

export async function toApiError(response: Response): Promise<ApiError> {
  let body: Record<string, unknown> = {};
  try {
    const parsed: unknown = await response.json();
    if (parsed && typeof parsed === "object") body = parsed as Record<string, unknown>;
  } catch {
    // Không phải JSON: dùng thông báo chung bên dưới.
  }
  const text = (value: unknown) => (typeof value === "string" && value ? value : null);
  const retryAfter = Number(response.headers.get("retry-after"));
  return new ApiError(
    response.status,
    text(body.code) ?? "UNKNOWN",
    text(body.detail) ?? text(body.title) ?? `Máy chủ trả lỗi ${response.status}.`,
    text(body.requestId) ?? response.headers.get("x-request-id"),
    Array.isArray(body.errors) ? (body.errors as FieldError[]) : [],
    Number.isFinite(retryAfter) && retryAfter > 0 ? Math.ceil(retryAfter) : null,
    Object.fromEntries(Object.entries(body).filter(([key]) => !STANDARD.has(key))),
  );
}
