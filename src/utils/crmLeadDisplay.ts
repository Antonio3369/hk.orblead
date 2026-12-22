import type { CrmLead } from "@/api/crm";

export const CRM_DISTRICTS = [
  "中西區",
  "灣仔區",
  "東區",
  "南區",
  "油尖旺區",
  "深水埗區",
  "九龍城區",
  "黃大仙區",
  "觀塘區",
  "葵青區",
  "荃灣區",
  "屯門區",
  "元朗區",
  "北區",
  "大埔區",
  "沙田區",
  "西貢區",
  "離島區",
] as const;
export type CrmDistrict = (typeof CRM_DISTRICTS)[number];

export function formatCrmAddress(lead: Pick<CrmLead, "district" | "address">): string {
  const street = lead.address.trim();
  const district = lead.district.trim();
  if (district && (CRM_DISTRICTS as readonly string[]).includes(district) && street) {
    return `${district} ${street}`;
  }
  return street;
}

export function leadDistrictKey(lead: Pick<CrmLead, "district">): string {
  const district = lead.district.trim();
  if (district && (CRM_DISTRICTS as readonly string[]).includes(district)) return district;
  return "__unset__";
}