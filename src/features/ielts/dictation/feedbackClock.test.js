import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { scheduleFeedback } from './feedbackClock.js';

const flushMicrotasks = async () => {
  await Promise.resolve();
  await Promise.resolve();
};

const deferred = () => {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
};

const installBridge = (postMessage) => {
  vi.stubGlobal('window', {
    webkit: { messageHandlers: { dictationDelay: { postMessage } } },
  });
};

describe('scheduleFeedback', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2030-01-01T00:00:00.000Z'));
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('falls back to a normal JS timeout when the native bridge is absent', () => {
    vi.stubGlobal('window', {});
    const callback = vi.fn();
    scheduleFeedback(50, callback);
    vi.advanceTimersByTime(49);
    expect(callback).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(callback).toHaveBeenCalledTimes(1);
  });

  it('falls back when the native bridge shape is incomplete', () => {
    vi.stubGlobal('window', { webkit: { messageHandlers: { dictationDelay: {} } } });
    const callback = vi.fn();
    scheduleFeedback(15, callback);
    vi.advanceTimersByTime(15);
    expect(callback).toHaveBeenCalledTimes(1);
  });

  it('completes once from a valid native true reply after the requested delay', async () => {
    const reply = deferred();
    const postMessage = vi.fn(() => reply.promise);
    installBridge(postMessage);
    const callback = vi.fn();
    scheduleFeedback(100, callback);
    expect(postMessage).toHaveBeenCalledWith(100);

    vi.advanceTimersByTime(30);
    vi.setSystemTime(Date.now() + 70);
    reply.resolve(true);
    await flushMicrotasks();
    expect(callback).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(1000);
    await flushMicrotasks();
    expect(callback).toHaveBeenCalledTimes(1);
  });

  it('ignores an early native true reply and fires once at the deadline', async () => {
    const reply = deferred();
    installBridge(() => reply.promise);
    const callback = vi.fn();
    scheduleFeedback(1000, callback);

    vi.advanceTimersByTime(999);
    reply.resolve(true);
    await flushMicrotasks();
    expect(callback).not.toHaveBeenCalled();

    vi.advanceTimersByTime(1);
    expect(callback).toHaveBeenCalledTimes(1);
    await flushMicrotasks();
    expect(callback).toHaveBeenCalledTimes(1);
  });

  it.each([false, 'true', 1, null, undefined, { ok: true }])(
    'ignores a malformed native reply (%s) and keeps the fallback',
    async (value) => {
      const reply = deferred();
      installBridge(() => reply.promise);
      const callback = vi.fn();
      scheduleFeedback(50, callback);
      reply.resolve(value);
      await flushMicrotasks();
      expect(callback).not.toHaveBeenCalled();
      vi.advanceTimersByTime(50);
      expect(callback).toHaveBeenCalledTimes(1);
    },
  );

  it('falls back cleanly when the native promise rejects', async () => {
    const reply = deferred();
    installBridge(() => reply.promise);
    const callback = vi.fn();
    scheduleFeedback(40, callback);
    reply.reject(new Error('native unavailable'));
    await flushMicrotasks();
    expect(callback).not.toHaveBeenCalled();
    vi.advanceTimersByTime(40);
    expect(callback).toHaveBeenCalledTimes(1);
  });

  it('falls back cleanly when postMessage throws', () => {
    installBridge(() => {
      throw new Error('bridge broken');
    });
    const callback = vi.fn();
    scheduleFeedback(25, callback);
    vi.advanceTimersByTime(25);
    expect(callback).toHaveBeenCalledTimes(1);
  });

  it('ignores a late native true reply after the fallback already fired', async () => {
    const reply = deferred();
    installBridge(() => reply.promise);
    const callback = vi.fn();
    scheduleFeedback(20, callback);
    vi.advanceTimersByTime(20);
    expect(callback).toHaveBeenCalledTimes(1);

    vi.setSystemTime(Date.now() + 100);
    reply.resolve(true);
    await flushMicrotasks();
    expect(callback).toHaveBeenCalledTimes(1);
  });

  it('cancels both the JS fallback and a pending native completion', async () => {
    const reply = deferred();
    installBridge(() => reply.promise);
    const callback = vi.fn();
    const cancel = scheduleFeedback(100, callback);
    vi.advanceTimersByTime(10);
    expect(cancel()).toBeUndefined();
    cancel();
    vi.advanceTimersByTime(200);
    vi.setSystemTime(Date.now() + 200);
    reply.resolve(true);
    await flushMicrotasks();
    expect(callback).not.toHaveBeenCalled();
  });

  it('cancels cleanly after the feedback has already fired', () => {
    vi.stubGlobal('window', {});
    const callback = vi.fn();
    const cancel = scheduleFeedback(10, callback);
    vi.advanceTimersByTime(10);
    expect(callback).toHaveBeenCalledTimes(1);
    expect(() => cancel()).not.toThrow();
    vi.advanceTimersByTime(100);
    expect(callback).toHaveBeenCalledTimes(1);
  });

  it('validates bounds and callback type before arming anything', () => {
    const postMessage = vi.fn();
    installBridge(postMessage);
    const callback = vi.fn();
    for (const bad of [0, -1, 2001, 1.5, NaN, Infinity, '50', null]) {
      expect(() => scheduleFeedback(bad, callback)).toThrow(RangeError);
    }
    expect(() => scheduleFeedback(50, null)).toThrow(TypeError);
    expect(postMessage).not.toHaveBeenCalled();
    vi.advanceTimersByTime(3000);
    expect(callback).not.toHaveBeenCalled();
  });
});
