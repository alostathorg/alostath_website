import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { formatArabicDate, latinDigitsDeep } from "@/lib/format";
import { MEMBER_STATUS_LABEL, memberCode, parseMemberNumber, safeSearchTerm } from "@/lib/community";
import { emailConfigured } from "@/lib/email";
import type { CommunityMember, MemberStatus } from "@/lib/types";
import MemberStatusSelect from "./MemberStatusSelect";
import MemberDeleteButton from "./MemberDeleteButton";
import CardBacklogPanel from "./CardBacklogPanel";
import { cardBacklogStatus } from "./actions";
import { Icon } from "../icons";

export const dynamic = "force-dynamic";

const STATUS_CLASS: Record<string, string> = {
  active: "is-pub",
  pending: "is-soon",
  unsubscribed: "is-draft",
  blocked: "is-closed",
};

const TABS: { key: string; label: string }[] = [
  { key: "", label: "الكل" },
  { key: "active", label: MEMBER_STATUS_LABEL.active },
  { key: "pending", label: MEMBER_STATUS_LABEL.pending },
  { key: "unsubscribed", label: MEMBER_STATUS_LABEL.unsubscribed },
  { key: "blocked", label: MEMBER_STATUS_LABEL.blocked },
];

export default async function CommunityMembersPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; status?: string }>;
}) {
  const { q = "", status: rawStatus = "" } = await searchParams;
  const status = TABS.some((t) => t.key === rawStatus) ? rawStatus : "";
  const supabase = await createClient();

  let query = supabase
    .from("community_members")
    .select("*", { count: "exact" })
    .order("created_at", { ascending: false })
    .limit(500);

  if (status) query = query.eq("status", status);
  const term = safeSearchTerm(q);
  // "OST-0104", "ost0104" or just "104" finds a membership number.
  const memberNo = parseMemberNumber(q);
  if (memberNo !== null) {
    query = query.eq("member_no", memberNo);
  } else if (term) {
    const like = `%${term}%`;
    query = query.or(
      `full_name.ilike.${like},email.ilike.${like},specialization.ilike.${like},workplace.ilike.${like},city.ilike.${like}`,
    );
  }

  const [{ data, count }, backlog] = await Promise.all([query, cardBacklogStatus()]);
  const rows = latinDigitsDeep((data ?? []) as CommunityMember[]);

  const exportHref = `/api/admin/community/export?${new URLSearchParams({ ...(q ? { q } : {}), ...(status ? { status } : {}) })}`;
  const tabHref = (key: string) =>
    `/admin/community?${new URLSearchParams({ ...(q ? { q } : {}), ...(key ? { status: key } : {}) })}`;

  return (
    <div>
      <div className="admin-head">
        <div>
          <h1 className="admin-title">أعضاء المجتمع</h1>
          <p className="admin-subtitle">
            المعلّمون والمعلّمات المنضمّون إلى «مجتمع الأستاذ» — {count ?? rows.length} عضو
            {status ? ` ضمن «${MEMBER_STATUS_LABEL[status] ?? status}»` : ""}.
          </p>
        </div>
        <a href={exportHref} className="admin-btn admin-btn-ghost">تصدير CSV</a>
      </div>

      <CardBacklogPanel pending={backlog.pending} failed={backlog.failed} emailReady={emailConfigured()} />

      <div className="admin-filterbar">
        <form method="get" className="admin-search" role="search">
          {status && <input type="hidden" name="status" value={status} />}
          <span className="admin-search-ico">{Icon.search}</span>
          <input
            className="admin-input"
            type="search"
            name="q"
            defaultValue={q}
            placeholder="ابحث بالاسم أو البريد أو التخصص أو رقم العضوية…"
            aria-label="بحث في الأعضاء"
          />
        </form>
        <div className="admin-tabs">
          {TABS.map((t) => (
            <Link
              key={t.key || "all"}
              href={tabHref(t.key)}
              className={`admin-tab${status === t.key ? " is-active" : ""}`}
            >
              {t.label}
            </Link>
          ))}
        </div>
      </div>

      <div className="admin-tablewrap">
        <table className="admin-table is-stack" aria-label="أعضاء المجتمع">
          <thead>
            <tr>
              {["الاسم", "الرقم", "البريد", "المنطقة", "المرحلة", "الاهتمامات", "الحالة", "التاريخ"].map((h) => (
                <th key={h}>{h}</th>
              ))}
              <th scope="col" className="admin-th-actions"><span className="sr-only">إجراءات</span></th>
            </tr>
          </thead>
          <tbody>
            {rows.map((m) => (
              <tr key={m.id}>
                <td className="col-name">
                  <Link href={`/admin/community/${m.id}`} className="admin-rowtitle">{m.full_name}</Link>
                </td>
                <td className="admin-cell-ltr" data-label="الرقم" style={{ whiteSpace: "nowrap" }}>{memberCode(m.member_no)}</td>
                <td className="admin-cell-ltr" data-label="البريد">{m.email}</td>
                <td data-label="المنطقة">{m.region || "—"}</td>
                <td data-label="المرحلة">{m.school_stage || "—"}</td>
                <td data-label="الاهتمامات">
                  {m.interests?.length ? (
                    <span className="admin-chiprow">
                      {m.interests.slice(0, 2).map((i) => (
                        <span key={i} className="admin-badge is-type">{i}</span>
                      ))}
                      {m.interests.length > 2 && (
                        <span className="admin-chip-more">+{m.interests.length - 2}</span>
                      )}
                    </span>
                  ) : (
                    <span style={{ color: "var(--ink-subtle)" }}>—</span>
                  )}
                </td>
                <td data-label="الحالة">
                  <span className={`admin-badge ${STATUS_CLASS[m.status] ?? "is-type"}`}>
                    <span className="dot" />{MEMBER_STATUS_LABEL[m.status]}
                  </span>
                </td>
                <td style={{ whiteSpace: "nowrap" }} data-label="التاريخ">{formatArabicDate(m.created_at.slice(0, 10))}</td>
                <td className="admin-td-actions">
                  <span className="admin-rowactions">
                    <MemberStatusSelect id={m.id} status={m.status as MemberStatus} />
                    <MemberDeleteButton id={m.id} name={m.full_name} />
                  </span>
                </td>
              </tr>
            ))}
            {rows.length === 0 && (
              <tr className="admin-empty-row">
                <td colSpan={9} className="admin-empty">
                  {q || status ? "لا نتائج مطابقة لهذا البحث." : "لا يوجد أعضاء بعد — شارك رابط صفحة المجتمع لتبدأ العضويات."}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {rows.length >= 500 && (
        <p className="admin-hint" style={{ marginTop: 14 }}>
          يعرض هذا الجدول أحدث 500 عضو. استخدم البحث أو التصفية للوصول إلى البقية، أو صدّر الملف كاملاً.
        </p>
      )}
    </div>
  );
}
