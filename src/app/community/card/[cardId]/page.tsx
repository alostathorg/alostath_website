import Link from "next/link";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import PageShell from "@/components/PageShell";
import { publicClient } from "@/lib/supabase/public";
import { isUuid } from "@/lib/validate";
import { cardImageUrl } from "@/lib/email";
import { cardVersion, fetchCard, memberCardImages } from "@/lib/memberCardData";
import MemberCardActions from "@/components/MemberCardActions";

// بطاقة العضوية — the page a member lands on from the welcome email, and the
// link they share. Anyone with the link sees the name, number, specialization
// and join date the card already shows; nothing else.
export const dynamic = "force-dynamic";

type Props = { params: Promise<{ cardId: string }> };

async function load(cardId: string) {
  if (!isUuid(cardId)) return null;
  const supabase = publicClient();
  return supabase ? fetchCard(supabase, cardId) : null;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { cardId } = await params;
  const card = await load(cardId);
  if (!card) return { title: "بطاقة العضوية", robots: { index: false, follow: false } };
  const image = cardImageUrl(cardId, { version: cardVersion(card.updated_at) });
  const title = `${card.full_name} — عضو في مجتمع الأستاذ`;
  return {
    title,
    description: "مجتمعٌ يجمع معلّمي ومعلّمات الوطن. انضمّ أنت أيضاً.",
    robots: { index: false, follow: false },
    openGraph: { title, description: "انضمّ أنت أيضاً إلى مجتمع الأستاذ.", images: [{ url: image, width: 1586, height: 1000 }] },
    twitter: { card: "summary_large_image", title, images: [image] },
  };
}

export default async function MemberCardPage({ params }: Props) {
  const { cardId } = await params;
  const card = await load(cardId);
  if (!card) notFound();

  return (
    <PageShell overlayHeader={false}>
      <section className="cmc">
        <div className="cmc-head">
          <div className="eyebrow" style={{ color: "var(--gold-600)" }}>بطاقة العضوية · {card.member_no}</div>
          <h1>{card.full_name}</h1>
          <p>عضو في مجتمع الأستاذ — حمّل بطاقتك وشاركها مع زملائك.</p>
        </div>

        <MemberCardActions memberNo={card.member_no} images={memberCardImages(cardId, cardVersion(card.updated_at))} />

        <p className="cmc-foot">
          لست عضواً بعد؟ <Link href="/community#join">انضمّ إلى مجتمع الأستاذ</Link>
        </p>
      </section>
    </PageShell>
  );
}
