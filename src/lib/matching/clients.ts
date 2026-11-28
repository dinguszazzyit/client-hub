import { GENERIC_DOMAINS } from "@/lib/constants";
import { agencyDomain } from "@/lib/env";
import { domainOf, normalizeKey } from "@/lib/text";

export type ClientRef = {
  id: string;
  name: string;
  missiveLabelName: string | null;
  missiveLabelId: string | null;
};

export type MatchResult = {
  client: ClientRef;
  via: "label" | "domain" | "name";
  labelId?: string;
};

export function buildMatcher(input: {
  clients: { client: ClientRef; domains: string[] }[];
  genericDomains?: Set<string>;
  agency?: string;
}) {
  const generic = input.genericDomains ?? GENERIC_DOMAINS;
  const agency = (input.agency ?? agencyDomain()).toLowerCase();
  const byLabelName = new Map<string, ClientRef[]>();
  const byLabelId = new Map<string, ClientRef>();
  const byName = new Map<string, ClientRef[]>();
  const domainToClients = new Map<string, ClientRef[]>();

  for (const row of input.clients) {
    const nameKey = normalizeKey(row.client.name);
    if (nameKey) {
      const named = byName.get(nameKey) ?? [];
      named.push(row.client);
      byName.set(nameKey, named);
    }
    if (row.client.missiveLabelName) {
      const key = normalizeKey(row.client.missiveLabelName);
      if (key) {
        const list = byLabelName.get(key) ?? [];
        list.push(row.client);
        byLabelName.set(key, list);
      }
    }
    if (row.client.missiveLabelId) {
      byLabelId.set(row.client.missiveLabelId, row.client);
    }
    for (const domain of row.domains) {
      const normalized = domain.trim().toLowerCase();
      if (!normalized) continue;
      const list = domainToClients.get(normalized) ?? [];
      list.push(row.client);
      domainToClients.set(normalized, list);
    }
  }

  const uniqueDomain = new Map<string, ClientRef>();
  for (const [domain, owners] of domainToClients) {
    if (owners.length === 1 && !generic.has(domain) && domain !== agency) {
      uniqueDomain.set(domain, owners[0]);
    }
  }

  function matchDomain(emails: string[]): MatchResult | null {
    const hits = new Map<string, ClientRef>();
    for (const email of emails) {
      const domain = domainOf(email);
      if (!domain) continue;
      const client = uniqueDomain.get(domain);
      if (client) hits.set(client.id, client);
    }
    if (hits.size !== 1) return null;
    return { client: [...hits.values()][0], via: "domain" };
  }

  return {
    match(args: {
      labels?: { id?: string | null; name?: string | null }[];
      emails?: string[];
      name?: string | null;
    }): MatchResult | null {
      for (const label of args.labels ?? []) {
        if (label.id && byLabelId.has(label.id)) {
          return { client: byLabelId.get(label.id)!, via: "label", labelId: label.id };
        }
      }
      for (const label of args.labels ?? []) {
        if (!label.name) continue;
        const hits = byLabelName.get(normalizeKey(label.name)) ?? [];
        if (hits.length === 1) {
          return { client: hits[0], via: "label", labelId: label.id || undefined };
        }
      }
      if (args.name) {
        const hits = byName.get(normalizeKey(args.name)) ?? [];
        if (hits.length === 1) return { client: hits[0], via: "name" };
      }
      return matchDomain(args.emails ?? []);
    },
  };
}
