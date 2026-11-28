import { platformLabel } from "@/lib/constants";

const COLORS: Record<string, string> = {
  missive: "#5b4db7",
  email: "#5b4db7",
  slack: "#b13b5a",
  teams: "#3d4aa8",
  clickup: "#6d5bd0",
  asana: "#c4554a",
  fireflies: "#b7812e",
  sms: "#2b6b5d",
  monday: "#c4554a",
  notion: "#3f3a34",
  linear: "#3f4f8a",
};

export function PlatformIcon({ platform, className = "h-8 w-8" }: { platform: string; className?: string }) {
  const color = COLORS[platform] || "#6d645b";
  const letter = platformLabel(platform).slice(0, 1).toUpperCase();
  return (
    <span
      className={`${className} grid shrink-0 place-items-center rounded-full text-[11px] font-semibold text-white`}
      style={{ background: color }}
      title={platformLabel(platform)}
      aria-hidden
    >
      {letter}
    </span>
  );
}
