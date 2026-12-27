// 跨标签页会话锁：同一份试卷的考试进度只允许一个窗口写入，防止「最后写入者胜」互相覆盖。
// - 优先 Web Locks API：浏览器在标签页崩溃/关闭时会自动释放锁，天然自愈
// - 环境不支持（部分 WebView / jsdom）时回退到 localStorage 拥有者记录 + 心跳：
//   持有者定期续期；心跳超过 staleMs 未续期视为持有者已崩溃，其他标签页可接管
// - 接管用「写入后回读校验」收窄竞态窗口；旧持有者的迟到心跳不会覆盖新持有者

export const LOCK_HEARTBEAT_MS = 5_000
export const LOCK_STALE_MS = 20_000

function defaultStorage() {
  try {
    return typeof globalThis.localStorage !== 'undefined' ? globalThis.localStorage : null
  } catch {
    return null
  }
}

export function supportsWebLocks(nav = globalThis.navigator) {
  return typeof nav?.locks?.request === 'function'
}

const ownerKeyOf = key => `${key}::owner`

export function createExamLock({
  key,
  ownerId,
  storage = defaultStorage(),
  now = () => Date.now(),
  staleMs = LOCK_STALE_MS,
  heartbeatMs = LOCK_HEARTBEAT_MS,
} = {}) {
  if (typeof key !== 'string' || !key) throw new Error('createExamLock: key 必须是非空字符串')
  if (typeof ownerId !== 'string' || !ownerId) throw new Error('createExamLock: ownerId 必须是非空字符串')

  let held = false
  let mode = null // 'web' | 'fallback'
  let releaseWeb = null
  let timer = null
  // release() 发生在 Web Lock 请求仍在途时（StrictMode 双挂载 / pagehide）：
  // 迟到的授予必须立刻交还，绝不能让已卸载的窗口持有锁
  let disposed = false

  const readOwner = () => {
    try {
      const raw = storage.getItem(ownerKeyOf(key))
      return raw ? JSON.parse(raw) : null
    } catch {
      return null
    }
  }

  const writeOwner = record => {
    try {
      storage.setItem(ownerKeyOf(key), JSON.stringify(record))
      return true
    } catch {
      return false
    }
  }

  const clearOwner = () => {
    try {
      storage.removeItem(ownerKeyOf(key))
    } catch {
      // 存储不可用时静默：锁随进程结束自然失效
    }
  }

  const isStale = record =>
    !record || typeof record.heartbeatAt !== 'number' || now() - record.heartbeatAt > staleMs

  function stopHeartbeat() {
    if (timer) {
      clearInterval(timer)
      timer = null
    }
  }

  function startHeartbeat() {
    stopHeartbeat()
    timer = setInterval(() => {
      if (!held || mode !== 'fallback') {
        stopHeartbeat()
        return
      }
      const record = readOwner()
      if (record && record.ownerId !== ownerId) {
        // 已被其他标签页接管：旧持有者让位，心跳不得覆盖新持有者
        held = false
        mode = null
        stopHeartbeat()
        return
      }
      writeOwner({ ownerId, heartbeatAt: now() })
    }, heartbeatMs)
  }

  function fallbackAcquire() {
    if (!storage) return false
    const record = readOwner()
    if (record && record.ownerId === ownerId) {
      held = true
      mode = 'fallback'
      startHeartbeat()
      return true
    }
    if (!isStale(record)) return false
    const stamp = now()
    if (!writeOwner({ ownerId, heartbeatAt: stamp })) return false
    const verify = readOwner() // 回读校验：被并发接管者覆盖即放弃
    if (!verify || verify.ownerId !== ownerId) return false
    held = true
    mode = 'fallback'
    startHeartbeat()
    return true
  }

  function webAcquire() {
    return new Promise(resolve => {
      let settled = false
      const finish = ok => {
        if (!settled) {
          settled = true
          resolve(ok)
        }
      }
      globalThis.navigator.locks
        .request(key, { ifAvailable: true }, lock => {
          // 被占用即拒绝（fail closed，绝不回退到心跳写入）；release 已发生则立刻交还
          if (!lock || disposed) {
            finish(false)
            return
          }
          held = true
          mode = 'web'
          finish(true)
          // 挂起回调内的 Promise 即持有锁；release 时 resolve 释放
          return new Promise(release => {
            releaseWeb = () => {
              releaseWeb = null
              release()
            }
          })
        })
        .then(() => {
          if (!held) finish(false)
        })
        .catch(() => {
          // 只有 request 本身抛错（环境异常）才回退心跳；竞态期间已释放也不再回退
          if (!held && !disposed) finish(fallbackAcquire())
        })
    })
  }

  function fallbackOwns() {
    const record = readOwner()
    return Boolean(record && record.ownerId === ownerId)
  }

  async function acquire() {
    disposed = false // release 后同一实例可再次 acquire（pageshow 重新获取）
    if (held) {
      if (mode !== 'fallback' || fallbackOwns()) return true
      // 回退模式下锁已被其他标签页接管（本页休眠/暂停期间发生）：让位后重走获取流程
      held = false
      mode = null
      stopHeartbeat()
    }
    // Web Locks 可用时锁的授予/拒绝完全交给浏览器；被占用即拒绝，
    // 只有 request 本身抛错（环境异常）才回退到心跳路径，避免两套记录互相打架。
    if (supportsWebLocks()) return webAcquire()
    return fallbackAcquire()
  }

  function release() {
    // 先标记弃权：在途的 Web Lock 请求授予后必须立刻交还（含 StrictMode/pagehide 场景）
    disposed = true
    stopHeartbeat()
    if (mode === 'web' && releaseWeb) {
      const releaseNow = releaseWeb
      releaseNow()
    }
    if (mode === 'fallback') {
      const record = readOwner()
      if (!record || record.ownerId === ownerId) clearOwner()
    }
    held = false
    mode = null
  }

  return {
    acquire,
    release,
    isHeld: () => held,
    mode: () => mode,
  }
}
