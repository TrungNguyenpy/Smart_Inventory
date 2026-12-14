import { defineConfig, devices } from "@playwright/test";
import { loadE2eEnv } from "./e2e/support/env";

const env = loadE2eEnv();

/**
 * Test đầu-cuối: trình duyệt thật -> Next.js (bản build) -> Backend thật -> PostgreSQL dùng một lần.
 * Chạy qua `ops/Test-Web.ps1`; script đó dựng Backend, database và đặt các biến E2E_*.
 * Cần `npm run build` trước.
 */
export default defineConfig({
  testDir: "./e2e",
  outputDir: "./test-results",
  // Một Backend và một database chung: chạy tuần tự để kết quả ổn định.
  workers: 1,
  fullyParallel: false,
  forbidOnly: true,
  retries: 0,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: env.junitFile ? [["list"], ["junit", { outputFile: env.junitFile }]] : [["list"]],
  use: {
    baseURL: env.webUrl,
    locale: "vi-VN",
    // Không lưu trace/video: chúng chứa mật khẩu và cookie phiên.
    trace: "off",
    video: "off",
    screenshot: "only-on-failure",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"], channel: env.browserChannel } }],
  webServer: {
    command: `node node_modules/next/dist/bin/next start -H 127.0.0.1 -p ${env.webPort}`,
    url: `${env.webUrl}/login`,
    reuseExistingServer: false,
    timeout: 60_000,
    env: { BACKEND_URL: env.backendUrl, APP_ORIGINS: env.webUrl, NEXT_TELEMETRY_DISABLED: "1" },
  },
});
