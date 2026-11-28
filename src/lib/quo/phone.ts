export function normalizePhone(input: string | null | undefined) {
  if (!input) return null;
  const trimmed = input.trim();
  if (trimmed.startsWith("+")) {
    const digits = `+${trimmed.slice(1).replace(/\D/g, "")}`;
    return digits.length > 8 ? digits : null;
  }
  const digits = trimmed.replace(/\D/g, "");
  if (digits.length === 10) return `+1${digits}`;
  if (digits.length === 11 && digits.startsWith("1")) return `+${digits}`;
  if (digits.length > 8) return `+${digits}`;
  return null;
}
