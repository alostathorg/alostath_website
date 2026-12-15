"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import ConfirmModal from "../ConfirmModal";
import { toast } from "../Toaster";
import { retryFailedCards, sendCardBacklogBatch } from "./actions";

/**
 * One-off: email every active member who joined before cards existed their
 * card («بطاقة عضويتك جاهزة»). Runs ten at a time until the queue is empty;
 * each member is claimed before sending, so closing the tab or opening this
 * twice never emails anyone twice — reopening simply carries on.
 */
export default function CardBacklogPanel({ pending, failed, emailReady }: { pending: number; failed: number; emailReady: boolean }) {
  const router = useRouter();
  const [confirming, setConfirming] = useState(false);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [live, setLive] = useState<{ sent: number; failed: number; total: number } | null>(null);

  if (!pending && !failed && !live) return null;

  async function run() {
    setConfirming(false);
    setError(null);
    setRunning(true);
    const total = pending;
    let sent = 0;
    let bad = 0;
    setLive({ sent, failed: bad, total });
    try {
      // 1000 rounds × 10 = 10,000 members; the cap only guards a stuck queue.
      for (let i = 0; i < 1000; i++) {
        const r = await sendCardBacklogBatch();
        sent += r.sent;
        bad += r.failed;
        setLive({ sent, failed: bad, total });
        if (r.remaining === 0 || r.sent + r.failed === 0) break;
      }
      toast(bad ? `أُرسلت ${sent} بطاقة، وتعذّر ${bad}` : `أُرسلت ${sent} بطاقة`, bad ? "error" : "success");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "تعذّر الإرسال");
    } finally {
      setRunning(false);
    }
  }

  async function retry() {
    try {
      await retryFailedCards();
      router.refresh();
    } catch (err) {
      toast(err instanceof Error ? err.message : "تعذّرت العملية", "error");
    }
  }

  const pct = live && live.total ? Math.round(((live.sent + live.failed) / live.total) * 100) : 0;

  return (
    <div className="admin-card">
      <h2 className="admin-card-title">بطاقات العضوية للأعضاء الحاليين</h2>
      <p className="admin-card-hint">
        {pending > 0
          ? `${pending} عضواً نشطاً انضمّوا قبل إطلاق البطاقات ولم تصلهم بطاقاتهم بعد. يُرسل إلى كلٍّ منهم إيميل «بطاقة عضويتك جاهزة» مع بطاقته مرفقة.`
          : "وصلت البطاقات إلى جميع الأعضاء النشطين."}
        {" "}لا تُرسل للأعضاء الملغين اشتراكهم أو المحظورين.
      </p>

      {!emailReady && (
        <div className="admin-error">لم يُضبط مفتاح <code>RESEND_API_KEY</code> على الخادم، فلا يمكن الإرسال بعد.</div>
      )}
      {error && <div className="admin-error">{error}</div>}

      {live && (
        <>
          <div className="admin-progress" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
            <span style={{ width: `${pct}%` }} />
          </div>
          <p className="admin-hint" style={{ marginTop: 10 }}>
            أُرسلت {live.sent} من {live.total}
            {live.failed > 0 ? ` · تعذّر ${live.failed}` : ""}
            {running ? " · جارٍ الإرسال…" : ""}
          </p>
        </>
      )}

      <div className="admin-actionbar">
        {pending > 0 && (
          <button type="button" className="admin-btn admin-btn-primary" disabled={running || !emailReady} onClick={() => setConfirming(true)}>
            {running ? "جارٍ الإرسال…" : `أرسل البطاقات (${pending})`}
          </button>
        )}
        {failed > 0 && !running && (
          <button type="button" className="admin-btn admin-btn-ghost" onClick={retry}>
            إعادة المحاولة لـ {failed} تعذّر إرسالها
          </button>
        )}
        {running && <span className="admin-hint">أبقِ هذه الصفحة مفتوحة حتى ينتهي الإرسال — وإن أُغلقت، يكمل من حيث توقّف.</span>}
      </div>

      <ConfirmModal
        open={confirming}
        title="إرسال بطاقات العضوية"
        message={`سيصل إيميل «بطاقة عضويتك جاهزة» إلى ${pending} عضواً، كلٌّ ببطاقته. لا يمكن التراجع بعد الإرسال، ولن تصل لأحدٍ مرتين.`}
        confirmLabel="إرسال"
        onConfirm={run}
        onCancel={() => setConfirming(false)}
      />
    </div>
  );
}
