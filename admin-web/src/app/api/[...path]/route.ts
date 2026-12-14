import { handleProxy } from "@/server/proxy-handler";
import { withConfig } from "@/server/route";

export const dynamic = "force-dynamic";

function handler(request: Request) {
  return withConfig(request, (config) => handleProxy(request, config));
}

export { handler as GET, handler as POST, handler as PUT, handler as PATCH };
