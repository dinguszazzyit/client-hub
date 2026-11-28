const BASE = () => (process.env.QUO_API_BASE || "https://api.openphone.com").replace(/\/$/, "");

export function quoConfigured() {
  return Boolean(process.env.QUO_API_KEY?.trim());
}

export async function quoFetch<T>(path: string, init?: { method?: string; body?: unknown }, fetchImpl: typeof fetch = fetch): Promise<T> {
  const key = process.env.QUO_API_KEY?.trim();
  if (!key) throw new Error("QUO_API_KEY is not set");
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
  if (!response.ok) throw new Error(`Quo API ${response.status}: ${text.slice(0, 300)}`);
  return text ? (JSON.parse(text) as T) : ({} as T);
}

export function unwrapList(json: unknown): Record<string, unknown>[] {
  if (Array.isArray(json)) return json.filter((item) => item && typeof item === "object") as Record<string, unknown>[];
  if (json && typeof json === "object" && Array.isArray((json as { data?: unknown }).data)) {
    return ((json as { data: unknown[] }).data).filter((item) => item && typeof item === "object") as Record<string, unknown>[];
  }
  return [];
}

export async function listQuoPhoneNumbers(fetchImpl?: typeof fetch) {
  const json = await quoFetch<unknown>("/v1/phone-numbers", undefined, fetchImpl);
  return unwrapList(json).flatMap((row) => {
    const id = stringField(row, "id");
    const number = stringField(row, "number") || stringField(row, "phoneNumber") || stringField(row, "formattedNumber");
    if (!id) return [];
    return [{ id, number }];
  });
}

export async function listQuoMessages(input: { phoneNumberId: string; participant: string; createdAfter?: string }, fetchImpl?: typeof fetch) {
  const params = new URLSearchParams({
    phoneNumberId: input.phoneNumberId,
    participants: input.participant,
    maxResults: "50",
  });
  if (input.createdAfter) params.set("createdAfter", input.createdAfter);
  const json = await quoFetch<unknown>(`/v1/messages?${params.toString()}`, undefined, fetchImpl);
  return unwrapList(json);
}

export async function listQuoCalls(input: { phoneNumberId: string; participant: string; createdAfter?: string }, fetchImpl?: typeof fetch) {
  const params = new URLSearchParams({
    phoneNumberId: input.phoneNumberId,
    participants: input.participant,
    maxResults: "50",
  });
  if (input.createdAfter) params.set("createdAfter", input.createdAfter);
  const json = await quoFetch<unknown>(`/v1/calls?${params.toString()}`, undefined, fetchImpl);
  return unwrapList(json);
}

export async function sendQuoMessage(input: { from: string; to: string; content: string }, fetchImpl?: typeof fetch) {
  const json = await quoFetch<unknown>(
    "/v1/messages",
    { method: "POST", body: { content: input.content, from: input.from, to: [input.to] } },
    fetchImpl,
  );
  const record = unwrapList(json)[0] || (json && typeof json === "object" ? (json as Record<string, unknown>) : {});
  const data = record.data && typeof record.data === "object" ? (record.data as Record<string, unknown>) : record;
  const id = stringField(data, "id") || `quo-${Date.now()}`;
  return { id };
}

function stringField(row: Record<string, unknown>, key: string) {
  const value = row[key];
  return typeof value === "string" && value.trim() ? value.trim() : "";
}
