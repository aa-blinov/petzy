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
  if (value === '0' || value === 'inherit') return true
  const tokens = value.split(/\s+/)
  return tokens.every(
    (t) =>
      t === '0' ||
      t === 'inherit' ||
      /^var\(--(?:radius-[a-z]+|md-sys-shape-corner-[a-z-]+)\)$/.test(t),
  )
}

describe('unified border-radius token system', () => {
  it('contains no raw pixel, numeric, or 50% border-radius literals outside :root and artistic frames', () => {
    const violations: string[] = []
    for (const file of walkSourceFiles(srcRoot)) {
      const rel = relative(srcRoot, file).replace(/\\/g, '/')
      // Decorative photo frame silhouettes (polaroid, arch, sticker, glass, etc.) are art, not UI controls.
      if (rel === 'utils/petLook.ts') continue
      const content = stripComments(readFileSync(file, 'utf8'))
      const lines = content.split('\n')
      lines.forEach((line, idx) => {
        // :root declares the --radius-round: 50% token itself.
        if (rel === 'styles/globals.css' && /--radius-round\s*:\s*50%\s*;/.test(line)) return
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

  it('keeps role-consistent corner tokens and visual kinship across shared components', () => {
    const read = (rel: string) => readFileSync(resolve(srcRoot, rel), 'utf8')

    const petAdded = read('components/PetAddedSheet.tsx')
    expect(petAdded).toContain('<MdButton')
    expect(petAdded).toContain("borderRadius: 'var(--md-sys-shape-corner-large)'")
    expect(petAdded).not.toContain('<button')

    const emptyState = read('components/EmptyState.tsx')
    expect(emptyState).toContain('<MdButton')
    expect(emptyState).toContain("borderRadius: 'var(--md-sys-shape-corner-large)'")
    expect(emptyState).not.toContain('<button')

    const historyFilter = read('components/HistoryFilterSheet.tsx')
    expect(historyFilter).toContain('filter-list')
    expect(historyFilter).toContain('filter-list__row')
    expect(historyFilter).toContain('filter-list__check')

    const globals = read('styles/globals.css')
    expect(globals).toMatch(/\.pill-icon--feed\s*\{[^}]*border-radius:\s*var\(--radius-md\);/)
    expect(globals).toMatch(/\.chip\s*\{[^}]*border-radius:\s*var\(--radius-sm\);/)
    expect(globals).toMatch(/\.md-sheet__handle-bar\s*\{[^}]*border-radius:\s*var\(--radius-pill\);/)
    expect(globals).toMatch(/\.legal-page__notice\s*\{[^}]*border-radius:\s*var\(--radius-lg\);/)
    expect(globals).toMatch(/\.app-tab-bar__item\s*\{[^}]*border-radius:\s*var\(--md-sys-shape-corner-large\);/)
    expect(globals).toMatch(/\.md-picker__indicator\s*\{[^}]*border-radius:\s*var\(--md-sys-shape-corner-medium\);/)
    expect(globals).toMatch(/\.md-input\.input-row\s*\{[^}]*border-radius:\s*var\(--md-sys-shape-corner-medium\);/)
    expect(globals).toMatch(/\.md-picker-box\s*\{[^}]*border-radius:\s*var\(--md-sys-shape-corner-medium\);/)
    expect(globals).toMatch(/\.datepair\s*\{[^}]*border-radius:\s*var\(--md-sys-shape-corner-medium\);/)
    expect(globals).toMatch(/\.datepair\s+\.md-form-item:not\(\.form-item--plain\)\s+\.md-form-item__field\s*\{[^}]*box-shadow:\s*none;/)

    const snackbar = read('components/Snackbar.css')
    expect(snackbar).toMatch(/\.snackbar\s*\{[^}]*border-radius:\s*var\(--md-sys-shape-corner-medium\);/)

    const medShare = read('components/MedicalShareSheet.css')
    expect(medShare).toMatch(/\.shsheet__list ul\s*\{[^}]*border-radius:\s*var\(--md-sys-shape-corner-large\);/)
    const petShare = read('components/PetShareSheet.css')
    expect(petShare).toMatch(/\.pshare__list ul\s*\{[^}]*border-radius:\s*var\(--md-sys-shape-corner-large\);/)
    const prodPick = read('components/ProductPickerSheet.css')
    expect(prodPick).toMatch(/\.prodpick__list\s*\{[^}]*border-radius:\s*var\(--md-sys-shape-corner-large\);/)

    const medicationsList = read('pages/MedicationsList.tsx')
    expect(medicationsList).toContain("className={restock.error ? 'input-row input-row--error' : 'input-row'}")

    const medicationForm = read('pages/MedicationForm.tsx')
    expect(medicationForm).toContain('className="md-picker-box"')

    const petLook = read('pages/PetLookSettings.tsx')
    expect(petLook).toContain('inset 0 0 0 2px var(--app-primary-fill)')
    expect(petLook).toContain('Выбрать часть фото')
    expect(petLook).toContain('<MdButton variant="outlined" neutral block onClick={() => setCropping(frame)}>')

    const pets = read('pages/Pets.tsx')
    expect(pets).toMatch(/height:\s*'72px',\s*borderRadius:\s*'var\(--radius-md\)'/)
  })
})
