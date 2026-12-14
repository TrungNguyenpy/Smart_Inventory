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

  it("mục chưa triển khai không phải link và có chú thích", () => {
    render(<SidebarNav role="OWNER" pathname="/" />);
    expect(screen.getAllByRole("link").map((link) => link.textContent)).toEqual(["Tổng quan"]);
    const item = screen.getAllByTitle("Chưa triển khai, dự kiến đợt 4.2")[0]!;
    expect(item.getAttribute("aria-disabled")).toBe("true");
  });

  it("breadcrumb theo đường dẫn", () => {
    expect(breadcrumbsFor("/")).toEqual(["Tổng quan"]);
    expect(breadcrumbsFor("/account/password")).toEqual(["Tài khoản", "Đổi mật khẩu"]);
  });
});
