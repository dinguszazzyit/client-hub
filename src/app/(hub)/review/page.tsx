import { HubFrame } from "@/components/hub-frame";
import { getViewer } from "@/lib/viewer";
import { markThreadAsClient, quoParticipantPhones } from "@/lib/quo/assign";
import { prisma } from "@/lib/prisma";
import { revalidatePath } from "next/cache";

export const dynamic = "force-dynamic";

export default async function ReviewPage() {
  const viewer = await getViewer();
  if (viewer.kind !== "admin") {
    return (
      <HubFrame>
        <p className="p-8 text-sm text-[#6f675e]">Only admins can review mail that was not matched to a client.</p>
      </HubFrame>
    );
  }
  const threads = await prisma.thread.findMany({
    where: { classification: "not_client" },
    orderBy: { lastActivityAt: "desc" },
    take: 40,
    include: { messages: { orderBy: { sentAt: "desc" }, take: 1 } },
  });
  const clients = await prisma.client.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } });
  return (
    <HubFrame>
      <div className="mx-auto max-w-3xl px-4 py-6 md:px-8">
        <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-brass">Review</p>
        <h1 className="mt-1 font-display text-4xl">Not client</h1>
        <p className="mt-2 text-sm text-[#6f675e]">
          Promotions, pitches, and Quo numbers that are not on a client yet stay here. Assigning a Quo thread saves that number on the client. Nothing is deleted.
        </p>
        <ul className="mt-6 space-y-4">
          {threads.length === 0 ? <li className="text-sm text-[#6f675e]">Nothing waiting for review.</li> : null}
          {threads.map((thread) => {
            const sender = thread.messages[0]?.senderAddress || "unknown sender";
            const phones = thread.platform === "quo" ? quoParticipantPhones(thread) : [];
            return (
              <li key={thread.id} className="rounded-2xl border border-line bg-card p-4">
                <p className="font-medium">{thread.subject || "Untitled"}</p>
                <p className="mt-1 text-xs text-[#6f675e]">{phones.length > 0 ? phones.join(", ") : sender}</p>
                <p className="mt-1 text-xs text-[#8a8175]">
                  {thread.platform === "quo" ? "Quo · " : ""}
                  {thread.classificationReason}
                </p>
                <form
                  className="mt-3 flex flex-wrap items-center gap-2"
                  action={async (formData) => {
                    "use server";
                    const clientId = String(formData.get("clientId") || "");
                    const addDomain = formData.get("addDomain") === "on";
                    if (!clientId) return;
                    await markThreadAsClient({ threadId: thread.id, clientId, addDomain });
                    revalidatePath("/review");
                  }}
                >
                  <select name="clientId" className="rounded-lg border border-line bg-white px-2 py-1 text-sm" defaultValue="">
                    <option value="" disabled>
                      Choose client
                    </option>
                    {clients.map((client) => (
                      <option key={client.id} value={client.id}>
                        {client.name}
                      </option>
                    ))}
                  </select>
                  {thread.platform === "quo" ? (
                    <span className="text-xs text-[#6f675e]">Saves the number on the client</span>
                  ) : (
                    <label className="text-xs text-[#6f675e]">
                      <input type="checkbox" name="addDomain" className="mr-1" />
                      Add sender domain
                    </label>
                  )}
                  <button type="submit" className="rounded-full bg-espresso px-3 py-1.5 text-xs text-[#f6f1ea]">
                    Mark as client
                  </button>
                </form>
                <form
                  action={async () => {
                    "use server";
                    await prisma.thread.update({
                      where: { id: thread.id },
                      data: { classification: "not_client", classificationReason: "confirmed junk", classificationLocked: true },
                    });
                    revalidatePath("/review");
                  }}
                >
                  <button type="submit" className="mt-2 text-xs text-[#6f675e] underline">
                    Confirm junk
                  </button>
                </form>
              </li>
            );
          })}
        </ul>
      </div>
    </HubFrame>
  );
}
