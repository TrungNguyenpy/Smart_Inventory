import { expect, test, type Page } from "@playwright/test";
import { changeRole, createAccount, createSku, createSupplier, ownerCredentials, readSku, setSupplierActive, uniqueSkuCode, uniqueSupplierName, updateSku } from "./support/backend";
import { loadE2eEnv } from "./support/env";
import { signIn } from "./support/ui";

/** Đợt 4.3b: danh mục SKU. Dữ liệu tạo qua API thật (database dùng một lần), mỗi test dùng mã riêng. */
loadE2eEnv();

const codeField = (page: Page) => page.getByLabel("Mã SKU", { exact: true });
const nameField = (page: Page) => page.getByLabel("Tên SKU", { exact: true });
const skuPosts = (page: Page) => {
  const seen: string[] = [];
  page.on("request", (request) => {
    const path = new URL(request.url()).pathname;
    if (request.method() !== "GET" && path.startsWith("/api/skus")) seen.push(`${request.method()} ${path}`);
  });
  return seen;
};

test("chủ sở hữu tạo SKU: mã tự viết hoa, hộp xác nhận ba giá trị bất biến, rồi xem chi tiết", async ({ page }) => {
  const code = uniqueSkuCode("TAO");
  await signIn(page, ownerCredentials());
  await page.getByRole("navigation", { name: "Menu chính" }).getByRole("link", { name: "SKU" }).click();
  await expect(page.getByRole("heading", { name: "SKU" })).toBeVisible();
  await page.getByRole("link", { name: "Thêm SKU" }).click();

  // Không chọn sẵn đơn vị gốc và theo dõi hạn dùng.
  await expect(page.getByLabel("Đơn vị gốc", { exact: true })).toHaveValue("");
  await expect(page.getByLabel("Theo dõi hạn dùng", { exact: true })).toHaveValue("");

  await codeField(page).fill(code.toLowerCase());
  await expect(codeField(page)).toHaveValue(code);
  await nameField(page).fill("Sữa thử tạo");
  await page.getByLabel("Đơn vị gốc", { exact: true }).selectOption("ml");
  await page.getByLabel("Theo dõi hạn dùng", { exact: true }).selectOption("yes");
  await page.getByRole("button", { name: "Lưu" }).click();

  const dialog = page.getByRole("alertdialog");
  await expect(dialog).toContainText(`Mã ${code}, đơn vị gốc ml, có theo dõi hạn dùng`);
  await dialog.getByRole("button", { name: "Tạo SKU" }).click();

  await expect(page).toHaveURL(/\/skus\/\d+/);
  await expect(page.getByRole("heading", { name: `${code} · Sữa thử tạo` })).toBeVisible();
  const id = Number(new URL(page.url()).pathname.split("/").pop());
  const saved = await readSku(id);
  expect(saved).toMatchObject({ code, baseUnit: "ml", trackExpiry: true, minStock: 0, reviewDays: 7, safetyDays: 2, expiryWarnDays: 7 });
});

test("mã trùng: lỗi ở ô mã, nội dung giữ nguyên, không có SKU thứ hai", async ({ page }) => {
  const existing = await createSku({ code: uniqueSkuCode("TRUNG"), name: "Đã có" });
  await signIn(page, ownerCredentials());
  await page.goto("/skus/new");
  await codeField(page).fill(existing.code);
  await nameField(page).fill("Tên mới");
  await page.getByLabel("Đơn vị gốc", { exact: true }).selectOption("g");
  await page.getByLabel("Theo dõi hạn dùng", { exact: true }).selectOption("no");
  await page.getByRole("button", { name: "Lưu" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Tạo SKU" }).click();
  await expect(page.getByText(/Mã này đã được dùng.*chưa thể kết luận đó là bản ghi của bạn/)).toBeVisible();
  await expect(nameField(page)).toHaveValue("Tên mới");
  await expect(page).toHaveURL(/\/skus\/new$/);
});

test("kiểm tra ở trình duyệt: không gửi request ghi khi còn lỗi", async ({ page }) => {
  await signIn(page, ownerCredentials());
  await page.goto("/skus/new");
  const seen = skuPosts(page);
  await page.getByRole("button", { name: "Lưu" }).click();
  await expect(page.getByText("Nhập mã SKU")).toBeVisible();
  await expect(page.getByText("Chọn đơn vị gốc", { exact: true }).last()).toBeVisible();
  await expect(page.getByRole("alertdialog")).toHaveCount(0);
  expect(seen).toHaveLength(0);
});

test("sửa SKU gửi PUT đủ trường: không mất trường tùy chọn và liên kết nhà cung cấp", async ({ page }) => {
  const supplier = await createSupplier(uniqueSupplierName("NCC SKU"), 3);
  const sku = await createSku({
    code: uniqueSkuCode("SUA"),
    name: "Sữa đầy đủ",
    category: "Sữa thử",
    minStock: 1000,
    supplierId: supplier.id,
    leadTimeDays: 2,
    shelfLifeDays: 10,
    manualDailyUsage: 12.5,
    orderPackQty: 12000,
    moqQty: 24000,
  });
  await signIn(page, ownerCredentials());
  await page.goto(`/skus/${sku.id}/edit`);
  await expect(nameField(page)).toHaveValue("Sữa đầy đủ");
  await expect(page.getByLabel(/^Mức tiêu thụ thủ công/)).toHaveValue("12,5");
  await nameField(page).fill("Sữa đã đổi tên");
  await page.getByRole("button", { name: "Lưu" }).click();
  await expect(page.getByRole("heading", { name: `${sku.code} · Sữa đã đổi tên` })).toBeVisible();

  const after = await readSku(sku.id);
  expect(after).toMatchObject({
    name: "Sữa đã đổi tên",
    category: "Sữa thử",
    minStock: 1000,
    supplierId: supplier.id,
    leadTimeDays: 2,
    shelfLifeDays: 10,
    manualDailyUsage: 12.5,
    orderPackQty: 12000,
    moqQty: 24000,
    code: sku.code,
    baseUnit: "ml",
    trackExpiry: true,
  });
});

test("xóa trường tùy chọn: phải xác nhận, Hủy thì không đổi gì", async ({ page }) => {
  const sku = await createSku({ code: uniqueSkuCode("XOA"), name: "Có quy cách", orderPackQty: 6000 });
  await signIn(page, ownerCredentials());
  await page.goto(`/skus/${sku.id}/edit`);
  await page.getByLabel(/^Quy cách đặt hàng/).fill("");
  await page.getByRole("button", { name: "Lưu" }).click();
  const dialog = page.getByRole("alertdialog");
  await expect(dialog).toContainText("Quy cách đặt hàng (6000)");
  await dialog.getByRole("button", { name: "Hủy" }).click();
  expect((await readSku(sku.id)).orderPackQty).toBe(6000);

  await page.getByRole("button", { name: "Lưu" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Xóa và lưu" }).click();
  await expect(page.getByRole("heading", { name: `${sku.code} · Có quy cách` })).toBeVisible();
  expect((await readSku(sku.id)).orderPackQty).toBeNull();
});

test("người khác sửa trong lúc đang sửa: hiện cả hai giá trị, ghi đè sau khi đọc lại", async ({ page }) => {
  const sku = await createSku({ code: uniqueSkuCode("DT"), name: "Gốc" });
  await signIn(page, ownerCredentials());
  await page.goto(`/skus/${sku.id}/edit`);
  await expect(nameField(page)).toHaveValue("Gốc");
  await updateSku(sku.id, { name: "Của người khác", minStock: 5000 });

  await nameField(page).fill("Của tôi");
  await page.getByRole("button", { name: "Lưu" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("Dữ liệu đã được thay đổi");
  await expect(dialog).toContainText("Của tôi");
  await expect(dialog).toContainText("Của người khác");
  await expect(dialog).toContainText("Tồn tối thiểu");
  expect((await readSku(sku.id)).name).toBe("Của người khác"); // chưa gửi PUT

  await dialog.getByRole("button", { name: "Ghi đè bằng nội dung của tôi" }).click();
  await expect(page.getByRole("heading", { name: `${sku.code} · Của tôi` })).toBeVisible();
  const after = await readSku(sku.id);
  expect(after.name).toBe("Của tôi");
  // Ghi đè là PUT đủ 12 trường theo nội dung form của tôi; hộp xung đột đã liệt kê cả "Tồn tối thiểu" khác nhau.
  expect(after.minStock).toBe(0);
});

test("nhà cung cấp đã ngừng: SKU giữ được liên kết khi lưu, nhưng không chọn mới được", async ({ page }) => {
  const kept = await createSupplier(uniqueSupplierName("NCC giữ"));
  const other = await createSupplier(uniqueSupplierName("NCC khóa khác"));
  const sku = await createSku({ code: uniqueSkuCode("KHOA"), name: "Giữ NCC", supplierId: kept.id });
  await setSupplierActive(kept.id, false);
  await setSupplierActive(other.id, false);
  await signIn(page, ownerCredentials());
  await page.goto(`/skus/${sku.id}/edit`);
  const select = page.getByLabel("Nhà cung cấp", { exact: true });
  await expect(select).toHaveValue(String(kept.id));
  await expect(select.locator("option", { hasText: `${kept.name} (ngừng hoạt động)` })).toHaveCount(1);
  await expect(select.locator("option", { hasText: other.name })).toHaveCount(0);
  await nameField(page).fill("Giữ NCC đã đổi");
  await page.getByRole("button", { name: "Lưu" }).click();
  await expect(page.getByRole("heading", { name: `${sku.code} · Giữ NCC đã đổi` })).toBeVisible();
  expect((await readSku(sku.id)).supplierId).toBe(kept.id);
});

test("từ nhà cung cấp mở danh sách SKU của họ; bộ lọc nằm trên URL", async ({ page }) => {
  const supplier = await createSupplier(uniqueSupplierName("NCC lọc"));
  const mine = await createSku({ code: uniqueSkuCode("LOC"), name: "Của NCC", supplierId: supplier.id });
  const others = await createSku({ code: uniqueSkuCode("LOC"), name: "Của người khác" });
  await signIn(page, ownerCredentials());
  await page.goto(`/suppliers/${supplier.id}`);
  await page.getByRole("link", { name: "SKU của nhà cung cấp này" }).click();
  await expect(page).toHaveURL(new RegExp(`/skus\\?supplierId=${supplier.id}`));
  await expect(page.getByRole("cell", { name: mine.code })).toBeVisible();
  await expect(page.getByRole("cell", { name: others.code })).toHaveCount(0);

  await page.getByRole("button", { name: "Xóa lọc" }).click();
  // Chờ URL xóa hết bộ lọc rồi mới thao tác tiếp (xem docs/45 B12).
  await expect(page).not.toHaveURL(/supplierId=/);
  await page.getByLabel("Tìm theo mã hoặc tên").fill(others.code);
  await expect(page).toHaveURL(/q=/);
  await expect(page.getByRole("cell", { name: others.code })).toBeVisible();
  await expect(page.getByRole("cell", { name: mine.code })).toHaveCount(0);
});

test("ngừng dùng và kích hoạt lại SKU; chi tiết có liên kết tồn kho, chứng từ, cảnh báo", async ({ page }) => {
  const sku = await createSku({ code: uniqueSkuCode("TOG"), name: "Bật tắt" });
  await signIn(page, ownerCredentials());
  await page.goto(`/skus/${sku.id}`);
  await expect(page.locator(`a[href="/inventory/${sku.id}"]`).first()).toBeVisible();
  await expect(page.locator(`a[href="/documents?skuId=${sku.id}"]`).first()).toBeVisible();
  await expect(page.locator(`a[href="/alerts?skuId=${sku.id}"]`).first()).toBeVisible();

  await page.getByRole("button", { name: "Ngừng dùng" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Ngừng dùng" }).click();
  await expect(page.getByText("Đã ngừng dùng SKU.")).toBeVisible();
  expect((await readSku(sku.id)).active).toBe(false);

  await page.getByRole("button", { name: "Kích hoạt lại" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Kích hoạt lại" }).click();
  await expect(page.getByRole("button", { name: "Ngừng dùng" })).toBeVisible();
  expect((await readSku(sku.id)).active).toBe(true);
});

test("quản lý tạo và sửa được SKU (quyền ghi)", async ({ page }) => {
  const code = uniqueSkuCode("QL");
  await signIn(page, await createAccount("MANAGER"));
  await page.goto("/skus/new");
  await codeField(page).fill(code);
  await nameField(page).fill("Quản lý tạo");
  await page.getByLabel("Đơn vị gốc", { exact: true }).selectOption("piece");
  await page.getByLabel("Theo dõi hạn dùng", { exact: true }).selectOption("no");
  await page.getByRole("button", { name: "Lưu" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Tạo SKU" }).click();
  await expect(page.getByRole("heading", { name: `${code} · Quản lý tạo` })).toBeVisible();

  await page.getByRole("link", { name: "Sửa" }).click();
  await nameField(page).fill("Quản lý đã sửa");
  await page.getByRole("button", { name: "Lưu" }).click();
  await expect(page.getByRole("heading", { name: `${code} · Quản lý đã sửa` })).toBeVisible();
});

test("nhân viên chỉ đọc: không có nút ghi, vào thẳng URL ghi bị chặn", async ({ page }) => {
  const sku = await createSku({ code: uniqueSkuCode("NV"), name: "Chỉ đọc" });
  await signIn(page, await createAccount("STAFF"));
  await page.goto("/skus");
  await expect(page.getByRole("cell", { name: sku.code })).toBeVisible();
  await expect(page.getByRole("link", { name: "Thêm SKU" })).toHaveCount(0);
  await page.goto(`/skus/${sku.id}`);
  await expect(page.getByRole("heading", { name: `${sku.code} · Chỉ đọc` })).toBeVisible();
  await expect(page.getByRole("link", { name: "Sửa" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Ngừng dùng" })).toHaveCount(0);
  for (const path of ["/skus/new", `/skus/${sku.id}/edit`]) {
    await page.goto(path);
    await expect(page.getByText("Không có quyền truy cập")).toBeVisible();
  }
});

test("vai trò bị hạ xuống giữa chừng: Backend trả 403, form báo lỗi và không ghi gì", async ({ page }) => {
  const account = await createAccount("MANAGER");
  const sku = await createSku({ code: uniqueSkuCode("HA"), name: "Gốc hạ quyền" });
  await signIn(page, account);
  await page.goto(`/skus/${sku.id}/edit`);
  await expect(nameField(page)).toHaveValue("Gốc hạ quyền");
  await changeRole(account.id, "STAFF");
  await nameField(page).fill("Không được lưu");
  await page.getByRole("button", { name: "Lưu" }).click();
  await expect(page.getByText("Không có quyền truy cập")).toBeVisible();
  expect((await readSku(sku.id)).name).toBe("Gốc hạ quyền");
});

test("mất phản hồi sau khi Backend đã ghi: chưa rõ kết quả, phải kiểm tra, không tự gửi lại", async ({ page }) => {
  const code = uniqueSkuCode("MAT");
  await signIn(page, ownerCredentials());
  await page.goto("/skus/new");
  const posts: string[] = [];
  await page.route(
    (url) => url.pathname === "/api/skus",
    async (route) => {
      if (route.request().method() !== "POST") return route.continue();
      posts.push("POST");
      await route.fetch(); // Backend đã ghi...
      await route.abort("failed"); // ...nhưng trình duyệt không nhận được phản hồi.
    },
  );
  await codeField(page).fill(code);
  await nameField(page).fill("Mất phản hồi");
  await page.getByLabel("Đơn vị gốc", { exact: true }).selectOption("g");
  await page.getByLabel("Theo dõi hạn dùng", { exact: true }).selectOption("no");
  await page.getByRole("button", { name: "Lưu" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Tạo SKU" }).click();

  await expect(page.getByText("Chưa biết thao tác đã được thực hiện hay chưa")).toBeVisible();
  await expect(codeField(page)).toBeDisabled();
  await page.getByRole("button", { name: "Kiểm tra" }).click();
  await expect(page.getByText(/Chưa thể kết luận đó là lần gửi trước của bạn hay do người khác tạo/)).toBeVisible();
  await expect(page.getByRole("link", { name: "Mở bản ghi" })).toBeVisible();
  expect(posts).toHaveLength(1);
});
