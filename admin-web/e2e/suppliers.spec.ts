import { expect, test, type Page } from "@playwright/test";
import { changeRole, createAccount, createSupplier, ownerCredentials, readSupplier, setSupplierActive, uniqueSupplierName, updateSupplier } from "./support/backend";
import { loadE2eEnv } from "./support/env";
import { signIn } from "./support/ui";

/** Đợt 4.3a: nền tảng form và Nhà cung cấp. Dữ liệu tạo qua API thật (database dùng một lần), mỗi test dùng tên riêng. */
const { webUrl } = loadE2eEnv();

const nameField = (page: Page) => page.getByLabel("Tên nhà cung cấp");
const leadField = (page: Page) => page.getByLabel("Thời gian giao (ngày)");
const supplierRequests = (page: Page) => {
  const seen: string[] = [];
  page.on("request", (request) => {
    if (new URL(request.url()).pathname.startsWith("/api/suppliers")) seen.push(`${request.method()} ${new URL(request.url()).pathname}`);
  });
  return seen;
};

test("chủ sở hữu tạo, xem, sửa, xóa thời gian giao, ngừng hoạt động và kích hoạt lại", async ({ page }) => {
  await signIn(page, ownerCredentials());
  await page.getByRole("navigation", { name: "Menu chính" }).getByRole("link", { name: "Nhà cung cấp" }).click();
  await expect(page.getByRole("heading", { name: "Nhà cung cấp" })).toBeVisible();

  const name = uniqueSupplierName();
  await page.getByRole("link", { name: "Thêm nhà cung cấp" }).click();
  await nameField(page).fill(`  ${name}  `);
  await leadField(page).fill("4");
  await page.getByRole("button", { name: "Lưu" }).click();

  await expect(page.getByRole("heading", { name })).toBeVisible();
  await expect(page.getByText("Đã tạo.")).toBeVisible();
  await expect(page).toHaveURL(/\/suppliers\/\d+$/);
  await expect(page.getByRole("definition").filter({ hasText: "4 ngày" })).toBeVisible();

  // Sửa tên.
  await page.getByRole("link", { name: "Sửa" }).click();
  await expect(leadField(page)).toHaveValue("4");
  const renamed = `${name} đã sửa`;
  await nameField(page).fill(renamed);
  await page.getByRole("button", { name: "Lưu" }).click();
  await expect(page.getByRole("heading", { name: renamed })).toBeVisible();
  await expect(page.getByText("Đã lưu thay đổi.")).toBeVisible();

  // Để trống thời gian giao là xóa giá trị: có xác nhận.
  await page.getByRole("link", { name: "Sửa" }).click();
  await leadField(page).fill("");
  await page.getByRole("button", { name: "Lưu" }).click();
  await expect(page.getByRole("alertdialog")).toContainText("xóa thời gian giao hiện có (4 ngày)");
  await page.getByRole("button", { name: "Xóa và lưu" }).click();
  await expect(page.getByText("Đã lưu thay đổi.")).toBeVisible();
  await expect(page.getByRole("definition").filter({ hasText: /^—$/ })).toBeVisible();

  // Ngừng hoạt động rồi kích hoạt lại.
  await page.getByRole("button", { name: "Ngừng hoạt động" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Ngừng hoạt động" }).click();
  await expect(page.getByText("Đã ngừng hoạt động nhà cung cấp.")).toBeVisible();
  await page.getByRole("button", { name: "Kích hoạt lại" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Kích hoạt lại" }).click();
  await expect(page.getByText("Đã kích hoạt lại nhà cung cấp.")).toBeVisible();
});

test("danh sách: tìm theo tên, lọc trạng thái, bộ lọc nằm trên URL", async ({ page }) => {
  const active = await createSupplier(uniqueSupplierName("Lọc A"), 2);
  const inactive = await createSupplier(uniqueSupplierName("Lọc B"));
  await setSupplierActive(inactive.id, false);
  await signIn(page, ownerCredentials());
  await page.goto(`/suppliers?q=${encodeURIComponent("Lọc ")}`);
  await expect(page.getByRole("cell", { name: active.name })).toBeVisible();
  await expect(page.getByRole("cell", { name: inactive.name })).toBeVisible();

  await page.getByLabel("Trạng thái", { exact: true }).selectOption("false");
  await expect(page).toHaveURL(/active=false/);
  await expect(page.getByRole("cell", { name: inactive.name })).toBeVisible();
  await expect(page.getByRole("cell", { name: active.name })).toHaveCount(0);

  await page.getByRole("button", { name: "Xóa lọc" }).click();
  // Chờ URL xóa hết bộ lọc rồi mới gõ: gõ ngay khi URL chưa cập nhật sẽ ghi lại bộ lọc cũ.
  await expect(page).not.toHaveURL(/active=/);
  await page.getByLabel("Tìm theo tên").fill(active.name);
  await expect(page).toHaveURL(/q=/);
  await expect(page.getByRole("cell", { name: active.name })).toBeVisible();
  await expect(page.getByRole("cell", { name: inactive.name })).toHaveCount(0);

  await page.getByRole("cell", { name: active.name }).click();
  await expect(page.getByRole("heading", { name: active.name })).toBeVisible();
});

test("tên trùng: lỗi ở ô tên, nội dung giữ nguyên", async ({ page }) => {
  const existing = await createSupplier(uniqueSupplierName("Trùng"));
  await signIn(page, ownerCredentials());
  await page.goto("/suppliers/new");
  await nameField(page).fill(existing.name);
  await leadField(page).fill("5");
  await page.getByRole("button", { name: "Lưu" }).click();
  await expect(page.getByText(/Tên này đã được dùng/)).toBeVisible();
  await expect(nameField(page)).toHaveValue(existing.name);
  await expect(leadField(page)).toHaveValue("5");
  await expect(page).toHaveURL(/\/suppliers\/new$/);
});

test("kiểm tra ở trình duyệt: không gửi request khi tên rỗng hay thời gian giao sai", async ({ page }) => {
  await signIn(page, ownerCredentials());
  await page.goto("/suppliers/new");
  const seen = supplierRequests(page);
  await page.getByRole("button", { name: "Lưu" }).click();
  await expect(page.getByText("Nhập tên nhà cung cấp")).toBeVisible();
  await nameField(page).fill("A");
  await leadField(page).fill("1,5");
  await page.getByRole("button", { name: "Lưu" }).click();
  await expect(page.getByText(/Chỉ nhập chữ số/)).toBeVisible();
  expect(seen.filter((entry) => entry.startsWith("POST"))).toHaveLength(0);
});

test("bấm Lưu hai lần liên tiếp chỉ gửi một request", async ({ page }) => {
  await signIn(page, ownerCredentials());
  await page.goto("/suppliers/new");
  const seen = supplierRequests(page);
  await nameField(page).fill(uniqueSupplierName("Bấm đúp"));
  await page.getByRole("button", { name: "Lưu" }).dblclick();
  await expect(page).toHaveURL(/\/suppliers\/\d+/);
  expect(seen.filter((entry) => entry === "POST /api/suppliers")).toHaveLength(1);
});

test("mất phản hồi sau khi Backend đã ghi: chưa rõ kết quả, phải kiểm tra, không tự gửi lại", async ({ page }) => {
  await signIn(page, ownerCredentials());
  await page.goto("/suppliers/new");
  const posts: string[] = [];
  await page.route(
    (url) => url.pathname === "/api/suppliers",
    async (route) => {
      if (route.request().method() !== "POST") return route.continue();
      posts.push("POST");
      await route.fetch(); // Backend đã ghi...
      await route.abort("failed"); // ...nhưng trình duyệt không nhận được phản hồi.
    },
  );
  const name = uniqueSupplierName("Mất phản hồi");
  await nameField(page).fill(name);
  await page.getByRole("button", { name: "Lưu" }).click();

  await expect(page.getByText("Chưa biết thao tác đã được thực hiện hay chưa")).toBeVisible();
  await expect(nameField(page)).toBeDisabled();
  await expect(page.getByRole("button", { name: "Gửi lại" })).toBeDisabled();
  await page.getByRole("button", { name: "Kiểm tra" }).click();
  await expect(page.getByText(/Chưa thể kết luận đó là lần gửi trước của bạn hay do người khác tạo/)).toBeVisible();
  await expect(page.getByRole("link", { name: "Mở bản ghi" })).toBeVisible();
  expect(posts).toHaveLength(1);
});

test("rời form đang nhập dở: hỏi trước; nháp được khôi phục khi quay lại", async ({ page }) => {
  await signIn(page, ownerCredentials());
  await page.goto("/suppliers/new");
  const name = uniqueSupplierName("Nháp");
  await nameField(page).fill(name);

  await page.getByRole("navigation", { name: "Menu chính" }).getByRole("link", { name: "Tồn kho" }).click();
  await expect(page.getByRole("alertdialog")).toContainText("Nội dung đã nhập nhưng chưa lưu sẽ mất");
  await page.getByRole("button", { name: "Ở lại" }).click();
  await expect(page).toHaveURL(/\/suppliers\/new$/);
  await expect(nameField(page)).toHaveValue(name);

  await page.getByRole("button", { name: "Hủy" }).click();
  await page.getByRole("button", { name: "Rời đi" }).click();
  await expect(page).toHaveURL(/\/suppliers$/);

  await page.getByRole("link", { name: "Thêm nhà cung cấp" }).click();
  await expect(page.getByText(/Đã khôi phục bản nháp/)).toBeVisible();
  await expect(nameField(page)).toHaveValue(name);
  await page.getByRole("button", { name: "Bỏ nháp" }).click();
  await expect(nameField(page)).toHaveValue("");
});

test("người khác sửa trong lúc đang sửa: hiện cả hai giá trị, ghi đè sau khi đọc lại", async ({ page }) => {
  const supplier = await createSupplier(uniqueSupplierName("Đồng thời"), 2);
  await signIn(page, ownerCredentials());
  await page.goto(`/suppliers/${supplier.id}/edit`);
  await expect(nameField(page)).toHaveValue(supplier.name);

  const theirs = `${supplier.name} (người khác)`;
  await updateSupplier(supplier.id, { name: theirs, leadTimeDays: 9 });

  const mine = `${supplier.name} (của tôi)`;
  await nameField(page).fill(mine);
  await page.getByRole("button", { name: "Lưu" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("Dữ liệu đã được thay đổi");
  await expect(dialog).toContainText(mine);
  await expect(dialog).toContainText(theirs);
  expect((await readSupplier(supplier.id)).name).toBe(theirs); // chưa gửi PUT

  await dialog.getByRole("button", { name: "Ghi đè bằng nội dung của tôi" }).click();
  await expect(page.getByRole("heading", { name: mine })).toBeVisible();
  expect((await readSupplier(supplier.id)).name).toBe(mine);
});

test("quản lý tạo được nhà cung cấp", async ({ page }) => {
  await signIn(page, await createAccount("MANAGER"));
  await page.goto("/suppliers/new");
  const name = uniqueSupplierName("Quản lý");
  await nameField(page).fill(name);
  await page.getByRole("button", { name: "Lưu" }).click();
  await expect(page.getByRole("heading", { name })).toBeVisible();
});

test("nhân viên chỉ đọc: thấy menu, không có nút ghi, URL ghi không gọi API, gọi ghi qua BFF bị 403", async ({ page }) => {
  const existing = await createSupplier(uniqueSupplierName("Chỉ đọc"));
  await signIn(page, await createAccount("STAFF"));
  await expect(page.getByRole("navigation", { name: "Menu chính" }).getByRole("link", { name: "Nhà cung cấp" })).toBeVisible();

  await page.goto(`/suppliers?q=${encodeURIComponent(existing.name)}`);
  await expect(page.getByRole("cell", { name: existing.name })).toBeVisible();
  await expect(page.getByRole("link", { name: "Thêm nhà cung cấp" })).toHaveCount(0);
  await page.goto(`/suppliers/${existing.id}`);
  await expect(page.getByRole("heading", { name: existing.name })).toBeVisible();
  await expect(page.getByRole("link", { name: "Sửa" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Ngừng hoạt động" })).toHaveCount(0);

  const seen = supplierRequests(page);
  await page.goto("/suppliers/new");
  await expect(page.getByText("Không có quyền truy cập")).toBeVisible();
  await page.goto(`/suppliers/${existing.id}/edit`);
  await expect(page.getByText("Không có quyền truy cập")).toBeVisible();
  expect(seen).toEqual([]);

  const me = (await (await page.request.get("/api/auth/me")).json()) as { id: number };
  const denied = await page.request.post("/api/suppliers", {
    headers: { Origin: webUrl, "X-SI-User": String(me.id) },
    data: { name: uniqueSupplierName("Lén"), leadTimeDays: null },
  });
  expect(denied.status()).toBe(403);
  expect(((await denied.json()) as { code: string }).code).toBe("FORBIDDEN");
  const put = await page.request.put(`/api/suppliers/${existing.id}`, {
    headers: { Origin: webUrl, "X-SI-User": String(me.id) },
    data: { name: "Đổi lén", leadTimeDays: null },
  });
  expect(put.status()).toBe(403);
  expect((await readSupplier(existing.id)).name).toBe(existing.name);
});

test("bị hạ từ quản lý xuống nhân viên khi đang mở form: lần lưu bị 403, trang chuyển sang không có quyền", async ({ page }) => {
  const account = await createAccount("MANAGER");
  await signIn(page, account);
  await page.goto("/suppliers/new");
  await nameField(page).fill(uniqueSupplierName("Hạ quyền"));

  await changeRole(account.id, "STAFF");
  await page.getByRole("button", { name: "Lưu" }).click();
  await expect(page.getByText("Không có quyền truy cập")).toBeVisible();
  await expect(page.getByRole("link", { name: "Thêm nhà cung cấp" })).toHaveCount(0);
});
