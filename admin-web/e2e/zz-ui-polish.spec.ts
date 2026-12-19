import { expect, test } from "@playwright/test";
import { createAccount, ownerCredentials } from "./support/backend";
import { overviewLoaded, signIn } from "./support/ui";

test("OWNER: thao tác nhanh mở đúng form nhập kho và có lối đến gợi ý nhập", async ({ page }) => {
  await signIn(page, ownerCredentials());
  await overviewLoaded(page);
  const actions = page.getByRole("region", { name: "Thao tác nhanh" });
  await expect(actions.getByRole("link", { name: /Xem đề xuất nhập/ })).toHaveAttribute("href", "/replenishment");
  await actions.getByRole("link", { name: /Tạo phiếu nhập/ }).click();
  await expect(page).toHaveURL(/\/receipts\/new$/);
  await expect(page.getByRole("heading", { name: "Nhập kho", exact: true })).toBeVisible();
});

test("STAFF màn hẹp: menu và Tổng quan đúng quyền, cuộn ngang chỉ trong bảng", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await signIn(page, await createAccount("STAFF"));
  await overviewLoaded(page);
  const actions = page.getByRole("region", { name: "Thao tác nhanh" });
  await expect(actions.getByRole("link")).toHaveCount(4);
  await expect(actions.getByRole("link", { name: /Xem đề xuất nhập/ })).toHaveCount(0);
  const overflow = () => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(await overflow()).toBeLessThanOrEqual(0);
  await page.getByRole("button", { name: "Mở menu" }).click();
  const menu = page.getByRole("navigation", { name: "Menu chính" });
  await expect(menu.getByRole("link", { name: "Gợi ý nhập" })).toHaveCount(0);
  await menu.getByRole("link", { name: "Tồn kho", exact: true }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page).toHaveURL(/\/inventory$/);
  await expect(page.getByRole("table", { name: "Tồn kho theo SKU" })).toBeVisible();
  expect(await overflow()).toBeLessThanOrEqual(0);
});
