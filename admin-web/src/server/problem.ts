/** Lỗi do chính máy chủ web sinh ra, cùng dạng RFC 9457 với Backend. */
export function problem(
  status: number,
  code: string,
  detail: string,
  context: { instance: string; correlationId: string },
  headers: Record<string, string> = {},
): Response {
  return new Response(
    JSON.stringify({
      type: `urn:smartinventory:problem:${code.toLowerCase().replaceAll("_", "-")}`,
      title: detail,
      status,
      detail,
      instance: context.instance,
      code,
      requestId: context.correlationId,
    }),
    {
      status,
      headers: {
        "Content-Type": "application/problem+json",
        "Cache-Control": "no-store",
        "X-Request-Id": context.correlationId,
        ...headers,
      },
    },
  );
}
