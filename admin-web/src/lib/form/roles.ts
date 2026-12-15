import type { Role } from "@/lib/auth";

/** OWNER và MANAGER ghi danh mục; STAFF chỉ đọc. Chỉ để ẩn nút: Backend là nơi quyết định (docs/42 mục 3.1). */
export const canManageCatalog = (role: Role): boolean => role === "OWNER" || role === "MANAGER";
