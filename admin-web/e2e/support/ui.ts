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
