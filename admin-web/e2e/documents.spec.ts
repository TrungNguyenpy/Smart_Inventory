import { expect, test, type Page } from "@playwright/test";
import { createAccount, ownerCredentials, seedDocuments, type SeededDocuments } from "./support/backend";
import { overviewLoaded, signIn } from "./support/ui";

/** Đợt 4.2b: tra cứu chứng từ. Chỉ đọc; dữ liệu được tạo qua API trước khi test. */
let data: SeededDocuments;

test.beforeAll(async () => {
  data = await seedDocuments();
});

const table = (page: Page, name: string) => page.getByRole("table", { name, exact: true });
const rows = (page: Page, name: string) => table(page, name).locator("tbody tr");
const list = (page: Page) => rows(page, "Danh sách chứng từ");
const movements = (page: Page) => rows(page, "Biến động tồn kho");
const related = (page: Page) => page.getByRole("list", { name: "Phiếu liên quan" });
const heading = (page: Page, id: number, type: string) => page.getByRole("heading", { name: `Chứng từ #${id} · ${type}` });
const open = (page: Page, id: number) => page.goto(`/documents/${id}`);

function unitCosts(value: unknown): unknown[] {
  if (Array.isArray(value)) return value.flatMap(unitCosts);
  if (!value || typeof value !== "object") return [];
  return Object.entries(value).flatMap(([key, child]) => (key === "unitCost" ? [child] : unitCosts(child)));
}

test("danh sách: lọc theo loại và trạng thái, giữ trên URL khi tải lại và quay lại", async ({ page }) => {
  await signIn(page, ownerCredentials());
  await page.getByRole("navigation", { name: "Menu chính" }).getByRole("link", { name: "Chứng từ" }).click();
  await expect(page.getByRole("heading", { name: "Chứng từ", exact: true })).toBeVisible();

  await page.getByLabel("Loại phiếu").selectOption("REVERSAL");
  await expect(page).toHaveURL(/type=REVERSAL/);
  await page.getByLabel("Trạng thái").selectOption("DRAFT");
  await expect(page).toHaveURL(/type=REVERSAL&status=DRAFT/);
  const mine = list(page).filter({ has: page.getByRole("link", { name: `#${data.pendingReversalId}`, exact: true }) });
  await expect(mine).toContainText("Chờ duyệt");

  await page.reload();
  await expect(mine).toHaveCount(1);
  await expect(page.getByLabel("Trạng thái")).toHaveValue("DRAFT");

  await mine.press("Enter");
  await expect(heading(page, data.pendingReversalId, "Đảo phiếu")).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL(/type=REVERSAL&status=DRAFT/);
  await expect(mine).toHaveCount(1);

  await page.getByRole("button", { name: "Xóa lọc" }).click();
  await expect(page).toHaveURL(/\/documents$/);
});

test("từ chi tiết SKU: lọc theo SKU, ghi chú giới hạn, lọc theo lô và người tạo", async ({ page }) => {
  await signIn(page, ownerCredentials());
  await page.goto(`/inventory/${data.skuId}`);
  await page.getByRole("link", { name: "Chứng từ của SKU này" }).click();
  await expect(page).toHaveURL(new RegExp(`/documents\\?skuId=${data.skuId}$`));
  await expect(page.getByRole("button", { name: "Bỏ lọc SKU" })).toContainText(data.code);
  await expect(page.getByRole("note")).toContainText("không gồm phiếu kiểm kê và phiếu đảo");
  // 4 phiếu nhập, 1 xuất, 1 hủy. Phiếu đảo và kiểm kê không có dòng hàng.
  await expect(list(page)).toHaveCount(6);
  await page.getByLabel("Trạng thái").selectOption("REVERSED");
  await expect(list(page)).toHaveCount(1);
  await expect(list(page)).toContainText(`#${data.reversedReceiptId}`);
  await page.getByLabel("Trạng thái").selectOption("");

  await list(page).first().getByRole("button").click();
  await expect(page).toHaveURL(/createdBy=\d+/);
  await expect(page.getByRole("button", { name: "Bỏ lọc Người tạo" })).toBeVisible();

  await open(page, data.receiptId);
  await table(page, "Dòng hàng").getByRole("link", { name: "N-1" }).click();
  await expect(page).toHaveURL(new RegExp(`skuId=${data.skuId}&lotId=\\d+`));
  await expect(page.getByRole("button", { name: "Bỏ lọc Lô" })).toBeVisible();
  // Lô N-1: nhập, xuất, hủy.
  await expect(list(page)).toHaveCount(3);
});

test("phiếu nhập: dòng hàng, giá, cảnh báo cận hạn và liên kết với sổ cái", async ({ page }) => {
  await signIn(page, ownerCredentials());
  await open(page, data.receiptId);
  await expect(heading(page, data.receiptId, "Nhập kho")).toBeVisible();
  const line = rows(page, "Dòng hàng");
  await expect(line).toHaveCount(1);
  for (const text of [data.code, "N-1", "5.000 ml", "29"]) await expect(line).toContainText(text);
  await expect(page.getByRole("list", { name: "Cảnh báo" })).toContainText("Cận hạn tại thời điểm nhập");
  await expect(movements(page)).toContainText("+5.000");

  await movements(page).getByRole("link", { name: data.code }).click();
  await expect(page).toHaveURL(new RegExp(`/inventory/${data.skuId}\\?view=ledger$`));
  await rows(page, "Sổ cái biến động").getByRole("link", { name: `#${data.receiptId}`, exact: true }).click();
  await expect(heading(page, data.receiptId, "Nhập kho")).toBeVisible();
});

test("phiếu xuất và phiếu hủy: biến động âm, lý do hủy", async ({ page }) => {
  await signIn(page, ownerCredentials());
  await open(page, data.issueId);
  await expect(heading(page, data.issueId, "Xuất kho")).toBeVisible();
  await expect(rows(page, "Dòng hàng")).toContainText("1.000 ml");
  await expect(movements(page)).toContainText("-1.000");

  await open(page, data.wasteId);
  await expect(page.getByLabel("Thông tin phiếu")).toContainText("Đổ vỡ khi bốc xếp");
  await expect(movements(page)).toContainText("-200");
});

test("đảo đã duyệt: liên kết hai chiều, không nhầm dòng hàng với biến động", async ({ page }) => {
  await signIn(page, ownerCredentials());
  await open(page, data.reversedReceiptId);
  await expect(page.getByRole("note")).toContainText(`phiếu đảo #${data.postedReversalId}`);
  await related(page).getByRole("link", { name: `#${data.postedReversalId}` }).click();
  await expect(heading(page, data.postedReversalId, "Đảo phiếu")).toBeVisible();
  await expect(page.getByText("Đã ghi sổ", { exact: true })).toBeVisible();
  await expect(page.getByText(/^Duyệt bởi .*Đã đối chiếu$/)).toBeVisible();
  await expect(table(page, "Dòng hàng")).toHaveCount(0);
  await expect(movements(page)).toHaveCount(1);
  await expect(movements(page)).toContainText("-3.000");
  await expect(movements(page)).toContainText(data.code);
  await related(page).getByRole("link", { name: `#${data.reversedReceiptId}` }).click();
  await expect(heading(page, data.reversedReceiptId, "Nhập kho")).toBeVisible();
});

test("đảo đang chờ và đã hủy: nói rõ không ghi sổ, dòng gốc chỉ để tham chiếu", async ({ page }) => {
  await signIn(page, ownerCredentials());
  await open(page, data.pendingReceiptId);
  await expect(page.getByText("Đang chờ duyệt đảo")).toBeVisible();
  await related(page).getByRole("link", { name: `#${data.pendingReversalId}` }).click();
  await expect(page.getByRole("note")).toContainText("CHƯA ghi sổ");
  const reference = page.getByRole("region", { name: `Nội dung tham chiếu từ phiếu gốc #${data.pendingReceiptId}` });
  await expect(reference).toContainText("N-3");
  await expect(table(page, "Dòng hàng")).toHaveCount(0);
  await expect(page.getByText("Chưa có biến động: phiếu chưa ghi sổ")).toBeVisible();
  // Đợt 4.5b: trang chỉ có đúng các nút của yêu cầu đảo đang chờ (Duyệt đảo, Từ chối); không có nút hủy/tạo/đảo nào khác.
  await expect(page.getByRole("button", { name: /duyệt|hủy|đảo|tạo/i })).toHaveCount(1);
  await expect(page.getByRole("button", { name: "Duyệt đảo", exact: true })).toBeVisible();

  await open(page, data.cancelledReversalId);
  await expect(page.getByRole("note")).toContainText("Phiếu đã hủy");
  await expect(page.getByText(/^Hủy bởi .*Yêu cầu gửi nhầm$/)).toBeVisible();
  await expect(page.getByText("Không có biến động: phiếu đã hủy")).toBeVisible();
});

test("kiểm kê đã duyệt và đang mở: tóm tắt và biến động điều chỉnh", async ({ page }) => {
  await signIn(page, ownerCredentials());
  await open(page, data.stocktakeId);
  await expect(heading(page, data.stocktakeId, "Kiểm kê")).toBeVisible();
  await expect(page.getByLabel("Số liệu kiểm kê")).toHaveText("Tổng dòng3Đã đếm3Chưa đếm0Có chênh lệch1");
  await expect(movements(page)).toHaveCount(1);
  await expect(movements(page)).toContainText("-10");
  await expect(movements(page)).toContainText(data.code);

  await open(page, data.openStocktakeId);
  await expect(page.getByText("Đang kiểm", { exact: true })).toBeVisible();
  await expect(page.getByRole("note")).toContainText("CHƯA ghi sổ");
  await expect(page.getByLabel("Số liệu kiểm kê")).toContainText("Chưa đếm1");
  await expect(page.getByText("Chưa có biến động: phiếu chưa ghi sổ")).toBeVisible();
});

test("nhân viên xem chứng từ: không response nào chứa giá nhập", async ({ page }) => {
  await signIn(page, await createAccount("STAFF"));
  await overviewLoaded(page);
  const costs: unknown[] = [];
  const pending: Promise<void>[] = [];
  page.on("response", (response) => {
    if (!new URL(response.url()).pathname.startsWith("/api/") || !response.ok()) return;
    pending.push(response.json().then((body) => void costs.push(...unitCosts(body))));
  });

  await open(page, data.receiptId);
  await expect(rows(page, "Dòng hàng")).toHaveCount(1);
  await expect(page.getByRole("columnheader", { name: "Giá nhập / ĐVT gốc" })).toHaveCount(0);
  await open(page, data.pendingReversalId);
  await expect(rows(page, "Dòng hàng của phiếu gốc")).toHaveCount(1);
  await expect(page.getByRole("columnheader", { name: "Giá nhập / ĐVT gốc" })).toHaveCount(0);
  await Promise.all(pending);
  expect(costs.length).toBeGreaterThan(0);
  expect(costs.filter((cost) => cost !== null)).toEqual([]);

  // Gọi thẳng proxy bằng phiên của nhân viên.
  for (const id of [data.receiptId, data.issueId, data.wasteId, data.reversedReceiptId, data.pendingReceiptId]) {
    const response = await page.request.get(`/api/documents/${id}`);
    expect(response.ok()).toBe(true);
    const found = unitCosts(await response.json());
    expect(found.length).toBeGreaterThan(0);
    expect(found.filter((cost) => cost !== null)).toEqual([]);
  }
  const all = await page.request.get("/api/documents?size=100");
  expect(unitCosts(await all.json())).toEqual([]);
});

test("trạng thái đang tải, rỗng và lỗi", async ({ page }) => {
  await signIn(page, ownerCredentials());
  await page.goto("/documents?createdBy=999999999");
  await expect(page.getByText("Không có chứng từ khớp bộ lọc")).toBeVisible();

  // Giữ request lại để thấy trạng thái đang tải, rồi trả lỗi một lần để thấy nút thử lại.
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  let fail = true;
  await page.route("**/api/documents**", async (route) => {
    await held;
    if (!fail) return route.continue();
    await route.fulfill({ status: 500, contentType: "application/problem+json", body: JSON.stringify({ code: "INTERNAL_ERROR", detail: "Lỗi thử nghiệm." }) });
  });
  await page.goto("/documents");
  await expect(table(page, "Danh sách chứng từ")).toHaveAttribute("aria-busy", "true");
  release();
  await expect(page.getByRole("button", { name: "Thử lại" })).toBeVisible();
  fail = false;
  await page.getByRole("button", { name: "Thử lại" }).click();
  await expect(list(page).first()).toContainText("#");

  fail = true;
  await open(page, data.receiptId);
  await expect(page.getByRole("button", { name: "Thử lại" })).toBeVisible();
  fail = false;
  await page.getByRole("button", { name: "Thử lại" }).click();
  await expect(heading(page, data.receiptId, "Nhập kho")).toBeVisible();
});

test("đường dẫn sai và phiếu không tồn tại", async ({ page }) => {
  await signIn(page, ownerCredentials());
  for (const path of ["/documents/abc", "/documents/999999999"]) {
    await page.goto(path);
    await expect(page.getByRole("heading", { name: "Không tìm thấy trang" })).toBeVisible();
  }
});

test("tablet dọc: trang chứng từ không cuộn ngang", async ({ page }) => {
  await page.setViewportSize({ width: 768, height: 1024 });
  await signIn(page, ownerCredentials());
  for (const path of ["/documents", `/documents/${data.receiptId}`, `/documents/${data.pendingReversalId}`, `/documents/${data.stocktakeId}`]) {
    await page.goto(path);
    await expect(page.locator("tbody tr").filter({ hasText: /\d/ }).first()).toBeVisible();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow, path).toBeLessThanOrEqual(0);
  }
});
