import { expect, test, type Page } from "@playwright/test";
import {
  addSkuUnit, changeRole, countWastes, createAccount, createSku, issueRaw, readRaw, readSkuUnits, receiveExpiredLot, receiveLot, receiveManyLots,
  setSkuActive, uniqueSkuCode, wasteDirect, wasteRaw,
} from "./support/backend";
import { signIn } from "./support/ui";

/**
 * Hủy hàng (đợt 4.4e; docs/62): trình duyệt -> Next.js -> Backend thật -> PostgreSQL dùng một lần.
 * Lô do người dùng chọn đích danh (không FEFO); lô hết hạn và SKU vô hiệu còn tồn vẫn hủy được.
 * Lô hết hạn tạo bằng nhập lùi 47 giờ theo múi giờ Asia/Ho_Chi_Minh (không phụ thuộc giờ chạy, kể cả sát nửa đêm).
 */

type Seeded = { code: string; skuId: number; baseUnit: number; box: number };

async function seed(): Promise<Seeded> {
  const code = uniqueSkuCode("ZZ-HH");
  const skuId = (await createSku({ code, name: `Hủy ${code}`, trackExpiry: true })).id;
  await addSkuUnit(skuId, "xe", 1_000_000);
  const units = await readSkuUnits(skuId);
  return { code, skuId, baseUnit: units.find((unit) => unit.factor === 1)!.id, box: units.find((unit) => unit.factor === 1_000_000)!.id };
}

const day = (offset: number) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Ho_Chi_Minh" }).format(Date.now() + offset * 86_400_000);
/** Giờ Việt Nam cách hiện tại `hours` giờ, theo dạng của ô `datetime-local`. */
const hoursAgo = (hours: number) => new Date(Date.now() - hours * 3_600_000 + 7 * 3_600_000).toISOString().slice(0, 16);
const row = (page: Page, index = 1) => page.getByRole("group", { name: `Dòng ${index}` });
const unresolved = (page: Page) => page.getByRole("region", { name: "Chưa rõ kết quả" });
const resendButton = (page: Page) => page.getByRole("button", { name: "Gửi lại đúng nội dung cũ" });
const postButton = (page: Page) => page.getByRole("button", { name: "Ghi sổ", exact: true });
const DOCUMENT_URL = /\/documents\/\d+$/;
const BIG = 123456789012123456n;
const REASON = "Hỏng do mất lạnh";

/** Lô trong ô chọn: tìm theo mã (mỗi lô một `option`), lấy giá trị rồi chọn. Chờ danh sách lô tải xong. */
async function chooseLot(page: Page, lotCode: string) {
  const option = row(page).getByLabel("Lô", { exact: true }).locator("option", { hasText: lotCode });
  await expect(option).toHaveCount(1);
  await row(page).getByLabel("Lô", { exact: true }).selectOption((await option.getAttribute("value"))!);
}

async function fill(page: Page, sku: { code: string; baseUnit: number; box: number }, line: { unit?: number; qty: string; lot: string; reason?: string | null }) {
  await row(page).getByRole("combobox", { name: "SKU" }).fill(sku.code);
  await page.getByRole("option", { name: new RegExp(sku.code) }).click();
  await row(page).getByLabel("Đơn vị", { exact: true }).selectOption(String(line.unit ?? sku.baseUnit));
  await chooseLot(page, line.lot);
  await row(page).getByLabel("Số lượng", { exact: true }).fill(line.qty);
  if (line.reason !== null) await page.getByLabel("Lý do hủy").fill(line.reason ?? REASON);
}

/** Bấm Xem trước và trả về văn bản nguyên văn Backend trả (để so đúng từng chữ số). */
async function preview(page: Page): Promise<string> {
  const response = page.waitForResponse((r) => new URL(r.url()).pathname === "/api/wastes/preview");
  await page.getByRole("button", { name: "Xem trước", exact: true }).click();
  const text = await (await response).text();
  await expect(page.getByRole("region", { name: "Xem trước" })).toBeVisible();
  return text;
}

async function post(page: Page) {
  await postButton(page).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Ghi sổ" }).click();
}

/** Thân các request POST do **form** gửi (không tính request do test tự gọi bằng `fetch` trong trang). */
function sent(page: Page) {
  const bodies: Record<string, string[]> = { "/api/wastes": [], "/api/wastes/preview": [] };
  page.on("request", (request) => {
    const path = new URL(request.url()).pathname;
    if (request.method() === "POST" && path in bodies) bodies[path]!.push(request.postData() ?? "");
  });
  return bodies;
}

async function loseNextResponse(page: Page) {
  await page.route(
    "**/api/wastes",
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
  await page.goto("/wastes/new");
  await expect(row(page)).toBeVisible();
  return account;
}

/** Dòng chứng từ `{"lotCode":..,"baseQty":..}` theo đúng thứ tự trong thân chữ. */
const docLines = (text: string) => [...text.slice(text.indexOf('"lines"')).matchAll(/"lotCode":"([^"]+)"[^{}]*?"baseQty":(\d+)/g)].map((m) => [m[1]!, m[2]!] as const);
const previewLines = (text: string) => [...text.slice(text.indexOf('"lines"'), text.indexOf('"shortages"')).matchAll(/"lotCode":"([^"]+)"[^{}]*?"baseQty":(\d+)/g)].map((m) => [m[1]!, m[2]!] as const);
/** Tồn của lô theo Backend; `null` nếu lô không có trong danh sách (mặc định chỉ liệt kê lô còn tồn, nên hết tồn cũng là `null`). */
const lotQuantity = async (skuId: number, lotCode: string) => {
  const text = await readRaw(`/api/inventory/lots?skuId=${skuId}&size=100`);
  return new RegExp(`"lotCode":"${lotCode}"[^{}]*?"quantity":(-?\\d+)`).exec(text)?.[1] ?? null;
};
const idOfUrl = (page: Page) => page.url().split("/").pop();

test("hủy đúng lô đã chọn (không FEFO): xem trước và phiếu cùng lô, từng chữ số; lô khác không bị đụng; quy đổi hộp -> ml của Backend", async ({ page }) => {
  const sku = await seed();
  // Lô A hết hạn sớm (FEFO sẽ chọn A), lô B hết hạn muộn nhưng là lô người dùng chọn. B = 123456789012,123956 hộp = BIG + 500 ml.
  await receiveLot(sku.skuId, sku.baseUnit, "400", "ZZ-A", day(10));
  await receiveLot(sku.skuId, sku.box, "123456789012.123956", "ZZ-B", day(30));
  const bodies = sent(page);
  await start(page);
  await fill(page, sku, { unit: sku.box, qty: "123456789012,123456", lot: "ZZ-B" });
  const previewText = await preview(page);
  const expected = [["ZZ-B", String(BIG)]] as const;
  expect(previewLines(previewText)).toEqual(expected);
  expect(previewText).toContain('"feasible":true');
  await expect(page.getByRole("table", { name: "Lô hủy" }).getByRole("row", { name: /ZZ-B/ })).toContainText("123.456.789.012.123.456 ml");
  await post(page);
  await expect(page).toHaveURL(DOCUMENT_URL);

  expect(bodies["/api/wastes"]).toHaveLength(1);
  for (const absent of ["fefoOverrideReason", "note", "confirmLargeQuantity", "unitCost"]) expect(bodies["/api/wastes"]![0]).not.toContain(absent);
  expect(bodies["/api/wastes"]![0]).toContain('"enteredQty":123456789012.123456');
  expect(bodies["/api/wastes"]![0]).toContain(`"reason":"${REASON}"`);
  const detail = await readRaw(`/api/documents/${idOfUrl(page)}`);
  expect(detail).toContain('"type":"WASTE"');
  expect(detail).toContain(REASON);
  expect(docLines(detail)).toEqual(expected);
  expect(await lotQuantity(sku.skuId, "ZZ-B")).toBe("500");
  expect(await lotQuantity(sku.skuId, "ZZ-A")).toBe("400");
  expect(await countWastes(sku.skuId)).toBe(1);
});

test("lô hết hạn hủy được; cùng lô đó xuất thì Backend từ chối LOT_EXPIRED (đối chứng)", async ({ page }) => {
  const sku = await seed();
  await receiveExpiredLot(sku.skuId, sku.baseUnit, 80, "ZZ-CU");
  await start(page);
  await row(page).getByRole("combobox", { name: "SKU" }).fill(sku.code);
  await page.getByRole("option", { name: new RegExp(sku.code) }).click();
  await expect(row(page).getByLabel("Lô", { exact: true }).locator("option", { hasText: "ZZ-CU" })).toContainText("(hết hạn)");
  await row(page).getByLabel("Đơn vị", { exact: true }).selectOption(String(sku.baseUnit));
  await chooseLot(page, "ZZ-CU");
  await row(page).getByLabel("Số lượng", { exact: true }).fill("30");
  await page.getByLabel("Lý do hủy").fill(REASON);
  const previewText = await preview(page);
  expect(previewLines(previewText)).toEqual([["ZZ-CU", "30"]]);
  expect(previewText).toContain('"expired":true');
  await post(page);
  await expect(page).toHaveURL(DOCUMENT_URL);
  expect(await lotQuantity(sku.skuId, "ZZ-CU")).toBe("50");

  // Đối chứng: hàng hết hạn chỉ được hủy, không được xuất.
  const lotId = Number((await readRaw(`/api/inventory/lots?skuId=${sku.skuId}&size=100`)).match(/"lotId":(\d+)/)![1]);
  const issued = await issueRaw({ requestId: crypto.randomUUID(), lines: [{ skuId: sku.skuId, unitId: sku.baseUnit, enteredQty: 1, lotId, fefoOverrideReason: "Thử xuất lô hết hạn" }] });
  expect(issued.status).toBe(422);
  expect(issued.code).toBe("LOT_EXPIRED");
});

test("thiếu lô hoặc lý do bị chặn: web không gửi xem trước/ghi sổ; gọi thẳng API cũng bị 422, không có phiếu", async ({ page }) => {
  const sku = await seed();
  await receiveLot(sku.skuId, sku.baseUnit, "100", "ZZ-L", day(20));
  const bodies = sent(page);
  await start(page);
  await row(page).getByRole("combobox", { name: "SKU" }).fill(sku.code);
  await page.getByRole("option", { name: new RegExp(sku.code) }).click();
  await row(page).getByLabel("Đơn vị", { exact: true }).selectOption(String(sku.baseUnit));
  await row(page).getByLabel("Số lượng", { exact: true }).fill("5");
  await page.getByRole("button", { name: "Xem trước", exact: true }).click();
  await expect(row(page).getByText("Chọn lô cần hủy")).toBeVisible();
  expect(bodies["/api/wastes/preview"]).toHaveLength(0);

  await chooseLot(page, "ZZ-L");
  await preview(page);
  await postButton(page).click();
  await expect(page.getByText("Lý do hủy 3-200 ký tự")).toBeVisible();
  await expect(page.getByRole("alertdialog")).toHaveCount(0);
  expect(bodies["/api/wastes"]).toHaveLength(0);

  const lotId = Number((await readRaw(`/api/inventory/lots?skuId=${sku.skuId}&size=100`)).match(/"lotId":(\d+)/)![1]);
  const line = { skuId: sku.skuId, unitId: sku.baseUnit, enteredQty: 1 };
  const noLot = await wasteRaw({ requestId: crypto.randomUUID(), reason: REASON, lines: [line] });
  const noReason = await wasteRaw({ requestId: crypto.randomUUID(), lines: [{ ...line, lotId }] });
  const shortReason = await wasteRaw({ requestId: crypto.randomUUID(), reason: "ab", lines: [{ ...line, lotId }] });
  expect([noLot.status, noReason.status, shortReason.status]).toEqual([422, 422, 422]);
  expect(await countWastes(sku.skuId)).toBe(0);
  expect(await lotQuantity(sku.skuId, "ZZ-L")).toBe("100");
});

test("nhân viên hủy được (lô + lý do), không có ô thời điểm nghiệp vụ", async ({ page }) => {
  const sku = await seed();
  await receiveLot(sku.skuId, sku.baseUnit, "100", "ZZ-NV", day(20));
  const bodies = sent(page);
  await start(page, "STAFF");
  await expect(page.getByLabel(/Thời điểm nghiệp vụ/)).toHaveCount(0);
  await fill(page, sku, { qty: "40", lot: "ZZ-NV" });
  await preview(page);
  await post(page);
  await expect(page).toHaveURL(DOCUMENT_URL);
  expect(bodies["/api/wastes"]![0]).not.toContain("occurredAt");
  expect(docLines(await readRaw(`/api/documents/${idOfUrl(page)}`))).toEqual([["ZZ-NV", "40"]]);
  expect(await lotQuantity(sku.skuId, "ZZ-NV")).toBe("60");
});

test("thiếu tồn không ghi; tồn đổi sau xem trước thì 409: giữ nháp và lý do, bắt xem trước lại; sửa lý do không bỏ xem trước", async ({ page }) => {
  const sku = await seed();
  await receiveLot(sku.skuId, sku.baseUnit, "10", "ZZ-T", day(20));
  await start(page);

  await fill(page, sku, { qty: "11", lot: "ZZ-T" });
  await preview(page);
  await expect(page.getByRole("list", { name: "Thiếu hàng" })).toContainText("Tồn hiện tại không đủ");
  await expect(postButton(page)).toBeDisabled();
  expect(await countWastes(sku.skuId)).toBe(0);

  await row(page).getByLabel("Số lượng", { exact: true }).fill("8");
  await expect(page.getByRole("region", { name: "Xem trước" })).toHaveCount(0);
  await preview(page);
  await expect(postButton(page)).toBeEnabled();
  await page.getByLabel("Lý do hủy").fill("Lý do được sửa sau khi xem trước");
  await expect(page.getByRole("region", { name: "Xem trước" })).toBeVisible();
  await expect(postButton(page)).toBeEnabled();

  // Người khác hủy 5 ml của cùng lô trong lúc phiếu này chờ: còn 5, phiếu cần 8.
  const lotId = Number((await readRaw(`/api/inventory/lots?skuId=${sku.skuId}&size=100`)).match(/"lotId":(\d+)/)![1]);
  await wasteDirect(sku.skuId, sku.baseUnit, 5, lotId);
  await post(page);
  await expect(page.getByRole("alert").first()).toBeVisible();
  await expect(page.getByRole("list", { name: "Thiếu hàng" })).toBeVisible();
  await expect(page.getByRole("region", { name: "Xem trước" })).toHaveCount(0);
  await expect(postButton(page)).toBeDisabled();
  await expect(row(page).getByLabel("Số lượng", { exact: true })).toHaveValue("8");
  await expect(page.getByLabel("Lý do hủy")).toHaveValue("Lý do được sửa sau khi xem trước");
  expect(await countWastes(sku.skuId)).toBe(1);

  await row(page).getByLabel("Số lượng", { exact: true }).fill("5");
  await preview(page);
  await post(page);
  await expect(page).toHaveURL(DOCUMENT_URL);
  expect(await countWastes(sku.skuId)).toBe(2);
  expect(["0", null]).toContain(await lotQuantity(sku.skuId, "ZZ-T"));
});

test("ghi lùi giờ: thiếu tồn tại thời điểm nghiệp vụ khi lô nhận sau đó (INSUFFICIENT_STOCK_AT_TIME)", async ({ page }) => {
  const sku = await seed();
  await receiveLot(sku.skuId, sku.baseUnit, "100", "ZZ-MOI", day(20));
  await start(page);
  await fill(page, sku, { qty: "10", lot: "ZZ-MOI" });
  await page.getByLabel(/Thời điểm nghiệp vụ/).fill(hoursAgo(2));
  await preview(page);
  await expect(page.getByRole("list", { name: "Thiếu hàng" })).toContainText("tại thời điểm nghiệp vụ không đủ");
  await expect(postButton(page)).toBeDisabled();
  expect(await countWastes(sku.skuId)).toBe(0);
});

test("mất phản hồi sau khi đã ghi; tải lại rồi gửi lại: đúng một phiếu, cùng requestId và thân", async ({ page }) => {
  const sku = await seed();
  await receiveLot(sku.skuId, sku.baseUnit, "100", "ZZ-R", day(20));
  const bodies = sent(page);
  await start(page);
  await fill(page, sku, { qty: "20", lot: "ZZ-R" });
  await preview(page);
  await loseNextResponse(page);
  await post(page);
  await expect(unresolved(page)).toBeVisible();
  await expect(row(page)).toHaveCount(0);
  expect(await countWastes(sku.skuId)).toBe(1);

  await page.reload();
  await expect(unresolved(page)).toBeVisible();
  await expect(unresolved(page)).toContainText(REASON);
  await resendButton(page).click();
  await expect(page).toHaveURL(DOCUMENT_URL);
  expect(bodies["/api/wastes"]).toHaveLength(2);
  expect(bodies["/api/wastes"]![1]).toBe(bodies["/api/wastes"]![0]);
  expect(await countWastes(sku.skuId)).toBe(1);
  expect(await lotQuantity(sku.skuId, "ZZ-R")).toBe("80");
});

test("gửi chưa rõ có thời điểm lùi rồi bị hạ xuống nhân viên: nháp không bị sửa, vẫn gửi lại đúng thân cũ, không bỏ được; vẫn một phiếu", async ({ page }) => {
  const sku = await seed();
  await receiveLot(sku.skuId, sku.baseUnit, "100", "ZZ-H", day(20), new Date(Date.now() - 5 * 3_600_000).toISOString());
  const bodies = sent(page);
  const account = await start(page);
  await fill(page, sku, { qty: "10", lot: "ZZ-H" });
  await page.getByLabel(/Thời điểm nghiệp vụ/).fill(hoursAgo(2));
  await preview(page);
  await loseNextResponse(page);
  await post(page);
  await expect(unresolved(page)).toBeVisible();
  const stored = () => page.evaluate((id) => sessionStorage.getItem(`si:draft:${id}:waste`), account.id);
  const before = JSON.parse((await stored())!) as { sent: { body: string }; intent: { requestId: string } };
  expect(before.sent.body).toContain('"occurredAt"');
  expect(await countWastes(sku.skuId)).toBe(1);

  await changeRole(account.id, "STAFF");
  await page.reload();
  await expect(unresolved(page)).toBeVisible();
  await expect(page.getByText(/Chỉ quản lý hoặc chủ sở hữu được bỏ yêu cầu/)).toBeVisible();
  const during = JSON.parse((await stored())!) as { sent: { body: string }; intent: { requestId: string } };
  expect(during.sent.body).toBe(before.sent.body);
  expect(during.intent.requestId).toBe(before.intent.requestId);

  // Backend tra requestId trước khi xét quyền ghi lùi (đọc từ mã): trả lại phiếu cũ, không ghi lần hai.
  await resendButton(page).click();
  await expect(page).toHaveURL(DOCUMENT_URL);
  expect(bodies["/api/wastes"]![1]).toBe(bodies["/api/wastes"]![0]);
  expect(await countWastes(sku.skuId)).toBe(1);
});

test("SKU vô hiệu còn tồn hủy được; hai phiên cùng hủy hết lô cuối: một phiếu thành công, một 409, tồn không âm", async ({ page, browser }) => {
  const sku = await seed();
  await receiveLot(sku.skuId, sku.baseUnit, "25", "ZZ-CUOI", day(12));
  await setSkuActive(sku.skuId, false);
  const account = await createAccount("MANAGER");
  await signIn(page, account);
  const other = await browser.newPage();
  await signIn(other, account);
  for (const tab of [page, other]) {
    await tab.goto("/wastes/new");
    await row(tab).getByRole("combobox", { name: "SKU" }).fill(sku.code);
    await expect(tab.getByRole("option", { name: new RegExp(`${sku.code}.*vô hiệu`) })).toBeVisible();
    await fill(tab, sku, { qty: "25", lot: "ZZ-CUOI" });
    await preview(tab);
  }
  await post(page);
  await expect(page).toHaveURL(DOCUMENT_URL);
  await post(other);
  await expect(other.getByRole("alert").first()).toBeVisible();
  await expect(other.getByRole("list", { name: "Thiếu hàng" })).toBeVisible();
  expect(await countWastes(sku.skuId)).toBe(1);
  expect(["0", null]).toContain(await lotQuantity(sku.skuId, "ZZ-CUOI"));
  await other.close();
});

test("SKU có 101 lô còn tồn: lô thứ 101 (trang 2 của Backend) vẫn chọn và hủy được", async ({ page }) => {
  const sku = await seed();
  await receiveManyLots(sku.skuId, sku.baseUnit, 101, "ZZ-N", day(20));
  const bodies = sent(page);
  await start(page);
  await row(page).getByRole("combobox", { name: "SKU" }).fill(sku.code);
  await page.getByRole("option", { name: new RegExp(sku.code) }).click();
  await expect(row(page).getByLabel("Lô", { exact: true }).locator("option")).toHaveCount(102); // 101 lô + dòng "—"
  await fill(page, sku, { qty: "1", lot: "ZZ-N-101" });
  expect(previewLines(await preview(page))).toEqual([["ZZ-N-101", "1"]]);
  await post(page);
  await expect(page).toHaveURL(DOCUMENT_URL);
  expect(bodies["/api/wastes"]).toHaveLength(1);
  expect(docLines(await readRaw(`/api/documents/${idOfUrl(page)}`))).toEqual([["ZZ-N-101", "1"]]);
  expect(["0", null]).toContain(await lotQuantity(sku.skuId, "ZZ-N-101"));
});

test("bàn phím, bấm đúp, tablet dọc và menu Hủy hàng", async ({ page }) => {
  const sku = await seed();
  await receiveLot(sku.skuId, sku.baseUnit, "90", "ZZ-BP", day(18));
  await signIn(page, await createAccount("MANAGER"));
  await page.goto("/");
  // Menu thu gọn ở 768 px: bấm menu ở màn rộng trước rồi mới thu nhỏ (bài học 4.4d).
  await page.getByRole("navigation", { name: "Menu chính" }).getByRole("link", { name: "Hủy hàng" }).click();
  await expect(page).toHaveURL(/\/wastes\/new$/);
  await page.setViewportSize({ width: 768, height: 1024 });
  const picker = row(page).getByRole("combobox", { name: "SKU" });
  await picker.fill(sku.code);
  await expect(page.getByRole("option", { name: new RegExp(sku.code) })).toBeVisible();
  await picker.press("Enter");
  await row(page).getByLabel("Đơn vị", { exact: true }).selectOption(String(sku.baseUnit));
  await chooseLot(page, "ZZ-BP");
  await page.getByLabel("Lý do hủy").fill(REASON);
  await row(page).getByLabel("Số lượng", { exact: true }).fill("3");
  await row(page).getByLabel("Số lượng", { exact: true }).press("Control+Enter");
  await expect(page.getByRole("region", { name: "Xem trước" })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);

  await postButton(page).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Ghi sổ" }).dblclick();
  await expect(page).toHaveURL(DOCUMENT_URL);
  expect(await countWastes(sku.skuId)).toBe(1);
});
