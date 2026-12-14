import { withConfig } from "@/server/route";
import { handleLogin } from "@/server/session-handlers";

export const dynamic = "force-dynamic";

export function POST(request: Request) {
  return withConfig(request, (config) => handleLogin(request, config));
}
