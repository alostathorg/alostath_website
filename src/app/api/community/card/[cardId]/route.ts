import { publicClient } from "@/lib/supabase/public";
import { isUuid } from "@/lib/validate";
import { renderMemberCardPng, type CardLayout } from "@/lib/memberCard";
import { fetchCard } from "@/lib/memberCardData";

// GET /api/community/card/<card_id>?layout=card|story[&download=1]
//
// The membership card as a PNG, drawn on demand and cached by the CDN — the
// welcome email, the card page, its share preview and its download buttons all
// point here. Nothing is stored: renaming a member in the dashboard changes
// `updated_at`, which every link carries as ?v=, so a fresh image is drawn.
export const runtime = "nodejs";

export async function GET(request: Request, { params }: { params: Promise<{ cardId: string }> }) {
  const { cardId } = await params;
  const url = new URL(request.url);
  const layout: CardLayout = url.searchParams.get("layout") === "story" ? "story" : "card";
  const download = url.searchParams.has("download");

  if (!isUuid(cardId)) return new Response("not found", { status: 404 });

  const supabase = publicClient();
  if (!supabase) return new Response("unavailable", { status: 503 });

  const card = await fetchCard(supabase, cardId);
  if (!card) {
    // Short cache so a card that was blocked (or never existed) isn't hammered.
    return new Response("not found", { status: 404, headers: { "Cache-Control": "public, s-maxage=300" } });
  }

  const png = renderMemberCardPng(
    { fullName: card.full_name, memberNo: card.member_no, joinedAt: card.joined_at, specialization: card.specialization },
    { layout, showDate: true, showSpecialization: true },
  );

  const headers: Record<string, string> = {
    "Content-Type": "image/png",
    // A day at the CDN, then served stale while it redraws. Links carry ?v=
    // (the row's updated_at), so an edit reaches people through a new URL.
    "Cache-Control": "public, max-age=3600, s-maxage=86400, stale-while-revalidate=604800",
    "X-Robots-Tag": "noindex",
  };
  if (download) {
    const name = `ostath-${card.member_no}${layout === "story" ? "-story" : ""}.png`;
    headers["Content-Disposition"] = `attachment; filename="${name}"`;
  }
  return new Response(new Uint8Array(png), { headers });
}
