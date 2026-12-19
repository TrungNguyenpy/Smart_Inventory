import { expect, test, type Browser, type Page } from "@playwright/test";
import {
  addSkuUnit,
  cancelStatusAs,
  countRaw,
  createAccount,
  createSku,
  futureDate,
  openStocktakeDirect,
  readCountHistory,
  readSkuUnits,
  readStocktakeLines,
  readUnlisted,
  receiveLot,
  receiveManyLots,
  seedStockedSkus,
  stocktakeCountTotal,
  uniqueSkuCode,
  unitIdOf,
  type Account,
} from "./support/backend";
import { signIn } from "./support/ui";

/**
 * Đợt 4.5d: màn đếm kiểm kê. Trình duyệt -> Next.js -> Backend thật -> PostgreSQL dùng một lần.
 * Mỗi test tự dựng SKU riêng. Số liệu so sánh đều đọc từ Backend; web không tự tính độ lệch (đếm mù QĐ-B1).
 */

const table = (page: Page) => page.getByRole("table", { name: "Bảng đếm kiểm kê" });
const qty = (page: Page, code: string, lot = "L1") => page.getByLabel(`Số đếm ${code} lô ${lot}`);
const isCount = (url: string, method: string) => method === "POST" && /^\/api\/stocktakes\/\d+\/counts$/.test(new URL(url).pathname);
const reconcile = (page: Page) => page.getByRole("region", { name: "Đối soát lần đếm chưa rõ kết quả" });

async function open(page: Page, id: number) {
  await page.goto(`/stocktakes/${id}`);
  await expect(table(page)).toBeVisible();
}

/** Nhập số, bấm Enter và chờ đúng một `POST .../counts`; trả về mã trạng thái. */
async function countAndWait(page: Page, input: ReturnType<typeof qty>, value: string): Promise<number> {
  await input.fill(value);
  const [response] = await Promise.all([page.waitForResponse((r) => isCount(r.url(), r.request().method())), input.press("Enter")]);
  return response.status();
}

/**
 * Đếm một số lệch quá 10% so với tồn (seed: 10 đơn vị gốc mỗi lô) hoặc đếm 0: Backend bắt buộc ghi chú.
 * Đi đúng luồng người dùng: lần đầu không ghi chú -> 422 NOTE_REQUIRED, ô ghi chú mở sẵn, nhập ghi chú rồi bấm Lưu -> 201.
 */
async function countWithNote(page: Page, code: string, lot: string, value: string, note: string): Promise<void> {
  expect(await countAndWait(page, qty(page, code, lot), value)).toBe(422);
  const field = page.getByLabel(`Nội dung ghi chú ${code} lô ${lot}`);
  await expect(field).toBeVisible();
  await field.fill(note);
  const [response] = await Promise.all([page.waitForResponse((r) => isCount(r.url(), r.request().method())), page.getByRole("button", { name: `Lưu ${code} lô ${lot}` }).click()]);
  expect(response.status(), await response.text()).toBe(201);
}

async function newStocktake(skuIds: number[]): Promise<number> {
  const made = await openStocktakeDirect(skuIds);
  expect(made.status).toBe(201);
  return made.id!;
}

async function second(browser: Browser, account: Account): Promise<Page> {
  const context = await browser.newContext();
  const page = await context.newPage();
  await signIn(page, account);
  return page;
}

test("đếm đúng, đếm 0 và đếm lại: Backend giữ lần cuối, lịch sử có lần cũ bị thay thế", async ({ page }) => {
  const manager = await createAccount("MANAGER");
  const [sku] = await seedStockedSkus(uniqueSkuCode("KK5D"), 1); // tồn 10: 9 và 11 lệch đúng 10% nên không cần ghi chú
  const id = await newStocktake([sku!.skuId]);
  await signIn(page, manager);
  await open(page, id);
  expect(await countAndWait(page, qty(page, sku!.code), "9")).toBe(201);
  await expect.poll(async () => (await readStocktakeLines(id))[0]!.countedQty).toBe(9);
  expect(await countAndWait(page, qty(page, sku!.code), "11")).toBe(201); // đếm lại
  await expect.poll(async () => (await readStocktakeLines(id))[0]!.countedQty).toBe(11);
  await countWithNote(page, sku!.code, "L1", "0", "Kệ trống, hàng đã chuyển đi"); // 0 là số đếm hợp lệ nhưng khi tồn > 0 cần ghi chú
  await expect.poll(async () => (await readStocktakeLines(id))[0]!.countedQty).toBe(0);
  const lines = await readStocktakeLines(id);
  expect(lines[0]!.countCount).toBe(3);
  await expect
    .poll(async () => (await readCountHistory(id, lines[0]!.lotId)).map((h) => [h.countedQty, h.superseded]))
    .toEqual([[0, false], [11, true], [9, true]]);

  await page.getByRole("button", { name: `Lịch sử ${sku!.code} lô L1` }).click();
  const dialog = page.getByRole("table", { name: "Lịch sử đếm" });
  await expect(dialog).toContainText("Đã bị thay thế");
  await expect(dialog).toContainText("Hiện hành");
});

test("đếm mù: số hệ thống và chênh lệch không xuất hiện trong trang; NOTE_REQUIRED mở ô ghi chú, nhập ghi chú rồi lưu được", async ({ page }) => {
  const manager = await createAccount("MANAGER");
  const sku = await createSku({ code: uniqueSkuCode("KK5D"), name: "Kiểm kê tồn lớn" });
  const unit = (await readSkuUnits(sku.id)).find((u) => u.factor === 1)!;
  await receiveLot(sku.id, unit.id, "98765", "LX", futureDate(60));
  const id = await newStocktake([sku.id]);
  await signIn(page, manager);
  await open(page, id);
  expect(await countAndWait(page, qty(page, sku.code, "LX"), "1")).toBe(422); // lệch lớn: Backend đòi ghi chú
  await expect(page.getByText(/cần ghi chú 3-200 ký tự/)).toBeVisible();
  await expect(page.getByLabel(`Nội dung ghi chú ${sku.code} lô LX`)).toBeVisible();
  // Câu cố định của NOTE_REQUIRED (có chữ "chênh lệch", không kèm số) được phép; mọi chỗ khác thì không.
  const fixed = "Số đếm chênh lệch đáng kể so với hệ thống, cần ghi chú 3-200 ký tự.";
  const shown = await page.locator("body").innerText();
  expect(shown).toContain(fixed);
  const text = shown.replace(fixed, "") + JSON.stringify(await page.evaluate(() => ({ ...sessionStorage })));
  expect(text).not.toMatch(/98[.,]?765/); // tồn hệ thống
  expect(text).not.toMatch(/98[.,]?764/); // độ lệch 1 - 98765
  expect(text).not.toMatch(/chênh lệch|tồn hệ thống|variance|systemQty/i);
  expect(text).not.toMatch(/\d\s?%/); // phần trăm lệch
  await page.getByLabel(`Nội dung ghi chú ${sku.code} lô LX`).fill("Hàng đổ vỡ khi chuyển kho");
  const [response] = await Promise.all([page.waitForResponse((r) => isCount(r.url(), r.request().method())), page.getByRole("button", { name: `Lưu ${sku.code} lô LX` }).click()]);
  expect(response.status()).toBe(201);
  expect((await readStocktakeLines(id))[0]!.countedQty).toBe(1);
  expect((await page.locator("body").innerText())).not.toMatch(/98[.,]?765/);
});

test("đếm theo đơn vị quy đổi: hệ số nhân đúng; số không quy ra nguyên đơn vị gốc bị Backend từ chối ngay trên dòng", async ({ page }) => {
  const manager = await createAccount("MANAGER");
  const [sku] = await seedStockedSkus(uniqueSkuCode("KK5D"), 1);
  await addSkuUnit(sku!.skuId, "hop", 3);
  const id = await newStocktake([sku!.skuId]);
  await signIn(page, manager);
  await open(page, id);
  await qty(page, sku!.code).focus();
  await page.getByLabel(`Đơn vị ${sku!.code} lô L1`).selectOption({ label: "hop" });
  expect(await countAndWait(page, qty(page, sku!.code), "0,5")).toBe(422); // 0,5 x 3 = 1,5: không nguyên
  await expect(table(page)).toContainText(/số nguyên/i);
  expect((await readStocktakeLines(id))[0]!.countedQty).toBeNull();
  expect(await countAndWait(page, qty(page, sku!.code), "3")).toBe(201); // 3 hop x 3 = 9 đơn vị gốc, lệch 10%: không cần ghi chú
  await expect.poll(async () => (await readStocktakeLines(id))[0]!.countedQty).toBe(9);
  expect(await readCountHistory(id, (await readStocktakeLines(id))[0]!.lotId)).toHaveLength(1);
  expect(await unitIdOf(sku!.skuId, "hop")).toBeGreaterThan(0);
});

test("hai người cùng đếm một lô: lần ghi sau thắng, lần trước thành bị thay thế, màn hình người sau có thông báo", async ({ page, browser }) => {
  const a = await createAccount("MANAGER");
  const b = await createAccount("MANAGER");
  const [sku] = await seedStockedSkus(uniqueSkuCode("KK5D"), 1);
  const id = await newStocktake([sku!.skuId]);
  await signIn(page, a);
  await open(page, id);
  const other = await second(browser, b);
  await open(other, id);
  await qty(other, sku!.code).fill("11"); // B bắt đầu nhập khi dòng còn chưa ai đếm
  expect(await countAndWait(page, qty(page, sku!.code), "9")).toBe(201); // A đếm xong trước
  const [response] = await Promise.all([other.waitForResponse((r) => isCount(r.url(), r.request().method())), qty(other, sku!.code).press("Enter")]);
  expect(response.status()).toBe(201);
  await expect(other.getByText(/Có người khác cũng đếm dòng này trong lúc bạn nhập/)).toBeVisible();
  await expect.poll(async () => (await readStocktakeLines(id))[0]!.countedQty).toBe(11);
  const lines = await readStocktakeLines(id);
  await expect.poll(async () => (await readCountHistory(id, lines[0]!.lotId)).map((h) => [h.countedQty, h.superseded])).toEqual([[11, false], [9, true]]);
  await other.context().close();
});

test("lô phát sinh sau khi mở đợt hiện ở bảng lô chưa có dòng và đếm được từ đó", async ({ page }) => {
  const manager = await createAccount("MANAGER");
  const [sku] = await seedStockedSkus(uniqueSkuCode("KK5D"), 1);
  const id = await newStocktake([sku!.skuId]);
  await receiveLot(sku!.skuId, sku!.unitId, "4", "LNEW", futureDate(60));
  expect((await readUnlisted(id)).total).toBe(1);
  await signIn(page, manager);
  await open(page, id);
  await expect(page.getByRole("heading", { name: "Lô chưa có dòng (1)" })).toBeVisible();
  expect(await countAndWait(page, qty(page, sku!.code, "LNEW"), "4")).toBe(201);
  const lines = await readStocktakeLines(id);
  expect(lines.find((l) => l.lotCode === "LNEW")!.countedQty).toBe(4);
});

test("đợt 52 dòng: hai trang, không thiếu và không trùng dòng so với Backend", async ({ page }) => {
  const manager = await createAccount("MANAGER");
  const skus = await seedStockedSkus(uniqueSkuCode("KK5D"), 26, 2);
  const id = await newStocktake(skus.map((s) => s.skuId));
  const expected = (await readStocktakeLines(id)).map((l) => l.lotId).sort((a, b) => a - b);
  expect(expected).toHaveLength(52);
  await signIn(page, manager);
  await open(page, id);
  const lotsOnPage = async () => (await table(page).locator("tr[data-lot-id]").evaluateAll((rows) => rows.map((row) => Number(row.getAttribute("data-lot-id")))));
  await expect(page.getByLabel("Vị trí trang")).toContainText("Dòng 1-50 / 52");
  const first = await lotsOnPage();
  expect(first).toHaveLength(50);
  await page.getByRole("button", { name: "Sau" }).click();
  await expect(page.getByLabel("Vị trí trang")).toContainText("Dòng 51-52 / 52");
  const next = await lotsOnPage();
  expect(next).toHaveLength(2);
  expect([...first, ...next].sort((a, b) => a - b)).toEqual(expected);
  expect(new Set([...first, ...next]).size).toBe(52);
});

test("hơn 100 lô chưa có dòng: hiện 100 trên tổng 101; đếm bớt một lô thì lô còn lại hiện ra khi tải lại", async ({ page }) => {
  const manager = await createAccount("MANAGER");
  const [sku] = await seedStockedSkus(uniqueSkuCode("KK5D"), 1);
  const id = await newStocktake([sku!.skuId]);
  await receiveManyLots(sku!.skuId, sku!.unitId, 101, "LU", futureDate(60));
  expect((await readUnlisted(id)).total).toBe(101);
  await signIn(page, manager);
  await open(page, id);
  await expect(page.getByRole("heading", { name: "Lô chưa có dòng (101)" })).toBeVisible();
  await expect(page.getByText("Đang hiện 100 trong 101 lô")).toBeVisible();
  const lot = (await readUnlisted(id)).shown[0]!;
  expect(lot.skuCode).toBe(sku!.code);
  const lotCode = (await readStocktakeLines(id)).length; // dòng gốc L1 vẫn là một dòng
  expect(lotCode).toBe(1);
  await page.getByLabel(new RegExp(`^Số đếm ${sku!.code} lô LU-`)).first().fill("1");
  const [response] = await Promise.all([page.waitForResponse((r) => isCount(r.url(), r.request().method())), page.getByLabel(new RegExp(`^Số đếm ${sku!.code} lô LU-`)).first().press("Enter")]);
  expect(response.status()).toBe(201);
  await expect.poll(async () => (await readUnlisted(id)).total).toBe(100);
  await page.reload();
  await expect(page.getByRole("heading", { name: "Lô chưa có dòng (100)" })).toBeVisible();
  await expect(page.getByText(/Đang hiện/)).toHaveCount(0);
});

test("mất phản hồi dù máy chủ đã nhận: khóa dòng, Kiểm tra rồi Gửi lại đúng nội dung cũ chỉ tạo đúng một lần đếm", async ({ page }) => {
  const manager = await createAccount("MANAGER");
  const [sku] = await seedStockedSkus(uniqueSkuCode("KK5D"), 1);
  const id = await newStocktake([sku!.skuId]);
  await signIn(page, manager);
  await open(page, id);
  let serverStatus = 0;
  await page.route(/\/api\/stocktakes\/\d+\/counts$/, async (route) => {
    if (route.request().method() !== "POST") return route.fallback();
    serverStatus = (await route.fetch()).status(); // máy chủ đã xử lý thật
    return route.abort("connectionreset"); // nhưng phản hồi không về tới trình duyệt
  }, { times: 1 });
  await qty(page, sku!.code).fill("9");
  await qty(page, sku!.code).press("Enter");
  await expect(reconcile(page)).toBeVisible();
  // Khung đối soát hiện NGAY khi bấm gửi (thân và requestId được lưu trước khi gửi), nên phải chờ handler gọi xong máy chủ.
  await expect.poll(() => serverStatus, { message: "máy chủ phải ghi thật (201) trước khi ngắt phản hồi" }).toBe(201);
  await expect(qty(page, sku!.code)).toHaveCount(0);
  expect(await stocktakeCountTotal(id)).toBe(1);
  await reconcile(page).getByRole("button", { name: /^Kiểm tra / }).click();
  await expect(reconcile(page)).toContainText(/Có 1 lần đếm của tài khoản này/);
  const [response] = await Promise.all([page.waitForResponse((r) => isCount(r.url(), r.request().method())), reconcile(page).getByRole("button", { name: /Gửi lại đúng nội dung cũ/ }).click()]);
  expect(response.status()).toBe(200);
  expect(response.headers()["idempotent-replayed"]).toBe("true");
  await expect(reconcile(page)).toHaveCount(0);
  expect(await stocktakeCountTotal(id)).toBe(1); // không ghi trùng
  await expect.poll(async () => (await readStocktakeLines(id))[0]!.countedQty).toBe(9);
});

test("mất kết nối trước khi máy chủ nhận, rồi tải lại trang: khung đối soát còn nguyên và không tự gửi; gửi lại ghi đúng một lần", async ({ page }) => {
  const manager = await createAccount("MANAGER");
  const [sku] = await seedStockedSkus(uniqueSkuCode("KK5D"), 1);
  const id = await newStocktake([sku!.skuId]);
  await signIn(page, manager);
  await open(page, id);
  await page.route(/\/api\/stocktakes\/\d+\/counts$/, (route) => (route.request().method() === "POST" ? route.abort("connectionreset") : route.fallback()), { times: 1 });
  await qty(page, sku!.code).fill("11"); // hợp lệ về nghiệp vụ (lệch 10%): lần gửi lại sau này phải thành công
  await qty(page, sku!.code).press("Enter");
  await expect(reconcile(page)).toBeVisible();
  expect(await stocktakeCountTotal(id)).toBe(0);
  const posts: string[] = [];
  page.on("request", (request) => {
    if (isCount(request.url(), request.method())) posts.push(request.url());
  });
  await page.reload();
  await expect(reconcile(page)).toBeVisible();
  await page.waitForLoadState("networkidle");
  expect(posts).toEqual([]);
  expect(await stocktakeCountTotal(id)).toBe(0);
  await reconcile(page).getByRole("button", { name: /^Kiểm tra / }).click();
  await expect(reconcile(page)).toContainText(/Chưa thấy lần đếm nào/);
  const [response] = await Promise.all([page.waitForResponse((r) => isCount(r.url(), r.request().method())), reconcile(page).getByRole("button", { name: /Gửi lại đúng nội dung cũ/ }).click()]);
  expect(response.status()).toBe(201);
  expect(await stocktakeCountTotal(id)).toBe(1);
});

test("đợt bị hủy khi đang đếm: khóa đếm, ẩn bảng nhưng khung đối soát của lần chưa rõ vẫn còn", async ({ page }) => {
  const manager = await createAccount("MANAGER");
  const skus = await seedStockedSkus(uniqueSkuCode("KK5D"), 2);
  const id = await newStocktake(skus.map((s) => s.skuId));
  await signIn(page, manager);
  await open(page, id);
  await page.route(/\/api\/stocktakes\/\d+\/counts$/, (route) => (route.request().method() === "POST" ? route.abort("connectionreset") : route.fallback()), { times: 1 });
  await qty(page, skus[0]!.code).fill("2");
  await qty(page, skus[0]!.code).press("Enter");
  await expect(reconcile(page)).toBeVisible();
  expect(await cancelStatusAs(null, id)).toBeLessThan(300);
  await qty(page, skus[1]!.code).fill("4");
  const [response] = await Promise.all([page.waitForResponse((r) => isCount(r.url(), r.request().method())), qty(page, skus[1]!.code).press("Enter")]);
  expect(response.status()).toBe(409);
  await expect(page.getByText("Đợt kiểm kê không còn ở trạng thái đang kiểm, không đếm thêm được.")).toBeVisible();
  await expect(table(page)).toHaveCount(0);
  await expect(reconcile(page)).toBeVisible();
  await page.reload();
  await expect(table(page)).toHaveCount(0);
  await expect(reconcile(page)).toBeVisible();
  expect(await stocktakeCountTotal(id)).toBe(0);
});

test("STAFF đếm được; Enter nhảy sang dòng chưa đếm kế tiếp; danh sách có liên kết Đếm cho đợt đang kiểm", async ({ page }) => {
  const staff = await createAccount("STAFF");
  const skus = await seedStockedSkus(uniqueSkuCode("KK5D"), 3);
  const id = await newStocktake(skus.map((s) => s.skuId));
  await signIn(page, staff);
  await page.goto("/stocktakes");
  await page.getByRole("link", { name: `Đếm đợt kiểm kê #${id}` }).click();
  await expect(page).toHaveURL(new RegExp(`/stocktakes/${id}$`));
  await expect(table(page)).toBeVisible();
  expect(await countAndWait(page, qty(page, skus[0]!.code), "10")).toBe(201);
  await expect(qty(page, skus[1]!.code)).toBeFocused();
  expect(await countAndWait(page, qty(page, skus[1]!.code), "10")).toBe(201);
  await expect(qty(page, skus[2]!.code)).toBeFocused();
  const done = (await readStocktakeLines(id)).filter((l) => l.countedQty !== null).length;
  expect(done).toBe(2);
});

test("đếm xong mọi dòng: không có chênh lệch trong trang, Backend ghi đủ số lần đếm", async ({ page }) => {
  const manager = await createAccount("MANAGER");
  const skus = await seedStockedSkus(uniqueSkuCode("KK5D"), 2);
  const id = await newStocktake(skus.map((s) => s.skuId));
  await signIn(page, manager);
  await open(page, id);
  for (const sku of skus) expect(await countAndWait(page, qty(page, sku.code), "10")).toBe(201);
  await expect(page.getByText(/Mọi dòng đã có số đếm và không còn lô chưa có dòng/)).toBeVisible();
  expect(await stocktakeCountTotal(id)).toBe(2);
  expect(await countRaw(manager, id, (await readStocktakeLines(id))[0]!.lotId, skus[0]!.unitId, 10)).toMatchObject({ status: 201 });
});
