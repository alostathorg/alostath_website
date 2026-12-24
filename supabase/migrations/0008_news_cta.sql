-- =============================================================================
-- الأخبار — a call-to-action button and a closing date for announcements.
--
-- Additive migration. Earlier files are already applied to the live project
-- and must never be edited; new schema lands in numbered files.
--
-- An announcement can be an invitation to take part, so it may carry:
--   • cta_label — the button's text; blank falls back to «شارك الآن»
--   • cta_url   — an external form, or a page on this site (/community)
--   • closes_at — the last day to take part, inclusive, in Riyadh time. After
--                 it the page shows «انتهى التقديم» instead of the button.
--
-- All three are optional and only read when kind = 'announcement'.
-- Run this BEFORE deploying the matching code: the dashboard writes these
-- columns whenever any news item is saved.
--
-- Idempotent: safe to re-run.
-- =============================================================================

alter table news add column if not exists cta_label text;
alter table news add column if not exists cta_url   text;
alter table news add column if not exists closes_at date;
