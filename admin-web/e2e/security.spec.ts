import { expect, test } from "@playwright/test";
import { createAccount, ownerCredentials, randomPassword } from "./support/backend";
import { loadE2eEnv } from "./support/env";
import { signIn } from "./support/ui";

const { webUrl } = loadE2eEnv();
const change = () => ({ currentPassword: randomPassword(), newPassword: randomPassword() });

test("proxy từ chối gọi khi chưa đăng nhập", async ({ request }) => {
  const response = await request.get("/api/auth/me");
  expect(response.status()).toBe(401);
  expect(response.headers()["content-type"]).toContain("application/problem+json");
  expect(((await response.json()) as { code: string }).code).toBe("UNAUTHENTICATED");
});

test("proxy chỉ cho qua endpoint trong danh sách", async ({ page }) => {
  await signIn(page, ownerCredentials());
  expect((await page.request.get("/api/actuator/health")).status()).toBe(404);
  // Đăng nhập thẳng qua proxy sẽ trả token về trình duyệt nên không được phép.
  const login = await page.request.post("/api/auth/login", { headers: { Origin: webUrl }, data: ownerCredentials() });
  expect(login.status()).toBe(404);
  expect(await login.text()).not.toContain("accessToken");
});

test("request ghi từ origin lạ bị chặn", async ({ page }) => {
  await signIn(page, await createAccount("STAFF"));
  const response = await page.request.post("/api/auth/change-password", {
    headers: { Origin: "http://evil.example" },
    data: change(),
  });
  expect(response.status()).toBe(403);
  expect(((await response.json()) as { code: string }).code).toBe("ORIGIN_NOT_ALLOWED");
});

test("request ghi mang ID người dùng khác bị chặn", async ({ page }) => {
  const account = await createAccount("STAFF");
  await signIn(page, account);
  const response = await page.request.post("/api/auth/change-password", {
    headers: { Origin: webUrl, "X-SI-User": String(account.id + 1) },
    data: change(),
  });
  expect(response.status()).toBe(409);
  expect(((await response.json()) as { code: string }).code).toBe("SESSION_CHANGED");
});

test("quyền do Backend quyết định: nhân viên bị 403, chủ sở hữu được đọc", async ({ browser }) => {
  const staff = await browser.newContext();
  const owner = await browser.newContext();
  try {
    const staffPage = await staff.newPage();
    await signIn(staffPage, await createAccount("STAFF"));
    const denied = await staffPage.request.get("/api/users");
    expect(denied.status()).toBe(403);
    expect(((await denied.json()) as { code: string }).code).toBe("FORBIDDEN");

    const ownerPage = await owner.newPage();
    await signIn(ownerPage, ownerCredentials());
    const allowed = await ownerPage.request.get("/api/users?size=1");
    expect(allowed.status()).toBe(200);
    expect(allowed.headers()["x-request-id"]).toBeTruthy();
  } finally {
    await staff.close();
    await owner.close();
  }
});
