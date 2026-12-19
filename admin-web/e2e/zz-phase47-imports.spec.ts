import { expect, test, type Page } from "@playwright/test";
import { countOpenings, createAccount, createSku, onHand, ownerCredentials, uniqueSkuCode } from "./support/backend";
import { signIn } from "./support/ui";

async function upload(page: Page, source: string) {
  await page.getByLabel("File CSV").setInputFiles({ name: "import.csv", mimeType: "text/csv", buffer: Buffer.from(source, "utf8") });
  await expect(page.getByRole("table", { name: "Dữ liệu CSV" })).toBeVisible();
}
async function preview(page: Page) {
  await page.getByRole("button", { name: "Kiểm tra file" }).click();
  await expect(page.getByText("File hợp lệ: 1 dòng.")).toBeVisible();
}
async function confirm(page: Page) { await page.getByRole("checkbox", { name: /Tôi đã kiểm tra/ }).check(); }
const isCommit = (url: string, kind: string) => new URL(url).pathname === `/api/imports/${kind}`;

test("import SKU: preview không ghi, bấm đúp chỉ tạo một lần, kiểm tra lại mã trùng", async ({ page }) => {
  const code = uniqueSkuCode("E47");
  await signIn(page, ownerCredentials()); await page.goto("/imports");
  const source = `code,name,baseUnit,trackExpiry\n${code},Sữa thử,ml,false\n`;
  await upload(page, source); await preview(page);
  await expect(page.getByRole("button", { name: "Import chính thức" })).toBeDisabled();
  await confirm(page);
  const [response] = await Promise.all([page.waitForResponse(r => isCommit(r.url(), "skus") && r.request().method() === "POST"), page.getByRole("button", { name: "Import chính thức" }).dblclick()]);
  expect(response.status(), await response.text()).toBe(201);
  await expect(page.getByText("Import thành công: 1 dòng.")).toBeVisible();
  await page.getByRole("button", { name: "Import file khác" }).click();
  await upload(page, source);
  await page.getByRole("button", { name: "Kiểm tra file" }).click();
  await expect(page.getByRole("table", { name: "Lỗi CSV" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Import chính thức" })).toHaveCount(0);
});

test("tồn đầu: mất phản hồi sau 201, replay giữ đúng một chứng từ và tồn kho", async ({ page }) => {
  const sku = await createSku({ code: uniqueSkuCode("E47O"), name: "Tồn đầu CSV", trackExpiry: false });
  await signIn(page, ownerCredentials()); await page.goto("/imports");
  await page.getByLabel("Loại import").selectOption("openings");
  await upload(page, `skuCode,unitCode,quantity\n${sku.code},ml,7\n`);
  await preview(page);
  expect(await countOpenings(sku.id)).toBe(0);
  let status = 0;
  await page.route("**/api/imports/openings", async route => { const response = await route.fetch(); status = response.status(); await route.abort(); }, { times: 1 });
  await confirm(page);
  await page.getByRole("button", { name: "Import chính thức" }).click();
  await expect(page.getByText(/Chưa rõ lần import/)).toBeVisible();
  expect(status).toBe(201);
  await expect.poll(() => countOpenings(sku.id)).toBe(1);
  await page.getByRole("button", { name: "Kiểm tra lại" }).click();
  await expect(page.getByText(/File không hợp lệ/)).toBeVisible();
  const [replay] = await Promise.all([page.waitForResponse(r => isCommit(r.url(), "openings") && r.request().method() === "POST"), page.getByRole("button", { name: "Gửi lại đúng nội dung cũ" }).click()]);
  expect(replay.status(), await replay.text()).toBe(200);
  await expect(page.getByText(/Import thành công: 1 dòng/)).toBeVisible();
  expect(await countOpenings(sku.id)).toBe(1);
  expect(await onHand(sku.id)).toBe(7);
});

test("preview SKU lỗi theo dòng, không được import", async ({ page }) => {
  await signIn(page, ownerCredentials()); await page.goto("/imports");
  await upload(page, `code,name,baseUnit,trackExpiry\n${uniqueSkuCode("E47BAD")},,ml,false\n`);
  await page.getByRole("button", { name: "Kiểm tra file" }).click();
  await expect(page.getByRole("table", { name: "Lỗi CSV" })).toContainText("name");
  await expect(page.getByRole("button", { name: "Import chính thức" })).toHaveCount(0);
});

test("STAFF không có menu và không gửi API import kể cả truy cập URL trực tiếp", async ({ page }) => {
  await signIn(page, await createAccount("STAFF"));
  let calls = 0;
  page.on("request", request => { if (new URL(request.url()).pathname.startsWith("/api/imports/")) calls++; });
  await page.goto("/imports");
  await expect(page.getByRole("heading", { name: "Không có quyền truy cập" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Import CSV" })).toHaveCount(0);
  expect(calls).toBe(0);
});
