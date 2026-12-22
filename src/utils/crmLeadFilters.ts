import type { CrmLead } from "@/api/crm";
import { addDaysYmd } from "@/api/crm";
import { leadDistrictKey } from "@/utils/crmLeadDisplay";

export type CrmDistrictFilter = string;
export type CrmTimeFilter = "" | "today" | "tomorrow" | "week" | "none" | `date:${string}`;
export type CrmProductFilter = string;

function weekRangeHk(today: string): { start: string; end: string } {
  const [y, m, d] = today.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const dow = dt.getUTCDay();
  const mondayOffset = dow === 0 ? -6 : 1 - dow;
  const start = addDaysYmd(today, mondayOffset);
  const end = addDaysYmd(start, 6);
  return { start, end };
}

export function matchCrmFilters(
  lead: CrmLead,
  today: string,
  filters: {
    district: CrmDistrictFilter;
    time: CrmTimeFilter;
    product: CrmProductFilter;
  }
): boolean {
  if (filters.district) {
    if (leadDistrictKey(lead) !== filters.district) return false;
  }
  if (filters.product) {
    if (!lead.products.includes(filters.product)) return false;
  }
  if (filters.time) {
    const next = lead.nextOn?.trim() || null;
    if (filters.time === "none") {
      if (next) return false;
    } else if (filters.time === "today") {
      if (next !== today) return false;
    } else if (filters.time === "tomorrow") {
      if (next !== addDaysYmd(today, 1)) return false;
    } else if (filters.time === "week") {
      if (!next) return false;
      const { start, end } = weekRangeHk(today);
      if (next < start || next > end) return false;
    } else if (filters.time.startsWith("date:")) {
      const day = filters.time.slice(5);
      if (next !== day) return false;
    }
  }
  return true;
}