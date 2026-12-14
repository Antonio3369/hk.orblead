const TTL_MS = 30 * 60 * 1000;

type CacheEntry<T> = { expiresAt: number; value: T };

const adminOverviewCache = new Map<string, CacheEntry<unknown>>();
let globalEpoch = 0;

function cacheKey(userId: number, role: string): string {
  return `${globalEpoch}:${role}:${userId}`;
}

export function invalidateStatsCaches(): void {
  globalEpoch += 1;
  adminOverviewCache.clear();
}

export function getCachedAdminDashboardCharts<T>(
  userId: number,
  role: string,
  builder: () => T
): T {
  const key = cacheKey(userId, role);
  const now = Date.now();
  const hit = adminOverviewCache.get(key);
  if (hit && hit.expiresAt > now) return hit.value as T;
  const value = builder();
  adminOverviewCache.set(key, { value, expiresAt: now + TTL_MS });
  return value;
}