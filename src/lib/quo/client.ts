import { QuoRateLimiter } from "@/lib/quo/rate-limit";

const BASE = () => (process.env.QUO_API_BASE || "https://api.openphone.com").replace(/\/$/, "");
const defaultLimiter = new QuoRateLimiter();

export function quoConfigured() {
  return Boolean(process.env.QUO_API_KEY?.trim());
}

export type QuoPage = {
  items: Record<string, unknown>[];
  nextPageToken: string | null;
};

export async function quoFetch<T>(
  path: string,
  init?: { method?: string; body?: unknown },
  fetchImpl: typeof fetch = fetch,
  limiter: QuoRateLimiter = defaultLimiter,
): Promise<T> {
  const key = process.env.QUO_API_KEY?.trim();
  if (!key) throw new Error("QUO_API_KEY is not set");
  for (let attempt = 0; attempt < 4; attempt += 1) {
    await limiter.acquire();
    const response = await fetchImpl(`${BASE()}${path}`, {
      method: init?.method || "GET",
      headers: {
        Authorization: key,
        Accept: "application/json",
        ...(init?.body ? { "Content-Type": "application/json" } : {}),
      },
      body: init?.body ? JSON.stringify(init.body) : undefined,
    });
    const text = await response.text();
    if (response.status === 429 && attempt < 3) {
      const retryAfter = Number(response.headers.get("retry-after"));
      const ms = Number.isFinite(retryAfter) && retryAfter >= 0 ? retryAfter * 1000 : 250 * (attempt + 1);
      await limiter.sleep(ms);
      continue;
    }
    if (!response.ok) throw new Error(`Quo API ${response.status}: ${text.slice(0, 300)}`);
    return text ? (JSON.parse(text) as T) : ({} as T);
  }
  throw new Error("Quo API 429");
}

export function unwrapList(json: unknown): Record<string, unknown>[] {
  if (Array.isArray(json)) return json.filter((item) => item && typeof item === "object") as Record<string, unknown>[];
  if (json && typeof json === "object" && Array.isArray((json as { data?: unknown }).data)) {
    return ((json as { data: unknown[] }).data).filter((item) => item && typeof item === "object") as Record<string, unknown>[];
  }
  return [];
}

export function readQuoPage(json: unknown): QuoPage {
  const token =
    json && typeof json === "object" && !Array.isArray(json)
      ? (json as { nextPageToken?: unknown }).nextPageToken
      : null;
  return {
    items: unwrapList(json),
    nextPageToken: typeof token === "string" && token.trim() ? token.trim() : null,
  };
}

export async function listQuoPhoneNumbers(fetchImpl?: typeof fetch, limiter?: QuoRateLimiter) {
  const json = await quoFetch<unknown>("/v1/phone-numbers", undefined, fetchImpl, limiter);
  return unwrapList(json).flatMap((row) => {
    const id = stringField(row, "id");
    const number = stringField(row, "number") || stringField(row, "phoneNumber") || stringField(row, "formattedNumber");
    if (!id) return [];
    return [{ id, number }];
  });
}

export async function listQuoConversations(
  input: { phoneNumberId: string; pageToken?: string | null; updatedAfter?: string; maxResults?: number },
  fetchImpl?: typeof fetch,
  limiter?: QuoRateLimiter,
) {
  const params = new URLSearchParams({ maxResults: String(input.maxResults ?? 50) });
  params.append("phoneNumbers", input.phoneNumberId);
  if (input.pageToken) params.set("pageToken", input.pageToken);
  if (input.updatedAfter) params.set("updatedAfter", input.updatedAfter);
  const json = await quoFetch<unknown>(`/v1/conversations?${params.toString()}`, undefined, fetchImpl, limiter);
  return readQuoPage(json);
}

export async function listQuoMessages(
  input: { phoneNumberId: string; participant?: string; participants?: string[]; createdAfter?: string; pageToken?: string | null },
  fetchImpl?: typeof fetch,
  limiter?: QuoRateLimiter,
) {
  const page = await listQuoMessagePage(input, fetchImpl, limiter);
  return page.items;
}

export async function listQuoMessagePage(
  input: { phoneNumberId: string; participant?: string; participants?: string[]; createdAfter?: string; pageToken?: string | null },
  fetchImpl?: typeof fetch,
  limiter?: QuoRateLimiter,
) {
  const params = participantQuery(input.phoneNumberId, input.participants ?? (input.participant ? [input.participant] : []));
  if (input.createdAfter) params.set("createdAfter", input.createdAfter);
  if (input.pageToken) params.set("pageToken", input.pageToken);
  const json = await quoFetch<unknown>(`/v1/messages?${params.toString()}`, undefined, fetchImpl, limiter);
  return readQuoPage(json);
}

export async function listQuoCalls(
  input: { phoneNumberId: string; participant?: string; participants?: string[]; createdAfter?: string; pageToken?: string | null },
  fetchImpl?: typeof fetch,
  limiter?: QuoRateLimiter,
) {
  const page = await listQuoCallPage(input, fetchImpl, limiter);
  return page.items;
}

export async function listQuoCallPage(
  input: { phoneNumberId: string; participant?: string; participants?: string[]; createdAfter?: string; pageToken?: string | null },
  fetchImpl?: typeof fetch,
  limiter?: QuoRateLimiter,
) {
  const params = participantQuery(input.phoneNumberId, input.participants ?? (input.participant ? [input.participant] : []));
  if (input.createdAfter) params.set("createdAfter", input.createdAfter);
  if (input.pageToken) params.set("pageToken", input.pageToken);
  const json = await quoFetch<unknown>(`/v1/calls?${params.toString()}`, undefined, fetchImpl, limiter);
  return readQuoPage(json);
}

export async function listQuoContacts(
  input: { pageToken?: string | null; maxResults?: number } = {},
  fetchImpl?: typeof fetch,
  limiter?: QuoRateLimiter,
) {
  const params = new URLSearchParams({ maxResults: String(input.maxResults ?? 50) });
  if (input.pageToken) params.set("pageToken", input.pageToken);
  const json = await quoFetch<unknown>(`/v1/contacts?${params.toString()}`, undefined, fetchImpl, limiter);
  return readQuoPage(json);
}

export function parseQuoContact(row: Record<string, unknown>) {
  const fields =
    row.defaultFields && typeof row.defaultFields === "object" && !Array.isArray(row.defaultFields)
      ? (row.defaultFields as Record<string, unknown>)
      : row;
  return {
    phones: fieldValues(fields.phoneNumbers),
    emails: fieldValues(fields.emails),
    company: typeof fields.company === "string" && fields.company.trim() ? fields.company.trim() : null,
  };
}

export async function sendQuoMessage(input: { from: string; to: string; content: string }, fetchImpl?: typeof fetch, limiter?: QuoRateLimiter) {
  const json = await quoFetch<unknown>(
    "/v1/messages",
    { method: "POST", body: { content: input.content, from: input.from, to: [input.to] } },
    fetchImpl,
    limiter,
  );
  const record = unwrapList(json)[0] || (json && typeof json === "object" ? (json as Record<string, unknown>) : {});
  const data = record.data && typeof record.data === "object" ? (record.data as Record<string, unknown>) : record;
  const id = stringField(data, "id") || `quo-${Date.now()}`;
  return { id };
}

function participantQuery(phoneNumberId: string, participants: string[]) {
  const params = new URLSearchParams({ phoneNumberId, maxResults: "50" });
  for (const participant of participants) params.append("participants", participant);
  return params;
}

function fieldValues(value: unknown) {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) => {
    if (typeof item === "string" && item.trim()) return [item.trim()];
    if (item && typeof item === "object" && typeof (item as { value?: unknown }).value === "string") {
      const text = (item as { value: string }).value.trim();
      return text ? [text] : [];
    }
    return [];
  });
}

function stringField(row: Record<string, unknown>, key: string) {
  const value = row[key];
  return typeof value === "string" && value.trim() ? value.trim() : "";
}
