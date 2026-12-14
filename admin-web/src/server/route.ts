import "server-only";
import { ConfigError, loadConfig, type WebConfig } from "./config";
import { correlationIdOf } from "./http";
import { problem } from "./problem";

/** Nạp cấu hình cho route handler; sai cấu hình trả lỗi rõ ở log, không lộ giá trị ra client. */
export async function withConfig(request: Request, handle: (config: WebConfig) => Response | Promise<Response>): Promise<Response> {
  let config: WebConfig;
  try {
    config = loadConfig();
  } catch (error) {
    if (!(error instanceof ConfigError)) throw error;
    console.error(`[config] ${error.message}`);
    return problem(500, "WEB_CONFIG_ERROR", "Máy chủ web chưa được cấu hình đúng. Xem log của máy chủ web.", {
      instance: new URL(request.url).pathname,
      correlationId: correlationIdOf(request),
    });
  }
  return handle(config);
}
