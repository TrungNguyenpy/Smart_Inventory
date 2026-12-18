import { expect, test, type Page } from "@playwright/test";
import {
  addSkuUnit, changeRole, countOpenings, countReceipts, createAccount, createSku, openDirect, openingStatusAs, readRaw, readSkuUnits,
  receiveDirect, reverseDirect, uniqueSkuCode,
} from "./support/backend";
import { signIn } from "./support/ui";

/**
 * Tồn đầu kỳ (đợt 4.4c; docs/58): trình duyệt -> Next.js -> Backend thật -> PostgreSQL dùng một lần.
 * Chứng minh Q6: xem trước của Nhập kho cho đúng quy đổi và cảnh báo của tồn đầu.
 */

type Seeded = { code: string; skuId: number; baseUnit: number; box: number };

async function seed(trackExpiry = false): Promise<Seeded> {
  const code = uniqueSkuCode("ZZ-TD");
  const skuId = (await createSku({ code, name: `Tồn đầu ${code}`, trackExpiry })).id;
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

/** Bấm Xem trước và trả về văn bản nguyên văn Backend trả (để so đúng từng chữ số). */
async function preview(page: Page): Promise<string> {
  const response = page.waitForResponse((r) => new URL(r.url()).pathname === "/api/receipts/preview");
  await page.getByRole("button", { name: "Xem trước", exact: true }).click();
  const text = await (await response).text();
  await expect(page.getByRole("region", { name: "Xem trước" })).toBeVisible();
  return text;
}

async function post(page: Page) {
  await page.getByRole("button", { name: "Ghi sổ", exact: true }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Ghi sổ" }).click();
}

/** Mọi POST của trình duyệt tới các đường dẫn ghi hoặc xem trước: `path -> thân gửi`. */
function sent(page: Page) {
  const bodies: Record<string, string[]> = { "/api/openings": [], "/api/receipts": [], "/api/receipts/preview": [] };
  page.on("request", (request) => {
    const path = new URL(request.url()).pathname;
    if (request.method() === "POST" && path in bodies) bodies[path]!.push(request.postData() ?? "");
  });
  return bodies;
}

async function loseNextResponse(page: Page) {
  await page.route(
    "**/api/openings",
    async (route) => {
      await route.fetch();
      await route.abort("connectionreset");
    },
    { times: 1 },
  );
}

async function start(page: Page, role: "MANAGER" | "STAFF" = "MANAGER") {
  const account = await createAccount(role);
  await signIn(page, account);
  await page.goto("/openings/new");
  if (role !== "STAFF") await expect(row(page)).toBeVisible();
  return account;
}

const literal = (json: string, name: string): string => new RegExp(`"${name}":([-0-9.eE]+)`).exec(json)?.[1] ?? "";

test("18 chữ số qua giao diện: phiếu OPENING, lô O<id>-1, quy đổi của xem trước đúng bằng quy đổi đã ghi (Q6)", async ({ page }) => {
  const sku = await seed();
  const bodies = sent(page);
  await start(page);
  await fill(page, sku, { unit: sku.box, qty: "123456789012,123456", price: "999999999999,999999" });
  const previewText = await preview(page);
  await expect(page.getByRole("region", { name: "Xem trước" })).toContainText("123.456.789.012.123.456 ml");
  await post(page);
  await expect(page).toHaveURL(DOCUMENT_URL);

  expect(bodies["/api/openings"]).toHaveLength(1);
  expect(bodies["/api/receipts"]).toHaveLength(0);
  expect(bodies["/api/openings"]![0]).toContain('"enteredQty":123456789012.123456');
  expect(bodies["/api/openings"]![0]).toContain('"unitCost":999999999999.999999');
  expect(bodies["/api/openings"]![0]).not.toContain("confirmLargeQuantity");
  expect(bodies["/api/openings"]![0]).not.toContain("expectedOrderId");
  expect(bodies["/api/receipts/preview"]).toHaveLength(1);

  const id = page.url().split("/").pop()!;
  const detail = await readRaw(`/api/documents/${id}`);
  expect(detail).toContain('"type":"OPENING"');
  expect(detail).toMatch(/"lotCode":"O\d+-1"/);
  expect(detail).toContain('"enteredQty":123456789012.123456');
  expect(detail).toMatch(/"baseQty":123456789012123456[,}]/);
  // Q6: số quy đổi do xem trước trả về đúng bằng số đã ghi.
  expect(literal(previewText, "baseQty")).toBe("123456789012123456");
  expect(literal(previewText, "baseQty")).toBe(literal(detail.slice(detail.indexOf('"lines"')), "baseQty"));
  expect(await readRaw(`/api/inventory/lots?skuId=${sku.skuId}`)).toMatch(/"quantity":123456789012123456[,}]/);
  expect(await readRaw(`/api/inventory/movements?skuId=${sku.skuId}`)).toMatch(/"qtyDelta":123456789012123456[,}]/);
  expect(await countOpenings(sku.skuId)).toBe(1);
  expect(await countReceipts(sku.skuId)).toBe(0);
});

test("Q6: xem trước báo số lượng lớn (quy tắc của phiếu nhập) nhưng tồn đầu không đòi xác nhận và ghi sổ được", async ({ page }) => {
  const sku = await seed();
  const bodies = sent(page);
  for (let i = 0; i < 3; i += 1) await receiveDirect(sku.skuId, sku.baseUnit, 10);
  await start(page);
  await fill(page, sku, { qty: "1000" });
  const previewText = await preview(page);
  expect(previewText).toContain('"requiresConfirmation":true');
  await expect(page.getByText(/Số lượng lớn bất thường/)).toHaveCount(0);

  await page.getByRole("button", { name: "Ghi sổ", exact: true }).click();
  const dialog = page.getByRole("alertdialog");
  await expect(dialog.getByRole("checkbox")).toHaveCount(0);
  await dialog.getByRole("button", { name: "Ghi sổ" }).click();
  await expect(page).toHaveURL(DOCUMENT_URL);
  expect(bodies["/api/openings"]).toHaveLength(1);
  expect(bodies["/api/openings"]![0]).not.toContain("confirmLargeQuantity");
  expect(await countOpenings(sku.skuId)).toBe(1);
  expect(await readRaw(`/api/documents/${page.url().split("/").pop()}`)).toContain('"type":"OPENING"');
});

test("Q6: hạn dùng và cảnh báo cận hạn của xem trước đúng bằng cảnh báo của phiếu đã ghi; lỗi quy đổi hiện ngay", async ({ page }) => {
  const sku = await seed(true);
  await start(page);
  await fill(page, sku, { qty: "1500,5", expiry: day(2) });
  await page.getByRole("button", { name: "Xem trước", exact: true }).click();
  // 1500,5 ml không quy đổi được ra số nguyên đơn vị gốc: Backend từ chối ngay ở bước xem trước.
  await expect(row(page).locator('[aria-invalid="true"]')).not.toHaveCount(0);
  await expect(page.getByRole("region", { name: "Xem trước" })).toHaveCount(0);

  await row(page).getByLabel("Số lượng", { exact: true }).fill("1500");
  const previewText = await preview(page);
  await expect(page.getByRole("region", { name: "Xem trước" })).toContainText("Cận hạn");
  expect(previewText).toContain('"code":"NEAR_EXPIRY"');
  await post(page);
  await expect(page).toHaveURL(DOCUMENT_URL);
  const detail = await readRaw(`/api/documents/${page.url().split("/").pop()}`);
  expect(literal(previewText.slice(previewText.indexOf('"warnings"')), "daysLeft")).toBe(literal(detail.slice(detail.indexOf('"warnings"')), "daysLeft"));
  expect(detail).toContain('"code":"NEAR_EXPIRY"');
});

test("nhân viên bị chặn ở menu, URL và API", async ({ page }) => {
  const sku = await seed();
  const bodies = sent(page);
  const account = await start(page, "STAFF");
  await expect(page.getByRole("navigation", { name: "Menu chính" }).getByText("Tồn đầu")).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Không có quyền truy cập" })).toBeVisible();
  await expect(page.getByRole("combobox", { name: "SKU" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Xem trước" })).toHaveCount(0);
  expect(Object.values(bodies).flat()).toHaveLength(0);

  // Qua cổng web của chính phiên nhân viên, và thẳng vào Backend: đều bị từ chối.
  const viaWeb = await page.evaluate(
    async (ids) => {
      const response = await fetch("/api/openings", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-SI-User": String(ids.user) },
        body: JSON.stringify({ requestId: crypto.randomUUID(), lines: [{ skuId: ids.sku, unitId: ids.unit, enteredQty: 1 }] }),
      });
      return response.status;
    },
    { user: account.id, sku: sku.skuId, unit: sku.baseUnit },
  );
  expect(viaWeb).toBe(403);
  expect(await openingStatusAs(account, sku.skuId, sku.baseUnit)).toBe(403);
  expect(await countOpenings(sku.skuId)).toBe(0);
});

test("cảnh báo SKU đã có tồn đầu chỉ tính phiếu đang ghi sổ, không tính phiếu đã đảo", async ({ page }) => {
  const sku = await seed();
  const reversed = await seed();
  const first = await openDirect(sku.skuId, sku.baseUnit, 100);
  const gone = await openDirect(reversed.skuId, reversed.baseUnit, 100);
  await reverseDirect(gone);
  expect(await countOpenings(sku.skuId)).toBe(1);
  expect(await countOpenings(reversed.skuId)).toBe(0);
  expect(await countOpenings(reversed.skuId, "REVERSED")).toBe(1);

  await start(page);
  await fill(page, sku, { qty: "5" });
  const note = page.getByRole("status").filter({ hasText: "phiếu tồn đầu đang ghi sổ" });
  await expect(note).toContainText("đã có 1 phiếu tồn đầu đang ghi sổ");
  await expect(note).toContainText(`#${first}`);
  await expect(note).toContainText("cộng thêm");

  await page.reload();
  await fill(page, reversed, { qty: "5" });
  await expect(row(page).getByLabel("Số lượng", { exact: true })).toHaveValue("5");
  await expect(page.getByText(/phiếu tồn đầu đang ghi sổ/)).toHaveCount(0);

  // Cảnh báo mềm: vẫn ghi được phiếu thứ hai cho SKU đã có tồn đầu (D7 không giới hạn).
  await page.reload();
  await fill(page, sku, { qty: "5" });
  await preview(page);
  await post(page);
  await expect(page).toHaveURL(DOCUMENT_URL);
  expect(await countOpenings(sku.skuId)).toBe(2);
});

test("mất phản hồi sau khi đã ghi; rời trang, tải lại rồi gửi lại: đúng một phiếu, nháp Nhập kho không lẫn", async ({ page }) => {
  const sku = await seed();
  const bodies = sent(page);
  const account = await start(page);
  await fill(page, sku, { qty: "5" });
  await preview(page);
  await loseNextResponse(page);
  await post(page);
  await expect(unresolved(page)).toBeVisible();
  await expect(row(page)).toHaveCount(0);
  expect(await countOpenings(sku.skuId)).toBe(1);

  // Trang Nhập kho có nháp riêng, trống, requestId riêng.
  await page.goto("/receipts/new");
  await expect(row(page)).toBeVisible();
  await expect(unresolved(page)).toHaveCount(0);
  const keys = await page.evaluate((id) => [sessionStorage.getItem(`si:draft:${id}:opening`), sessionStorage.getItem(`si:draft:${id}:receipt`)], account.id);
  expect(keys[0]).not.toBeNull();
  expect(keys[1] == null || JSON.parse(keys[1]).intent.requestId !== JSON.parse(keys[0]!).intent.requestId).toBe(true);

  await page.goto("/openings/new");
  await page.reload();
  await resendButton(page).click();
  await expect(page).toHaveURL(DOCUMENT_URL);
  expect(bodies["/api/openings"]![1]).toBe(bodies["/api/openings"]![0]);
  expect(bodies["/api/receipts"]).toHaveLength(0);
  expect(await countOpenings(sku.skuId)).toBe(1);
});

test("quản lý bị hạ thành nhân viên khi chưa rõ: gỡ giá khỏi mọi nháp, giữ requestId, không gửi lại, không bỏ được", async ({ page }) => {
  const sku = await seed();
  const bodies = sent(page);
  const account = await start(page);
  // Nháp Nhập kho có giá (chưa gửi).
  await page.goto("/receipts/new");
  await fill(page, sku, { qty: "2", price: "12,5" });
  await expect.poll(() => page.evaluate((id) => sessionStorage.getItem(`si:draft:${id}:receipt`), account.id)).toContain("12,5");

  await page.goto("/openings/new");
  await fill(page, sku, { qty: "5", price: "31,5" });
  await preview(page);
  await loseNextResponse(page);
  await post(page);
  await expect(unresolved(page)).toBeVisible();
  const stored = (form: string) => page.evaluate(([id, f]) => sessionStorage.getItem(`si:draft:${id}:${f}`), [account.id, form] as const);
  const before = JSON.parse((await stored("opening"))!) as { sent: { body: string }; intent: { requestId: string } };
  expect(before.sent.body).toContain('"unitCost":31.5');

  await changeRole(account.id, "STAFF");
  await page.reload();
  await expect(page.getByRole("heading", { name: "Không có quyền truy cập" })).toBeVisible();
  await expect(page.getByRole("status").filter({ hasText: before.intent.requestId })).toBeVisible();
  await expect(page.locator("main").getByRole("button")).toHaveCount(0);
  await expect.poll(async () => (await stored("opening"))!.includes("31.5")).toBe(false);
  await expect.poll(async () => (await stored("receipt"))!.includes("12,5")).toBe(false);
  const after = JSON.parse((await stored("opening"))!) as { sent: { body: string; redacted?: boolean }; intent: { requestId: string; unresolved: boolean } };
  expect(after.sent.redacted).toBe(true);
  expect(after.sent.body).not.toContain("unitCost");
  expect(after.intent.requestId).toBe(before.intent.requestId);
  expect(after.intent.unresolved).toBe(true);

  // Quyền được khôi phục: giá đã gỡ nên vẫn không gửi lại được; quản lý bỏ được sau khi kiểm Chứng từ.
  await changeRole(account.id, "MANAGER");
  await page.reload();
  await expect(resendButton(page)).toBeDisabled();
  await page.getByRole("checkbox").check();
  await page.getByRole("button", { name: "Bỏ yêu cầu cũ, tạo yêu cầu mới" }).click();
  await expect(row(page)).toBeVisible();
  expect(bodies["/api/openings"]).toHaveLength(1);
  expect(await countOpenings(sku.skuId)).toBe(1);
});

test("lỗi Backend vào đúng dòng (lô đã có khác giá) và quản lý ghi lùi giờ theo giờ Việt Nam; ghi lùi quá 48 giờ bị từ chối", async ({ page }) => {
  const sku = await seed();
  const bodies = sent(page);
  await openDirect(sku.skuId, sku.baseUnit, 10, "ZZ-CU", 10);
  await start(page);
  await fill(page, sku, { qty: "5", lot: "ZZ-CU", price: "11" });
  await preview(page);
  await post(page);
  await expect(page.getByRole("alert").first()).toBeVisible();
  await expect(row(page).locator('[aria-invalid="true"]')).not.toHaveCount(0);
  expect(await countOpenings(sku.skuId)).toBe(1);

  const hoursAgo = (hours: number) => new Date(Date.now() - hours * 3_600_000 + 7 * 3_600_000).toISOString().slice(0, 16);
  await row(page).getByLabel("Mã lô", { exact: true }).fill("ZZ-MOI");
  await page.getByLabel(/Thời điểm nghiệp vụ/).fill(hoursAgo(72));
  await preview(page);
  await post(page);
  await expect(page.getByRole("alert").first()).toBeVisible();
  expect(await countOpenings(sku.skuId)).toBe(1);

  const past = hoursAgo(2);
  await page.getByLabel(/Thời điểm nghiệp vụ/).fill(past);
  await preview(page);
  await post(page);
  await expect(page).toHaveURL(DOCUMENT_URL);
  expect(bodies["/api/openings"]!.at(-1)).toContain(`"occurredAt":"${past}:00+07:00"`);
  expect(await countOpenings(sku.skuId)).toBe(2);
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
  expect(await countOpenings(sku.skuId)).toBe(1);
});

test("menu Tồn đầu mở được trang cho quản lý", async ({ page }) => {
  await start(page);
  await page.goto("/");
  await page.getByRole("navigation", { name: "Menu chính" }).getByRole("link", { name: "Tồn đầu" }).click();
  await expect(page).toHaveURL(/\/openings\/new$/);
  await expect(page.getByRole("heading", { name: "Tồn đầu kỳ" })).toBeVisible();
});
