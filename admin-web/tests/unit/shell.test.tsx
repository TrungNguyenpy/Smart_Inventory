import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { breadcrumbsFor, navFor } from "@/components/shell/nav";
import { SidebarNav } from "@/components/shell/sidebar-nav";

const labels = (role: "OWNER" | "MANAGER" | "STAFF") => navFor(role).flatMap((group) => group.items.map((item) => item.label));

describe("menu theo vai trò", () => {
  it("chủ sở hữu thấy đủ, quản lý không có Người dùng", () => {
    expect(labels("OWNER")).toContain("Người dùng");
    expect(labels("MANAGER")).toEqual(labels("OWNER").filter((label) => label !== "Người dùng"));
  });

  it("nhân viên không thấy mục của quản lý", () => {
    for (const hidden of ["Người dùng", "Tồn đầu", "Đảo phiếu", "Gợi ý nhập", "Import CSV", "Nhật ký"]) {
      expect(labels("STAFF")).not.toContain(hidden);
    }
    expect(labels("STAFF")).toContain("Nhập kho");
  });

  it("tất cả mục đã triển khai là link", () => {
    render(<SidebarNav role="OWNER" pathname="/" />);
    expect(screen.getAllByRole("link").map((link) => link.textContent)).toEqual(["Tổng quan", "Cảnh báo", "Tồn kho", "Chứng từ", "Nhập kho", "Xuất kho", "Hủy hàng", "Tồn đầu", "Kiểm kê", "Đảo phiếu", "Gợi ý nhập", "Đơn đã đặt", "SKU", "Nhà cung cấp", "Import CSV", "Người dùng", "Nhật ký"]);
    expect(screen.getByRole("link", { name: "Import CSV" }).getAttribute("href")).toBe("/imports");
    expect(screen.queryByTitle(/Chưa triển khai/)).toBeNull();
  });

  it("mọi vai trò thấy Nhà cung cấp; trang con vẫn đánh dấu mục này", () => {
    for (const role of ["OWNER", "MANAGER", "STAFF"] as const) expect(labels(role)).toContain("Nhà cung cấp");
    render(<SidebarNav role="STAFF" pathname="/suppliers/5/edit" />);
    expect(screen.getByRole("link", { name: "Nhà cung cấp" }).getAttribute("aria-current")).toBe("page");
  });

  it("mọi vai trò thấy SKU danh mục; trang con vẫn đánh dấu mục này, không nhầm với Tồn kho", () => {
    for (const role of ["OWNER", "MANAGER", "STAFF"] as const) expect(labels(role)).toContain("SKU");
    render(<SidebarNav role="STAFF" pathname="/skus/5/edit" />);
    expect(screen.getByRole("link", { name: "SKU" }).getAttribute("aria-current")).toBe("page");
    expect(screen.getByRole("link", { name: "Tồn kho" }).getAttribute("aria-current")).toBeNull();
  });

  it("trang chi tiết SKU vẫn đánh dấu mục Tồn kho", () => {
    render(<SidebarNav role="STAFF" pathname="/inventory/12" />);
    expect(screen.getByRole("link", { name: "Tồn kho" }).getAttribute("aria-current")).toBe("page");
    expect(screen.getByRole("link", { name: "Tổng quan" }).getAttribute("aria-current")).toBeNull();
  });

  it("breadcrumb theo đường dẫn", () => {
    expect(breadcrumbsFor("/")).toEqual(["Tổng quan"]);
    expect(breadcrumbsFor("/account/password")).toEqual(["Tài khoản", "Đổi mật khẩu"]);
    expect(breadcrumbsFor("/inventory")).toEqual(["Tra cứu", "Tồn kho"]);
    expect(breadcrumbsFor("/inventory/12")).toEqual(["Tra cứu", "Tồn kho", "Chi tiết SKU"]);
    expect(breadcrumbsFor("/suppliers")).toEqual(["Danh mục", "Nhà cung cấp"]);
    expect(breadcrumbsFor("/suppliers/new")).toEqual(["Danh mục", "Nhà cung cấp", "Thêm mới"]);
    expect(breadcrumbsFor("/suppliers/5")).toEqual(["Danh mục", "Nhà cung cấp", "Chi tiết"]);
    expect(breadcrumbsFor("/suppliers/5/edit")).toEqual(["Danh mục", "Nhà cung cấp", "Sửa"]);
    expect(breadcrumbsFor("/skus")).toEqual(["Danh mục", "SKU"]);
    expect(breadcrumbsFor("/skus/new")).toEqual(["Danh mục", "SKU", "Thêm mới"]);
    expect(breadcrumbsFor("/skus/5")).toEqual(["Danh mục", "SKU", "Chi tiết"]);
    expect(breadcrumbsFor("/skus/5/edit")).toEqual(["Danh mục", "SKU", "Sửa"]);
    expect(breadcrumbsFor("/users")).toEqual(["Quản trị", "Người dùng"]);
    expect(breadcrumbsFor("/users/new")).toEqual(["Quản trị", "Người dùng", "Thêm mới"]);
    expect(breadcrumbsFor("/users/5")).toEqual(["Quản trị", "Người dùng", "Chi tiết"]);
  });
});
