import { randomUUID } from "node:crypto";
import { expect, test, type Browser, type Locator, type Page } from "@playwright/test";
import {
  addBigUnit,
  approveReversalRaw,
  approveStocktakeRaw,
  auditActions,
  auditCount,
  cancelAuditCount,
  cancelStatusAs,
  countRaw,
  createAccount,
  createSku,
  readSkuUnits,
  createStocktakeRaw,
  documentState,
  futureDate,
  issueDirect,
  ledgerChanges,
  ledgerProblems,
  ledgerSnapshot,
  onHand,
  openStocktakeDirect,
  ownerCredentials,
  readCountHistory,
  readLots,
  readStocktakeLinesExact,
  readStocktakeLines,
  receiveBackdated,
  receiveLot,
  requestReversalAs,
  requestReversalRaw,
  reversalOf,
  seedReceivedSku,
  seedReversible,
  seedStockedSkus,
  stocktakeCountTotal,
  uniqueSkuCode,
  changeRole,
  type Account,
  type LedgerSnapshot,
  type StockedSku,
} from "./support/backend";
import { signIn } from "./support/ui";

/**
 * Đợt 4.5f: tích hợp và đóng Phase 4.5 (docs/76). Trình duyệt -> Next.js -> Backend thật -> PostgreSQL dùng một lần.
 * Không sửa mã sản phẩm: mọi ca đều đi qua giao diện hiện có và đối chiếu với Backend.
 * Quy ước dữ liệu (bài học 4.5d, 4.5e): seed mỗi lô 10 đơn vị gốc; đếm 9, 10, 11 không cần ghi chú; đếm lệch hơn 10% hoặc 0 cần ghi chú;
 * `systemQty` và `variance` của dòng là null cho tới lần đếm đầu (Backend chỉ chụp lúc đếm).
 * Bất biến sổ cái đọc đủ mọi trang lô (kể cả lô hết tồn) và biến động, bằng BigInt.
 */

const dialog = (page: Page) => page.getByRole("dialog");
const reviewTable = (page: Page) => page.getByRole("table", { name: "Bảng đối chiếu kiểm kê" });
const resultTable = (page: Page) => page.getByRole("table", { name: "Các dòng đã điều chỉnh" });
const resultRegion = (page: Page) => page.getByRole("region", { name: "Kết quả duyệt" });
const panel = (page: Page) => page.getByRole("region", { name: "Đối soát lần duyệt chưa rõ kết quả" });
const countTable = (page: Page) => page.getByRole("table", { name: "Bảng đếm kiểm kê" });
const qty = (page: Page, code: string, lot = "L1") => page.getByLabel(`Số đếm ${code} lô ${lot}`);
const isApprove = (url: string, method: string) => method === "POST" && /^\/api\/stocktakes\/\d+\/approve$/.test(new URL(url).pathname);
const isCount = (url: string, method: string) => method === "POST" && /^\/api\/stocktakes\/\d+\/counts$/.test(new URL(url).pathname);
const isReversal = (url: string, method: string) => method === "POST" && new URL(url).pathname === "/api/reversals";
const REASON = "Kiểm kê cuối tháng";
const digits = (text: string) => text.replace(/[^\d-]/g, "");

async function newStocktake(skuIds: number[]): Promise<number> {
  const made = await openStocktakeDirect(skuIds);
  expect(made.status).toBe(201);
  return made.id!;
}

async function lotIdOf(id: number, sku: StockedSku, lotCode = "L1"): Promise<number> {
  const line = (await readStocktakeLines(id)).find((item) => item.skuCode === sku.code && item.lotCode === lotCode);
  expect(line, `không có dòng ${sku.code} lô ${lotCode} trong đợt ${id}`).toBeTruthy();
  return line!.lotId;
}

/** Đếm qua Backend; mọi lần đếm phải thành công (201). */
async function countVia(account: Account | null, id: number, sku: StockedSku, value: number, lotCode = "L1", note?: string): Promise<void> {
  const result = await countRaw(account, id, await lotIdOf(id, sku, lotCode), sku.unitId, value, randomUUID(), note);
  expect(result.status, `${sku.code} -> ${result.code}`).toBe(201);
}

async function second(browser: Browser, account: { username: string; password: string }): Promise<Page> {
  const context = await browser.newContext();
  const page = await context.newPage();
  await signIn(page, account);
  return page;
}

async function openReview(page: Page, id: number): Promise<void> {
  await page.goto(`/stocktakes/${id}/review`);
  await page.getByRole("button", { name: "Xem số liệu đối chiếu" }).click();
  // Mặc định chỉ hiện dòng có chênh lệch: đợt đếm khớp hết thì không có bảng. Thanh công cụ (nút duyệt) luôn có.
  await expect(page.getByRole("button", { name: "Duyệt và ghi sổ", exact: true })).toBeVisible();
}

/** Mở hộp thoại duyệt, nhập lý do, KHÔNG bấm gửi. */
async function fillApproval(page: Page, reason = REASON): Promise<void> {
  await page.getByRole("button", { name: "Duyệt và ghi sổ", exact: true }).click();
  await dialog(page).getByLabel("Lý do duyệt").fill(reason);
}

const submitButton = (page: Page) => dialog(page).getByRole("button", { name: "Duyệt và ghi sổ", exact: true });

/** Bấm gửi và chờ đúng một `POST .../approve`; trả về mã trạng thái. */
async function submitAndWait(page: Page): Promise<number> {
  const [response] = await Promise.all([page.waitForResponse((r) => isApprove(r.url(), r.request().method())), submitButton(page).click()]);
  return response.status();
}

/** Nhập số, Enter, chờ đúng một `POST .../counts`; trả về mã trạng thái. */
async function countAndWait(page: Page, input: Locator, value: string): Promise<number> {
  await input.fill(value);
  const [response] = await Promise.all([page.waitForResponse((r) => isCount(r.url(), r.request().method())), input.press("Enter")]);
  return response.status();
}

/** Ảnh chụp sổ cái phải thỏa bất biến ngay khi chụp. */
async function soundLedger(skuIds: number[]): Promise<LedgerSnapshot> {
  const snapshot = await ledgerSnapshot(skuIds);
  expect(ledgerProblems(snapshot)).toEqual([]);
  return snapshot;
}

/** So hai ảnh chụp: biến động cũ còn nguyên, và biến động mới đúng tập mong đợi (chứng từ:số lượng). */
function expectLedgerAdded(before: LedgerSnapshot, after: LedgerSnapshot, expected: { documentId: number; qtyDelta: bigint }[]): void {
  const diff = ledgerChanges(before, after);
  expect(diff.lost).toEqual([]);
  expect(diff.altered).toEqual([]);
  expect(diff.added.map((m) => `${m.documentId}:${m.qtyDelta}`).sort()).toEqual(expected.map((m) => `${m.documentId}:${m.qtyDelta}`).sort());
}

/** Ghim `crypto.randomUUID` cho đúng MỘT lần gọi kế tiếp sau khi test đặt `window.__pinNextUuid`; các lần khác dùng hàm gốc. */
async function installUuidPin(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const holder = window as unknown as { __pinNextUuid?: string };
    const original = crypto.randomUUID.bind(crypto);
    crypto.randomUUID = (() => {
      const pinned = holder.__pinNextUuid;
      if (pinned) {
        holder.__pinNextUuid = undefined;
        return pinned;
      }
      return original();
    }) as typeof crypto.randomUUID;
  });
}

function approveBodies(page: Page): { requestId: string; reason: string }[] {
  const bodies: { requestId: string; reason: string }[] = [];
  page.on("request", (request) => {
    if (isApprove(request.url(), request.method())) bodies.push(JSON.parse(request.postData() ?? "{}") as { requestId: string; reason: string });
  });
  return bodies;
}

// ===================================================================================================== bốn ca bắt buộc

test("STOCKTAKE_HISTORY_NEGATIVE: giao diện nêu lô và mốc, không ghi sổ; đếm lại lô rồi duyệt được", async ({ page }) => {
  test.setTimeout(120_000);
  const counter = await createAccount("MANAGER");
  const approver = await createAccount("MANAGER");
  const [sku] = await seedStockedSkus(uniqueSkuCode("KK5F1"), 1);
  const id = await newStocktake([sku!.skuId]);
  // Công thức của StocktakeApprovalIT: đếm thiếu 5 (lệch 50%, cần ghi chú), xuất 8 SAU lúc đếm, rồi nhập bù 10 vào đúng lô.
  // Tồn hiện tại 12 (không âm) nhưng tại mốc xuất, tồn lịch sử = 10 - 5 - 8 = -3.
  await countVia(counter, id, sku!, 5, "L1", "Đếm thiếu 5");
  await issueDirect(sku!.skuId, sku!.unitId, 8);
  await receiveLot(sku!.skuId, sku!.unitId, "10", "L1", futureDate(60));
  expect(await onHand(sku!.skuId)).toBe(12);
  const ledgerBefore = await soundLedger([sku!.skuId]);
  const auditBefore = await auditActions(id);

  await signIn(page, approver);
  await openReview(page, id);
  await fillApproval(page);
  expect(await submitAndWait(page)).toBe(409);
  await expect(dialog(page).locator("[data-code=STOCKTAKE_HISTORY_NEGATIVE]")).toBeVisible();
  await expect(dialog(page).getByText(`${sku!.code} · lô L1`)).toBeVisible();
  await expect(dialog(page)).toContainText(/tồn sẽ là -3/);
  await expect(dialog(page).getByLabel("Lý do duyệt")).toHaveValue(REASON);
  await expect(panel(page)).toHaveCount(0); // lỗi rõ ràng: không phải "chưa rõ kết quả"
  expect((await documentState(id)).status).toBe("DRAFT");
  expect(await auditActions(id)).toEqual(auditBefore); // không có APPROVE hay ghi nhận thành công nào thêm
  expectLedgerAdded(ledgerBefore, await soundLedger([sku!.skuId]), []);
  expect(await onHand(sku!.skuId)).toBe(12);

  // Đếm lại dời counted_at về hiện tại và chụp lại tồn hệ thống (12): đếm 11 lệch 8,3% nên không cần ghi chú.
  await countVia(counter, id, sku!, 11);
  expect(await submitAndWait(page)).toBe(200);
  await expect(resultRegion(page)).toBeVisible();
  expect((await documentState(id)).status).toBe("POSTED");
  expect((await auditActions(id))["APPROVE"]).toBe(1);
  expect(await onHand(sku!.skuId)).toBe(11);
  expectLedgerAdded(ledgerBefore, await soundLedger([sku!.skuId]), [{ documentId: id, qtyDelta: -1n }]);
});

test("IDEMPOTENCY_CONFLICT thật qua giao diện: requestId ghim đúng vào thân POST, không tự đổi, tồn và sổ cái không đổi", async ({ page }) => {
  test.setTimeout(120_000);
  const counter = await createAccount("MANAGER");
  const approver = await createAccount("MANAGER");
  const other = await createAccount("MANAGER");
  const [a, b] = await seedStockedSkus(uniqueSkuCode("KK5F2"), 2);
  const id = await newStocktake([a!.skuId]);
  await countVia(counter, id, a!, 9);

  // Xung đột THẬT ở Backend: mã R đã được dùng cho một thao tác khác (tạo đợt kiểm kê của người khác), không mock phản hồi.
  const pinned = randomUUID();
  expect((await createStocktakeRaw(other, [b!.skuId], pinned)).status).toBe(201);
  expect((await documentState(id)).status).toBe("DRAFT"); // đợt đang thử vẫn DRAFT trước lần gửi
  const ledgerBefore = await soundLedger([a!.skuId, b!.skuId]);
  const auditBefore = await auditActions(id);

  await installUuidPin(page);
  const bodies = approveBodies(page);
  await signIn(page, approver);
  await openReview(page, id);
  await fillApproval(page);
  await page.evaluate((value) => ((window as unknown as { __pinNextUuid?: string }).__pinNextUuid = value), pinned);
  const [first] = await Promise.all([page.waitForResponse((r) => isApprove(r.url(), r.request().method())), submitButton(page).click()]);
  expect(first.status()).toBe(409);
  expect(((await first.json()) as { code: string }).code).toBe("IDEMPOTENCY_CONFLICT");
  // Chứng minh UUID được ghim vào ĐÚNG requestId của lần duyệt này (không phải UUID của thao tác khác).
  expect(bodies).toHaveLength(1);
  expect(bodies[0]).toEqual({ requestId: pinned, reason: REASON });
  expect(first.request().url()).toContain(`/api/stocktakes/${id}/approve`);

  await expect(dialog(page)).toHaveCount(0); // chưa rõ kết quả: hộp đóng, khung đối soát nhận tiếp
  await expect(panel(page)).toContainText(pinned);
  await expect(panel(page)).toContainText("Ứng dụng không tự đổi mã yêu cầu");

  // Tải lại: vẫn đúng mã cũ và KHÔNG tự gửi lại.
  await page.reload();
  await expect(panel(page)).toContainText(pinned);
  expect(bodies).toHaveLength(1);

  // Kiểm tra (chỉ đọc, không gửi), rồi gửi lại đúng nội dung cũ: cùng thân, cùng requestId, lại 409; vẫn không đổi mã.
  await panel(page).getByRole("button", { name: "Kiểm tra", exact: true }).click();
  await expect(panel(page)).toContainText("Đợt vẫn đang kiểm");
  expect(bodies).toHaveLength(1);
  const [again] = await Promise.all([
    page.waitForResponse((r) => isApprove(r.url(), r.request().method())),
    panel(page).getByRole("button", { name: "Gửi lại đúng nội dung cũ" }).click(),
  ]);
  expect(again.status()).toBe(409);
  expect(bodies).toHaveLength(2);
  expect(bodies[1]).toEqual(bodies[0]);
  await expect(panel(page)).toContainText(pinned);

  // Sau toàn bộ: không ghi thêm gì.
  expect((await documentState(id)).status).toBe("DRAFT");
  expect(await auditActions(id)).toEqual(auditBefore);
  expect(await onHand(a!.skuId)).toBe(10);
  expectLedgerAdded(ledgerBefore, await soundLedger([a!.skuId, b!.skuId]), []);

  // Chỉ khi người dùng chủ động "Bỏ yêu cầu cũ" (có tích xác nhận) mới có requestId mới, rồi duyệt được.
  await panel(page).getByRole("button", { name: "Bỏ yêu cầu cũ", exact: true }).click();
  await panel(page).getByRole("checkbox").check();
  await panel(page).getByRole("button", { name: "Bỏ yêu cầu cũ, nhập lại" }).click();
  await expect(panel(page)).toContainText("Đã bỏ yêu cầu cũ");
  // Sau khi tải lại, màn đối chiếu quay về bước xác nhận (không lưu): xác nhận lại rồi mới có nút duyệt.
  await page.getByRole("button", { name: "Xem số liệu đối chiếu" }).click();
  await fillApproval(page);
  expect(await submitAndWait(page)).toBe(200);
  expect(bodies).toHaveLength(3);
  expect(bodies[2]!.requestId).not.toBe(pinned);
  expect((await auditActions(id))["APPROVE"]).toBe(1);
  expect(await onHand(a!.skuId)).toBe(9);
  expectLedgerAdded(ledgerBefore, await soundLedger([a!.skuId, b!.skuId]), [{ documentId: id, qtyDelta: -1n }]);
});

test("đợt bị hủy ở nơi khác trước khi duyệt: STATE_CONFLICT, không ghi sổ, liên kết dẫn tới trạng thái đã hủy", async ({ page }) => {
  test.setTimeout(120_000);
  const counter = await createAccount("MANAGER");
  const approver = await createAccount("MANAGER");
  const [sku] = await seedStockedSkus(uniqueSkuCode("KK5F3"), 1);
  const id = await newStocktake([sku!.skuId]);
  await countVia(counter, id, sku!, 9);

  await signIn(page, approver);
  await openReview(page, id);
  await fillApproval(page);
  expect((await documentState(id)).status).toBe("DRAFT"); // còn DRAFT khi hộp đã mở
  expect(await cancelStatusAs(null, id, "Hủy ở nơi khác")).toBe(200); // OWNER hủy qua Backend khi hộp đang mở
  const ledgerBefore = await soundLedger([sku!.skuId]);
  const auditBefore = await auditActions(id);

  expect(await submitAndWait(page)).toBe(409);
  // Sau STATE_CONFLICT trạng thái được làm mới ngay (không tải lại trang): màn đối chiếu báo đợt đã hủy, kèm liên kết tới chứng từ.
  await expect(page.getByRole("alert").filter({ hasText: "Đợt đã bị hủy nên không duyệt được." })).toBeVisible();
  await expect(panel(page)).toHaveCount(0); // STATE_CONFLICT chứng minh lần gửi chưa ghi
  expect((await documentState(id)).status).toBe("CANCELLED");
  expect(await auditActions(id)).toEqual(auditBefore);
  expect((await auditActions(id))["APPROVE"]).toBeUndefined();
  expect(await onHand(sku!.skuId)).toBe(10);
  expectLedgerAdded(ledgerBefore, await soundLedger([sku!.skuId]), []);

  await page.getByRole("link", { name: "Xem chứng từ" }).click();
  await expect(page).toHaveURL(new RegExp(`/documents/${id}$`));
  await page.goto(`/stocktakes/${id}`); // đợt đã hủy: màn đếm báo đã đóng, không có kết quả duyệt
  await expect(page.getByText("Đợt kiểm kê không còn ở trạng thái đang kiểm, không đếm thêm được.")).toBeVisible();
  await expect(resultRegion(page)).toHaveCount(0);
});

test("đợt đã được người khác duyệt trong lúc hộp mở: STATE_CONFLICT, kết quả là của lần duyệt kia, không ghi thêm", async ({ page }) => {
  test.setTimeout(120_000);
  const counter = await createAccount("MANAGER");
  const approver = await createAccount("MANAGER");
  const other = await createAccount("MANAGER");
  const [sku] = await seedStockedSkus(uniqueSkuCode("KK5F3B"), 1);
  const id = await newStocktake([sku!.skuId]);
  await countVia(counter, id, sku!, 9);
  const ledgerBefore = await soundLedger([sku!.skuId]);

  await signIn(page, approver);
  await openReview(page, id);
  await fillApproval(page, "Lần duyệt của tôi");
  expect((await approveStocktakeRaw(other, id, randomUUID(), "Người khác duyệt trước")).status).toBe(200);
  expect(await submitAndWait(page)).toBe(409);
  // Trạng thái POSTED hiện ngay sau STATE_CONFLICT mà không phải tải lại trang (hồi quy 4.5f: cache trạng thái cũ 30 giây).
  await expect(page.getByRole("alert").filter({ hasText: "Đợt đã được ghi sổ nên không đối chiếu hay duyệt lại." })).toBeVisible();
  await expect(panel(page)).toHaveCount(0);
  expect((await auditActions(id))["APPROVE"]).toBe(1);
  expect(await onHand(sku!.skuId)).toBe(9);
  expectLedgerAdded(ledgerBefore, await soundLedger([sku!.skuId]), [{ documentId: id, qtyDelta: -1n }]);
  await page.getByRole("link", { name: "Xem kết quả" }).first().click(); // điều hướng trong ứng dụng, không tải lại trang
  await expect(resultRegion(page)).toBeVisible();
  expect(await stocktakeCountTotal(id)).toBe(1);
});

test("người từng đếm mà số đếm đã bị ghi đè vẫn không được duyệt; người đếm sau cũng không; người thứ ba duyệt được", async ({ page, browser }) => {
  test.setTimeout(120_000);
  const first = await createAccount("MANAGER");
  const last = await createAccount("MANAGER");
  const third = await createAccount("MANAGER");
  const [sku] = await seedStockedSkus(uniqueSkuCode("KK5F4"), 1);
  const id = await newStocktake([sku!.skuId]);
  await countVia(first, id, sku!, 11);
  await countVia(last, id, sku!, 9); // ghi đè số đếm của `first`
  const lotId = await lotIdOf(id, sku!);
  expect((await readCountHistory(id, lotId)).map((h) => [h.countedQty, h.superseded, h.countedBy])).toEqual([
    [9, false, last.id],
    [11, true, first.id],
  ]);
  const ledgerBefore = await soundLedger([sku!.skuId]);
  const auditBefore = await auditActions(id);

  await signIn(page, first);
  await openReview(page, id);
  await fillApproval(page);
  const [denied] = await Promise.all([page.waitForResponse((r) => isApprove(r.url(), r.request().method())), submitButton(page).click()]);
  expect(denied.status()).toBe(403);
  const body = (await denied.json()) as { code: string; detail: string };
  expect(body.code).toBe("PERMISSION_DENIED");
  await expect(dialog(page).getByRole("alert").first()).toContainText(body.detail); // hiển thị nguyên văn detail của Backend
  await expect(dialog(page).getByLabel("Lý do duyệt")).toHaveValue(REASON);
  await expect(panel(page)).toHaveCount(0);
  const denied2 = await approveStocktakeRaw(last, id);
  expect([denied2.status, denied2.code]).toEqual([403, "PERMISSION_DENIED"]);
  expect((await documentState(id)).status).toBe("DRAFT");
  expect(await auditActions(id)).toEqual(auditBefore);
  expectLedgerAdded(ledgerBefore, await soundLedger([sku!.skuId]), []);

  const thirdPage = await second(browser, third);
  await openReview(thirdPage, id);
  await fillApproval(thirdPage);
  expect(await submitAndWait(thirdPage)).toBe(200);
  await expect(resultRegion(thirdPage)).toBeVisible();
  expect(await onHand(sku!.skuId)).toBe(9); // theo số đếm hiện hành (9), không phải số bị ghi đè (11)
  expect((await auditActions(id))["APPROVE"]).toBe(1);
  expectLedgerAdded(ledgerBefore, await soundLedger([sku!.skuId]), [{ documentId: id, qtyDelta: -1n }]);
  await thirdPage.context().close();
});

// ===================================================================================================== ba chuỗi tích hợp

test("chuỗi I1: nhập kho -> kiểm kê (STAFF đếm, MANAGER duyệt) -> đảo phiếu nhập bị chặn; đợt đã ghi sổ không đảo, không duyệt lại", async ({ page, browser }) => {
  test.setTimeout(180_000);
  const staff = await createAccount("STAFF");
  const approver = await createAccount("MANAGER");
  const requester = await createAccount("MANAGER");
  const stock = await seedReceivedSku("ZZ-I1", 5000);
  const lot = (await readLots(stock.skuId))[0]!;
  const ledgerStart = await soundLedger([stock.skuId]);
  const id = await newStocktake([stock.skuId]);

  // STAFF đếm qua giao diện: 4990 (lệch 0,2%).
  await signIn(page, staff);
  await page.goto(`/stocktakes/${id}`);
  await expect(countTable(page)).toBeVisible();
  expect(await countAndWait(page, qty(page, stock.code, lot.lotCode), "4990")).toBe(201);
  await expect.poll(async () => (await readStocktakeLinesExact(id))[0]!.countedQty).toBe(4990n);

  // MANAGER đối chiếu và duyệt qua giao diện.
  const approverPage = await second(browser, approver);
  await openReview(approverPage, id);
  await fillApproval(approverPage);
  expect(await submitAndWait(approverPage)).toBe(200);
  await expect(resultRegion(approverPage)).toBeVisible();
  const line = (await readStocktakeLinesExact(id))[0]!;
  expect([line.systemQty, line.countedQty, line.variance]).toEqual([5000n, 4990n, -10n]);
  expect(await onHand(stock.skuId)).toBe(4990);
  const afterApprove = await soundLedger([stock.skuId]);
  expectLedgerAdded(ledgerStart, afterApprove, [{ documentId: id, qtyDelta: -10n }]);
  expect((await auditActions(id))["APPROVE"]).toBe(1);
  expect(await auditCount(id, "APPROVE")).toBe(1);

  // Đảo phiếu nhập gốc sau khi đã kiểm kê: bị chặn STOCKTAKE_CONFLICT, hiện liên kết tới đợt, không tạo yêu cầu đảo.
  const requesterPage = await second(browser, requester);
  await requesterPage.goto(`/documents/${stock.receiptId}`);
  await requesterPage.getByRole("button", { name: "Yêu cầu đảo", exact: true }).click();
  await dialog(requesterPage).getByRole("textbox", { name: /Lý do/ }).fill("Nhập nhầm phiếu");
  const [blocked] = await Promise.all([
    requesterPage.waitForResponse((r) => isReversal(r.url(), r.request().method())),
    dialog(requesterPage).getByRole("button", { name: "Gửi yêu cầu", exact: true }).click(),
  ]);
  expect(blocked.status()).toBe(409);
  expect(((await blocked.json()) as { code: string }).code).toBe("STOCKTAKE_CONFLICT");
  await expect(dialog(requesterPage).getByRole("alert").first()).toBeVisible();
  await expect(dialog(requesterPage).getByRole("link", { name: `#${id}`, exact: true })).toBeVisible();
  expect(await reversalOf(stock.receiptId)).toBeNull();
  expect((await documentState(stock.receiptId)).status).toBe("POSTED");
  expectLedgerAdded(ledgerStart, await soundLedger([stock.skuId]), [{ documentId: id, qtyDelta: -10n }]);
  await requesterPage.context().close();

  // Đợt đã ghi sổ: không có đường đảo, duyệt lại hay đếm lại.
  const again = await requestReversalRaw(null, id);
  expect([again.status, again.code]).toEqual([409, "REVERSAL_NOT_ALLOWED"]);
  expect((await approveStocktakeRaw(staff, id)).status).toBe(403);
  const replayLater = await approveStocktakeRaw(approver, id, randomUUID(), "Duyệt lại");
  expect([replayLater.status, replayLater.code]).toEqual([409, "STATE_CONFLICT"]);
  expect((await countRaw(staff, id, lot.lotId, stock.unitId, 4990)).status).toBe(409);
  expectLedgerAdded(ledgerStart, await soundLedger([stock.skuId]), [{ documentId: id, qtyDelta: -10n }]);
  await page.goto(`/documents/${id}`);
  await expect(page.getByRole("button", { name: "Yêu cầu đảo", exact: true })).toHaveCount(0);
  await approverPage.context().close();
});

test("chuỗi I2: kiểm kê rồi xuất kho -> yêu cầu đảo phiếu xuất (người yêu cầu không tự duyệt) -> người khác duyệt, tồn về lại, mỗi bước ghi đúng một lần", async ({ page, browser }) => {
  test.setTimeout(180_000);
  const counter = await createAccount("STAFF");
  const approver = await createAccount("MANAGER");
  const requester = await createAccount("MANAGER");
  const reviewer = await createAccount("MANAGER");
  const stock = await seedReceivedSku("ZZ-I2", 5000);
  const lot = (await readLots(stock.skuId))[0]!;
  const id = await newStocktake([stock.skuId]);
  expect((await countRaw(counter, id, lot.lotId, stock.unitId, 5000)).status).toBe(201); // đếm khớp, không điều chỉnh
  expect((await approveStocktakeRaw(approver, id)).status).toBe(200);
  expect((await auditActions(id))["APPROVE"]).toBe(1);
  const issueId = await issueDirect(stock.skuId, stock.unitId, 100); // xuất SAU kiểm kê: rào cản kiểm kê không chặn
  expect(await onHand(stock.skuId)).toBe(4900);
  const ledgerBefore = await soundLedger([stock.skuId]);

  await signIn(page, requester);
  await page.goto(`/documents/${issueId}`);
  await page.getByRole("button", { name: "Yêu cầu đảo", exact: true }).click();
  await dialog(page).getByRole("textbox", { name: /Lý do/ }).fill("Xuất nhầm kho");
  const [created] = await Promise.all([
    page.waitForResponse((r) => isReversal(r.url(), r.request().method())),
    dialog(page).getByRole("button", { name: "Gửi yêu cầu", exact: true }).click(),
  ]);
  expect([200, 201]).toContain(created.status());
  const reversalId = (await reversalOf(issueId))!.id;
  await page.goto(`/documents/${reversalId}`);
  await expect(page.getByRole("button", { name: "Duyệt đảo", exact: true })).toBeDisabled();
  await expect(page.getByText("Người yêu cầu không tự duyệt được.")).toBeVisible();
  expect((await approveReversalRaw(requester, reversalId)).status).toBe(403);
  expect(await onHand(stock.skuId)).toBe(4900);
  expectLedgerAdded(ledgerBefore, await soundLedger([stock.skuId]), []); // chưa duyệt: sổ cái chưa đổi

  const reviewerPage = await second(browser, reviewer);
  await reviewerPage.goto(`/documents/${reversalId}`);
  await reviewerPage.getByRole("button", { name: "Duyệt đảo", exact: true }).click();
  await dialog(reviewerPage).getByRole("textbox", { name: /Lý do/ }).fill("Đã đối chiếu phiếu xuất");
  await dialog(reviewerPage).getByRole("button", { name: "Duyệt đảo", exact: true }).click();
  await expect(reviewerPage.getByRole("status").filter({ hasText: "Đã duyệt và ghi sổ phiếu đảo" })).toBeVisible();
  expect(await onHand(stock.skuId)).toBe(5000);
  expect(await auditCount(reversalId, "APPROVE")).toBe(1);
  expect((await documentState(reversalId)).status).toBe("POSTED");
  expectLedgerAdded(ledgerBefore, await soundLedger([stock.skuId]), [{ documentId: reversalId, qtyDelta: 100n }]);
  await reviewerPage.context().close();
});

test("chuỗi I3: rút yêu cầu đảo; hủy đợt kiểm kê đang đếm giữ số đã đếm và giải phóng SKU; đợt mới cùng SKU đếm và duyệt được", async ({ page, browser }) => {
  test.setTimeout(180_000);
  const requester = await createAccount("MANAGER");
  const staff = await createAccount("STAFF");
  const approver = await createAccount("MANAGER");
  const reversible = await seedReversible("RECEIPT", "ZZ-I3A");
  const reversalId = await requestReversalAs(requester, reversible.documentId);
  const [sku] = await seedStockedSkus(uniqueSkuCode("KK5F5"), 1);
  const ledgerBefore = await soundLedger([reversible.skuId, sku!.skuId]);

  // Rút yêu cầu đảo (người yêu cầu).
  await signIn(page, requester);
  await page.goto(`/documents/${reversalId}`);
  await page.getByRole("button", { name: "Rút yêu cầu", exact: true }).click();
  await dialog(page).getByRole("textbox", { name: /Lý do/ }).fill("Gửi nhầm phiếu");
  await dialog(page).getByRole("button", { name: "Rút yêu cầu", exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: "Đã rút yêu cầu đảo." })).toBeVisible();
  expect((await documentState(reversalId)).status).toBe("CANCELLED");
  expect(await cancelAuditCount(reversalId)).toBe(1);
  expect(await onHand(reversible.skuId)).toBe(reversible.before);
  expectLedgerAdded(ledgerBefore, await soundLedger([reversible.skuId, sku!.skuId]), []);

  // Hủy đợt kiểm kê đang đếm (OWNER qua giao diện).
  const first = await newStocktake([sku!.skuId]);
  await countVia(staff, first, sku!, 9);
  expect((await openStocktakeDirect([sku!.skuId])).status).toBe(409); // SKU đang bị đợt này giữ
  const ownerPage = await second(browser, ownerCredentials());
  await ownerPage.goto(`/documents/${first}`);
  await ownerPage.getByRole("button", { name: "Hủy đợt kiểm kê", exact: true }).click();
  await dialog(ownerPage).getByRole("textbox", { name: /Lý do/ }).fill("Đếm sai kho, làm lại");
  await dialog(ownerPage).getByRole("button", { name: "Hủy đợt kiểm kê", exact: true }).click();
  await expect(ownerPage.getByRole("status").filter({ hasText: "Đã hủy đợt kiểm kê." })).toBeVisible();
  expect((await documentState(first)).status).toBe("CANCELLED");
  expect(await stocktakeCountTotal(first)).toBe(1); // số đã đếm còn trong lịch sử
  expect(await cancelAuditCount(first)).toBe(1);
  expect((await approveStocktakeRaw(approver, first)).code).toBe("STATE_CONFLICT");
  expect((await countRaw(staff, first, await lotIdOf(first, sku!), sku!.unitId, 10)).status).toBe(409);
  expect((await auditActions(first))["APPROVE"]).toBeUndefined();
  await ownerPage.context().close();

  // SKU được giải phóng: đợt mới đếm đúng và duyệt được; đợt đã hủy không ảnh hưởng.
  const second1 = await newStocktake([sku!.skuId]);
  expect(second1).not.toBe(first);
  const staffPage = await second(browser, staff);
  await staffPage.goto(`/stocktakes/${second1}`);
  expect(await countAndWait(staffPage, qty(staffPage, sku!.code), "10")).toBe(201);
  await staffPage.context().close();
  const approverPage = await second(browser, approver);
  await openReview(approverPage, second1);
  await fillApproval(approverPage);
  expect(await submitAndWait(approverPage)).toBe(200);
  expect((await documentState(second1)).status).toBe("POSTED");
  expect(await onHand(sku!.skuId)).toBe(10);
  expectLedgerAdded(ledgerBefore, await soundLedger([reversible.skuId, sku!.skuId]), []); // khớp số đếm: không điều chỉnh
  await approverPage.context().close();
});

// ===================================================================================================== phân quyền, lỗi nghiệp vụ, replay, đồng thời (API thật)

test("ma trận phân quyền của mọi thao tác ghi 4.5 theo ba vai trò (API) và nút ẩn/hiện tương ứng (giao diện)", async ({ page, browser }) => {
  test.setTimeout(180_000);
  const staff = await createAccount("STAFF");
  const mgr1 = await createAccount("MANAGER");
  const mgr2 = await createAccount("MANAGER");
  const [a, b] = await seedStockedSkus(uniqueSkuCode("KK5F6"), 2);
  const rev = await seedReversible("ISSUE", "ZZ-F6");
  const ledgerBefore = await soundLedger([a!.skuId, b!.skuId, rev.skuId]);

  // Tạo đợt: STAFF không, MANAGER và OWNER được.
  expect((await createStocktakeRaw(staff, [a!.skuId])).status).toBe(403);
  const idA = await createStocktakeRaw(mgr1, [a!.skuId]);
  expect(idA.status).toBe(201);
  const idB = await createStocktakeRaw(null, [b!.skuId]);
  expect(idB.status).toBe(201);

  // Đếm: mọi vai trò (STAFF, MANAGER, OWNER).
  await countVia(staff, idA.id!, a!, 10);
  await countVia(mgr2, idB.id!, b!, 10);
  // Duyệt: STAFF không; người đã đếm không; người khác (kể cả người tạo đợt chưa đếm, và OWNER) được.
  expect((await approveStocktakeRaw(staff, idA.id!)).status).toBe(403);
  expect((await approveStocktakeRaw(mgr2, idB.id!)).status).toBe(403); // mgr2 đã đếm đợt B
  expect((await approveStocktakeRaw(mgr1, idA.id!)).status).toBe(200); // người tạo đợt A, chưa đếm
  expect((await approveStocktakeRaw(null, idB.id!)).status).toBe(200); // OWNER
  // Hủy đợt nháp: STAFF không phải người tạo bị chặn; MANAGER hủy được.
  const idC = await createStocktakeRaw(mgr1, [a!.skuId]);
  expect(idC.status).toBe(201);
  expect(await cancelStatusAs(staff, idC.id!)).toBe(403);
  expect(await cancelStatusAs(mgr2, idC.id!)).toBe(200);
  // Đảo phiếu: STAFF không yêu cầu được; người yêu cầu không tự duyệt; STAFF không duyệt; người khác duyệt được.
  expect((await requestReversalRaw(staff, rev.documentId)).status).toBe(403);
  const requested = await requestReversalRaw(mgr1, rev.documentId);
  expect([200, 201]).toContain(requested.status);
  expect((await approveReversalRaw(mgr1, requested.id!)).status).toBe(403);
  expect((await approveReversalRaw(staff, requested.id!)).status).toBe(403);
  expect((await approveReversalRaw(mgr2, requested.id!)).status).toBe(200);
  expectLedgerAdded(ledgerBefore, await soundLedger([a!.skuId, b!.skuId, rev.skuId]), [{ documentId: requested.id!, qtyDelta: 100n }]);

  // Giao diện: STAFF không thấy nút/liên kết ghi; MANAGER thấy.
  const draftId = await newStocktake([a!.skuId]);
  await signIn(page, staff);
  await page.goto("/stocktakes");
  await expect(page.getByRole("link", { name: `Duyệt đợt kiểm kê #${draftId}` })).toHaveCount(0);
  await expect(page.getByRole("link", { name: `Đếm đợt kiểm kê #${draftId}` })).toBeVisible();
  await page.goto(`/documents/${rev.documentId}`);
  await expect(page.getByRole("button", { name: "Yêu cầu đảo", exact: true })).toHaveCount(0);
  await page.goto(`/documents/${draftId}`);
  await expect(page.getByRole("button", { name: /Hủy đợt kiểm kê/ })).toHaveCount(0);
  const mgrPage = await second(browser, mgr1);
  await mgrPage.goto("/stocktakes");
  await expect(mgrPage.getByRole("link", { name: `Duyệt đợt kiểm kê #${draftId}` })).toBeVisible();
  await mgrPage.context().close();
});

test("mọi lỗi nghiệp vụ của kiểm kê không ghi sổ và không tạo audit thành công ngoài dự kiến", async () => {
  test.setTimeout(120_000);
  const counter = await createAccount("MANAGER");
  const approver = await createAccount("MANAGER");
  const staff = await createAccount("STAFF");
  const [a, b, c] = await seedStockedSkus(uniqueSkuCode("KK5F7"), 3);
  const partial = await newStocktake([a!.skuId, b!.skuId]);
  await countVia(counter, partial, a!, 9); // b chưa đếm
  const retro = await newStocktake([c!.skuId]);
  await countVia(counter, retro, c!, 9);
  await receiveBackdated(c!.skuId, c!.unitId, 5, "L1", 2); // hồi tố: tạo sau lúc đếm, ghi lùi trước lúc đếm
  const ledgerBefore = await soundLedger([a!.skuId, b!.skuId, c!.skuId]);
  const auditPartial = await auditActions(partial);
  const auditRetro = await auditActions(retro);

  const incomplete = await approveStocktakeRaw(approver, partial);
  expect([incomplete.status, incomplete.code]).toEqual([409, "STOCKTAKE_INCOMPLETE"]);
  const retroactive = await approveStocktakeRaw(approver, retro);
  expect([retroactive.status, retroactive.code]).toEqual([409, "STOCKTAKE_RETROACTIVE"]);
  const needNote = await countRaw(counter, partial, await lotIdOf(partial, b!), b!.unitId, 3); // lệch 70%, thiếu ghi chú
  expect([needNote.status, needNote.code]).toEqual([422, "NOTE_REQUIRED"]);
  const outOfScope = await countRaw(counter, partial, await lotIdOf(retro, c!), c!.unitId, 10); // lô của SKU ngoài phạm vi đợt này
  expect([outOfScope.status, outOfScope.code]).toEqual([422, "LOT_NOT_IN_SCOPE"]);
  expect((await approveStocktakeRaw(counter, partial)).status).toBe(403);
  expect((await approveStocktakeRaw(staff, partial)).status).toBe(403);
  expect(await cancelStatusAs(staff, partial)).toBe(403);

  expect(await auditActions(partial)).toEqual(auditPartial);
  expect(await auditActions(retro)).toEqual(auditRetro);
  expect((await documentState(partial)).status).toBe("DRAFT");
  expect((await documentState(retro)).status).toBe("DRAFT");
  expectLedgerAdded(ledgerBefore, await soundLedger([a!.skuId, b!.skuId, c!.skuId]), []);
});

test("replay cùng requestId không ghi thêm; cùng requestId khác nội dung là IDEMPOTENCY_CONFLICT; hai người cùng duyệt chỉ ghi một lần", async () => {
  test.setTimeout(180_000);
  const mgrA = await createAccount("MANAGER");
  const mgrB = await createAccount("MANAGER");
  const mgrC = await createAccount("MANAGER");
  const [a, b] = await seedStockedSkus(uniqueSkuCode("KK5F8"), 2);
  const revOne = await seedReversible("ISSUE", "ZZ-F8A");
  const revTwo = await seedReversible("ISSUE", "ZZ-F8B");
  const skus = [a!.skuId, b!.skuId, revOne.skuId, revTwo.skuId];
  const ledgerStart = await soundLedger(skus);

  // Tạo đợt: replay trả lại cùng đợt.
  const createId = randomUUID();
  const created = await createStocktakeRaw(mgrA, [a!.skuId], createId);
  expect(created.status).toBe(201);
  const createdAgain = await createStocktakeRaw(mgrA, [a!.skuId], createId);
  expect([createdAgain.replayed, createdAgain.id]).toEqual([true, created.id]);
  const id = created.id!;

  // Đếm: replay không thêm lịch sử; cùng requestId khác số đếm là xung đột.
  const lotId = await lotIdOf(id, a!);
  const countId = randomUUID();
  expect((await countRaw(mgrB, id, lotId, a!.unitId, 9, countId)).status).toBe(201);
  const countAgain = await countRaw(mgrB, id, lotId, a!.unitId, 9, countId);
  expect([countAgain.replayed]).toEqual([true]);
  const countClash = await countRaw(mgrB, id, lotId, a!.unitId, 11, countId);
  expect([countClash.status, countClash.code]).toEqual([409, "IDEMPOTENCY_CONFLICT"]);
  expect(await stocktakeCountTotal(id)).toBe(1);
  expect((await auditActions(id))["STOCKTAKE_COUNT"]).toBe(1);

  // Duyệt: replay trả đúng kết quả lần đầu và không ghi thêm; khác lý do là xung đột.
  const approveId = randomUUID();
  const approved = await approveStocktakeRaw(mgrC, id, approveId, "Duyệt đợt A");
  expect(approved.status).toBe(200);
  const approvedAgain = await approveStocktakeRaw(mgrC, id, approveId, "Duyệt đợt A");
  expect([approvedAgain.status, approvedAgain.replayed]).toEqual([200, true]);
  expect(approvedAgain.adjustments).toEqual(approved.adjustments);
  const approveClash = await approveStocktakeRaw(mgrC, id, approveId, "Lý do khác");
  expect([approveClash.status, approveClash.code]).toEqual([409, "IDEMPOTENCY_CONFLICT"]);
  expect((await auditActions(id))["APPROVE"]).toBe(1);
  const afterOne = await soundLedger(skus);
  expectLedgerAdded(ledgerStart, afterOne, [{ documentId: id, qtyDelta: -1n }]);

  // Hai người duyệt đồng thời một đợt: một thành công, một STATE_CONFLICT; một lần ghi sổ.
  const idB = await newStocktake([b!.skuId]);
  await countVia(mgrB, idB, b!, 9);
  const results = await Promise.all([approveStocktakeRaw(mgrA, idB, randomUUID(), "Duyệt A"), approveStocktakeRaw(mgrC, idB, randomUUID(), "Duyệt C")]);
  expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
  expect(results.find((r) => r.status === 409)!.code).toBe("STATE_CONFLICT");
  expect((await auditActions(idB))["APPROVE"]).toBe(1);
  expectLedgerAdded(ledgerStart, await soundLedger(skus), [
    { documentId: id, qtyDelta: -1n },
    { documentId: idB, qtyDelta: -1n },
  ]);

  // Đảo phiếu: replay yêu cầu và replay duyệt; hai người duyệt đồng thời chỉ ghi một lần.
  const requestId = randomUUID();
  const requested = await requestReversalRaw(mgrA, revOne.documentId, requestId);
  expect([200, 201]).toContain(requested.status);
  const requestedAgain = await requestReversalRaw(mgrA, revOne.documentId, requestId);
  expect([requestedAgain.replayed, requestedAgain.id]).toEqual([true, requested.id]);
  const reversalApproveId = randomUUID();
  expect((await approveReversalRaw(mgrB, requested.id!, reversalApproveId)).status).toBe(200);
  const reversalAgain = await approveReversalRaw(mgrB, requested.id!, reversalApproveId);
  expect([reversalAgain.status, reversalAgain.replayed]).toEqual([200, true]);
  expect(await auditCount(requested.id!, "APPROVE")).toBe(1);

  const second = await requestReversalRaw(mgrA, revTwo.documentId);
  const raced = await Promise.all([approveReversalRaw(mgrB, second.id!), approveReversalRaw(mgrC, second.id!)]);
  expect(raced.map((r) => r.status).sort()).toEqual([200, 409]);
  expect(await auditCount(second.id!, "APPROVE")).toBe(1);
  expectLedgerAdded(ledgerStart, await soundLedger(skus), [
    { documentId: id, qtyDelta: -1n },
    { documentId: idB, qtyDelta: -1n },
    { documentId: requested.id!, qtyDelta: 100n },
    { documentId: second.id!, qtyDelta: 100n },
  ]);
});

// ===================================================================================================== số lớn (E2E tới giá trị lớn nhất Backend chấp nhận)

/**
 * Backend giới hạn 12 chữ số cho SỐ NHẬP (`enteredQty`), nhưng `factor` của đơn vị là bigint (chỉ cần >= 2) và `toBaseQty` chỉ chặn khi vượt 63 bit,
 * nên lượng đơn vị gốc lớn hơn 2^53 tạo được hợp lệ: 1 đơn vị BIG có hệ số lớn, cộng thêm 5 ml vào cùng lô; đếm 1 BIG.
 * Chỉ khẳng định các giá trị này, không khẳng định E2E phủ toàn bộ miền 64 bit.
 *
 * `withSmallLot`: thêm lô L1 (10) cùng SKU để chứng minh lô nhỏ không bị ảnh hưởng. Ca Long.MAX KHÔNG được có lô này: `GET /api/inventory/stock`
 * gom `CAST(sum(quantity) AS bigint)` theo SKU cho MỌI SKU trước khi lọc/phân trang (`InventoryQueryService.STOCK_CTE`), nên một SKU có tổng tồn
 * vượt Long.MAX (Long.MAX + 10) làm lỗi toàn bộ danh sách tồn của mọi SKU và mọi spec chạy sau trên cùng cơ sở dữ liệu (lỗi Backend đã báo cáo, chưa sửa).
 * Giá trị Long.MAX hợp lệ lớn nhất của một SKU là tổng đúng bằng Long.MAX, nên SKU của ca đó chỉ có lô LBIG.
 */
async function bigBoundary(page: Page, tag: string, factorLiteral: string, expected: { system: string; counted: string; delta: string }, withSmallLot: boolean): Promise<void> {
  const counter = await createAccount("MANAGER");
  const approver = await createAccount("MANAGER");
  let sku: StockedSku;
  if (withSmallLot) {
    sku = (await seedStockedSkus(uniqueSkuCode(tag), 1))[0]!;
  } else {
    const code = `${uniqueSkuCode(tag)}-001`;
    const created = await createSku({ code, name: `Kiểm kê ${code}` });
    const base = (await readSkuUnits(created.id)).find((unit) => unit.factor === 1)!;
    sku = { skuId: created.id, unitId: base.id, code };
  }
  const bigUnit = await addBigUnit(sku.skuId, "BIG", factorLiteral);
  await receiveLot(sku.skuId, bigUnit, "1", "LBIG", futureDate(60));
  await receiveLot(sku.skuId, sku.unitId, "5", "LBIG", futureDate(60));
  const id = await newStocktake([sku.skuId]);
  const before = (await readStocktakeLinesExact(id)).find((line) => line.lotCode === "LBIG")!;
  expect(before.currentQty).toBe(BigInt(expected.system)); // Backend thật chấp nhận và giữ chính xác giá trị này
  expect([before.systemQty, before.variance]).toEqual([null, null]); // chỉ chụp lúc đếm
  expect((await countRaw(counter, id, before.lotId, bigUnit, 1)).status).toBe(201);
  if (withSmallLot) await countVia(counter, id, sku, 10);
  await expect
    .poll(async () => {
      const line = (await readStocktakeLinesExact(id)).find((item) => item.lotCode === "LBIG")!;
      return [line.systemQty, line.countedQty, line.variance];
    })
    .toEqual([BigInt(expected.system), BigInt(expected.counted), BigInt(expected.delta)]);
  const ledgerBefore = await soundLedger([sku.skuId]);

  await signIn(page, approver);
  await openReview(page, id);
  const reviewRow = reviewTable(page).getByRole("row").filter({ hasText: "LBIG" });
  await expect(reviewRow).toHaveCount(1);
  const reviewDigits = digits(await reviewRow.innerText());
  expect(reviewDigits).toContain(expected.system);
  expect(reviewDigits).toContain(expected.counted);
  expect(reviewDigits).toContain(expected.delta);
  await fillApproval(page);
  expect(await submitAndWait(page)).toBe(200);
  await expect(resultRegion(page)).toBeVisible();
  const cells = resultTable(page).getByRole("row").filter({ hasText: "LBIG" }).getByRole("cell");
  expect(digits(await cells.nth(2).innerText())).toBe(expected.system); // tồn lúc đếm
  expect(digits(await cells.nth(3).innerText())).toBe(expected.system); // tồn trước duyệt (không biến động giữa chừng)
  expect(digits(await cells.nth(4).innerText())).toBe("0"); // biến động từ lúc đếm
  expect(digits(await cells.nth(5).innerText())).toBe(expected.counted);
  expect(digits(await cells.nth(6).innerText())).toBe(expected.delta);
  expect(await page.locator("body").innerText()).not.toMatch(/\d[eE]\+\d/);

  const after = await soundLedger([sku.skuId]);
  expectLedgerAdded(ledgerBefore, after, [{ documentId: id, qtyDelta: BigInt(expected.delta) }]);
  const lot = [...after.lots.values()].find((item) => item.code === "LBIG")!;
  expect(lot.quantity).toBe(BigInt(expected.counted));

  // Mở lại bằng GET: chữ số vẫn nguyên, chi tiết trước duyệt là "—".
  // Mở lại bằng điều hướng đầy đủ tới `/stocktakes/{id}` (như 4.5e): tải lại ngay tại `/review` chỉ hiện thông báo "đợt đã ghi sổ", không có bảng kết quả,
  // vì kết quả duyệt trong bộ nhớ trang bị mất. Chi tiết kết quả của đợt POSTED nằm ở trang đợt.
  await page.goto(`/stocktakes/${id}`);
  await expect(resultRegion(page)).toBeVisible();
  // Chọn đúng dòng dữ liệu duy nhất (lô còn lại đếm khớp nên không có điều chỉnh); số dòng vẫn được khẳng định.
  const dataRows = resultTable(page).getByRole("row").filter({ has: page.getByRole("cell") });
  await expect(dataRows).toHaveCount(1);
  const reopened = dataRows.getByRole("cell");
  await expect(reopened.nth(3)).toHaveText("—"); // tồn trước duyệt chỉ có trong phản hồi duyệt
  await expect(reopened.nth(4)).toHaveText("—");
  expect(digits(await reopened.nth(2).innerText())).toBe(expected.system);
  expect(digits(await reopened.nth(5).innerText())).toBe(expected.counted);
  expect(digits(await reopened.nth(6).innerText())).toBe(expected.delta);
  expect(await page.locator("body").innerText()).not.toMatch(/\d[eE]\+\d/);
}

test("số lớn vượt 2^53: hệ thống 9007199254740998, đếm 9007199254740993 giữ nguyên từng chữ số qua đếm, đối chiếu, duyệt và kết quả", async ({ page }) => {
  test.setTimeout(180_000);
  await bigBoundary(page, "KK5F9A", "9007199254740993", { system: "9007199254740998", counted: "9007199254740993", delta: "-5" }, true);
});

test("giá trị lớn nhất Backend chấp nhận (Long.MAX 9223372036854775807) giữ nguyên chữ số qua đếm, đối chiếu, duyệt và kết quả", async ({ page }) => {
  test.setTimeout(180_000);
  await bigBoundary(page, "KK5F9B", "9223372036854775802", { system: "9223372036854775807", counted: "9223372036854775802", delta: "-5" }, false);
});

// ===================================================================================================== đếm mù, nháp, cache, đăng xuất

test("sau khi đối chiếu rồi quay lại màn đếm, đổi quyền, đăng xuất: màn đếm vẫn không có số hệ thống; nháp duyệt tách nháp chưa rõ và replay", async ({ page }) => {
  test.setTimeout(180_000);
  const counter = await createAccount("MANAGER");
  const approver = await createAccount("MANAGER");
  const sku = (await seedStockedSkus(uniqueSkuCode("KK5F10"), 1))[0]!;
  await receiveLot(sku.skuId, sku.unitId, "98765", "LBIG", futureDate(60)); // tồn hệ thống 98.765: số "mồi" để dò rò rỉ
  const id = await newStocktake([sku.skuId]);
  await countVia(counter, id, sku, 98760, "LBIG");
  await countVia(counter, id, sku, 10);
  const prefix = `si:draft:${approver.id}:`;
  const draftKeys = () => page.evaluate((p) => Object.keys(sessionStorage).filter((key) => key.startsWith(p)).sort(), prefix);
  const noLeak = async () => {
    const text = await page.locator("body").innerText();
    expect(text).not.toContain("98.765");
    expect(text).not.toContain("98765");
    expect(text).not.toMatch(/tồn hệ thống|chênh lệch|variance|systemQty/i);
  };

  await signIn(page, approver);
  await openReview(page, id);
  await page.getByLabel("Phạm vi dòng").selectOption("all");
  await expect(reviewTable(page)).toContainText("98.765"); // màn đối chiếu có số
  await page.getByRole("link", { name: "Màn đếm" }).click();
  await expect(countTable(page)).toBeVisible();
  await noLeak(); // đi từ màn đối chiếu về màn đếm: DOM sạch

  // Duyệt với mất phản hồi: có nháp CHƯA RÕ (`approve:<id>`), chưa có thông tin replay.
  await openReview(page, id);
  let serverStatus = 0;
  await page.route(
    "**/api/stocktakes/*/approve",
    async (route) => {
      const response = await route.fetch();
      serverStatus = response.status();
      await route.abort("connectionreset");
    },
    { times: 1 },
  );
  await fillApproval(page);
  await submitButton(page).click();
  await expect.poll(() => serverStatus, { message: "máy chủ phải ghi thật (200) trước khi ngắt phản hồi" }).toBe(200);
  await expect(panel(page)).toBeVisible();
  expect(await draftKeys()).toEqual([`${prefix}approve:${id}`]);

  // Gửi lại đúng thân cũ: thành công; nháp chưa rõ biến mất, còn đúng thông tin replay `approved:<id>` (không phải sessionStorage rỗng).
  await panel(page).getByRole("button", { name: "Kiểm tra", exact: true }).click();
  await panel(page).getByRole("button", { name: "Gửi lại đúng nội dung cũ" }).click();
  await expect(resultRegion(page)).toBeVisible();
  await expect.poll(draftKeys).toEqual([`${prefix}approved:${id}`]);
  const stored = await page.evaluate((key) => sessionStorage.getItem(key) ?? "", `${prefix}approved:${id}`);
  expect(stored).toContain(REASON);
  expect(stored).not.toMatch(/adjustments|preQty|driftQty|systemQty|countedQty|bySku|postedBy|summary|98765|98760/); // không lưu phản hồi duyệt đầy đủ
  expect(await page.evaluate(() => Object.keys(localStorage).filter((key) => key.startsWith("si:")))).toEqual([]);
  expect((await auditActions(id))["APPROVE"]).toBe(1);

  // Đổi quyền giữa chừng: hạ xuống STAFF thì màn đối chiếu bị gỡ, màn đếm vẫn không có số.
  await changeRole(approver.id, "STAFF");
  await page.goto(`/stocktakes/${id}/review`);
  await expect(reviewTable(page)).toHaveCount(0);
  await expect(page.locator("body")).not.toContainText("98.765");
  await page.goto(`/stocktakes/${id}`);
  await expect(page.getByText("Đợt kiểm kê không còn ở trạng thái đang kiểm, không đếm thêm được.")).toBeVisible();

  // Đăng xuất (thông tin replay không kích hoạt cảnh báo) xóa dữ liệu phiên của tài khoản.
  await page.getByRole("button", { name: "Đăng xuất" }).click();
  await expect(page).toHaveURL(/\/login/);
  expect(await draftKeys()).toEqual([]);
});

// ===================================================================================================== bàn phím, tiêu điểm, tablet

/** Mở hộp thoại bằng bàn phím, tiêu điểm nằm trong hộp (Tab và Shift+Tab không thoát ra), Esc đóng và trả tiêu điểm về nút mở. */
async function expectModalKeyboard(page: Page, trigger: Locator): Promise<void> {
  const inside = () => page.evaluate(() => !!document.activeElement?.closest('[role="dialog"]'));
  await trigger.focus();
  await page.keyboard.press("Enter");
  await expect(dialog(page)).toBeVisible();
  await expect.poll(inside).toBe(true);
  for (let step = 0; step < 10; step += 1) {
    await page.keyboard.press("Tab");
    expect(await inside(), `Tab lần ${step + 1} thoát khỏi hộp thoại`).toBe(true);
  }
  for (let step = 0; step < 10; step += 1) {
    await page.keyboard.press("Shift+Tab");
    expect(await inside(), `Shift+Tab lần ${step + 1} thoát khỏi hộp thoại`).toBe(true);
  }
  await page.keyboard.press("Escape");
  await expect(dialog(page)).toHaveCount(0);
  await expect(trigger).toBeFocused();
}

test("bàn phím: hộp duyệt, hộp yêu cầu đảo và hộp hủy đợt giữ tiêu điểm, Esc đóng và trả tiêu điểm", async ({ page }) => {
  test.setTimeout(180_000);
  const counter = await createAccount("MANAGER");
  const manager = await createAccount("MANAGER");
  const [sku] = await seedStockedSkus(uniqueSkuCode("KK5F11"), 1);
  const id = await newStocktake([sku!.skuId]);
  await countVia(counter, id, sku!, 9);
  const stock = await seedReceivedSku("ZZ-F11", 5000);

  await signIn(page, manager);
  await openReview(page, id);
  await expectModalKeyboard(page, page.getByRole("button", { name: "Duyệt và ghi sổ", exact: true }));
  await page.goto(`/documents/${stock.receiptId}`);
  await expectModalKeyboard(page, page.getByRole("button", { name: "Yêu cầu đảo", exact: true }));
  await page.goto(`/documents/${id}`);
  await expectModalKeyboard(page, page.getByRole("button", { name: "Hủy đợt kiểm kê", exact: true }));
  expect((await documentState(id)).status).toBe("DRAFT"); // Esc không gửi gì
});

test("bàn phím trên màn đếm: Enter lưu và nhảy dòng chưa đếm kế tiếp, mũi tên đổi dòng, Esc hủy sửa, Alt+H mở lịch sử", async ({ page }) => {
  test.setTimeout(120_000);
  const manager = await createAccount("MANAGER");
  const [a, b, c] = await seedStockedSkus(uniqueSkuCode("KK5F12"), 3);
  const id = await newStocktake([a!.skuId, b!.skuId, c!.skuId]);
  await signIn(page, manager);
  await page.goto(`/stocktakes/${id}`);
  await expect(countTable(page)).toBeVisible();

  await qty(page, a!.code).focus();
  await page.keyboard.type("9");
  const [saved] = await Promise.all([page.waitForResponse((r) => isCount(r.url(), r.request().method())), page.keyboard.press("Enter")]);
  expect(saved.status()).toBe(201);
  await expect(qty(page, b!.code)).toBeFocused(); // nhảy dòng chưa đếm kế tiếp
  await page.keyboard.press("ArrowUp");
  await expect(qty(page, a!.code)).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(qty(page, b!.code)).toBeFocused();

  let posts = 0;
  page.on("request", (request) => {
    if (isCount(request.url(), request.method())) posts += 1;
  });
  await page.keyboard.type("7");
  await page.keyboard.press("Escape"); // hủy sửa: không gửi
  await expect(qty(page, b!.code)).toHaveValue("");
  expect(posts).toBe(0);

  await qty(page, a!.code).focus();
  await page.keyboard.press("Alt+H");
  await expect(page.getByRole("table", { name: "Lịch sử đếm" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("table", { name: "Lịch sử đếm" })).toHaveCount(0);
});

for (const [width, height] of [
  [768, 1024],
  [1024, 768],
] as const) {
  test(`tablet ${width}x${height}: nút và ô nhập chính của màn đếm đạt 44 CSS px, không cuộn ngang trang, hộp duyệt nằm trong khung nhìn`, async ({ browser }) => {
    test.setTimeout(120_000);
    const manager = await createAccount("MANAGER");
    const counter = await createAccount("MANAGER");
    const [sku] = await seedStockedSkus(uniqueSkuCode(`KK5F13${width}`), 1);
    const id = await newStocktake([sku!.skuId]);
    await countVia(counter, id, sku!, 9);
    // Tiêu chí thiết kế nội bộ (nhất quán với 4.5d: `pointer: coarse` -> h-11, min-w-11); không phải chứng nhận truy cập.
    const context = await browser.newContext({ viewport: { width, height }, hasTouch: true, isMobile: true });
    const page = await context.newPage();
    try {
      await signIn(page, manager);
      await page.goto(`/stocktakes/${id}`);
      await expect(countTable(page)).toBeVisible();
      const name = `${sku!.code} lô L1`;
      const targets: [string, Locator][] = [
        ["ô số đếm", page.getByLabel(`Số đếm ${name}`)],
        ["nút ghi chú", page.getByRole("button", { name: `Ghi chú ${name}` })],
        ["nút lưu", page.getByRole("button", { name: `Lưu ${name}` })],
        ["nút lịch sử", page.getByRole("button", { name: `Lịch sử ${name}` })],
      ];
      for (const [label, locator] of targets) {
        const box = await locator.boundingBox();
        expect(box, `${label} không có khung`).not.toBeNull();
        expect(Math.round(box!.height * 100) / 100, `${label}: chiều cao`).toBeGreaterThanOrEqual(44);
        expect(Math.round(box!.width * 100) / 100, `${label}: chiều rộng`).toBeGreaterThanOrEqual(44);
      }
      const overflow = () => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(await overflow(), "màn đếm cuộn ngang").toBeLessThanOrEqual(0);

      await openReview(page, id);
      expect(await overflow(), "màn đối chiếu cuộn ngang").toBeLessThanOrEqual(0);
      await page.getByRole("button", { name: "Duyệt và ghi sổ", exact: true }).click();
      const box = await dialog(page).boundingBox();
      expect(box).not.toBeNull();
      expect(box!.x).toBeGreaterThanOrEqual(0);
      expect(box!.x + box!.width).toBeLessThanOrEqual(width + 0.5);
      await expect(submitButton(page)).toBeInViewport();
      await expect(dialog(page).getByLabel("Lý do duyệt")).toBeInViewport();
    } finally {
      await context.close();
    }
  });
}
