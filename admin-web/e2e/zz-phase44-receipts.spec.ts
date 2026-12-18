import { expect, test, type Page } from "@playwright/test";
import {
  addSkuUnit, changeRole, countReceipts, createAccount, createSku, readRaw, readSkuUnits, receiveDirect, uniqueSkuCode,
} from "./support/backend";
import { signIn } from "./support/ui";

/**
 * Nhập kho (đợt 4.4b; docs/56): trình duyệt -> Next.js -> Backend thật -> PostgreSQL dùng một lần.
 * Mỗi test dùng SKU và tài khoản riêng; tên `zz-`/`ZZ-` để chạy sau cùng.
 */

type Seeded = { code: string; skuId: number; baseUnit: number; box: number };

async function seed(trackExpiry = false): Promise<Seeded> {
  const code = uniqueSkuCode("ZZ-NK");
  const skuId = (await createSku({ code, name: `Hàng nhập ${code}`, trackExpiry })).id;
  await addSkuUnit(skuId, "xe", 1_000_000);
  const units = await readSkuUnits(skuId);
  return { code, skuId, baseUnit: units.find((unit) => unit.factor === 1)!.id, box: units.find((unit) => unit.factor === 1_000_000)!.id };
}

const day = (offset: number) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Ho_Chi_Minh" }).format(Date.now() + offset * 86_400_000);
const row = (page: Page, index = 1) => page.getByRole("group", { name: `Dòng ${index}` });
const unresolved = (page: Page) => page.getByRole("region", { name: "Chưa rõ kết quả" });
const resendButton = (page: Page) => page.getByRole("button", { name: "Gửi lại đúng nội dung cũ" });
const DOCUMENT_URL = /\/documents\/\d+$/;

async function fill(page: Page, sku: Seeded, line: { unit?: number; qty: string; lot?: string; expiry?: string; price?: string }) {
  await row(page).getByRole("combobox", { name: "SKU" }).fill(sku.code);
  await page.getByRole("option", { name: new RegExp(sku.code) }).click();
  await row(page).getByLabel("Đơn vị", { exact: true }).selectOption(String(line.unit ?? sku.baseUnit));
  await row(page).getByLabel("Số lượng", { exact: true }).fill(line.qty);
  if (line.lot) await row(page).getByLabel("Mã lô", { exact: true }).fill(line.lot);
  if (line.expiry) await row(page).getByLabel("Hạn dùng", { exact: true }).fill(line.expiry);
  if (line.price) await row(page).getByLabel("Giá nhập / ĐVT gốc").fill(line.price);
}

async function preview(page: Page) {
  await page.getByRole("button", { name: "Xem trước", exact: true }).click();
  await expect(page.getByRole("region", { name: "Xem trước" })).toBeVisible();
}

async function post(page: Page) {
  await page.getByRole("button", { name: "Ghi sổ", exact: true }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Ghi sổ" }).click();
}

/** Ghi lại đúng chuỗi mà trình duyệt gửi tới `POST /api/receipts`. */
function sentBodies(page: Page): string[] {
  const bodies: string[] = [];
  page.on("request", (request) => {
    if (request.method() === "POST" && new URL(request.url()).pathname === "/api/receipts") bodies.push(request.postData() ?? "");
  });
  return bodies;
}

/** Backend nhận và ghi, nhưng trình duyệt không nhận được phản hồi (chỉ một lần). */
async function loseNextResponse(page: Page) {
  await page.route(
    "**/api/receipts",
    async (route) => {
      await route.fetch();
      await route.abort("connectionreset");
    },
    { times: 1 },
  );
}

async function relogin(page: Page, password: string) {
  const dialog = page.getByRole("dialog", { name: "Phiên đăng nhập đã hết" });
  await dialog.getByLabel("Mật khẩu").fill(password);
  await dialog.getByRole("button", { name: "Đăng nhập lại" }).click();
  await expect(dialog).toHaveCount(0);
}

async function start(page: Page, role: "MANAGER" | "STAFF" = "MANAGER") {
  const account = await createAccount(role);
  await signIn(page, account);
  await page.goto("/receipts/new");
  await expect(row(page)).toBeVisible();
  return account;
}

test("18 chữ số qua giao diện: request, xem trước, chứng từ, lô, sổ cái đúng từng chữ số", async ({ page }) => {
  const sku = await seed();
  const bodies = sentBodies(page);
  await start(page);
  await fill(page, sku, { unit: sku.box, qty: "123456789012,123456", lot: "ZZ-18", price: "999999999999,999999" });
  await preview(page);
  await expect(page.getByRole("region", { name: "Xem trước" })).toContainText("123.456.789.012.123.456 ml");
  await post(page);
  await expect(page).toHaveURL(DOCUMENT_URL);

  expect(bodies).toHaveLength(1);
  expect(bodies[0]).toContain('"enteredQty":123456789012.123456');
  expect(bodies[0]).toContain('"unitCost":999999999999.999999');
  await expect(page.getByRole("table", { name: "Dòng hàng" })).toContainText("123.456.789.012.123.456 ml");

  const id = page.url().split("/").pop()!;
  const detail = await readRaw(`/api/documents/${id}`);
  expect(detail).toContain('"enteredQty":123456789012.123456');
  expect(detail).toMatch(/"baseQty":123456789012123456[,}]/);
  expect(detail).toContain('"unitCost":999999999999.999999');
  expect(await readRaw(`/api/inventory/lots?skuId=${sku.skuId}`)).toMatch(/"quantity":123456789012123456[,}]/);
  expect(await readRaw(`/api/inventory/movements?skuId=${sku.skuId}`)).toMatch(/"qtyDelta":123456789012123456[,}]/);
});

test("nhập thường từ menu: lô tự sinh, hạn dùng bắt buộc, cảnh báo cận hạn", async ({ page }) => {
  const sku = await seed(true);
  await start(page);
  await page.goto("/");
  await page.getByRole("navigation", { name: "Menu chính" }).getByRole("link", { name: "Nhập kho" }).click();
  await fill(page, sku, { qty: "1500,5" });
  await page.getByRole("button", { name: "Xem trước", exact: true }).click();
  await expect(row(page).getByText("SKU này bắt buộc có hạn dùng")).toBeVisible();

  // 1500,5 ml không quy đổi được ra số nguyên đơn vị gốc: lỗi của Backend.
  await row(page).getByLabel("Hạn dùng", { exact: true }).fill(day(2));
  await page.getByRole("button", { name: "Xem trước", exact: true }).click();
  await expect(row(page).locator('[aria-invalid="true"]')).not.toHaveCount(0);

  await row(page).getByLabel("Số lượng", { exact: true }).fill("1500");
  await preview(page);
  await expect(page.getByRole("region", { name: "Xem trước" })).toContainText("Cận hạn");
  await post(page);
  await expect(page).toHaveURL(DOCUMENT_URL);
  await expect(page.getByRole("table", { name: "Dòng hàng" })).toContainText(/R\d+-1/);
  expect(await countReceipts(sku.skuId)).toBe(1);
});

test("CONFIRMATION_REQUIRED sau khi gửi: xác nhận thêm đúng một cờ; mất phản hồi thì gửi lại thân mới", async ({ page }) => {
  const sku = await seed();
  const bodies = sentBodies(page);
  await start(page);
  await fill(page, sku, { qty: "1000" });
  await preview(page);
  // Lịch sử xuất hiện sau khi xem trước, nên chỉ lần ghi mới biết cần xác nhận.
  for (let i = 0; i < 3; i += 1) await receiveDirect(sku.skuId, sku.baseUnit, 10);
  await post(page);

  const dialog = page.getByRole("alertdialog");
  await expect(dialog).toContainText("1.000 ml");
  expect(await countReceipts(sku.skuId)).toBe(3);
  await dialog.getByRole("checkbox").check();
  await loseNextResponse(page);
  await dialog.getByRole("button", { name: "Xác nhận và ghi sổ" }).click();

  await expect(unresolved(page)).toBeVisible();
  await resendButton(page).click();
  await expect(page).toHaveURL(DOCUMENT_URL);

  expect(bodies).toHaveLength(3);
  expect(bodies[1]).toBe(`${bodies[0]!.slice(0, -1)},"confirmLargeQuantity":true}`);
  expect(bodies[2]).toBe(bodies[1]);
  expect(await countReceipts(sku.skuId)).toBe(4);
});

test("mất phản hồi sau khi đã ghi; rời trang, tải lại rồi gửi lại: đúng một phiếu", async ({ page }) => {
  const sku = await seed();
  const bodies = sentBodies(page);
  await start(page);
  await fill(page, sku, { qty: "5" });
  await preview(page);
  await loseNextResponse(page);
  await post(page);
  await expect(unresolved(page)).toBeVisible();
  await expect(row(page)).toHaveCount(0);
  expect(await countReceipts(sku.skuId)).toBe(1);

  await unresolved(page).getByRole("link", { name: "Kiểm tra Chứng từ" }).click();
  await expect(page.getByRole("heading", { name: "Chứng từ" })).toBeVisible();
  await page.goto("/receipts/new");
  await page.reload();
  await resendButton(page).click();
  await expect(page).toHaveURL(DOCUMENT_URL);
  expect(bodies[1]).toBe(bodies[0]);
  expect(await countReceipts(sku.skuId)).toBe(1);
});

test("phản hồi 2xx mang ID không an toàn: chưa rõ kết quả, gửi lại không tạo phiếu mới", async ({ page }) => {
  const sku = await seed();
  await start(page);
  await fill(page, sku, { qty: "5" });
  await preview(page);
  await page.route(
    "**/api/receipts",
    async (route) => {
      const response = await route.fetch();
      const text = (await response.text()).replace(/^\{"id":\d+/, '{"id":9007199254740993');
      await route.fulfill({ response, body: text });
    },
    { times: 1 },
  );
  await post(page);
  await expect(unresolved(page)).toBeVisible();
  await expect(page.getByText("mã định danh 9007199254740993")).toBeVisible();
  await resendButton(page).click();
  await expect(page).toHaveURL(DOCUMENT_URL);
  expect(await countReceipts(sku.skuId)).toBe(1);
});

test("hết phiên ở lần gửi đầu và lần gửi lại: đăng nhập lại, nội dung còn, một phiếu", async ({ page, context }) => {
  const sku = await seed();
  const bodies = sentBodies(page);
  const account = await start(page);
  await fill(page, sku, { qty: "7" });
  await preview(page);

  await context.clearCookies();
  await post(page);
  await relogin(page, account.password);
  await expect(row(page).getByLabel("Số lượng", { exact: true })).toHaveValue("7");
  expect(await countReceipts(sku.skuId)).toBe(0);

  await preview(page);
  await loseNextResponse(page);
  await post(page);
  await expect(unresolved(page)).toBeVisible();
  await context.clearCookies();
  await resendButton(page).click();
  await relogin(page, account.password);
  await expect(unresolved(page)).toBeVisible();

  await page.getByRole("button", { name: "Đăng xuất" }).click();
  const warning = page.getByRole("alertdialog");
  await expect(warning).toContainText("Còn lần ghi chưa rõ kết quả");
  await warning.getByRole("button", { name: "Hủy" }).click();

  await resendButton(page).click();
  await expect(page).toHaveURL(DOCUMENT_URL);
  expect(new Set(bodies).size).toBe(1);
  expect(await countReceipts(sku.skuId)).toBe(1);
});

test("quản lý bị hạ thành nhân viên khi chưa rõ: gỡ giá khỏi trình duyệt, giữ requestId, không gửi lại, không bỏ được", async ({ page }) => {
  const sku = await seed();
  const bodies = sentBodies(page);
  const account = await start(page);
  await fill(page, sku, { qty: "5", price: "31,5" });
  await preview(page);
  await loseNextResponse(page);
  await post(page);
  await expect(unresolved(page)).toBeVisible();
  const stored = () => page.evaluate((id) => sessionStorage.getItem(`si:draft:${id}:receipt`), account.id);
  const before = JSON.parse((await stored())!) as { sent: { body: string }; intent: { requestId: string } };
  expect(before.sent.body).toContain('"unitCost":31.5');

  await changeRole(account.id, "STAFF");
  // Trang chưa biết vai trò mới: bấm gửi lại thì đọc lại vai trò, không gửi.
  await resendButton(page).click();
  await expect(resendButton(page)).toBeDisabled();
  expect(bodies).toHaveLength(1);
  await expect.poll(async () => (await stored())!.includes("31,5") || (await stored())!.includes("31.5")).toBe(false);
  const after = JSON.parse((await stored())!) as { sent: { body: string; redacted?: boolean }; intent: { requestId: string } };
  expect(after.sent.redacted).toBe(true);
  expect(after.intent.requestId).toBe(before.intent.requestId);
  expect(after.sent.body).not.toContain("unitCost");
  await page.reload();
  await expect(unresolved(page)).toContainText(before.intent.requestId);
  await expect(unresolved(page)).not.toContainText("31,5");
  await expect(page.getByRole("button", { name: "Bỏ yêu cầu cũ, tạo yêu cầu mới" })).toHaveCount(0);

  // Khôi phục quyền: giá đã gỡ nên vẫn không gửi lại được; quản lý bỏ được sau khi kiểm Chứng từ.
  await changeRole(account.id, "MANAGER");
  await page.reload();
  await expect(resendButton(page)).toBeDisabled();
  await page.getByRole("checkbox").check();
  await page.getByRole("button", { name: "Bỏ yêu cầu cũ, tạo yêu cầu mới" }).click();
  await expect(row(page)).toBeVisible();
  expect(bodies).toHaveLength(1);
  expect(await countReceipts(sku.skuId)).toBe(1);
});

test("nhân viên nhập được, không thấy giá và ô thời điểm", async ({ page }) => {
  const sku = await seed();
  const bodies = sentBodies(page);
  await start(page, "STAFF");
  await expect(page.getByLabel(/Thời điểm nghiệp vụ/)).toHaveCount(0);
  await fill(page, sku, { qty: "5" });
  await expect(row(page).getByLabel("Giá nhập / ĐVT gốc")).toHaveCount(0);
  await preview(page);
  await post(page);
  await expect(page).toHaveURL(DOCUMENT_URL);
  expect(bodies[0]).not.toContain("unitCost");
  expect(bodies[0]).not.toContain("occurredAt");
});

test("lỗi Backend vào đúng dòng: lô đã có khác giá, lô hết hạn", async ({ page }) => {
  const sku = await seed();
  await receiveDirect(sku.skuId, sku.baseUnit, 10, "ZZ-CU", 10);
  await start(page);
  await fill(page, sku, { qty: "5", lot: "ZZ-CU", price: "11" });
  await preview(page);
  await post(page);
  await expect(page.getByRole("alert").first()).toBeVisible();
  await expect(row(page).locator('[aria-invalid="true"]')).not.toHaveCount(0);
  expect(await countReceipts(sku.skuId)).toBe(1);

  const expiring = await seed(true);
  await page.goto("/receipts/new");
  await fill(page, expiring, { qty: "5", expiry: day(-1) });
  await page.getByRole("button", { name: "Xem trước", exact: true }).click();
  await expect(page.getByRole("alert").first()).toBeVisible();
  await expect(page.getByRole("button", { name: "Ghi sổ", exact: true })).toBeDisabled();
});

test("quản lý ghi lùi giờ theo giờ Việt Nam", async ({ page }) => {
  const sku = await seed();
  const bodies = sentBodies(page);
  await start(page);
  const past = new Date(Date.now() - 2 * 3_600_000 + 7 * 3_600_000).toISOString().slice(0, 16);
  await page.getByLabel(/Thời điểm nghiệp vụ/).fill(past);
  await fill(page, sku, { qty: "5" });
  await preview(page);
  await post(page);
  await expect(page).toHaveURL(DOCUMENT_URL);
  expect(bodies[0]).toContain(`"occurredAt":"${past}:00+07:00"`);
});

test("bàn phím, bấm đúp và tablet dọc", async ({ page }) => {
  await page.setViewportSize({ width: 768, height: 1024 });
  const sku = await seed();
  await start(page);
  const picker = row(page).getByRole("combobox", { name: "SKU" });
  await picker.fill(sku.code);
  await expect(page.getByRole("option", { name: new RegExp(sku.code) })).toBeVisible();
  await picker.press("Enter");
  await row(page).getByLabel("Đơn vị", { exact: true }).selectOption(String(sku.baseUnit));
  await row(page).getByLabel("Số lượng", { exact: true }).fill("3");
  await row(page).getByLabel("Số lượng", { exact: true }).press("Control+Enter");
  await expect(page.getByRole("region", { name: "Xem trước" })).toBeVisible();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);

  await page.getByRole("button", { name: "Ghi sổ", exact: true }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Ghi sổ" }).dblclick();
  await expect(page).toHaveURL(DOCUMENT_URL);
  expect(await countReceipts(sku.skuId)).toBe(1);
});
