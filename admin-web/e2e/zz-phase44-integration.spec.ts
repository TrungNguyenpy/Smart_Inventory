import { expect, test, type Page } from "@playwright/test";
import {
  addSkuUnit, changeRole, countIssues, countOpenings, countReceipts, countWastes, createAccount, createSku, deactivateAccount, openingStatusAs,
  ownerCredentials, readRaw, readSkuUnits, receiveLot, uniqueSkuCode,
} from "./support/backend";
import { signIn } from "./support/ui";

/**
 * Tích hợp và nghiệm thu Phase 4.4 (đợt 4.4f; docs/64): trình duyệt -> Next.js -> Backend thật -> PostgreSQL dùng một lần.
 * Không thêm tính năng: chỉ kiểm tra xuyên suốt OPENING -> RECEIPT -> ISSUE -> WASTE và các tình huống chéo giữa bốn form.
 * Dữ liệu tạo qua API thật; mã SKU mang tiền tố `ZZ-`; không đụng OWNER khởi tạo ngoài việc đăng nhập.
 */

type Seeded = { code: string; skuId: number; baseUnit: number; box: number };

/** SKU có hạn dùng; đơn vị `hop` = 100 ml. */
async function seed(extra: { minStock?: number; category?: string; trackExpiry?: boolean } = {}): Promise<Seeded> {
  const code = uniqueSkuCode("ZZ-TH");
  const skuId = (await createSku({ code, name: `Tích hợp ${code}`, ...extra, trackExpiry: extra.trackExpiry ?? true })).id;
  await addSkuUnit(skuId, "hop", 100);
  const units = await readSkuUnits(skuId);
  return { code, skuId, baseUnit: units.find((unit) => unit.factor === 1)!.id, box: units.find((unit) => unit.factor === 100)!.id };
}

const day = (offset: number) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Ho_Chi_Minh" }).format(Date.now() + offset * 86_400_000);
const row = (page: Page, index = 1) => page.getByRole("group", { name: `Dòng ${index}` });
const unresolved = (page: Page) => page.getByRole("region", { name: "Chưa rõ kết quả" });
const resendButton = (page: Page) => page.getByRole("button", { name: "Gửi lại đúng nội dung cũ" });
const menu = (page: Page) => page.getByRole("navigation", { name: "Menu chính" });
const DOCUMENT_URL = /\/documents\/\d+$/;
const REASON = "Hỏng do mất lạnh";
const table = (page: Page, name: string) => page.getByRole("table", { name });

type Form = "receipt" | "opening" | "issue" | "waste";
const PATHS: Record<Form, { page: string; write: string }> = {
  receipt: { page: "/receipts/new", write: "/api/receipts" },
  opening: { page: "/openings/new", write: "/api/openings" },
  issue: { page: "/issues/new", write: "/api/issues" },
  waste: { page: "/wastes/new", write: "/api/wastes" },
};

async function chooseSku(page: Page, sku: Seeded) {
  await row(page).getByRole("combobox", { name: "SKU" }).fill(sku.code);
  await page.getByRole("option", { name: new RegExp(sku.code) }).click();
}

async function chooseLot(page: Page, lotCode: string) {
  const select = row(page).getByLabel("Lô", { exact: true });
  const option = select.locator("option", { hasText: lotCode });
  await expect(option).toHaveCount(1);
  await select.selectOption((await option.getAttribute("value"))!);
}

type Line = { qty: string; unit?: number; lot?: string; expiry?: string };

async function fill(page: Page, form: Form, sku: Seeded, line: Line) {
  await chooseSku(page, sku);
  await row(page).getByLabel("Đơn vị", { exact: true }).selectOption(String(line.unit ?? sku.baseUnit));
  if (form === "waste") await chooseLot(page, line.lot!);
  await row(page).getByLabel("Số lượng", { exact: true }).fill(line.qty);
  if (form === "receipt" || form === "opening") {
    if (line.lot) await row(page).getByLabel("Mã lô", { exact: true }).fill(line.lot);
    if (line.expiry) await row(page).getByLabel("Hạn dùng", { exact: true }).fill(line.expiry);
  }
  if (form === "waste") await page.getByLabel("Lý do hủy").fill(REASON);
}

async function preview(page: Page) {
  await page.getByRole("button", { name: "Xem trước", exact: true }).click();
  await expect(page.getByRole("region", { name: "Xem trước" })).toBeVisible();
}

async function post(page: Page) {
  await page.getByRole("button", { name: "Ghi sổ", exact: true }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Ghi sổ" }).click();
}

async function relogin(page: Page, password: string) {
  const dialog = page.getByRole("dialog", { name: "Phiên đăng nhập đã hết" });
  await dialog.getByLabel("Mật khẩu").fill(password);
  await dialog.getByRole("button", { name: "Đăng nhập lại" }).click();
  await expect(dialog).toHaveCount(0);
}

/** Backend nhận và ghi, nhưng trình duyệt không nhận được phản hồi (chỉ một lần). */
async function loseNextResponse(page: Page, form: Form) {
  await page.route(
    `**${PATHS[form].write}`,
    async (route) => {
      await route.fetch();
      await route.abort("connectionreset");
    },
    { times: 1 },
  );
}

/** Thân các POST ghi do form gửi, theo đường dẫn ghi của từng form. */
function sentWrites(page: Page) {
  const bodies: Record<string, string[]> = {};
  page.on("request", (request) => {
    const path = new URL(request.url()).pathname;
    if (request.method() === "POST" && Object.values(PATHS).some((entry) => entry.write === path)) (bodies[path] ??= []).push(request.postData() ?? "");
  });
  return bodies;
}

const lotQuantity = async (skuId: number, lotCode: string) => {
  const text = await readRaw(`/api/inventory/lots?skuId=${skuId}&size=100`);
  return new RegExp(`"lotCode":"${lotCode}"[^{}]*?"quantity":(-?\\d+)`).exec(text)?.[1] ?? null;
};

async function start(page: Page, role: "MANAGER" | "STAFF" = "MANAGER", form: Form = "receipt") {
  const account = await createAccount(role);
  await signIn(page, account);
  await page.goto(PATHS[form].page);
  await expect(row(page)).toBeVisible();
  return account;
}

/** Quay lại Tồn kho bằng menu (điều hướng phía trình duyệt, không tải lại trang) và đọc dòng của SKU. */
async function stockRow(page: Page, sku: Seeded) {
  await menu(page).getByRole("link", { name: "Tồn kho", exact: true }).click();
  await page.getByLabel("Tìm mã hoặc tên").fill(sku.code);
  return table(page, "Tồn kho theo SKU").getByRole("row").filter({ hasText: sku.code });
}

test("hành trình OPENING -> RECEIPT -> ISSUE -> WASTE: tồn, lô, sổ cái, chứng từ và cảnh báo khớp, cache tự cập nhật không tải lại trang", async ({ page }) => {
  const sku = await seed({ minStock: 400, category: `ZZ-TH-${uniqueSkuCode("C")}` });
  await signIn(page, ownerCredentials());
  await page.evaluate(() => ((window as unknown as { __marker: number }).__marker = 1));
  const marker = () => page.evaluate(() => (window as unknown as { __marker?: number }).__marker);

  // Chưa có tồn: SKU không hiện ở Tồn kho (mặc định chỉ SKU còn tồn). Truy vấn này nằm trong cache.
  await expect(await stockRow(page, sku)).toHaveCount(0);

  // 1. OPENING 300 ml, lô ZZ-O.
  await menu(page).getByRole("link", { name: "Tồn đầu", exact: true }).click();
  await expect(row(page)).toBeVisible();
  await fill(page, "opening", sku, { qty: "300", lot: "ZZ-O", expiry: day(20) });
  await preview(page);
  await post(page);
  await expect(page).toHaveURL(DOCUMENT_URL);
  await expect((await stockRow(page, sku)).getByRole("cell", { name: "300", exact: true }).first()).toBeVisible();

  // 2. RECEIPT 2 hộp = 200 ml, lô ZZ-R.
  await menu(page).getByRole("link", { name: "Nhập kho", exact: true }).click();
  await expect(row(page)).toBeVisible();
  await fill(page, "receipt", sku, { qty: "2", unit: sku.box, lot: "ZZ-R", expiry: day(40) });
  await preview(page);
  await post(page);
  await expect(page).toHaveURL(DOCUMENT_URL);
  await expect((await stockRow(page, sku)).getByRole("cell", { name: "500", exact: true }).first()).toBeVisible();

  // 3. ISSUE 150 ml (FEFO: lô hết hạn sớm ZZ-O trước).
  await menu(page).getByRole("link", { name: "Xuất kho", exact: true }).click();
  await expect(row(page)).toBeVisible();
  await fill(page, "issue", sku, { qty: "150" });
  await preview(page);
  await post(page);
  await expect(page).toHaveURL(DOCUMENT_URL);
  await expect((await stockRow(page, sku)).getByRole("cell", { name: "350", exact: true }).first()).toBeVisible();

  // 4. WASTE 50 ml từ lô ZZ-R do người dùng chọn.
  await menu(page).getByRole("link", { name: "Hủy hàng", exact: true }).click();
  await expect(row(page)).toBeVisible();
  await fill(page, "waste", sku, { qty: "50", lot: "ZZ-R" });
  await preview(page);
  await post(page);
  await expect(page).toHaveURL(DOCUMENT_URL);
  await expect((await stockRow(page, sku)).getByRole("cell", { name: "300", exact: true }).first()).toBeVisible();
  expect(await marker()).toBe(1);

  // Lô theo Backend: ZZ-O 150 (FEFO), ZZ-R 150 (200 - 50 hủy). Tổng lô = tồn.
  expect(await lotQuantity(sku.skuId, "ZZ-O")).toBe("150");
  expect(await lotQuantity(sku.skuId, "ZZ-R")).toBe("150");
  expect(await countOpenings(sku.skuId)).toBe(1);
  expect(await countReceipts(sku.skuId)).toBe(1);
  expect(await countIssues(sku.skuId)).toBe(1);
  expect(await countWastes(sku.skuId)).toBe(1);

  // Sổ cái ở chi tiết SKU (đi từ danh sách bằng bấm, không tải lại): bốn biến động đúng dấu.
  await (await stockRow(page, sku)).click();
  await expect(page).toHaveURL(new RegExp(`/inventory/${sku.skuId}`));
  await expect(table(page, "Lô của SKU")).toContainText("ZZ-O");
  await expect(table(page, "Lô của SKU")).toContainText("ZZ-R");
  await page.getByRole("link", { name: "Sổ cái", exact: true }).click();
  const ledger = table(page, "Sổ cái biến động");
  await expect(ledger).toContainText("+300");
  await expect(ledger).toContainText("+200");
  await expect(ledger).toContainText(/[-−–]150/);
  await expect(ledger).toContainText(/[-−–]50(\D|$)/);

  // Chứng từ: đúng bốn phiếu của SKU, mỗi loại một phiếu, trạng thái đã ghi.
  const documents = await readRaw(`/api/documents?skuId=${sku.skuId}&size=20`);
  for (const type of ["OPENING", "RECEIPT", "ISSUE", "WASTE"]) expect(documents.split(`"type":"${type}"`)).toHaveLength(2);

  // Cảnh báo: tồn 300 < tối thiểu 400 nên có LOW_STOCK cho SKU này.
  await menu(page).getByRole("link", { name: "Cảnh báo", exact: true }).click();
  await page.getByLabel("Loại").selectOption("LOW_STOCK");
  await page.getByLabel("Nhóm hàng (đúng tên)").fill((await readRaw(`/api/skus/${sku.skuId}`)).match(/"category":"([^"]+)"/)![1]!);
  await expect(table(page, "Cảnh báo")).toContainText(sku.code);
  expect(await marker()).toBe(1);
});

test("ma trận vai trò trên bốn form: giao diện và API khớp nhau", async ({ page, browser }, testInfo) => {
  // SKU không theo dõi hạn dùng: lệnh Tồn đầu tối thiểu của helper (không mã lô, không hạn) mới hợp lệ với Backend.
  const sku = await seed({ trackExpiry: false });
  const manager = await start(page, "MANAGER", "issue");
  for (const form of ["opening", "receipt", "issue", "waste"] as const) {
    await page.goto(PATHS[form].page);
    await expect(row(page)).toBeVisible();
    await expect(page.getByRole("button", { name: "Xem trước", exact: true })).toBeVisible();
  }
  expect(await openingStatusAs(manager, sku.skuId, sku.baseUnit)).toBe(201);

  const staffContext = await browser.newContext({ baseURL: testInfo.project.use.baseURL });
  const staffPage = await staffContext.newPage();
  const staff = await createAccount("STAFF");
  await signIn(staffPage, staff);
  for (const form of ["receipt", "issue", "waste"] as const) {
    await staffPage.goto(PATHS[form].page);
    await expect(row(staffPage)).toBeVisible();
  }
  await staffPage.goto(PATHS.opening.page);
  await expect(staffPage.getByRole("heading", { name: "Không có quyền truy cập" })).toBeVisible();
  await expect(menu(staffPage).getByText("Tồn đầu")).toHaveCount(0);
  expect(await openingStatusAs(staff, sku.skuId, sku.baseUnit)).toBe(403);
  await staffContext.close();
});

test("hết phiên ở Xuất kho và Hủy hàng: đăng nhập lại, nội dung còn, đúng một phiếu", async ({ page, context }) => {
  const sku = await seed();
  await receiveLot(sku.skuId, sku.baseUnit, "1000", "ZZ-S", day(30));
  const account = await start(page, "MANAGER");
  for (const form of ["issue", "waste"] as const) {
    await page.goto(PATHS[form].page);
    await expect(row(page)).toBeVisible();
    await fill(page, form, sku, { qty: "7", lot: "ZZ-S" });
    await preview(page);
    await context.clearCookies();
    await post(page);
    await relogin(page, account.password);
    await expect(row(page).getByLabel("Số lượng", { exact: true })).toHaveValue("7");
    expect(form === "issue" ? await countIssues(sku.skuId) : await countWastes(sku.skuId)).toBe(0);
    await preview(page);
    await post(page);
    await expect(page).toHaveURL(DOCUMENT_URL);
    expect(form === "issue" ? await countIssues(sku.skuId) : await countWastes(sku.skuId)).toBe(1);
  }
});

test("đăng xuất khi còn nháp hoặc lần ghi chưa rõ kết quả: cảnh báo đúng, nháp xóa, tài khoản khác không thấy", async ({ page }) => {
  const sku = await seed();
  await receiveLot(sku.skuId, sku.baseUnit, "1000", "ZZ-S", day(30));
  const account = await start(page, "MANAGER");

  // Nháp ở Xuất kho và Hủy hàng độc lập nhau.
  await page.goto(PATHS.issue.page);
  await fill(page, "issue", sku, { qty: "11" });
  await page.getByRole("button", { name: "Đăng xuất" }).click();
  const warning = page.getByRole("alertdialog");
  await expect(warning).toContainText("Còn bản nháp chưa gửi");
  await warning.getByRole("button", { name: "Hủy" }).click();
  await menu(page).getByRole("link", { name: "Hủy hàng", exact: true }).click();
  await expect(row(page).getByLabel("Số lượng", { exact: true })).toHaveValue("");
  await menu(page).getByRole("link", { name: "Xuất kho", exact: true }).click();
  await expect(row(page).getByLabel("Số lượng", { exact: true })).toHaveValue("11");

  // Lần ghi chưa rõ kết quả ở Xuất kho: cảnh báo mạnh hơn; xác nhận thì xóa hết và về đăng nhập.
  await preview(page);
  await loseNextResponse(page, "issue");
  await post(page);
  await expect(unresolved(page)).toBeVisible();
  await page.getByRole("button", { name: "Đăng xuất" }).click();
  await expect(warning).toContainText("Còn lần ghi chưa rõ kết quả");
  await warning.getByRole("button", { name: "Xóa nháp và đăng xuất" }).click();
  await expect(page).toHaveURL(/\/login$/);
  expect(await countIssues(sku.skuId)).toBe(1);

  // Cùng tab: đăng nhập lại cùng tài khoản và tài khoản khác đều không thấy nháp cũ.
  await signIn(page, account);
  await page.goto(PATHS.issue.page);
  await expect(row(page).getByLabel("Số lượng", { exact: true })).toHaveValue("");
  await expect(unresolved(page)).toHaveCount(0);
  const other = await createAccount("MANAGER");
  await page.getByRole("button", { name: "Đăng xuất" }).click();
  await signIn(page, other);
  await page.goto(PATHS.issue.page);
  await expect(row(page).getByLabel("Số lượng", { exact: true })).toHaveValue("");
  await expect(unresolved(page)).toHaveCount(0);
});

test("ba lần ghi chưa rõ kết quả song song (Nhập, Xuất, Hủy): mỗi form gửi lại đúng thân cũ, mỗi phiếu đúng một lần", async ({ page, context }) => {
  const sku = await seed();
  await receiveLot(sku.skuId, sku.baseUnit, "1000", "ZZ-S", day(30));
  const account = await createAccount("MANAGER");
  await signIn(page, account);
  const pages: Record<"receipt" | "issue" | "waste", Page> = { receipt: page, issue: await context.newPage(), waste: await context.newPage() };
  const bodies: Record<string, Record<string, string[]>> = {};
  for (const form of ["receipt", "issue", "waste"] as const) {
    const target = pages[form];
    bodies[form] = sentWrites(target);
    await target.goto(PATHS[form].page);
    await expect(row(target)).toBeVisible();
    await fill(target, form, sku, form === "receipt" ? { qty: "5", lot: "ZZ-N", expiry: day(60) } : { qty: "3", lot: form === "waste" ? "ZZ-S" : undefined });
    await preview(target);
    await loseNextResponse(target, form);
    await post(target);
    await expect(unresolved(target)).toBeVisible();
  }
  expect(await countReceipts(sku.skuId)).toBe(2); // 1 phiếu seed + 1 phiếu bị mất phản hồi
  expect(await countIssues(sku.skuId)).toBe(1);
  expect(await countWastes(sku.skuId)).toBe(1);

  await Promise.all((["receipt", "issue", "waste"] as const).map((form) => resendButton(pages[form]).click()));
  for (const form of ["receipt", "issue", "waste"] as const) await expect(pages[form]).toHaveURL(DOCUMENT_URL);
  expect(await countReceipts(sku.skuId)).toBe(2);
  expect(await countIssues(sku.skuId)).toBe(1);
  expect(await countWastes(sku.skuId)).toBe(1);
  for (const form of ["receipt", "issue", "waste"] as const) expect(new Set(bodies[form]![PATHS[form].write]).size).toBe(1);
  // Mỗi form dùng requestId riêng.
  const ids = (["receipt", "issue", "waste"] as const).map((form) => /"requestId":"([^"]+)"/.exec(bodies[form]![PATHS[form].write]![0]!)![1]);
  expect(new Set(ids).size).toBe(3);
  // ZZ-S: 1000 - 3 (xuất FEFO, hạn sớm hơn ZZ-N) - 3 (hủy) = 994; ZZ-N: 5.
  expect(await lotQuantity(sku.skuId, "ZZ-S")).toBe("994");
  expect(await lotQuantity(sku.skuId, "ZZ-N")).toBe("5");
});

test("tài khoản bị khóa hoặc đổi quyền giữa chừng: không có phiếu nào được ghi", async ({ page }) => {
  const sku = await seed();
  await receiveLot(sku.skuId, sku.baseUnit, "1000", "ZZ-S", day(30));

  // Khóa tài khoản khi đang nhập phiếu xuất (đã xem trước).
  const locked = await start(page, "MANAGER");
  await page.goto(PATHS.issue.page);
  await fill(page, "issue", sku, { qty: "5" });
  await preview(page);
  await deactivateAccount(locked.id);
  await post(page);
  await expect(page.getByRole("dialog", { name: "Phiên đăng nhập đã hết" }).or(page.getByRole("heading", { name: /Đăng nhập/ })).or(page.getByRole("alert")).first()).toBeVisible();
  await expect(page).not.toHaveURL(DOCUMENT_URL);
  expect(await countIssues(sku.skuId)).toBe(0);

  // Hạ quyền MANAGER -> STAFF khi đang nhập Tồn đầu: lần ghi bị từ chối, không có phiếu OPENING.
  await page.context().clearCookies();
  const demoted = await start(page, "MANAGER");
  await page.goto(PATHS.opening.page);
  await expect(row(page)).toBeVisible();
  await fill(page, "opening", sku, { qty: "9", lot: "ZZ-D", expiry: day(30) });
  await preview(page);
  await changeRole(demoted.id, "STAFF");
  await post(page);
  await expect(page).not.toHaveURL(DOCUMENT_URL);
  expect(await countOpenings(sku.skuId)).toBe(0);
});

test("máy tính bảng 768px: bốn trang ghi vẫn dùng được, không tràn ngang", async ({ page }) => {
  const sku = await seed();
  await receiveLot(sku.skuId, sku.baseUnit, "1000", "ZZ-S", day(30));
  const account = await createAccount("MANAGER");
  await page.setViewportSize({ width: 768, height: 1024 });
  await signIn(page, account);
  for (const form of ["receipt", "opening", "issue", "waste"] as const) {
    await page.goto(PATHS[form].page);
    await expect(row(page)).toBeVisible();
    await fill(page, form, sku, { qty: "1", lot: form === "waste" ? "ZZ-S" : undefined });
    await expect(page.getByRole("button", { name: "Xem trước", exact: true })).toBeVisible();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(1);
  }
});

