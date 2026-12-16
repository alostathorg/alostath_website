"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { isAdmin } from "@/lib/supabase/auth";
import { emailConfigured, renderBroadcastEmail, sendBatch } from "@/lib/email";
import { latinDigitsDeep, toLatinDigits } from "@/lib/format";
import type { BroadcastAudience, CommunityBroadcast, IdeaStatus, MemberStatus } from "@/lib/types";
import { sendCardEmail } from "@/lib/memberCardMail";

// Same guard as admin/actions.ts. Kept local rather than imported: exporting it
// from a "use server" module would publish it as a callable server action.
async function requireAdmin() {
  if (!(await isAdmin())) throw new Error("غير مصرّح");
}

const MEMBERS = "/admin/community";
const IDEAS = "/admin/community/ideas";
const BROADCASTS = "/admin/community/broadcasts";

// ── Members ──────────────────────────────────────────────────────────────────

export async function setMemberStatus(id: string, status: MemberStatus) {
  await requireAdmin();
  const supabase = await createClient();
  const { error } = await supabase
    .from("community_members")
    // A member the team marks inactive must also stop receiving broadcasts —
    // wants_updates is what the audience query filters on.
    .update({ status, ...(status === "active" ? {} : { wants_updates: false }) })
    .eq("id", id);
  if (error) throw new Error(error.message);
  revalidatePath(MEMBERS);
  revalidatePath(`${MEMBERS}/${id}`);
}

export async function saveMemberNote(id: string, form: FormData) {
  await requireAdmin();
  const supabase = await createClient();
  const note = toLatinDigits(String(form.get("admin_note") ?? "").trim());
  const { error } = await supabase
    .from("community_members")
    .update({ admin_note: note || null })
    .eq("id", id);
  if (error) throw new Error(error.message);
  revalidatePath(`${MEMBERS}/${id}`);
}

export async function deleteMember(id: string) {
  await requireAdmin();
  const supabase = await createClient();
  const { error } = await supabase.from("community_members").delete().eq("id", id);
  if (error) throw new Error(error.message);
  revalidatePath(MEMBERS);
}

// ── Membership cards ─────────────────────────────────────────────────────────

/**
 * Name and specialization are printed on the card, and since 0007 a repeat
 * join-form submission no longer changes them — so the team edits them here.
 */
export async function saveMemberCard(id: string, form: FormData) {
  await requireAdmin();
  const full_name = toLatinDigits(String(form.get("full_name") ?? "").trim()).slice(0, 120);
  const specialization = toLatinDigits(String(form.get("specialization") ?? "").trim()).slice(0, 120);
  if (!full_name) throw new Error("الاسم مطلوب");
  const supabase = await createClient();
  const { error } = await supabase
    .from("community_members")
    .update({ full_name, specialization: specialization || null })
    .eq("id", id);
  if (error) throw new Error(error.message);
  revalidatePath(MEMBERS);
  revalidatePath(`${MEMBERS}/${id}`);
}

type CardRow = { id: string; email: string; full_name: string; token: string; card_id: string; status: MemberStatus; card_sent_at: string | null };

/** Send one member their card again, from their page. */
export async function resendMemberCard(id: string) {
  await requireAdmin();
  if (!emailConfigured()) throw new Error("لم يُضبط مفتاح RESEND_API_KEY على الخادم");
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("community_members")
    .select("id, email, full_name, token, card_id, status, card_sent_at")
    .eq("id", id)
    .maybeSingle();
  if (error) throw new Error(error.message);
  const m = data as CardRow | null;
  if (!m) throw new Error("العضو غير موجود");
  if (m.status === "blocked") throw new Error("هذا العضو محظور — لا تُرسل بطاقته.");

  const sent = await sendCardEmail(m.card_sent_at ? "resend" : "existing", m);
  if (!sent.ok) {
    await supabase.from("community_members").update({ card_send_error: sent.error }).eq("id", id);
    revalidatePath(`${MEMBERS}/${id}`);
    throw new Error(`تعذّر الإرسال: ${sent.error}`);
  }
  revalidatePath(MEMBERS);
  revalidatePath(`${MEMBERS}/${id}`);
}

/**
 * Who the one-off "send cards to existing members" run is for: active members
 * whose card has never gone out. Unsubscribed and blocked members are left
 * alone, and an address that already failed is skipped until the team retries.
 */
function cardBacklog(supabase: Awaited<ReturnType<typeof createClient>>, countOnly = false) {
  return supabase
    .from("community_members")
    .select("id, email, full_name, token, card_id, status, card_sent_at", { count: "exact", head: countOnly })
    .eq("status", "active")
    .is("card_sent_at", null)
    .is("card_send_error", null);
}

export async function cardBacklogStatus(): Promise<{ pending: number; failed: number }> {
  await requireAdmin();
  const supabase = await createClient();
  const { count: pending } = await cardBacklog(supabase, true);
  const { count: failed } = await supabase
    .from("community_members")
    .select("id", { count: "exact", head: true })
    .eq("status", "active")
    .is("card_sent_at", null)
    .not("card_send_error", "is", null);
  return { pending: pending ?? 0, failed: failed ?? 0 };
}

/**
 * Card emails carry an attachment, so they go one per API call rather than
 * through the batch endpoint — and Resend allows a couple of calls a second.
 * Ten per server action keeps each call to a few seconds; the panel loops.
 */
const CARD_BATCH = 10;
const CARD_GAP_MS = 600;

export async function sendCardBacklogBatch(): Promise<{ sent: number; failed: number; remaining: number }> {
  await requireAdmin();
  if (!emailConfigured()) throw new Error("لم يُضبط مفتاح RESEND_API_KEY على الخادم");
  const supabase = await createClient();

  const { data, error } = await cardBacklog(supabase).order("member_no").limit(CARD_BATCH);
  if (error) throw new Error(error.message);

  let sent = 0;
  let failed = 0;
  for (const m of (data ?? []) as CardRow[]) {
    // Claim the member first: if this panel is open twice, only one run wins.
    const { data: claimed } = await supabase
      .from("community_members")
      .update({ card_sent_at: new Date().toISOString() })
      .eq("id", m.id)
      .is("card_sent_at", null)
      .select("id");
    if (!claimed?.length) continue;

    const r = await sendCardEmail("existing", m);
    if (r.ok) sent++;
    else {
      failed++;
      await supabase.from("community_members").update({ card_sent_at: null, card_send_error: r.error }).eq("id", m.id);
    }
    await new Promise((res) => setTimeout(res, CARD_GAP_MS));
  }

  const { count } = await cardBacklog(supabase, true);
  revalidatePath(MEMBERS);
  return { sent, failed, remaining: count ?? 0 };
}

/** Put members whose card failed back in the queue. */
export async function retryFailedCards() {
  await requireAdmin();
  const supabase = await createClient();
  const { error } = await supabase
    .from("community_members")
    .update({ card_send_error: null })
    .eq("status", "active")
    .is("card_sent_at", null)
    .not("card_send_error", "is", null);
  if (error) throw new Error(error.message);
  revalidatePath(MEMBERS);
}

// ── Ideas ────────────────────────────────────────────────────────────────────

export async function setIdeaStatus(id: string, status: IdeaStatus) {
  await requireAdmin();
  const supabase = await createClient();
  // Only an accepted idea may stay showcased, so demoting one also un-features it.
  const patch: Record<string, unknown> = { status };
  if (status !== "accepted") patch.featured = false;
  const { error } = await supabase.from("community_ideas").update(patch).eq("id", id);
  if (error) throw new Error(error.message);
  revalidatePath(IDEAS);
  revalidatePath("/community");
}

export async function toggleIdeaFeatured(id: string, next: boolean) {
  await requireAdmin();
  const supabase = await createClient();
  // Featuring implies acceptance — otherwise the public RLS filter hides it and
  // the toggle would silently do nothing.
  const patch: Record<string, unknown> = { featured: next };
  if (next) patch.status = "accepted";
  const { data, error } = await supabase.from("community_ideas").update(patch).eq("id", id).select("id");
  if (error) throw new Error(error.message);
  if (!data || data.length === 0) throw new Error("لم يتم تحديث الفكرة — تحقّق من الصلاحيات.");
  revalidatePath(IDEAS);
  revalidatePath("/community");
}

export async function saveIdeaNote(id: string, form: FormData) {
  await requireAdmin();
  const supabase = await createClient();
  const note = toLatinDigits(String(form.get("admin_note") ?? "").trim());
  const { error } = await supabase.from("community_ideas").update({ admin_note: note || null }).eq("id", id);
  if (error) throw new Error(error.message);
  revalidatePath(IDEAS);
}

export async function deleteIdea(id: string) {
  await requireAdmin();
  const supabase = await createClient();
  const { error } = await supabase.from("community_ideas").delete().eq("id", id);
  if (error) throw new Error(error.message);
  revalidatePath(IDEAS);
  revalidatePath("/community");
}

// ── Broadcasts ───────────────────────────────────────────────────────────────

function parseAudience(form: FormData): BroadcastAudience {
  const list = (name: string) =>
    form.getAll(name).map((v) => String(v)).filter(Boolean);
  return { interests: list("interests"), regions: list("regions"), stages: list("stages") };
}

export async function createBroadcast() {
  await requireAdmin();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("community_broadcasts")
    .insert({ subject: "رسالة جديدة", body: [] })
    .select("id")
    .single();
  if (error) throw new Error(error.message);
  redirect(`${BROADCASTS}/${data.id}`);
}

export async function saveBroadcast(id: string, form: FormData) {
  await requireAdmin();
  const supabase = await createClient();

  const subject = String(form.get("subject") ?? "").trim();
  if (!subject) throw new Error("الرجاء كتابة عنوان الرسالة");

  const row = {
    subject,
    preheader: String(form.get("preheader") ?? "").trim() || null,
    // Same convention as blog_posts.body — one paragraph per line.
    body: String(form.get("body") ?? "")
      .split("\n")
      .map((s) => s.trim())
      .filter(Boolean),
    cta_label: String(form.get("cta_label") ?? "").trim() || null,
    cta_url: String(form.get("cta_url") ?? "").trim() || null,
    audience: parseAudience(form),
  };

  const { error } = await supabase.from("community_broadcasts").update(latinDigitsDeep(row)).eq("id", id);
  if (error) throw new Error(error.message);
  revalidatePath(`${BROADCASTS}/${id}`);
  revalidatePath(BROADCASTS);
}

export async function deleteBroadcast(id: string) {
  await requireAdmin();
  const supabase = await createClient();
  const { error } = await supabase.from("community_broadcasts").delete().eq("id", id);
  if (error) throw new Error(error.message);
  revalidatePath(BROADCASTS);
  redirect(BROADCASTS);
}

/**
 * Resolves the audience into one row per recipient and marks the broadcast as
 * sending. Idempotent: re-running only adds members who weren't queued before,
 * and never re-queues someone already sent.
 */
export async function prepareBroadcast(id: string): Promise<{ queued: number; total: number }> {
  await requireAdmin();
  const supabase = await createClient();

  const { data: broadcast, error: readErr } = await supabase
    .from("community_broadcasts")
    .select("*")
    .eq("id", id)
    .single();
  if (readErr || !broadcast) throw new Error("الرسالة غير موجودة");
  if (broadcast.status === "sent") throw new Error("سبق إرسال هذه الرسالة");
  if (!broadcast.subject?.trim() || !(broadcast.body as string[])?.length) {
    throw new Error("أكمل عنوان الرسالة ونصّها قبل الإرسال");
  }

  const audience = (broadcast.audience ?? {}) as BroadcastAudience;
  let q = supabase
    .from("community_members")
    .select("id")
    .eq("status", "active")
    .eq("wants_updates", true);
  if (audience.regions?.length) q = q.in("region", audience.regions);
  if (audience.stages?.length) q = q.in("school_stage", audience.stages);
  if (audience.interests?.length) q = q.overlaps("interests", audience.interests);

  const { data: members, error: audErr } = await q;
  if (audErr) throw new Error(audErr.message);
  if (!members?.length) throw new Error("لا يوجد أعضاء مطابقون لهذه الشريحة");

  const { error: insErr } = await supabase.from("community_broadcast_recipients").upsert(
    members.map((m: { id: string }) => ({ broadcast_id: id, member_id: m.id })),
    { onConflict: "broadcast_id,member_id", ignoreDuplicates: true },
  );
  if (insErr) throw new Error(insErr.message);

  const { count: total } = await supabase
    .from("community_broadcast_recipients")
    .select("*", { count: "exact", head: true })
    .eq("broadcast_id", id);
  const { count: queued } = await supabase
    .from("community_broadcast_recipients")
    .select("*", { count: "exact", head: true })
    .eq("broadcast_id", id)
    .eq("status", "queued");

  await supabase
    .from("community_broadcasts")
    .update({ status: "sending", recipient_count: total ?? 0, error: null })
    .eq("id", id);

  revalidatePath(`${BROADCASTS}/${id}`);
  return { queued: queued ?? 0, total: total ?? 0 };
}

/** Resend's batch endpoint takes at most 100 messages per call. */
const BATCH = 100;

type RecipientRow = {
  member_id: string;
  community_members: {
    full_name: string;
    email: string;
    token: string;
  } | null;
};

/**
 * Sends the next batch of queued recipients and reports progress. The caller
 * (SendPanel) loops until `remaining` hits zero.
 *
 * Chunking this way means no single request can outlive a serverless function
 * timeout, and because progress is persisted per recipient, an interrupted send
 * resumes exactly where it stopped — nobody is emailed twice.
 */
export async function sendBroadcastBatch(
  id: string,
): Promise<{ sent: number; failed: number; remaining: number; done: boolean }> {
  await requireAdmin();
  if (!emailConfigured()) throw new Error("لم يُضبط مفتاح RESEND_API_KEY على الخادم");

  const supabase = await createClient();

  const { data: broadcast, error: readErr } = await supabase
    .from("community_broadcasts")
    .select("*")
    .eq("id", id)
    .single();
  if (readErr || !broadcast) throw new Error("الرسالة غير موجودة");

  const { data: rows, error: qErr } = await supabase
    .from("community_broadcast_recipients")
    .select("member_id, community_members(full_name, email, token)")
    .eq("broadcast_id", id)
    .eq("status", "queued")
    .limit(BATCH);
  if (qErr) throw new Error(qErr.message);

  const recipients = ((rows ?? []) as unknown as RecipientRow[]).filter((r) => r.community_members?.email);

  if (recipients.length) {
    const results = await sendBatch(
      recipients.map((r) => {
        const m = r.community_members!;
        const mail = renderBroadcastEmail(broadcast as CommunityBroadcast, m);
        return { to: m.email, subject: mail.subject, html: mail.html, headers: mail.headers };
      }),
    );

    const sentIds = recipients.filter((_, i) => results[i]?.ok).map((r) => r.member_id);
    if (sentIds.length) {
      await supabase
        .from("community_broadcast_recipients")
        .update({ status: "sent", sent_at: new Date().toISOString(), error: null })
        .eq("broadcast_id", id)
        .in("member_id", sentIds);
    }
    // Failures are rare, so per-row updates are fine and preserve the exact
    // provider error against the member it belongs to.
    for (let i = 0; i < recipients.length; i++) {
      const r = results[i];
      if (r?.ok) continue;
      await supabase
        .from("community_broadcast_recipients")
        .update({ status: "failed", error: r && !r.ok ? r.error : "unknown" })
        .eq("broadcast_id", id)
        .eq("member_id", recipients[i].member_id);
    }
  }

  // Rows whose member row vanished mid-send can never be delivered — retiring
  // them keeps the loop from spinning forever on an unreachable queue.
  const orphans = ((rows ?? []) as unknown as RecipientRow[])
    .filter((r) => !r.community_members?.email)
    .map((r) => r.member_id);
  if (orphans.length) {
    await supabase
      .from("community_broadcast_recipients")
      .update({ status: "failed", error: "no email on record" })
      .eq("broadcast_id", id)
      .in("member_id", orphans);
  }

  const tally = async (status: string) => {
    const { count } = await supabase
      .from("community_broadcast_recipients")
      .select("*", { count: "exact", head: true })
      .eq("broadcast_id", id)
      .eq("status", status);
    return count ?? 0;
  };
  const [sent, failed, remaining] = await Promise.all([tally("sent"), tally("failed"), tally("queued")]);

  const done = remaining === 0;
  await supabase
    .from("community_broadcasts")
    .update({
      sent_count: sent,
      failed_count: failed,
      status: done ? (sent > 0 ? "sent" : "failed") : "sending",
      sent_at: done && sent > 0 ? new Date().toISOString() : broadcast.sent_at,
    })
    .eq("id", id);

  revalidatePath(`${BROADCASTS}/${id}`);
  revalidatePath(BROADCASTS);
  return { sent, failed, remaining, done };
}
