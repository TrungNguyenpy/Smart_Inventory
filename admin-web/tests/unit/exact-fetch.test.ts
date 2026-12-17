import { afterEach, describe, expect, it, vi } from "vitest";
import { JsonNumber } from "@/lib/exact-json";
import { fetchExact, fetchGuarded, sendExact } from "@/lib/raw-fetch";

const reply = (body: string, status = 200, headers: Record<string, string> = {}) => {
  const fetch = vi.fn<(path: string, init?: RequestInit) => Promise<Response>>(async () => new Response(body, { status, headers }));
  vi.stubGlobal("fetch", fetch);
  return fetch;
};

afterEach(() => vi.unstubAllGlobals());

describe("đọc và gửi giữ chính xác", () => {
  it("fetchExact giữ số lượng, fetchGuarded chặn ID không an toàn", async () => {
    reply('{"items":[{"skuId":7,"quantity":9007199254740993}]}');
    await expect(fetchExact("/x")).resolves.toEqual({ items: [{ skuId: 7, quantity: "9007199254740993" }] });
    reply('{"id":9007199254740992}');
    await expect(fetchGuarded("/x")).rejects.toMatchObject({ code: "UNSAFE_ID", status: 200 });
  });

  it("sendExact gửi nguyên văn, kèm X-SI-User, đọc cờ gửi lại", async () => {
    const fetch = reply('{"id":5,"lines":[{"baseQty":123456789012123456}]}', 200, { "Idempotent-Replayed": "true" });
    const result = await sendExact("/api/receipts", { json: { enteredQty: new JsonNumber("123456789012.123456") }, userId: 3 });
    expect(result).toEqual({ data: { id: 5, lines: [{ baseQty: "123456789012123456" }] }, status: 200, replayed: true });
    expect(fetch.mock.calls[0]![1]).toMatchObject({ method: "POST", body: '{"enteredQty":123456789012.123456}', headers: { "X-SI-User": "3" } });
  });

  it("thân lỗi giữ số lượng nguyên văn", async () => {
    reply('{"code":"INSUFFICIENT_STOCK","detail":"Thiếu","items":[{"skuId":7,"requested":9007199254740993}]}', 409);
    await expect(sendExact("/api/issues", { json: {}, userId: 1 })).rejects.toMatchObject({
      code: "INSUFFICIENT_STOCK",
      status: 409,
      extensions: { items: [{ skuId: 7, requested: "9007199254740993" }] },
    });
  });

  it("ID trả về sau khi ghi không an toàn thì báo lỗi, không làm tròn", async () => {
    reply('{"id":9007199254740993}', 201);
    await expect(sendExact("/api/receipts", { json: {}, userId: 1 })).rejects.toMatchObject({ code: "UNSAFE_ID", status: 201 });
  });

  it("phản hồi thành công không đọc được và mất mạng đều thành lỗi rõ ràng, không tự gửi lại", async () => {
    reply("<html>", 200);
    await expect(sendExact("/x", { json: {}, userId: 1 })).rejects.toMatchObject({ code: "BAD_RESPONSE" });
    const fetch = vi.fn(async () => {
      throw new TypeError("offline");
    });
    vi.stubGlobal("fetch", fetch);
    await expect(sendExact("/x", { json: {}, userId: 1 })).rejects.toMatchObject({ code: "NETWORK_ERROR" });
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});
