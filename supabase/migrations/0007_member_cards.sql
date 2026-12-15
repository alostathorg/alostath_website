-- =============================================================================
-- 0007 — بطاقة العضوية: رقم العضوية ورابط البطاقة العام
--
--   member_no     رقم تسلسلي لا يتكرر، يُعرض كـ OST-0100. يبدأ من 100.
--                 الأعضاء الحاليون يُرقَّمون حسب تاريخ تسجيلهم (الأقدم أولاً).
--   card_id       مُعرّف عام لرابط البطاقة وصورتها. منفصل عمداً عن `token`،
--                 لأن `token` هو رابط إلغاء الاشتراك، والبطاقة تُشارك علناً.
--                 ولا نستخدم member_no في الرابط لأنه قابل للتخمين (100، 101…).
--   card_sent_at  آخر مرة أُرسل فيها إيميل البطاقة — لإرسالها للأعضاء الحاليين
--                 مرة واحدة، ولمنع إغراق بريد أحد بإعادة الإرسال.
--   card_send_error  سبب فشل آخر إرسال للبطاقة من لوحة التحكم، إن فشل — حتى
--                 لا يعيد الإرسال الجماعي المحاولة على العنوان نفسه بلا نهاية.
--
-- Safe to re-run: every step checks before it changes anything.
-- =============================================================================

create sequence if not exists community_member_no_seq start with 100 minvalue 100;

alter table community_members add column if not exists member_no    int;
alter table community_members add column if not exists card_id      uuid not null default gen_random_uuid();
alter table community_members add column if not exists card_sent_at timestamptz;
alter table community_members add column if not exists card_send_error text;

-- Number existing members oldest-first. A column default would number them in
-- whatever order the rows happen to sit on disk, so do it explicitly.
with ordered as (
  select id, row_number() over (order by created_at, id) as n
  from community_members
  where member_no is null
)
update community_members m
set member_no = (select coalesce(max(member_no), 99) from community_members) + o.n
from ordered o
where m.id = o.id;

-- Continue the sequence after the highest number handed out (or at 100).
select setval(
  'community_member_no_seq',
  greatest((select coalesce(max(member_no), 99) from community_members), 99) + 1,
  false
);

alter table community_members alter column member_no set default nextval('community_member_no_seq');
alter table community_members alter column member_no set not null;
alter sequence community_member_no_seq owned by community_members.member_no;

create unique index if not exists community_members_member_no_uk on community_members (member_no);
create unique index if not exists community_members_card_id_uk   on community_members (card_id);

-- "OST-0100". Pads to four digits; past 9999 it simply grows (OST-10000).
create or replace function community_member_code(n int)
returns text
language sql
immutable
as $$ select 'OST-' || lpad(n::text, 4, '0') $$;

-- -----------------------------------------------------------------------------
-- community_join: as in 0002, except that
--   • a brand-new member also gets back the membership number and card id;
--   • a repeat submission no longer overwrites the name, and only fills the
--     specialization if it was empty (both appear on the card). A repeat submission still returns
-- neither (nor the token): anyone can call this RPC with anyone's email, so it
-- must not hand out another member's card. The server route looks those up
-- with the service role instead and mails the card to the address itself.
-- -----------------------------------------------------------------------------
create or replace function community_join(payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_email  text;
  v_name   text;
  v_recent int;
  v_row    community_members%rowtype;
  v_existed boolean;
  v_no     int;
begin
  v_email := lower(btrim(coalesce(payload->>'email', '')));
  v_name  := btrim(coalesce(payload->>'full_name', ''));

  if v_name = '' then
    return jsonb_build_object('ok', false, 'error', 'name_required');
  end if;
  if v_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' then
    return jsonb_build_object('ok', false, 'error', 'email_invalid');
  end if;
  if payload->'consent' is distinct from 'true'::jsonb then
    return jsonb_build_object('ok', false, 'error', 'consent_required');
  end if;

  -- Crude flood guard. There is no KV/rate-limiter in this stack, so the cap
  -- lives here: a burst of new sign-ups beyond this is a script, not a school.
  select count(*) into v_recent
  from community_members
  where created_at > now() - interval '1 minute';
  if v_recent >= 30 then
    return jsonb_build_object('ok', false, 'error', 'rate_limited');
  end if;

  select exists (select 1 from community_members m where lower(m.email) = v_email)
    into v_existed;

  -- Take a membership number only for a genuinely new member. Left to the
  -- column default, nextval() would run on every submission — including a
  -- repeat one that ends in the ON CONFLICT update — and burn a number each time.
  if v_existed then
    select m.member_no into v_no from community_members m where lower(m.email) = v_email;
  else
    v_no := nextval('community_member_no_seq');
  end if;

  insert into community_members (
    member_no, full_name, email, phone, city, region, school_stage, specialization,
    years_experience, workplace, interests, contribution, bio,
    consent, wants_updates, source
  ) values (
    v_no,
    left(v_name, 120),
    v_email,
    nullif(left(btrim(coalesce(payload->>'phone', '')), 32), ''),
    nullif(left(btrim(coalesce(payload->>'city', '')), 80), ''),
    nullif(left(btrim(coalesce(payload->>'region', '')), 80), ''),
    nullif(left(btrim(coalesce(payload->>'school_stage', '')), 80), ''),
    nullif(left(btrim(coalesce(payload->>'specialization', '')), 120), ''),
    case when coalesce(payload->>'years_experience', '') ~ '^[0-9]{1,2}$'
         then (payload->>'years_experience')::int else null end,
    nullif(left(btrim(coalesce(payload->>'workplace', '')), 160), ''),
    community_text_array(payload->'interests'),
    community_text_array(payload->'contribution'),
    nullif(left(btrim(coalesce(payload->>'bio', '')), 1200), ''),
    true,
    payload->'wants_updates' is distinct from 'false'::jsonb,
    nullif(left(btrim(coalesce(payload->>'source', '')), 80), '')
  )
  on conflict ((lower(email))) do update set
    -- The name and specialization are printed on the membership card, and
    -- anyone can submit this form with anyone's address — so a repeat
    -- submission never changes them. The team edits them from the dashboard.
    full_name        = community_members.full_name,
    phone            = coalesce(excluded.phone, community_members.phone),
    city             = coalesce(excluded.city, community_members.city),
    region           = coalesce(excluded.region, community_members.region),
    school_stage     = coalesce(excluded.school_stage, community_members.school_stage),
    specialization   = coalesce(community_members.specialization, excluded.specialization),
    years_experience = coalesce(excluded.years_experience, community_members.years_experience),
    workplace        = coalesce(excluded.workplace, community_members.workplace),
    interests        = excluded.interests,
    contribution     = excluded.contribution,
    bio              = coalesce(excluded.bio, community_members.bio),
    consent          = true,
    wants_updates    = excluded.wants_updates,
    -- Re-submitting the form is an explicit opt-in, so it revives an
    -- unsubscribed member — but never un-blocks one the team blocked.
    status           = case when community_members.status = 'blocked'
                            then community_members.status else 'active'::member_status end
  returning * into v_row;

  -- Two submissions for the same new address at the same instant can both see
  -- v_existed = false; the loser lands in the ON CONFLICT update and leaves a
  -- one-number gap. Numbers stay unique and increasing either way.
  return jsonb_build_object(
    'ok', true,
    'status', case when v_existed then 'updated' else 'created' end,
    'name', v_row.full_name,
    'token',     case when v_existed then null else v_row.token end,
    'member_no', case when v_existed then null else community_member_code(v_row.member_no) end,
    'card_id',   case when v_existed then null else v_row.card_id end
  );
end $$;

-- -----------------------------------------------------------------------------
-- Public read of one card by its card id — what the card page and the card
-- image need, and nothing else (no email, phone or token). A blocked member's
-- card stops resolving.
-- -----------------------------------------------------------------------------
create or replace function community_card(c uuid)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'full_name',      m.full_name,
    'member_no',      community_member_code(m.member_no),
    'specialization', m.specialization,
    'joined_at',      m.created_at,
    'updated_at',     m.updated_at
  )
  from community_members m
  where m.card_id = c and m.status <> 'blocked'
$$;

grant execute on function community_card(uuid)       to anon, authenticated;
grant execute on function community_member_code(int) to anon, authenticated;

-- -----------------------------------------------------------------------------
-- Claim a repeat-submission card email for one address: stamps card_sent_at
-- and returns what the email needs — but only if the card has not gone out
-- within `cooldown`, and never for a blocked member. One statement, so two
-- submissions racing each other cannot both win.
--
-- A function rather than a PostgREST PATCH with or=(…): PostgREST applies an
-- or=() filter to the returned rows as well, after the update — and a row whose
-- card_sent_at was just set to now() no longer matches "is null or < cutoff",
-- so the claim would succeed while reporting nothing, and no email would go.
--
-- Server only: called with the service-role key from /api/community/join.
-- -----------------------------------------------------------------------------
create or replace function community_card_claim_resend(p_email text, p_cooldown interval default interval '1 hour')
returns table (email text, full_name text, token uuid, card_id uuid)
language sql
security definer
set search_path = public
as $$
  update community_members m
  set card_sent_at = now()
  where lower(m.email) = lower(btrim(p_email))
    and m.status <> 'blocked'
    and (m.card_sent_at is null or m.card_sent_at < now() - p_cooldown)
  returning m.email, m.full_name, m.token, m.card_id
$$;

revoke execute on function community_card_claim_resend(text, interval) from public, anon, authenticated;
grant  execute on function community_card_claim_resend(text, interval) to service_role;
