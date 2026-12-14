import { expect, test } from "@playwright/test";
import { createAccount, deactivateAccount } from "./support/backend";
import { fillPasswordChange, signIn, submitLogin } from "./support/ui";

test("mất phiên giữa chừng: đăng nhập lại tại chỗ, nội dung đang nhập được giữ", async ({ page, context }) => {
  const account = await createAccount("STAFF");
  await signIn(page, account);
  await page.getByRole("link", { name: "Đổi mật khẩu" }).click();
  await fillPasswordChange(page, account.password, `${account.password}-moi`);

  await context.clearCookies();
  await page.getByRole("button", { name: "Đổi mật khẩu" }).click();

  const dialog = page.getByRole("dialog", { name: "Phiên đăng nhập đã hết" });
  await expect(dialog).toBeVisible();
  await dialog.getByLabel("Mật khẩu").fill(account.password);
  await dialog.getByRole("button", { name: "Đăng nhập lại" }).click();
  await expect(dialog).toBeHidden();

  await expect(page.getByLabel("Mật khẩu hiện tại")).toHaveValue(account.password);
  await page.getByRole("button", { name: "Đổi mật khẩu" }).click();
  await expect(page.getByText("Đã đổi mật khẩu.")).toBeVisible();
});

test("đổi tài khoản ở tab khác: tab cũ gỡ dữ liệu của người trước", async ({ page, context }) => {
  const first = await createAccount("MANAGER");
  const second = await createAccount("STAFF");
  await signIn(page, first);

  const other = await context.newPage();
  await signIn(other, second);

  await expect(page.getByRole("heading", { name: "Tài khoản trên trình duyệt đã đổi" })).toBeVisible();
  await expect(page.getByText(first.username)).toHaveCount(0);
  await page.getByRole("button", { name: "Tải lại trang" }).click();
  await expect(page.getByText(second.username)).toBeVisible();
});

test("đăng xuất ở một tab thì tab kia cũng về màn đăng nhập", async ({ page, context }) => {
  const account = await createAccount("STAFF");
  await signIn(page, account);
  const other = await context.newPage();
  await other.goto("/");
  await expect(other.getByRole("heading", { name: "Tổng quan" })).toBeVisible();

  await other.getByRole("button", { name: "Đăng xuất" }).click();
  await expect(other).toHaveURL(/\/login$/);
  await expect(page).toHaveURL(/\/login$/);
});

test("tài khoản bị khóa: phiên đang mở không dùng được nữa", async ({ page }) => {
  const account = await createAccount("STAFF");
  await signIn(page, account);
  await deactivateAccount(account.id);

  await page.reload();
  await expect(page).toHaveURL(/\/login$/);
  await submitLogin(page, account);
  await expect(page.getByText("Sai tên đăng nhập hoặc mật khẩu")).toBeVisible();
});
