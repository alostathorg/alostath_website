"use client";

import { useState } from "react";
import type { MemberCardImages } from "@/lib/memberCardData";


const SHARE_TEXT = "انضممتُ إلى مجتمع الأستاذ — مجتمعٌ يجمع معلّمي ومعلّمات الوطن. انضمّ أنت أيضاً:";

/**
 * The card preview with its two sizes, and the download / share buttons.
 *
 * Share sends the image itself where the browser can (phones: WhatsApp,
 * Instagram, X…), else the page link, else copies the link.
 */
export default function MemberCardActions({ memberNo, images, pageUrl }: { memberNo: string; images: MemberCardImages; pageUrl?: string }) {
  const [layout, setLayout] = useState<"card" | "story">("card");
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const img = images[layout];

  async function share() {
    setNote(null);
    setBusy(true);
    // The card page — passed in from the join form, else this page itself.
    const link = pageUrl ? new URL(pageUrl, window.location.origin).href : window.location.href.split(/[?#]/)[0];
    const joinUrl = `${window.location.origin}/community`;
    try {
      const blob = await fetch(img.view).then((r) => (r.ok ? r.blob() : Promise.reject(new Error(String(r.status)))));
      const file = new File([blob], `ostath-${memberNo}${layout === "story" ? "-story" : ""}.png`, { type: "image/png" });
      if (navigator.canShare?.({ files: [file] })) {
        await navigator.share({ files: [file], text: `${SHARE_TEXT} ${joinUrl}` });
        return;
      }
      if (navigator.share) {
        await navigator.share({ title: "بطاقة عضوية مجتمع الأستاذ", text: SHARE_TEXT, url: link });
        return;
      }
      await navigator.clipboard.writeText(link);
      setNote("نسخنا رابط بطاقتك — الصقه حيث تشاء.");
    } catch (err) {
      // Closing the share sheet is not an error worth showing.
      if ((err as Error)?.name !== "AbortError") setNote("تعذّرت المشاركة من هذا المتصفح — حمّل الصورة وشاركها يدوياً.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="cmc-body">
      <div className="cmc-tabs" role="tablist" aria-label="مقاس الصورة">
        <button type="button" role="tab" aria-selected={layout === "card"} className={layout === "card" ? "is-on" : ""} onClick={() => setLayout("card")}>
          البطاقة
        </button>
        <button type="button" role="tab" aria-selected={layout === "story"} className={layout === "story" ? "is-on" : ""} onClick={() => setLayout("story")}>
          مقاس الستوري
        </button>
      </div>

      <div className={`cmc-preview is-${layout}`}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={img.view} alt={`بطاقة عضوية مجتمع الأستاذ ${memberNo}`} width={layout === "card" ? 1586 : 1080} height={layout === "card" ? 1000 : 1920} />
      </div>

      <div className="cmc-actions">
        <a className="btn btn-primary btn-lg" href={img.download} download>
          حمّل الصورة
        </a>
        <button type="button" className={`btn btn-secondary btn-lg${busy ? " is-pending" : ""}`} onClick={share} disabled={busy}>
          شارك بطاقتك
        </button>
      </div>
      {note && <p className="cmc-note txt-plain" role="status">{note}</p>}
    </div>
  );
}
