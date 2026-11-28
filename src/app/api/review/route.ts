import { getViewer } from "@/lib/viewer";
import { prisma } from "@/lib/prisma";
import { z } from "zod";

export const runtime = "nodejs";

const schema = z.object({
  threadId: z.string().min(1),
  action: z.enum(["client", "junk"]),
  clientId: z.string().optional(),
  addDomain: z.boolean().optional(),
});

export async function POST(request: Request) {
  const viewer = await getViewer();
  if (viewer.kind !== "admin") return Response.json({ error: "Admins only" }, { status: 403 });
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Invalid body" }, { status: 400 });
  const thread = await prisma.thread.findUnique({
    where: { id: parsed.data.threadId },
    include: { messages: { orderBy: { sentAt: "desc" }, take: 5 } },
  });
  if (!thread) return Response.json({ error: "Thread not found" }, { status: 404 });
  if (parsed.data.action === "junk") {
    await prisma.thread.update({
      where: { id: thread.id },
      data: { classification: "not_client", classificationReason: "confirmed junk", classificationLocked: true },
    });
    return Response.json({ ok: true });
  }
  if (!parsed.data.clientId) return Response.json({ error: "clientId is required" }, { status: 400 });
  await prisma.thread.update({
    where: { id: thread.id },
    data: {
      clientId: parsed.data.clientId,
      classification: "client",
      classificationReason: "marked by admin",
      classificationLocked: true,
    },
  });
  if (parsed.data.addDomain) {
    const sender = thread.messages.find((message) => message.direction === "inbound" && message.senderAddress)?.senderAddress;
    const domain = sender?.split("@")[1]?.toLowerCase();
    if (domain) {
      await prisma.clientDomain.upsert({
        where: { clientId_domain: { clientId: parsed.data.clientId, domain } },
        create: { clientId: parsed.data.clientId, domain },
        update: {},
      });
    }
  }
  return Response.json({ ok: true });
}
