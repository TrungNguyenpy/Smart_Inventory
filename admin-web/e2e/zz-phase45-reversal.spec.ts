import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import {
  approveReversalRaw,
  auditCount,
  cancelStatusAs,
  changeRole,
  createAccount,
  documentState,
  drainStock,
  onHand,
  ownerCredentials,
  requestReversalAs,
  requestReversalRaw,
  reversalOf,
  seedReversible,
  type ReversibleKind,
} from "./support/backend";
import { signIn } from "./support/ui";

/**
 * Đợt 4.5b: yêu cầu và duyệt đảo phiếu. Trình duyệt -> Next.js -> Backend thật -> PostgreSQL dùng một lần.
 * Mỗi test tự dựng dữ liệu riêng (SKU mới). Tồn trước/sau đọc từ API tồn kho thật; web không tự tính.
 */

const dialog = (page: Page) => page.getByRole("dialog");
const heading = (page: Page, id: number) => page.getByRole("heading", { name: new RegExp(`Chứng từ #${id} ·`) });
const reasonBox = (page: Page) => dialog(page).getByRole("textbox", { name: /Lý do/ });

async function requestVia(page: Page, reason: string) {
  await page.getByRole("button", { name: "Yêu cầu đảo", exact: true }).click();
  await reasonBox(page).fill(reason);
  await dialog(page).getByRole("button", { name: "Gửi yêu cầu", exact: true }).click();
}

/** Gửi yêu cầu và xác nhận `POST /api/reversals` thành công (201/200); nếu không thì lỗi nêu mã và thân thật của Backend. */
async function confirmedRequest(page: Page, send: () => Promise<void>) {
  const [response] = await Promise.all([
    page.waitForResponse((candidate) => candidate.request().method() === "POST" && new URL(candidate.url()).pathname === "/api/reversals"),
    send(),
  ]);
  expect([200, 201], `POST /api/reversals -> ${response.status()} ${await response.text()}`).toContain(response.status());
}

async function approveVia(page: Page, reason: string) {
  await page.getByRole("button", { name: "Duyệt đảo", exact: true }).click();
  await reasonBox(page).fill(reason);
  await dialog(page).getByRole("button", { name: "Duyệt đảo", exact: true }).click();
}

/** Đăng xuất bằng cách xóa cookie phiên rồi đăng nhập tài khoản khác. */
async function switchTo(page: Page, credentials: { username: string; password: string }) {
  await page.context().clearCookies();
  await signIn(page, credentials);
}

/** Chờ yêu cầu đảo xuất hiện trên phiếu gốc: bấm nút xong, POST có thể chưa kịp ghi (lỗi E2E lần chạy đầu, 6 test đọc quá sớm). */
async function reversalAfterRequest(documentId: number): Promise<{ id: number; status: string }> {
  await expect.poll(async () => (await reversalOf(documentId))?.id ?? null, { timeout: 15_000 }).not.toBeNull();
  return (await reversalOf(documentId))!;
}

const KINDS: ReversibleKind[] = ["RECEIPT", "OPENING", "ISSUE", "WASTE"];

for (const kind of KINDS) {
  test(`đảo ${kind} đầy đủ trên giao diện: MANAGER yêu cầu, OWNER duyệt, tồn đổi đúng một lần`, async ({ page }) => {
    const seeded = await seedReversible(kind, `ZZ-DP-${kind.slice(0, 2)}`);
    const manager = await createAccount("MANAGER");

    await signIn(page, manager);
    await page.goto(`/documents/${seeded.documentId}`);
    await confirmedRequest(page, () => requestVia(page, "Nhập nhầm phiếu"));
    const pending = await reversalAfterRequest(seeded.documentId);
    expect(pending.status).toBe("DRAFT");
    await expect(heading(page, pending.id)).toBeVisible();
    await expect(page.getByText("Chờ duyệt").first()).toBeVisible();
    expect(await onHand(seeded.skuId)).toBe(seeded.before); // yêu cầu chưa ghi sổ nên tồn không đổi
    expect((await documentState(seeded.documentId)).status).toBe("POSTED");

    await switchTo(page, ownerCredentials());
    await page.goto(`/documents/${pending.id}`);
    await approveVia(page, "Đã đối chiếu");
    await expect(page.getByRole("status").filter({ hasText: "Đã duyệt và ghi sổ phiếu đảo" })).toBeVisible();

    expect((await documentState(pending.id)).status).toBe("POSTED");
    expect((await documentState(seeded.documentId)).status).toBe("REVERSED");
    expect(await onHand(seeded.skuId)).toBe(seeded.before + seeded.effect);
    expect(await auditCount(pending.id, "APPROVE")).toBe(1);
    await page.goto(`/documents/${seeded.documentId}`);
    await expect(page.getByRole("button", { name: "Yêu cầu đảo", exact: true })).toHaveCount(0);
  });
}

test("đảo Nhập kho khi lô đã xuất bớt: bị chặn ở bước yêu cầu, hiện thiếu hàng, không ghi gì", async ({ page }) => {
  const seeded = await seedReversible("RECEIPT", "ZZ-DP-SF");
  await drainStock(seeded.skuId, seeded.unitId, 3000);
  const manager = await createAccount("MANAGER");
  const before = await onHand(seeded.skuId);

  await signIn(page, manager);
  await page.goto(`/documents/${seeded.documentId}`);
  await requestVia(page, "Nhập nhầm phiếu");

  const shortage = dialog(page).getByRole("list", { name: "Thiếu hàng" });
  await expect(shortage).toBeVisible();
  await expect(shortage).toContainText(seeded.code);
  expect(await reversalOf(seeded.documentId)).toBeNull();
  expect(await onHand(seeded.skuId)).toBe(before);
});

test("đủ tồn lúc yêu cầu nhưng bị dùng bớt trước khi duyệt: duyệt bị chặn, yêu cầu vẫn chờ, tồn không đổi", async ({ page }) => {
  const seeded = await seedReversible("RECEIPT", "ZZ-DP-SG");
  const manager = await createAccount("MANAGER");
  const reversalId = await requestReversalAs(manager, seeded.documentId);
  await drainStock(seeded.skuId, seeded.unitId, 3000);
  const before = await onHand(seeded.skuId);

  await signIn(page, ownerCredentials());
  await page.goto(`/documents/${reversalId}`);
  await approveVia(page, "Đã đối chiếu");

  await expect(dialog(page).getByRole("list", { name: "Thiếu hàng" })).toBeVisible();
  expect((await documentState(reversalId)).status).toBe("DRAFT");
  expect(await auditCount(reversalId, "APPROVE")).toBe(0);
  expect(await onHand(seeded.skuId)).toBe(before);
});

test("người yêu cầu không tự duyệt: nút bị vô hiệu kèm giải thích, gọi thẳng Backend bị 403", async ({ page }) => {
  const seeded = await seedReversible("ISSUE", "ZZ-DP-SH");
  const manager = await createAccount("MANAGER");
  const reversalId = await requestReversalAs(manager, seeded.documentId);

  await signIn(page, manager);
  await page.goto(`/documents/${reversalId}`);
  await expect(page.getByRole("button", { name: "Duyệt đảo", exact: true })).toBeDisabled();
  await expect(page.getByText("Người yêu cầu không tự duyệt được.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Rút yêu cầu", exact: true })).toBeVisible();
  expect((await approveReversalRaw(manager, reversalId)).status).toBe(403);
  expect((await documentState(reversalId)).status).toBe("DRAFT");
  expect(await auditCount(reversalId, "APPROVE")).toBe(0);
});

test("từ chối rồi yêu cầu lại: phiếu gốc nguyên vẹn, yêu cầu mới được chấp nhận", async ({ page }) => {
  const seeded = await seedReversible("WASTE", "ZZ-DP-SI");
  const manager = await createAccount("MANAGER");
  const first = await requestReversalAs(manager, seeded.documentId);

  await signIn(page, ownerCredentials());
  await page.goto(`/documents/${first}`);
  await page.getByRole("button", { name: "Từ chối", exact: true }).click();
  await reasonBox(page).fill("Phiếu gốc đúng");
  await dialog(page).getByRole("button", { name: "Từ chối yêu cầu", exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: "Đã từ chối yêu cầu đảo." })).toBeVisible();
  expect(await reversalOf(seeded.documentId)).toBeNull();
  expect(await onHand(seeded.skuId)).toBe(seeded.before);

  await switchTo(page, manager);
  await page.goto(`/documents/${seeded.documentId}`);
  await confirmedRequest(page, () => requestVia(page, "Yêu cầu lại sau khi kiểm"));
  const second = await reversalAfterRequest(seeded.documentId);
  expect(second.id).not.toBe(first);
  await expect(heading(page, second.id)).toBeVisible();
});

test("tranh chấp: hai quản lý yêu cầu đảo cùng phiếu, đúng một bên thành công", async () => {
  const seeded = await seedReversible("RECEIPT", "ZZ-DP-SJ");
  const [a, b] = [await createAccount("MANAGER"), await createAccount("MANAGER")];
  const results = await Promise.all([requestReversalRaw(a, seeded.documentId), requestReversalRaw(b, seeded.documentId)]);
  expect(results.map((result) => result.status).sort()).toEqual([201, 409]);
  expect(results.find((result) => result.status === 409)?.code).toBe("REVERSAL_PENDING");
  const created = results.find((result) => result.status === 201)!;
  expect((await reversalOf(seeded.documentId))?.id).toBe(created.id);
});

test("tranh chấp trên giao diện: người khác yêu cầu trước, hộp thoại của mình nhận REVERSAL_PENDING kèm liên kết", async ({ page }) => {
  const seeded = await seedReversible("RECEIPT", "ZZ-DP-SK");
  const mine = await createAccount("MANAGER");
  const other = await createAccount("MANAGER");

  await signIn(page, mine);
  await page.goto(`/documents/${seeded.documentId}`);
  await page.getByRole("button", { name: "Yêu cầu đảo", exact: true }).click();
  await reasonBox(page).fill("Nhập nhầm phiếu");
  const theirs = await requestReversalAs(other, seeded.documentId);
  await dialog(page).getByRole("button", { name: "Gửi yêu cầu", exact: true }).click();

  await expect(dialog(page).getByRole("alert").first()).toBeVisible();
  await expect(dialog(page).getByRole("link", { name: `#${theirs}`, exact: true })).toBeVisible();
  expect((await reversalOf(seeded.documentId))?.id).toBe(theirs);
});

test("hai lần duyệt đồng thời: đúng một bên ghi sổ, tồn đổi một lần, một audit APPROVE", async () => {
  const seeded = await seedReversible("ISSUE", "ZZ-DP-SL");
  const requester = await createAccount("MANAGER");
  const approver = await createAccount("MANAGER");
  const reversalId = await requestReversalAs(requester, seeded.documentId);

  const results = await Promise.all([approveReversalRaw(null, reversalId), approveReversalRaw(approver, reversalId)]);
  expect(results.map((result) => result.status).sort()).toEqual([200, 409]);
  expect(await onHand(seeded.skuId)).toBe(seeded.before + seeded.effect);
  expect(await auditCount(reversalId, "APPROVE")).toBe(1);
});

test("duyệt trong lúc yêu cầu bị rút: hộp thoại báo lỗi, phiếu giữ trạng thái đã hủy, tồn không đổi", async ({ page }) => {
  const seeded = await seedReversible("RECEIPT", "ZZ-DP-SM");
  const requester = await createAccount("MANAGER");
  const reversalId = await requestReversalAs(requester, seeded.documentId);

  await signIn(page, ownerCredentials());
  await page.goto(`/documents/${reversalId}`);
  await page.getByRole("button", { name: "Duyệt đảo", exact: true }).click();
  await reasonBox(page).fill("Đã đối chiếu");
  expect(await cancelStatusAs(requester, reversalId, "Rút yêu cầu")).toBe(200); // người yêu cầu rút trước
  await dialog(page).getByRole("button", { name: "Duyệt đảo", exact: true }).click();

  await expect(dialog(page).getByRole("alert").first()).toBeVisible();
  expect((await documentState(reversalId)).status).toBe("CANCELLED");
  expect(await auditCount(reversalId, "APPROVE")).toBe(0);
  expect(await onHand(seeded.skuId)).toBe(seeded.before);
});

test("đổi quyền giữa chừng: MANAGER bị hạ xuống STAFF khi đang mở hộp thoại duyệt thì bị từ chối và mất nút", async ({ page }) => {
  const seeded = await seedReversible("RECEIPT", "ZZ-DP-SN");
  const requester = await createAccount("MANAGER");
  const viewer = await createAccount("MANAGER");
  const reversalId = await requestReversalAs(requester, seeded.documentId);

  await signIn(page, viewer);
  await page.goto(`/documents/${reversalId}`);
  await page.getByRole("button", { name: "Duyệt đảo", exact: true }).click();
  await reasonBox(page).fill("Duyệt sau khi hạ quyền");
  await changeRole(viewer.id, "STAFF");
  await dialog(page).getByRole("button", { name: "Duyệt đảo", exact: true }).click();

  await expect(dialog(page).getByRole("alert").first()).toBeVisible();
  expect((await documentState(reversalId)).status).toBe("DRAFT");
  await dialog(page).getByRole("button", { name: "Đóng", exact: true }).click();
  await expect(page.getByRole("button", { name: "Duyệt đảo", exact: true })).toHaveCount(0);
});

test("mất phản hồi khi yêu cầu (máy chủ đã ghi): Kiểm tra không khẳng định do mình, không gửi lại, chỉ một yêu cầu", async ({ page }) => {
  const seeded = await seedReversible("RECEIPT", "ZZ-DP-SO");
  const manager = await createAccount("MANAGER");
  const posts: string[] = [];
  page.on("request", (request) => {
    if (request.method() === "POST" && new URL(request.url()).pathname === "/api/reversals") posts.push(request.postData() ?? "");
  });

  await signIn(page, manager);
  await page.goto(`/documents/${seeded.documentId}`);
  await page.route(
    "**/api/reversals",
    async (route) => {
      await route.fetch();
      await route.abort("connectionreset");
    },
    { times: 1 },
  );
  await requestVia(page, "Nhập nhầm phiếu");

  await expect(dialog(page).getByText("Chưa biết thao tác đã được thực hiện hay chưa")).toBeVisible();
  await expect(dialog(page).getByRole("button", { name: /Gửi lại/ })).toHaveCount(0);
  await dialog(page).getByRole("button", { name: "Kiểm tra", exact: true }).click();
  const created = await reversalAfterRequest(seeded.documentId);
  await expect(dialog(page).getByRole("status")).toContainText("Chưa có bằng chứng");
  await expect(dialog(page).getByRole("link", { name: `Mở phiếu #${created.id}` })).toBeVisible();
  await expect(dialog(page).getByRole("button", { name: /Gửi lại/ })).toHaveCount(0);
  expect(posts).toHaveLength(1);
});

test("mất phản hồi khi yêu cầu (máy chủ chưa nhận): Kiểm tra rồi gửi lại đúng thân và requestId, tạo đúng một yêu cầu", async ({ page }) => {
  const seeded = await seedReversible("RECEIPT", "ZZ-DP-SP");
  const manager = await createAccount("MANAGER");
  const posts: string[] = [];
  page.on("request", (request) => {
    if (request.method() === "POST" && new URL(request.url()).pathname === "/api/reversals") posts.push(request.postData() ?? "");
  });

  await signIn(page, manager);
  await page.goto(`/documents/${seeded.documentId}`);
  await page.route("**/api/reversals", (route) => route.abort("connectionreset"), { times: 1 });
  await requestVia(page, "Nhập nhầm phiếu");

  await expect(dialog(page).getByText("Chưa biết thao tác đã được thực hiện hay chưa")).toBeVisible();
  await dialog(page).getByRole("button", { name: "Kiểm tra", exact: true }).click();
  await expect(dialog(page).getByRole("status")).toContainText("Chưa thấy yêu cầu đảo");
  await confirmedRequest(page, () => dialog(page).getByRole("button", { name: /Gửi lại/ }).click());

  const created = await reversalAfterRequest(seeded.documentId);
  await expect(heading(page, created.id)).toBeVisible();
  expect(posts).toHaveLength(2);
  expect(posts[1]).toBe(posts[0]);
});

test("mất phản hồi khi duyệt (máy chủ đã ghi sổ): Kiểm tra báo trung lập, không gửi lại, tồn đổi một lần", async ({ page }) => {
  const seeded = await seedReversible("ISSUE", "ZZ-DP-SQ");
  const requester = await createAccount("MANAGER");
  const reversalId = await requestReversalAs(requester, seeded.documentId);
  const posts: string[] = [];
  page.on("request", (request) => {
    if (request.method() === "POST" && new URL(request.url()).pathname === `/api/reversals/${reversalId}/approve`) posts.push(request.postData() ?? "");
  });

  await signIn(page, ownerCredentials());
  await page.goto(`/documents/${reversalId}`);
  await page.route(
    "**/api/reversals/*/approve",
    async (route) => {
      await route.fetch();
      await route.abort("connectionreset");
    },
    { times: 1 },
  );
  await approveVia(page, "Đã đối chiếu");

  await expect(dialog(page).getByText("Chưa biết thao tác đã được thực hiện hay chưa")).toBeVisible();
  await dialog(page).getByRole("button", { name: "Kiểm tra", exact: true }).click();
  await expect(dialog(page).getByRole("status")).toContainText("đã được ghi sổ");
  await expect(dialog(page).getByRole("status")).toContainText("Chưa có bằng chứng");
  await expect(dialog(page).getByRole("button", { name: /Gửi lại/ })).toHaveCount(0);
  expect(posts).toHaveLength(1);
  expect(await onHand(seeded.skuId)).toBe(seeded.before + seeded.effect);
  expect(await auditCount(reversalId, "APPROVE")).toBe(1);
});

test("replay đúng requestId: yêu cầu và duyệt trả lại kết quả cũ, không ghi thêm", async () => {
  const seeded = await seedReversible("WASTE", "ZZ-DP-SR");
  const manager = await createAccount("MANAGER");
  const requestId = randomUUID();
  const first = await requestReversalRaw(manager, seeded.documentId, requestId);
  const again = await requestReversalRaw(manager, seeded.documentId, requestId);
  expect(first.status).toBe(201);
  expect(again.status).toBe(200);
  expect(again.replayed).toBe(true);
  expect(again.id).toBe(first.id);

  const approveId = randomUUID();
  const approved = await approveReversalRaw(null, first.id!, approveId);
  const replay = await approveReversalRaw(null, first.id!, approveId);
  expect(approved.status).toBe(200);
  expect(replay.status).toBe(200);
  expect(replay.replayed).toBe(true);
  expect(await onHand(seeded.skuId)).toBe(seeded.before + seeded.effect);
  expect(await auditCount(first.id!, "APPROVE")).toBe(1);
});

test("trang /reversals: OWNER/MANAGER thấy yêu cầu đang chờ và mở được; Tất cả trạng thái gồm cả yêu cầu đã hủy; STAFF bị chặn", async ({ page }) => {
  const seeded = await seedReversible("RECEIPT", "ZZ-DP-SS");
  const manager = await createAccount("MANAGER");
  const staff = await createAccount("STAFF");
  const cancelled = await requestReversalAs(manager, seeded.documentId);
  expect(await cancelStatusAs(manager, cancelled, "Rút yêu cầu")).toBe(200);
  const pending = await requestReversalAs(manager, seeded.documentId);

  await signIn(page, manager);
  await page.getByRole("link", { name: "Đảo phiếu", exact: true }).click();
  await expect(page).toHaveURL(/\/reversals$/);
  const table = page.getByRole("table", { name: "Danh sách phiếu đảo" });
  await expect(table.getByRole("link", { name: `#${pending}`, exact: true })).toBeVisible();
  await expect(table.getByRole("link", { name: `#${cancelled}`, exact: true })).toHaveCount(0);
  await page.getByRole("combobox", { name: "Trạng thái" }).selectOption("ALL");
  await expect(page).toHaveURL(/status=ALL/);
  await expect(table.getByRole("link", { name: `#${cancelled}`, exact: true })).toBeVisible();
  await table.getByRole("link", { name: `#${pending}`, exact: true }).click();
  await expect(heading(page, pending)).toBeVisible();

  await switchTo(page, staff);
  await expect(page.getByRole("link", { name: "Đảo phiếu", exact: true })).toHaveCount(0);
  await page.goto("/reversals");
  await expect(page.getByRole("heading", { name: "Không có quyền truy cập" })).toBeVisible();
});

test("bốn loại phiếu đều có nút Yêu cầu đảo với MANAGER, không có với STAFF", async ({ page }) => {
  const manager = await createAccount("MANAGER");
  const staff = await createAccount("STAFF");
  const documents: number[] = [];
  for (const kind of KINDS) documents.push((await seedReversible(kind, `ZZ-DP-T${kind.slice(0, 1)}`)).documentId);

  await signIn(page, manager);
  for (const id of documents) {
    await page.goto(`/documents/${id}`);
    await expect(page.getByRole("button", { name: "Yêu cầu đảo", exact: true })).toBeVisible();
  }
  await switchTo(page, staff);
  for (const id of documents) {
    await page.goto(`/documents/${id}`);
    await expect(heading(page, id)).toBeVisible();
    await expect(page.getByRole("button", { name: "Yêu cầu đảo", exact: true })).toHaveCount(0);
  }
});
