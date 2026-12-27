// Vitest 共享 setup
//
// localStorage 环境修复（Node 26+）：
// Node 26 在 globalThis 上自带 `localStorage`/`Storage`（Web Storage API），
// 但不传 --localstorage-file 时 localStorage 是 undefined。这个内置属性会
// 遮蔽 jsdom 注入的 window.localStorage，导致所有裸 `localStorage` 引用
// （含 jsdom window 内部）都是 undefined。这里在检测到不可用时，装一个
// 内存版 Storage 替代：
// - localStorage 与 sessionStorage 是两个独立实例（真实浏览器语义）；
// - 实例是 globalThis.Storage 的实例，因此 vi.spyOn(Storage.prototype,
//   'setItem') 能像在浏览器里一样拦截写入（reliability/ExamWorkspace 依赖）；
// - 键以自有可枚举属性暴露，Object.keys(localStorage) 可枚举。
// Node 24（无内置属性）下 jsdom 原生 localStorage 可用，保持原样不动。

function isUsableStorage(storage) {
  if (!storage || (typeof storage !== 'object' && typeof storage !== 'function')) return false
  try {
    const probeKey = '__ielts_storage_probe__'
    storage.setItem(probeKey, '1')
    const ok = storage.getItem(probeKey) === '1'
    storage.removeItem(probeKey)
    return ok
  } catch {
    return false
  }
}

if (typeof window !== 'undefined' && !isUsableStorage(window.localStorage)) {
  class Storage {
    #store = Object.create(null)

    get length() {
      return Object.keys(this.#store).length
    }

    key(index) {
      return Object.keys(this.#store)[index] ?? null
    }

    getItem(key) {
      key = String(key)
      return Object.prototype.hasOwnProperty.call(this.#store, key) ? this.#store[key] : null
    }

    setItem(key, value) {
      key = String(key)
      this.#store[key] = String(value)
      // 镜像为自有可枚举属性，对齐 jsdom Storage：Object.keys(localStorage)
      // 与 localStorage['key'] 直读都能像真实浏览器一样工作。
      Object.defineProperty(this, key, { value: this.#store[key], writable: true, enumerable: true, configurable: true })
    }

    removeItem(key) {
      delete this.#store[String(key)]
      delete this[String(key)]
    }

    clear() {
      this.#store = Object.create(null)
      for (const key of Object.keys(this)) delete this[key]
    }
  }

  // jsdom window 上原本没有该属性（Node 26 遮蔽所致），直接赋值即可。
  window.localStorage = new Storage()
  window.sessionStorage = new Storage()
  // 覆盖 Node 26 的内置（返回 undefined 的 getter），让裸 `localStorage`、
  // `Storage.prototype` spy 都指向同一套内存实现。
  Object.defineProperty(globalThis, 'Storage', { value: Storage, configurable: true, writable: true })
  Object.defineProperty(globalThis, 'localStorage', { value: window.localStorage, configurable: true, writable: true })
  Object.defineProperty(globalThis, 'sessionStorage', { value: window.sessionStorage, configurable: true, writable: true })
}

// jsdom 未实现 window.matchMedia；useMediaQuery 系列 hook 需要一个
// 静态 stub（matches 恒为 false → 测试统一按桌面视口渲染）。
if (typeof window !== 'undefined' && typeof window.matchMedia !== 'function') {
  window.matchMedia = (query) => ({
    matches: false,
    media: query,
    onchange: null,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    dispatchEvent: () => false,
  })
}

// jsdom 缺失的浏览器 API polyfill —— 真实浏览器都有。
// 不补的话，任何"单步走"触及滚动/尺寸观察的组件会在测试里抛错，
// 使冒烟测试无法覆盖到真正的交互路径（radix 负数崩溃 bug 当初就
// 因为测试从没走到那一步而漏网）。
if (typeof Element !== 'undefined') {
  if (!Element.prototype.scrollIntoView) Element.prototype.scrollIntoView = () => {}
  if (!Element.prototype.scrollTo) Element.prototype.scrollTo = () => {}
}
if (typeof globalThis.ResizeObserver === 'undefined') {
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
}
