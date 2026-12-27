// src/test/setup.js 的 localStorage 环境自检：
// 验证 Node 26 遮蔽场景下安装的内存 Storage 满足测试依赖的语义
// （Node 24 下 jsdom 原生 localStorage 同样应通过这些断言）。
import { describe, it, expect, vi, afterEach } from 'vitest'

afterEach(() => {
  localStorage.clear()
  vi.restoreAllMocks()
})

describe('test storage environment', () => {
  it('bare localStorage works and round-trips strings', () => {
    expect(typeof localStorage.setItem).toBe('function')
    localStorage.setItem('a', '1')
    expect(localStorage.getItem('a')).toBe('1')
    expect(localStorage.getItem('missing')).toBeNull()
    localStorage.setItem('a', '2')
    expect(localStorage.getItem('a')).toBe('2')
  })

  it('window, globalThis and bare references share one store', () => {
    window.localStorage.setItem('shared', 'x')
    expect(localStorage.getItem('shared')).toBe('x')
    expect(globalThis.localStorage.getItem('shared')).toBe('x')
    expect(window.localStorage).toBe(localStorage)
  })

  it('sessionStorage is a separate store from localStorage', () => {
    localStorage.setItem('k', 'local')
    sessionStorage.setItem('k', 'session')
    expect(sessionStorage.getItem('k')).toBe('session')
    expect(localStorage.getItem('k')).toBe('local')
    sessionStorage.clear()
    expect(localStorage.getItem('k')).toBe('local')
  })

  it('exposes length, key() and enumerable own keys like a real Storage', () => {
    localStorage.setItem('b', '2')
    localStorage.setItem('a', '1')
    expect(localStorage.length).toBe(2)
    expect(localStorage.key(0)).toBe('b')
    expect(localStorage.key(5)).toBeNull()
    expect(Object.keys(localStorage).sort()).toEqual(['a', 'b'])
    localStorage.removeItem('b')
    expect(localStorage.length).toBe(1)
    expect(localStorage.key(0)).toBe('a')
    localStorage.clear()
    expect(localStorage.length).toBe(0)
    expect(localStorage.getItem('a')).toBeNull()
  })

  it('instances satisfy Storage.prototype spy interception', () => {
    const spy = vi.spyOn(Storage.prototype, 'setItem')
    localStorage.setItem('spied', 'v')
    expect(spy).toHaveBeenCalledWith('spied', 'v')
    expect(localStorage.getItem('spied')).toBe('v')

    const quota = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('quota', 'QuotaExceededError')
    })
    expect(() => localStorage.setItem('x', 'y')).toThrow('quota')
    expect(localStorage.getItem('x')).toBeNull()
    quota.mockRestore()
  })
})
