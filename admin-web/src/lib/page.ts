/** Phân trang của Backend (docs/28 mục 1.3). `page` đếm từ 0. */
export type Page<T> = { items: T[]; page: number; size: number; totalItems: number; totalPages: number };
