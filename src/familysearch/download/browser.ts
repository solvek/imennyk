// An ImageGroup through the signed-in Chrome of the host: the list of frames is asked from inside a
// FamilySearch tab, and each full-size `dist.jpg` is fetched from the image server with the same
// Authorization header the viewer itself sends there. The header is read from the viewer's requests
// over DevTools and lives only in the memory of this process: never printed, never written.
import { z } from "zod";
import { classifyReply, type Frame, type ImageGroup } from "./download.ts";

const LIST = "https://www.familysearch.org/service/records/storage/dascloud/das/v2";
const IMAGES = "https://sg30p0.familysearch.org/service/records/storage/deepzoomcloud";
const HEADER_WAIT_MS = 25_000;

const TAB = z.object({
  id: z.string(),
  type: z.string().optional(),
  url: z.string().optional(),
  webSocketDebuggerUrl: z.string().optional(),
});
const MESSAGE = z.object({
  id: z.number().optional(),
  method: z.string().optional(),
  params: z.unknown().optional(),
  result: z.unknown().optional(),
});
const REQUEST = z.object({
  request: z.object({ url: z.string(), headers: z.record(z.string(), z.string()) }),
});
const EVALUATED = z.object({
  result: z.object({ value: z.unknown().optional() }).optional(),
  exceptionDetails: z.unknown().optional(),
});
const FRAMES = z.array(z.object({ apid: z.string(), name: z.string() }));

const isViewer = (url: string): boolean =>
  url.includes("familysearch.org/uk/ark:") || url.includes("familysearch.org/ark:");

/** The list of frames, run inside a FamilySearch tab so that it uses the session of the browser. */
const listScript = (dgs: string): string => `(async () => {
  const json = async (u) => {
    const r = await fetch(u, { headers: { Accept: "application/json" } });
    if (!r.ok) throw new Error("the list of frames answered HTTP " + r.status);
    return r.json();
  };
  const group = await json("${LIST}/dgs:${dgs}");
  const children = group.link?.find((l) => l.rel === "children")?.href;
  if (!children) throw new Error("no frames in the image group ${dgs}");
  const list = await json(children);
  return list.children
    .sort((a, b) => Number(a.order) - Number(b.order))
    .map(({ apid, name }) => ({ apid, name }));
})()`;

interface Viewer {
  readonly header: string;
  readonly frames: readonly Frame[];
}

/** Reads the header from a viewer tab (an open one, or a new one on the group) and lists the frames. */
async function readViewer(devtools: string, dgs: string): Promise<Viewer> {
  const tabs = z.array(TAB).parse(await (await fetch(`${devtools}/json/list`)).json());
  const open = tabs.find((t) => t.type === "page" && isViewer(t.url ?? ""));
  const tab =
    open ??
    TAB.parse(await (await fetch(`${devtools}/json/new?about:blank`, { method: "PUT" })).json());
  if (tab.webSocketDebuggerUrl === undefined) {
    throw new Error("the tab of Chrome is busy: close its DevTools window");
  }
  const ws = new WebSocket(tab.webSocketDebuggerUrl);
  try {
    await new Promise<void>((resolve, reject) => {
      ws.addEventListener("open", () => {
        resolve();
      });
      ws.addEventListener("error", () => {
        reject(new Error("cannot connect to Chrome DevTools"));
      });
    });
    let counter = 0;
    let timer: NodeJS.Timeout | undefined;
    const pending = new Map<number, (result: unknown) => void>();
    let found: (header: string) => void = () => undefined;
    const header = new Promise<string>((resolve, reject) => {
      found = resolve;
      timer = setTimeout(() => {
        reject(
          new Error(
            "the viewer asked for no image: sign in, open an image of the group in Chrome and retry",
          ),
        );
      }, HEADER_WAIT_MS);
    });
    // Awaited below; this keeps an early failure of another step from leaving it unhandled.
    header.catch(() => undefined);
    ws.addEventListener("message", (event: MessageEvent) => {
      const message = MESSAGE.parse(JSON.parse(String(event.data)));
      if (message.id !== undefined) {
        pending.get(message.id)?.(message.result);
        pending.delete(message.id);
        return;
      }
      if (message.method !== "Network.requestWillBeSent") return;
      const sent = REQUEST.safeParse(message.params);
      if (!sent.success || !sent.data.request.url.startsWith(IMAGES)) return;
      const { headers } = sent.data.request;
      const value = headers.Authorization ?? headers.authorization;
      if (value !== undefined) found(value);
    });
    const send = (method: string, params: Record<string, unknown> = {}): Promise<unknown> =>
      new Promise((resolve) => {
        counter += 1;
        pending.set(counter, resolve);
        ws.send(JSON.stringify({ id: counter, method, params }));
      });
    try {
      await send("Network.enable");
      if (open === undefined) {
        await send("Page.navigate", {
          url: `https://www.familysearch.org/uk/search/film/${dgs}?i=0`,
        });
      } else {
        await send("Page.reload");
      }
      const value = await header;
      const reply = EVALUATED.parse(
        await send("Runtime.evaluate", {
          expression: listScript(dgs),
          awaitPromise: true,
          returnByValue: true,
        }),
      );
      if (reply.exceptionDetails !== undefined) {
        throw new Error(`browser error: ${JSON.stringify(reply.exceptionDetails)}`);
      }
      const frames = FRAMES.parse(reply.result?.value).map(({ apid, name }) => ({
        name,
        url: `${IMAGES}/dz/v1/apid:${apid}/dist.jpg`,
      }));
      return { header: value, frames };
    } finally {
      clearTimeout(timer);
    }
  } finally {
    ws.close();
    if (open === undefined) await fetch(`${devtools}/json/close/${tab.id}`);
  }
}

/** Opens the image group `dgs` through the Chrome at `devtools`. */
export async function openImageGroup(dgs: string, devtools: string): Promise<ImageGroup> {
  const first = await readViewer(devtools, dgs);
  let { header } = first;
  return {
    frames: first.frames,
    fetch: async (frame) => {
      try {
        const reply = await fetch(frame.url, {
          headers: { Authorization: header, Accept: "image/jpeg,*/*" },
          signal: AbortSignal.timeout(120_000),
        });
        return classifyReply(
          reply.status,
          reply.headers.get("content-type") ?? "",
          new Uint8Array(await reply.arrayBuffer()),
          Number(reply.headers.get("retry-after")) || 0,
        );
      } catch (error) {
        const reason = error instanceof Error ? error.message : "no answer";
        return { kind: "failed", reason: `network error: ${reason}` };
      }
    },
    refresh: async () => {
      ({ header } = await readViewer(devtools, dgs));
    },
  };
}
