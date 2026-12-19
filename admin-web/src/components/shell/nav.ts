import type { Role } from "@/lib/auth";

/** `batch` có giá trị nghĩa là chưa triển khai: hiện mờ kèm số đợt, không bấm được. */
export type NavItem = { label: string; href: string; roles?: Role[]; batch?: string };
export type NavGroup = { title: string | null; items: NavItem[] };

const MANAGE: Role[] = ["OWNER", "MANAGER"];

/** Theo bảng phân quyền `docs/29` mục 4. Ẩn menu chỉ để tiện dùng; Backend vẫn kiểm quyền. */
const GROUPS: NavGroup[] = [
  { title: null, items: [{ label: "Tổng quan", href: "/" }] },
  {
    title: "Tra cứu",
    items: [
      { label: "Cảnh báo", href: "/alerts" },
      { label: "Tồn kho", href: "/inventory" },
      { label: "Chứng từ", href: "/documents" },
    ],
  },
  {
    title: "Ghi kho",
    items: [
      { label: "Nhập kho", href: "/receipts/new" },
      { label: "Xuất kho", href: "/issues/new" },
      { label: "Hủy hàng", href: "/wastes/new" },
      { label: "Tồn đầu", href: "/openings/new", roles: MANAGE },
      { label: "Kiểm kê", href: "/stocktakes" },
      { label: "Đảo phiếu", href: "/reversals", roles: MANAGE },
    ],
  },
  {
    title: "Mua hàng",
    items: [
      { label: "Gợi ý nhập", href: "/replenishment", roles: MANAGE },
      { label: "Đơn đã đặt", href: "/expected-orders" },
    ],
  },
  {
    title: "Danh mục",
    items: [
      { label: "SKU", href: "/skus" },
      { label: "Nhà cung cấp", href: "/suppliers" },
      { label: "Import CSV", href: "/imports", roles: MANAGE, batch: "4.7" },
    ],
  },
  {
    title: "Quản trị",
    items: [
      { label: "Người dùng", href: "/users", roles: ["OWNER"] },
      { label: "Nhật ký", href: "/audit-logs", roles: MANAGE },
    ],
  },
];

export function navFor(role: Role): NavGroup[] {
  return GROUPS.map((group) => ({ ...group, items: group.items.filter((item) => !item.roles || item.roles.includes(role)) })).filter(
    (group) => group.items.length > 0,
  );
}

/** Trang đã triển khai nhưng không nằm trên menu. */
const EXTRA: Record<string, string[]> = { "/account/password": ["Tài khoản", "Đổi mật khẩu"] };

/** Trang con (ví dụ chi tiết SKU) vẫn thuộc mục menu cha. */
export function isWithin(pathname: string, href: string): boolean {
  return pathname === href || (href !== "/" && pathname.startsWith(`${href}/`));
}

export function breadcrumbsFor(pathname: string): string[] {
  if (EXTRA[pathname]) return EXTRA[pathname];
  if (/^\/inventory\/\d+$/.test(pathname)) return ["Tra cứu", "Tồn kho", "Chi tiết SKU"];
  if (/^\/documents\/\d+$/.test(pathname)) return ["Tra cứu", "Chứng từ", "Chi tiết phiếu"];
  if (/^\/replenishment\/\d+$/.test(pathname)) return ["Mua hàng", "Gợi ý nhập", "Chi tiết"];
  if (pathname === "/stocktakes/new") return ["Ghi kho", "Kiểm kê", "Tạo đợt"];
  if (/^\/stocktakes\/\d+$/.test(pathname)) return ["Ghi kho", "Kiểm kê", "Đếm"];
  if (/^\/stocktakes\/\d+\/review$/.test(pathname)) return ["Ghi kho", "Kiểm kê", "Duyệt"];
  if (pathname === "/suppliers/new") return ["Danh mục", "Nhà cung cấp", "Thêm mới"];
  if (/^\/suppliers\/\d+$/.test(pathname)) return ["Danh mục", "Nhà cung cấp", "Chi tiết"];
  if (/^\/suppliers\/\d+\/edit$/.test(pathname)) return ["Danh mục", "Nhà cung cấp", "Sửa"];
  if (pathname === "/users/new") return ["Quản trị", "Người dùng", "Thêm mới"];
  if (/^\/users\/\d+$/.test(pathname)) return ["Quản trị", "Người dùng", "Chi tiết"];
  if (pathname === "/skus/new") return ["Danh mục", "SKU", "Thêm mới"];
  if (/^\/skus\/\d+$/.test(pathname)) return ["Danh mục", "SKU", "Chi tiết"];
  if (/^\/skus\/\d+\/edit$/.test(pathname)) return ["Danh mục", "SKU", "Sửa"];
  for (const group of GROUPS) {
    const item = group.items.find((entry) => entry.href === pathname);
    if (item) return group.title ? [group.title, item.label] : [item.label];
  }
  return ["Không tìm thấy"];
}
