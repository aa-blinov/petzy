import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const read = (rel: string) => readFileSync(resolve(process.cwd(), rel), 'utf8')

describe('uniform autofill, color-scheme, and focus/state styles', () => {
  const globals = read('src/styles/globals.css')
  const petShare = read('src/components/PetShareSheet.css')
  const onboarding = read('src/pages/Onboarding.css')
  const speciesTiles = read('src/components/SpeciesTiles.css')

  it('declares color-scheme for both light and dark themes', () => {
    expect(globals).toContain('color-scheme: light;')
    expect(globals).toContain('color-scheme: dark;')
  })

  it('suppresses browser autofill highlights across input, textarea, and select with ::first-line and reduced-motion freeze', () => {
    expect(globals).toContain('input:-webkit-autofill')
    expect(globals).toContain('input:autofill')
    expect(globals).toContain('select:-webkit-autofill')
    expect(globals).toContain('input:-webkit-autofill::first-line')
    expect(globals).toContain('--input-autofill-bg')
    expect(globals).toContain('transition: background-color 0s 600000s, color 0s 600000s !important;')

    const reducedMotionStart = globals.indexOf('@media (prefers-reduced-motion: reduce)')
    expect(reducedMotionStart).toBeGreaterThan(-1)
    const reducedMotionSlice = globals.slice(reducedMotionStart, reducedMotionStart + 1800)
    expect(reducedMotionSlice).toContain('transition-delay: 600000s !important;')
  })

  it('does not change border-radius on input:focus-visible', () => {
    const match = globals.match(/input:focus-visible,\s*textarea:focus-visible\s*\{([^}]*)\}/)
    expect(match).not.toBeNull()
    expect(match![1]).not.toContain('border-radius')
  })

  it('styles .pshare__input with the unified MD3 outlined field tokens', () => {
    expect(petShare).toContain('border-radius: var(--md-sys-shape-corner-medium);')
    expect(petShare).toContain('background: var(--md-sys-color-surface-container-lowest);')
    expect(petShare).toContain('box-shadow: inset 0 0 0 1px var(--md-sys-color-outline);')
  })

  it('uses var(--md-focus-ring-color) for focus rings in SpeciesTiles and Onboarding', () => {
    expect(speciesTiles).toContain('outline: 3px solid var(--md-focus-ring-color);')
    expect(onboarding).toContain('outline: 3px solid var(--md-focus-ring-color);')
  })

  it('overrides md-fab.app-fab specificity in wide-screen and landscape media queries', () => {
    expect(globals).not.toMatch(/^\s+\.app-fab\s*\{/m)
    const desktopIdx = globals.indexOf('come down to the corner, clear of the centered 800px column')
    expect(desktopIdx).toBeGreaterThan(-1)
    expect(globals.slice(desktopIdx, desktopIdx + 240)).toContain('right: var(--spacing-xl);')
  })
})
