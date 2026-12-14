import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE } from "@/server/session";

/** Chỉ để tiện dùng: chưa có cookie thì về màn đăng nhập. Quyền thật do Backend kiểm ở mỗi request. */
export function proxy(request: NextRequest) {
  if (request.nextUrl.pathname === "/login" || request.cookies.has(SESSION_COOKIE)) return NextResponse.next();
  return NextResponse.redirect(new URL("/login", request.url));
}

export const config = {
  matcher: ["/((?!api/|bff/|_next/|favicon.ico).*)"],
};
