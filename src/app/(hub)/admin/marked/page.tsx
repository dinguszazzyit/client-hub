import { HubFrame } from "@/components/hub-frame";
import { adminStatus } from "@/lib/access";
import { prisma } from "@/lib/prisma";
import { MARK_KINDS, MARK_LABEL, isMarkKind } from "@/lib/triage/kinds";
import { formatAbsolute } from "@/lib/format";
import { getViewer } from "@/lib/viewer";
import { forbidden, redirect } from "next/navigation";
import Link from "next/link";

export const metadata = { title: "Not client mail" };

export default async function MarkedThreadsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const viewer = await getViewer();
  if (adminStatus(viewer) === 401) redirect("/login");
  if (adminStatus(viewer) === 403) forbidden();
  const params = await searchParams;
  const raw = (Array.isArray(params.kind) ? params.kind[0] : params.kind) || "";
  const kind = isMarkKind(raw) ? raw : null;
  const marks = await prisma.threadMark.findMany({
    where: kind ? { kind } : {},
    orderBy: { markedAt: "desc" },
    take: 100,
    include: { thread: { include: { client: true } } },
  });

  return (
    <HubFrame>
      <div className="mx-auto max-w-3xl px-4 py-8 md:px-10">
        <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-brass">Admins</p>
        <h1 className="mt-1 font-display text-4xl text-ink">Not client mail</h1>
        <p className="mt-2 text-[15px] leading-relaxed text-[#6f675e]">
          Threads an account manager set aside. They stay on the client page, and they are left out of waiting, reply time, and volume.
        </p>
        <div className="mt-5 flex flex-wrap gap-2">
          <Filter href="/admin/marked" label="All" on={!kind} />
          {MARK_KINDS.map((item) => (
            <Filter key={item} href={`/admin/marked?kind=${item}`} label={MARK_LABEL[item]} on={kind === item} />
          ))}
        </div>
        <ul className="mt-6 space-y-3">
          {marks.length === 0 ? <li className="text-sm text-[#6f675e]">Nothing is marked.</li> : null}
          {marks.map((mark) => (
            <li key={mark.id} className="rounded-2xl border border-line bg-card px-4 py-4">
              <p className="font-medium">{mark.thread.client?.name || "No client"}</p>
              <p className="mt-1 text-sm text-[#6f675e]">{mark.thread.subject || "Untitled thread"}</p>
              <p className="mt-2 text-sm">
                {isMarkKind(mark.kind) ? MARK_LABEL[mark.kind] : mark.kind} · {mark.markedByEmail} · {formatAbsolute(mark.markedAt)}
              </p>
              {mark.thread.client ? (
                <Link href={`/clients/${mark.thread.client.id}`} className="mt-2 inline-block text-sm font-semibold text-brass">
                  Open the client to undo
                </Link>
              ) : null}
            </li>
          ))}
        </ul>
      </div>
    </HubFrame>
  );
}

function Filter({ href, label, on }: { href: string; label: string; on: boolean }) {
  return (
    <Link href={href} className={`rounded-full px-3.5 py-2 text-sm ${on ? "bg-espresso text-[#f6f1ea]" : "border border-line bg-card text-ink"}`}>
      {label}
    </Link>
  );
}
