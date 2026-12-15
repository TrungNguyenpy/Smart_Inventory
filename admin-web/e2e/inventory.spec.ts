import { expect, test, type Page } from "@playwright/test";
import { createAccount, ownerCredentials, seedStock, type SeededStock } from "./support/backend";
import { overviewLoaded, signIn } from "./support/ui";

/** Đợt 4.2a: tra cứu tồn kho. Chỉ đọc; dữ liệu được tạo qua API trước khi test. */
let data: SeededStock;

test.beforeAll(async () => {
  data = await seedStock();
});

const table = (page: Page, name: string) => page.getByRole("table", { name });
const dataRows = (page: Page, name: string) => table(page, name).locator("tbody tr");
const filtered = () => `/inventory?category=${encodeURIComponent(data.category)}`;

/** Mọi giá trị `unitCost` xuất hiện trong một JSON, ở bất kỳ độ sâu nào. */
function unitCosts(value: unknown): unknown[] {
  if (Array.isArray(value)) return value.flatMap(unitCosts);
  if (!value || typeof value !== "object") return [];
  return Object.entries(value).flatMap(([key, child]) => (key === "unitCost" ? [child] : unitCosts(child)));
}

test("danh sách: lọc lưu trên URL, SKU hết tồn chỉ hiện khi chọn", async ({ page }) => {
  await signIn(page, ownerCredentials());
  await page.getByRole("navigation", { name: "Menu chính" }).getByRole("link", { name: "Tồn kho" }).click();
  await expect(page.getByRole("heading", { name: "Tồn kho" })).toBeVisible();

  // Nhóm hàng khớp chính xác, không phân biệt hoa thường.
  await page.getByLabel("Nhóm hàng (đúng tên)").fill(data.category.toLowerCase());
  await expect(dataRows(page, "Tồn kho theo SKU")).toHaveCount(1);
  await expect(page).toHaveURL(/category=/);
  const row = dataRows(page, "Tồn kho theo SKU").first();
  for (const text of [data.code, "12.500", "10.500", "50.000", "Dưới tối thiểu"]) await expect(row).toContainText(text);

  await page.getByLabel("Gồm SKU hết tồn").check();
  await expect(dataRows(page, "Tồn kho theo SKU")).toHaveCount(2);
  await expect(page).toHaveURL(/hasStock=false/);

  await page.reload();
  await expect(dataRows(page, "Tồn kho theo SKU")).toHaveCount(2);
  await expect(page.getByLabel("Gồm SKU hết tồn")).toBeChecked();

  await page.getByRole("button", { name: "Xóa lọc" }).click();
  await expect(page).toHaveURL(/\/inventory$/);
});

test("chi tiết SKU bằng bàn phím: lô theo FEFO, giá nhập, sổ cái", async ({ page }) => {
  await signIn(page, ownerCredentials());
  await page.goto(filtered());
  await dataRows(page, "Tồn kho theo SKU").filter({ hasText: data.code }).press("Enter");
  await expect(page).toHaveURL(new RegExp(`/inventory/${data.skuId}$`));
  await expect(page.getByRole("heading", { name: `${data.code} · ${data.name}` })).toBeVisible();
  await expect(page.getByText("1 thung = 12.000 ml")).toBeVisible();

  const lots = dataRows(page, "Lô của SKU");
  await expect(lots).toHaveCount(2);
  await expect(lots.nth(0)).toContainText("GAN-HAN");
  await expect(lots.nth(0)).toContainText("Cận hạn");
  await expect(lots.nth(0)).toContainText("31,5");
  await expect(lots.nth(1)).toContainText("CON-HAN");

  await page.getByRole("link", { name: "Sổ cái" }).click();
  const ledger = dataRows(page, "Sổ cái biến động");
  await expect(ledger).toHaveCount(3);
  await expect(ledger.nth(0)).toContainText("-1.500");
  await page.getByLabel("Loại phiếu").selectOption("RECEIPT");
  await expect(ledger).toHaveCount(2);
  await expect(ledger.filter({ hasText: `#${data.receiptId}` })).toHaveCount(2);
  await expect(page).toHaveURL(/view=ledger&type=RECEIPT/);
});

test("tab Theo lô: lọc trạng thái hạn và mở SKU", async ({ page }) => {
  await signIn(page, ownerCredentials());
  await page.goto("/inventory");
  await page.getByRole("link", { name: "Theo lô" }).click();
  await page.getByLabel("Hạn dùng").selectOption("NEAR");
  await expect(page).toHaveURL(/tab=lots&status=NEAR/);
  const mine = dataRows(page, "Lô toàn kho").filter({ hasText: data.code });
  await expect(mine).toHaveCount(1);
  await expect(mine).toContainText("GAN-HAN");
  await mine.click();
  await expect(page).toHaveURL(new RegExp(`/inventory/${data.skuId}$`));
});

test("nhân viên: không response nào chứa giá nhập", async ({ page }) => {
  await signIn(page, await createAccount("STAFF"));
  await overviewLoaded(page);
  const costs: unknown[] = [];
  const pending: Promise<void>[] = [];
  page.on("response", (response) => {
    if (!new URL(response.url()).pathname.startsWith("/api/") || !response.ok()) return;
    pending.push(response.json().then((body) => void costs.push(...unitCosts(body))));
  });

  await page.goto(`/inventory/${data.skuId}`);
  await expect(dataRows(page, "Lô của SKU")).toHaveCount(2);
  await expect(page.getByRole("columnheader", { name: "Giá nhập / ĐVT" })).toHaveCount(0);
  await page.getByRole("link", { name: "Sổ cái" }).click();
  await expect(dataRows(page, "Sổ cái biến động")).toHaveCount(3);
  await page.goto("/inventory?tab=lots");
  await expect(dataRows(page, "Lô toàn kho").filter({ hasText: data.code })).toHaveCount(2);
  await Promise.all(pending);
  expect(costs.length).toBeGreaterThan(0);
  expect(costs.filter((cost) => cost !== null)).toEqual([]);

  // Gọi thẳng proxy bằng phiên của nhân viên, kể cả endpoint màn này chưa dùng.
  for (const path of [`/api/inventory/lots?skuId=${data.skuId}&hasStock=false`, `/api/documents/${data.receiptId}`]) {
    const response = await page.request.get(path);
    expect(response.ok()).toBe(true);
    const found = unitCosts(await response.json());
    expect(found.length).toBeGreaterThan(0);
    expect(found.filter((cost) => cost !== null)).toEqual([]);
  }
});

test("tablet dọc: bảng cuộn bên trong, trang không cuộn ngang", async ({ page }) => {
  await page.setViewportSize({ width: 768, height: 1024 });
  await signIn(page, ownerCredentials());
  for (const path of [filtered(), "/inventory?tab=lots", `/inventory/${data.skuId}`, `/inventory/${data.skuId}?view=ledger`]) {
    await page.goto(path);
    await expect(page.locator("tbody tr").filter({ hasText: /\d/ }).first()).toBeVisible();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow, path).toBeLessThanOrEqual(0);
  }
});

test("đường dẫn SKU sai và SKU không tồn tại", async ({ page }) => {
  await signIn(page, ownerCredentials());
  await page.goto("/inventory/abc");
  await expect(page.getByRole("heading", { name: "Không tìm thấy trang" })).toBeVisible();
  await page.goto("/inventory/999999999");
  await expect(page.getByRole("button", { name: "Thử lại" })).toBeVisible();
});
