import type { Metadata } from "next";
import PageShell from "@/components/PageShell";
import PageHero from "@/components/PageHero";
import WordsCounter from "@/components/translations/WordsCounter";
import { getTranslationTotals, getTranslations } from "@/lib/queries";
import { TRANSLATIONS_LEDE, TRANSLATIONS_NAV_LABEL, TRANSLATIONS_TITLE } from "@/lib/translations";
import TranslationsFeed from "./TranslationsFeed";

export const revalidate = 60;
export const metadata: Metadata = {
  title: TRANSLATIONS_NAV_LABEL,
  description:
    "السبورة من مؤسسة الأستاذ: أبحاث وتقارير وتجارب تعليمية من مصادر عالمية، ننقلها إلى العربية كل أسبوع لخدمة المعلّم.",
};

export default async function TranslationsPage() {
  const [items, totals] = await Promise.all([getTranslations(), getTranslationTotals()]);

  return (
    <PageShell active="translations">
      <PageHero
        eyebrow="المعرفة التعليمية العالمية، بالعربية"
        title={TRANSLATIONS_TITLE}
        lede={TRANSLATIONS_LEDE}
        below={
          <div style={{ maxWidth: 560 }}>
            <WordsCounter words={totals.words} items={totals.items} />
          </div>
        }
      />

      <div className="tl-wrap tl-layout">
        <div>
          {items.length === 0 ? (
            <div className="tl-empty">
              <h2>تُكتب أولى المواد على السبورة قريباً</h2>
              <p>نراجع الدفعة الأولى الآن، وتُنشر هنا فور اعتمادها.</p>
            </div>
          ) : (
            <TranslationsFeed items={items} />
          )}
        </div>

        <aside className="tl-side" aria-label="عن السبورة">
          <div className="tl-card is-dark">
            <span className="tl-card-k">عن السبورة</span>
            <h2>كيف نختار ما ننقله</h2>
            <p style={{ color: "var(--inverse-muted)" }}>
              نختار كل أسبوع موادَّ تعليمية من مصادر عالمية موثوقة، ونترجمها ترجمةً كاملة متى أتاحت رخصتها ذلك، أو نلخّصها
              بالعربية مع الإحالة إلى أصلها.
            </p>
          </div>
        </aside>
      </div>
    </PageShell>
  );
}
