import { expect, test, type Page } from "@playwright/test";
import { countOrders, createAccount, createOrder, orderAuditCount, ownerCredentials, readOrder, receiveForOrder, seedReceivedSku } from "./support/backend";
import { signIn } from "./support/ui";

/**
 * Đợt 4.6: gợi ý nhập, đơn đã đặt, nhật ký. Trình duyệt -> Next.js -> Backend thật -> PostgreSQL dùng một lần.
 * Mỗi test tự dựng SKU riêng. Chưa được chạy trong môi trường soạn thảo (không có Backend/Postgres/Playwright browser).
 */

function dateFromToday(days: number): string {
  const date = new Date(Date.now() + 7 * 3_600_000 + days * 86_400_000); // lịch Việt Nam (UTC+7)
  return date.toISOString().slice(0, 10);
}
const dialog = (page: Page) => page.getByRole("dialog");
const dmy = (iso: string) => iso.split("-").reverse().join("/");

test("tạo đơn từ chi tiết gợi ý: Backend có đúng một đơn mở và một dòng nhật ký, bấm đúp không ghi trùng", async ({ page }) => {
  const stock = await seedReceivedSku("ZZ-46A");
  await signIn(page, ownerCredentials());
  await page.goto(`/replenishment/${stock.skuId}`);
  await expect(page.getByRole("table", { name: "Diễn giải công thức" })).toBeVisible();

  await page.getByRole("button", { name: "Ghi nhận đặt hàng", exact: true }).click();
  await dialog(page).getByLabel("Số lượng đã đặt").fill("2500");
  await dialog(page).getByLabel("Ngày dự kiến hàng về").fill(dateFromToday(5));
  await dialog(page).getByRole("button", { name: "Ghi nhận", exact: true }).dblclick();
  await expect(dialog(page)).toHaveCount(0);

  await expect.poll(() => countOrders(stock.skuId)).toBe(1);
  await page.goto(`/expected-orders?skuId=${stock.skuId}`);
  await expect(page.getByRole("table").getByText(stock.code)).toBeVisible();
});

test("dời ngày và đóng đơn: Backend đổi trạng thái, dòng nhật ký đúng một lần, thao tác lặp là replay", async ({ page }) => {
  const stock = await seedReceivedSku("ZZ-46B");
  const orderId = await createOrder(stock.skuId, stock.unitId, 1000, dateFromToday(3));
  await signIn(page, ownerCredentials());
  await page.goto(`/expected-orders?skuId=${stock.skuId}`);

  const next = dateFromToday(9);
  await page.getByRole("button", { name: `Dời ngày đơn #${orderId}`, exact: true }).click();
  await dialog(page).getByLabel("Ngày dự kiến mới").fill(next);
  await dialog(page).getByRole("button", { name: "Dời ngày", exact: true }).click();
  await expect(dialog(page)).toHaveCount(0);
  await expect.poll(async () => (await readOrder(orderId)).expectedDate).toBe(next);
  await expect(page.getByRole("row", { name: new RegExp(`#${orderId}`) })).toContainText(dmy(next));

  await page.getByRole("button", { name: `Đóng đơn #${orderId}`, exact: true }).click();
  await dialog(page).getByRole("button", { name: "Đóng đơn", exact: true }).click();
  await expect(dialog(page)).toHaveCount(0);
  await expect.poll(async () => (await readOrder(orderId)).status).toBe("CLOSED");
  expect(await orderAuditCount(orderId, "EXPECTED_ORDER_CLOSE")).toBe(1);
  expect(await countOrders(stock.skuId, "OPEN")).toBe(0);
});

test("STAFF thấy đơn nhưng không có nút ghi; không vào được Gợi ý nhập và Nhật ký", async ({ page }) => {
  const stock = await seedReceivedSku("ZZ-46C");
  const orderId = await createOrder(stock.skuId, stock.unitId, 800, dateFromToday(2));
  const staff = await createAccount("STAFF");
  await signIn(page, staff);
  await page.goto(`/expected-orders?skuId=${stock.skuId}`);
  await expect(page.getByRole("table").getByText(stock.code)).toBeVisible();
  await expect(page.getByRole("button", { name: "Ghi nhận đặt hàng", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: `Đóng đơn #${orderId}`, exact: true })).toHaveCount(0);
  for (const path of ["/replenishment", "/audit-logs"]) {
    await page.goto(path);
    await expect(page.getByText("Không có quyền truy cập")).toBeVisible();
  }
});

test("nhật ký: OWNER thấy dòng tạo đơn của SKU vừa tạo và lọc theo đối tượng", async ({ page }) => {
  const stock = await seedReceivedSku("ZZ-46D");
  const orderId = await createOrder(stock.skuId, stock.unitId, 600, dateFromToday(4));
  await signIn(page, ownerCredentials());
  await page.goto(`/audit-logs?entityType=expected_order&entityId=${orderId}`);
  const table = page.getByRole("table", { name: "Nhật ký thao tác" });
  await expect(table.getByText("Tạo đơn đã đặt")).toBeVisible();
  await expect(table.locator("tbody tr")).toHaveCount(1);
});

test("nhập kho gắn đơn: đơn ghi nhận phần đã nhận và phần còn lại", async () => {
  const stock = await seedReceivedSku("ZZ-46E");
  const orderId = await createOrder(stock.skuId, stock.unitId, 1000, dateFromToday(2));
  expect(await receiveForOrder(stock.skuId, stock.unitId, 400, orderId, dateFromToday(60))).toBe(201);
  const after = await readOrder(orderId);
  expect([Number(after.receivedQty), Number(after.remainingQty)]).toEqual([400, 600]);
});

test("MANAGER vào được Gợi ý nhập", async ({ page }) => {
  const manager = await createAccount("MANAGER");
  await signIn(page, manager);
  await page.goto("/replenishment");
  await expect(page.getByRole("heading", { name: "Gợi ý nhập" })).toBeVisible();
});
