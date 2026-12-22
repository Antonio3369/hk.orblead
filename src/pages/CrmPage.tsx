import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { AppShell } from "@/components/AppShell";
import { PageLoader } from "@/components/PageLoader";
import { useAuth } from "@/context/AuthContext";
import {
  addDaysYmd,
  createCrmLead,
  fetchCrmHome,
  fetchCrmLead,
  fetchCrmTransfers,
  formatMd,
  hkToday,
  logCrmFollow,
  quickCrmFollow,
  setCrmStage,
  transferCrmLeads,
  undoCrmFollow,
  updateCrmLeadAddress,
  uploadCrmLeadPhoto,
  type CrmHome,
  type CrmLead,
  type CrmLeadDetail,
  type CrmTransfer,
} from "@/api/crm";
import { CrmListFilters, type CrmListFilterState } from "@/components/crm/CrmListFilters";
import { CrmPhotoGallery } from "@/components/crm/CrmPhotoGallery";
import { CrmPhotoPickers } from "@/components/crm/CrmPhotoPickers";
import { CRM_DISTRICTS, formatCrmAddress } from "@/utils/crmLeadDisplay";
import { matchCrmFilters } from "@/utils/crmLeadFilters";
import { prepareCrmPhotoFile } from "@/utils/crmPhotoClient";

type TabKey = "today" | "entry" | "pool" | "board" | "transfer";
type ProfileFrom = "today" | "pool" | "board";

const TAB_LABEL: Record<TabKey, string> = {
  today: "今天",
  entry: "錄入",
  pool: "線索",
  board: "看板",
  transfer: "移交",
};

const LOG_WAYS = ["首次拜訪", "上門拜訪", "電話"];
const LOG_RESULTS = ["順利", "有進展", "需關注"];

function stageClass(stage: string): string {
  if (stage === "已成交") return "crm-stage crm-stage--won";
  if (stage === "待確認") return "crm-stage crm-stage--confirm";
  if (stage === "停滯待激活") return "crm-stage crm-stage--stale";
  if (stage === "需求確認中") return "crm-stage crm-stage--need";
  return "crm-stage";
}

function whyLine(lead: CrmLead, today: string): string | null {
  if (lead.nextOn && lead.nextOn <= today) return `約的 ${formatMd(lead.nextOn)} 到了`;
  if (lead.overdue) return "逾期";
  if (lead.stage === "停滯待激活") return "停滯待激活";
  return null;
}

function dueRank(lead: CrmLead, today: string): number {
  if (lead.nextOn && lead.nextOn <= today) return 0;
  if (lead.overdue) return 1;
  if (lead.stage === "停滯待激活") return 2;
  return 3;
}

/** 今天要處理的：約期到了、逾期、停滯、還沒約過的首次聯繫。已成交不進。今天剛跟過的留在原位，方便撤銷。 */
function needsToday(lead: CrmLead, today: string): boolean {
  if (lead.stage === "已成交") return false;
  if (lead.doneOn === today) return true;
  if (lead.nextOn && lead.nextOn <= today) return true;
  if (lead.overdue) return true;
  if (lead.stage === "停滯待激活") return true;
  if (lead.stage === "待首次聯繫" && !lead.nextOn) return true;
  return false;
}

const EMPTY_FILTERS: CrmListFilterState = { district: "", time: "", product: "", customDate: "" };

function NextField({
  today,
  value,
  onChange,
}: {
  today: string;
  value: string;
  onChange: (next: string) => void;
}) {
  const presets = [
    { id: "", label: "待定" },
    { id: addDaysYmd(today, 1), label: "明天" },
    { id: addDaysYmd(today, 3), label: "3天後" },
    { id: addDaysYmd(today, 7), label: "下週" },
  ];
  const custom = value !== "" && !presets.some((item) => item.id === value);
  return (
    <div className="crm-next">
      <span className="crm-label">下次跟進</span>
      <div className="crm-chips">
        {presets.map((item) => (
          <button
            key={item.label}
            type="button"
            className={`crm-chip ${value === item.id && !custom ? "crm-chip--on" : ""}`}
            onClick={() => onChange(item.id)}
          >
            {item.label}
          </button>
        ))}
        <label className={`crm-chip ${custom ? "crm-chip--on" : ""}`}>
          自訂
          <input
            type="date"
            value={custom ? value : ""}
            onChange={(e) => onChange(e.target.value)}
          />
        </label>
      </div>
    </div>
  );
}

function QuickDialog({
  lead,
  win,
  today,
  onClose,
  onDone,
}: {
  lead: CrmLead;
  win: boolean;
  today: string;
  onClose: () => void;
  onDone: () => void;
}) {
  const [text, setText] = useState("");
  const [nextOn, setNextOn] = useState("");
  const [photo, setPhoto] = useState<File | null>(null);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  const submit = async () => {
    if (!text.trim()) {
      setError("請寫一句跟進說明");
      return;
    }
    setSaving(true);
    setError("");
    try {
      await quickCrmFollow(lead.id, { text: text.trim(), win, nextOn: win ? undefined : nextOn || undefined }, photo ?? undefined);
      onDone();
    } catch (err) {
      setError(err instanceof Error ? err.message : "提交失敗");
      setSaving(false);
    }
  };

  return (
    <div className="crm-modal" role="dialog" aria-modal="true" aria-labelledby="crm-quick-title">
      <button type="button" className="crm-modal-backdrop" aria-label="關閉" onClick={onClose} />
      <div className="crm-modal-card">
        <h3 id="crm-quick-title">{win ? "成了" : "跟了"} · {lead.name}</h3>
        <label className="crm-label" htmlFor="crm-quick-text">
          一句話
        </label>
        <textarea id="crm-quick-text" value={text} onChange={(e) => setText(e.target.value)} rows={3} />
        {win ? <p className="crm-muted">成交後會清掉下次跟進，階段改為已成交。</p> : <NextField today={today} value={nextOn} onChange={setNextOn} />}
        <span className="crm-label">現場照片（選填）</span>
        <CrmPhotoPickers file={photo} onChange={setPhoto} disabled={saving} />
        {error ? <p className="crm-error">{error}</p> : null}
        <div className="crm-row">
          <button type="button" className="btn" onClick={onClose} disabled={saving}>
            取消
          </button>
          <button type="button" className="btn btn-primary" onClick={submit} disabled={saving}>
            {saving ? "提交中…" : "確認"}
          </button>
        </div>
      </div>
    </div>
  );
}

function TodayView({
  home,
  team,
  onOpen,
  onChanged,
}: {
  home: CrmHome;
  team: boolean;
  onOpen: (lead: CrmLead) => void;
  onChanged: () => void;
}) {
  const [quick, setQuick] = useState<{ lead: CrmLead; win: boolean } | null>(null);
  const [busy, setBusy] = useState<number | null>(null);
  const [filters, setFilters] = useState<CrmListFilterState>(EMPTY_FILTERS);
  const filtersActive = filters.district !== "" || filters.time !== "" || filters.product !== "";
  const todayQueue = useMemo(() => {
    return home.leads
      .filter((lead) => needsToday(lead, home.today))
      .filter((lead) => matchCrmFilters(lead, home.today, filters))
      .sort(
        (a, b) =>
          dueRank(a, home.today) - dueRank(b, home.today) ||
          (a.nextOn ?? "9999").localeCompare(b.nextOn ?? "9999") ||
          b.id - a.id
      );
  }, [home, filters]);
  const cards = filtersActive ? todayQueue : todayQueue.slice(0, 4);
  const dueCount = todayQueue.length;
  const overdueCount = home.leads.filter(
    (lead) => lead.stage !== "已成交" && (lead.overdue || (lead.nextOn != null && lead.nextOn < home.today))
  ).length;
  const won = home.leads.filter((lead) => lead.stage === "已成交");

  const undo = async (lead: CrmLead) => {
    setBusy(lead.id);
    try {
      await undoCrmFollow(lead.id);
      onChanged();
    } finally {
      setBusy(null);
    }
  };

  return (
    <>
      <div className="crm-kpis">
        <div className="crm-kpi">
          <span>今天該跟</span>
          <strong>{dueCount}</strong>
        </div>
        <div className="crm-kpi">
          <span>逾期告警</span>
          <strong>{overdueCount}</strong>
        </div>
        <div className="crm-kpi">
          <span>{team ? "團隊成交" : "成交"}</span>
          <strong>{won.length}</strong>
        </div>
        <div className="crm-kpi">
          <span>{team ? "團隊跟進" : "跟進次數"}</span>
          <strong>{home.monthFollows}</strong>
        </div>
      </div>
      <section className="panel">
        <h2 className="panel-title">今天該跟這幾家</h2>
        <CrmListFilters
          today={home.today}
          districts={home.districts}
          products={home.products}
          value={filters}
          onChange={setFilters}
        />
        {cards.length === 0 ? <p className="crm-muted">今天沒有待跟客戶。</p> : null}
        <div className="crm-card-list">
          {cards.map((lead) => {
            const why = whyLine(lead, home.today);
            const done = lead.doneOn === home.today;
            return (
              <article key={lead.id} className="crm-card">
                <button type="button" className="crm-card-main" onClick={() => onOpen(lead)}>
                  <strong>{lead.name}</strong>
                  <span className={stageClass(lead.stage)}>{lead.stage}</span>
                  <span className="crm-muted">{lead.ownerName}</span>
                  {formatCrmAddress(lead) ? <span className="crm-muted">{formatCrmAddress(lead)}</span> : null}
                  {why ? <em className={why.startsWith("約的") || why === "逾期" ? "crm-due" : ""}>{why}</em> : null}
                </button>
                <div className="crm-card-actions">
                  {done ? (
                    <>
                      <span className="crm-done">✓ 今天已跟</span>
                      {lead.canUndo ? (
                        <button type="button" className="btn btn-sm" disabled={busy === lead.id} onClick={() => undo(lead)}>
                          撤銷
                        </button>
                      ) : null}
                    </>
                  ) : (
                    <>
                      <button type="button" className="btn btn-sm" onClick={() => setQuick({ lead, win: false })}>
                        跟了
                      </button>
                      <button type="button" className="btn btn-sm btn-primary" onClick={() => setQuick({ lead, win: true })}>
                        成了
                      </button>
                    </>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      </section>
      <section className="panel">
        <h2 className="panel-title">我的戰績</h2>
        {won.length === 0 ? <p className="crm-muted">還沒有成交客戶。</p> : null}
        <ul className="crm-plain-list">
          {won.map((lead) => (
            <li key={lead.id}>
              <button type="button" onClick={() => onOpen(lead)}>
                {lead.name}
                <span className="crm-muted">{lead.products.join("、")}</span>
              </button>
              {lead.canUndo ? (
                <button type="button" className="btn btn-sm" disabled={busy === lead.id} onClick={() => undo(lead)}>
                  撤銷今天的成交
                </button>
              ) : null}
            </li>
          ))}
        </ul>
      </section>
      {quick ? (
        <QuickDialog
          lead={quick.lead}
          win={quick.win}
          today={home.today}
          onClose={() => setQuick(null)}
          onDone={() => {
            setQuick(null);
            onChanged();
          }}
        />
      ) : null}
    </>
  );
}

function EntryView({ home, onSaved }: { home: CrmHome; onSaved: () => void }) {
  const { user } = useAuth();
  const isAdmin = user?.role === "admin";
  const nameRef = useRef<HTMLInputElement>(null);
  const contactRef = useRef<HTMLInputElement>(null);
  const phoneRef = useRef<HTMLInputElement>(null);
  const streetRef = useRef<HTMLInputElement>(null);
  const districtRef = useRef<HTMLSelectElement>(null);
  const productRef = useRef<HTMLDivElement>(null);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [district, setDistrict] = useState("");
  const [streetAddress, setStreetAddress] = useState("");
  const [contact, setContact] = useState("");
  const [products, setProducts] = useState<string[]>([]);
  const [note, setNote] = useState("");
  const [stage, setStage] = useState(home.stages[0] ?? "待首次聯繫");
  const [nextOn, setNextOn] = useState("");
  const [ownerUserId, setOwnerUserId] = useState<number>(home.assignees[0]?.id ?? 0);
  const [photo, setPhoto] = useState<File | null>(null);
  const [error, setError] = useState("");
  const [toast, setToast] = useState("");
  const [saving, setSaving] = useState(false);

  const toggleProduct = (item: string) => {
    setProducts((prev) => (prev.includes(item) ? prev.filter((p) => p !== item) : [...prev, item]));
  };

  const reset = () => {
    setName("");
    setPhone("");
    setDistrict("");
    setStreetAddress("");
    setContact("");
    setProducts([]);
    setNote("");
    setStage(home.stages[0] ?? "待首次聯繫");
    setNextOn("");
    setPhoto(null);
    setError("");
  };

  const save = async () => {
    if (!name.trim()) {
      setError("請填寫商戶名稱");
      nameRef.current?.focus();
      return;
    }
    if (!contact.trim()) {
      setError("請填寫聯繫人");
      contactRef.current?.focus();
      return;
    }
    if (!phone.trim()) {
      setError("請填寫聯繫電話");
      phoneRef.current?.focus();
      return;
    }
    if (!district.trim()) {
      setError("請選擇區域");
      districtRef.current?.focus();
      return;
    }
    if (!streetAddress.trim()) {
      setError("請填寫街道及之後");
      streetRef.current?.focus();
      return;
    }
    if (products.length === 0) {
      setError("請選擇意向產品");
      productRef.current?.scrollIntoView({ block: "center" });
      return;
    }
    setSaving(true);
    setError("");
    try {
      const preparedPhoto = photo ? await prepareCrmPhotoFile(photo) : undefined;
      await createCrmLead({
        name: name.trim(),
        phone: phone.trim(),
        district: district.trim(),
        streetAddress: streetAddress.trim(),
        contact: contact.trim(),
        products,
        note: note.trim(),
        stage,
        nextOn,
        ownerUserId: isAdmin ? ownerUserId : undefined,
        photo: preparedPhoto,
      });
      reset();
      setToast("已錄入");
      onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : "儲存失敗");
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="panel crm-form">
      {toast ? <p className="crm-toast">{toast}</p> : null}
      <label className="crm-label" htmlFor="crm-name">
        商戶名稱
      </label>
      <input id="crm-name" ref={nameRef} value={name} onChange={(e) => setName(e.target.value)} />
      <label className="crm-label" htmlFor="crm-contact">
        聯繫人
      </label>
      <input id="crm-contact" ref={contactRef} value={contact} onChange={(e) => setContact(e.target.value)} />
      <label className="crm-label" htmlFor="crm-phone">
        聯繫電話
      </label>
      <input id="crm-phone" ref={phoneRef} value={phone} onChange={(e) => setPhone(e.target.value)} inputMode="tel" />
      <label className="crm-label" htmlFor="crm-district">
        區域
      </label>
      <select id="crm-district" ref={districtRef} value={district} onChange={(e) => setDistrict(e.target.value)}>
        <option value="">請選擇</option>
        {home.districts.map((item) => (
          <option key={item} value={item}>
            {item}
          </option>
        ))}
      </select>
      <label className="crm-label" htmlFor="crm-street">
        街道及之後
      </label>
      <input
        id="crm-street"
        ref={streetRef}
        value={streetAddress}
        onChange={(e) => setStreetAddress(e.target.value)}
        placeholder="街道、門牌、大廈、樓層"
      />
      <div ref={productRef}>
        <span className="crm-label">意向產品</span>
        <div className="crm-chips">
          {home.products.map((item) => (
            <button
              key={item}
              type="button"
              className={`crm-chip ${products.includes(item) ? "crm-chip--on" : ""}`}
              onClick={() => toggleProduct(item)}
            >
              {item}
            </button>
          ))}
        </div>
      </div>
      <label className="crm-label" htmlFor="crm-stage">
        階段
      </label>
      <select id="crm-stage" value={stage} onChange={(e) => setStage(e.target.value)}>
        {home.stages.map((item) => (
          <option key={item} value={item}>
            {item}
          </option>
        ))}
      </select>
      <NextField today={home.today || hkToday()} value={nextOn} onChange={setNextOn} />
      <label className="crm-label" htmlFor="crm-note">
        備註
      </label>
      <textarea id="crm-note" rows={3} value={note} onChange={(e) => setNote(e.target.value)} />
      {isAdmin ? (
        <>
          <label className="crm-label" htmlFor="crm-owner">
            歸屬人
          </label>
          <select id="crm-owner" value={ownerUserId} onChange={(e) => setOwnerUserId(Number(e.target.value))}>
            {home.assignees.map((person) => (
              <option key={person.id} value={person.id}>
                {person.displayName}
              </option>
            ))}
          </select>
        </>
      ) : (
        <p className="crm-muted">歸屬人：{user?.displayName}（自動歸自己）</p>
      )}
      <CrmPhotoPickers file={photo} onChange={setPhoto} disabled={saving} />
      {error ? <p className="crm-error">{error}</p> : null}
      <div className="crm-entry-bar-spacer" aria-hidden />
      <div className="crm-entry-bar" role="toolbar" aria-label="錄入操作">
        <button type="button" className="btn" onClick={reset} disabled={saving}>
          清空
        </button>
        <button type="button" className="btn btn-primary" onClick={save} disabled={saving}>
          {saving ? "儲存中…" : "儲存"}
        </button>
      </div>
    </section>
  );
}

function PoolView({
  home,
  meId,
  onOpen,
}: {
  home: CrmHome;
  meId: number;
  onOpen: (lead: CrmLead) => void;
}) {
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState<"all" | "mine" | "won" | "overdue">("all");
  const [listFilters, setListFilters] = useState<CrmListFilterState>(EMPTY_FILTERS);
  const [openId, setOpenId] = useState<number | null>(null);
  const rows = home.leads.filter((lead) => {
    const hay = `${lead.name} ${lead.ownerName} ${formatCrmAddress(lead)}`.toLowerCase();
    if (q.trim() && !hay.includes(q.trim().toLowerCase())) return false;
    if (filter === "mine") return lead.ownerUserId === meId;
    if (filter === "won") return lead.stage === "已成交";
    if (filter === "overdue") return lead.overdue || (lead.nextOn != null && lead.nextOn < home.today);
    if (!matchCrmFilters(lead, home.today, listFilters)) return false;
    return true;
  });

  return (
    <section className="panel">
      <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="搜商戶或負責人" />
      <div className="crm-chips">
        {(
          [
            ["all", "全部"],
            ["mine", "我負責的"],
            ["won", "已成交"],
            ["overdue", "逾期"],
          ] as const
        ).map(([key, label]) => (
          <button key={key} type="button" className={`crm-chip ${filter === key ? "crm-chip--on" : ""}`} onClick={() => setFilter(key)}>
            {label}
          </button>
        ))}
      </div>
      <CrmListFilters
        today={home.today}
        districts={home.districts}
        products={home.products}
        value={listFilters}
        onChange={setListFilters}
      />
      {rows.length === 0 ? <p className="crm-muted">沒有符合的客戶。</p> : null}
      <div className="crm-accordion">
        {rows.map((lead) => {
          const open = openId === lead.id;
          return (
            <div key={lead.id} className="crm-acc-item">
              <button type="button" className="crm-acc-head" onClick={() => setOpenId(open ? null : lead.id)}>
                <strong>{lead.name}</strong>
                <span className={stageClass(lead.stage)}>{lead.stage}</span>
                <span className="crm-muted">{lead.ownerName}</span>
              </button>
              {open ? (
                <div className="crm-acc-body">
                  <p>電話 {lead.phone}</p>
                  {formatCrmAddress(lead) ? <p>地址 {formatCrmAddress(lead)}</p> : null}
                  <p>產品 {lead.products.join("、") || "—"}</p>
                  <p>跟進 {lead.followCount} 次 · 下次 {formatMd(lead.nextOn)}</p>
                  {lead.recent.map((item, index) => (
                    <p key={`${item.activityOn}-${index}`}>
                      {formatMd(item.activityOn)} {item.way}：{item.text}
                    </p>
                  ))}
                  <CrmPhotoGallery ids={lead.photoIds ?? (lead.photoId ? [lead.photoId] : [])} alt={`${lead.name}現場照片`} />
                  <button type="button" className="btn btn-sm" onClick={() => onOpen(lead)}>
                    查看完整檔案
                  </button>
                </div>
              ) : null}
            </div>
          );
        })}
      </div>
    </section>
  );
}

function BoardView({ home, onOpen }: { home: CrmHome; onOpen: (lead: CrmLead) => void }) {
  return (
    <div className="crm-board">
      {home.stages.map((stage) => (
        <section key={stage} className="crm-column">
          <h2>{stage}</h2>
          {home.leads
            .filter((lead) => lead.stage === stage)
            .map((lead) => (
              <button key={lead.id} type="button" className="crm-board-card" onClick={() => onOpen(lead)}>
                <strong>{lead.name}</strong>
                <span className="crm-muted">{lead.products.join("、")}</span>
                <span className="crm-muted">{lead.ownerName}</span>
                {lead.overdue ? <em className="crm-due">逾期</em> : null}
              </button>
            ))}
        </section>
      ))}
    </div>
  );
}

function ProfileView({
  leadId,
  home,
  canWrite,
  onBack,
  backLabel,
  onChanged,
}: {
  leadId: number;
  home: CrmHome;
  canWrite: boolean;
  onBack: () => void;
  backLabel: string;
  onChanged: () => void;
}) {
  const [lead, setLead] = useState<CrmLeadDetail | null>(null);
  const [tab, setTab] = useState<"overview" | "logs" | "owners">("overview");
  const [error, setError] = useState("");
  const [logOpen, setLogOpen] = useState(false);
  const [way, setWay] = useState(LOG_WAYS[0]);
  const [text, setText] = useState("");
  const [result, setResult] = useState(LOG_RESULTS[1]);
  const [nextOn, setNextOn] = useState("");
  const [logPhoto, setLogPhoto] = useState<File | null>(null);
  const [copyToast, setCopyToast] = useState("");
  const [addressEdit, setAddressEdit] = useState(false);
  const [editDistrict, setEditDistrict] = useState("");
  const [editStreet, setEditStreet] = useState("");
  const [photoBusy, setPhotoBusy] = useState(false);

  const copyPhone = async () => {
    if (!lead?.phone) return;
    try {
      await navigator.clipboard.writeText(lead.phone);
      setCopyToast("已複製");
      window.setTimeout(() => setCopyToast(""), 2000);
    } catch {
      setError("無法複製電話");
    }
  };

  const reload = () => {
    fetchCrmLead(leadId)
      .then(setLead)
      .catch((err) => setError(err instanceof Error ? err.message : "載入失敗"));
  };

  useEffect(() => {
    reload();
  }, [leadId]);

  useEffect(() => {
    if (!lead) return;
    const hasDistrict = lead.district.trim() && home.districts.includes(lead.district.trim());
    setEditDistrict(hasDistrict ? lead.district.trim() : "");
    setEditStreet(lead.address.trim());
    setAddressEdit(!hasDistrict);
  }, [lead, home.districts]);

  if (!lead) {
    return (
      <AppShell title="客戶檔案" onBack={onBack} backLabel={backLabel}>
        {error ? <p className="crm-error">{error}</p> : <PageLoader />}
      </AppShell>
    );
  }

  const changeStage = async (stage: string) => {
    if (!canWrite || stage === lead.stage) return;
    try {
      const next = await setCrmStage(lead.id, stage);
      setLead(next);
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : "無法改階段");
    }
  };

  const saveLog = async () => {
    try {
      const prepared = logPhoto ? await prepareCrmPhotoFile(logPhoto) : undefined;
      const next = await logCrmFollow(lead.id, { way, text, result, nextOn: nextOn || undefined }, prepared);
      setLead(next);
      setLogOpen(false);
      setText("");
      setNextOn("");
      setLogPhoto(null);
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : "無法記跟進");
    }
  };

  const saveAddress = async () => {
    try {
      const next = await updateCrmLeadAddress(lead.id, {
        district: editDistrict.trim(),
        streetAddress: editStreet.trim(),
      });
      setLead(next);
      setAddressEdit(false);
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : "無法更新地址");
    }
  };

  const addPhoto = async (file: File | null) => {
    if (!file) return;
    setPhotoBusy(true);
    setError("");
    try {
      const prepared = await prepareCrmPhotoFile(file);
      const next = await uploadCrmLeadPhoto(lead.id, prepared);
      setLead(next);
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : "無法上傳照片");
    } finally {
      setPhotoBusy(false);
    }
  };

  return (
    <AppShell
      title={lead.name}
      subtitle={lead.ownerName}
      onBack={onBack}
      backLabel={backLabel}
      actions={
        canWrite && lead.stage !== "已成交" ? (
          <button type="button" className="btn btn-sm btn-primary" onClick={() => setLogOpen(true)}>
            + 記跟進
          </button>
        ) : null
      }
    >
      <div className="crm-kpis">
        <div className="crm-kpi">
          <span>累計跟進</span>
          <strong>{lead.followCount}</strong>
        </div>
        <div className="crm-kpi">
          <span>最近跟進</span>
          <strong>{formatMd(lead.activities[0]?.activityOn)}</strong>
        </div>
        <div className="crm-kpi">
          <span>下次跟進</span>
          <strong>{formatMd(lead.nextOn)}</strong>
        </div>
        <div className="crm-kpi">
          <span>負責人</span>
          <strong>{lead.ownerName}</strong>
        </div>
      </div>
      <div className="crm-chips">
        {(
          [
            ["overview", "概覽"],
            ["logs", "跟進記錄"],
            ["owners", "歸屬變更"],
          ] as const
        ).map(([key, label]) => (
          <button key={key} type="button" className={`crm-chip ${tab === key ? "crm-chip--on" : ""}`} onClick={() => setTab(key)}>
            {label}
          </button>
        ))}
      </div>
      {error ? <p className="crm-error">{error}</p> : null}
      {copyToast ? <p className="crm-toast">{copyToast}</p> : null}
      {tab === "overview" ? (
        <section className="panel">
          <p className="crm-phone-row">
            <span>電話 {lead.phone}</span>
            <button type="button" className="btn btn-sm btn-ghost crm-copy-btn" onClick={() => void copyPhone()} aria-label="複製電話">
              複製
            </button>
          </p>
          {addressEdit ? (
            <div className="crm-address-edit">
              <label className="crm-label" htmlFor="crm-profile-district">
                區域
              </label>
              <select id="crm-profile-district" value={editDistrict} onChange={(e) => setEditDistrict(e.target.value)}>
                <option value="">請選擇</option>
                {home.districts.map((item) => (
                  <option key={item} value={item}>
                    {item}
                  </option>
                ))}
              </select>
              <label className="crm-label" htmlFor="crm-profile-street">
                街道及之後
              </label>
              <input id="crm-profile-street" value={editStreet} onChange={(e) => setEditStreet(e.target.value)} />
              {canWrite ? (
                <button type="button" className="btn btn-sm btn-primary" onClick={() => void saveAddress()}>
                  儲存地址
                </button>
              ) : null}
            </div>
          ) : (
            <p>
              地址 {formatCrmAddress(lead) || "—"}
              {canWrite ? (
                <button type="button" className="btn btn-sm btn-ghost crm-copy-btn" onClick={() => setAddressEdit(true)}>
                  編輯
                </button>
              ) : null}
            </p>
          )}
          <p>聯繫人 {lead.contact}</p>
          <p>產品 {lead.products.join("、")}</p>
          <p>備註 {lead.note || "—"}</p>
          <div className="crm-chips">
            {home.stages.map((stage) => (
              <button
                key={stage}
                type="button"
                className={`${stageClass(stage)} ${lead.stage === stage ? "crm-stage--current" : ""}`}
                disabled={!canWrite}
                onClick={() => changeStage(stage)}
              >
                {stage}
              </button>
            ))}
          </div>
          <CrmPhotoGallery ids={lead.photoIds ?? (lead.photoId ? [lead.photoId] : [])} alt={`${lead.name}現場照片`} />
          {canWrite ? (
            <div className="crm-profile-photos">
              <span className="crm-label">補傳照片</span>
              <CrmPhotoPickers
                key={lead.photoIds.join("-")}
                file={null}
                disabled={photoBusy}
                onChange={(f) => {
                  void addPhoto(f);
                }}
              />
            </div>
          ) : null}
        </section>
      ) : null}
      {tab === "logs" ? (
        <ol className="crm-timeline">
          {lead.activities.map((item, index) => (
            <li key={item.id}>
              <strong>第 {lead.activities.length - index} 次 · {item.way}</strong>
              <p>{item.text}</p>
              <span className="crm-muted">
                {item.activityOn} · {item.actorName} · {item.result}
                {item.nextOn ? ` · 下次 ${formatMd(item.nextOn)}` : ""}
              </span>
            </li>
          ))}
        </ol>
      ) : null}
      {tab === "owners" ? (
        <section className="panel">
          {lead.transfers.length === 0 ? <p className="crm-muted">尚未移交，跟進記錄由錄入人開始。</p> : null}
          <ul className="crm-plain-list">
            {lead.transfers.map((item) => (
              <li key={item.id}>
                {item.transferredOn} {item.fromName} → {item.toName}
                <span className="crm-muted">{item.note} · {item.followCount} 條跟進完整保留</span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {logOpen ? (
        <div className="crm-modal" role="dialog" aria-modal="true">
          <button type="button" className="crm-modal-backdrop" aria-label="關閉" onClick={() => setLogOpen(false)} />
          <div className="crm-modal-card">
            <h3>記跟進</h3>
            <label className="crm-label" htmlFor="crm-way">
              方式
            </label>
            <select id="crm-way" value={way} onChange={(e) => setWay(e.target.value)}>
              {LOG_WAYS.map((item) => (
                <option key={item}>{item}</option>
              ))}
            </select>
            <label className="crm-label" htmlFor="crm-log-text">
              內容
            </label>
            <textarea id="crm-log-text" rows={3} value={text} onChange={(e) => setText(e.target.value)} />
            <label className="crm-label" htmlFor="crm-result">
              結果
            </label>
            <select id="crm-result" value={result} onChange={(e) => setResult(e.target.value)}>
              {LOG_RESULTS.map((item) => (
                <option key={item}>{item}</option>
              ))}
            </select>
            <NextField today={home.today} value={nextOn} onChange={setNextOn} />
            <span className="crm-label">現場照片（選填）</span>
            <CrmPhotoPickers file={logPhoto} onChange={setLogPhoto} />
            <div className="crm-row">
              <button type="button" className="btn" onClick={() => setLogOpen(false)}>
                取消
              </button>
              <button type="button" className="btn btn-primary" onClick={() => void saveLog()}>
                儲存
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </AppShell>
  );
}

function TransferView({ home, onChanged }: { home: CrmHome; onChanged: () => void }) {
  const [step, setStep] = useState(0);
  const [fromId, setFromId] = useState(0);
  const [toId, setToId] = useState(0);
  const [picked, setPicked] = useState<number[]>([]);
  const [note, setNote] = useState("");
  const [rows, setRows] = useState<CrmTransfer[]>([]);
  const [error, setError] = useState("");
  const [toast, setToast] = useState("");

  useEffect(() => {
    fetchCrmTransfers().then(setRows).catch(() => setRows([]));
  }, [toast]);

  const owned = home.leads.filter((lead) => lead.ownerUserId === fromId);

  const confirm = async () => {
    setError("");
    try {
      const result = await transferCrmLeads({ fromUserId: fromId, toUserId: toId, leadIds: picked, note });
      setToast(`已移交 ${result.count} 位客戶`);
      setStep(0);
      setPicked([]);
      setNote("");
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : "移交失敗");
    }
  };

  const exitWizard = () => {
    setStep(0);
    setPicked([]);
    setNote("");
    setError("");
  };

  return (
    <>
      <section className="panel">
        {step > 0 ? (
          <button type="button" className="crm-sub-back" onClick={exitWizard}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" aria-hidden>
              <path d="M19 12H5M12 19l-7-7 7-7" />
            </svg>
            返回移交列表
          </button>
        ) : null}
        <p className="crm-muted">第 {step + 1} / 4 步</p>
        {step === 0 ? (
          <>
            <h2 className="panel-title">選移交人</h2>
            <div className="crm-chips">
              {home.assignees.map((person) => (
                <button
                  key={person.id}
                  type="button"
                  className={`crm-chip ${fromId === person.id ? "crm-chip--on" : ""}`}
                  onClick={() => {
                    setFromId(person.id);
                    setPicked([]);
                    if (toId === person.id) setToId(0);
                  }}
                >
                  {person.displayName}
                </button>
              ))}
            </div>
            <button type="button" className="btn btn-primary" disabled={!fromId} onClick={() => setStep(1)}>
              下一步
            </button>
          </>
        ) : null}
        {step === 1 ? (
          <>
            <h2 className="panel-title">勾客戶</h2>
            {owned.length === 0 ? <p className="crm-muted">這位同事名下沒有客戶。</p> : null}
            {owned.map((lead) => (
              <label key={lead.id} className="crm-check">
                <input
                  type="checkbox"
                  checked={picked.includes(lead.id)}
                  onChange={(e) =>
                    setPicked((prev) => (e.target.checked ? [...prev, lead.id] : prev.filter((id) => id !== lead.id)))
                  }
                />
                {lead.name}
                <span className="crm-muted">{lead.stage}</span>
              </label>
            ))}
            <div className="crm-row">
              <button type="button" className="btn" onClick={() => setStep(0)}>
                上一步
              </button>
              <button type="button" className="btn btn-primary" disabled={picked.length === 0} onClick={() => setStep(2)}>
                下一步
              </button>
            </div>
          </>
        ) : null}
        {step === 2 ? (
          <>
            <h2 className="panel-title">選接手人</h2>
            <div className="crm-chips">
              {home.assignees
                .filter((person) => person.id !== fromId)
                .map((person) => (
                  <button
                    key={person.id}
                    type="button"
                    className={`crm-chip ${toId === person.id ? "crm-chip--on" : ""}`}
                    onClick={() => setToId(person.id)}
                  >
                    {person.displayName}
                  </button>
                ))}
            </div>
            <div className="crm-row">
              <button type="button" className="btn" onClick={() => setStep(1)}>
                上一步
              </button>
              <button type="button" className="btn btn-primary" disabled={!toId || toId === fromId} onClick={() => setStep(3)}>
                下一步
              </button>
            </div>
          </>
        ) : null}
        {step === 3 ? (
          <>
            <h2 className="panel-title">確認移交</h2>
            <p>
              {home.assignees.find((person) => person.id === fromId)?.displayName} →{" "}
              {home.assignees.find((person) => person.id === toId)?.displayName}，{picked.length} 位客戶
            </p>
            <label className="crm-label" htmlFor="crm-transfer-note">
              移交說明
            </label>
            <textarea id="crm-transfer-note" rows={3} value={note} onChange={(e) => setNote(e.target.value)} />
            {error ? <p className="crm-error">{error}</p> : null}
            <div className="crm-row">
              <button type="button" className="btn" onClick={() => setStep(2)}>
                上一步
              </button>
              <button type="button" className="btn btn-primary" onClick={confirm}>
                確認移交
              </button>
            </div>
          </>
        ) : null}
        {toast ? <p className="crm-toast">{toast}</p> : null}
      </section>
      <section className="panel">
        <h2 className="panel-title">移交記錄</h2>
        {rows.length === 0 ? <p className="crm-muted">還沒有移交。</p> : null}
        <ul className="crm-plain-list">
          {rows.map((item) => (
            <li key={item.id}>
              {item.transferredOn} {item.leadName}：{item.fromName} → {item.toName}
              <span className="crm-muted">{item.note} · {item.followCount} 條跟進完整保留</span>
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}

function TabIcon({ tab }: { tab: TabKey }) {
  const common = { viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 1.75 };
  if (tab === "today") {
    return (
      <svg {...common} aria-hidden>
        <circle cx="12" cy="12" r="8" />
        <path d="M12 8v5l3 2" />
      </svg>
    );
  }
  if (tab === "entry") {
    return (
      <svg {...common} aria-hidden>
        <path d="M12 5v14M5 12h14" />
      </svg>
    );
  }
  if (tab === "pool") {
    return (
      <svg {...common} aria-hidden>
        <path d="M4 7h16M4 12h16M4 17h10" />
      </svg>
    );
  }
  if (tab === "board") {
    return (
      <svg {...common} aria-hidden>
        <rect x="3" y="4" width="5" height="16" rx="1" />
        <rect x="10" y="4" width="5" height="10" rx="1" />
        <rect x="17" y="4" width="4" height="13" rx="1" />
      </svg>
    );
  }
  return (
    <svg {...common} aria-hidden>
      <path d="M7 7h10v10H7z" />
      <path d="M16 16l4 4" />
    </svg>
  );
}

export function CrmPage() {
  const { user } = useAuth();
  const [home, setHome] = useState<CrmHome | null>(null);
  const [error, setError] = useState("");
  const [tab, setTab] = useState<TabKey>("today");
  const [profile, setProfile] = useState<{ id: number; from: ProfileFrom } | null>(null);

  const reload = () => {
    fetchCrmHome()
      .then((data) => {
        setHome({
          ...data,
          districts: data.districts?.length ? data.districts : [...CRM_DISTRICTS],
          leads: data.leads.map((lead) => ({
            ...lead,
            district: lead.district ?? "",
            photoIds: lead.photoIds ?? (lead.photoId ? [lead.photoId] : []),
          })),
        });
        setError("");
        window.dispatchEvent(new Event("crm-due-changed"));
      })
      .catch((err) => setError(err instanceof Error ? err.message : "載入失敗"));
  };

  useEffect(() => {
    reload();
  }, []);

  const tabs = useMemo(() => {
    const base: TabKey[] = ["today", "entry", "pool", "board"];
    if (user?.role === "admin") base.push("transfer");
    return base;
  }, [user?.role]);

  const openProfile = (lead: CrmLead, from: ProfileFrom) => setProfile({ id: lead.id, from });

  if (!home) {
    return (
      <AppShell title="客戶跟進" subtitle="銷售跟進">
        {error ? <p className="crm-error">{error}</p> : <PageLoader />}
      </AppShell>
    );
  }

  let body: ReactNode = null;
  let title = "我的今天";
  let subtitle = user ? `${user.displayName}，今天從這裡開始` : undefined;
  if (tab === "today") {
    body = (
      <TodayView
        home={home}
        team={user?.role === "admin" || user?.role === "leader" || user?.role === "manager"}
        onOpen={(lead) => openProfile(lead, "today")}
        onChanged={reload}
      />
    );
  } else if (tab === "entry") {
    title = "線索錄入";
    subtitle = "商戶名稱、聯繫人、電話、地址、意向產品缺一不可";
    body = <EntryView home={home} onSaved={reload} />;
  } else if (tab === "pool") {
    title = "線索池";
    subtitle = undefined;
    body = <PoolView home={home} meId={user?.id ?? 0} onOpen={(lead) => openProfile(lead, "pool")} />;
  } else if (tab === "board") {
    title = "跟進看板";
    subtitle = undefined;
    body = <BoardView home={home} onOpen={(lead) => openProfile(lead, "board")} />;
  } else {
    title = "客戶移交";
    subtitle = "客戶跟著崗位走，跟進記錄一併交出去";
    body = <TransferView home={home} onChanged={reload} />;
  }

  const profileLead = profile ? home.leads.find((lead) => lead.id === profile.id) : undefined;
  const canWrite = !!user && (user.role === "admin" || profileLead?.ownerUserId === user.id);
  const backLabel = profile?.from === "board" ? "返回看板" : profile?.from === "pool" ? "返回線索" : "返回今天";

  return (
    <div
      className={`crm-root ${profile ? "crm-root--profile" : ""} ${!profile && tab === "entry" ? "crm-root--entry" : ""}`}
    >
      {profile ? (
        <ProfileView
          leadId={profile.id}
          home={home}
          canWrite={canWrite}
          backLabel={backLabel}
          onBack={() => setProfile(null)}
          onChanged={reload}
        />
      ) : (
        <AppShell title={title} subtitle={subtitle}>
          {body}
        </AppShell>
      )}
      {profile ? null : (
        <nav className="crm-tabbar" aria-label="客戶跟進">
          {tabs.map((key) => (
            <button
              key={key}
              type="button"
              className={`crm-tab ${tab === key ? "crm-tab--on" : ""}`}
              onClick={() => setTab(key)}
            >
              <TabIcon tab={key} />
              <span>{TAB_LABEL[key]}</span>
            </button>
          ))}
        </nav>
      )}
    </div>
  );
}
