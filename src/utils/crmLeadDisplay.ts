import type { CrmLead } from "@/api/crm";

export const CRM_DISTRICTS = ["中環", "銅鑼灣", "尖沙咀", "長沙灣", "香港仔", "灣仔"] as const;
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