import fs from "node:fs";
import path from "node:path";
import { Resvg } from "@resvg/resvg-js";

/**
 * بطاقة عضوية مجتمع الأستاذ — rendered on the server as a PNG.
 *
 * Why resvg and not next/og: next/og (Satori) shapes Arabic letters but has no
 * bidi, so a name comes out with its words in reverse order. resvg shapes and
 * orders Arabic correctly. One rule keeps it that way: never mix Arabic and
 * Latin in one <text> — the membership number always gets its own element.
 *
 * The look follows `.cm-member` in src/styles/pages/community.css: the deep
 * olive gradient, the brand pattern fading in from one corner, a soft sheen
 * and a thin gold edge.
 */

export type CardLayout = "card" | "story";

export interface MemberCardData {
  fullName: string;
  memberNo: string; // e.g. "OST-0100"
  joinedAt?: Date | string | null;
  specialization?: string | null;
}

export interface MemberCardOptions {
  layout?: CardLayout;
  /** Show the join date in the footer. */
  showDate?: boolean;
  /** Show the specialization under the name. */
  showSpecialization?: boolean;
  /** A QR matrix (true = dark module) to print on the card, or null for none. */
  qr?: boolean[][] | null;
}

// ── assets ──────────────────────────────────────────────────────────────────
const ROOT = process.cwd();
const FONT_DIR = path.join(ROOT, "src/assets/fonts");
const FONT_FILES = [
  "IBMPlexSansArabic-Regular.ttf",
  "IBMPlexSansArabic-Medium.ttf",
  "IBMPlexSansArabic-Bold.ttf",
  "IBMPlexMono-Medium.ttf",
].map((f) => path.join(FONT_DIR, f));

let logoCache: { href: string; w: number; h: number } | null = null;
function logo() {
  if (!logoCache) {
    const buf = fs.readFileSync(path.join(ROOT, "src/assets/card/logo-inverse.png"));
    // PNG IHDR: width/height are big-endian at bytes 16 and 20.
    logoCache = { href: `data:image/png;base64,${buf.toString("base64")}`, w: buf.readUInt32BE(16), h: buf.readUInt32BE(20) };
  }
  return logoCache;
}

let patternCache: { body: string; w: number; h: number } | null = null;
function brandPattern() {
  if (!patternCache) {
    const svg = fs.readFileSync(path.join(ROOT, "public/assets/alostath-pattern.svg"), "utf8");
    const [, , w, h] = (svg.match(/viewBox="([^"]+)"/)?.[1] ?? "0 0 1920 296.46").split(/\s+/).map(Number);
    // The root <svg> carries the fill/stroke the polygons inherit — keep them on a <g>.
    const root = svg.match(/<svg[^>]*>/)?.[0] ?? "";
    const attrs = ["fill", "stroke", "stroke-width", "stroke-linejoin"]
      .map((a) => {
        const m = root.match(new RegExp(`\\s${a}="([^"]+)"`));
        return m ? ` ${a}="${m[1]}"` : "";
      })
      .join("");
    const body = `<g${attrs}>${svg.replace(/^[\s\S]*?<svg[^>]*>/, "").replace(/<\/svg>\s*$/, "")}</g>`;
    patternCache = { body, w, h };
  }
  return patternCache;
}

// ── colours (src/styles/tokens/colors.css) ──────────────────────────────────
const C = {
  deep1: "#2E3A1C",
  deep2: "#1B2311",
  deep3: "#11170A",
  gold: "#BF9B2F",
  goldSoft: "#D9BE6A",
  ink: "#F4F6EE",
  muted: "#C7CDB7",
};
const SANS = "IBM Plex Sans Arabic";
const MONO = "IBM Plex Mono";

const AR_MONTHS = ["يناير", "فبراير", "مارس", "أبريل", "مايو", "يونيو", "يوليو", "أغسطس", "سبتمبر", "أكتوبر", "نوفمبر", "ديسمبر"];

function esc(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

function fontOpts() {
  return { fontFiles: FONT_FILES, loadSystemFonts: false, defaultFontFamily: SANS };
}

/** Width in px of one line of text, measured by resvg itself with the real font. */
function measure(text: string, size: number, weight: number, family = SANS): number {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="10000" height="${size * 3}"><text x="10" y="${size * 2}" font-family="${family}" font-weight="${weight}" font-size="${size}">${esc(text)}</text></svg>`;
  const box = new Resvg(svg, { font: fontOpts() }).getBBox();
  return box ? box.width : text.length * size * 0.55;
}

/** The largest size ≤ max (≥ min) at which `text` fits in `width`. */
function fitSize(text: string, width: number, max: number, min: number, weight: number): number {
  let size = max;
  while (size > min && measure(text, size, weight) > width) size -= 2;
  return size;
}

function joinDate(d: MemberCardData["joinedAt"]): string | null {
  if (!d) return null;
  const date = typeof d === "string" ? new Date(d) : d;
  if (Number.isNaN(date.getTime())) return null;
  return `${AR_MONTHS[date.getUTCMonth()]} ${date.getUTCFullYear()}`;
}

/** Arabic-only text, right-aligned at x (RTL). */
function ar(x: number, y: number, size: number, weight: number, fill: string, text: string, extra = ""): string {
  return `<text x="${x}" y="${y}" text-anchor="end" font-family="${SANS}" font-weight="${weight}" font-size="${size}" fill="${fill}"${extra}>${esc(text)}</text>`;
}

function qrSvg(matrix: boolean[][], x: number, y: number, size: number): string {
  const n = matrix.length;
  const pad = Math.round(size * 0.08);
  const cell = (size - pad * 2) / n;
  let d = "";
  matrix.forEach((row, r) =>
    row.forEach((on, c) => {
      if (on) d += `M${(x + pad + c * cell).toFixed(2)} ${(y + pad + r * cell).toFixed(2)}h${cell.toFixed(2)}v${cell.toFixed(2)}h-${cell.toFixed(2)}z`;
    }),
  );
  return `<rect x="${x}" y="${y}" width="${size}" height="${size}" rx="${Math.round(size * 0.08)}" fill="${C.ink}"/><path d="${d}" fill="${C.deep2}" shape-rendering="crispEdges"/>`;
}

/**
 * The card itself, drawn at (0,0) with width W. Returns the SVG fragment and
 * its <defs>; the caller wraps it (directly for "card", inside the story frame
 * for "story").
 */
function cardFragment(data: MemberCardData, opts: MemberCardOptions, W: number, idp: string) {
  const H = Math.round(W / 1.586);
  const u = W / 793; // design unit: the site's card is ~793px wide at 2x of its CSS box
  const R = 22 * u;
  const P = 30 * u; // padding
  const right = W - P;

  const pat = brandPattern();
  const tileH = 64 * u;
  const tileW = tileH * (pat.w / pat.h);

  const defs = `
  <linearGradient id="${idp}bg" x1="0" y1="0" x2="1" y2="1">
    <stop offset="0" stop-color="${C.deep1}"/><stop offset=".55" stop-color="${C.deep2}"/><stop offset="1" stop-color="${C.deep3}"/>
  </linearGradient>
  <linearGradient id="${idp}fade" x1="1" y1="0" x2="0" y2="1">
    <stop offset=".3" stop-color="#fff" stop-opacity="0"/><stop offset="1" stop-color="#fff" stop-opacity="1"/>
  </linearGradient>
  <mask id="${idp}m"><rect width="${W}" height="${H}" fill="url(#${idp}fade)"/></mask>
  <pattern id="${idp}p" patternUnits="userSpaceOnUse" width="${tileW}" height="${tileH}">
    <svg width="${tileW}" height="${tileH}" viewBox="0 0 ${pat.w} ${pat.h}" preserveAspectRatio="none">${pat.body}</svg>
  </pattern>
  <linearGradient id="${idp}sheen" x1="0" y1="0" x2="1" y2="0">
    <stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset=".5" stop-color="#fff" stop-opacity=".07"/><stop offset="1" stop-color="#fff" stop-opacity="0"/>
  </linearGradient>
  <clipPath id="${idp}clip"><rect width="${W}" height="${H}" rx="${R}"/></clipPath>`;

  const lg = logo();
  const logoH = 46 * u;
  const logoW = logoH * (lg.w / lg.h);

  const hasQr = !!opts.qr?.length;
  const qrSize = 92 * u;

  // Name: as large as fits beside the QR (if any), shrinking for long names.
  const nameMax = right - P - (hasQr ? qrSize + 16 * u : 0);
  const nameSize = fitSize(data.fullName, nameMax, 38 * u, 20 * u, 700);

  const spec = opts.showSpecialization && data.specialization?.trim() ? data.specialization.trim() : null;
  const date = opts.showDate ? joinDate(data.joinedAt) : null;

  const footTop = H - P - 34 * u; // hairline
  const footY = H - P - 4 * u;    // footer baseline
  const nameY = footTop - (spec ? 50 * u : 24 * u);

  const body = `
  <g clip-path="url(#${idp}clip)">
    <rect width="${W}" height="${H}" fill="url(#${idp}bg)"/>
    <g mask="url(#${idp}m)" opacity=".12"><rect width="${W}" height="${H}" fill="url(#${idp}p)"/></g>
    <rect x="${W * 0.38}" y="${-H * 0.4}" width="${W * 0.42}" height="${H * 1.8}" fill="url(#${idp}sheen)" transform="rotate(18 ${W * 0.59} ${H / 2})"/>
  </g>
  <rect x="${u / 2}" y="${u / 2}" width="${W - u}" height="${H - u}" rx="${R}" fill="none" stroke="${C.gold}" stroke-opacity=".35" stroke-width="${u}"/>

  <image href="${lg.href}" x="${right - logoW}" y="${P}" width="${logoW}" height="${logoH}"/>
  ${hasQr ? qrSvg(opts.qr!, P, P, qrSize) : `<text x="${P}" y="${P + 18 * u}" font-family="${MONO}" font-weight="500" font-size="${15 * u}" fill="${C.gold}" letter-spacing="${1.5 * u}">${esc(data.memberNo)}</text>`}

  ${ar(right, nameY - nameSize - 8 * u, 12.5 * u, 500, C.gold, "بطاقة العضوية")}
  ${ar(right, nameY, nameSize, 700, C.ink, data.fullName)}
  ${spec ? ar(right, nameY + 28 * u, 15 * u, 400, C.muted, spec) : ""}

  <line x1="${P}" y1="${footTop}" x2="${right}" y2="${footTop}" stroke="${C.ink}" stroke-opacity=".14" stroke-width="${u}"/>
  ${ar(right, footY, 13 * u, 500, C.muted, date ? `عضو منذ ${date}` : "عضو في مجتمع الأستاذ")}
  ${hasQr
    ? `<text x="${P}" y="${footY}" font-family="${MONO}" font-weight="500" font-size="${14 * u}" fill="${C.gold}" letter-spacing="${1.5 * u}">${esc(data.memberNo)}</text>`
    : `<text x="${P}" y="${footY}" font-family="${SANS}" font-weight="400" font-size="${13 * u}" fill="${C.muted}">معلّمو ومعلّمات الوطن</text>`}`;

  return { defs, body, W, H };
}

export function memberCardSvg(data: MemberCardData, opts: MemberCardOptions = {}): string {
  const layout = opts.layout ?? "card";

  if (layout === "card") {
    const { defs, body, W, H } = cardFragment(data, opts, 1586, "c");
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}"><defs>${defs}</defs>${body}</svg>`;
  }

  // Story: 1080×1920, for Instagram / Snapchat / WhatsApp status.
  const SW = 1080, SH = 1920;
  const cardW = 920;
  const card = cardFragment(data, opts, cardW, "s");
  const cx = (SW - cardW) / 2;
  const cy = 700;
  const pat = brandPattern();
  const tileH = 120, tileW = tileH * (pat.w / pat.h);
  const lg = logo();
  const logoH = 120, logoW = logoH * (lg.w / lg.h);

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${SW}" height="${SH}" viewBox="0 0 ${SW} ${SH}">
  <defs>
    ${card.defs}
    <linearGradient id="sbg" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="${C.deep1}"/><stop offset=".6" stop-color="${C.deep2}"/><stop offset="1" stop-color="${C.deep3}"/>
    </linearGradient>
    <pattern id="spat" patternUnits="userSpaceOnUse" width="${tileW}" height="${tileH}">
      <svg width="${tileW}" height="${tileH}" viewBox="0 0 ${pat.w} ${pat.h}" preserveAspectRatio="none">${pat.body}</svg>
    </pattern>
    <linearGradient id="sfade" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#fff" stop-opacity=".9"/><stop offset=".35" stop-color="#fff" stop-opacity="0"/>
      <stop offset=".75" stop-color="#fff" stop-opacity="0"/><stop offset="1" stop-color="#fff" stop-opacity=".9"/>
    </linearGradient>
    <mask id="smask"><rect width="${SW}" height="${SH}" fill="url(#sfade)"/></mask>
    <filter id="shadow" x="-20%" y="-20%" width="140%" height="160%"><feGaussianBlur stdDeviation="36"/></filter>
  </defs>
  <rect width="${SW}" height="${SH}" fill="url(#sbg)"/>
  <g mask="url(#smask)" opacity=".14"><rect width="${SW}" height="${SH}" fill="url(#spat)"/></g>

  <image href="${lg.href}" x="${(SW - logoW) / 2}" y="190" width="${logoW}" height="${logoH}"/>
  <text x="${SW / 2}" y="510" text-anchor="middle" font-family="${SANS}" font-weight="700" font-size="64" fill="${C.ink}">انضممتُ إلى</text>
  <text x="${SW / 2}" y="600" text-anchor="middle" font-family="${SANS}" font-weight="700" font-size="64" fill="${C.gold}">مجتمع الأستاذ</text>

  <g transform="translate(${cx} ${cy}) rotate(-3 ${cardW / 2} ${card.H / 2})">
    <!-- The shadow is its own blurred shape: a filter on the card group makes resvg rasterise the card at low resolution. -->
    <rect x="30" y="60" width="${cardW - 60}" height="${card.H - 40}" rx="40" fill="#000" opacity=".6" filter="url(#shadow)"/>
    ${card.body}
  </g>

  <text x="${SW / 2}" y="1530" text-anchor="middle" font-family="${SANS}" font-weight="400" font-size="40" fill="${C.muted}">مجتمعٌ يجمع معلّمي ومعلّمات الوطن</text>
  <rect x="${SW / 2 - 250}" y="1610" width="500" height="96" rx="48" fill="${C.gold}"/>
  <text x="${SW / 2}" y="1673" text-anchor="middle" font-family="${MONO}" font-weight="500" font-size="36" fill="${C.deep2}">ostath.sa/community</text>
</svg>`;
}

export function renderMemberCardPng(data: MemberCardData, opts: MemberCardOptions = {}): Buffer {
  const svg = memberCardSvg(data, opts);
  return new Resvg(svg, { font: fontOpts(), imageRendering: 0, shapeRendering: 2, textRendering: 2 }).render().asPng();
}
