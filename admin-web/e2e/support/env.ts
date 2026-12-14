export type E2eEnv = {
  backendUrl: string;
  ownerUsername: string;
  ownerPassword: string;
  webPort: number;
  webUrl: string;
  junitFile: string | undefined;
  browserChannel: string | undefined;
};

function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Thiếu biến môi trường ${name}. Chạy test đầu-cuối bằng ops/Test-Web.ps1.`);
  return value;
}

export function loadE2eEnv(): E2eEnv {
  // Test tạo tài khoản, đổi mật khẩu và khóa tài khoản; nhật ký kho không xóa được.
  // Vì vậy chỉ chạy khi người gọi xác nhận Backend và database là loại dùng một lần.
  if (process.env.E2E_DISPOSABLE !== "1") {
    throw new Error("Test đầu-cuối chỉ chạy với Backend và database dùng một lần (E2E_DISPOSABLE=1). Dùng ops/Test-Web.ps1.");
  }
  const webPort = Number(process.env.E2E_WEB_PORT ?? "3100");
  return {
    backendUrl: required("E2E_BACKEND_URL"),
    ownerUsername: required("E2E_OWNER_USERNAME"),
    ownerPassword: required("E2E_OWNER_PASSWORD"),
    webPort,
    webUrl: `http://127.0.0.1:${webPort}`,
    junitFile: process.env.E2E_JUNIT_FILE || undefined,
    browserChannel: process.env.E2E_BROWSER_CHANNEL || undefined,
  };
}
