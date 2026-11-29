"use client";

import { useState } from "react";
import { formatClock } from "@/lib/sla/clock";
import type { SlaSettingsView } from "@/lib/sla/settings";

const DAYS = [
  { id: 1, label: "Mon" },
  { id: 2, label: "Tue" },
  { id: 3, label: "Wed" },
  { id: 4, label: "Thu" },
  { id: 5, label: "Fri" },
  { id: 6, label: "Sat" },
  { id: 7, label: "Sun" },
];

export function SlaSettingsForm({
  settings,
  ams,
  clients,
}: {
  settings: SlaSettingsView;
  ams: { id: string; name: string }[];
  clients: { id: string; name: string }[];
}) {
  const [hours, setHours] = useState(String(settings.hours));
  const [near, setNear] = useState(String(settings.nearBreachPercent));
  const [days, setDays] = useState<number[]>(settings.businessDays);
  const [start, setStart] = useState(formatClock(settings.startMinute));
  const [end, setEnd] = useState(formatClock(settings.endMinute));
  const [timezone, setTimezone] = useState(settings.timezone);
  const [amRows, setAmRows] = useState(settings.amOverrides.map((row) => ({ amId: row.amId, hours: String(row.hours) })));
  const [clientRows, setClientRows] = useState(settings.clientOverrides.map((row) => ({ clientId: row.clientId, hours: String(row.hours) })));
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  function toggleDay(day: number) {
    setDays((current) => (current.includes(day) ? current.filter((item) => item !== day) : [...current, day].sort((a, b) => a - b)));
  }

  async function save() {
    setSaving(true);
    setError(null);
    setMessage(null);
    const response = await fetch("/api/admin/sla", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        hours: Number(hours),
        nearBreachPercent: Number(near),
        businessDays: days,
        start,
        end,
        timezone,
        amOverrides: amRows.filter((row) => row.amId).map((row) => ({ amId: row.amId, hours: Number(row.hours) })),
        clientOverrides: clientRows.filter((row) => row.clientId).map((row) => ({ clientId: row.clientId, hours: Number(row.hours) })),
      }),
    });
    const body = (await response.json().catch(() => null)) as { error?: string } | null;
    setSaving(false);
    if (!response.ok) {
      setError(body?.error || "Could not save the reply window.");
      return;
    }
    setMessage("Saved. The dashboards use this window now.");
  }

  const warnHours = Number(hours);
  const warnAt = Number.isFinite(warnHours) ? Math.round((warnHours * Number(near)) / 100 * 10) / 10 : null;

  return (
    <div data-testid="sla-settings">
      <section className="mb-4 rounded-[18px] border border-line bg-card px-5 py-5">
        <h2 className="font-display text-2xl">Studio default</h2>
        <p className="mb-4 mt-1.5 text-sm text-[#6f675e]">Used for every client who does not have their own window.</p>
        <label className="mb-3 block text-[13px] text-[#6f675e]">
          First reply within
          <input value={hours} onChange={(event) => setHours(event.target.value)} inputMode="numeric" className={field} />
          <span className="mt-1 block text-xs text-[#8a8175]">Business hours</span>
        </label>
        <label className="block text-[13px] text-[#6f675e]">
          Warn me when this much of the window is gone
          <input value={near} onChange={(event) => setNear(event.target.value)} inputMode="numeric" className={field} />
          <span className="mt-1 block text-xs text-[#8a8175]">Percent</span>
        </label>
        {warnAt != null ? (
          <p className="mt-2 text-[13px] text-[#8a8175]">
            At {near}%, a {hours || "—"}-hour window turns “due soon” after {warnAt} business hours.
          </p>
        ) : null}
      </section>

      <section className="mb-4 rounded-[18px] border border-line bg-card px-5 py-5">
        <h2 className="font-display text-2xl">When the clock runs</h2>
        <p className="mb-4 mt-1.5 text-sm text-[#6f675e]">Nights and weekends do not count, unless you turn those days on. A message at 5:30pm Friday is still on time if we reply Monday morning.</p>
        <p className="text-[13px] text-[#6f675e]">Days</p>
        <div className="mt-1.5 flex flex-wrap gap-2">
          {DAYS.map((day) => {
            const selected = days.includes(day.id);
            return (
              <button
                key={day.id}
                type="button"
                aria-pressed={selected}
                onClick={() => toggleDay(day.id)}
                className={`rounded-full border px-3 py-1.5 text-sm ${selected ? "border-espresso bg-espresso text-[#f6f1ea]" : "border-line bg-white text-[#8a8175]"}`}
              >
                {day.label}
              </button>
            );
          })}
        </div>
        <div className="mt-3 grid gap-3 sm:grid-cols-3">
          <label className="text-[13px] text-[#6f675e]">
            Start
            <input value={start} onChange={(event) => setStart(event.target.value)} className={field} />
          </label>
          <label className="text-[13px] text-[#6f675e]">
            End
            <input value={end} onChange={(event) => setEnd(event.target.value)} className={field} />
          </label>
          <label className="text-[13px] text-[#6f675e]">
            Timezone
            <input value={timezone} onChange={(event) => setTimezone(event.target.value)} className={field} />
          </label>
        </div>
      </section>

      <section className="mb-4 rounded-[18px] border border-line bg-card px-5 py-5">
        <h2 className="font-display text-2xl">A different window for one person</h2>
        <p className="mb-3 mt-1.5 text-sm text-[#6f675e]">Overrides the studio default for every client that person owns, unless that client has its own window. If two people own a client and both have a window, the shorter one is used.</p>
        <OverrideTable
          headers={["Account manager", "First reply within"]}
          empty="Add someone only when their window should differ."
          rows={amRows}
          onHours={(index, value) => setAmRows((rows) => rows.map((row, i) => (i === index ? { ...row, hours: value } : row)))}
          onTarget={(index, value) => setAmRows((rows) => rows.map((row, i) => (i === index ? { ...row, amId: value } : row)))}
          onRemove={(index) => setAmRows((rows) => rows.filter((_, i) => i !== index))}
          options={ams.map((am) => ({ id: am.id, name: am.name }))}
          targetLabel="Account manager"
        />
        <button type="button" className="mt-3 text-sm font-semibold text-brass" onClick={() => setAmRows((rows) => [...rows, { amId: "", hours: hours || "4" }])}>
          Add an account manager
        </button>
      </section>

      <section className="mb-4 rounded-[18px] border border-line bg-card px-5 py-5">
        <h2 className="font-display text-2xl">A different window for one client</h2>
        <p className="mb-3 mt-1.5 text-sm text-[#6f675e]">This wins over both the account manager and the studio default.</p>
        <OverrideTable
          headers={["Client", "First reply within"]}
          empty="No client has their own window."
          rows={clientRows.map((row) => ({ amId: row.clientId, hours: row.hours }))}
          onHours={(index, value) => setClientRows((rows) => rows.map((row, i) => (i === index ? { ...row, hours: value } : row)))}
          onTarget={(index, value) => setClientRows((rows) => rows.map((row, i) => (i === index ? { ...row, clientId: value } : row)))}
          onRemove={(index) => setClientRows((rows) => rows.filter((_, i) => i !== index))}
          options={clients.map((client) => ({ id: client.id, name: client.name }))}
          targetLabel="Client"
        />
        <button type="button" className="mt-3 text-sm font-semibold text-brass" onClick={() => setClientRows((rows) => [...rows, { clientId: "", hours: hours || "4" }])}>
          Add a client
        </button>
      </section>

      <button type="button" onClick={save} disabled={saving} className="rounded-full bg-espresso px-[18px] py-2.5 text-sm text-[#f6f1ea] disabled:opacity-60">
        {saving ? "Saving…" : "Save reply window"}
      </button>
      {message ? <p className="mt-2 text-sm text-moss">{message}</p> : null}
      {error ? <p className="mt-2 text-sm text-clay">{error}</p> : null}
    </div>
  );
}

const field = "mt-1.5 w-full rounded-[10px] border border-line bg-white px-3 py-2.5 text-[15px] text-ink outline-none";

function OverrideTable({
  headers,
  empty,
  rows,
  options,
  targetLabel,
  onTarget,
  onHours,
  onRemove,
}: {
  headers: [string, string];
  empty: string;
  rows: { amId: string; hours: string }[];
  options: { id: string; name: string }[];
  targetLabel: string;
  onTarget: (index: number, value: string) => void;
  onHours: (index: number, value: string) => void;
  onRemove: (index: number) => void;
}) {
  return (
    <>
      <table className="w-full border-collapse text-left">
        <thead>
          <tr className="text-[12px] uppercase tracking-wide text-[#6f675e]">
            <th className="px-2 py-2.5 font-medium">{headers[0]}</th>
            <th className="px-2 py-2.5 font-medium">{headers[1]}</th>
            <th className="px-2 py-2.5 font-medium" />
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 ? (
            <tr className="border-t border-line text-sm text-[#8a8175]">
              <td className="px-2 py-2.5" colSpan={3}>{empty}</td>
            </tr>
          ) : (
            rows.map((row, index) => (
              <tr key={`${row.amId}-${index}`} className="border-t border-line text-sm">
                <td className="px-2 py-2">
                  <select aria-label={targetLabel} value={row.amId} onChange={(event) => onTarget(index, event.target.value)} className="w-full rounded-lg border border-line bg-white px-2 py-1.5">
                    <option value="">Choose</option>
                    {options.map((option) => (
                      <option key={option.id} value={option.id}>{option.name}</option>
                    ))}
                  </select>
                </td>
                <td className="px-2 py-2">
                  <input aria-label="Business hours" value={row.hours} onChange={(event) => onHours(index, event.target.value)} className="w-28 rounded-lg border border-line bg-white px-2 py-1.5" />
                </td>
                <td className="px-2 py-2 text-right">
                  <button type="button" className="text-xs text-[#8a8175] underline-offset-2 hover:underline" onClick={() => onRemove(index)}>
                    Remove
                  </button>
                </td>
              </tr>
            ))
          )}
        </tbody>
      </table>
    </>
  );
}
