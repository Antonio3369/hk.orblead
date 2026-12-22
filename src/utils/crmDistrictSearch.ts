/** 區域關鍵字篩選：支持省略「區」字，如「沙田」→「沙田區」。 */
export function filterDistrictsByQuery(districts: readonly string[], query: string): string[] {
  const q = query.trim();
  if (!q) return [...districts];
  const stripDistrictSuffix = (s: string) => s.replace(/區$/, "");
  const qn = stripDistrictSuffix(q);
  return districts.filter((d) => d.includes(q) || stripDistrictSuffix(d).includes(qn));
}