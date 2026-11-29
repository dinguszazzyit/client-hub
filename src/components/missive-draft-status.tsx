"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

export function MissiveDraftStatus({
  outboundId,
  status,
  error,
}: {
  outboundId: string;
  status: string | null;
  error?: string | null;
}) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  if (status !== "synced" && status !== "failed") return null;

  async function retry() {
    setPending(true);
    setMessage(null);
    const response = await fetch("/api/outbound/missive-sync", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ outboundId }),
    });
    const body = (await response.json().catch(() => null)) as { error?: string } | null;
    setPending(false);
    if (!response.ok) {
      setMessage(body?.error || "Could not retry the Missive draft.");
      return;
    }
    router.refresh();
  }

  if (status === "synced") {
    return <span className="rounded-full bg-[#e5f2ef] px-2 py-0.5 text-xs font-semibold text-moss">In Missive</span>;
  }

  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <span className="rounded-full bg-[#f6e4e0] px-2 py-0.5 text-xs font-semibold text-clay" title={error || undefined}>
        Missive sync failed
      </span>
      <button type="button" onClick={retry} disabled={pending} className="text-xs font-semibold text-brass disabled:opacity-50">
        {pending ? "Retrying…" : "Retry"}
      </button>
      {message ? <span className="text-xs text-clay">{message}</span> : null}
    </span>
  );
}
