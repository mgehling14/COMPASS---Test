const DEFAULT_TTL_MS = 30_000
const DEFAULT_MAX_ENTRIES = 32
const sharedRequests = new WeakMap<object, Map<string, Promise<unknown>>>()

function waitForSignal<T>(request: Promise<T>, signal: AbortSignal): Promise<T> {
  if (signal.aborted) return Promise.reject(signal.reason || new DOMException('Aborted', 'AbortError'))
  return new Promise((resolve, reject) => {
    const abort = () => reject(signal.reason || new DOMException('Aborted', 'AbortError'))
    signal.addEventListener('abort', abort, { once: true })
    request.then(
      (value) => { signal.removeEventListener('abort', abort); resolve(value) },
      (error) => { signal.removeEventListener('abort', abort); reject(error) },
    )
  })
}

/** Cache and coalesce a request while allowing each view to cancel only its own wait. */
export async function readSharedCachedImpact<T>(
  cache: Map<string, { value: T; expiresAt: number }>,
  key: string,
  signal: AbortSignal,
  load: (signal: AbortSignal) => Promise<T>,
  now: () => number = Date.now,
  ttlMs = DEFAULT_TTL_MS,
  maxEntries = DEFAULT_MAX_ENTRIES,
): Promise<T> {
  signal.throwIfAborted()
  const cached = cache.get(key)
  if (cached && cached.expiresAt > now()) {
    cache.delete(key)
    cache.set(key, cached)
    return cached.value
  }
  if (cached) cache.delete(key)

  let requests = sharedRequests.get(cache)
  if (!requests) { requests = new Map(); sharedRequests.set(cache, requests) }
  let request = requests.get(key) as Promise<T> | undefined
  if (!request) {
    const requestController = new AbortController()
    request = load(requestController.signal).then((value) => {
      cache.set(key, { value, expiresAt: now() + ttlMs })
      while (cache.size > maxEntries) cache.delete(cache.keys().next().value as string)
      return value
    }).finally(() => requests?.delete(key))
    requests.set(key, request)
  }
  return waitForSignal(request, signal)
}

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
