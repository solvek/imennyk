// The loopback receiver of the login (RFC 8252 §7.3): an HTTP server on 127.0.0.1 and a free port
// that takes the first return of the browser to /callback.
import { createServer } from "node:http";

export type LoopbackResult =
  | { readonly kind: "code"; readonly code: string; readonly state: string | undefined }
  | { readonly kind: "error"; readonly error: string; readonly state: string | undefined };

export interface LoopbackReceiver {
  /** `http://127.0.0.1:<port>/callback`. */
  readonly redirectUri: string;
  /** The first return of the browser. */
  readonly result: Promise<LoopbackResult>;
  close(): Promise<void>;
}

export type StartLoopback = () => Promise<LoopbackReceiver>;

const PAGE = `<!doctype html><meta charset="utf-8"><title>Іменник</title>
<p>Іменник отримав відповідь Предка. Це вікно можна закрити.</p>`;

/** Starts the receiver on 127.0.0.1 and a port the system picks. */
export const startLoopback: StartLoopback = () =>
  new Promise((resolveStart, rejectStart) => {
    let deliver: (result: LoopbackResult) => void = () => undefined;
    const result = new Promise<LoopbackResult>((resolve) => {
      deliver = resolve;
    });
    let delivered = false;
    const server = createServer((request, response) => {
      const url = new URL(request.url ?? "/", "http://127.0.0.1");
      if (request.method !== "GET" || url.pathname !== "/callback" || delivered) {
        response.writeHead(404).end();
        return;
      }
      delivered = true;
      const state = url.searchParams.get("state") ?? undefined;
      const code = url.searchParams.get("code");
      deliver(
        code !== null && code !== ""
          ? { kind: "code", code, state }
          : { kind: "error", error: url.searchParams.get("error") ?? "no_code", state },
      );
      response
        .writeHead(200, { "content-type": "text/html; charset=utf-8", connection: "close" })
        .end(PAGE);
    });
    server.once("error", rejectStart);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      if (address === null || typeof address === "string") {
        server.close();
        rejectStart(new Error("loopback server has no port"));
        return;
      }
      resolveStart({
        redirectUri: `http://127.0.0.1:${String(address.port)}/callback`,
        result,
        close: () =>
          new Promise<void>((done) => {
            server.closeAllConnections();
            server.close(() => {
              done();
            });
          }),
      });
    });
  });
