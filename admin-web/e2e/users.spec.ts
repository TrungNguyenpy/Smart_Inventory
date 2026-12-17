import { expect, test, type Page } from "@playwright/test";
import {
  createAccount,
  createOwnerAccount,
  findUser,
  loginStatus,
  ownerCredentials,
  randomPassword,
  randomUsername,
  readUser,
} from "./support/backend";
import { loadE2eEnv } from "./support/env";
import { signIn } from "./support/ui";

/** Đợt 4.3d: người dùng. Tài khoản tạo qua API thật (database dùng một lần). OWNER khởi tạo của môi trường không bao giờ bị sửa. */
const { webUrl, ownerUsername } = loadE2eEnv();

const menu = (page: Page) => page.getByRole("navigation", { name: "Menu chính" });
const dialog = (page: Page) => page.getByRole("dialog");
const writeHeaders = (userId: number) => ({ Origin: webUrl, "X-SI-User": String(userId) });

/** Ghi lại mọi request ghi tới `/api/users`. */
function userWrites(page: Page) {
  const seen: string[] = [];
  page.on("request", (request) => {
    const path = new URL(request.url()).pathname;
    if (request.method() !== "GET" && path.startsWith("/api/users")) seen.push(`${request.method()} ${path}`);
  });
  return seen;
}

async function fillCreate(page: Page, values: { username: string; fullName: string; role: string; password: string; confirm?: string }) {
  await page.getByLabel("Tên đăng nhập", { exact: true }).fill(values.username);
  await page.getByLabel("Họ tên", { exact: true }).fill(values.fullName);
  await page.getByLabel("Vai trò", { exact: true }).selectOption({ label: values.role });
  await page.getByLabel("Mật khẩu", { exact: true }).fill(values.password);
  await page.getByLabel("Nhập lại mật khẩu", { exact: true }).fill(values.confirm ?? values.password);
  await page.getByRole("button", { name: "Tiếp tục" }).click();
}

async function openDetail(page: Page, id: number) {
  await page.goto(`/users/${id}`);
  await expect(page.getByRole("button", { name: "Sửa họ tên" })).toBeVisible();
}

async function changeRoleTo(page: Page, label: string) {
  await page.getByRole("button", { name: "Đổi vai trò" }).click();
  await dialog(page).getByLabel("Vai trò mới", { exact: true }).selectOption({ label });
  await dialog(page).getByRole("button", { name: "Tiếp tục" }).click();
}

/** Mở phiên đăng nhập thứ hai (người bị tác động) trong context riêng. */
async function openSession(browser: import("@playwright/test").Browser, account: { username: string; password: string }) {
  const context = await browser.newContext({ baseURL: webUrl, locale: "vi-VN" });
  const page = await context.newPage();
  await signIn(page, account);
  return { context, page };
}

test("chủ sở hữu tạo người dùng: hộp xác nhận, mật khẩu không lọt vào storage hay URL, người mới đăng nhập được", async ({ page, browser }) => {
  const username = randomUsername("e2e-new");
  const password = randomPassword();
  await signIn(page, ownerCredentials());
  await page.goto("/users/new");
  await fillCreate(page, { username: `  ${username.toUpperCase()} `, fullName: "Người dùng mới", role: "Nhân viên", password });

  await expect(dialog(page)).toContainText("Xác nhận tạo người dùng");
  await expect(dialog(page)).toContainText(username);
  await expect(dialog(page)).toContainText("Nhân viên");
  await expect(dialog(page)).toContainText("không đổi được sau khi tạo");
  await expect(dialog(page)).not.toContainText(password);
  await dialog(page).getByRole("button", { name: "Tạo người dùng" }).click();

  await expect(page.getByText("Đã tạo.")).toBeVisible();
  await expect(page).toHaveURL(/\/users\/\d+$/);
  const created = await findUser(username);
  expect(created).toMatchObject({ fullName: "Người dùng mới", role: "STAFF", active: true });

  const leaked = await page.evaluate(() => JSON.stringify([{ ...window.sessionStorage }, { ...window.localStorage }, window.location.href]));
  expect(leaked).not.toContain(password);

  const fresh = await browser.newContext({ baseURL: webUrl });
  try {
    const newPage = await fresh.newPage();
    await signIn(newPage, { username, password });
    await expect(menu(newPage).getByRole("listitem").filter({ hasText: "Người dùng" })).toHaveCount(0);
  } finally {
    await fresh.close();
  }
});

test("tên đăng nhập đã có: lỗi ở ô tên đăng nhập, không kết luận là của mình, không tạo thêm", async ({ page }) => {
  const existing = await createAccount("STAFF");
  await signIn(page, ownerCredentials());
  await page.goto("/users/new");
  await fillCreate(page, { username: existing.username, fullName: "Trùng tên", role: "Quản lý", password: randomPassword() });
  await dialog(page).getByRole("button", { name: "Tạo người dùng" }).click();
  await expect(page.getByText(/chưa thể kết luận đó là tài khoản của bạn/)).toBeVisible();
  expect((await readUser(existing.id)).fullName).toBe(existing.fullName);
});

test("kiểm tra ở trình duyệt theo quy tắc thật của Backend: không có request nào được gửi", async ({ page }) => {
  await signIn(page, ownerCredentials());
  await page.goto("/users/new");
  const seen = userWrites(page);
  await fillCreate(page, { username: randomUsername("e2e-val"), fullName: "Kiểm tra", role: "Nhân viên", password: "ngan", confirm: "khac" });
  await expect(page.getByText(/Cần ít nhất 12 ký tự/)).toBeVisible();
  await expect(page.getByText("Hai lần nhập mật khẩu chưa giống nhau")).toBeVisible();

  const tooLong = "ệ".repeat(25); // 25 ký tự nhưng 75 byte UTF-8
  await page.getByLabel("Mật khẩu", { exact: true }).fill(tooLong);
  await page.getByLabel("Nhập lại mật khẩu", { exact: true }).fill(tooLong);
  await page.getByRole("button", { name: "Tiếp tục" }).click();
  await expect(page.getByText(/Tối đa 72 byte UTF-8/)).toBeVisible();
  await expect(dialog(page)).toHaveCount(0);
  expect(seen).toEqual([]);
});

for (const role of ["MANAGER", "STAFF"] as const) {
  test(`${role === "MANAGER" ? "quản lý" : "nhân viên"} không vào được Người dùng: giao diện không gọi API, gọi thẳng qua BFF bị Backend từ chối`, async ({ page }) => {
    const target = await createAccount("STAFF");
    const account = await createAccount(role);
    const apiCalls: string[] = [];
    page.on("request", (request) => {
      const path = new URL(request.url()).pathname;
      if (path.startsWith("/api/users")) apiCalls.push(`${request.method()} ${path}`);
    });
    await signIn(page, account);
    await expect(menu(page).getByRole("listitem").filter({ hasText: "Người dùng" })).toHaveCount(0);
    for (const path of ["/users", "/users/new", `/users/${target.id}`]) {
      await page.goto(path);
      await expect(page.getByRole("heading", { name: "Không có quyền truy cập" })).toBeVisible();
    }
    expect(apiCalls).toEqual([]);

    const headers = writeHeaders(account.id);
    const denied = [
      await page.request.get("/api/users"),
      await page.request.get(`/api/users/${target.id}`),
      await page.request.post("/api/users", { headers, data: { username: randomUsername("lenlut"), fullName: "Lén", role: "OWNER", password: randomPassword() } }),
      await page.request.put(`/api/users/${target.id}/role`, { headers, data: { role: "OWNER" } }),
      await page.request.post(`/api/users/${target.id}/reset-password`, { headers, data: { newPassword: randomPassword() } }),
      await page.request.post(`/api/users/${target.id}/deactivate`, { headers }),
    ];
    for (const response of denied) {
      expect(response.status()).toBe(403);
      expect(((await response.json()) as { code: string }).code).toBe("FORBIDDEN");
    }
    expect(await readUser(target.id)).toMatchObject({ role: "STAFF", active: true });
  });
}

test("đổi vai trò có hiệu lực ngay trong phiên đang mở của người bị đổi", async ({ page, browser }) => {
  const target = await createAccount("MANAGER");
  const session = await openSession(browser, target);
  try {
    await session.page.goto("/suppliers");
    await expect(session.page.getByRole("link", { name: "Thêm nhà cung cấp" })).toBeVisible();

    await signIn(page, ownerCredentials());
    await openDetail(page, target.id);
    await changeRoleTo(page, "Nhân viên");
    await expect(dialog(page)).toContainText("Quản lý → Nhân viên");
    await expect(dialog(page)).toContainText("ngay ở request kế tiếp");
    await dialog(page).getByRole("button", { name: "Đổi vai trò" }).click();
    await expect(page.getByText(`Đã đổi vai trò của ${target.username} thành Nhân viên.`)).toBeVisible();
    expect((await readUser(target.id)).role).toBe("STAFF");

    // Cùng phiên, không đăng nhập lại: request ghi kế tiếp của họ bị từ chối và tải lại trang thì mất quyền.
    const write = await session.page.request.post("/api/suppliers", { headers: writeHeaders(target.id), data: { name: `NCC ${randomUsername("lén")}`, leadTimeDays: null } });
    expect(write.status()).toBe(403);
    await session.page.goto("/suppliers");
    await expect(session.page.getByRole("link", { name: "Thêm nhà cung cấp" })).toHaveCount(0);
  } finally {
    await session.context.close();
  }
});

test("khóa tài khoản chặn request kế tiếp, mở lại đăng nhập được; hộp xác nhận nêu đúng giới hạn token", async ({ page, browser }) => {
  const target = await createAccount("MANAGER");
  const session = await openSession(browser, target);
  try {
    expect((await session.page.request.get("/api/auth/me")).status()).toBe(200);
    await signIn(page, ownerCredentials());
    await openDetail(page, target.id);

    await page.getByRole("button", { name: "Khóa tài khoản" }).click();
    const confirm = page.getByRole("alertdialog");
    await expect(confirm).toContainText("Khóa không thu hồi token đã cấp");
    await expect(confirm).not.toContainText(/đăng xuất/i);
    await confirm.getByRole("button", { name: "Khóa tài khoản" }).click();
    await expect(page.getByText("Đã khóa tài khoản.")).toBeVisible();
    expect((await readUser(target.id)).active).toBe(false);

    expect((await session.page.request.get("/api/auth/me")).status()).toBe(401);
    expect(await loginStatus(target.username, target.password)).toBe(401);

    await page.getByRole("button", { name: "Mở lại tài khoản" }).click();
    await expect(page.getByRole("alertdialog")).toContainText("token cũ chưa hết hạn sẽ dùng được trở lại");
    await page.getByRole("alertdialog").getByRole("button", { name: "Mở lại tài khoản" }).click();
    await expect(page.getByText("Đã mở lại tài khoản.")).toBeVisible();
    expect(await loginStatus(target.username, target.password)).toBe(200);
  } finally {
    await session.context.close();
  }
});

test("đặt lại mật khẩu: mật khẩu cũ bị từ chối, mật khẩu mới đăng nhập được, không lọt vào storage", async ({ page }) => {
  const target = await createAccount("STAFF");
  const next = randomPassword();
  await signIn(page, ownerCredentials());
  await openDetail(page, target.id);
  await page.getByRole("button", { name: "Đặt lại mật khẩu" }).click();
  await dialog(page).getByLabel("Mật khẩu mới", { exact: true }).fill(next);
  await dialog(page).getByLabel("Nhập lại mật khẩu mới", { exact: true }).fill(next);
  await dialog(page).getByRole("button", { name: "Tiếp tục" }).click();
  await expect(dialog(page)).toContainText("Phiên đang mở của người này không bị đóng");
  await expect(dialog(page)).not.toContainText(next);
  await dialog(page).getByRole("button", { name: "Đặt lại mật khẩu" }).click();

  await expect(page.getByText(`Đã đặt lại mật khẩu của ${target.username}.`)).toBeVisible();
  expect(await loginStatus(target.username, target.password)).toBe(401);
  expect(await loginStatus(target.username, next)).toBe(200);
  const leaked = await page.evaluate(() => JSON.stringify([{ ...window.sessionStorage }, { ...window.localStorage }, window.location.href]));
  expect(leaked).not.toContain(next);
});

test("OWNER thứ hai tự hạ quyền: phải gõ lại tên đăng nhập, sau đó về Tổng quan và mất Người dùng", async ({ page }) => {
  const second = await createOwnerAccount();
  await signIn(page, second);
  await openDetail(page, second.id);
  await changeRoleTo(page, "Quản lý");
  await expect(dialog(page)).toContainText("Bạn đang hạ quyền của chính mình");
  const confirm = dialog(page).getByRole("button", { name: "Đổi vai trò" });
  await expect(confirm).toBeDisabled();
  await dialog(page).getByLabel(new RegExp(`Gõ lại tên đăng nhập của bạn`)).fill(second.username);
  await confirm.click();

  await expect(page.getByRole("heading", { name: "Tổng quan" })).toBeVisible();
  await expect(menu(page).getByRole("listitem").filter({ hasText: "Người dùng" })).toHaveCount(0);
  expect((await readUser(second.id)).role).toBe("MANAGER");
  await page.goto("/users");
  await expect(page.getByRole("heading", { name: "Không có quyền truy cập" })).toBeVisible();
});

test("chính mình: không có nút Khóa và Đặt lại mật khẩu, có liên kết đổi mật khẩu; sửa họ tên cập nhật cả thanh trên", async ({ page }) => {
  const second = await createOwnerAccount();
  await signIn(page, second);
  await openDetail(page, second.id);
  await expect(page.getByRole("button", { name: /Khóa tài khoản|Mở lại tài khoản/ })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Đặt lại mật khẩu" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Đổi mật khẩu của bạn" })).toHaveAttribute("href", "/account/password");

  await page.getByRole("button", { name: "Sửa họ tên" }).click();
  await dialog(page).getByLabel("Họ tên", { exact: true }).fill("  Tên đã sửa  ");
  await dialog(page).getByRole("button", { name: "Lưu" }).click();
  await expect(page.getByText("Đã lưu họ tên.")).toBeVisible();
  await expect(page.getByText("Tên đã sửa", { exact: true })).toHaveCount(2); // thông tin trang và thanh trên
  expect((await readUser(second.id)).fullName).toBe("Tên đã sửa");
});

test("sửa họ tên người khác", async ({ page }) => {
  const target = await createAccount("STAFF");
  await signIn(page, ownerCredentials());
  await openDetail(page, target.id);
  await page.getByRole("button", { name: "Sửa họ tên" }).click();
  await dialog(page).getByLabel("Họ tên", { exact: true }).fill("Họ tên mới");
  await dialog(page).getByRole("button", { name: "Lưu" }).click();
  await expect(page.getByText("Đã lưu họ tên.")).toBeVisible();
  await expect(page.getByLabel("Thông tin người dùng")).toContainText("Họ tên mới");
  expect((await readUser(target.id)).fullName).toBe("Họ tên mới");
});

test("danh sách: lọc theo tên đăng nhập và đánh dấu tài khoản của mình", async ({ page }) => {
  const target = await createAccount("MANAGER");
  await signIn(page, ownerCredentials());
  await page.goto("/users");
  await page.getByRole("searchbox").fill(target.username);
  await expect(page).toHaveURL(new RegExp(`q=${target.username}`));
  await expect(page.getByRole("cell", { name: target.username })).toBeVisible();
  await expect(page.getByText("(bạn)")).toHaveCount(0);

  await page.getByRole("searchbox").fill(ownerUsername);
  await expect(page).toHaveURL(new RegExp(`q=${ownerUsername}`));
  await expect(page.getByText("(bạn)")).toBeVisible();
  await page.getByRole("row", { name: new RegExp(`${ownerUsername}.*\\(bạn\\)`) }).click();
  await expect(page).toHaveURL(/\/users\/\d+$/);
});

test("tạo mất phản hồi sau khi Backend đã ghi: phải kiểm tra, không tự gửi lại, không khẳng định do mình tạo", async ({ page }) => {
  const username = randomUsername("e2e-lost");
  const password = randomPassword();
  await signIn(page, ownerCredentials());
  await page.goto("/users/new");
  const posts: string[] = [];
  await page.route(
    (url) => url.pathname === "/api/users",
    async (route) => {
      if (route.request().method() !== "POST") return route.continue();
      posts.push("POST");
      await route.fetch(); // Backend đã ghi...
      await route.abort("failed"); // ...nhưng trình duyệt không nhận được phản hồi.
    },
  );
  await fillCreate(page, { username, fullName: "Mất phản hồi", role: "Nhân viên", password });
  await dialog(page).getByRole("button", { name: "Tạo người dùng" }).click();

  await expect(page.getByText("Chưa biết thao tác đã được thực hiện hay chưa")).toBeVisible();
  await expect(page.getByLabel("Mật khẩu", { exact: true })).toBeDisabled();
  await page.getByRole("button", { name: "Kiểm tra" }).click();
  await expect(page.getByText(/Chưa thể kết luận đó là lần gửi trước của bạn hay do người khác tạo/)).toBeVisible();
  await expect(page.getByRole("link", { name: "Mở bản ghi" })).toBeVisible();
  expect(posts).toHaveLength(1);
  expect(await findUser(username)).not.toBeNull();
});

test("tự hạ quyền thành công nhưng mất phản hồi: kiểm tra bằng tài khoản của mình, rời trang, mất quyền OWNER", async ({ page }) => {
  const second = await createOwnerAccount();
  await signIn(page, second);
  await openDetail(page, second.id);
  const puts: string[] = [];
  await page.route(
    (url) => url.pathname === `/api/users/${second.id}/role`,
    async (route) => {
      puts.push("PUT");
      await route.fetch();
      await route.abort("failed");
    },
  );
  await changeRoleTo(page, "Nhân viên");
  await dialog(page).getByLabel(/Gõ lại tên đăng nhập của bạn/).fill(second.username);
  await dialog(page).getByRole("button", { name: "Đổi vai trò" }).click();

  await expect(dialog(page)).toContainText("Chưa biết thao tác đã được thực hiện hay chưa");
  await dialog(page).getByRole("button", { name: "Kiểm tra" }).click();
  await expect(page.getByRole("heading", { name: "Tổng quan" })).toBeVisible();
  await expect(menu(page).getByRole("listitem").filter({ hasText: "Người dùng" })).toHaveCount(0);
  expect(puts).toHaveLength(1);
  expect((await readUser(second.id)).role).toBe("STAFF");
  await page.goto("/users");
  await expect(page.getByRole("heading", { name: "Không có quyền truy cập" })).toBeVisible();
});

test("đặt lại mật khẩu mất phản hồi: không có cách kiểm tra, gửi lại thủ công sau khi xác nhận", async ({ page }) => {
  const target = await createAccount("STAFF");
  const next = randomPassword();
  await signIn(page, ownerCredentials());
  await openDetail(page, target.id);
  const posts: string[] = [];
  await page.route(
    (url) => url.pathname === `/api/users/${target.id}/reset-password`,
    async (route) => {
      posts.push("POST");
      if (posts.length > 1) return route.continue();
      await route.fetch();
      await route.abort("failed");
    },
  );
  await page.getByRole("button", { name: "Đặt lại mật khẩu" }).click();
  await dialog(page).getByLabel("Mật khẩu mới", { exact: true }).fill(next);
  await dialog(page).getByLabel("Nhập lại mật khẩu mới", { exact: true }).fill(next);
  await dialog(page).getByRole("button", { name: "Tiếp tục" }).click();
  await dialog(page).getByRole("button", { name: "Đặt lại mật khẩu" }).click();

  await expect(dialog(page)).toContainText("Chưa biết mật khẩu đã được đặt lại hay chưa");
  await expect(dialog(page)).toContainText("không phải thao tác lặp lại an toàn tuyệt đối");
  await expect(dialog(page).getByRole("button", { name: "Kiểm tra" })).toHaveCount(0);
  expect(posts).toHaveLength(1);

  await dialog(page).getByRole("button", { name: "Gửi lại (xác nhận lại)" }).click();
  await expect(dialog(page)).toContainText("Lần gửi trước chưa rõ kết quả");
  expect(posts).toHaveLength(1);
  await dialog(page).getByRole("button", { name: "Xác nhận gửi lại" }).click();
  await expect(page.getByText(`Đã đặt lại mật khẩu của ${target.username}.`)).toBeVisible();
  expect(posts).toHaveLength(2);
  expect(await loginStatus(target.username, next)).toBe(200);
});
