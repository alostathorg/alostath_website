"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import ConfirmModal from "../ConfirmModal";
import { toast } from "../Toaster";
import { resendMemberCard } from "./actions";

export default function ResendCardButton({ id, email, sentBefore, disabled }: { id: string; email: string; sentBefore: boolean; disabled?: boolean }) {
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();
  const router = useRouter();

  return (
    <>
      <button type="button" className="admin-btn admin-btn-ghost" disabled={disabled || pending} onClick={() => setOpen(true)}>
        {pending ? "جارٍ الإرسال…" : sentBefore ? "إعادة إرسال البطاقة" : "إرسال البطاقة"}
      </button>
      <ConfirmModal
        open={open}
        title={sentBefore ? "إعادة إرسال البطاقة" : "إرسال البطاقة"}
        message={`ستصل بطاقة العضوية بالبريد الإلكتروني إلى ${email}.`}
        confirmLabel="إرسال"
        pending={pending}
        onCancel={() => setOpen(false)}
        onConfirm={() =>
          start(async () => {
            try {
              await resendMemberCard(id);
              setOpen(false);
              toast("أُرسلت البطاقة");
              router.refresh();
            } catch (err) {
              setOpen(false);
              toast(err instanceof Error ? err.message : "تعذّر الإرسال", "error");
            }
          })
        }
      />
    </>
  );
}
