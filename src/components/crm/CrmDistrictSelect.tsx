import { useMemo, useState, type RefObject } from "react";
import { filterDistrictsByQuery } from "@/utils/crmDistrictSearch";

export function CrmDistrictSelect({
  id,
  districts,
  value,
  onChange,
  inputRef,
}: {
  id: string;
  districts: string[];
  value: string;
  onChange: (next: string) => void;
  inputRef?: RefObject<HTMLInputElement | null>;
}) {
  const [query, setQuery] = useState("");
  const filtered = useMemo(() => filterDistrictsByQuery(districts, query), [districts, query]);

  return (
    <div className="crm-district-select">
      <input
        id={id}
        ref={inputRef}
        type="search"
        className="crm-district-search"
        placeholder="輸入關鍵字搜尋區域，例如：沙田"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        autoComplete="off"
        enterKeyHint="search"
        aria-describedby={value ? `${id}-picked` : undefined}
      />
      {value ? (
        <p id={`${id}-picked`} className="crm-district-picked">
          已選：<strong>{value}</strong>
          <button type="button" className="btn btn-sm btn-ghost crm-district-clear" onClick={() => onChange("")}>
            清除
          </button>
        </p>
      ) : (
        <p className="crm-muted crm-district-hint">請搜尋並點選區域</p>
      )}
      <ul className="crm-district-options" role="listbox" aria-label="區域選項">
        {filtered.length === 0 ? <li className="crm-muted crm-district-options-empty">沒有符合的區域</li> : null}
        {filtered.map((d) => (
          <li key={d}>
            <button
              type="button"
              role="option"
              aria-selected={value === d}
              className={`crm-district-option ${value === d ? "crm-district-option--on" : ""}`}
              onClick={() => {
                onChange(d);
                setQuery("");
              }}
            >
              {d}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}