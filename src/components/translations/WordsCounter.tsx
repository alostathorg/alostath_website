import { formatCount } from "@/lib/translations";

/**
 * The «السبورة» counter — published Arabic words. The figures come from
 * translations_totals() (published rows only), so a draft never moves it.
 * It states a running total, never a goal.
 */
export default function WordsCounter({
  words,
  items,
  tone = "dark",
}: {
  words: number;
  items: number;
  tone?: "dark" | "light";
}) {
  return (
    <div className={`tl-counter${tone === "light" ? " is-light" : ""}`}>
      <div className="tl-counter-num">
        <strong>{formatCount(words)}</strong>
        <span>كلمة نُقلت إلى العربية</span>
      </div>
      <div className="tl-counter-foot">
        <span>{formatCount(items)} مادة منشورة</span>
      </div>
    </div>
  );
}
