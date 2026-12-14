import { expect, test } from "@playwright/test";
import { createAccount, ownerCredentials, randomPassword, randomUsername } from "./support/backend";
import { fillPasswordChange, signIn, submitLogin } from "./support/ui";

test("chưa đăng nhập thì về màn đăng nhập", async ({ page }) => {
  await page.goto("/account/password");
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.getByLabel("Tên đăng nhập")).toBeVisible();
});

test("đăng nhập: token chỉ nằm trong cookie httpOnly, không tới được JavaScript", async ({ page, context }) => {
  // Đọc body trước khi trang chuyển đi: sau đó trình duyệt không còn giữ nó.
  let body = "";
  await page.route("**/bff/session/login", async (route) => {
    const response = await route.fetch();
    body = await response.text();
    await route.fulfill({ response, body });
  });
  await page.goto("/login");
  await submitLogin(page, ownerCredentials());
  await expect.poll(() => body).toContain('"user"');
  expect(body).not.toContain("accessToken");
  expect(body).not.toMatch(/eyJ[\w-]+\.[\w-]+\./);
  await expect(page.getByRole("heading", { name: "Tổng quan" })).toBeVisible();

  const cookie = (await context.cookies()).find((item) => item.name === "si_session");
  expect(cookie?.httpOnly).toBe(true);
  expect(cookie?.sameSite).toBe("Lax");
  // Test chạy trên HTTP nên cookie không có Secure; trường hợp HTTPS do unit test kiểm.
  expect(cookie?.secure).toBe(false);

  const visible = await page.evaluate(() => `${document.cookie}|${JSON.stringify(localStorage)}|${JSON.stringify(sessionStorage)}`);
  expect(visible).not.toContain("si_session");
  expect(visible).not.toContain("eyJ");
});

test("sai mật khẩu: báo lỗi của Backend và ở lại màn đăng nhập", async ({ page }) => {
  await page.goto("/login");
  await submitLogin(page, { username: randomUsername("web-ghost"), password: randomPassword() });
  await expect(page.getByText("Sai tên đăng nhập hoặc mật khẩu")).toBeVisible();
  await expect(page).toHaveURL(/\/login$/);
});

test("sai nhiều lần liên tiếp: bị giới hạn và hiện đếm ngược", async ({ page }) => {
  await page.goto("/login");
  const credentials = { username: randomUsername("web-ghost"), password: randomPassword() };
  const button = page.getByRole("button", { name: "Đăng nhập", exact: true });
  // Backend trả 401 cho 5 lần sai đầu, lần thứ 6 trả 429.
  for (let attempt = 1; attempt <= 6; attempt += 1) {
    const answer = page.waitForResponse((response) => response.url().endsWith("/bff/session/login"));
    await submitLogin(page, credentials);
    expect((await answer).status()).toBe(attempt <= 5 ? 401 : 429);
  }
  await expect(page.getByRole("status")).toContainText(/Thử lại sau \d+:\d\d/);
  await expect(button).toBeDisabled();
});

test("đổi mật khẩu: kiểm lỗi, đổi thành công, mật khẩu cũ hết tác dụng", async ({ page }) => {
  const account = await createAccount("STAFF");
  const next = randomPassword();
  await signIn(page, account);
  await page.getByRole("link", { name: "Đổi mật khẩu" }).click();
  const submit = page.getByRole("button", { name: "Đổi mật khẩu" });

  await fillPasswordChange(page, account.password, next, `${next}x`);
  await submit.click();
  await expect(page.getByText("Hai mật khẩu mới không khớp")).toBeVisible();

  await fillPasswordChange(page, randomPassword(), next);
  await submit.click();
  await expect(page.getByText("Mật khẩu hiện tại không đúng.").first()).toBeVisible();

  await fillPasswordChange(page, account.password, next);
  await submit.click();
  await expect(page.getByText("Đã đổi mật khẩu.")).toBeVisible();

  await page.getByRole("button", { name: "Đăng xuất" }).click();
  await expect(page).toHaveURL(/\/login$/);
  await submitLogin(page, account);
  await expect(page.getByText("Sai tên đăng nhập hoặc mật khẩu")).toBeVisible();
  await submitLogin(page, { username: account.username, password: next });
  await expect(page.getByRole("heading", { name: "Tổng quan" })).toBeVisible();
});

test("đăng xuất xóa cookie; nút Back không xem lại được trang cũ", async ({ page, context }) => {
  const account = await createAccount("MANAGER");
  await signIn(page, account);
  await page.getByRole("button", { name: "Đăng xuất" }).click();
  await expect(page).toHaveURL(/\/login$/);
  expect((await context.cookies()).some((item) => item.name === "si_session")).toBe(false);

  await page.goBack();
  await expect(page.getByLabel("Tên đăng nhập")).toBeVisible();
  await expect(page.getByText(account.username)).toHaveCount(0);
});
