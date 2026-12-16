import type { QueryClient } from "@tanstack/react-query";
import { apiFetch } from "./api";
import { INVENTORY_KEY, withQuery } from "./inventory";
import type { Page } from "./page";

/** Danh mục (đợt 4.3). Khóa riêng, không dùng chung với `["inventory", ...]` (docs/43 mục 10). */
export const CATALOG_KEY = "catalog";

export type Supplier = { id: number; name: string; leadTimeDays: number | null; active: boolean };

/** Nội dung PUT/POST nhà cung cấp. PUT thay toàn bộ: `leadTimeDays: null` là xóa giá trị. */
export type SupplierPayload = { name: string; leadTimeDays: number | null };

export const supplierKey = (id: number) => [CATALOG_KEY, "supplier", id] as const;
export const SUPPLIER_LISTS_KEY = [CATALOG_KEY, "suppliers"] as const;

export function toPayload(supplier: Supplier): SupplierPayload {
  return { name: supplier.name, leadTimeDays: supplier.leadTimeDays };
}

export function samePayload(a: SupplierPayload, b: SupplierPayload): boolean {
  return a.name === b.name && a.leadTimeDays === b.leadTimeDays;
}

const MAX_LOOKUP_PAGES = 20;

/**
 * Tìm nhà cung cấp theo tên đúng từng chữ (Backend so khớp chính xác sau khi cắt khoảng trắng).
 * `q` của API là chuỗi con không phân biệt hoa thường nên có thể trả nhiều dòng; đọc tiếp các trang sau nếu chưa thấy.
 */
export async function findSuppliersNamed(name: string, signal?: AbortSignal): Promise<{ exact: Supplier | null; similar: Supplier[] }> {
  const wanted = name.toLowerCase();
  const similar: Supplier[] = [];
  for (let page = 0; page < MAX_LOOKUP_PAGES; page += 1) {
    const result = await apiFetch<Page<Supplier>>(withQuery("/api/suppliers", { q: name, size: 100, page }), { signal });
    for (const item of result.items) {
      if (item.name === name) return { exact: item, similar };
      if (item.name.toLowerCase() === wanted) similar.push(item);
    }
    if (page + 1 >= result.totalPages) break;
  }
  return { exact: null, similar };
}

/** Sau khi ghi thành công: bản ghi mới nhất vào cache chi tiết, các danh sách tải lại khi mở. */
export function applySupplier(client: QueryClient, supplier: Supplier): void {
  client.setQueryData(supplierKey(supplier.id), supplier);
  void client.invalidateQueries({ queryKey: SUPPLIER_LISTS_KEY });
  // Tồn kho và SKU đọc cùng danh mục; không để dữ liệu cũ nằm lại.
  void client.invalidateQueries({ queryKey: [INVENTORY_KEY] });
}

/** Bảng tra toàn bộ nhà cung cấp cho SKU. Nằm dưới `SUPPLIER_LISTS_KEY` nên mọi thao tác ghi NCC làm mới nó (docs/45 B10). */
export const SUPPLIER_OPTIONS_KEY = [CATALOG_KEY, "suppliers", "options"] as const;

export type SupplierOptions = { items: Supplier[]; /** Đã đọc hết, không bị cắt ở giới hạn trang. */ complete: boolean };

/** Gom tối đa 20 trang (Q14). Vượt thì `complete = false`: người dùng được báo, không đoán tên. */
export async function fetchSupplierOptions(signal?: AbortSignal): Promise<SupplierOptions> {
  const items: Supplier[] = [];
  for (let page = 0; page < MAX_LOOKUP_PAGES; page += 1) {
    const result = await apiFetch<Page<Supplier>>(withQuery("/api/suppliers", { size: 100, page }), { signal });
    items.push(...result.items);
    if (page + 1 >= result.totalPages) return { items, complete: true };
  }
  return { items, complete: false };
}
