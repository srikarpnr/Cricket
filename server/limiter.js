// Sliding-window limiter kept in memory. It runs synchronously, so parallel requests from the
// same key are counted one by one and cannot slip past the limit together.
// shortcut: counts are per instance; behind a load balancer with several instances move this to Redis.
export function createLimiter({ limit, windowMs, now = Date.now }) {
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

  function hit(key) {
    const result = check(key);
    if (result.ok) hits.set(key, [...recent(key), now()]);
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
