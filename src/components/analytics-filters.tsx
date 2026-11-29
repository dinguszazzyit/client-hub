"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

const ranges = [
  { key: "7", label: "7 days" },
  { key: "30", label: "30 days" },
  { key: "90", label: "90 days" },
] as const;

export function AnalyticsFilters({
  range,
  from,
  to,
  amId,
  clientId,
  ams,
  clients,
}: {
  range: string;
  from: string;
  to: string;
  amId: string;
  clientId: string;
  ams: { id: string; name: string }[];
  clients: { id: string; name: string }[];
}) {
  const router = useRouter();
  const [customOpen, setCustomOpen] = useState(range === "custom");
  const [fromValue, setFromValue] = useState(from);
  const [toValue, setToValue] = useState(to);

  function go(next: { range?: string; from?: string; to?: string; am?: string; client?: string }) {
    const params = new URLSearchParams();
    const chosen = next.range ?? range;
    params.set("range", chosen);
    const start = next.from ?? fromValue;
    const end = next.to ?? toValue;
    if (chosen === "custom" && start && end) {
      params.set("from", start);
      params.set("to", end);
    }
    const am = next.am ?? amId;
    const client = next.client ?? clientId;
    if (am) params.set("am", am);
    if (client) params.set("client", client);
    router.push(`/admin/analytics?${params.toString()}`);
  }

  const pill = "rounded-full border border-line bg-card px-3.5 py-2 text-sm text-ink";
  const on = "rounded-full border border-espresso bg-espresso px-3.5 py-2 text-sm text-[#f6f1ea]";

  return (
    <div className="mt-5 flex flex-wrap items-center gap-2.5">
      {ranges.map((item) => (
        <button key={item.key} type="button" className={range === item.key ? on : pill} onClick={() => go({ range: item.key })}>
          {item.label}
        </button>
      ))}
      <button
        type="button"
        className={range === "custom" || customOpen ? on : pill}
        onClick={() => {
          setCustomOpen(true);
          if (fromValue && toValue) go({ range: "custom" });
        }}
      >
        Custom
      </button>
      {customOpen ? (
        <>
          <input
            type="date"
            aria-label="From"
            value={fromValue}
            onChange={(event) => {
              setFromValue(event.target.value);
              if (event.target.value && toValue) go({ range: "custom", from: event.target.value, to: toValue });
            }}
            className="rounded-full border border-line bg-card px-3 py-2 text-sm"
          />
          <input
            type="date"
            aria-label="To"
            value={toValue}
            onChange={(event) => {
              setToValue(event.target.value);
              if (fromValue && event.target.value) go({ range: "custom", from: fromValue, to: event.target.value });
            }}
            className="rounded-full border border-line bg-card px-3 py-2 text-sm"
          />
        </>
      ) : null}
      <select
        aria-label="Account manager"
        value={amId}
        onChange={(event) => go({ am: event.target.value })}
        className="rounded-full border border-line bg-card px-3.5 py-2 text-sm"
      >
        <option value="">All account managers</option>
        {ams.map((am) => (
          <option key={am.id} value={am.id}>
            {am.name}
          </option>
        ))}
      </select>
      <select
        aria-label="Client"
        value={clientId}
        onChange={(event) => go({ client: event.target.value })}
        className="rounded-full border border-line bg-card px-3.5 py-2 text-sm"
      >
        <option value="">All clients</option>
        {clients.map((client) => (
          <option key={client.id} value={client.id}>
            {client.name}
          </option>
        ))}
      </select>
    </div>
  );
}
