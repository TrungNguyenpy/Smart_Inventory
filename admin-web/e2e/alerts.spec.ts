import { expect, test, type Page } from "@playwright/test";
import { createAccount, ownerCredentials, seedAlerts, type SeededAlerts } from "./support/backend";
import { signIn } from "./support/ui";

/** Đợt 4.2c: cảnh báo và Tổng quan. Chỉ đọc; dữ liệu được tạo qua API trước khi test. */
let data: SeededAlerts;

test.beforeAll(async () => {
  data = await seedAlerts();
});

const counts = (page: Page) => page.getByRole("table", { name: "Số cảnh báo theo loại" });
const alertRows = (page: Page) => page.getByRole("table", { name: "Cảnh báo" }).locator("tbody tr");
const inCategory = (type: string) => `/alerts?type=${type}&category=${encodeURIComponent(data.category)}`;

/** Số do Backend đếm, đọc qua proxy bằng phiên đang đăng nhập. */
async function backendCount(page: Page, type: string): Promise<number> {
  const response = await page.request.get(`/api/alerts?type=${type}&size=1`);
  expect(response.status()).toBe(200);
  return ((await response.json()) as { totalItems: number }).totalItems;
}

test("Tổng quan: số theo loại khớp Backend, bấm mở danh sách đã lọc", async ({ page }) => {
  await signIn(page, ownerCredentials());
  await expect(page.getByRole("heading", { name: "Tổng quan" })).toBeVisible();
  const table = counts(page);
  await expect(table.getByRole("row")).toHaveCount(7);
  await expect(table.getByText("Không tải được")).toHaveCount(0);

  const expected: Record<string, [string, string]> = {
    OUT_OF_STOCK: ["Hết hàng", "SKU"],
    EXPIRED: ["Hết hạn", "lô"],
    LOW_STOCK: ["Dưới tối thiểu", "SKU"],
    NEAR_EXPIRY: ["Cận hạn", "lô"],
    EXPIRY_RISK: ["Nguy cơ hết hạn", "lô"],
    REORDER: ["Cần đặt hàng", "SKU"],
  };
  for (const [type, [label, unit]] of Object.entries(expected)) {
    const total = await backendCount(page, type);
    const row = table.getByRole("row").filter({ has: page.getByRole("link", { name: label, exact: true }) });
    await expect(row).toContainText(`${total.toLocaleString("vi-VN")} ${unit}`);
  }
  // Dữ liệu vừa tạo làm mọi loại tạo được đều lớn hơn 0.
  for (const type of ["OUT_OF_STOCK", "LOW_STOCK", "NEAR_EXPIRY", "EXPIRY_RISK", "REORDER"]) expect(await backendCount(page, type)).toBeGreaterThan(0);

  await table.getByRole("link", { name: "Cận hạn", exact: true }).click();
  await expect(page).toHaveURL(/\/alerts\?type=NEAR_EXPIRY$/);
  await expect(page.getByRole("heading", { name: "Cảnh báo" })).toBeVisible();
  await expect(page.getByLabel("Loại")).toHaveValue("NEAR_EXPIRY");
  await expect(alertRows(page).first()).toBeVisible();
  expect(await alertRows(page).count()).toBeGreaterThan(0);
});

test("danh sách: mỗi loại hiện đúng SKU, lô, số lượng", async ({ page }) => {
  await signIn(page, ownerCredentials());

  await page.goto(inCategory("OUT_OF_STOCK"));
  await expect(alertRows(page)).toHaveCount(1);
  await expect(alertRows(page)).toContainText(data.codes.out);
  await expect(alertRows(page)).toContainText("Hết hàng");

  await page.goto(inCategory("LOW_STOCK"));
  await expect(alertRows(page)).toHaveCount(1);
  for (const text of [data.codes.low, "Dưới tối thiểu", "20.000", "50.000"]) await expect(alertRows(page)).toContainText(text);

  await page.goto(inCategory("NEAR_EXPIRY"));
  await expect(alertRows(page)).toHaveCount(1);
  for (const text of [data.codes.near, "ALT-GAN", "10.000", "Còn 3 ngày"]) await expect(alertRows(page)).toContainText(text);

  // Mức tiêu thụ tay 1.000/ngày, lô 100.000 hạn sau 30 ngày: Backend ước tính phần không dùng kịp.
  await page.goto(inCategory("EXPIRY_RISK"));
  await expect(alertRows(page)).toHaveCount(1);
  for (const text of [data.codes.risk, "ALT-XA", "100.000", "Nguy cơ hết hạn"]) await expect(alertRows(page)).toContainText(text);
  await expect(page.getByRole("columnheader", { name: "SL có nguy cơ hết hạn" })).toBeVisible();
  const response = await page.request.get(`/api/alerts?type=EXPIRY_RISK&category=${encodeURIComponent(data.category)}`);
  const risk = ((await response.json()) as { items: { wasteRiskQty: number | string }[] }).items[0]!.wasteRiskQty;
  expect(Number(risk)).toBeGreaterThan(0);

  await page.goto(inCategory("REORDER"));
  await expect(alertRows(page)).toHaveCount(1);
  await expect(alertRows(page)).toContainText(data.codes.reorder);
  await expect(alertRows(page)).toContainText("Cần đặt hàng");

  // Loại hết hạn: không có dữ liệu thật để tạo; chỉ kiểm tra danh sách mở được và rỗng với nhóm này.
  await page.goto(inCategory("EXPIRED"));
  await expect(page.getByText("Không có cảnh báo khớp bộ lọc")).toBeVisible();
});

test("bộ lọc và trang nằm trên URL, tải lại và Back giữ nguyên", async ({ page }) => {
  await signIn(page, ownerCredentials());
  await page.goto("/alerts");
  await page.getByLabel("Nhóm hàng (đúng tên)").fill(data.category.toLowerCase());
  await expect(page).toHaveURL(/category=/);
  await expect(alertRows(page)).toHaveCount(5);
  await page.getByLabel("Loại").selectOption("LOW_STOCK");
  await expect(page).toHaveURL(/type=LOW_STOCK/);
  await expect(alertRows(page)).toHaveCount(1);

  await page.reload();
  await expect(page.getByLabel("Loại")).toHaveValue("LOW_STOCK");
  await expect(alertRows(page)).toHaveCount(1);

  await alertRows(page).first().press("Enter");
  await expect(page).toHaveURL(new RegExp(`/inventory/${data.lowId}$`));
  await page.goBack();
  await expect(page).toHaveURL(/type=LOW_STOCK/);
  await expect(alertRows(page)).toHaveCount(1);

  await page.getByRole("button", { name: "Xóa lọc" }).click();
  await expect(page).toHaveURL(/\/alerts$/);
});

test("liên kết từ chi tiết SKU và chip SKU", async ({ page }) => {
  await signIn(page, ownerCredentials());
  await page.goto(`/inventory/${data.nearId}`);
  await page.getByRole("link", { name: "Cảnh báo của SKU này" }).click();
  await expect(page).toHaveURL(new RegExp(`/alerts\\?skuId=${data.nearId}$`));
  await expect(page.getByRole("button", { name: "Bỏ lọc SKU" })).toContainText(data.codes.near);
  await expect(alertRows(page)).toHaveCount(1);
  await expect(alertRows(page)).toContainText("Cận hạn");
  await page.getByRole("button", { name: "Bỏ lọc SKU" }).click();
  await expect(page).toHaveURL(/\/alerts$/);
});

test("lỗi của một loại không ảnh hưởng loại khác, thử lại được", async ({ page }) => {
  await signIn(page, ownerCredentials());
  let fail = true;
  await page.route("**/api/alerts?type=LOW_STOCK&size=1", (route) => (fail ? route.fulfill({ status: 500, json: { code: "INTERNAL", detail: "Lỗi giả lập." } }) : route.continue()));
  await page.getByRole("button", { name: "Làm mới" }).click();
  const table = counts(page);
  await expect(table.getByText("Không tải được")).toHaveCount(1);
  await expect(table.getByRole("row").filter({ hasText: "Cận hạn" })).toContainText("lô");
  fail = false;
  await table.getByRole("button", { name: "Thử lại Dưới tối thiểu" }).click();
  await expect(table.getByText("Không tải được")).toHaveCount(0);
});

test("nhân viên không thấy và không gọi REORDER, kể cả mở thẳng URL", async ({ page }) => {
  const requested: string[] = [];
  page.on("request", (request) => {
    if (request.url().includes("/api/alerts")) requested.push(request.url());
  });
  await signIn(page, await createAccount("STAFF"));
  const table = counts(page);
  await expect(table.getByRole("row")).toHaveCount(6);
  await expect(table.getByRole("link", { name: "Cần đặt hàng" })).toHaveCount(0);
  await expect(table.getByText("Không tải được")).toHaveCount(0);

  await page.goto("/alerts?type=REORDER");
  await expect(page.getByText("Loại cảnh báo này chỉ dành cho Chủ kho và Quản lý")).toBeVisible();
  await expect(page.getByRole("table", { name: "Cảnh báo" })).toHaveCount(0);
  await page.goto("/alerts");
  await expect(page.getByLabel("Loại").getByRole("option", { name: "Cần đặt hàng" })).toHaveCount(0);
  await expect(alertRows(page).first()).toBeVisible();
  expect(requested.filter((url) => url.includes("REORDER"))).toEqual([]);

  // Danh sách tất cả loại của STAFF không chứa REORDER trong response.
  const all = await page.request.get("/api/alerts?size=100");
  const types = ((await all.json()) as { items: { type: string }[] }).items.map((item) => item.type);
  expect(types).not.toContain("REORDER");
  // Backend trả trang rỗng cho STAFF khi lọc REORDER.
  const reorder = await page.request.get("/api/alerts?type=REORDER");
  expect(((await reorder.json()) as { totalItems: number }).totalItems).toBe(0);
});

test("quản lý thấy đủ 6 loại trên Tổng quan", async ({ page }) => {
  await signIn(page, await createAccount("MANAGER"));
  await expect(counts(page).getByRole("row")).toHaveCount(7);
  await expect(counts(page).getByRole("link", { name: "Cần đặt hàng" })).toBeVisible();
});

test("Tổng quan không tự tải lại khi trang lấy lại focus", async ({ page }) => {
  await signIn(page, ownerCredentials());
  await expect(counts(page).getByText("Không tải được")).toHaveCount(0);
  await expect(counts(page).getByRole("row")).toHaveCount(7);
  const seen: string[] = [];
  page.on("request", (request) => {
    if (request.url().includes("/api/alerts")) seen.push(request.url());
  });
  await page.evaluate(() => {
    window.dispatchEvent(new Event("focus"));
    document.dispatchEvent(new Event("visibilitychange"));
    window.dispatchEvent(new Event("online"));
  });
  await page.waitForTimeout(500);
  expect(seen).toEqual([]);
});
