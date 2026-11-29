import { revalidateTag } from "next/cache";

export const SIDEBAR_CACHE_TAG = "sidebar-counts";

export function revalidateSidebar() {
  if (process.env.VITEST) return;
  try {
    revalidateTag(SIDEBAR_CACHE_TAG);
  } catch {
    // Scripts and tests have no Next.js cache store.
  }
}
