// sessionLock 的聚焦测试：跨标签页防「最后写入者胜」。
// - 回退路径（localStorage 拥有者 + 心跳）覆盖同源双标签页的获取/阻塞/接管/释放
// - Web Locks 路径用注入的假 navigator.locks 验证授予/拒绝/释放
// 回退路径就是 jsdom 下的真实路径（无 navigator.locks），考试外壳在测试里也走它。
import { describe, expect, it, vi, afterEach } from 'vitest'
import {
  createExamLock,
  supportsWebLocks,
  LOCK_STALE_MS,
} from './sessionLock.js'

const LOCK_KEY = 'irl-exam-lock:test-exam'

function memoryStorage() {
  const map = new Map()
  return {
    getItem: key => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => map.set(key, String(value)),
    removeItem: key => map.delete(key),
  }
}

// 手动时钟：时间只随 clock.advance 前进；配合 vi.useFakeTimers 驱动心跳定时器。
function fakeClock(start = 1_800_000_000_000) {
  let t = start
  return {
    now: () => t,
    advance: ms => { t += ms },
  }
}

function makeLock(storage, clock, ownerId, overrides = {}) {
  return createExamLock({
    key: LOCK_KEY,
    ownerId,
    storage,
    now: clock.now,
    ...overrides,
  })
}

const ownerRecordOf = storage => JSON.parse(storage.getItem(`${LOCK_KEY}::owner`))

afterEach(() => {
  vi.useRealTimers()
})

describe('回退路径：同源双标签页（localStorage 拥有者 + 心跳）', () => {
  it('第一个标签页获得锁，第二个被阻塞且不产生任何写入', async () => {
    const storage = memoryStorage()
    const clock = fakeClock()
    const tab1 = makeLock(storage, clock, 'tab-1')
    const tab2 = makeLock(storage, clock, 'tab-2')

    await expect(tab1.acquire()).resolves.toBe(true)
    await expect(tab2.acquire()).resolves.toBe(false)
    expect(ownerRecordOf(storage).ownerId).toBe('tab-1')
  })

  it('持有者心跳续期内，阻塞方等待多久都拿不到锁', async () => {
    vi.useFakeTimers()
    const storage = memoryStorage()
    const clock = fakeClock()
    const tab1 = makeLock(storage, clock, 'tab-1')
    const tab2 = makeLock(storage, clock, 'tab-2')
    await tab1.acquire()

    // 每轮推进 10s：先让 tab1 的心跳定时器（5s 间隔）走完并续期，tab2 再尝试
    for (let i = 0; i < 3; i += 1) {
      vi.advanceTimersByTime(10_000)
      clock.advance(10_000)
      await expect(tab2.acquire()).resolves.toBe(false)
    }
    expect(ownerRecordOf(storage).ownerId).toBe('tab-1')
    tab1.release()
    vi.useRealTimers()
  })

  it('持有者「崩溃」（心跳定时器消失）后，阻塞方可按过期判定接管，旧持有者不得夺回', async () => {
    vi.useFakeTimers()
    const storage = memoryStorage()
    const clock = fakeClock()
    const tab1 = makeLock(storage, clock, 'tab-1')
    const tab2 = makeLock(storage, clock, 'tab-2')
    await tab1.acquire()

    vi.clearAllTimers() // tab1 崩溃：心跳定时器消失
    clock.advance(LOCK_STALE_MS + 1)
    await expect(tab2.acquire()).resolves.toBe(true)
    expect(ownerRecordOf(storage).ownerId).toBe('tab-2')

    // 旧持有者恢复后重试：记录仍归 tab-2 且未过期，不得夺回
    clock.advance(1000)
    await expect(tab1.acquire()).resolves.toBe(false)
    expect(ownerRecordOf(storage).ownerId).toBe('tab-2')
    tab2.release()
    vi.useRealTimers()
  })

  it('释放后锁立即可被其他标签页获取，且不残留拥有者记录', async () => {
    const storage = memoryStorage()
    const clock = fakeClock()
    const tab1 = makeLock(storage, clock, 'tab-1')
    const tab2 = makeLock(storage, clock, 'tab-2')
    await tab1.acquire()
    tab1.release()
    expect(storage.getItem(`${LOCK_KEY}::owner`)).toBeNull()
    await expect(tab2.acquire()).resolves.toBe(true)
    tab2.release()
  })

  it('接管后旧持有者的迟到心跳让位，不覆盖新持有者', async () => {
    vi.useFakeTimers()
    const storage = memoryStorage()
    const clock = fakeClock()
    const tab1 = makeLock(storage, clock, 'tab-1')
    await tab1.acquire()

    // 模拟接管：拥有者记录换成 tab-2（心跳新鲜）
    storage.setItem(`${LOCK_KEY}::owner`, JSON.stringify({ ownerId: 'tab-2', heartbeatAt: clock.now() }))
    vi.advanceTimersByTime(6000) // tab1 的旧心跳到点：发现易主即让位
    expect(ownerRecordOf(storage).ownerId).toBe('tab-2')
    expect(tab1.isHeld()).toBe(false)
    vi.useRealTimers()
  })

  it('被接管过的持有者再次 acquire 会先复核归属，不盲报成功', async () => {
    const storage = memoryStorage()
    const clock = fakeClock()
    const tab1 = makeLock(storage, clock, 'tab-1')
    await tab1.acquire()
    storage.setItem(`${LOCK_KEY}::owner`, JSON.stringify({ ownerId: 'tab-2', heartbeatAt: clock.now() }))
    await expect(tab1.acquire()).resolves.toBe(false)
    expect(tab1.isHeld()).toBe(false)
  })

  it('同一 ownerId 重复 acquire 幂等', async () => {
    const storage = memoryStorage()
    const clock = fakeClock()
    const tab1 = makeLock(storage, clock, 'tab-1')
    await expect(tab1.acquire()).resolves.toBe(true)
    await expect(tab1.acquire()).resolves.toBe(true)
    expect(tab1.isHeld()).toBe(true)
    tab1.release()
  })
})

describe('Web Locks 路径（注入假 navigator.locks）', () => {
  function fakeWebLocks() {
    const held = new Map()
    const waiters = new Map()
    return {
      api: {
        request: (name, options, callback) => {
          if (held.has(name)) {
            if (options?.ifAvailable) {
              return Promise.resolve(callback(null))
            }
            return new Promise(resolve => {
              waiters.has(name) || waiters.set(name, [])
              waiters.get(name).push({ callback, resolve })
            })
          }
          held.set(name, true)
          return Promise.resolve(
            callback({
              name,
              mode: options?.mode ?? 'exclusive',
            }).then(() => {
              held.delete(name)
              const queue = waiters.get(name) ?? []
              const next = queue.shift()
              if (next) {
                held.set(name, true)
                next.resolve(next.callback({ name }).then(() => held.delete(name)))
              }
            }),
          )
        },
      },
      isHeld: name => held.has(name),
    }
  }

  it('授予第一个请求者、ifAvailable 拒绝第二个、release 释放锁', async () => {
    const web = fakeWebLocks()
    vi.stubGlobal('navigator', { locks: web.api })
    expect(supportsWebLocks()).toBe(true)

    const storage = memoryStorage()
    const tab1 = createExamLock({ key: LOCK_KEY, ownerId: 'tab-1', storage, now: () => Date.now() })
    const tab2 = createExamLock({ key: LOCK_KEY, ownerId: 'tab-2', storage, now: () => Date.now() })

    await expect(tab1.acquire()).resolves.toBe(true)
    expect(tab1.mode()).toBe('web')
    // Web Locks 生效时不写回退记录
    expect(storage.getItem(`${LOCK_KEY}::owner`)).toBeNull()
    await expect(tab2.acquire()).resolves.toBe(false)

    tab1.release()
    // 释放经微任务链路传播到假 locks 的 held 表
    await vi.waitFor(() => expect(web.isHeld(LOCK_KEY)).toBe(false))
    await expect(tab2.acquire()).resolves.toBe(true)
    tab2.release()
    vi.unstubAllGlobals()
  })

  it('request 抛错时回退到心跳路径', async () => {
    vi.stubGlobal('navigator', {
      locks: { request: () => Promise.reject(new Error('locks unavailable')) },
    })
    const storage = memoryStorage()
    const lock = createExamLock({ key: LOCK_KEY, ownerId: 'tab-1', storage, now: () => Date.now() })
    await expect(lock.acquire()).resolves.toBe(true)
    expect(lock.mode()).toBe('fallback')
    expect(ownerRecordOf(storage).ownerId).toBe('tab-1')
    lock.release()
    vi.unstubAllGlobals()
  })

  it('被占用即 fail closed：拒绝后绝不写回退拥有者记录（第二标签页不得获得写入权）', async () => {
    const web = fakeWebLocks()
    vi.stubGlobal('navigator', { locks: web.api })
    const storage = memoryStorage()
    const tab1 = createExamLock({ key: LOCK_KEY, ownerId: 'tab-1', storage, now: () => Date.now() })
    const tab2 = createExamLock({ key: LOCK_KEY, ownerId: 'tab-2', storage, now: () => Date.now() })
    await expect(tab1.acquire()).resolves.toBe(true)
    await expect(tab2.acquire()).resolves.toBe(false)
    expect(tab2.mode()).toBeNull()
    expect(storage.getItem(`${LOCK_KEY}::owner`)).toBeNull() // 无任何回退写入
    tab1.release()
    vi.unstubAllGlobals()
  })

  it('在途请求期间 release：迟到的授予立刻交还，resolve 为 false，绝不残留持有', async () => {
    let grant
    vi.stubGlobal('navigator', {
      locks: {
        request: (name, options, cb) => new Promise(resolve => {
          grant = () => resolve(cb({ name }))
        }),
      },
    })
    const storage = memoryStorage()
    const lock = createExamLock({ key: LOCK_KEY, ownerId: 'tab-1', storage, now: () => Date.now() })
    const pending = lock.acquire()
    lock.release() // StrictMode 卸载 / pagehide：请求尚未授予
    grant() // 迟到的授予
    await expect(pending).resolves.toBe(false)
    expect(lock.isHeld()).toBe(false)
    expect(lock.mode()).toBeNull()
    vi.unstubAllGlobals()
  })
})

describe('参数校验', () => {
  it('缺少 key 或 ownerId 直接抛错', () => {
    const storage = memoryStorage()
    expect(() => createExamLock({ ownerId: 'tab-1', storage })).toThrow()
    expect(() => createExamLock({ key: LOCK_KEY, storage })).toThrow()
  })
})
