import { expect, test, type Page } from "@playwright/test";
import {
  addSkuUnit,
  addSkuUnitRaw,
  changeRole,
  createAccount,
  createOwnerAccount,
  createSku,
  createSupplier,
  ownerCredentials,
  randomPassword,
  randomUsername,
  readSku,
  setSupplierActive,
  uniqueSkuCode,
  uniqueSupplierName,
  type Account,
} from "./support/backend";
import { loadE2eEnv } from "./support/env";
import { signIn } from "./support/ui";

/**
 * Mã SKU của file này mang tiền tố `ZZ-` để xếp cuối danh sách (Backend sắp theo mã, trang 20 dòng): test khác
 * mở `/skus` không lọc vẫn thấy SKU của mình ở trang đầu.
 * Đợt 4.3e: tích hợp xuyên các đợt 4.3a-4.3d (B12, hành trình danh mục, ma trận vai trò, nháp giữa các tài khoản).
 * Dữ liệu tạo qua API thật (database dùng một lần). Không đụng OWNER khởi tạo: test cần OWNER dùng `createOwnerAccount()`.
 */
const { webUrl } = loadE2eEnv();

const menu = (page: Page) => page.getByRole("navigation", { name: "Menu chính" });
const headers = (userId: number) => ({ Origin: webUrl, "X-SI-User": String(userId) });
const searchBox = (page: Page) => page.getByLabel("Tìm theo mã hoặc tên");

test("B12: Xóa lọc rồi nhập ngay giá trị mới thì chỉ còn bộ lọc mới (bộ lọc cũ không sống lại)", async ({ page }) => {
  const supplier = await createSupplier(uniqueSupplierName("NCC B12"));
  const mine = await createSku({ code: uniqueSkuCode("ZZ-BA"), name: "Của NCC B12", supplierId: supplier.id });
  const other = await createSku({ code: uniqueSkuCode("ZZ-BB"), name: "Không thuộc NCC" });
  await signIn(page, ownerCredentials());
  await page.goto(`/skus?supplierId=${supplier.id}&q=${encodeURIComponent(mine.code)}`);
  await expect(page.getByRole("cell", { name: mine.code })).toBeVisible();

  await page.getByRole("button", { name: "Xóa lọc" }).click();
  // Không chờ URL: gõ ngay, đúng thao tác gây B12.
  await searchBox(page).fill(other.code);
  await expect(page).toHaveURL(new RegExp(`q=${other.code}`));
  await expect(page).not.toHaveURL(/supplierId=/);
  await expect(page.getByRole("cell", { name: other.code })).toBeVisible();
  await expect(page.getByRole("cell", { name: mine.code })).toHaveCount(0);
  await expect(searchBox(page)).toHaveValue(other.code);
});

test("B12: gõ liên tục có độ trễ vẫn giữ trọn giá trị cuối trong ô và trên URL", async ({ page }) => {
  const sku = await createSku({ code: uniqueSkuCode("ZZ-LT"), name: "Gõ liên tục" });
  await signIn(page, ownerCredentials());
  await page.goto("/skus");
  const box = searchBox(page);
  await box.click();
  for (const char of sku.code) {
    await page.keyboard.type(char);
    await page.waitForTimeout(120); // chậm hơn tốc độ máy, nhanh hơn độ trễ 300 ms: lúc gửi, lúc chưa
  }
  await expect(page).toHaveURL(new RegExp(`q=${sku.code}`));
  await page.waitForTimeout(700); // để mọi tiếng vọng của URL về hết
  await expect(box).toHaveValue(sku.code);
  await expect(page.getByRole("cell", { name: sku.code })).toBeVisible();
});

test("hành trình: nhà cung cấp -> SKU -> đơn vị -> tồn kho; ngừng nhà cung cấp vẫn giữ liên kết SKU", async ({ page }) => {
  const supplier = await createSupplier(uniqueSupplierName("NCC hành trình"), 4);
  const code = uniqueSkuCode("ZZ-HT");
  await signIn(page, ownerCredentials());
  await page.goto("/skus/new");
  await page.getByLabel("Mã SKU", { exact: true }).fill(code);
  await page.getByLabel("Tên SKU", { exact: true }).fill("SKU hành trình");
  await page.getByLabel("Đơn vị gốc", { exact: true }).selectOption("ml");
  await page.getByLabel("Theo dõi hạn dùng", { exact: true }).selectOption("no");
  await page.getByLabel("Nhà cung cấp", { exact: true }).selectOption({ label: supplier.name });
  await page.getByRole("button", { name: "Lưu" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Tạo SKU" }).click();
  await expect(page).toHaveURL(/\/skus\/\d+/);
  const id = Number(new URL(page.url()).pathname.split("/").pop());
  expect((await readSku(id)).supplierId).toBe(supplier.id);

  await addSkuUnit(id, "két", 24);
  await page.reload();
  await expect(page.getByText("1 két = 24 ml")).toBeVisible();
  await expect(page.getByText(supplier.name).first()).toBeVisible();
  await page.goto(`/inventory/${id}`);
  await expect(page.getByRole("heading", { name: new RegExp(code) })).toBeVisible();
  await expect(page.getByText(/két/).first()).toBeVisible();

  await setSupplierActive(supplier.id, false);
  await page.goto(`/skus/${id}`);
  await expect(page.getByText(supplier.name).first()).toBeVisible();
  expect((await readSku(id)).supplierId).toBe(supplier.id);
});

test("hệ số lớn 9007199254740993 hiển thị nguyên chữ số ở chi tiết SKU và tồn kho", async ({ page }) => {
  const sku = await createSku({ code: uniqueSkuCode("ZZ-LN"), name: "Hệ số rất lớn", minStock: 1234567 });
  await addSkuUnitRaw(sku.id, "siêu", "9007199254740993");
  await signIn(page, ownerCredentials());
  await page.goto(`/skus/${sku.id}`);
  await expect(page.getByText("1 siêu = 9.007.199.254.740.993 ml")).toBeVisible();
  await expect(page.getByText("1.234.567", { exact: false }).first()).toBeVisible();
  await page.goto(`/skus/${sku.id}/edit`);
  await expect(page.getByLabel("Tồn tối thiểu", { exact: false }).first()).toHaveValue(/^1\.?234\.?567$|^1234567$/);
  // W1 (docs/52): trang tồn kho cũng phải hiển thị nguyên chữ số, không làm tròn thành ...992.
  await page.goto(`/inventory/${sku.id}`);
  await expect(page.getByText("1 siêu = 9.007.199.254.740.993 ml")).toBeVisible();
});

type Probe = { label: string; method: "post" | "put" | "get"; path: (target: number) => string; data?: () => unknown };
const FORBIDDEN_FOR_STAFF: Probe[] = [
  { label: "tạo SKU", method: "post", path: () => "/api/skus", data: () => ({ code: uniqueSkuCode("ZZ-X"), name: "Lén", baseUnit: "ml", trackExpiry: false, minStock: 0 }) },
  { label: "tạo nhà cung cấp", method: "post", path: () => "/api/suppliers", data: () => ({ name: uniqueSupplierName("Lén"), leadTimeDays: null }) },
];
const FORBIDDEN_FOR_NON_OWNER: Probe[] = [
  { label: "xem người dùng", method: "get", path: () => "/api/users" },
  { label: "tạo người dùng", method: "post", path: () => "/api/users", data: () => ({ username: randomUsername("len"), fullName: "Lén", role: "STAFF", password: randomPassword() }) },
  { label: "đổi vai trò", method: "put", path: (target) => `/api/users/${target}/role`, data: () => ({ role: "OWNER" }) },
];

async function send(page: Page, account: Account, probe: Probe, target: number) {
  const options = { headers: headers(account.id), data: probe.data?.() };
  const url = probe.path(target);
  return probe.method === "get" ? page.request.get(url) : probe.method === "post" ? page.request.post(url, options) : page.request.put(url, options);
}

test("ma trận vai trò - nhân viên: chỉ đọc; trang quản lý bị chặn; ghi trực tiếp qua BFF bị Backend từ chối", async ({ page }) => {
  const staff = await createAccount("STAFF");
  const target = await createAccount("STAFF");
  await signIn(page, staff);
  for (const label of ["Người dùng", "Nhật ký", "Gợi ý nhập", "Tồn đầu"]) await expect(menu(page).getByRole("listitem").filter({ hasText: label })).toHaveCount(0);
  for (const path of ["/users", "/skus/new", "/suppliers/new"]) {
    await page.goto(path);
    await expect(page.getByText("Không có quyền truy cập")).toBeVisible();
  }
  for (const probe of [...FORBIDDEN_FOR_STAFF, ...FORBIDDEN_FOR_NON_OWNER]) {
    expect((await send(page, staff, probe, target.id)).status(), probe.label).toBe(403);
  }
});

test("ma trận vai trò - quản lý: ghi danh mục được, quản lý người dùng thì không (UI lẫn BFF)", async ({ page }) => {
  const manager = await createAccount("MANAGER");
  const target = await createAccount("STAFF");
  await signIn(page, manager);
  await expect(menu(page).getByRole("listitem").filter({ hasText: "Người dùng" })).toHaveCount(0);
  await page.goto("/users");
  await expect(page.getByText("Không có quyền truy cập")).toBeVisible();
  await page.goto("/skus");
  await expect(page.getByRole("link", { name: "Thêm SKU" })).toBeVisible();
  await page.goto("/suppliers");
  await expect(page.getByRole("link", { name: "Thêm nhà cung cấp" })).toBeVisible();
  for (const probe of FORBIDDEN_FOR_NON_OWNER) expect((await send(page, manager, probe, target.id)).status(), probe.label).toBe(403);
  const created = await send(page, manager, FORBIDDEN_FOR_STAFF[1]!, target.id);
  expect(created.ok(), "quản lý tạo nhà cung cấp").toBe(true);
});

test("ma trận vai trò - chủ sở hữu: thấy mọi mục, quản lý người dùng được", async ({ page }) => {
  const owner = await createOwnerAccount(); // không dùng OWNER khởi tạo của môi trường
  const target = await createAccount("STAFF");
  await signIn(page, owner);
  for (const label of ["Người dùng", "Nhật ký", "Gợi ý nhập", "Tồn đầu"]) await expect(menu(page).getByRole("listitem").filter({ hasText: label })).toHaveCount(1);
  await page.goto("/users");
  await expect(page.getByRole("link", { name: "Thêm người dùng" })).toBeVisible();
  for (const probe of [...FORBIDDEN_FOR_STAFF, FORBIDDEN_FOR_NON_OWNER[0]!]) {
    expect((await send(page, owner, probe, target.id)).ok(), probe.label).toBe(true);
  }
});

test("giá nhập chỉ có ở quản lý trở lên: bị hạ xuống nhân viên thì cột biến mất sau khi tải lại", async ({ page }) => {
  const manager = await createAccount("MANAGER");
  const sku = await createSku({ code: uniqueSkuCode("ZZ-GN"), name: "Giá nhập", trackExpiry: false });
  await signIn(page, manager);
  await page.goto(`/inventory/${sku.id}`);
  await expect(page.getByRole("heading", { name: new RegExp(sku.code) })).toBeVisible();
  await changeRole(manager.id, "STAFF");
  await page.reload();
  await expect(page.getByRole("columnheader", { name: "Giá nhập / ĐVT" })).toHaveCount(0);
  const me = (await (await page.request.get("/api/auth/me")).json()) as { role: string };
  expect(me.role).toBe("STAFF");
});

test("bản nháp không lọt giữa các tài khoản trong cùng một tab: đăng xuất hỏi và xóa nháp", async ({ page }) => {
  const other = await createAccount("MANAGER");
  const name = uniqueSupplierName("Nháp riêng");
  await signIn(page, ownerCredentials());
  await page.goto("/suppliers/new");
  await page.getByLabel("Tên nhà cung cấp").fill(name);
  await page.waitForFunction(() => Object.keys(sessionStorage).length > 0);

  await page.getByRole("button", { name: "Đăng xuất" }).click();
  const confirm = page.getByRole("alertdialog");
  await expect(confirm).toContainText("Còn bản nháp chưa gửi");
  await confirm.getByRole("button", { name: "Xóa nháp và đăng xuất" }).click();
  await expect(page).toHaveURL(/\/login/);
  expect(await page.evaluate(() => Object.keys(sessionStorage).length)).toBe(0);

  await signIn(page, other);
  await page.goto("/suppliers/new");
  await expect(page.getByLabel("Tên nhà cung cấp")).toHaveValue("");
  await expect(page.getByText(/Đã khôi phục bản nháp/)).toHaveCount(0);
});
