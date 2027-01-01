// @vitest-environment jsdom
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { installKeyboardWatch } from '../../src/utils/keyboard'

/** То, что браузер сообщает о видимой части страницы. */
class FakeViewport extends EventTarget {
  offsetTop = 0
  height = 600
  scale = 1
}

const viewport = new FakeViewport()

function setInnerWidth(px: number) {
  Object.defineProperty(window, 'innerWidth', { value: px, configurable: true })
}

function setInnerHeight(px: number) {
  Object.defineProperty(window, 'innerHeight', { value: px, configurable: true })
}

/** Страница с одним полем и одной кнопкой. */
function screen(): void {
  document.body.innerHTML = '<main><input id="a" /><button id="b">Кнопка</button></main>'
}

function refreshViewport() {
  viewport.dispatchEvent(new Event('resize'))
}

beforeAll(() => {
  Object.defineProperty(window, 'visualViewport', { value: viewport, configurable: true })
  setInnerHeight(800)
  installKeyboardWatch()
})

beforeEach(() => {
  viewport.offsetTop = 0
  viewport.height = 600
  viewport.scale = 1
  setInnerHeight(800)
  screen()
  refreshViewport()
})

describe('клавиатура на экране', () => {
  it('поле под клавиатурой сдвигает страницу', () => {
    const input = document.getElementById('a') as HTMLInputElement
    input.focus()
    expect(document.documentElement.classList.contains('keyboard-open')).toBe(true)
    expect(document.documentElement.style.getPropertyValue('--keyboard-inset')).toBe('200px')
  })

  it('клавиатура в 120 пикселей и выше сдвигает страницу', () => {
    viewport.height = 680
    refreshViewport()
    const input = document.getElementById('a') as HTMLInputElement
    input.focus()
    expect(document.documentElement.classList.contains('keyboard-open')).toBe(true)
  })

  it('клавиатура ниже 120 пикселей страницу не сдвигает', () => {
    viewport.height = 681
    refreshViewport()
    const input = document.getElementById('a') as HTMLInputElement
    input.focus()
    expect(document.documentElement.classList.contains('keyboard-open')).toBe(false)
    expect(document.documentElement.style.getPropertyValue('--keyboard-inset')).toBe('0px')
  })

  it('фокус не на поле: клавиатура не считается открытой', () => {
    const button = document.getElementById('b') as HTMLButtonElement
    button.focus()
    expect(document.documentElement.classList.contains('keyboard-open')).toBe(false)
  })

  it('когда клавиатура ушла, страница возвращается на место', () => {
    const input = document.getElementById('a') as HTMLInputElement
    input.focus()
    viewport.height = 800
    refreshViewport()
    expect(document.documentElement.classList.contains('keyboard-open')).toBe(false)
    expect(document.documentElement.style.getPropertyValue('--keyboard-inset')).toBe('0px')
  })

  it('нижние элементы поднимаются над клавиатурой', () => {
    const input = document.getElementById('a') as HTMLInputElement
    input.focus()
    expect(document.documentElement.style.getPropertyValue('--keyboard-fixed-offset')).toBe('200px')
  })

  it('если страница сама уменьшилась, нижние элементы не поднимаются', () => {
    const input = document.getElementById('a') as HTMLInputElement
    input.focus()
    // Браузер, который сжимает страницу вместо того, чтобы накрывать её клавиатурой
    setInnerHeight(500)
    refreshViewport()
    expect(document.documentElement.style.getPropertyValue('--keyboard-inset')).toBe('200px')
    expect(document.documentElement.style.getPropertyValue('--keyboard-fixed-offset')).toBe('0px')
  })

  it('стабильная высота экрана не уменьшается при открытии клавиатуры', () => {
    expect(document.documentElement.style.getPropertyValue('--app-stable-vh')).toBe('800px')
    setInnerHeight(500)
    refreshViewport()
    expect(document.documentElement.style.getPropertyValue('--app-stable-vh')).toBe('800px')
  })

  it('панорама visualViewport.offsetTop на iPhone не выключает keyboard-open и не меняет отступ', () => {
    const input = document.getElementById('a') as HTMLInputElement
    input.focus()
    viewport.height = 500
    for (const offset of [0, 120, 240, 300]) {
      viewport.offsetTop = offset
      refreshViewport()
      expect(document.documentElement.classList.contains('keyboard-open')).toBe(true)
      expect(document.documentElement.style.getPropertyValue('--keyboard-inset')).toBe('300px')
      expect(document.documentElement.style.getPropertyValue('--keyboard-fixed-offset')).toBe('300px')
    }
  })

  it('переход фокуса между полями за 90 мс не снимает keyboard-open', () => {
    vi.useFakeTimers()
    try {
      document.body.innerHTML = '<main><input id="a" /><input id="b" /></main>'
      const a = document.getElementById('a') as HTMLInputElement
      const b = document.getElementById('b') as HTMLInputElement
      a.focus()
      refreshViewport()
      expect(document.documentElement.classList.contains('keyboard-open')).toBe(true)
      a.blur()
      vi.advanceTimersByTime(90)
      b.focus()
      vi.advanceTimersByTime(150)
      expect(document.documentElement.classList.contains('keyboard-open')).toBe(true)
    } finally {
      vi.useRealTimers()
    }
  })

  it('сворачивание и разворачивание панели Chrome при открытой клавиатуре не меняет отступ и стабильную высоту', () => {
    const prevWidth = window.innerWidth
    try {
      setInnerWidth(393)
      setInnerHeight(757)
      viewport.height = 757
      refreshViewport()
      expect(document.documentElement.style.getPropertyValue('--app-stable-vh')).toBe('757px')

      const input = document.getElementById('a') as HTMLInputElement
      setInnerHeight(659)
      viewport.height = 323
      input.focus()
      refreshViewport()

      const steps = [
        { innerHeight: 659, viewportHeight: 323 },
        { innerHeight: 757, viewportHeight: 421 },
        { innerHeight: 659, viewportHeight: 323 },
      ]
      for (const step of steps) {
        setInnerHeight(step.innerHeight)
        viewport.height = step.viewportHeight
        refreshViewport()
        expect(document.documentElement.classList.contains('keyboard-open')).toBe(true)
        expect(document.documentElement.style.getPropertyValue('--keyboard-inset')).toBe('336px')
        expect(document.documentElement.style.getPropertyValue('--keyboard-fixed-offset')).toBe('336px')
        expect(document.documentElement.style.getPropertyValue('--app-stable-vh')).toBe('757px')
      }
    } finally {
      setInnerWidth(prevWidth)
      setInnerHeight(800)
      refreshViewport()
    }
  })

  it('scroll у visualViewport при открытой клавиатуре не трогает keyboard-open, отступы и --vv-shift', () => {
    const input = document.getElementById('a') as HTMLInputElement
    setInnerHeight(659)
    viewport.height = 323
    viewport.offsetTop = 0
    input.focus()
    refreshViewport()

    const initialInset = document.documentElement.style.getPropertyValue('--keyboard-inset')
    const initialFixed = document.documentElement.style.getPropertyValue('--keyboard-fixed-offset')
    const initialShift = document.documentElement.style.getPropertyValue('--vv-shift')
    const initialStableVh = document.documentElement.style.getPropertyValue('--app-stable-vh')
    expect(document.documentElement.classList.contains('keyboard-open')).toBe(true)

    for (const offset of [0, 80, 200, 300]) {
      viewport.offsetTop = offset
      viewport.dispatchEvent(new Event('scroll'))
      expect(document.documentElement.classList.contains('keyboard-open')).toBe(true)
      expect(document.documentElement.style.getPropertyValue('--keyboard-inset')).toBe(initialInset)
      expect(document.documentElement.style.getPropertyValue('--keyboard-fixed-offset')).toBe(initialFixed)
      expect(document.documentElement.style.getPropertyValue('--vv-shift')).toBe(initialShift)
      expect(document.documentElement.style.getPropertyValue('--app-stable-vh')).toBe(initialStableVh)
    }
  })
})
