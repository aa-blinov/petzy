// @vitest-environment jsdom
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { installAntdA11y } from '../../src/utils/antdA11y'

async function tick(): Promise<void> {
  await new Promise((resolve) => requestAnimationFrame(() => resolve()))
  await new Promise((resolve) => setTimeout(resolve, 0))
}

function add(html: string): HTMLElement {
  const host = document.createElement('div')
  host.innerHTML = html
  const first = host.firstElementChild as HTMLElement
  document.body.appendChild(first)
  return first
}

beforeAll(() => {
  const root = document.createElement('div')
  root.id = 'root'
  document.body.appendChild(root)
  Element.prototype.getClientRects = () => [{ width: 10, height: 10 }] as unknown as DOMRectList
  installAntdA11y()
})

beforeEach(() => {
  const root = document.getElementById('root')!
  root.innerHTML = ''
  for (const el of Array.from(document.body.children)) {
    if (el !== root) el.remove()
  }
  document.dispatchEvent(new Event('pointerdown'))
})

describe('открытый слой', () => {
  it('страница за md-sheet прячется от диктора', async () => {
    document.getElementById('root')!.innerHTML = '<button id="opener">Открыть</button>'
    add('<div class="md-sheet"><button id="inside">Хорошо</button></div>')
    await tick()
    expect(document.getElementById('root')?.getAttribute('aria-hidden')).toBe('true')
  })

  it('страница за app-modal прячется от диктора', async () => {
    document.getElementById('root')!.innerHTML = '<button id="opener">Открыть</button>'
    add('<div class="app-modal"><button id="close">Закрыть</button></div>')
    await tick()
    expect(document.getElementById('root')?.getAttribute('aria-hidden')).toBe('true')
  })

  it('после закрытия страница снова видна', async () => {
    document.getElementById('root')!.innerHTML = '<button id="opener">Открыть</button>'
    const sheet = add('<div class="md-sheet"><button id="inside">Хорошо</button></div>')
    await tick()
    sheet.remove()
    await tick()
    expect(document.getElementById('root')?.hasAttribute('aria-hidden')).toBe(false)
  })

  it('фокус возвращается на то, что открыло слой', async () => {
    const opener = document.createElement('button')
    opener.id = 'opener'
    document.getElementById('root')!.appendChild(opener)
    opener.focus()
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }))
    const sheet = add('<div class="md-sheet"><button id="inside">Хорошо</button></div>')
    await tick()
    sheet.remove()
    await tick()
    expect(document.activeElement).toBe(opener)
  })

  it('Tab не уходит из слоя', async () => {
    document.getElementById('root')!.innerHTML = '<button id="outside">Вне</button>'
    add('<div class="md-sheet"><button id="inside">Хорошо</button></div>')
    await tick()
    document.getElementById('outside')?.focus()
    const event = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true })
    document.dispatchEvent(event)
    expect(event.defaultPrevented).toBe(true)
    expect(document.activeElement).toBe(document.getElementById('inside'))
  })
})
