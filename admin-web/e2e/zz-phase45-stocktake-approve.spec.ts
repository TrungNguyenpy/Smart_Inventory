import { randomUUID } from "node:crypto";
import { expect, test, type Browser, type Page } from "@playwright/test";
import {
  approveStocktakeRaw,
  auditCount,
  changeRole,
  countRaw,
  createAccount,
  documentState,
  futureDate,
  issueDirect,
  onHand,
  openStocktakeDirect,
  readStocktakeLineDetails,
  readStocktakeLines,
  receiveBackdated,
  receiveLot,
  seedStockedSkus,
  stocktakeApproval,
  stocktakeVarianceTotal,
  uniqueSkuCode,
  type Account,
  type StockedSku,
} from "./support/backend";
import { signIn } from "./support/ui";

/**
 * Đợt 4.5e: đối chiếu, duyệt và kết quả kiểm kê. Trình duyệt -> Next.js -> Backend thật -> PostgreSQL dùng một lần.
 * Mỗi test tự dựng SKU riêng. Người đếm và người duyệt là hai tài khoản khác nhau (Backend cấm người đã đếm duyệt đợt đó).
 * Số đếm chỉ dùng 9, 10, 11 (tồn seed là 10): lệch tối đa đúng 10% nên không cần ghi chú (bài học 4.5d).
 * Số liệu so sánh đều đọc từ Backend; web không tự tính chênh lệch.
 */

const reviewTable = (page: Page) => page.getByRole("table", { name: "Bảng đối chiếu kiểm kê" });
const resultTable = (page: Page) => page.getByRole("table", { name: "Các dòng đã điều chỉnh" });
const dialog = (page: Page) => page.getByRole("dialog");
const panel = (page: Page) => page.getByRole("region", { name: "Đối soát lần duyệt chưa rõ kết quả" });
const isApprove = (url: string, method: string) => method === "POST" && /^\/api\/stocktakes\/\d+\/approve$/.test(new URL(url).pathname);
const REASON = "Kiểm kê cuối tháng";

async function newStocktake(skuIds: number[]): Promise<number> {
  const made = await openStocktakeDirect(skuIds);
  expect(made.status).toBe(201);
  return made.id!;
}

/** Đếm qua Backend (không qua giao diện) cho từng SKU theo `qty(index)`; mọi lần đếm phải thành công (201). */
async function countAll(account: Account | null, id: number, skus: StockedSku[], qty: (index: number) => number): Promise<void> {
  const lines = await readStocktakeLines(id);
  for (const [index, sku] of skus.entries()) {
    const line = lines.find((item) => item.skuCode === sku.code && item.lotCode === "L1")!;
    const result = await countRaw(account, id, line.lotId, sku.unitId, qty(index));
    expect(result.status, `${sku.code} -> ${result.code}`).toBe(201);
  }
}

async function openReview(page: Page, id: number): Promise<void> {
  await page.goto(`/stocktakes/${id}/review`);
  await page.getByRole("button", { name: "Xem số liệu đối chiếu" }).click();
  await expect(reviewTable(page)).toBeVisible();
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

async function second(browser: Browser, account: Account): Promise<Page> {
  const context = await browser.newContext();
  const page = await context.newPage();
  await signIn(page, account);
  return page;
}

/** Các ô của hàng SKU trong bảng kết quả: SKU, lô, tồn lúc đếm, tồn trước duyệt, biến động, đã đếm, điều chỉnh. */
function resultCells(page: Page, code: string) {
  return resultTable(page).getByRole("row").filter({ hasText: code }).getByRole("cell");
}

test("duyệt thành công: mặc định chỉ dòng lệch, 'Tất cả dòng' hiện cả dòng không lệch; Backend ghi sổ đúng một lần", async ({ page }) => {
  const counter = await createAccount("MANAGER");
  const approver = await createAccount("MANAGER");
  const [a, b] = await seedStockedSkus(uniqueSkuCode("KK5E1"), 2);
  const id = await newStocktake([a!.skuId, b!.skuId]);
  await countAll(counter, id, [a!, b!], (index) => (index === 0 ? 9 : 10));

  await signIn(page, approver);
  await openReview(page, id);
  await expect(reviewTable(page).getByRole("row").filter({ hasText: a!.code })).toHaveCount(1);
  await expect(reviewTable(page).getByRole("row").filter({ hasText: b!.code })).toHaveCount(0);
  await page.getByLabel("Phạm vi dòng").selectOption("all");
  await expect(reviewTable(page).getByRole("row").filter({ hasText: b!.code })).toHaveCount(1);

  await fillApproval(page);
  expect(await submitAndWait(page)).toBe(200);
  await expect(page.getByRole("region", { name: "Kết quả duyệt" })).toBeVisible();
  await expect(resultCells(page, a!.code).nth(2)).toHaveText("10 ml");
  await expect(resultCells(page, a!.code).nth(5)).toHaveText("9 ml");
  await expect(resultCells(page, a!.code).nth(6)).toHaveText("-1 ml");
  await expect(resultCells(page, b!.code)).toHaveCount(0); // dòng không lệch không phải điều chỉnh

  expect((await documentState(id)).status).toBe("POSTED");
  expect(await auditCount(id, "APPROVE")).toBe(1);
  expect(await onHand(a!.skuId)).toBe(9);
  expect(await onHand(b!.skuId)).toBe(10);
  expect(await stocktakeApproval(id)).toMatchObject({ status: "POSTED", adjusted: 1, reason: REASON });
});

test("tồn lúc đếm, tồn trước duyệt, biến động và điều chỉnh là bốn số khác nhau khi có biến động giữa đếm và duyệt", async ({ page }) => {
  const counter = await createAccount("MANAGER");
  const approver = await createAccount("MANAGER");
  const [sku] = await seedStockedSkus(uniqueSkuCode("KK5E2"), 1);
  const id = await newStocktake([sku!.skuId]);
  await countAll(counter, id, [sku!], () => 9); // tồn lúc đếm 10, đếm 9: điều chỉnh -1
  await issueDirect(sku!.skuId, sku!.unitId, 2); // sau khi đếm xuất 2: tồn trước duyệt 8, biến động -2
  const before = await onHand(sku!.skuId);
  expect(before).toBe(8);
  const line = (await readStocktakeLines(id))[0]!;
  expect([line.systemQty, line.countedQty]).toEqual([10, 9]);

  await signIn(page, approver);
  await openReview(page, id);
  await fillApproval(page);
  expect(await submitAndWait(page)).toBe(200);
  const cells = resultCells(page, sku!.code);
  await expect(cells.nth(2)).toHaveText("10 ml"); // tồn lúc đếm
  await expect(cells.nth(3)).toHaveText("8 ml"); // tồn trước duyệt
  await expect(cells.nth(4)).toHaveText("-2 ml"); // biến động từ lúc đếm
  await expect(cells.nth(5)).toHaveText("9 ml"); // đã đếm
  await expect(cells.nth(6)).toHaveText("-1 ml"); // điều chỉnh = đã đếm - tồn lúc đếm
  expect(await onHand(sku!.skuId)).toBe(before + (line.countedQty! - line.systemQty));
});

test("người đã đếm không được duyệt (403 PERMISSION_DENIED, hiện nguyên văn), STAFF cũng không; không ghi gì", async ({ page }) => {
  const counter = await createAccount("MANAGER");
  const staff = await createAccount("STAFF");
  const [sku] = await seedStockedSkus(uniqueSkuCode("KK5E3"), 1);
  const id = await newStocktake([sku!.skuId]);
  await countAll(counter, id, [sku!], () => 9);

  await signIn(page, counter);
  await openReview(page, id);
  await fillApproval(page);
  expect(await submitAndWait(page)).toBe(403);
  await expect(dialog(page).getByRole("alert").first()).toBeVisible();
  await expect(dialog(page).getByLabel("Lý do duyệt")).toHaveValue(REASON); // lý do được giữ nguyên

  expect((await approveStocktakeRaw(staff, id)).status).toBe(403);
  expect((await documentState(id)).status).toBe("DRAFT");
  expect(await auditCount(id, "APPROVE")).toBe(0);
});

test("đợt chưa đếm đủ: danh sách lỗi hiện tên SKU/lô, giữ lý do; đếm nốt rồi duyệt lại trong cùng hộp thoại", async ({ page }) => {
  const counter = await createAccount("MANAGER");
  const approver = await createAccount("MANAGER");
  const [a, b] = await seedStockedSkus(uniqueSkuCode("KK5E4"), 2);
  const id = await newStocktake([a!.skuId, b!.skuId]);
  await countAll(counter, id, [a!], () => 9); // b chưa đếm

  await signIn(page, approver);
  await openReview(page, id);
  await fillApproval(page);
  expect(await submitAndWait(page)).toBe(409);
  await expect(dialog(page).locator("[data-code=STOCKTAKE_INCOMPLETE]")).toBeVisible();
  await expect(dialog(page).getByText(`${b!.code} · lô L1`)).toBeVisible();
  await expect(dialog(page).getByLabel("Lý do duyệt")).toHaveValue(REASON);
  expect((await documentState(id)).status).toBe("DRAFT");

  await countAll(counter, id, [b!], () => 10);
  expect(await submitAndWait(page)).toBe(200);
  await expect(page.getByRole("region", { name: "Kết quả duyệt" })).toBeVisible();
  expect((await documentState(id)).status).toBe("POSTED");
  expect(await auditCount(id, "APPROVE")).toBe(1);
});

test("biến động hồi tố sau khi đếm: STOCKTAKE_RETROACTIVE, không ghi sổ", async ({ page }) => {
  const counter = await createAccount("MANAGER");
  const approver = await createAccount("MANAGER");
  const [sku] = await seedStockedSkus(uniqueSkuCode("KK5E5"), 1);
  const id = await newStocktake([sku!.skuId]);
  await countAll(counter, id, [sku!], () => 9);
  await receiveBackdated(sku!.skuId, sku!.unitId, 5, "L1", 2); // phiếu nhập ghi lùi trước lúc đếm, tạo sau lúc đếm

  await signIn(page, approver);
  await openReview(page, id);
  await fillApproval(page);
  expect(await submitAndWait(page)).toBe(409);
  await expect(dialog(page).locator("[data-code=STOCKTAKE_RETROACTIVE]")).toBeVisible();
  await expect(dialog(page).getByText(`${sku!.code} · lô L1`)).toBeVisible();
  expect((await documentState(id)).status).toBe("DRAFT");
  expect(await auditCount(id, "APPROVE")).toBe(0);
});

test("hai người duyệt cùng lúc: đúng một lần ghi sổ, người còn lại nhận STATE_CONFLICT", async ({ page, browser }) => {
  const counter = await createAccount("MANAGER");
  const first = await createAccount("MANAGER");
  const other = await createAccount("MANAGER");
  const [sku] = await seedStockedSkus(uniqueSkuCode("KK5E6"), 1);
  const id = await newStocktake([sku!.skuId]);
  await countAll(counter, id, [sku!], () => 9);

  await signIn(page, first);
  const pageB = await second(browser, other);
  await openReview(page, id);
  await openReview(pageB, id);
  await fillApproval(page, "Duyệt lần một");
  await fillApproval(pageB, "Duyệt lần hai");
  const waitFor = (target: Page) => target.waitForResponse((r) => isApprove(r.url(), r.request().method()));
  const [a, b] = await Promise.all([waitFor(page), waitFor(pageB), submitButton(page).click(), submitButton(pageB).click()]);
  expect([a.status(), b.status()].sort()).toEqual([200, 409]);

  const loser = a.status() === 409 ? page : pageB;
  // Từ 4.5f: sau STATE_CONFLICT trạng thái được làm mới ngay, nên người thua thấy đợt đã ghi sổ kèm liên kết tới kết quả (trước đây liên kết nằm trong hộp thoại).
  await expect(loser.getByRole("alert").filter({ hasText: "Đợt đã được ghi sổ nên không đối chiếu hay duyệt lại." }).getByRole("link", { name: "Xem kết quả" })).toBeVisible();
  expect(await auditCount(id, "APPROVE")).toBe(1);
  expect(await onHand(sku!.skuId)).toBe(9); // điều chỉnh -1 đúng một lần
  expect((await documentState(id)).status).toBe("POSTED");
  await pageB.context().close();
});

test("mất phản hồi sau khi máy chủ đã ghi: khung đối soát, cảnh báo đăng xuất, tải lại không tự gửi, gửi lại đúng thân cũ, không ghi thêm", async ({ page }) => {
  const counter = await createAccount("MANAGER");
  const approver = await createAccount("MANAGER");
  const [sku] = await seedStockedSkus(uniqueSkuCode("KK5E7"), 1);
  const id = await newStocktake([sku!.skuId]);
  await countAll(counter, id, [sku!], () => 9);

  const bodies: string[] = [];
  page.on("request", (request) => {
    if (isApprove(request.url(), request.method())) bodies.push(request.postData() ?? "");
  });
  await signIn(page, approver);
  await openReview(page, id);

  let serverStatus = 0;
  await page.route(
    "**/api/stocktakes/*/approve",
    async (route) => {
      const response = await route.fetch(); // máy chủ thật ghi sổ
      serverStatus = response.status();
      await route.abort("connectionreset"); // trình duyệt không nhận được phản hồi
    },
    { times: 1 },
  );
  await fillApproval(page);
  await submitButton(page).click();
  await expect.poll(() => serverStatus, { message: "máy chủ phải ghi thật (200) trước khi ngắt phản hồi" }).toBe(200);
  await expect(panel(page)).toBeVisible();
  expect((await documentState(id)).status).toBe("POSTED");
  expect(await auditCount(id, "APPROVE")).toBe(1);
  expect(bodies).toHaveLength(1);

  // Đăng xuất: cảnh báo nêu rõ lần duyệt chưa rõ kết quả; Ở lại thì giữ nguyên.
  await page.getByRole("button", { name: "Đăng xuất" }).click();
  const warning = page.getByRole("alertdialog");
  await expect(warning).toContainText("lần duyệt kiểm kê chưa rõ kết quả");
  await warning.getByRole("button", { name: "Ở lại" }).click();
  await expect(panel(page)).toBeVisible();

  // Tải lại trang: nháp còn, KHÔNG tự gửi lại.
  await page.reload();
  await expect(panel(page)).toBeVisible();
  expect(bodies).toHaveLength(1);

  // Kiểm tra không khẳng định lần gửi là của mình chỉ vì đợt đã POSTED.
  await panel(page).getByRole("button", { name: "Kiểm tra" }).click();
  await expect(panel(page)).toContainText("không cho biết lần gửi này hay một người khác đã duyệt");
  expect(bodies).toHaveLength(1);

  const [replay] = await Promise.all([
    page.waitForResponse((r) => isApprove(r.url(), r.request().method())),
    panel(page).getByRole("button", { name: "Gửi lại đúng nội dung cũ" }).click(),
  ]);
  expect(replay.status()).toBe(200);
  expect(bodies).toHaveLength(2);
  expect(bodies[1]).toBe(bodies[0]); // đúng thân và requestId cũ
  await expect(page.getByRole("region", { name: "Kết quả duyệt" })).toBeVisible();
  expect(await auditCount(id, "APPROVE")).toBe(1);
  expect(await onHand(sku!.skuId)).toBe(9);

  // Lần duyệt đã thành công: thông tin replay không kích hoạt cảnh báo đăng xuất.
  await page.getByRole("button", { name: "Đăng xuất" }).click();
  await expect(page).toHaveURL(/\/login/);
});

test("mở lại kết quả: tồn trước duyệt và biến động hiện '—'; 'Tải lại chi tiết' chỉ ở tab có yêu cầu thành công và chỉ chạy khi bấm", async ({ page, browser }) => {
  const counter = await createAccount("MANAGER");
  const approver = await createAccount("MANAGER");
  const [sku] = await seedStockedSkus(uniqueSkuCode("KK5E8"), 1);
  const id = await newStocktake([sku!.skuId]);
  await countAll(counter, id, [sku!], () => 9);
  await issueDirect(sku!.skuId, sku!.unitId, 2);

  let posts = 0;
  page.on("request", (request) => {
    if (isApprove(request.url(), request.method())) posts += 1;
  });
  await signIn(page, approver);
  await openReview(page, id);
  await fillApproval(page);
  expect(await submitAndWait(page)).toBe(200);
  await expect(resultCells(page, sku!.code).nth(3)).toHaveText("8 ml");
  expect(posts).toBe(1);

  await page.goto(`/stocktakes/${id}`); // điều hướng đầy đủ: chi tiết trong bộ nhớ trang bị mất
  await expect(page.getByRole("region", { name: "Kết quả duyệt" })).toBeVisible();
  await expect(resultCells(page, sku!.code).nth(2)).toHaveText("10 ml"); // tồn lúc đếm vẫn có từ GET
  await expect(resultCells(page, sku!.code).nth(3)).toHaveText("—");
  await expect(resultCells(page, sku!.code).nth(4)).toHaveText("—");
  await expect(resultCells(page, sku!.code).nth(6)).toHaveText("-1 ml");
  expect(posts).toBe(1); // tải lại trang không tự gửi

  const [replay] = await Promise.all([
    page.waitForResponse((r) => isApprove(r.url(), r.request().method())),
    page.getByRole("button", { name: "Tải lại chi tiết điều chỉnh" }).click(),
  ]);
  expect(replay.status()).toBe(200);
  await expect(resultCells(page, sku!.code).nth(3)).toHaveText("8 ml");
  await expect(resultCells(page, sku!.code).nth(4)).toHaveText("-2 ml");
  expect(await auditCount(id, "APPROVE")).toBe(1);

  // Tab khác (không có requestId thành công): chỉ có số từ GET và không có nút tải lại.
  const other = await second(browser, approver);
  await other.goto(`/stocktakes/${id}`);
  await expect(resultCells(other, sku!.code).nth(3)).toHaveText("—");
  await expect(other.getByRole("button", { name: "Tải lại chi tiết điều chỉnh" })).toHaveCount(0);
  await other.context().close();
});

test("đếm mù được giữ: số hệ thống chỉ ở màn đối chiếu, quay lại màn đếm vẫn bị ẩn", async ({ page }) => {
  const counter = await createAccount("MANAGER");
  const approver = await createAccount("MANAGER");
  const [sku] = await seedStockedSkus(uniqueSkuCode("KK5E9"), 1);
  await receiveLot(sku!.skuId, sku!.unitId, "98765", "LBIG", futureDate(60)); // tồn hệ thống 98.765 duy nhất để dò rò rỉ
  const id = await newStocktake([sku!.skuId]);
  // Backend chỉ chụp tồn hệ thống vào dòng lúc đếm lần đầu: trước đó systemQty và variance là null, currentQty là tồn thật.
  const before = await readStocktakeLineDetails(id);
  const bigBefore = before.find((line) => line.lotCode === "LBIG")!;
  expect([bigBefore.systemQty, bigBefore.countedQty, bigBefore.variance, bigBefore.currentQty]).toEqual([null, null, null, 98765]);
  const bigCount = await countRaw(counter, id, bigBefore.lotId, sku!.unitId, 98760); // lệch 5, không cần ghi chú
  expect([bigCount.status, bigCount.code]).toEqual([201, null]);
  const l1 = before.find((line) => line.lotCode === "L1")!;
  expect((await countRaw(counter, id, l1.lotId, sku!.unitId, 10)).status).toBe(201);
  await expect
    .poll(async () => {
      const line = (await readStocktakeLineDetails(id)).find((item) => item.lotCode === "LBIG")!;
      return [line.systemQty, line.countedQty, line.variance];
    })
    .toEqual([98765, 98760, -5]);

  await signIn(page, approver);
  await page.goto(`/stocktakes/${id}`);
  await expect(page.getByRole("table", { name: "Bảng đếm kiểm kê" })).toBeVisible();
  await expect(page.locator("body")).not.toContainText("98.765");

  await page.goto(`/documents/${id}`); // điều hướng đầy đủ rồi đi tiếp bằng liên kết (cùng bộ nhớ truy vấn)
  await page.getByRole("link", { name: "Đối chiếu và duyệt" }).click();
  await expect(page.getByRole("button", { name: "Xem số liệu đối chiếu" })).toBeVisible();
  await expect(page.locator("body")).not.toContainText("98.765"); // chưa xác nhận: chưa có số hệ thống
  await page.getByRole("button", { name: "Xem số liệu đối chiếu" }).click();
  await page.getByLabel("Phạm vi dòng").selectOption("all");
  await expect(reviewTable(page)).toContainText("98.765");

  await page.getByRole("link", { name: "Màn đếm" }).click(); // đi bằng liên kết: cùng phiên trình duyệt, cùng bộ nhớ truy vấn
  await expect(page.getByRole("table", { name: "Bảng đếm kiểm kê" })).toBeVisible();
  await expect(page.locator("body")).not.toContainText("98.765");
  expect((await documentState(id)).status).toBe("DRAFT");
});

test("đợt đã ghi sổ: màn đếm giữ thông báo không đếm thêm được và hiện kết quả; không duyệt, đếm hay ghi sổ lại", async ({ page }) => {
  const counter = await createAccount("MANAGER");
  const approver = await createAccount("MANAGER");
  const [sku] = await seedStockedSkus(uniqueSkuCode("KK5E10"), 1);
  const id = await newStocktake([sku!.skuId]);
  await countAll(counter, id, [sku!], () => 9);
  expect((await approveStocktakeRaw(approver, id)).status).toBe(200);

  await signIn(page, approver);
  await page.goto(`/stocktakes/${id}`);
  await expect(page.getByText("Đợt kiểm kê không còn ở trạng thái đang kiểm, không đếm thêm được.")).toBeVisible();
  await expect(page.getByRole("region", { name: "Kết quả duyệt" })).toBeVisible();
  await expect(page.getByText(/tạo một đợt kiểm kê điều chỉnh mới/)).toBeVisible();
  await expect(page.getByText(/Không dùng chức năng đảo phiếu/)).toBeVisible();
  await expect(page.getByLabel(`Số đếm ${sku!.code} lô L1`)).toHaveCount(0);

  await page.goto(`/stocktakes/${id}/review`);
  await expect(page.getByText(/không đối chiếu hay duyệt lại/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Xem số liệu đối chiếu" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Duyệt và ghi sổ" })).toHaveCount(0);

  const again = await approveStocktakeRaw(approver, id, randomUUID(), "Duyệt lại");
  expect([again.status, again.code]).toEqual([409, "STATE_CONFLICT"]);
  const line = (await readStocktakeLines(id))[0]!;
  expect((await countRaw(counter, id, line.lotId, sku!.unitId, 10)).status).toBe(409);
  expect(await auditCount(id, "APPROVE")).toBe(1);
  expect(await onHand(sku!.skuId)).toBe(9);
});

test("STAFF không vào màn duyệt và không có yêu cầu nào lấy số liệu; hạ quyền giữa chừng thì màn bị gỡ và không ghi sổ", async ({ page, browser }) => {
  const counter = await createAccount("MANAGER");
  const staff = await createAccount("STAFF");
  const demoted = await createAccount("MANAGER");
  const [sku] = await seedStockedSkus(uniqueSkuCode("KK5E11"), 1);
  const id = await newStocktake([sku!.skuId]);
  await countAll(counter, id, [sku!], () => 9);

  const staffPage = await second(browser, staff);
  const urls: string[] = [];
  staffPage.on("request", (request) => urls.push(request.url()));
  await staffPage.goto(`/stocktakes/${id}/review`);
  await expect(staffPage.getByRole("button", { name: "Xem số liệu đối chiếu" })).toHaveCount(0);
  await expect(staffPage.getByRole("table", { name: "Bảng đối chiếu kiểm kê" })).toHaveCount(0);
  expect(urls.filter((url) => /\/api\/stocktakes\//.test(url))).toEqual([]);
  await staffPage.context().close();

  await signIn(page, demoted);
  await openReview(page, id);
  await fillApproval(page);
  await changeRole(demoted.id, "STAFF");
  await submitButton(page).click();
  await expect(reviewTable(page)).toHaveCount(0);
  expect((await documentState(id)).status).toBe("DRAFT");
  expect(await auditCount(id, "APPROVE")).toBe(0);
});

test("đợt lớn: đối chiếu và kết quả đều chia trang 100 dòng, không bỏ sót dòng nào", async ({ page }) => {
  test.setTimeout(300_000);
  const counter = await createAccount("MANAGER");
  const approver = await createAccount("MANAGER");
  const skus = await seedStockedSkus(uniqueSkuCode("KK5EB"), 130);
  const id = await newStocktake(skus.map((sku) => sku.skuId));
  await countAll(counter, id, skus, (index) => (index < 105 ? 9 : 10)); // 105 dòng lệch, 25 dòng khớp
  expect(await stocktakeVarianceTotal(id)).toBe(105);

  await signIn(page, approver);
  await openReview(page, id);
  await expect(reviewTable(page).getByRole("row")).toHaveCount(101); // tiêu đề + 100 dòng, không bao giờ hơn
  await expect(page.getByText(/Trang 1\/2 · 105 dòng/)).toBeVisible();
  await page.getByRole("button", { name: "Trang sau" }).click();
  await expect(reviewTable(page).getByRole("row")).toHaveCount(6);
  await expect(page.getByRole("alert").filter({ hasText: "Số dòng không khớp" })).toHaveCount(0);

  await fillApproval(page);
  expect(await submitAndWait(page)).toBe(200);
  await expect(resultTable(page).getByRole("row")).toHaveCount(101);
  await expect(page.getByText(/Trang 1\/2/)).toBeVisible();
  await page.getByRole("button", { name: "Trang sau" }).click();
  await expect(resultTable(page).getByRole("row")).toHaveCount(6);
  expect(await stocktakeApproval(id)).toMatchObject({ status: "POSTED", adjusted: 105 });
});
