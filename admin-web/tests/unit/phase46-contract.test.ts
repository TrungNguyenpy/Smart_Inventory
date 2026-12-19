import { describe, expect, it } from "vitest";
import { isAllowed } from "@/server/allowlist";
import { breadcrumbsFor, navFor } from "@/components/shell/nav";
import { decodeExact } from "@/lib/exact-decode";
import { expectedDateProblem, isCalendarDate, isOpenOrder, todayVietnam, canChangeOrder, canManageOrders } from "@/lib/expected-orders";

const items = (role: "OWNER" | "MANAGER" | "STAFF") => navFor(role).flatMap((group) => group.items);

describe("4.6: menu theo vai trò", () => {
  it("OWNER và MANAGER thấy cả ba mục, đã bật; STAFF chỉ thấy Đơn đã đặt", () => {
    for (const role of ["OWNER", "MANAGER"] as const) {
      for (const [label, href] of [["Gợi ý nhập", "/replenishment"], ["Đơn đã đặt", "/expected-orders"], ["Nhật ký", "/audit-logs"]] as const) {
        const item = items(role).find((entry) => entry.label === label);
        expect(item?.href, label).toBe(href);
        expect(item?.batch, label).toBeUndefined();
      }
    }
    const staff = items("STAFF").map((entry) => entry.label);
    expect(staff).toContain("Đơn đã đặt");
    expect(staff).not.toContain("Gợi ý nhập");
    expect(staff).not.toContain("Nhật ký");
  });
  it("Import CSV vẫn chưa triển khai (đợt 4.7)", () => {
    expect(items("OWNER").find((entry) => entry.label === "Import CSV")?.batch).toBe("4.7");
  });
  it("breadcrumb", () => {
    expect(breadcrumbsFor("/replenishment")).toEqual(["Mua hàng", "Gợi ý nhập"]);
    expect(breadcrumbsFor("/replenishment/12")).toEqual(["Mua hàng", "Gợi ý nhập", "Chi tiết"]);
    expect(breadcrumbsFor("/expected-orders")).toEqual(["Mua hàng", "Đơn đã đặt"]);
    expect(breadcrumbsFor("/audit-logs")).toEqual(["Quản trị", "Nhật ký"]);
  });
});

describe("4.6: allowlist (không đổi) đủ endpoint cần dùng", () => {
  it.each([
    ["GET", "/api/replenishment/suggestions"], ["GET", "/api/replenishment/suggestions/5"],
    ["GET", "/api/expected-orders"], ["GET", "/api/expected-orders/9"], ["POST", "/api/expected-orders"],
    ["POST", "/api/expected-orders/9/reschedule"], ["POST", "/api/expected-orders/9/close"], ["GET", "/api/audit-logs"],
  ])("%s %s", (method, path) => expect(isAllowed(method, path)).toBe(true));
  it("không có đường ghi nhật ký hay xóa đơn", () => {
    for (const [method, path] of [["POST", "/api/audit-logs"], ["DELETE", "/api/expected-orders/9"], ["PUT", "/api/expected-orders/9"], ["POST", "/api/replenishment/suggestions"]] as const) expect(isAllowed(method, path)).toBe(false);
  });
});

describe("4.6: số chính xác", () => {
  it("số lượng gợi ý nhập và đơn đặt giữ đúng từng chữ số (số nguyên và thập phân)", () => {
    const text = '{"usableQty":123456789012345678.123,"onOrderQty":9223372036854775807,"suggestedQty":24000,"dailyUsage":2000.5,"orderedQty":9007199254740993,"remainingQty":0,"shortageRatio":0.1234567890123456789,"validDays":20,"windowDays":28}';
    const data = decodeExact<Record<string, unknown>>(text);
    expect(data).toEqual({
      usableQty: "123456789012345678.123", onOrderQty: "9223372036854775807", suggestedQty: 24000, dailyUsage: 2000.5, orderedQty: "9007199254740993",
      remainingQty: 0, shortageRatio: "0.1234567890123456789", validDays: 20, windowDays: 28,
    });
  });
  it("ID đơn và SKU vẫn được kiểm an toàn", () => {
    expect(() => decodeExact('{"id":9007199254740993}')).toThrow();
    expect(() => decodeExact('{"expectedOrderId":9007199254740993}')).toThrow();
  });
});

describe("4.6: đơn đã đặt", () => {
  it("ngày hôm nay theo giờ Việt Nam, qua nửa đêm UTC", () => {
    expect(todayVietnam(new Date("2026-12-19T16:59:59Z"))).toBe("2026-12-19");
    expect(todayVietnam(new Date("2026-12-19T17:00:00Z"))).toBe("2026-12-20");
  });
  it("kiểm ngày dự kiến", () => {
    const today = "2026-12-19";
    expect(expectedDateProblem("", today)).toBe("Chọn ngày dự kiến về");
    expect(expectedDateProblem("2026-02-31", today)).toBe("Ngày không hợp lệ");
    expect(expectedDateProblem("2026-12-18", today)).toBe("Không được trước hôm nay");
    expect(expectedDateProblem("2026-12-19", today)).toBeUndefined();
    expect(isCalendarDate("2028-02-29")).toBe(true);
    expect(isCalendarDate("2027-02-29")).toBe(false);
  });
  it("quyền nút: chỉ OWNER/MANAGER và chỉ đơn mở", () => {
    expect([canManageOrders("OWNER"), canManageOrders("MANAGER"), canManageOrders("STAFF")]).toEqual([true, true, false]);
    expect(canChangeOrder({ status: "OPEN" }, "MANAGER")).toBe(true);
    expect(canChangeOrder({ status: "CLOSED" }, "MANAGER")).toBe(false);
    expect(canChangeOrder({ status: "OPEN" }, "STAFF")).toBe(false);
  });
  it("chỉ nhận đúng dạng đơn đang mở", () => {
    expect(isOpenOrder({ id: 1, status: "OPEN", expectedDate: "2026-12-20", remainingQty: 5, sku: {} })).toBe(true);
    expect(isOpenOrder({ id: 5, code: "SUA-01" })).toBe(false);
    expect(isOpenOrder({ id: 1, status: "CLOSED", expectedDate: "2026-12-20", remainingQty: 5, sku: {} })).toBe(false);
    expect(isOpenOrder(null)).toBe(false);
  });
});
