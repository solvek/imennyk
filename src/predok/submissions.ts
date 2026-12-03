// The upload routes of Predok (docs/changes/contracts/predok-api.md, section 4): the consent text,
// opening a submission, the signed upload of the file, confirming it. A refusal of a route is a
// PredokError with exit code 5 and the code the server gave as `reason`.
import { z } from "zod";
import type { Accept } from "../submit/check.ts";
import type { PredokClient } from "./client.ts";
import { PredokError } from "./errors.ts";
import { type Fetch, readJson, send } from "./http.ts";

const ConsentResponse = z.looseObject({
  version: z.string().min(1),
  text: z.string(),
  url: z.string().optional(),
  awards_enabled: z.boolean(),
  uploads_enabled: z.boolean().optional(),
  accept: z.looseObject({
    bank_versions: z.array(z.number().int()),
    max_bytes: z.number().int().positive(),
    max_unpacked_bytes: z.number().int().positive().optional(),
    min_sample: z.number().optional(),
    max_wer: z.number().optional(),
  }),
});

export interface Consent {
  readonly version: string;
  readonly text: string;
  readonly url: string | undefined;
  readonly awardsEnabled: boolean;
  /** False when the server says that it takes no files now. */
  readonly uploadsEnabled: boolean;
  readonly accept: Accept;
}

const ErrorBody = z.looseObject({
  error: z.string().optional(),
  message: z.string().optional(),
  version: z.string().nullable().optional(),
});

/** Statuses the contract names as «Predok did not accept the request» (exit code 5). */
const REFUSED = new Set([403, 409, 413, 422, 429]);

/** Reads the JSON answer of a route, or turns a refusal into the right error. */
async function answer<T>(response: Response, schema: z.ZodType<T>, what: string): Promise<T> {
  if (response.ok) return readJson(response, schema, what);
  let body: z.infer<typeof ErrorBody> = {};
  try {
    const parsed = ErrorBody.safeParse(await response.json());
    if (parsed.success) body = parsed.data;
  } catch {
    // An answer that is not JSON still has a status.
  }
  if (REFUSED.has(response.status)) {
    const reason = body.error ?? "refused";
    const current =
      reason === "consent_version" && typeof body.version === "string"
        ? ` The current version of the consent text is ${body.version}: read it again.`
        : "";
    throw new PredokError(
      "rejected",
      `${body.message ?? `Predok did not accept the request (HTTP ${String(response.status)})`}${current}`,
      {
        reason,
        status: response.status,
        ...(typeof body.version === "string" ? { version: body.version } : {}),
      },
    );
  }
  throw new PredokError(
    "failed",
    `${what}: Predok answered HTTP ${String(response.status)}${body.message === undefined ? "" : `: ${body.message}`}`,
  );
}

/** The consent text and what the server accepts. */
export async function readConsent(client: PredokClient, lang: string): Promise<Consent> {
  const response = await client.publicRequest(`/consent?lang=${encodeURIComponent(lang)}`);
  const body = await answer(response, ConsentResponse, "consent text");
  return {
    version: body.version,
    text: body.text,
    url: body.url,
    awardsEnabled: body.awards_enabled,
    uploadsEnabled: body.uploads_enabled ?? true,
    accept: {
      bankVersions: body.accept.bank_versions,
      maxBytes: body.accept.max_bytes,
      maxUnpackedBytes: body.accept.max_unpacked_bytes,
      minSample: body.accept.min_sample,
      maxWer: body.accept.max_wer,
    },
  };
}

const Opened = z.looseObject({
  id: z.number().int(),
  upload: z.looseObject({
    method: z.string().min(1),
    url: z.url(),
    headers: z.record(z.string(), z.string()).default({}),
    expires_at: z.string().optional(),
  }),
  awards_enabled: z.boolean().optional(),
});

export interface OpenRequest {
  readonly filename: string;
  readonly size: number;
  readonly sha256: string;
  readonly consentVersion: string;
}

export interface UploadTicket {
  readonly id: number;
  readonly method: string;
  readonly url: string;
  readonly headers: Readonly<Record<string, string>>;
}

/** Creates a submission of a bank and returns where to put the file. */
export async function openSubmission(
  client: PredokClient,
  request: OpenRequest,
): Promise<UploadTicket> {
  const response = await client.request("", {
    method: "POST",
    body: {
      kind: "bank",
      filename: request.filename,
      size: request.size,
      sha256: request.sha256,
      consent: { version: request.consentVersion, accepted: true },
    },
  });
  const opened = await answer(response, Opened, "opening the submission");
  return {
    id: opened.id,
    method: opened.upload.method,
    url: opened.upload.url,
    headers: opened.upload.headers,
  };
}

/**
 * Puts the file where the signed address says. The token of Predok does not go there: the storage
 * is another server, and the address itself is the permission. `Content-Length` is the exact size
 * of the body, which `fetch` sets from it.
 */
export async function putFile(
  fetchFn: Fetch,
  ticket: UploadTicket,
  bytes: Uint8Array,
): Promise<void> {
  const response = await send(fetchFn, ticket.url, {
    method: ticket.method,
    headers: { ...ticket.headers },
    body: bytes,
  });
  await response.body?.cancel();
  if (!response.ok) {
    throw new PredokError(
      "failed",
      `the storage did not take the file (HTTP ${String(response.status)}): send the package again`,
    );
  }
}

const Completed = z.looseObject({
  id: z.number().int(),
  state: z.string(),
  awards_enabled: z.boolean().optional(),
  reason: z.string().optional(),
  message: z.string().optional(),
  page: z.string().optional(),
});

export type Completed = z.infer<typeof Completed>;

/** Confirms the upload; the server checks that the file is there and its size is right. */
export async function completeSubmission(
  client: PredokClient,
  id: number,
  lang: string,
): Promise<Completed> {
  const response = await client.request(
    `/${String(id)}/complete?lang=${encodeURIComponent(lang)}`,
    {
      method: "POST",
    },
  );
  return answer(response, Completed, "completing the submission");
}
