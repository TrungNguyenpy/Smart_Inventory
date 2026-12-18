import { expect, test, type Page } from "@playwright/test";
import {
  addSkuUnit, changeRole, countIssues, createAccount, createSku, issueDirect, issueWithLotStatusAs, readLots, readRaw, readSkuUnits,
  receiveLot, setSkuActive, uniqueSkuCode,
} from "./support/backend";
import { signIn } from "./support/ui";

/**
 * Xuất kho và FEFO (đợt 4.4d; docs/60): trình duyệt -> Next.js -> Backend thật -> PostgreSQL dùng một lần.
 * FEFO hoàn toàn do Backend; web chỉ hiển thị kết quả xem trước và gửi lại đúng nội dung.
 */

type Seeded = { code: string; skuId: number; baseUnit: number; box: number };

async function seed(): Promise<Seeded> {
  const code = uniqueSkuCode("ZZ-XK");
  const skuId = (await createSku({ code, name: `Xuất ${code}`, trackExpiry: true })).id;
  await addSkuUnit(skuId, "xe", 1_000_000);
  const units = await readSkuUnits(skuId);
  return { code, skuId, baseUnit: units.find((unit) => unit.factor === 1)!.id, box: units.find((unit) => unit.factor === 1_000_000)!.id };
}

const day = (offset: number) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Ho_Chi_Minh" }).format(Date.now() + offset * 86_400_000);
/** Giờ Việt Nam cách hiện tại `hours` giờ, theo dạng của ô `datetime-local`. */
const hoursAgo = (hours: number) => new Date(Date.now() - hours * 3_600_000 + 7 * 3_600_000).toISOString().slice(0, 16);
const isoAgo = (hours: number) => `${hoursAgo(hours)}:00+07:00`;
const row = (page: Page, index = 1) => page.getByRole("group", { name: `Dòng ${index}` });
const unresolved = (page: Page) => page.getByRole("region", { name: "Chưa rõ kết quả" });
const resendButton = (page: Page) => page.getByRole("button", { name: "Gửi lại đúng nội dung cũ" });
const postButton = (page: Page) => page.getByRole("button", { name: "Ghi sổ", exact: true });
const DOCUMENT_URL = /\/documents\/\d+$/;
const BIG = 123456789012123456n;

async function fill(page: Page, sku: { code: string; baseUnit: number; box: number }, line: { unit?: number; qty: string }) {
  await row(page).getByRole("combobox", { name: "SKU" }).fill(sku.code);
  await page.getByRole("option", { name: new RegExp(sku.code) }).click();
  await row(page).getByLabel("Đơn vị", { exact: true }).selectOption(String(line.unit ?? sku.baseUnit));
  await row(page).getByLabel("Số lượng", { exact: true }).fill(line.qty);
}

/** Bấm Xem trước và trả về văn bản nguyên văn Backend trả (để so đúng từng chữ số). */
async function preview(page: Page): Promise<string> {
  const response = page.waitForResponse((r) => new URL(r.url()).pathname === "/api/issues/preview");
  await page.getByRole("button", { name: "Xem trước", exact: true }).click();
  const text = await (await response).text();
  await expect(page.getByRole("region", { name: "Xem trước" })).toBeVisible();
  return text;
}

async function post(page: Page) {
  await postButton(page).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Ghi sổ" }).click();
}

function sent(page: Page) {
  const bodies: Record<string, string[]> = { "/api/issues": [], "/api/issues/preview": [] };
  page.on("request", (request) => {
    const path = new URL(request.url()).pathname;
    if (request.method() === "POST" && path in bodies) bodies[path]!.push(request.postData() ?? "");
  });
  return bodies;
}

async function loseNextResponse(page: Page) {
  await page.route(
    "**/api/issues",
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
  await page.goto("/issues/new");
  await expect(row(page)).toBeVisible();
  return account;
}

/**
 * Hai lô: A hết hạn sớm (400 ml), B hết hạn muộn. Mặc định B = 123456789012,123956 hộp = BIG + 500 ml (18 chữ số):
 * `enteredQty` chỉ nhận tối đa 12 chữ số nguyên nên lô lớn phải nhập theo đơn vị hộp.
 */
async function seedTwoLots(sku: Seeded, big?: string) {
  await receiveLot(sku.skuId, sku.baseUnit, "400", "ZZ-A", day(10));
  if (big) await receiveLot(sku.skuId, sku.baseUnit, big, "ZZ-B", day(30));
  else await receiveLot(sku.skuId, sku.box, "123456789012.123956", "ZZ-B", day(30));
}

/** Dòng chứng từ `{"lotCode":..,"baseQty":..}` theo đúng thứ tự trong thân chữ. */
const docLines = (text: string) => [...text.slice(text.indexOf('"lines"')).matchAll(/"lotCode":"([^"]+)"[^{}]*?"baseQty":(\d+)/g)].map((m) => [m[1]!, m[2]!] as const);
const previewLines = (text: string) => [...text.slice(text.indexOf('"lines"'), text.indexOf('"shortages"')).matchAll(/"lotCode":"([^"]+)"[^{}]*?"baseQty":(\d+)/g)].map((m) => [m[1]!, m[2]!] as const);

test("FEFO khớp Backend: xem trước và phiếu đã ghi cùng lô, cùng thứ tự, từng chữ số; quy đổi hộp -> ml của Backend", async ({ page }) => {
  const sku = await seed();
  await seedTwoLots(sku);
  const bodies = sent(page);
  await start(page);
  await fill(page, sku, { unit: sku.box, qty: "123456789012,123456" });
  const previewText = await preview(page);
  // FEFO tách theo lô: A (hết hạn sớm) hết 400 ml, B nhận phần còn lại = BIG - 400 (không có dòng nào là tổng BIG).
  const allocation = page.getByRole("table", { name: "Phân bổ lô" });
  await expect(allocation.getByRole("row", { name: /ZZ-A/ })).toContainText("400 ml");
  await expect(allocation.getByRole("row", { name: /ZZ-B/ })).toContainText("123.456.789.012.123.056 ml");

  const expected = [["ZZ-A", "400"], ["ZZ-B", String(BIG - 400n)]];
  expect(previewLines(previewText)).toEqual(expected);
  expect(previewText).toContain('"feasible":true');
  await post(page);
  await expect(page).toHaveURL(DOCUMENT_URL);

  expect(bodies["/api/issues"]).toHaveLength(1);
  for (const absent of ["lotId", "fefoOverrideReason", "confirmLargeQuantity", "unitCost"]) expect(bodies["/api/issues"]![0]).not.toContain(absent);
  expect(bodies["/api/issues"]![0]).toContain('"enteredQty":123456789012.123456');
  const detail = await readRaw(`/api/documents/${page.url().split("/").pop()}`);
  expect(detail).toContain('"type":"ISSUE"');
  expect(docLines(detail)).toEqual(expected);
  expect(await countIssues(sku.skuId)).toBe(1);
});

test("thiếu tồn không ghi; tồn đổi sau xem trước thì 409: giữ nháp, bắt xem trước lại; sửa ô thì bỏ xem trước", async ({ page }) => {
  const sku = await seed();
  await receiveLot(sku.skuId, sku.baseUnit, "10", "ZZ-T", day(20));
  await start(page);

  await fill(page, sku, { qty: "11" });
  await preview(page);
  await expect(page.getByRole("list", { name: "Thiếu hàng" })).toContainText("Tồn hiện tại không đủ");
  await expect(postButton(page)).toBeDisabled();
  expect(await countIssues(sku.skuId)).toBe(0);

  await row(page).getByLabel("Số lượng", { exact: true }).fill("8");
  await expect(page.getByRole("region", { name: "Xem trước" })).toHaveCount(0);
  await expect(postButton(page)).toBeDisabled();
  await preview(page);
  await expect(postButton(page)).toBeEnabled();
  await row(page).getByLabel("Số lượng", { exact: true }).fill("7");
  await expect(postButton(page)).toBeDisabled();
  await row(page).getByLabel("Số lượng", { exact: true }).fill("8");
  await preview(page);

  // Người khác xuất 5 ml trong lúc phiếu này chờ: còn 5, phiếu cần 8.
  await issueDirect(sku.skuId, sku.baseUnit, 5);
  await post(page);
  await expect(page.getByRole("alert").first()).toBeVisible();
  await expect(page.getByRole("list", { name: "Thiếu hàng" })).toBeVisible();
  await expect(page.getByRole("region", { name: "Xem trước" })).toHaveCount(0);
  await expect(postButton(page)).toBeDisabled();
  await expect(row(page).getByLabel("Số lượng", { exact: true })).toHaveValue("8");
  expect(await countIssues(sku.skuId)).toBe(1);

  await row(page).getByLabel("Số lượng", { exact: true }).fill("5");
  await preview(page);
  await post(page);
  await expect(page).toHaveURL(DOCUMENT_URL);
  expect(await countIssues(sku.skuId)).toBe(2);
  expect(await readRaw(`/api/inventory/lots?skuId=${sku.skuId}`)).not.toMatch(/"quantity":-/);
});

test("quản lý ghi đè FEFO: chọn lô từ ứng viên của Backend kèm lý do, phiếu ghi đúng lô và lý do", async ({ page }) => {
  const sku = await seed();
  await seedTwoLots(sku, "5000");
  const bodies = sent(page);
  await start(page);
  await fill(page, sku, { qty: "100" });
  const first = await preview(page);
  expect(previewLines(first)).toEqual([["ZZ-A", "100"]]);
  const lots = await readLots(sku.skuId);
  const lotB = lots.find((lot) => lot.lotCode === "ZZ-B")!;
  await expect(page.getByRole("table", { name: "Lô ứng viên" })).toContainText("ZZ-B");

  await row(page).getByLabel("Chỉ định lô").selectOption(String(lotB.lotId));
  await expect(page.getByRole("region", { name: "Xem trước" })).toHaveCount(0);
  await row(page).getByLabel("Lý do ghi đè FEFO").fill("ab");
  await page.getByRole("button", { name: "Xem trước", exact: true }).click();
  await expect(row(page).getByText("Lý do ghi đè 3-200 ký tự")).toBeVisible();
  await row(page).getByLabel("Lý do ghi đè FEFO").fill("Khách đặt lô hạn muộn");
  const second = await preview(page);
  expect(previewLines(second)).toEqual([["ZZ-B", "100"]]);
  await expect(page.getByRole("table", { name: "Phân bổ lô" })).toContainText("ZZ-B (chỉ định)");
  await post(page);
  await expect(page).toHaveURL(DOCUMENT_URL);

  expect(bodies["/api/issues"]![0]).toContain(`"lotId":${lotB.lotId}`);
  const detail = await readRaw(`/api/documents/${page.url().split("/").pop()}`);
  expect(docLines(detail)).toEqual([["ZZ-B", "100"]]);
  expect(detail).toContain("Khách đặt lô hạn muộn");
});

test("nhân viên xuất được nhưng không chọn được lô; gọi thẳng API có lô bị 403", async ({ page }) => {
  const sku = await seed();
  await seedTwoLots(sku, "5000");
  const bodies = sent(page);
  const account = await start(page, "STAFF");
  await expect(page.getByLabel(/Thời điểm nghiệp vụ/)).toHaveCount(0);
  await fill(page, sku, { qty: "50" });
  await preview(page);
  await expect(row(page).getByLabel("Chỉ định lô")).toHaveCount(0);
  await expect(page.getByRole("table", { name: "Lô ứng viên" })).toHaveCount(0);

  const lotB = (await readLots(sku.skuId)).find((lot) => lot.lotCode === "ZZ-B")!;
  const viaWeb = await page.evaluate(
    async (ids) => {
      const response = await fetch("/api/issues", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-SI-User": String(ids.user) },
        body: JSON.stringify({ requestId: crypto.randomUUID(), lines: [{ skuId: ids.sku, unitId: ids.unit, enteredQty: 1, lotId: ids.lot, fefoOverrideReason: "Thử quyền" }] }),
      });
      return response.status;
    },
    { user: account.id, sku: sku.skuId, unit: sku.baseUnit, lot: lotB.lotId },
  );
  expect(viaWeb).toBe(403);
  expect(await issueWithLotStatusAs(account, sku.skuId, sku.baseUnit, lotB.lotId)).toBe(403);
  expect(await countIssues(sku.skuId)).toBe(0);

  await post(page);
  await expect(page).toHaveURL(DOCUMENT_URL);
  // Phần tử 0 là request thử quyền gọi từ trang; phần tử cuối là thân do form gửi.
  expect(bodies["/api/issues"]!.at(-1)).not.toContain("lotId");
  expect(docLines(await readRaw(`/api/documents/${page.url().split("/").pop()}`))).toEqual([["ZZ-A", "50"]]);
});

test("xuất lùi ngày: thiếu tại thời điểm nghiệp vụ khi lô nhận sau đó; đủ khi lô đã có từ trước", async ({ page }) => {
  const sku = await seed();
  await receiveLot(sku.skuId, sku.baseUnit, "100", "ZZ-MOI", day(20));
  await start(page);
  await fill(page, sku, { qty: "10" });
  await page.getByLabel(/Thời điểm nghiệp vụ/).fill(hoursAgo(2));
  await preview(page);
  await expect(page.getByRole("list", { name: "Thiếu hàng" })).toContainText("tại thời điểm nghiệp vụ không đủ");
  await expect(postButton(page)).toBeDisabled();
  expect(await countIssues(sku.skuId)).toBe(0);

  // Lô nhập lùi giờ, có từ trước thời điểm xuất.
  await receiveLot(sku.skuId, sku.baseUnit, "100", "ZZ-CU", day(25), isoAgo(5));
  const bodies = sent(page);
  await preview(page);
  await expect(postButton(page)).toBeEnabled();
  await post(page);
  await expect(page).toHaveURL(DOCUMENT_URL);
  const past = hoursAgo(2);
  expect(bodies["/api/issues"]![0]).toContain(`"occurredAt":"${past}:00+07:00"`);
  expect(docLines(await readRaw(`/api/documents/${page.url().split("/").pop()}`))).toEqual([["ZZ-CU", "10"]]);
});

test("mất phản hồi sau khi đã ghi; tải lại rồi gửi lại: đúng một phiếu, cùng requestId và thân", async ({ page }) => {
  const sku = await seed();
  await seedTwoLots(sku, "5000");
  const bodies = sent(page);
  await start(page);
  await fill(page, sku, { qty: "20" });
  await preview(page);
  await loseNextResponse(page);
  await post(page);
  await expect(unresolved(page)).toBeVisible();
  await expect(row(page)).toHaveCount(0);
  expect(await countIssues(sku.skuId)).toBe(1);

  await page.reload();
  await expect(unresolved(page)).toBeVisible();
  await resendButton(page).click();
  await expect(page).toHaveURL(DOCUMENT_URL);
  expect(bodies["/api/issues"]).toHaveLength(2);
  expect(bodies["/api/issues"]![1]).toBe(bodies["/api/issues"]![0]);
  expect(await countIssues(sku.skuId)).toBe(1);
});

test("quản lý bị hạ thành nhân viên khi chưa rõ có chỉ định lô: không gửi lại, không bỏ; khôi phục quyền thì gửi lại được, vẫn một phiếu", async ({ page }) => {
  const sku = await seed();
  await seedTwoLots(sku, "5000");
  const bodies = sent(page);
  const account = await start(page);
  await fill(page, sku, { qty: "30" });
  await preview(page);
  const lotB = (await readLots(sku.skuId)).find((lot) => lot.lotCode === "ZZ-B")!;
  await row(page).getByLabel("Chỉ định lô").selectOption(String(lotB.lotId));
  await row(page).getByLabel("Lý do ghi đè FEFO").fill("Ghi đè trước khi mất mạng");
  await preview(page);
  await loseNextResponse(page);
  await post(page);
  await expect(unresolved(page)).toBeVisible();
  const stored = () => page.evaluate((id) => sessionStorage.getItem(`si:draft:${id}:issue`), account.id);
  const before = JSON.parse((await stored())!) as { sent: { body: string }; intent: { requestId: string } };

  await changeRole(account.id, "STAFF");
  await page.reload();
  await expect(unresolved(page)).toBeVisible();
  await expect(resendButton(page)).toBeDisabled();
  await expect(page.getByText(/Chỉ quản lý hoặc chủ sở hữu được bỏ yêu cầu/)).toBeVisible();
  const during = JSON.parse((await stored())!) as { sent: { body: string }; intent: { requestId: string } };
  expect(during.sent.body).toBe(before.sent.body);
  expect(during.intent.requestId).toBe(before.intent.requestId);
  expect(bodies["/api/issues"]).toHaveLength(1);

  await changeRole(account.id, "MANAGER");
  await page.reload();
  await resendButton(page).click();
  await expect(page).toHaveURL(DOCUMENT_URL);
  expect(bodies["/api/issues"]![1]).toBe(bodies["/api/issues"]![0]);
  expect(await countIssues(sku.skuId)).toBe(1);
});

test("SKU vô hiệu còn tồn vẫn xuất được", async ({ page }) => {
  const sku = await seed();
  await receiveLot(sku.skuId, sku.baseUnit, "40", "ZZ-VH", day(15));
  await setSkuActive(sku.skuId, false);
  await start(page);
  await row(page).getByRole("combobox", { name: "SKU" }).fill(sku.code);
  await expect(page.getByRole("option", { name: new RegExp(`${sku.code}.*vô hiệu`) })).toBeVisible();
  await page.getByRole("option", { name: new RegExp(sku.code) }).click();
  await row(page).getByLabel("Đơn vị", { exact: true }).selectOption(String(sku.baseUnit));
  await row(page).getByLabel("Số lượng", { exact: true }).fill("15");
  await preview(page);
  await post(page);
  await expect(page).toHaveURL(DOCUMENT_URL);
  expect(await countIssues(sku.skuId)).toBe(1);
});

test("tranh chấp: hai phiên cùng xuất hết lô cuối, chỉ một phiếu được ghi, tồn không âm", async ({ page, browser }) => {
  const sku = await seed();
  await receiveLot(sku.skuId, sku.baseUnit, "25", "ZZ-CUOI", day(12));
  const account = await createAccount("MANAGER");
  await signIn(page, account);
  const other = await browser.newPage();
  await signIn(other, account);
  for (const tab of [page, other]) {
    await tab.goto("/issues/new");
    await fill(tab, sku, { qty: "25" });
    await preview(tab);
  }
  await post(page);
  await expect(page).toHaveURL(DOCUMENT_URL);
  await post(other);
  await expect(other.getByRole("alert").first()).toBeVisible();
  await expect(other.getByRole("list", { name: "Thiếu hàng" })).toBeVisible();
  expect(await countIssues(sku.skuId)).toBe(1);
  expect(await readRaw(`/api/inventory/lots?skuId=${sku.skuId}`)).not.toMatch(/"quantity":-/);
  await other.close();
});

test("bàn phím, bấm đúp, tablet dọc và menu Xuất kho", async ({ page }) => {
  const sku = await seed();
  await receiveLot(sku.skuId, sku.baseUnit, "90", "ZZ-BP", day(18));
  await start(page);
  await page.goto("/");
  await page.getByRole("navigation", { name: "Menu chính" }).getByRole("link", { name: "Xuất kho" }).click();
  await expect(page).toHaveURL(/\/issues\/new$/);
  await page.setViewportSize({ width: 768, height: 1024 });
  const picker = row(page).getByRole("combobox", { name: "SKU" });
  await picker.fill(sku.code);
  await expect(page.getByRole("option", { name: new RegExp(sku.code) })).toBeVisible();
  await picker.press("Enter");
  await row(page).getByLabel("Đơn vị", { exact: true }).selectOption(String(sku.baseUnit));
  await row(page).getByLabel("Số lượng", { exact: true }).fill("3");
  await row(page).getByLabel("Số lượng", { exact: true }).press("Control+Enter");
  await expect(page.getByRole("region", { name: "Xem trước" })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);

  await postButton(page).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Ghi sổ" }).dblclick();
  await expect(page).toHaveURL(DOCUMENT_URL);
  expect(await countIssues(sku.skuId)).toBe(1);
});
