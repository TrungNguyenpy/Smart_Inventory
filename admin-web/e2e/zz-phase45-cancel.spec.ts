import { expect, test, type Page } from "@playwright/test";
import {
  approveReversalAsOwner,
  approveStatusAsOwner,
  cancelAuditCount,
  cancelStatusAs,
  changeRole,
  countFirstLot,
  createAccount,
  documentState,
  openStocktakeDirect,
  ownerCredentials,
  requestReversalAs,
  seedReceivedSku,
  stocktakeCountTotal,
} from "./support/backend";
import { signIn } from "./support/ui";

/**
 * Đợt 4.5a: hủy phiếu nháp (yêu cầu đảo và đợt kiểm kê). Trình duyệt -> Next.js -> Backend thật -> PostgreSQL dùng một lần.
 * Mỗi test tự dựng dữ liệu riêng (SKU mới) để không phụ thuộc thứ tự chạy.
 */

const dialog = (page: Page) => page.getByRole("dialog");
const heading = (page: Page, id: number) => page.getByRole("heading", { name: new RegExp(`Chứng từ #${id} ·`) });

async function cancelVia(page: Page, openLabel: string, confirmLabel: string, reason: string) {
  await page.getByRole("button", { name: openLabel, exact: true }).click();
  await dialog(page).getByRole("textbox", { name: /Lý do/ }).fill(reason);
  await dialog(page).getByRole("button", { name: confirmLabel, exact: true }).click();
}

test("người yêu cầu rút yêu cầu đảo: phiếu gốc giữ nguyên và có thể yêu cầu lại", async ({ page }) => {
  const stock = await seedReceivedSku("ZZ-HN-A");
  const manager = await createAccount("MANAGER");
  const reversalId = await requestReversalAs(manager, stock.receiptId);

  await signIn(page, manager);
  await page.goto(`/documents/${reversalId}`);
  await expect(page.getByRole("button", { name: "Từ chối", exact: true })).toHaveCount(0);
  await cancelVia(page, "Rút yêu cầu", "Rút yêu cầu", "Gửi nhầm phiếu");

  await expect(page.getByRole("status").filter({ hasText: "Đã rút yêu cầu đảo." })).toBeVisible();
  await expect(page.getByRole("button", { name: "Rút yêu cầu", exact: true })).toHaveCount(0);
  expect((await documentState(reversalId)).status).toBe("CANCELLED");
  const original = await documentState(stock.receiptId);
  expect(original.status).toBe("POSTED");
  expect(original.reversal).toBeNull();
  expect(await cancelAuditCount(reversalId)).toBe(1);
  await requestReversalAs(manager, stock.receiptId); // không còn bị REVERSAL_PENDING
});

test("OWNER từ chối yêu cầu đảo của người khác: lý do được ghi nhận", async ({ page }) => {
  const stock = await seedReceivedSku("ZZ-HN-B");
  const manager = await createAccount("MANAGER");
  const reversalId = await requestReversalAs(manager, stock.receiptId);

  await signIn(page, ownerCredentials());
  await page.goto(`/documents/${reversalId}`);
  await expect(page.getByRole("button", { name: "Rút yêu cầu", exact: true })).toHaveCount(0);
  await cancelVia(page, "Từ chối", "Từ chối yêu cầu", "Phiếu gốc đúng, không cần đảo");

  await expect(page.getByRole("status").filter({ hasText: "Đã từ chối yêu cầu đảo." })).toBeVisible();
  const state = await documentState(reversalId);
  expect(state.status).toBe("CANCELLED");
  expect(state.decision).toMatchObject({ action: "CANCEL", reason: "Phiếu gốc đúng, không cần đảo" });
  await expect(page.getByText("Phiếu gốc đúng, không cần đảo").first()).toBeVisible();
});

test("STAFF không phải người tạo: không có nút, gọi thẳng Backend bị 403 và phiếu giữ nguyên", async ({ page }) => {
  const stock = await seedReceivedSku("ZZ-HN-C");
  const manager = await createAccount("MANAGER");
  const staff = await createAccount("STAFF");
  const reversalId = await requestReversalAs(manager, stock.receiptId);

  await signIn(page, staff);
  await page.goto(`/documents/${reversalId}`);
  await expect(heading(page, reversalId)).toBeVisible();
  await expect(page.getByRole("button", { name: /Từ chối|Rút yêu cầu|Hủy đợt/ })).toHaveCount(0);
  expect(await cancelStatusAs(staff, reversalId)).toBe(403);
  expect((await documentState(reversalId)).status).toBe("DRAFT");
  expect(await cancelAuditCount(reversalId)).toBe(0);
});

test("hủy đợt kiểm kê: giữ số đã đếm, giải phóng SKU cho đợt mới", async ({ page }) => {
  const stock = await seedReceivedSku("ZZ-HN-D");
  const staff = await createAccount("STAFF");
  const opened = await openStocktakeDirect([stock.skuId]);
  expect(opened.status).toBe(201);
  const stocktakeId = opened.id!;
  await countFirstLot(staff, stocktakeId, stock.unitId);
  expect(await stocktakeCountTotal(stocktakeId)).toBe(1);
  expect((await openStocktakeDirect([stock.skuId])).status).toBe(409); // SKU đang bị đợt này giữ

  await signIn(page, ownerCredentials());
  await page.goto(`/documents/${stocktakeId}`);
  await cancelVia(page, "Hủy đợt kiểm kê", "Hủy đợt kiểm kê", "Đếm sai kho, làm lại");

  await expect(page.getByRole("status").filter({ hasText: "Đã hủy đợt kiểm kê." })).toBeVisible();
  expect((await documentState(stocktakeId)).status).toBe("CANCELLED");
  expect(await stocktakeCountTotal(stocktakeId)).toBe(1);
  expect((await openStocktakeDirect([stock.skuId])).status).toBe(201);
});

test("tranh chấp: yêu cầu đảo được duyệt trong lúc đang mở hộp thoại từ chối", async ({ page }) => {
  const stock = await seedReceivedSku("ZZ-HN-E");
  const requester = await createAccount("MANAGER");
  const viewer = await createAccount("MANAGER");
  const reversalId = await requestReversalAs(requester, stock.receiptId);

  await signIn(page, viewer);
  await page.goto(`/documents/${reversalId}`);
  await page.getByRole("button", { name: "Từ chối", exact: true }).click();
  await dialog(page).getByRole("textbox", { name: /Lý do/ }).fill("Từ chối sau khi xem");
  await approveReversalAsOwner(reversalId); // người khác duyệt trước
  await dialog(page).getByRole("button", { name: "Từ chối yêu cầu", exact: true }).click();

  await expect(dialog(page).getByRole("alert")).toBeVisible();
  expect((await documentState(reversalId)).status).toBe("POSTED");
  expect(await cancelAuditCount(reversalId)).toBe(0);
  await dialog(page).getByRole("button", { name: "Đóng", exact: true }).click();
  await expect(page.getByText("Đã ghi sổ").first()).toBeVisible();
  await expect(page.getByRole("button", { name: "Từ chối", exact: true })).toHaveCount(0);
});

test("đổi quyền giữa chừng: MANAGER bị hạ xuống STAFF khi đang mở hộp thoại thì bị từ chối và mất nút", async ({ page }) => {
  const stock = await seedReceivedSku("ZZ-HN-F");
  const requester = await createAccount("MANAGER");
  const viewer = await createAccount("MANAGER");
  const reversalId = await requestReversalAs(requester, stock.receiptId);

  await signIn(page, viewer);
  await page.goto(`/documents/${reversalId}`);
  await page.getByRole("button", { name: "Từ chối", exact: true }).click();
  await dialog(page).getByRole("textbox", { name: /Lý do/ }).fill("Từ chối sau khi hạ quyền");
  await changeRole(viewer.id, "STAFF");
  await dialog(page).getByRole("button", { name: "Từ chối yêu cầu", exact: true }).click();

  await expect(dialog(page).getByRole("alert")).toBeVisible();
  expect((await documentState(reversalId)).status).toBe("DRAFT");
  expect(await cancelAuditCount(reversalId)).toBe(0);
  await dialog(page).getByRole("button", { name: "Đóng", exact: true }).click();
  await expect(page.getByRole("button", { name: /Từ chối|Rút yêu cầu/ })).toHaveCount(0);
});

test("mất phản hồi: Backend đã hủy, trình duyệt không nhận được; Kiểm tra xác nhận, không gửi lại", async ({ page }) => {
  const stock = await seedReceivedSku("ZZ-HN-G");
  const manager = await createAccount("MANAGER");
  const reversalId = await requestReversalAs(manager, stock.receiptId);
  const posts: string[] = [];
  page.on("request", (request) => {
    if (request.method() === "POST" && new URL(request.url()).pathname === `/api/documents/${reversalId}/cancel`) posts.push(request.postData() ?? "");
  });

  await signIn(page, manager);
  await page.goto(`/documents/${reversalId}`);
  await page.route(
    "**/api/documents/*/cancel",
    async (route) => {
      await route.fetch();
      await route.abort("connectionreset");
    },
    { times: 1 },
  );
  await cancelVia(page, "Rút yêu cầu", "Rút yêu cầu", "Gửi nhầm phiếu");

  await expect(dialog(page).getByText("Chưa biết thao tác đã được thực hiện hay chưa")).toBeVisible();
  await expect(dialog(page).getByRole("button", { name: "Gửi lại", exact: true })).toHaveCount(0);
  await dialog(page).getByRole("button", { name: "Kiểm tra", exact: true }).click();

  await expect(page.getByRole("status").filter({ hasText: "Đã rút yêu cầu đảo." })).toBeVisible();
  expect(posts).toHaveLength(1);
  expect((await documentState(reversalId)).status).toBe("CANCELLED");
  expect(await cancelAuditCount(reversalId)).toBe(1);
});

test("chống ghi trùng: hai lần hủy đồng thời đều thành công nhưng chỉ ghi một audit", async () => {
  const stock = await seedReceivedSku("ZZ-HN-H");
  const manager = await createAccount("MANAGER");
  const reversalId = await requestReversalAs(manager, stock.receiptId);

  const results = await Promise.all([cancelStatusAs(null, reversalId, "Hủy lần một"), cancelStatusAs(manager, reversalId, "Hủy lần hai")]);
  expect(results).toEqual([200, 200]);
  expect((await documentState(reversalId)).status).toBe("CANCELLED");
  expect(await cancelAuditCount(reversalId)).toBe(1);
});

test("tranh chấp hủy và duyệt đồng thời: đúng một bên thắng, trạng thái và audit nhất quán", async () => {
  const stock = await seedReceivedSku("ZZ-HN-I");
  const manager = await createAccount("MANAGER");
  const reversalId = await requestReversalAs(manager, stock.receiptId);

  const [approve, cancel] = await Promise.all([approveStatusAsOwner(reversalId), cancelStatusAs(manager, reversalId, "Rút yêu cầu")]);
  const state = await documentState(reversalId);
  const wins = [approve === 200, cancel === 200].filter(Boolean).length;
  expect(wins).toBe(1);
  if (approve === 200) {
    expect(state.status).toBe("POSTED");
    expect(await cancelAuditCount(reversalId)).toBe(0);
  } else {
    expect(state.status).toBe("CANCELLED");
    expect(await cancelAuditCount(reversalId)).toBe(1);
    expect((await documentState(stock.receiptId)).status).toBe("POSTED");
  }
});
