/** Tiện ích dùng chung cho proxy và các route phiên. */

const CORRELATION_ID = /^[A-Za-z0-9._-]{8,64}$/;

/** Mã dò log (`X-Request-Id`). Không liên quan `requestId` idempotency trong body. */
export function correlationIdOf(request: Request): string {
  const given = request.headers.get("x-request-id");
  return given && CORRELATION_ID.test(given) ? given : crypto.randomUUID();
}

/** Request ghi phải đến từ một origin đã cấu hình. Không suy ra từ header `Host`. */
export function hasAllowedOrigin(request: Request, appOrigins: string[]): boolean {
  const origin = request.headers.get("origin");
  return origin !== null && appOrigins.includes(origin);
}

export function mediaType(request: Request): string {
  return (request.headers.get("content-type") ?? "").split(";")[0]!.trim().toLowerCase();
}

/** Đọc nguyên byte, dừng ngay khi vượt giới hạn. Trả `null` nếu quá lớn. */
export async function readLimited(request: Request, limit: number): Promise<Uint8Array<ArrayBuffer> | null> {
  const declared = Number(request.headers.get("content-length") ?? "0");
  if (declared > limit) return null;
  if (!request.body) return new Uint8Array(0);

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > limit) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  const body = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return body;
}
