import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { JsonNumber, stringifyExact } from "../src/lib/exact-json";
import { addSkuUnit, createSku, createSkuRaw, ownerCredentials, readSkuUnits, uniqueSkuCode } from "./support/backend";
import { signIn } from "./support/ui";

/**
 * O4 (đợt 4.4a): số 18 chữ số đi qua trình duyệt -> proxy web -> Backend thật -> PostgreSQL rồi đọc lại đúng từng chữ số.
 * Tên `zz-` và SKU `ZZ-` để chạy sau cùng, không đẩy dữ liệu của test khác khỏi trang đầu.
 */
test.describe.configure({ mode: "serial" });

const ENTERED = "123456789012.123456";
const PRICE = "123456789012.123456";
const BASE = "123456789012123456"; // ENTERED × 1.000.000, lớn hơn 2^53
const HUGE_MIN = "9007199254740993"; // 2^53 + 1

const SHOWN_BASE = "123.456.789.012.123.456";
const SHOWN_DECIMAL = "123.456.789.012,123456";

let code: string;
let skuId: number;
let unitId: number;
let documentId: number;

const table = (page: Page, name: string) => page.getByRole("table", { name, exact: true });

/** Gọi qua proxy web bằng phiên của trình duyệt, trả nguyên văn thân phản hồi. */
const viaProxy = (page: Page, path: string, body?: string) =>
  page.evaluate(
    async ({ path, body }) => {
      const headers: Record<string, string> = { Accept: "application/json" };
      if (body !== undefined) {
        const me = (await (await fetch("/api/auth/me")).json()) as { id: number };
        headers["Content-Type"] = "application/json";
        headers["X-SI-User"] = String(me.id);
      }
      const response = await fetch(path, { method: body === undefined ? "GET" : "POST", headers, body });
      return { status: response.status, text: await response.text() };
    },
    { path, body },
  );

test.beforeAll(async () => {
  code = uniqueSkuCode("ZZ-O4");
  skuId = (await createSku({ code, name: `Hàng số lớn ${code}`, trackExpiry: false })).id;
  await addSkuUnit(skuId, "xe", 1_000_000);
  unitId = (await readSkuUnits(skuId)).find((unit) => unit.factor === 1_000_000)!.id;
});

test("gửi 18 chữ số qua proxy, Backend ghi và trả lại đúng từng chữ số", async ({ page }) => {
  await signIn(page, ownerCredentials());
  const body = stringifyExact({
    requestId: randomUUID(),
    confirmLargeQuantity: true,
    lines: [{ skuId, unitId, enteredQty: new JsonNumber(ENTERED), lotCode: "ZZ-LOT", unitCost: new JsonNumber(PRICE) }],
  });

  const created = await viaProxy(page, "/api/receipts", body);
  expect(created.status).toBe(201);
  documentId = (JSON.parse(created.text) as { id: number }).id;

  const lots = await viaProxy(page, `/api/inventory/lots?skuId=${skuId}`);
  expect(lots.text).toMatch(new RegExp(`"quantity":${BASE}[,}]`));
  expect(lots.text).toContain(PRICE);
  const detail = await viaProxy(page, `/api/documents/${documentId}`);
  expect(detail.text).toMatch(new RegExp(`"baseQty":${BASE}[,}]`));
  expect(detail.text).toContain(`"enteredQty":${ENTERED}`);
});

test("tồn, lô, sổ cái và chứng từ hiển thị đúng từng chữ số", async ({ page }) => {
  await signIn(page, ownerCredentials());

  await page.goto(`/inventory?q=${code}`);
  await expect(table(page, "Tồn kho theo SKU")).toContainText(SHOWN_BASE);

  await page.goto(`/inventory/${skuId}`);
  await expect(page.getByText(`${SHOWN_BASE} ml`).first()).toBeVisible();
  await expect(table(page, "Lô của SKU")).toContainText(SHOWN_BASE);
  await expect(table(page, "Lô của SKU")).toContainText(SHOWN_DECIMAL);

  await page.goto(`/inventory/${skuId}?view=ledger`);
  await expect(table(page, "Sổ cái biến động")).toContainText(`+${SHOWN_BASE}`);

  await page.goto(`/documents/${documentId}`);
  await expect(table(page, "Dòng hàng")).toContainText(`${SHOWN_DECIMAL} xe`);
  await expect(table(page, "Dòng hàng")).toContainText(`${SHOWN_BASE} ml`);
  await expect(table(page, "Dòng hàng")).toContainText(SHOWN_DECIMAL);
  await expect(table(page, "Biến động tồn kho")).toContainText(`+${SHOWN_BASE}`);
});

test("cảnh báo hiển thị đúng mức tối thiểu lớn hơn 2^53", async ({ page }) => {
  const alertCode = uniqueSkuCode("ZZ-MIN");
  const category = `ZZ ${alertCode}`;
  await createSkuRaw(
    `{"code":"${alertCode}","name":"Tối thiểu lớn ${alertCode}","category":"${category}","baseUnit":"ml","trackExpiry":false,"minStock":${HUGE_MIN}}`,
  );
  await signIn(page, ownerCredentials());

  await page.goto(`/alerts?type=OUT_OF_STOCK&category=${encodeURIComponent(category)}`);
  await expect(table(page, "Cảnh báo")).toContainText("9.007.199.254.740.993");
});

test("ID vượt ngưỡng an toàn bị chặn, không hiển thị dữ liệu đã làm tròn", async ({ page }) => {
  await signIn(page, ownerCredentials());
  // Backend thật không sinh được ID lớn như vậy: sửa phản hồi ngay tại trình duyệt để thử lớp chặn.
  await page.route(`**/api/documents/${documentId}`, async (route) => {
    const response = await route.fetch();
    const text = (await response.text()).replace(`"skuId":${skuId}`, `"skuId":${HUGE_MIN}`);
    await route.fulfill({ response, body: text });
  });

  await page.goto(`/documents/${documentId}`);
  await expect(page.getByText(`mã định danh ${HUGE_MIN}`)).toBeVisible();
  await expect(table(page, "Dòng hàng")).toHaveCount(0);
});
