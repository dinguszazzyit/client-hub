export type SidebarClient = {
  id: string;
  name: string;
  squad: string;
  status: string;
  preferredChannel: string | null;
  ams: { id: string; name: string }[];
  channelNames: string[];
  needsReply: number;
  waiting7: number;
  waiting10: number;
  unread: boolean;
  unreadCount: number;
  hasMessages: boolean;
};

export type ClientFilters = {
  cq: string;
  am: string;
  squad: string;
  channel: string;
  unread: boolean;
  needsReply: boolean;
};

export function parseFilters(sp: { get(name: string): string | null }): ClientFilters {
  return {
    cq: (sp.get("cq") || "").trim(),
    am: sp.get("am") || "",
    squad: sp.get("squad") || "",
    channel: sp.get("channel") || "",
    unread: sp.get("unread") === "1",
    needsReply: sp.get("needsReply") === "1",
  };
}

export function parseFiltersRecord(
  sp: Record<string, string | string[] | undefined>,
): ClientFilters {
  const one = (key: string) => {
    const value = sp[key];
    return (Array.isArray(value) ? value[0] : value) || "";
  };
  return parseFilters({
    get(name: string) {
      return one(name) || null;
    },
  });
}

export function channelTokens(preferred: string | null | undefined) {
  if (!preferred) return [];
  return preferred
    .split(";")
    .map((part) => part.replace(/\(planned:\s*/gi, "").replace(/\)/g, "").trim())
    .filter((part) => part && part !== "-" && part.toLowerCase() !== "tbd");
}

export function applyClientFilters(clients: SidebarClient[], filters: ClientFilters) {
  const q = filters.cq.toLowerCase();
  return clients.filter((client) => {
    if (q && !client.name.toLowerCase().includes(q)) return false;
    if (filters.am && !client.ams.some((am) => am.id === filters.am)) return false;
    if (filters.squad && client.squad !== filters.squad) return false;
    if (filters.channel) {
      const wanted = filters.channel.toLowerCase();
      const names = client.channelNames.map((name) => name.toLowerCase());
      if (!names.includes(wanted)) return false;
    }
    if (filters.unread && !client.unread) return false;
    if (filters.needsReply && client.needsReply < 1) return false;
    return true;
  });
}

export const THREAD_FILTERS = ["unread", "waiting", "waiting7", "waiting10"] as const;
export type ThreadFilter = (typeof THREAD_FILTERS)[number];

export function parseThreadFilter(value: string | null | undefined): ThreadFilter | null {
  if (value === "unread" || value === "waiting" || value === "waiting7" || value === "waiting10") return value;
  return null;
}

export function threadFilterLabel(filter: ThreadFilter) {
  if (filter === "unread") return "Unread";
  if (filter === "waiting") return "Waiting";
  if (filter === "waiting7") return "Waiting 7+ days";
  return "Waiting 10+ days";
}

export function compareSquads(a: string, b: string) {
  const rank = (squad: string) => {
    const numbered = squad.match(/squad\s*(\d+)/i);
    if (numbered) return [0, Number(numbered[1]), squad] as const;
    if (/paused/i.test(squad)) return [3, 0, squad] as const;
    if (/hidden|legacy/i.test(squad)) return [4, 0, squad] as const;
    return [1, 0, squad] as const;
  };
  const left = rank(a);
  const right = rank(b);
  if (left[0] !== right[0]) return left[0] - right[0];
  if (left[1] !== right[1]) return left[1] - right[1];
  return left[2].localeCompare(right[2]);
}
