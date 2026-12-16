import type { SupabaseClient } from "@supabase/supabase-js";

/** What the public `community_card` RPC returns — never email, phone or token. */
export interface PublicCard {
  full_name: string;
  member_no: string; // "OST-0100"
  specialization: string | null;
  joined_at: string;
  updated_at: string;
}

export async function fetchCard(supabase: SupabaseClient, cardId: string): Promise<PublicCard | null> {
  const { data, error } = await supabase.rpc("community_card", { c: cardId });
  if (error) {
    console.error("community_card failed —", error.message);
    return null;
  }
  return (data as PublicCard | null) ?? null;
}

/** A cache-busting version for image links: changes whenever the row does. */
export function cardVersion(updatedAt: string | null | undefined): string {
  const t = updatedAt ? Date.parse(updatedAt) : NaN;
  return Number.isNaN(t) ? "1" : String(Math.floor(t / 1000));
}

export type MemberCardImage = { view: string; download: string };
export type MemberCardImages = { card: MemberCardImage; story: MemberCardImage };

/** Relative image URLs for a card id — relative so they work on any deployment. */
export function memberCardImages(cardId: string, version = "1"): MemberCardImages {
  const u = (layout: "card" | "story", download: boolean) => {
    const q = new URLSearchParams();
    if (layout === "story") q.set("layout", "story");
    if (download) q.set("download", "1");
    q.set("v", version);
    return `/api/community/card/${encodeURIComponent(cardId)}?${q}`;
  };
  return { card: { view: u("card", false), download: u("card", true) }, story: { view: u("story", false), download: u("story", true) } };
}
