import { useMemo, useState } from "react";
import type { CrmTimeFilter } from "@/utils/crmLeadFilters";
import { filterDistrictsByQuery } from "@/utils/crmDistrictSearch";

export type CrmListFilterState = {
  district: string;
  time: CrmTimeFilter;
  product: string;
  customDate: string;
};

export function CrmListFilters({
  districts,
  products,
  value,
  onChange,
}: {
  today?: string;
  districts: string[];
  products: string[];
  value: CrmListFilterState;
  onChange: (next: CrmListFilterState) => void;
}) {
  const timeActive = value.time;
  const [districtQuery, setDistrictQuery] = useState("");
  const districtOptions = useMemo(
    () => filterDistrictsByQuery(districts, districtQuery),
    [districts, districtQuery]
  );
  return (
    <div className="crm-filters">
      <div className="crm-filter-block">
        <span className="crm-label">地區</span>
        <input
          type="search"
          className="crm-district-search"
          placeholder="搜尋區域，例如：沙田"
          value={districtQuery}
          onChange={(e) => setDistrictQuery(e.target.value)}
          autoComplete="off"
          enterKeyHint="search"
          aria-label="搜尋地區"
        />
        <div className="crm-chips crm-chips--scroll">
          <button
            type="button"
            className={`crm-chip crm-chip--sm ${value.district === "" ? "crm-chip--on" : ""}`}
            onClick={() => onChange({ ...value, district: "" })}
          >
            全部
          </button>
          {districtOptions.map((d) => (
            <button
              key={d}
              type="button"
              className={`crm-chip crm-chip--sm ${value.district === d ? "crm-chip--on" : ""}`}
              onClick={() => onChange({ ...value, district: d })}
            >
              {d}
            </button>
          ))}
          <button
            type="button"
            className={`crm-chip crm-chip--sm ${value.district === "__unset__" ? "crm-chip--on" : ""}`}
            onClick={() => onChange({ ...value, district: "__unset__" })}
          >
            未填
          </button>
        </div>
      </div>
      <div className="crm-filter-block">
        <span className="crm-label">時間（下次跟進）</span>
        <div className="crm-chips crm-chips--scroll">
          {(
            [
              ["", "全部"],
              ["today", "今天"],
              ["tomorrow", "明天"],
              ["week", "本週"],
              ["none", "未約"],
            ] as const
          ).map(([key, label]) => (
            <button
              key={label}
              type="button"
              className={`crm-chip crm-chip--sm ${timeActive === key ? "crm-chip--on" : ""}`}
              onClick={() =>
                onChange({ ...value, time: key as CrmTimeFilter, customDate: key === "" ? "" : value.customDate })
              }
            >
              {label}
            </button>
          ))}
          <label className={`crm-chip crm-chip--sm ${timeActive.startsWith("date:") ? "crm-chip--on" : ""}`}>
            指定日
            <input
              type="date"
              value={timeActive.startsWith("date:") ? timeActive.slice(5) : value.customDate}
              onChange={(e) => {
                const day = e.target.value;
                onChange({
                  ...value,
                  customDate: day,
                  time: day ? (`date:${day}` as CrmTimeFilter) : "",
                });
              }}
            />
          </label>
        </div>
      </div>
      <div className="crm-filter-block">
        <span className="crm-label">需求</span>
        <div className="crm-chips crm-chips--scroll">
          <button
            type="button"
            className={`crm-chip crm-chip--sm ${value.product === "" ? "crm-chip--on" : ""}`}
            onClick={() => onChange({ ...value, product: "" })}
          >
            全部
          </button>
          {products.map((p) => (
            <button
              key={p}
              type="button"
              className={`crm-chip crm-chip--sm ${value.product === p ? "crm-chip--on" : ""}`}
              onClick={() => onChange({ ...value, product: p })}
            >
              {p}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}