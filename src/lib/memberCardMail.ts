import { createAdminClient } from "@/lib/supabase/admin";
import { publicClient } from "@/lib/supabase/public";
import { emailConfigured, renderCardEmail, sendEmail, type CardEmailKind, type SendResult } from "@/lib/email";
import { renderMemberCardPng } from "@/lib/memberCard";
import { cardVersion, fetchCard } from "@/lib/memberCardData";

// Sending the membership card by email. Server-only.
//
// The card goes out three ways — see CardEmailKind in lib/email.ts. Each sends
// the card as an image in the body (linked to the card page) and as a PNG
// attachment, then stamps `card_sent_at`, which is both the "already has their
// card" marker for the dashboard's send-to-existing-members run and the
// throttle on repeat form submissions.

/** A repeat form submission re-sends the card at most this often per address. */
export const RESEND_COOLDOWN_MS = 60 * 60 * 1000;

interface CardRecipient {
  email: string;
  full_name: string;
  token: string;
  card_id: string;
}

function admin() {
  try {
    return createAdminClient();
  } catch (err) {
    console.error("member card mail: no service-role client —", (err as Error).message);
    return null;
  }
}

/** Draw the card, mail it, and on success stamp card_sent_at. */
export async function sendCardEmail(kind: CardEmailKind, r: CardRecipient): Promise<SendResult> {
  if (!emailConfigured()) return { ok: false, error: "RESEND_API_KEY غير مضبوط" };

  // The public read, not the row we were handed: it is exactly what the card
  // page and image route will show, including the version for the image URL.
  const supabase = publicClient();
  const card = supabase ? await fetchCard(supabase, r.card_id) : null;
  if (!card) return { ok: false, error: "card_not_found" };

  const png = renderMemberCardPng(
    { fullName: card.full_name, memberNo: card.member_no, joinedAt: card.joined_at, specialization: card.specialization },
    { layout: "card", showDate: true, showSpecialization: true },
  );

  const mail = renderCardEmail(kind, {
    full_name: card.full_name,
    token: r.token,
    member_no: card.member_no,
    card_id: r.card_id,
    version: cardVersion(card.updated_at),
  });

  const sent = await sendEmail({
    to: r.email,
    ...mail,
    attachments: [{ filename: `ostath-${card.member_no}.png`, content: png.toString("base64") }],
  });

  if (sent.ok && kind !== "again") {
    // "again" already stamped the row when it claimed the send (see below).
    const db = admin();
    if (db) {
      const { error } = await db
        .from("community_members")
        .update({ card_sent_at: new Date().toISOString(), card_send_error: null })
        .eq("card_id", r.card_id);
      if (error) console.error("member card mail: could not stamp card_sent_at —", error.message);
    }
  }
  return sent;
}

/**
 * Someone sent the join form with an address that is already a member: mail
 * that member their card — to their own address, never to the submitter's
 * screen — unless it went out within the last hour.
 *
 * The claim is one conditional UPDATE, so two submissions racing each other
 * cannot both win and send twice.
 */
export async function resendCardOnRepeat(email: string): Promise<SendResult | null> {
  if (!emailConfigured()) return null;
  const db = admin();
  if (!db) return null;

  const { data, error } = await db.rpc("community_card_claim_resend", {
    p_email: email,
    p_cooldown: `${Math.round(RESEND_COOLDOWN_MS / 1000)} seconds`,
  });

  if (error) {
    console.error("member card mail: claim failed —", error.message);
    return null;
  }
  const claimed = (Array.isArray(data) ? data[0] : data) as CardRecipient | undefined;
  if (!claimed) return null; // sent within the hour, blocked, or gone

  return sendCardEmail("again", claimed);
}
