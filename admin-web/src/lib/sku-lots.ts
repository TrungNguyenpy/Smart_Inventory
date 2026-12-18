import type { Lot } from "./inventory";
import { withQuery } from "./inventory";
import type { Page } from "./page";
import { fetchExact } from "./raw-fetch";

/** Kích thước trang lớn nhất Backend nhận (`Paging.MAX_SIZE`). */
export const LOT_PAGE_SIZE = 100;
/** Chặn vòng lặp vô hạn nếu Backend trả `totalPages` bất thường. */
export const MAX_LOT_PAGES = 50;

type PageReader = (path: string, signal?: AbortSignal) => Promise<Page<Lot>>;

/**
 * Đọc **hết các trang** lô còn tồn của một SKU (mặc định Backend chỉ trả lô còn tồn). Không dừng ở 100 lô đầu.
 * Thứ tự theo Backend. Số lượng và ID đã giải mã chính xác. Quá `MAX_LOT_PAGES` thì báo lỗi thay vì cắt bớt âm thầm.
 */
export async function fetchAllLots(skuId: number, signal?: AbortSignal, read: PageReader = fetchExact<Page<Lot>>): Promise<Lot[]> {
  const out: Lot[] = [];
  for (let page = 0; ; page += 1) {
    if (page >= MAX_LOT_PAGES) throw new Error(`SKU có hơn ${MAX_LOT_PAGES * LOT_PAGE_SIZE} lô còn tồn; không tải hết được danh sách lô.`);
    const result = await read(withQuery("/api/inventory/lots", { skuId, size: LOT_PAGE_SIZE, page }), signal);
    out.push(...result.items);
    if (page + 1 >= result.totalPages || result.items.length === 0) return out;
  }
}
