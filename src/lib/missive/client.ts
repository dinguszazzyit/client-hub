import { MissiveRateLimiter } from "@/lib/missive/rate-limit";
import type { MissiveHttp } from "@/lib/missive/types";

export class MissiveApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
    this.name = "MissiveApiError";
  }
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export function createMissiveClient(opts?: {
  token?: string;
  fetchImpl?: typeof fetch;
  limiter?: MissiveRateLimiter;
  maxAttempts?: number;
}): MissiveHttp {
  const token = opts?.token ?? process.env.MISSIVE_API_TOKEN?.trim() ?? "";
  const fetchImpl = opts?.fetchImpl ?? fetch;
  const limiter = opts?.limiter ?? new MissiveRateLimiter();
  const maxAttempts = opts?.maxAttempts ?? 6;
  const base = (process.env.MISSIVE_API_BASE || "https://public.missiveapp.com").replace(/\/$/, "");

  async function request<T>(path: string, init: { method: "GET" | "POST" | "PATCH" | "DELETE"; body?: unknown }): Promise<T> {
    if (!token) {
      throw new MissiveApiError(0, "MISSIVE_API_TOKEN is not set");
    }
    let lastError: Error | null = null;
    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      await limiter.acquire();
      const response = await fetchImpl(`${base}${path}`, {
        method: init.method,
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: "application/json",
          ...(init.body ? { "Content-Type": "application/json" } : {}),
        },
        body: init.body ? JSON.stringify(init.body) : undefined,
      });
      if (response.status === 429 || response.status >= 500) {
        const retryAfter = Number(response.headers.get("retry-after"));
        const backoff = Number.isFinite(retryAfter) && retryAfter > 0
          ? retryAfter * 1000
          : Math.min(30_000, 1000 * 2 ** attempt);
        lastError = new MissiveApiError(response.status, `Missive API ${response.status}; retrying`);
        await sleep(backoff);
        continue;
      }
      const text = await response.text();
      if (!response.ok) {
        throw new MissiveApiError(response.status, `Missive API ${response.status}: ${text.slice(0, 500)}`);
      }
      if (!text) return {} as T;
      return JSON.parse(text) as T;
    }
    throw lastError ?? new MissiveApiError(429, "Missive API rate limit retries exhausted");
  }

  return {
    get: (path) => request(path, { method: "GET" }),
    post: (path, body) => request(path, { method: "POST", body }),
    patch: (path, body) => request(path, { method: "PATCH", body }),
    delete: (path) => request(path, { method: "DELETE" }),
  };
}
