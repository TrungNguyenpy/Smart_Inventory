import { QueryCache, QueryClient, type Query } from "@tanstack/react-query";
import { ApiError } from "@/lib/problem";
import { advanceSessionEpoch } from "@/lib/session-events";

const TRANSIENT = new Set([0, 502, 503, 504]);

export function createQueryClient(): QueryClient {
  const client: QueryClient = new QueryClient({
    queryCache: new QueryCache({
      // Vai trò đọc lại ở mỗi request: bị 403 FORBIDDEN thì lấy lại để menu khớp.
      onError: (error) => {
        if (error instanceof ApiError && error.code === "FORBIDDEN") void client.invalidateQueries({ queryKey: ["me"] });
      },
    }),
    defaultOptions: {
      queries: {
        staleTime: 30_000,
        networkMode: "always",
        retry: (count, error) => count < 1 && error instanceof ApiError && TRANSIENT.has(error.status),
      },
      // Request ghi không bao giờ tự gửi lại.
      mutations: { retry: false, networkMode: "always" },
    },
  });
  return client;
}

/** Bỏ mọi thứ của phiên hiện tại: phản hồi đang bay, query đang chạy, cache. */
export function discardSessionData(client: QueryClient): void {
  advanceSessionEpoch();
  void client.cancelQueries();
  client.clear();
}

/**
 * Vai trò của chính tài khoản này vừa đổi (ví dụ MANAGER thành STAFF): dữ liệu tải theo quyền cũ (như giá nhập)
 * không được nằm lại. Phản hồi đang bay của quyền cũ bị loại, mọi query trừ `["me"]` về trạng thái ban đầu,
 * query đang hiển thị tải lại theo quyền mới.
 */
export function discardRoleScopedData(client: QueryClient): void {
  advanceSessionEpoch();
  const scoped = { predicate: (query: Query) => query.queryKey[0] !== "me" };
  void client.cancelQueries(scoped);
  void client.resetQueries(scoped);
}
