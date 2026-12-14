import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
      // Gói `server-only` cố ý ném lỗi ngoài môi trường server của Next.
      "server-only": fileURLToPath(new URL("./tests/unit/stubs/server-only.ts", import.meta.url)),
    },
  },
  test: {
    environment: "jsdom",
    include: ["tests/unit/**/*.test.{ts,tsx}"],
    setupFiles: ["tests/unit/setup.ts"],
    restoreMocks: true,
    // `ops/Test-Web.ps1` đặt biến này để đưa từng test vào báo cáo chung.
    reporters: process.env.UNIT_JUNIT_FILE
      ? ["default", ["junit", { outputFile: process.env.UNIT_JUNIT_FILE }]]
      : ["default"],
  },
});
