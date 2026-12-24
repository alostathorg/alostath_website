# مؤسسة الأستاذ — Al‑Ostath website

CMS‑driven website for Al‑Ostath Foundation. Arabic‑first, RTL. The team edits
everything (awards, initiatives, blog posts, application status/dates, media,
site settings) from a gated dashboard — no code changes required.

## Stack

- **Next.js 15** (App Router, TypeScript) — public site + gated `/admin`.
- **Supabase** — Postgres (single source of truth), Auth (admin sign‑in),
  Storage (logos / hero images / PDFs).
- One repo, one deploy (Vercel). The design system (`src/styles/`) is carried
  over unchanged from the original static build.

Public pages read from Supabase with **ISR** (`revalidate = 60`), so content
edits appear within a minute without a redeploy. RLS returns only `published`
rows to anonymous visitors.

## Project layout

```
src/
  app/
    (public pages)         home, about, council, community, contact, press,
                           awards[/slug], initiatives[/slug], blog[/slug],
                           partners[/slug]  (الإعلامات — brand partner showcase)
    api/register/          public form endpoint → registrations table
    api/community/         join / idea / unsubscribe endpoints (SQL RPC backed)
    admin/                 gated dashboard (login, CRUD engine, media, settings)
    admin/community/       members, ideas, broadcasts
  components/              SiteHeader / SiteFooter / SiteChrome (ported site.js)
  lib/
    supabase/              server / client / admin / public / middleware clients
    queries.ts             typed public reads (ISR)
    format.ts              the Western‑digits rule + Arabic date formatting
    types.ts               row types (mirror the SQL schema)
    community.ts           shared option lists (regions, stages, interests…)
    brandPartners.ts       الإعلامات vocabulary (nav label, categories, pricing)
                           + URL / CTA helpers shared by the pages and the CMS
    email.ts               Resend transport + RTL email templates
    validate.ts            shared form validators
  styles/                  design system + tokens (unchanged) + page styles
supabase/
  migrations/0001_init.sql schema + enums + RLS + storage bucket
  migrations/0002_community.sql  مجتمع الأستاذ tables, RLS, public write RPCs
  migrations/0003_brand_partners.sql  الإعلامات table + RLS
  migrations/0004_news.sql  الأخبار table + RLS
  migrations/0005_translations.sql  السبورة (translations) table, counter, RLS
  seed.ts                  one‑time seed from the original hardcoded content
```

## First‑time setup

### 1. Create a Supabase project

Then copy `.env.example` → `.env` and fill in:

```
NEXT_PUBLIC_SUPABASE_URL=...
NEXT_PUBLIC_SUPABASE_ANON_KEY=...
SUPABASE_SERVICE_ROLE_KEY=...        # server-only, used by the seed script
NEXT_PUBLIC_SUPABASE_BUCKET=media
```

Optional, and only needed to send community broadcasts:

```
RESEND_API_KEY=...                   # https://resend.com → API Keys
COMMUNITY_FROM_EMAIL=مجتمع الأستاذ <contact@ostath.sa>
NEXT_PUBLIC_SITE_URL=https://ostath.sa
```

Without these the site behaves exactly as before — teachers still join the
community and submit ideas — but the dashboard can't send email, so use the CSV
export instead.

### 2. Apply the schema

Run the migrations in order against the project — via the Supabase SQL editor,
or the Supabase CLI (`supabase db push`):

- `supabase/migrations/0001_init.sql` — all content tables, the
  `application_status` / `phase_state` enums, RLS policies, the `admins` table +
  `is_admin()` helper, and the public `media` storage bucket.
- `supabase/migrations/0002_community.sql` — مجتمع الأستاذ: members, ideas,
  broadcasts, their RLS, and the three `SECURITY DEFINER` functions that are the
  only way anonymous visitors may write.
- `supabase/migrations/0003_brand_partners.sql` — الإعلامات: the
  `brand_partners` table and its RLS (public read of published rows, admin
  write).
- `supabase/migrations/0004_news.sql` — الأخبار: the `news` table and its RLS
  (public read of published rows, admin write).
- `supabase/migrations/0005_translations.sql` — السبورة: the `translations`
  table, its word-count trigger, the `translations_totals()` counter and the
  `translation` settings row (sources + glossary).
- `supabase/migrations/0006_registrations_review.sql` — الطلبات والاشتراكات:
  follow-up status (`review_status`), internal note and `handled_at` on
  `registrations`, plus the admin UPDATE policy the dashboard needs. Until it
  runs, the inbox and detail pages still work but hide the status/note controls.
- `supabase/migrations/0008_news_cta.sql` — الأخبار: the participation button
  and closing date on announcements. Run it **before** deploying the matching
  code; until it runs the dashboard cannot save news items.

All of these files are idempotent, so re-running them is safe. `0001` and `0002`
have already been applied to the live project — never edit them; add a numbered
file instead.

### 3. Seed the current content

```sh
npm install
npm run seed
```

This upserts the awards, initiatives, blog posts, press assets, partners and
site settings that used to be hardcoded. It also adds four **draft** brand
partners (fictional names, `example.com` links) as templates for الإعلامات;
they are inserted only if missing, so re-running the seed never un-publishes a
partner the team has since approved.

### 4. Create an admin user

Create a user in Supabase → Authentication → Users (email + password), then mark
them as an admin:

```sql
insert into admins (user_id, email)
select id, email from auth.users where email = 'you@example.com';
```

They can now sign in at `/admin/login`.

## Develop

```sh
npm run dev      # http://localhost:3000  (site) and /admin (dashboard)
```

## The dashboard (`/admin`)

- **الطلبات والاشتراكات** — every submission from the registration modal, the
  contact form, and newsletter sign‑ups (read + delete).
- **المحتوى** — CRUD for awards (incl. status, categories and the timeline
  phases), initiatives, blog posts, الإعلامات (brand partners), partners, and
  press assets. Publish/unpublish with the `منشور` toggle.
- **إعدادات الموقع** — contact block, socials, footer copyright, and the council
  countdown, edited as JSON.
- **الوسائط** — upload images/PDFs to Storage and copy their public URLs.
- **مجتمع الأستاذ** — three screens: **أعضاء المجتمع** (search, filter by status,
  CSV export, per‑member detail with an internal note), **أفكار المجتمع** (review
  incoming ideas, set a status, feature one on the public page), and **رسائل
  المجتمع** (compose a broadcast, target a segment, send).

Access is gated two ways: middleware redirects unauthenticated users to
`/admin/login`, and every write is additionally enforced by RLS (`is_admin()`),
so a signed‑in non‑admin can read nothing privileged and write nothing.

## Deploy (Vercel)

1. Import the repo — Next.js is auto‑detected (no `vercel.json` needed).
2. Set the four env vars above in Project Settings → Environment Variables.
3. Deploy. Content changes made in `/admin` go live via ISR; only code changes
   need a new deployment.

## مجتمع الأستاذ (the teacher community)

`/community` is where a teacher joins the foundation's community and where they
send ideas back. It exists to close a loop the rest of the site can't: give the
team an opted‑in audience to reach when something is published, and give
teachers a channel into the initiatives.

**Three tables** (`supabase/migrations/0002_community.sql`): `community_members`,
`community_ideas`, and `community_broadcasts` + `community_broadcast_recipients`.

**Public writes never touch a table directly.** Unlike `registrations` — whose
RLS is `for insert with check (true)` — anonymous visitors get no access to the
community tables at all. `/api/community/join` and `/api/community/idea` call
`SECURITY DEFINER` SQL functions (`community_join`, `community_idea_submit`,
`community_unsubscribe`) that own validation, length caps and rate limiting. The
membership list is therefore not readable with the public anon key, and joining
twice with the same email updates the member instead of duplicating them.

**Sending is batched and resumable.** `prepareBroadcast` resolves the audience
into one row per recipient; `sendBroadcastBatch` sends the next 100 and reports
progress, and the dashboard loops until the queue drains. Because progress is
persisted per recipient, a serverless timeout — or closing the tab — costs
nothing: the next run picks up exactly where it stopped and nobody is emailed
twice. Every broadcast carries an RFC 8058 `List-Unsubscribe` header pointing at
a POST‑only endpoint, so link scanners can't unsubscribe people by prefetching.

**Segments.** A broadcast can target interests, regions and school stages; an
empty selection means every active member who opted into updates. The option
lists live in `src/lib/community.ts` so the join form, the admin filters and the
audience picker can never drift apart.

## الإعلامات (brand partners)

`/partners` showcases brands whose products, services or offers help teachers;
each card opens `/partners/[slug]`, an introduction page whose CTA sends the
teacher to the brand's own website. It is a different thing from the
`partners` table (institutional partners in the home-page marquee).

**One table**, `brand_partners` (`supabase/migrations/0003_brand_partners.sql`),
edited from **المحتوى → الإعلامات**. `published` defaults to **false**: a new
brand is a draft until the team has checked its logo, link and offer and flips
the `منشور` toggle. Drafts are invisible to visitors (RLS) and 404 on their
detail URL.

**What a page is built from.** Only `name` and `website_url` are load-bearing.
The tagline, category, pricing and audience feed the card and the derived facts
strip; `teacher_offer` / `offer_code` / `offer_note` add the gold offer panel;
`highlights` become the «ماذا يقدّم للمعلّم» cards; `featured` puts the brand in
a full-width spotlight card at the top of the grid. Everything optional degrades
cleanly — no logo shows a monogram, no offer hides the panel, no URL turns the
CTA into a contact link.

**Outbound links** are normalised in `src/lib/brandPartners.ts` (scheme added
when missing, only `http(s)` accepted) and open in a new tab with
`rel="noopener noreferrer"`; the hostname is shown to the teacher before they
leave. The nav label lives in `PARTNERS_NAV_LABEL` in the same file, so
renaming the tab is a one-line change.

## Numbers

The site writes Arabic with **Western digits only** — `0‑9`, never `٠‑٩` or
`۰‑۹`, and `%` `.` `,` rather than `٪` `٫` `٬`. `src/lib/format.ts` holds the
rule and every surface goes through it:

- **Typing** — one delegated listener in `SiteChrome.tsx` rewrites a field as
  it is filled, so a teacher on an Arabic keyboard sees `050…` in the box, and
  the validators (a phone number, سنوات الخبرة) accept what they typed.
- **Writing** — the dashboard actions and the three public endpoints normalise
  a row before it is stored, so the database holds one representation.
- **Reading** — `lib/queries.ts` (public pages) and the dashboard's own reads
  normalise on the way out, which covers rows stored before the rule existed.
- **Leaving** — `lib/email.ts` (welcome + broadcasts) and the members CSV.

Identifiers and addresses are the exception everywhere: an `id`, a `slug`, an
email, a token or a `*_url` is looked up or dialled rather than read, so it is
passed through untouched.

Dates are formatted with `formatArabicDate`, which pins Intl's numbering system
(`ar-u-nu-latn`) so a browser whose ICU defaults `ar` to `arab` still renders
`13 سبتمبر 2026`.

## How the form flow maps to data

The interest‑registration modal (`SiteChrome.tsx`) adapts its fields to each
program's status (`open` → apply, `soon` → notify‑me, `closed` → waitlist,
`interest` → initiative, `council`) and `POST`s to `/api/register`, which inserts
into `registrations`. Anonymous inserts are the only write anon may perform;
reads are admin‑only.

## الأخبار — news (`/news`)

Dated foundation news, kept apart from the blog: an article is an essay, a news
item is an event. **One table**, `news` (`supabase/migrations/0004_news.sql`),
edited from **المحتوى → الأخبار**. Like `brand_partners`, `published` defaults
to **false**, so a new item is a draft until an editor flips `منشور`.

- `kind` is one of `news` (أخبار المؤسسة), `announcement` (إعلانات) or `media`
  (في الإعلام). Labels live in `src/lib/news.ts`; adding a type is a code change.
- `pinned` puts an item in the wide card at the top of `/news`.
- For `media` items, `source_name` / `source_url` show the outlet and a
  «اقرأ الخبر في مصدره» button that links to the original story.
- For `announcement` items, `cta_label` / `cta_url` show a participation button
  (an external form, or a page on the site such as `/community`) and `closes_at`
  is the last day to take part, inclusive, Riyadh time. After it the button is
  replaced by «انتهى التقديم».
- The three latest items appear on the home page above the blog strip; the
  section is hidden while nothing is published.

## السبورة — translations (`/translations`)

Education content from open sources, translated into Arabic each week and
published only after review. The counter on `/translations` and the home page
adds up published Arabic words. It shows a running total only, with no goal.

**The loop.** A weekly scheduled Claude task (Sunday morning) reads the source
list and glossary from `site_settings.translation`, picks 3–5 new items, and
inserts them into `translations` with `status = 'draft'`. Items the editor sent
back (`revise`) are rewritten first, using `review_note`. Nothing reaches the
site until an editor approves it in **السبورة** in the dashboard.

**Rights.** `mode = 'full'` only for sources whose licence allows translation
(CC BY, BY‑SA, BY‑NC, BY‑NC‑SA, public domain). Everything else — including CC
*ND* licences — is `summary`: an Arabic summary linking to the original. Every
item names its source, author and licence, on the page and in the PDF.

**Review.** `/admin/translations` lists items by status, drafts grouped by the
run that produced them. `/admin/translations/[id]` sets each Arabic paragraph
beside the original paragraph, numbered; the buttons save and then publish,
send back for rewriting (needs a note), reject (kept so the source is never
picked again), or take a published item off the site.

**Cover images.** Every item gets its own 16:9 cover. Source images are not
reused — even openly licensed articles usually carry photos under separate
agency/stock rights. The weekly task writes an image prompt in the house style
(`site_settings.translation.cover_style`): `cover_prompt` in English, which
image models follow best, `cover_prompt_ar` so the editor can read it, and
`cover_model`, the recommended model and any reference images to attach. The
editor generates the image, uploads it on the review screen (resized to WebP in
the browser first) and it appears on the list, the item page, the share card
and the PDF. `cover_credit` is for the exception: an openly licensed report or
book cover used as-is.

**PDFs** are the browser's own «Save as PDF» of an A4 print page — correct
Arabic shaping, selectable text, the brand font:

- `/print/translations/[id]` — review copy, «مسودة للمراجعة» watermark,
  numbered paragraphs; `?bilingual=1` adds the original beside the Arabic.
- `/print/translations/batch/[date]` — a whole weekly run behind a cover and a
  numbered index.
- `/translations/[slug]/print` — the visitor copy, published items only.

The two `/print` routes sit outside `/admin` so they print without the
dashboard chrome; each checks `isAdmin()` itself, and RLS hides unpublished
rows from everyone else regardless.

**Naming.** The section's name is not final. The label, title and path live in
`src/lib/translations.ts`; it is in the footer and mobile menu for now
(`NAV_SECONDARY`), not yet a header tab.
