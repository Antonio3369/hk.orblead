import { api, getToken, type UserRole } from "./client";

export interface CrmLead {
  id: number;
  name: string;
  contact: string;
  phone: string;
  address: string;
  region: string;
  products: string[];
  note: string;
  ownerUserId: number;
  ownerName: string;
  stage: string;
  merchantId: number | null;
  nextOn: string | null;
  overdue: boolean;
  doneOn: string | null;
  canUndo: boolean;
  createdOn: string;
  photoId: number | null;
  followCount: number;
  recent: { way: string; text: string; activityOn: string }[];
}

export interface CrmActivity {
  id: number;
  way: string;
  activityOn: string;
  text: string;
  result: string;
  nextOn: string | null;
  actorName: string;
}

export interface CrmTransfer {
  id: number;
  leadId: number;
  leadName: string;
  fromName: string;
  toName: string;
  note: string;
  transferredOn: string;
  followCount: number;
}

export interface CrmLeadDetail extends CrmLead {
  activities: CrmActivity[];
  transfers: CrmTransfer[];
}

export interface CrmAssignee {
  id: number;
  displayName: string;
  role: UserRole;
}

export interface CrmHome {
  leads: CrmLead[];
  monthFollows: number;
  today: string;
  stages: string[];
  products: string[];
  assignees: CrmAssignee[];
  canTransfer: boolean;
}

export function hkToday(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Hong_Kong",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

export function addDaysYmd(ymd: string, days: number): string {
  const [y, m, d] = ymd.split("-").map(Number);
  const dt = new Date(Date.UTC(y, (m ?? 1) - 1, d ?? 1));
  dt.setUTCDate(dt.getUTCDate() + days);
  return dt.toISOString().slice(0, 10);
}

export function formatMd(ymd: string | null | undefined): string {
  if (!ymd) return "待定";
  const parts = ymd.split("-");
  if (parts.length < 3) return ymd;
  return `${Number(parts[1])}/${Number(parts[2])}`;
}

export function fetchCrmDueCount(): Promise<number> {
  return api<{ count: number }>("/crm/due-count").then((r) => r.count);
}

export function fetchCrmHome(): Promise<CrmHome> {
  return api<CrmHome>("/crm");
}

export function fetchCrmLead(id: number): Promise<CrmLeadDetail> {
  return api<{ lead: CrmLeadDetail }>(`/crm/leads/${id}`).then((r) => r.lead);
}

export function fetchCrmTransfers(): Promise<CrmTransfer[]> {
  return api<{ transfers: CrmTransfer[] }>("/crm/transfers").then((r) => r.transfers);
}

export async function fetchCrmPhotoUrl(id: number): Promise<string> {
  const token = getToken();
  const res = await fetch(`/api/crm/photos/${id}`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  if (!res.ok) throw new Error("無法載入照片");
  const blob = await res.blob();
  return URL.createObjectURL(blob);
}

export async function createCrmLead(input: {
  name: string;
  phone: string;
  address?: string;
  contact: string;
  products: string[];
  note: string;
  stage: string;
  nextOn: string;
  ownerUserId?: number;
  photo: File;
}): Promise<CrmLeadDetail> {
  const token = getToken();
  const form = new FormData();
  form.append("name", input.name);
  form.append("phone", input.phone);
  if (input.address) form.append("address", input.address);
  form.append("contact", input.contact);
  form.append("products", JSON.stringify(input.products));
  form.append("note", input.note);
  form.append("stage", input.stage);
  if (input.nextOn) form.append("nextOn", input.nextOn);
  if (input.ownerUserId) form.append("ownerUserId", String(input.ownerUserId));
  form.append("photo", input.photo);
  const res = await fetch("/api/crm/leads", {
    method: "POST",
    headers: token ? { Authorization: `Bearer ${token}` } : {},
    body: form,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((data as { error?: string }).error ?? "儲存失敗");
  return (data as { lead: CrmLeadDetail }).lead;
}

export function quickCrmFollow(
  id: number,
  body: { text: string; win: boolean; nextOn?: string }
): Promise<CrmLeadDetail> {
  return api<{ lead: CrmLeadDetail }>(`/crm/leads/${id}/quick`, { method: "POST", json: body }).then((r) => r.lead);
}

export function undoCrmFollow(id: number): Promise<CrmLeadDetail> {
  return api<{ lead: CrmLeadDetail }>(`/crm/leads/${id}/undo`, { method: "POST", json: {} }).then((r) => r.lead);
}

export function setCrmStage(id: number, stage: string): Promise<CrmLeadDetail> {
  return api<{ lead: CrmLeadDetail }>(`/crm/leads/${id}/stage`, { method: "POST", json: { stage } }).then((r) => r.lead);
}

export function logCrmFollow(
  id: number,
  body: { way: string; text: string; result: string; nextOn?: string }
): Promise<CrmLeadDetail> {
  return api<{ lead: CrmLeadDetail }>(`/crm/leads/${id}/logs`, { method: "POST", json: body }).then((r) => r.lead);
}

export function transferCrmLeads(body: {
  fromUserId: number;
  toUserId: number;
  leadIds: number[];
  note: string;
}): Promise<{ count: number }> {
  return api<{ count: number }>("/crm/transfers", { method: "POST", json: body });
}
