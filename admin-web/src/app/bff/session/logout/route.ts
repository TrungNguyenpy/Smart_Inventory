import { withConfig } from "@/server/route";
import { handleLogout } from "@/server/session-handlers";

export const dynamic = "force-dynamic";

export function POST(request: Request) {
  return withConfig(request, (config) => handleLogout(request, config));
}
