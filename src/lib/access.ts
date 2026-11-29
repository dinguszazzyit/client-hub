import { prisma } from "@/lib/prisma";
import { agencyDomain } from "@/lib/env";

export type Viewer =
  | { kind: "anonymous" }
  | { kind: "unassigned"; email: string }
  | { kind: "am"; email: string; amId: string; clientIds: string[] }
  | { kind: "admin"; email: string; amId: string | null };

export type AccessScope = { kind: "all" } | { kind: "clients"; ids: string[] } | { kind: "none" };

const NO_CLIENT = "__no_client__";

export function adminEmails() {
  return (process.env.ADMIN_EMAILS || "")
    .split(",")
    .map((email) => email.trim().toLowerCase())
    .filter((email) => email.includes("@"));
}

export function isAgencyEmail(email: string) {
  const domain = agencyDomain();
  return Boolean(domain) && email.trim().toLowerCase().endsWith(`@${domain}`);
}

export async function resolveViewer(email: string): Promise<Viewer> {
  const normalized = email.trim().toLowerCase();
  const am = await prisma.am.findUnique({
    where: { email: normalized },
    include: { clients: { select: { clientId: true } } },
  });
  const admin = adminEmails().includes(normalized) || am?.role === "admin";
  if (admin) return { kind: "admin", email: normalized, amId: am?.id ?? null };
  if (!am) return { kind: "unassigned", email: normalized };
  return { kind: "am", email: normalized, amId: am.id, clientIds: am.clients.map((link) => link.clientId) };
}

export function scopeFromViewer(viewer: Viewer): AccessScope {
  if (viewer.kind === "admin") return { kind: "all" };
  if (viewer.kind === "am") return { kind: "clients", ids: viewer.clientIds };
  return { kind: "none" };
}

export function canAccessClient(scope: AccessScope, clientId: string) {
  if (scope.kind === "all") return true;
  if (scope.kind === "none") return false;
  return scope.ids.includes(clientId);
}

export function clientWhere(scope: AccessScope): { id?: { in: string[] } } {
  if (scope.kind === "all") return {};
  if (scope.kind === "none" || scope.ids.length === 0) return { id: { in: [NO_CLIENT] } };
  return { id: { in: scope.ids } };
}

export function clientIdWhere(scope: AccessScope): { clientId: { in: string[] } } | Record<string, never> {
  if (scope.kind === "all") return {};
  if (scope.kind === "none" || scope.ids.length === 0) return { clientId: { in: [NO_CLIENT] } };
  return { clientId: { in: scope.ids } };
}

export function adminStatus(viewer: Viewer): 200 | 401 | 403 {
  if (viewer.kind === "anonymous") return 401;
  if (viewer.kind !== "admin") return 403;
  return 200;
}

export function canApproveClient(viewer: Viewer, clientId: string) {
  if (!isAgencyEmail(viewer.kind === "anonymous" ? "" : viewer.email)) return false;
  return canAccessClient(scopeFromViewer(viewer), clientId);
}
