import { readdirSync, readFileSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const srcRoot = resolve(process.cwd(), 'src')

function walkSourceFiles(dir: string): string[] {
  const out: string[] = []
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) {
      out.push(...walkSourceFiles(full))
    } else if (/\.(css|ts|tsx)$/.test(entry.name)) {
      out.push(full)
    }
  }
  return out
}

function stripComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1')
}

function isAllowedRadiusValue(raw: string): boolean {
  const value = raw
    .trim()
    .replace(/!important/g, '')
    .trim()
    .replace(/^['"]|['"]$/g, '')
  if (!value) return true
  if (value === '0' || value === 'inherit' || value === '50%') return true
  const tokens = value.split(/\s+/)
  return tokens.every(
    (t) =>
      t === '0' ||
      t === '50%' ||
      t === 'inherit' ||
      /^var\(--(?:radius-[a-z]+|md-sys-shape-corner-[a-z-]+)\)$/.test(t),
  )
}

describe('unified border-radius token system', () => {
  it('contains no raw pixel or numeric border-radius literals outside artistic frames', () => {
    const violations: string[] = []
    for (const file of walkSourceFiles(srcRoot)) {
      const rel = relative(srcRoot, file).replace(/\\/g, '/')
      // Decorative photo frame silhouettes (polaroid, arch, sticker, glass, etc.) are art, not UI controls.
      if (rel === 'utils/petLook.ts') continue
      const content = stripComments(readFileSync(file, 'utf8'))
      const lines = content.split('\n')
      lines.forEach((line, idx) => {
        for (const match of line.matchAll(/border-radius\s*:\s*([^;}{]+)/g)) {
          const val = match[1].trim()
          if (!isAllowedRadiusValue(val)) {
            violations.push(`${rel}:${idx + 1} -> border-radius: ${val}`)
          }
        }
        for (const match of line.matchAll(/borderRadius\s*:\s*(['"][^'"]+['"]|-?\d+(?:\.\d+)?)/g)) {
          const val = match[1].trim()
          if (!isAllowedRadiusValue(val)) {
            violations.push(`${rel}:${idx + 1} -> borderRadius: ${val}`)
          }
        }
      })
    }
    expect(violations).toEqual([])
  })

  it('keeps role-consistent corner tokens across key shared components', () => {
    const read = (rel: string) => readFileSync(resolve(srcRoot, rel), 'utf8')

    const petAdded = read('components/PetAddedSheet.tsx')
    expect(petAdded).toContain("borderRadius: 'var(--radius-pill)'")
    expect(petAdded).not.toContain("minHeight: 'var(--btn-height)', border: 'none', borderRadius: 'var(--radius-md)'")

    const globals = read('styles/globals.css')
    expect(globals).toMatch(/\.pill-icon--feed\s*\{[^}]*border-radius:\s*var\(--radius-md\);/)
    expect(globals).toMatch(/\.chip\s*\{[^}]*border-radius:\s*var\(--radius-sm\);/)
    expect(globals).toMatch(/\.md-sheet__handle-bar\s*\{[^}]*border-radius:\s*var\(--radius-pill\);/)
    expect(globals).toMatch(/\.legal-page__notice\s*\{[^}]*border-radius:\s*var\(--radius-lg\);/)

    const historyFilter = read('components/HistoryFilterSheet.tsx')
    expect(historyFilter).toContain("borderRadius: 'var(--radius-lg)'")

    const pets = read('pages/Pets.tsx')
    expect(pets).toMatch(/height:\s*'72px',\s*borderRadius:\s*'var\(--radius-md\)'/)
  })
})
