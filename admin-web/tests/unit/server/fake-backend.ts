import { createServer, type IncomingHttpHeaders, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";

export type Seen = { method: string; url: string; headers: IncomingHttpHeaders; body: Buffer };

type Reply = (seen: Seen, response: ServerResponse) => void;

/** Server HTTP thật trên cổng ngẫu nhiên, đóng vai Backend trong test. Chỉ dùng cho test. */
export async function startFakeBackend() {
  const seen: Seen[] = [];
  let reply: Reply = (_, response) => response.writeHead(200, { "Content-Type": "application/json" }).end("{}");

  const server = createServer((request, response) => {
    const chunks: Buffer[] = [];
    request.on("data", (chunk: Buffer) => chunks.push(chunk));
    request.on("end", () => {
      const entry = { method: request.method ?? "", url: request.url ?? "", headers: request.headers, body: Buffer.concat(chunks) };
      seen.push(entry);
      reply(entry, response);
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));

  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    seen,
    respond(next: Reply) {
      reply = next;
    },
    close() {
      server.closeAllConnections();
      return new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}

export const APP = "http://localhost:3000";

export function fakeToken(sub: string): string {
  const part = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
  return `${part({ alg: "HS256" })}.${part({ sub })}.c2lnbmF0dXJl`;
}
