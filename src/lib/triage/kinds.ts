export const MARK_KINDS = ["promotion", "notification", "irrelevant"] as const;
export type MarkKind = (typeof MARK_KINDS)[number];

export const MARK_LABEL: Record<MarkKind, string> = {
  promotion: "Promotion",
  notification: "Notification",
  irrelevant: "Irrelevant",
};

export function isMarkKind(value: string): value is MarkKind {
  return (MARK_KINDS as readonly string[]).includes(value);
}
