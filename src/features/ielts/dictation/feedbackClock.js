const MIN_DELAY_MS = 1;
const MAX_DELAY_MS = 2000;

function elapsedSince(startedAt, startedPerformance) {
  const wall = Date.now() - startedAt;
  if (typeof performance === 'undefined' || typeof performance.now !== 'function') {
    return wall;
  }
  return Math.max(wall, performance.now() - startedPerformance);
}

export function scheduleFeedback(ms, callback) {
  if (!Number.isInteger(ms) || ms < MIN_DELAY_MS || ms > MAX_DELAY_MS) {
    throw new RangeError('feedback delay must be an integer from 1 to 2000 ms');
  }
  if (typeof callback !== 'function') {
    throw new TypeError('feedback callback must be a function');
  }

  let settled = false;
  let cancelled = false;
  let timerId = null;
  const startedAt = Date.now();
  const startedPerformance =
    typeof performance !== 'undefined' && typeof performance.now === 'function'
      ? performance.now()
      : 0;

  const finish = () => {
    if (settled || cancelled) return;
    settled = true;
    if (timerId !== null) {
      clearTimeout(timerId);
      timerId = null;
    }
    callback();
  };

  timerId = setTimeout(finish, ms);

  try {
    const bridge =
      typeof window !== 'undefined'
        ? window.webkit?.messageHandlers?.dictationDelay
        : undefined;
    if (bridge && typeof bridge.postMessage === 'function') {
      const reply = bridge.postMessage(ms);
      if (reply && typeof reply.then === 'function') {
        Promise.resolve(reply)
          .then((value) => {
            if (settled || cancelled || value !== true) return;
            if (elapsedSince(startedAt, startedPerformance) < ms) return;
            finish();
          })
          .catch(() => {});
      }
    }
  } catch {
    // Native bridge is optional; JS fallback remains armed.
  }

  return () => {
    if (settled || cancelled) return;
    cancelled = true;
    if (timerId !== null) {
      clearTimeout(timerId);
      timerId = null;
    }
  };
}
