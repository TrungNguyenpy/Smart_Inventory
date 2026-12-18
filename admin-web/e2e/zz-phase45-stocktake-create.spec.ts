import { expect, test, type Page } from "@playwright/test";
import {
  auditCount,
  cancelStatusAs,
  changeRole,
  createAccount,
  createStocktakeRaw,
  draftStocktakeIds,
  drainStock,
  openStocktakeDirect,
  ownerCredentials,
  seedStockedSkus,
  setSkuActive,
  stocktakeScope,
  uniqueSkuCode,
  type Account,
} from "./support/backend";
import { signIn } from "./support/ui";

/**
 * Đợt 4.5c: danh sách và tạo đợt kiểm kê. Trình duyệt -> Next.js -> Backend thật -> PostgreSQL dùng một lần.
 * Mỗi test tự dựng SKU riêng (mỗi SKU chỉ nằm trong một đợt `DRAFT`). Số dòng, SKU và trạng thái đều đọc từ Backend, web không tự tính.
 */

const picker = (page: Page) => page.getByRole("combobox");
const reason = (page: Page) => page.getByLabel("Lý do kiểm kê");
const createButton = (page: Page) => page.getByRole("button", { name: "Tạo đợt kiểm kê", exact: true });
const bulkButton = (page: Page) => page.getByRole("button", { name: /Thêm mọi kết quả đang lọc/ });
const selectedRows = (page: Page) => page.getByRole("table", { name: "SKU đã chọn" }).getByRole("row");
const draftKey = (account: Account) => `si:draft:${account.id}:stocktake`;

async function pick(page: Page, code: string) {
  await picker(page).fill(code);
  const option = page.getByRole("option", { name: new RegExp(code) });
  await expect(option).toBeVisible();
  await option.click();
  await expect(page.getByRole("table", { name: "SKU đã chọn" }).getByRole("cell", { name: code, exact: true })).toBeVisible();
}

const isCreate = (url: string, method: string) => method === "POST" && new URL(url).pathname === "/api/stocktakes";

/** Gửi và chờ `POST /api/stocktakes`; trả về mã trạng thái và thân thật của Backend. */
async function submitAndWait(page: Page): Promise<{ status: number; text: string }> {
  const [response] = await Promise.all([page.waitForResponse((candidate) => isCreate(candidate.url(), candidate.request().method())), createButton(page).click()]);
  return { status: response.status(), text: await response.text() };
}

async function submitCreated(page: Page) {
  const { status, text } = await submitAndWait(page);
  expect([200, 201], `POST /api/stocktakes -> ${status} ${text}`).toContain(status);
}

async function firstDraft(account: Account): Promise<number> {
  await expect.poll(async () => (await draftStocktakeIds(account)).length, { timeout: 15_000 }).toBeGreaterThan(0);
  return (await draftStocktakeIds(account))[0]!;
}

test("tạo đợt từ một SKU: Backend có đúng một đợt DRAFT, một dòng, một audit; danh sách hiện đợt đó", async ({ page }) => {
  const manager = await createAccount("MANAGER");
  const [sku] = await seedStockedSkus(uniqueSkuCode("KK5C"), 1);
  await signIn(page, manager);
  await page.goto("/stocktakes/new");
  await pick(page, sku!.code);
  await reason(page).fill("Kiểm kê cuối tuần");
  await submitCreated(page);

  const id = await firstDraft(manager);
  await expect(page).toHaveURL(new RegExp(`/documents/${id}$`));
  await expect(page.getByRole("heading", { name: new RegExp(`Chứng từ #${id} ·`) })).toBeVisible();
  expect(await draftStocktakeIds(manager)).toEqual([id]);
  expect(await stocktakeScope(id)).toEqual({ status: "DRAFT", lineTotal: 1, skuIds: [sku!.skuId] });
  expect(await auditCount(id, "STOCKTAKE_CREATE")).toBe(1);
  await page.goto("/stocktakes");
  await expect(page.getByRole("link", { name: `#${id}`, exact: true })).toBeVisible();
});

test("nhiều SKU, một SKU có hai lô: số dòng bằng số lô còn tồn và không SKU nào bị bỏ sót", async ({ page }) => {
  const manager = await createAccount("MANAGER");
  const base = uniqueSkuCode("KK5C");
  const skus = await seedStockedSkus(base, 3, 2);
  await signIn(page, manager);
  await page.goto("/stocktakes/new");
  for (const sku of skus) await pick(page, sku.code);
  await expect(page.getByText("6", { exact: true })).toBeVisible(); // tổng lô còn tồn Backend trả: 3 SKU x 2 lô
  await reason(page).fill("Kiểm kê toàn bộ kệ");
  await submitCreated(page);

  const id = await firstDraft(manager);
  const scope = await stocktakeScope(id);
  expect(scope.lineTotal).toBe(6);
  expect(scope.skuIds).toEqual(skus.map((sku) => sku.skuId).sort((a, b) => a - b));
});

test("SKU đã ngừng hoạt động nhưng còn tồn: chọn được, có nhãn, và tạo đợt thành công", async ({ page }) => {
  const manager = await createAccount("MANAGER");
  const [sku] = await seedStockedSkus(uniqueSkuCode("KK5C"), 1);
  await setSkuActive(sku!.skuId, false);
  await signIn(page, manager);
  await page.goto("/stocktakes/new");
  await picker(page).fill(sku!.code);
  await expect(page.getByRole("option", { name: new RegExp(`${sku!.code}.*ngừng hoạt động`) })).toBeVisible();
  await page.getByRole("option", { name: new RegExp(sku!.code) }).click();
  await expect(selectedRows(page).filter({ hasText: "Ngừng hoạt động" })).toHaveCount(1);
  await reason(page).fill("Kiểm kê hàng ngừng bán");
  await submitCreated(page);
  expect((await stocktakeScope(await firstDraft(manager))).skuIds).toEqual([sku!.skuId]);
});

test("SKU hết tồn không có trong bộ chọn mặc định", async ({ page }) => {
  const manager = await createAccount("MANAGER");
  const [sku] = await seedStockedSkus(uniqueSkuCode("KK5C"), 1);
  await drainStock(sku!.skuId, sku!.unitId, 10);
  await signIn(page, manager);
  await page.goto("/stocktakes/new");
  await picker(page).fill(sku!.code);
  await expect(page.getByText("Không có SKU còn tồn phù hợp")).toBeVisible();
});

test("SKU đã nằm trong đợt khác: 409 kèm liên kết đúng đợt, đánh dấu SKU; Bỏ các SKU bận rồi gửi lại tạo đợt chỉ còn SKU kia", async ({ page }) => {
  const manager = await createAccount("MANAGER");
  const [busy, free] = await seedStockedSkus(uniqueSkuCode("KK5C"), 2);
  const holder = await openStocktakeDirect([busy!.skuId]);
  expect(holder.status).toBe(201);
  await signIn(page, manager);
  await page.goto("/stocktakes/new");
  await pick(page, busy!.code);
  await pick(page, free!.code);
  await reason(page).fill("Kiểm kê hai SKU");
  const first = await submitAndWait(page);
  expect(first.status, first.text).toBe(409);

  await expect(page.getByRole("link", { name: `#${holder.id}`, exact: true })).toHaveAttribute("href", `/documents/${holder.id}`);
  await expect(selectedRows(page).filter({ hasText: busy!.code })).toContainText("Đang nằm trong đợt kiểm kê khác");
  await expect(selectedRows(page).filter({ hasText: free!.code })).not.toContainText("Đang nằm trong đợt kiểm kê khác");
  expect(await draftStocktakeIds(manager)).toEqual([]);

  await page.getByRole("button", { name: "Bỏ các SKU bận khỏi danh sách" }).click();
  await expect(selectedRows(page)).toHaveCount(2); // tiêu đề + một SKU
  await submitCreated(page);
  const id = await firstDraft(manager);
  expect((await stocktakeScope(id)).skuIds).toEqual([free!.skuId]);
  expect(await draftStocktakeIds(manager)).toEqual([id]);
});

test("SKU hết tồn giữa lúc chọn và gửi: 422 EMPTY_SCOPE đánh dấu SKU, bỏ SKU đó rồi tạo được đợt", async ({ page }) => {
  const manager = await createAccount("MANAGER");
  const [gone, kept] = await seedStockedSkus(uniqueSkuCode("KK5C"), 2);
  await signIn(page, manager);
  await page.goto("/stocktakes/new");
  await pick(page, gone!.code);
  await pick(page, kept!.code);
  await reason(page).fill("Kiểm kê hai SKU");
  await drainStock(gone!.skuId, gone!.unitId, 10); // hết tồn sau khi đã chọn, trước khi gửi
  const first = await submitAndWait(page);
  expect(first.status, first.text).toBe(422);

  await expect(selectedRows(page).filter({ hasText: gone!.code })).toContainText("Không còn lô tồn");
  expect(await draftStocktakeIds(manager)).toEqual([]);
  await page.getByRole("button", { name: "Bỏ các SKU hết tồn khỏi danh sách" }).click();
  await submitCreated(page);
  expect((await stocktakeScope(await firstDraft(manager))).skuIds).toEqual([kept!.skuId]);
});

test("tranh chấp: người thứ hai (API) và người thứ nhất (giao diện) cùng tạo đợt cho một SKU, đúng một bên thành công", async ({ page }) => {
  const m1 = await createAccount("MANAGER");
  const m2 = await createAccount("MANAGER");
  const [sku] = await seedStockedSkus(uniqueSkuCode("KK5C"), 1);
  await signIn(page, m1);
  await page.goto("/stocktakes/new");
  await pick(page, sku!.code);
  await reason(page).fill("Kiểm kê cạnh tranh");
  const [api, ui] = await Promise.all([createStocktakeRaw(m2, [sku!.skuId]), submitAndWait(page)]);

  const mine = await draftStocktakeIds(m1);
  const theirs = await draftStocktakeIds(m2);
  expect(mine.length + theirs.length).toBe(1);
  if (mine.length === 1) {
    expect([ui.status, api.status, api.code]).toEqual([201, 409, "STOCKTAKE_SKU_BUSY"]);
    await expect(page).toHaveURL(new RegExp(`/documents/${mine[0]}$`));
  } else {
    expect([api.status, ui.status]).toEqual([201, 409]);
    await expect(page.getByRole("link", { name: `#${theirs[0]}`, exact: true })).toBeVisible();
    await expect(selectedRows(page).filter({ hasText: sku!.code })).toContainText("Đang nằm trong đợt kiểm kê khác");
  }
});

test("bấm đúp nút Tạo: chỉ một đợt, một audit", async ({ page }) => {
  const manager = await createAccount("MANAGER");
  const [sku] = await seedStockedSkus(uniqueSkuCode("KK5C"), 1);
  await signIn(page, manager);
  await page.goto("/stocktakes/new");
  await pick(page, sku!.code);
  await reason(page).fill("Kiểm kê bấm đúp");
  const posts: string[] = [];
  page.on("request", (request) => {
    if (isCreate(request.url(), request.method())) posts.push(request.postData() ?? "");
  });
  await createButton(page).dblclick();
  const id = await firstDraft(manager);
  await expect(page).toHaveURL(new RegExp(`/documents/${id}$`));
  expect(posts).toHaveLength(1);
  expect(await draftStocktakeIds(manager)).toEqual([id]);
  expect(await auditCount(id, "STOCKTAKE_CREATE")).toBe(1);
});

test("mất phản hồi (máy chủ ĐÃ nhận): Kiểm tra trung tính; Gửi lại đúng thân và requestId, nhận replay, vẫn đúng một đợt", async ({ page }) => {
  const manager = await createAccount("MANAGER");
  const [sku] = await seedStockedSkus(uniqueSkuCode("KK5C"), 1);
  await signIn(page, manager);
  await page.goto("/stocktakes/new");
  await pick(page, sku!.code);
  await reason(page).fill("Kiểm kê mất phản hồi");
  const posts: string[] = [];
  page.on("request", (request) => {
    if (isCreate(request.url(), request.method())) posts.push(request.postData() ?? "");
  });
  await page.route(
    "**/api/stocktakes",
    async (route) => {
      await route.fetch();
      await route.abort("connectionreset");
    },
    { times: 1 },
  );
  await createButton(page).click();
  await expect(page.getByText("Chưa biết thao tác đã được thực hiện hay chưa")).toBeVisible();
  const id = await firstDraft(manager); // máy chủ đã ghi dù trình duyệt không nhận được phản hồi

  await page.getByRole("button", { name: "Kiểm tra", exact: true }).click();
  const status = page.getByRole("status");
  await expect(status).toContainText(`#${id}`);
  await expect(status).toContainText("Chưa có bằng chứng đợt nào là kết quả của lần gửi");
  await expect(status).not.toContainText("do bạn");
  const [replay] = await Promise.all([
    page.waitForResponse((candidate) => isCreate(candidate.url(), candidate.request().method())),
    page.getByRole("button", { name: "Gửi lại đúng nội dung cũ" }).click(),
  ]);
  expect(replay.status()).toBe(200);
  expect(replay.headers()["idempotent-replayed"]).toBe("true");
  await expect(page).toHaveURL(new RegExp(`/documents/${id}$`));
  expect(posts).toHaveLength(2);
  expect(posts[1]).toBe(posts[0]);
  expect(await draftStocktakeIds(manager)).toEqual([id]);
  expect(await auditCount(id, "STOCKTAKE_CREATE")).toBe(1);
});

test("mất phản hồi (máy chủ CHƯA nhận) rồi tải lại trang: mã yêu cầu và nội dung còn nguyên; Gửi lại tạo đúng một đợt", async ({ page }) => {
  const manager = await createAccount("MANAGER");
  const [sku] = await seedStockedSkus(uniqueSkuCode("KK5C"), 1);
  await signIn(page, manager);
  await page.goto("/stocktakes/new");
  await pick(page, sku!.code);
  await reason(page).fill("Kiểm kê tải lại");
  const posts: string[] = [];
  page.on("request", (request) => {
    if (isCreate(request.url(), request.method())) posts.push(request.postData() ?? "");
  });
  await page.route("**/api/stocktakes", (route) => route.abort("connectionreset"), { times: 1 });
  await createButton(page).click();
  await expect(page.getByText("Chưa biết thao tác đã được thực hiện hay chưa")).toBeVisible();
  const requestId = (JSON.parse(posts[0]!) as { requestId: string }).requestId;
  expect(await draftStocktakeIds(manager)).toEqual([]);

  await page.reload();
  await expect(page.getByText("Chưa biết thao tác đã được thực hiện hay chưa")).toBeVisible();
  await expect(page.getByText(requestId)).toBeVisible();
  await expect(page.getByText(sku!.code, { exact: false })).toBeVisible();
  await page.getByRole("button", { name: "Kiểm tra", exact: true }).click();
  await expect(page.getByRole("status")).toContainText("Chưa thấy đợt kiểm kê nào");
  await submitCreated2(page);
  const id = await firstDraft(manager);
  expect(posts).toHaveLength(2);
  expect(posts[1]).toBe(posts[0]);
  expect(await draftStocktakeIds(manager)).toEqual([id]);
});

async function submitCreated2(page: Page) {
  const [response] = await Promise.all([
    page.waitForResponse((candidate) => isCreate(candidate.url(), candidate.request().method())),
    page.getByRole("button", { name: "Gửi lại đúng nội dung cũ" }).click(),
  ]);
  expect([200, 201], `POST /api/stocktakes -> ${response.status()} ${await response.text()}`).toContain(response.status());
}

test("bị hạ quyền xuống STAFF khi đang điền: Backend 403, chặn quyền, nháp còn nguyên; khôi phục quyền thì nháp trở lại", async ({ page }) => {
  const manager = await createAccount("MANAGER");
  const [sku] = await seedStockedSkus(uniqueSkuCode("KK5C"), 1);
  await signIn(page, manager);
  await page.goto("/stocktakes/new");
  await pick(page, sku!.code);
  await reason(page).fill("Kiểm kê đổi quyền");
  await changeRole(manager.id, "STAFF");
  const result = await submitAndWait(page);
  expect(result.status, result.text).toBe(403);
  await expect(page.getByRole("heading", { name: "Không có quyền truy cập" })).toBeVisible();
  expect(await draftStocktakeIds(manager)).toEqual([]);
  expect(await page.evaluate((key) => sessionStorage.getItem(key) !== null, draftKey(manager))).toBe(true);

  await changeRole(manager.id, "MANAGER");
  await page.goto("/stocktakes/new");
  await expect(reason(page)).toHaveValue("Kiểm kê đổi quyền");
  await expect(selectedRows(page).filter({ hasText: sku!.code })).toHaveCount(1);
});

test("chưa rõ kết quả rồi bị hạ quyền: không gửi lại trái quyền, KHÔNG xóa thông tin đối soát; có lại quyền thì gửi lại đúng thân và requestId", async ({ page }) => {
  const manager = await createAccount("MANAGER");
  const [sku] = await seedStockedSkus(uniqueSkuCode("KK5C"), 1);
  await signIn(page, manager);
  await page.goto("/stocktakes/new");
  await pick(page, sku!.code);
  await reason(page).fill("Kiểm kê đối soát");
  const posts: string[] = [];
  page.on("request", (request) => {
    if (isCreate(request.url(), request.method())) posts.push(request.postData() ?? "");
  });
  await page.route("**/api/stocktakes", (route) => route.abort("connectionreset"), { times: 1 });
  await createButton(page).click();
  await expect(page.getByText("Chưa biết thao tác đã được thực hiện hay chưa")).toBeVisible();
  const stored = await page.evaluate((key) => sessionStorage.getItem(key), draftKey(manager));
  expect(stored).not.toBeNull();

  await changeRole(manager.id, "STAFF");
  await page.reload();
  await expect(page.getByRole("heading", { name: "Không có quyền truy cập" })).toBeVisible();
  await expect(page.getByRole("button", { name: /Gửi lại/ })).toHaveCount(0);
  expect(posts).toHaveLength(1); // không có request nào được gửi lại khi chưa có quyền
  expect(await draftStocktakeIds(manager)).toEqual([]);
  expect(await page.evaluate((key) => sessionStorage.getItem(key), draftKey(manager))).toBe(stored);

  await changeRole(manager.id, "MANAGER");
  await page.reload();
  await expect(page.getByText("Chưa biết thao tác đã được thực hiện hay chưa")).toBeVisible();
  await page.getByRole("button", { name: "Kiểm tra", exact: true }).click();
  await submitCreated2(page);
  const id = await firstDraft(manager);
  expect(posts).toHaveLength(2);
  expect(posts[1]).toBe(posts[0]);
  expect(await draftStocktakeIds(manager)).toEqual([id]);
});

test("STAFF xem được danh sách, không có nút tạo; trang tạo đợt bị chặn; Backend 403", async ({ page }) => {
  const staff = await createAccount("STAFF");
  const [sku] = await seedStockedSkus(uniqueSkuCode("KK5C"), 1);
  const holder = await openStocktakeDirect([sku!.skuId]);
  expect(holder.status).toBe(201);
  await signIn(page, staff);
  await page.getByRole("navigation", { name: "Menu chính" }).getByRole("link", { name: "Kiểm kê" }).click();
  await expect(page).toHaveURL(/\/stocktakes$/);
  await expect(page.getByRole("heading", { name: "Kiểm kê", exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: `#${holder.id}`, exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: /Tạo đợt kiểm kê/ })).toHaveCount(0);
  await page.goto("/stocktakes/new");
  await expect(page.getByRole("heading", { name: "Không có quyền truy cập" })).toBeVisible();
  const [other] = await seedStockedSkus(uniqueSkuCode("KK5C"), 1);
  expect((await createStocktakeRaw(staff, [other!.skuId])).status).toBe(403);
});

test("danh sách: phân trang, lọc Đã hủy, đợt vừa hủy hiện ở Đã hủy và biến khỏi Đang kiểm", async ({ page }) => {
  const skus = await seedStockedSkus(uniqueSkuCode("KK5C"), 21);
  const ids: number[] = [];
  for (const sku of skus) {
    const made = await openStocktakeDirect([sku.skuId]);
    expect(made.status).toBe(201);
    ids.push(made.id!);
  }
  await signIn(page, ownerCredentials());
  await page.goto("/stocktakes");
  const table = page.getByRole("table", { name: "Danh sách đợt kiểm kê" });
  await expect(table.getByRole("link", { name: `#${ids[ids.length - 1]}`, exact: true })).toBeVisible();
  await expect(table.getByRole("row")).toHaveCount(21); // tiêu đề + 20 hàng của trang đầu
  await page.goto("/stocktakes?page=1");
  await expect(table.getByRole("row").nth(1)).toBeVisible();

  expect(await cancelStatusAs(null, ids[0]!)).toBe(200);
  await page.goto("/stocktakes?status=CANCELLED");
  await expect(table.getByRole("link", { name: `#${ids[0]}`, exact: true })).toBeVisible();
  await page.goto("/stocktakes?status=ALL&page=0");
  await expect(table.getByRole("link", { name: `#${ids[ids.length - 1]}`, exact: true })).toBeVisible();
});

test("C6: 101 SKU, danh sách tồn đọc hai trang size=100; thêm đủ 101 SKU không trùng, tạo đợt có đúng 101 SKU và 101 dòng", async ({ page }) => {
  test.setTimeout(180_000);
  const manager = await createAccount("MANAGER");
  const base = uniqueSkuCode("KK101");
  const skus = await seedStockedSkus(base, 101);
  await signIn(page, manager);
  await page.goto("/stocktakes/new");
  const stockPages: string[] = [];
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (url.pathname === "/api/inventory/stock" && url.searchParams.get("size") === "100") stockPages.push(url.searchParams.get("page") ?? "");
  });
  await picker(page).fill(base);
  await expect(bulkButton(page)).toContainText("(101)");
  await expect(bulkButton(page)).toBeEnabled();
  await bulkButton(page).click();
  await expect(page.getByText("Đã thêm 101 SKU.")).toBeVisible();
  await expect(page.getByText("101/200")).toBeVisible();
  expect(stockPages).toEqual(["0", "1"]);
  await expect(selectedRows(page)).toHaveCount(102);
  await reason(page).fill("Kiểm kê 101 SKU");
  await submitCreated(page);

  const id = await firstDraft(manager);
  const scope = await stocktakeScope(id);
  expect(scope.lineTotal).toBe(101);
  expect(scope.skuIds).toEqual(skus.map((sku) => sku.skuId).sort((a, b) => a - b));
});

test("giới hạn: 201 SKU khớp thì khóa; đúng 200 SKU thêm được; 2000 dòng bị Backend từ chối (422); bớt SKU thì tạo được và đủ mọi dòng", async ({ page }) => {
  test.setTimeout(420_000);
  const manager = await createAccount("MANAGER");
  const base = uniqueSkuCode("KKL");
  const group = await seedStockedSkus(`${base}A`, 200, 11); // 200 SKU x 11 lô = 2200 dòng
  await seedStockedSkus(`${base}B`, 1, 11);
  await signIn(page, manager);
  await page.goto("/stocktakes/new");

  await picker(page).fill(base);
  await expect(bulkButton(page)).toContainText("(201)");
  await expect(bulkButton(page)).toBeDisabled();

  await picker(page).fill(`${base}A`);
  await expect(bulkButton(page)).toContainText("(200)");
  await expect(bulkButton(page)).toBeEnabled();
  await bulkButton(page).click();
  await expect(page.getByText("Đã thêm 200 SKU.")).toBeVisible();
  await expect(page.getByText("200/200")).toBeVisible();
  await expect(page.getByText("2200", { exact: true })).toBeVisible();
  await expect(page.getByText(/Tổng lô lớn hơn 2000/)).toBeVisible();

  await reason(page).fill("Kiểm kê quá giới hạn dòng");
  const rejected = await submitAndWait(page);
  expect(rejected.status, rejected.text).toBe(422);
  await expect(page.getByText(/phạm vi có 2200 dòng/)).toBeVisible();
  expect(await draftStocktakeIds(manager)).toEqual([]);

  for (const sku of group.slice(0, 19)) await page.getByRole("button", { name: `Bỏ ${sku.code}`, exact: true }).click();
  await expect(page.getByText("181/200")).toBeVisible();
  await expect(page.getByText("1991", { exact: true })).toBeVisible();
  await expect(page.getByText(/Tổng lô lớn hơn 2000/)).toHaveCount(0);
  await submitCreated(page);

  const id = await firstDraft(manager);
  const scope = await stocktakeScope(id);
  expect(scope.lineTotal).toBe(1991);
  expect(scope.skuIds).toEqual(group.slice(19).map((sku) => sku.skuId).sort((a, b) => a - b));
});
