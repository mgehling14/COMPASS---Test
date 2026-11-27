const DEFAULT_TTL_MS = 30_000
const DEFAULT_MAX_ENTRIES = 32

export async function readCachedImpact<T>(
  cache: Map<string, { value: T; expiresAt: number }>,
  key: string,
  signal: AbortSignal,
  load: () => Promise<T>,
  now: () => number = Date.now,
  ttlMs = DEFAULT_TTL_MS,
  maxEntries = DEFAULT_MAX_ENTRIES,
): Promise<T> {
  signal.throwIfAborted()
  const cached = cache.get(key)
  if (cached && cached.expiresAt > now()) {
    // Refresh insertion order so the least recently used entry is evicted first.
    cache.delete(key)
    cache.set(key, cached)
    return cached.value
  }
  if (cached) cache.delete(key)

  const value = await load()
  signal.throwIfAborted()
  cache.set(key, { value, expiresAt: now() + ttlMs })
  while (cache.size > maxEntries) cache.delete(cache.keys().next().value as string)
  return value
}
