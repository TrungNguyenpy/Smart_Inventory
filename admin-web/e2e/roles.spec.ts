import { expect, test, type Page } from "@playwright/test";
import { createAccount, ownerCredentials } from "./support/backend";
import { signIn } from "./support/ui";

/** Menu theo `docs/29` mục 4. Ẩn menu chỉ để tiện dùng; quyền thật được kiểm ở `security.spec.ts`. */
const menu = (page: Page) => page.getByRole("navigation", { name: "Menu chính" });
const entry = (page: Page, label: string) => menu(page).getByRole("listitem").filter({ hasText: label });

test("chủ sở hữu thấy đủ menu, gồm Người dùng", async ({ page }) => {
  await signIn(page, ownerCredentials());
  await expect(page.getByText("Chủ sở hữu", { exact: true })).toBeVisible();
  for (const label of ["Người dùng", "Nhật ký", "Gợi ý nhập", "Tồn đầu"]) await expect(entry(page, label)).toHaveCount(1);
});

test("quản lý không thấy Người dùng", async ({ page }) => {
  await signIn(page, await createAccount("MANAGER"));
  await expect(page.getByText("Quản lý", { exact: true }).first()).toBeVisible();
  await expect(entry(page, "Nhật ký")).toHaveCount(1);
  await expect(entry(page, "Người dùng")).toHaveCount(0);
});

test("nhân viên không thấy các mục quản lý", async ({ page }) => {
  await signIn(page, await createAccount("STAFF"));
  await expect(page.getByText("Nhân viên", { exact: true }).first()).toBeVisible();
  await expect(entry(page, "Nhập kho")).toHaveCount(1);
  for (const label of ["Người dùng", "Nhật ký", "Gợi ý nhập", "Tồn đầu", "Đảo phiếu", "Import CSV"]) {
    await expect(entry(page, label)).toHaveCount(0);
  }
});

test("tablet dọc: menu mở dạng ngăn kéo, trang không cuộn ngang", async ({ page }) => {
  await page.setViewportSize({ width: 768, height: 1024 });
  await signIn(page, ownerCredentials());
  await expect(menu(page)).toBeHidden();
  await page.getByRole("button", { name: "Mở menu" }).click();
  await expect(menu(page)).toBeVisible();
  await page.getByRole("button", { name: "Đóng menu" }).click();
  await expect(menu(page)).toBeHidden();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});
