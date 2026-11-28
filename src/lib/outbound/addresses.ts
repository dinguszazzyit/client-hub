/** Split a recipient field into distinct email addresses. Accepts a string, an array, or a comma-separated mix. */
export function splitAddresses(value: unknown): string[] {
  const parts: string[] = [];
  const push = (raw: string) => {
    for (const piece of raw.split(/[,;]/)) {
      const address = piece.trim().replace(/^<|>$/g, "");
      if (address.includes("@")) parts.push(address);
    }
  };
  if (typeof value === "string") push(value);
  else if (Array.isArray(value)) {
    for (const item of value) if (typeof item === "string") push(item);
  }
  const seen = new Set<string>();
  return parts.filter((address) => {
    const key = address.toLowerCase();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export function joinAddresses(addresses: string[]) {
  return splitAddresses(addresses).join(", ");
}

/** Turn a literal backslash-n that was stored as text into a real line break. */
export function unescapeNewlines(value: string | null | undefined) {
  return (value ?? "").replace(/\\n/g, "\n");
}
