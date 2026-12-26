// Sliding-window limiter kept in memory. It runs synchronously, so parallel requests from the
// same key are counted one by one and cannot slip past the limit together. Memory is bounded by
// maxKeys.
// shortcut: counts are per instance; behind a load balancer with several instances move this to Redis.
export function createLimiter({ limit, windowMs, maxKeys = 50_000, now = Date.now }) {
  const hits = new Map();

  function recent(key) {
    const cutoff = now() - windowMs;
    const list = (hits.get(key) ?? []).filter((t) => t > cutoff);
    if (list.length) hits.set(key, list);
    else hits.delete(key);
    return list;
  }

  function check(key) {
    const list = recent(key);
    if (list.length < limit) return { ok: true, retryAfterMs: 0 };
    return { ok: false, retryAfterMs: list[0] + windowMs - now() };
  }

  // Frees one slot without ever forgetting a key that is at its limit: a flood of fresh keys can
  // neither wipe a lockout nor lock everyone else out.
  function makeRoom() {
    for (const k of hits.keys()) recent(k);
    if (hits.size < maxKeys) return true;
    for (const [k, list] of hits) {
      if (list.length < limit) {
        hits.delete(k);
        return true;
      }
    }
    return false;
  }

  function hit(key) {
    const result = check(key);
    if (!result.ok) return result;
    if (!hits.has(key) && hits.size >= maxKeys && !makeRoom()) return { ok: false, retryAfterMs: windowMs };
    hits.set(key, [...recent(key), now()]);
    return result;
  }

  function release(key) {
    const list = recent(key);
    list.pop();
    if (list.length) hits.set(key, list);
    else hits.delete(key);
  }

  const sweep = setInterval(() => { for (const key of hits.keys()) recent(key); }, 60_000);
  sweep.unref();

  return { check, hit, release };
}
