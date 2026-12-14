import "server-only";

export type WebConfig = {
  backendUrl: string;
  appOrigins: string[];
};

export class ConfigError extends Error {}

function parseOrigin(name: string, value: string): string {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new ConfigError(`${name}: "${value}" không phải URL hợp lệ.`);
  }
  const bare = url.pathname === "/" && !url.search && !url.hash && !url.username && !url.password;
  if ((url.protocol !== "http:" && url.protocol !== "https:") || !bare) {
    throw new ConfigError(`${name}: chỉ nhận http(s)://host[:cổng], không kèm đường dẫn hay tài khoản.`);
  }
  return url.origin;
}

/** Đọc lúc có request (không phải lúc build). Thiếu cấu hình thì từ chối, không có giá trị mặc định. */
export function loadConfig(env: Record<string, string | undefined> = process.env): WebConfig {
  const backend = env.BACKEND_URL?.trim();
  if (!backend) throw new ConfigError("Thiếu BACKEND_URL (xem .env.local.example).");
  const origins = (env.APP_ORIGINS ?? "")
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
  if (origins.length === 0) throw new ConfigError("Thiếu APP_ORIGINS (xem .env.local.example).");
  return {
    backendUrl: parseOrigin("BACKEND_URL", backend),
    appOrigins: origins.map((item) => parseOrigin("APP_ORIGINS", item)),
  };
}
