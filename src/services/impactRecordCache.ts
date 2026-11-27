const CACHE_TTL_MS = 30_000
const MAX_CACHE_ENTRIES = 80

type CachedEntry = { value: unknown; expiresAt: number }
const values = new Map<string, CachedEntry>()
const inFlight = new Map<string, Promise<unknown>>()

export function invalidateCachedImpactRecord(key: string) {
  values.delete(key)
}

export function loadCachedImpactRecord<T>(key: string, load: () => Promise<T>): Promise<T> {
  const cached = values.get(key)
  if (cached && cached.expiresAt > Date.now()) {
    values.delete(key)
    values.set(key, cached)
    return Promise.resolve(cached.value as T)
  }
  if (cached) values.delete(key)

  const existing = inFlight.get(key)
  if (existing) return existing as Promise<T>

  const request = load().then((value) => {
    values.set(key, { value, expiresAt: Date.now() + CACHE_TTL_MS })
    while (values.size > MAX_CACHE_ENTRIES) values.delete(values.keys().next().value as string)
    return value
  }).finally(() => inFlight.delete(key))
  inFlight.set(key, request)
  return request
}

export function prefetchImpactRecords<T>(records: T[], load: (record: T) => Promise<unknown>, concurrency = 3) {
  let cursor = 0
  const workers = Array.from({ length: Math.min(concurrency, records.length) }, async () => {
    while (cursor < records.length) {
      const record = records[cursor++]
      try { await load(record) } catch { /* A click retries records that could not be prefetched. */ }
    }
  })
  return Promise.all(workers)
}
