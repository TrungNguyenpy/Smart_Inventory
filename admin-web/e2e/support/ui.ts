import { expect, type Page } from "@playwright/test";

export type Credentials = { username: string; password: string };

export async function submitLogin(page: Page, { username, password }: Credentials): Promise<void> {
  await page.getByLabel("Tên đăng nhập").fill(username);
  await page.getByLabel("Mật khẩu").fill(password);
  await page.getByRole("button", { name: "Đăng nhập", exact: true }).click();
}

export async function signIn(page: Page, credentials: Credentials): Promise<void> {
  await page.goto("/login");
  await submitLogin(page, credentials);
  await expect(page.getByRole("heading", { name: "Tổng quan" })).toBeVisible();
}

export async function fillPasswordChange(page: Page, current: string, next: string, confirm = next): Promise<void> {
  await page.getByLabel("Mật khẩu hiện tại").fill(current);
  await page.getByLabel("Mật khẩu mới", { exact: true }).fill(next);
  await page.getByLabel("Nhập lại mật khẩu mới").fill(confirm);
}

/**
 * Chờ Tổng quan tải xong số cảnh báo. Test đọc nội dung response phải chờ trước khi chuyển trang,
 * nếu không response đang bay bị hủy và không còn đọc được nội dung (đợt 4.2c thêm các request này vào Tổng quan).
 */
export async function overviewLoaded(page: Page): Promise<void> {
  await expect(page.getByRole("table", { name: "Số cảnh báo theo loại" })).toBeVisible();
  await expect(page.getByRole("status", { name: /Đang tải/ })).toHaveCount(0);
}
