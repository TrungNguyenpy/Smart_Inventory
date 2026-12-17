import { expect, test, type Page } from "@playwright/test";
import { addSkuUnit, addSkuUnitRaw, createAccount, createSku, ownerCredentials, readSkuUnits, setSkuActive, uniqueSkuCode } from "./support/backend";
import { loadE2eEnv } from "./support/env";
import { signIn } from "./support/ui";

/** Đợt 4.3c: thêm đơn vị quy đổi. Dữ liệu tạo qua API thật (database dùng một lần), mỗi test dùng SKU riêng. */
const { webUrl } = loadE2eEnv();

const dialog = (page: Page) => page.getByRole("dialog");
const unitRequests = (page: Page) => {
  const seen: string[] = [];
  page.on("request", (request) => {
    const path = new URL(request.url()).pathname;
    if (request.method() !== "GET" && /^\/api\/skus\/\d+\/units$/.test(path)) seen.push(`${request.method()} ${path}`);
  });
  return seen;
};

async function fillAndContinue(page: Page, code: string, factor: string) {
  await page.getByRole("button", { name: "Thêm đơn vị" }).click();
  await dialog(page).getByLabel("Mã đơn vị", { exact: true }).fill(code);
  await dialog(page).getByLabel("Hệ số", { exact: true }).fill(factor);
  await dialog(page).getByRole("button", { name: "Tiếp tục" }).click();
}

test("chủ sở hữu thêm đơn vị: mã được chuẩn hóa, hộp xác nhận nêu đủ thông tin, danh sách tải lại", async ({ page }) => {
  const sku = await createSku({ code: uniqueSkuCode("DV"), name: "Sữa quy đổi" });
  await signIn(page, ownerCredentials());
  await page.goto(`/skus/${sku.id}`);
  await fillAndContinue(page, "  THÙNG ", "12000");

  await expect(dialog(page)).toContainText("Xác nhận thêm đơn vị");
  await expect(dialog(page)).toContainText(sku.code);
  await expect(dialog(page)).toContainText("Sẽ thêm: 1 thùng = 12.000 ml");
  await expect(dialog(page)).toContainText("Đơn vị không sửa và không xóa được");
  await dialog(page).getByRole("button", { name: "Thêm đơn vị" }).click();

  await expect(page.getByText("Đã thêm đơn vị.")).toBeVisible();
  await expect(page.getByText("1 thùng = 12.000 ml")).toBeVisible();
  const units = await readSkuUnits(sku.id);
  expect(units.map((unit) => [unit.code, unit.factor]).sort((left, right) => Number(left[1]) - Number(right[1]))).toEqual([
    ["ml", 1],
    ["thùng", 12000],
  ]);
});

test("mã trùng đơn vị gốc và hệ số 1 bị từ chối, SKU không đổi", async ({ page }) => {
  const sku = await createSku({ code: uniqueSkuCode("DV"), name: "Từ chối" });
  await signIn(page, ownerCredentials());
  await page.goto(`/skus/${sku.id}`);
  const seen = unitRequests(page);

  await fillAndContinue(page, "ML", "5");
  await expect(dialog(page).getByText(/đã có ở SKU này \(kể cả đơn vị gốc\)/)).toBeVisible();
  await dialog(page).getByLabel("Mã đơn vị", { exact: true }).fill("hộp");
  await dialog(page).getByLabel("Hệ số", { exact: true }).fill("1");
  await dialog(page).getByRole("button", { name: "Tiếp tục" }).click();
  await expect(dialog(page).getByText(/Hệ số phải từ 2 trở lên/)).toBeVisible();
  expect(seen).toEqual([]);
  expect(await readSkuUnits(sku.id)).toHaveLength(1);
});

test("mã trùng đơn vị đã có do người khác thêm khi hộp đang mở: Backend trả 409, lỗi ở ô mã", async ({ page }) => {
  const sku = await createSku({ code: uniqueSkuCode("DV"), name: "Trùng 409" });
  await signIn(page, ownerCredentials());
  await page.goto(`/skus/${sku.id}`);
  await fillAndContinue(page, "hộp", "6");
  await addSkuUnit(sku.id, "hộp", 10); // người khác thêm trước
  await dialog(page).getByRole("button", { name: "Thêm đơn vị" }).click();
  await expect(dialog(page).getByText(/chưa thể kết luận đó là đơn vị của bạn/)).toBeVisible();
  await expect(dialog(page).getByLabel("Hệ số", { exact: true })).toHaveValue("6");
  expect((await readSkuUnits(sku.id)).find((unit) => unit.code === "hộp")?.factor).toBe(10);
});

test("quản lý thêm được đơn vị", async ({ page }) => {
  const sku = await createSku({ code: uniqueSkuCode("DV"), name: "Quản lý", baseUnit: "g", trackExpiry: false });
  await signIn(page, await createAccount("MANAGER"));
  await page.goto(`/skus/${sku.id}`);
  await fillAndContinue(page, "bao", "25000");
  await dialog(page).getByRole("button", { name: "Thêm đơn vị" }).click();
  await expect(page.getByText("Đã thêm đơn vị.")).toBeVisible();
  await expect(page.getByText("1 bao = 25.000 g")).toBeVisible();
});

test("nhân viên chỉ đọc: không có nút, gọi ghi qua BFF bị 403", async ({ page }) => {
  const sku = await createSku({ code: uniqueSkuCode("DV"), name: "Chỉ đọc" });
  await signIn(page, await createAccount("STAFF"));
  await page.goto(`/skus/${sku.id}`);
  await expect(page.getByRole("heading", { name: `${sku.code} · Chỉ đọc` })).toBeVisible();
  await expect(page.getByRole("button", { name: "Thêm đơn vị" })).toHaveCount(0);

  const me = (await (await page.request.get("/api/auth/me")).json()) as { id: number };
  const denied = await page.request.post(`/api/skus/${sku.id}/units`, {
    headers: { Origin: webUrl, "X-SI-User": String(me.id) },
    data: { code: "lén", factor: 5 },
  });
  expect(denied.status()).toBe(403);
  expect(await readSkuUnits(sku.id)).toHaveLength(1);
});

test("SKU đang ngừng dùng vẫn thêm được đơn vị", async ({ page }) => {
  const sku = await createSku({ code: uniqueSkuCode("DV"), name: "Đã khóa" });
  await setSkuActive(sku.id, false);
  await signIn(page, ownerCredentials());
  await page.goto(`/skus/${sku.id}`);
  await fillAndContinue(page, "két", "24");
  await expect(dialog(page)).toContainText("SKU này đang ngừng dùng");
  await dialog(page).getByRole("button", { name: "Thêm đơn vị" }).click();
  await expect(page.getByText("1 két = 24 ml")).toBeVisible();
});

test("hệ số lớn đã tồn tại hiển thị đúng từng chữ số", async ({ page }) => {
  const sku = await createSku({ code: uniqueSkuCode("DV"), name: "Hệ số lớn" });
  await addSkuUnitRaw(sku.id, "siêu", "9007199254740993");
  await signIn(page, ownerCredentials());
  await page.goto(`/skus/${sku.id}`);
  await expect(page.getByText("1 siêu = 9.007.199.254.740.993 ml")).toBeVisible();
});

test("mất phản hồi sau khi Backend đã ghi: phải kiểm tra, không tự gửi lại, không khẳng định do mình tạo", async ({ page }) => {
  const sku = await createSku({ code: uniqueSkuCode("DV"), name: "Mất phản hồi" });
  await signIn(page, ownerCredentials());
  await page.goto(`/skus/${sku.id}`);
  const posts: string[] = [];
  await page.route(
    (url) => /^\/api\/skus\/\d+\/units$/.test(url.pathname),
    async (route) => {
      if (route.request().method() !== "POST") return route.continue();
      posts.push("POST");
      await route.fetch(); // Backend đã ghi...
      await route.abort("failed"); // ...nhưng trình duyệt không nhận được phản hồi.
    },
  );
  await fillAndContinue(page, "lốc", "6");
  await dialog(page).getByRole("button", { name: "Thêm đơn vị" }).click();

  await expect(page.getByText("Chưa biết thao tác đã được thực hiện hay chưa")).toBeVisible();
  await expect(dialog(page).getByLabel("Mã đơn vị", { exact: true })).toBeDisabled();
  await dialog(page).getByRole("button", { name: "Kiểm tra" }).click();
  await expect(page.getByText(/Đã có đơn vị 1 lốc = 6 ml/)).toBeVisible();
  await expect(page.getByText(/chưa thể khẳng định do lần gửi của bạn tạo ra/)).toBeVisible();
  expect(posts).toHaveLength(1);
  expect(await readSkuUnits(sku.id)).toHaveLength(2);
});
