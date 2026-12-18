import { describe, expect, it, vi } from "vitest";
import type { Lot } from "@/lib/inventory";
import type { Page } from "@/lib/page";
import { fetchAllLots, LOT_PAGE_SIZE, MAX_LOT_PAGES } from "@/lib/sku-lots";

const lot = (lotId: number) => ({ lotId, lotCode: `L${lotId}`, skuId: 5, quantity: "123456789012123456" }) as unknown as Lot;
const page = (items: Lot[], index: number, totalPages: number): Page<Lot> => ({ items, page: index, size: LOT_PAGE_SIZE, totalItems: 0, totalPages });

describe("đọc hết các trang lô của SKU", () => {
  it("gộp mọi trang, không dừng ở trang đầu; mỗi lần gọi đúng skuId, size và page", async () => {
    const pages = [page([lot(1), lot(2)], 0, 3), page([lot(3)], 1, 3), page([lot(4)], 2, 3)];
    const read = vi.fn(async (path: string) => pages[Number(new URL(path, "http://x").searchParams.get("page"))]!);
    const lots = await fetchAllLots(5, undefined, read);
    expect(lots.map((item) => item.lotId)).toEqual([1, 2, 3, 4]);
    expect(read.mock.calls.map(([path]) => path)).toEqual([
      "/api/inventory/lots?skuId=5&size=100&page=0",
      "/api/inventory/lots?skuId=5&size=100&page=1",
      "/api/inventory/lots?skuId=5&size=100&page=2",
    ]);
  });

  it("đủ 100 lô đầu rồi mới có trang 2 thì lô thứ 101 vẫn có mặt", async () => {
    const first = Array.from({ length: 100 }, (_, i) => lot(i + 1));
    const read = async (path: string) => (path.endsWith("page=0") ? page(first, 0, 2) : page([lot(101)], 1, 2));
    const lots = await fetchAllLots(5, undefined, read);
    expect(lots).toHaveLength(101);
    expect(lots.at(-1)!.lotId).toBe(101);
  });

  it("không có lô: một lần gọi, danh sách rỗng; số lượng 18 chữ số được giữ nguyên", async () => {
    const read = vi.fn(async () => page([], 0, 0));
    expect(await fetchAllLots(5, undefined, read)).toEqual([]);
    expect(read).toHaveBeenCalledTimes(1);
    const one = await fetchAllLots(5, undefined, async () => page([lot(1)], 0, 1));
    expect(one[0]!.quantity).toBe("123456789012123456");
  });

  it("totalPages bất thường: báo lỗi chứ không cắt bớt âm thầm hay lặp vô hạn", async () => {
    const read = async () => page([lot(1)], 0, 10_000);
    await expect(fetchAllLots(5, undefined, read)).rejects.toThrow(String(MAX_LOT_PAGES * LOT_PAGE_SIZE));
  });

  it("trang rỗng giữa chừng thì dừng", async () => {
    const read = vi.fn(async (path: string) => (path.endsWith("page=0") ? page([lot(1)], 0, 5) : page([], 1, 5)));
    expect(await fetchAllLots(5, undefined, read)).toHaveLength(1);
    expect(read).toHaveBeenCalledTimes(2);
  });
});
