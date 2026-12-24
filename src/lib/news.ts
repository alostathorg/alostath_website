// «الأخبار» — shared vocabulary for the news section. The public pages, the
// home page, the nav and the admin collection all read from here so a rename
// or a new news type is a one-file change.

import type { NewsItem } from "@/lib/types";
import { normalizeExternalUrl, hostnameOf, text } from "@/lib/brandPartners";

/** The nav / section label. */
export const NEWS_NAV_LABEL = "الأخبار";

/** Public route of the section. */
export const NEWS_PATH = "/news";

export const NEWS_KIND_LABELS: Record<string, string> = {
  news: "أخبار المؤسسة",
  announcement: "إعلانات",
  media: "في الإعلام",
};
export const NEWS_KINDS = Object.keys(NEWS_KIND_LABELS);

export const newsKindLabel = (key: string | null | undefined) =>
  NEWS_KIND_LABELS[key ?? ""] ?? NEWS_KIND_LABELS.news;

/**
 * Where a media-coverage item points: the original story, safe to render as an
 * outbound href, with the outlet name to show beside it. `href` is null when no
 * usable link was entered; the name falls back to the link's hostname.
 */
export function sourceFor(n: Pick<NewsItem, "source_name" | "source_url">) {
  const href = normalizeExternalUrl(n.source_url);
  return { href, name: text(n.source_name) ?? hostnameOf(href) };
}

/** Default text of an announcement's button when the editor leaves it blank. */
export const DEFAULT_NEWS_CTA_LABEL = "شارك الآن";

/** Today in Riyadh as yyyy-mm-dd, so a deadline ends at the reader's midnight, not UTC's. */
const riyadhToday = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Riyadh" }).format(new Date());

/** The last day to take part in an announcement; null for every other type. */
export const deadlineOf = (n: Pick<NewsItem, "kind" | "closes_at">) =>
  n.kind === "announcement" ? text(n.closes_at) : null;

/**
 * An announcement's invitation to take part: its button, its last day, and
 * whether that day has passed. Null when the item has neither. A link that
 * starts with a single «/» is a page on this site; anything else must be http(s).
 */
export function participationFor(n: Pick<NewsItem, "kind" | "cta_label" | "cta_url" | "closes_at">) {
  if (n.kind !== "announcement") return null;
  const raw = text(n.cta_url);
  const internal = raw !== null && /^\/(?![/\\])/.test(raw);
  const href = internal ? raw : normalizeExternalUrl(raw);
  const closesAt = deadlineOf(n);
  if (!href && !closesAt) return null;
  return {
    href,
    internal,
    label: text(n.cta_label) ?? DEFAULT_NEWS_CTA_LABEL,
    closesAt,
    closed: closesAt !== null && riyadhToday() > closesAt,
  };
}
