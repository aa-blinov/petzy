import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

describe('favicon.ico', () => {
  it('exists in public/ and has a valid ICO header so browsers never get 404', () => {
    const path = resolve(process.cwd(), 'public/favicon.ico')
    expect(existsSync(path)).toBe(true)
    const buf = readFileSync(path)
    expect(buf.length).toBeGreaterThan(100)
    // Standard Windows ICO header: reserved=0x0000, type=0x0001 (icon)
    expect(buf[0]).toBe(0)
    expect(buf[1]).toBe(0)
    expect(buf[2]).toBe(1)
    expect(buf[3]).toBe(0)
  })
})
