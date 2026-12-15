import { NextResponse, after } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { resendCardOnRepeat, sendCardEmail } from "@/lib/memberCardMail";
import { latinDigitsDeep } from "@/lib/format";

// Public endpoint: joins (or updates) a مجتمع الأستاذ membership.
//
// Unlike /api/register — which inserts straight into a table anon may write —
// nothing here touches `community_members` directly. The `community_join`
// SECURITY DEFINER function owns validation, length caps, the flood guard and
// the upsert-on-email, so the membership list is never exposed to the anon key.
export async function POST(request: Request) {
  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "invalid json" }, { status: 400 });
  }

  // Western digits before the RPC sees the payload: سنوات الخبرة is only kept
  // when it matches ^[0-9]{1,2}$, so ٨ would otherwise be dropped on the floor,
  // and the phone number is read by a human later.
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("community_join", { payload: latinDigitsDeep(body) });

  if (error) {
    console.error("community_join failed —", error.message);
    return NextResponse.json({ error: "server_error" }, { status: 500 });
  }

  const result = (data ?? {}) as {
    ok?: boolean;
    error?: string;
    status?: string;
    token?: string | null;
    name?: string;
    member_no?: string | null;
    card_id?: string | null;
  };
  if (!result.ok) {
    return NextResponse.json({ error: result.error ?? "unknown" }, { status: result.error === "rate_limited" ? 429 : 400 });
  }

  const email = String(body.email ?? "").trim().toLowerCase();

  // The card email is drawn and sent after the response, so the visitor isn't
  // kept waiting on the image or on Resend. A failure is logged, never shown:
  // the membership itself has already been saved.
  if (result.status === "created" && result.token && result.card_id) {
    const recipient = { email, full_name: result.name ?? "", token: result.token, card_id: result.card_id };
    after(async () => {
      const sent = await sendCardEmail("welcome", recipient);
      if (!sent.ok) console.error("welcome card email failed —", sent.error);
    });
  } else if (result.status === "updated") {
    // Already a member: their card goes to their own inbox (at most hourly).
    // Nothing about the existing member comes back in this response.
    after(async () => {
      const sent = await resendCardOnRepeat(email);
      if (sent && !sent.ok) console.error("repeat card email failed —", sent.error);
    });
  }

  return NextResponse.json(
    {
      ok: true,
      status: result.status,
      // Only for the person who just created this membership — the join form
      // shows the card straight away. A repeat submission gets neither.
      ...(result.status === "created" ? { member_no: result.member_no, card_id: result.card_id } : {}),
    },
    { status: 201 },
  );
}
