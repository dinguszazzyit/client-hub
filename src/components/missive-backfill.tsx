"use client";

import { useState } from "react";

export function MissiveBackfill() {
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  async function run() {
    setPending(true);
    setMessage(null);
    const response = await fetch("/api/admin/missive-drafts", { method: "POST" });
    const body = (await response.json().catch(() => null)) as { error?: string; synced?: number; failed?: number; removed?: number } | null;
    setPending(false);
    if (!response.ok) {
      setMessage(body?.error || "Could not push drafts to Missive.");
      return;
    }
    setMessage(`Pushed ${body?.synced ?? 0} to Missive. ${body?.failed ?? 0} failed. Removed ${body?.removed ?? 0} leftover drafts.`);
  }

  return (
    <section className="mt-4 rounded-2xl border border-line bg-card px-4 py-4">
      <h2 className="font-display text-[26px]">Open drafts in Missive</h2>
      <p className="mt-1 text-sm text-[#6f675e]">Push Hub drafts that are not in Missive yet. Nothing is sent.</p>
      <button type="button" onClick={run} disabled={pending} className="mt-3 rounded-full bg-espresso px-3.5 py-2 text-sm text-[#f6f1ea] disabled:opacity-60">
        {pending ? "Pushing…" : "Push open drafts"}
      </button>
      {message ? <p className="mt-2 text-sm text-[#6f675e]">{message}</p> : null}
    </section>
  );
}
