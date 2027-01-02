import { readdirSync, readFileSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render } from '@testing-library/react'
import { MdDialog } from '../../src/components/md'
import {
  MD3_DIALOG_CLOSE_ANIMATION,
  MD3_DIALOG_OPEN_ANIMATION,
  MD3_DURATION,
  MD3_EASING,
  MOTION,
} from '../../src/utils/motion'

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

function extractRootBlock(css: string): { text: string; start: number; end: number } {
  const match = /^:root\s*\{/m.exec(css)
  expect(match).not.toBeNull()
  const idx = match!.index
  let depth = 0
  for (let i = idx; i < css.length; i += 1) {
    if (css[i] === '{') depth += 1
    else if (css[i] === '}') {
      depth -= 1
      if (depth === 0) return { text: css.slice(idx, i + 1), start: idx, end: i + 1 }
    }
  }
  throw new Error('Unclosed :root block')
}

function extractReducedMotionBlock(css: string): string {
  const marker = '@media (prefers-reduced-motion: reduce)'
  const idx = css.indexOf(marker)
  if (idx === -1) return ''
  let depth = 0
  let started = false
  for (let i = idx; i < css.length; i += 1) {
    if (css[i] === '{') {
      depth += 1
      started = true
    } else if (css[i] === '}') {
      depth -= 1
      if (started && depth === 0) return css.slice(idx, i + 1)
    }
  }
  return css.slice(idx)
}

const DURATION_TOKEN_MAP: Record<keyof typeof MD3_DURATION, string> = {
  short1: '--md-sys-motion-duration-short1',
  short2: '--md-sys-motion-duration-short2',
  short3: '--md-sys-motion-duration-short3',
  short4: '--md-sys-motion-duration-short4',
  medium1: '--md-sys-motion-duration-medium1',
  medium2: '--md-sys-motion-duration-medium2',
  medium3: '--md-sys-motion-duration-medium3',
  medium4: '--md-sys-motion-duration-medium4',
  long1: '--md-sys-motion-duration-long1',
  long2: '--md-sys-motion-duration-long2',
  long3: '--md-sys-motion-duration-long3',
  long4: '--md-sys-motion-duration-long4',
  extraLong1: '--md-sys-motion-duration-extra-long1',
  extraLong2: '--md-sys-motion-duration-extra-long2',
  extraLong3: '--md-sys-motion-duration-extra-long3',
  extraLong4: '--md-sys-motion-duration-extra-long4',
}

const EASING_TOKEN_MAP: Record<keyof typeof MD3_EASING, string> = {
  linear: '--md-sys-motion-easing-linear',
  standard: '--md-sys-motion-easing-standard',
  standardDecelerate: '--md-sys-motion-easing-standard-decelerate',
  standardAccelerate: '--md-sys-motion-easing-standard-accelerate',
  emphasized: '--md-sys-motion-easing-emphasized',
  emphasizedDecelerate: '--md-sys-motion-easing-emphasized-decelerate',
  emphasizedAccelerate: '--md-sys-motion-easing-emphasized-accelerate',
  spring: '--md-sys-motion-easing-spring',
}

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('unified MD3 motion token system', () => {
  const globalsRaw = readFileSync(resolve(srcRoot, 'styles/globals.css'), 'utf8')
  const globalsClean = stripComments(globalsRaw)
  const rootInfo = extractRootBlock(globalsClean)
  const rootBlock = rootInfo.text

  it('declares all 16 M3 durations and all 8 M3 easings matching utils/motion.ts 1-to-1', () => {
    for (const [key, cssVar] of Object.entries(DURATION_TOKEN_MAP)) {
      const expected = `${MD3_DURATION[key as keyof typeof MD3_DURATION]}ms`
      const regex = new RegExp(`${cssVar}\\s*:\\s*${expected}\\s*;`)
      expect(rootBlock, `${cssVar} should equal ${expected}`).toMatch(regex)
    }

    for (const [key, cssVar] of Object.entries(EASING_TOKEN_MAP)) {
      const expected = MD3_EASING[key as keyof typeof MD3_EASING]
      const escaped = expected.replace(/[().]/g, '\\$&')
      const regex = new RegExp(`${cssVar}\\s*:\\s*${escaped}\\s*;`)
      expect(rootBlock, `${cssVar} should equal ${expected}`).toMatch(regex)
    }

    expect(MOTION.sheetCloseMs).toBe(MD3_DURATION.short4)
    expect(rootBlock).toMatch(new RegExp(`--md-sys-motion-duration-short4\\s*:\\s*${MOTION.sheetCloseMs}ms\\s*;`))
  })

  it('contains no raw durations inside transition or animation declarations', () => {
    const violations: string[] = []
    const reducedBlock = extractReducedMotionBlock(globalsClean)

    const declRegex =
      /\b(transition|transition-duration|transition-delay|animation|animation-duration|animation-delay)\s*:\s*([^;}{`]+)|['"]((?:transition|transition-duration|transition-delay|animation|animation-duration|animation-delay)\s*:[^'"]+)['"]|\b(transition|transitionDuration|transitionDelay|animation|animationDuration|animationDelay)\s*:\s*(['"`])([^'"`]+)\5/g

    for (const file of walkSourceFiles(srcRoot)) {
      const rel = relative(srcRoot, file).replace(/\\/g, '/')
      if (rel === 'utils/motion.ts') continue
      const content = stripComments(readFileSync(file, 'utf8'))
      const lines = content.split('\n')

      lines.forEach((line, idx) => {
        for (const match of line.matchAll(declRegex)) {
          const prop = match[1] ?? match[4] ?? ''
          const value = (match[2] ?? match[3] ?? match[6] ?? '').trim()
          if (!value) continue

          // Allowed exceptions:
          // - autofill freeze (0s / 600000s)
          // - reduced-motion overrides (0.01ms / 0s)
          // - visibility 0s delay snap
          // - CSS var fallback var(--d, 0ms)
          const sanitized = value
            .replace(/var\([^)]*,\s*0ms\s*\)/g, '')
            .replace(/\bvisibility\s+0s\b/g, '')
            .replace(/\b600000s\b/g, '')
            .replace(/\b0s\b/g, '')
            .replace(/\b0\.01ms\b/g, '')

          if (rel === 'styles/globals.css' && reducedBlock.includes(line.trim())) {
            continue
          }
          if (/\b\d+(?:\.\d+)?m?s\b/.test(sanitized)) {
            violations.push(`${rel}:${idx + 1} -> ${prop}: ${value}`)
          }
        }
      })
    }

    expect(violations).toEqual([])
  })

  it('contains no raw cubic-bezier or legacy timing keywords outside :root and utils/motion.ts', () => {
    const violations: string[] = []
    const rootRangeStart = rootInfo.start
    const rootRangeEnd = rootInfo.end

    for (const file of walkSourceFiles(srcRoot)) {
      const rel = relative(srcRoot, file).replace(/\\/g, '/')
      if (rel === 'utils/motion.ts') continue
      const raw = stripComments(readFileSync(file, 'utf8'))
      const sourceForCubic =
        rel === 'styles/globals.css'
          ? raw.slice(0, rootRangeStart) + ' '.repeat(rootRangeEnd - rootRangeStart) + raw.slice(rootRangeEnd)
          : raw

      sourceForCubic.split('\n').forEach((line, idx) => {
        if (/cubic-bezier\s*\(/.test(line)) {
          violations.push(`${rel}:${idx + 1} -> raw cubic-bezier: ${line.trim()}`)
        }
        if (/\b(transition|animation|transition-timing-function|animation-timing-function)\s*:/.test(line)) {
          const afterColon = line.slice(line.indexOf(':') + 1)
          const stripped = afterColon
            .replace(/var\([^)]*\)/g, '')
            .replace(/linear-gradient\([^)]*\)/g, '')
          if (/\b(ease|ease-in|ease-out|ease-in-out|linear)\b/.test(stripped)) {
            violations.push(`${rel}:${idx + 1} -> legacy easing keyword: ${line.trim()}`)
          }
        }
      })
    }

    expect(violations).toEqual([])
  })

  it('keeps exactly one @media (prefers-reduced-motion: reduce) block and one prefersReducedMotion helper', () => {
    const mediaLocations: string[] = []
    const helperLocations: string[] = []
    const directMatchMediaLocations: string[] = []

    for (const file of walkSourceFiles(srcRoot)) {
      const rel = relative(srcRoot, file).replace(/\\/g, '/')
      const content = stripComments(readFileSync(file, 'utf8'))
      if (file.endsWith('.css')) {
        const matches = content.match(/@media\s*\(\s*prefers-reduced-motion\s*:\s*reduce\s*\)/g)
        if (matches) {
          matches.forEach(() => mediaLocations.push(rel))
        }
      }
      if (/function\s+prefersReducedMotion\b/.test(content)) {
        helperLocations.push(rel)
      }
      if (rel !== 'utils/motion.ts' && /matchMedia\s*\(\s*['"]\(prefers-reduced-motion:\s*reduce\)['"]\s*\)/.test(content)) {
        directMatchMediaLocations.push(rel)
      }
    }

    expect(mediaLocations).toEqual(['styles/globals.css'])
    expect(helperLocations).toEqual(['utils/motion.ts'])
    expect(directMatchMediaLocations).toEqual([])
  })

  it('enforces asymmetric M3 enter/exit curves across sheets, dialogs, FAB, snackbar, and routes', () => {
    // Bottom sheet: medium2 emphasized-decelerate in, short4 emphasized-accelerate out
    expect(globalsClean).toMatch(
      /\.md-sheet__body\s*\{[^}]*animation:\s*md-sheet-slide-up\s+var\(--md-sys-motion-duration-medium2\)\s+var\(--md-sys-motion-easing-emphasized-decelerate\)/,
    )
    expect(globalsClean).toMatch(
      /\.md-sheet--closing\s+\.md-sheet__body\s*\{[^}]*animation:\s*md-sheet-slide-down\s+var\(--md-sys-motion-duration-short4\)\s+var\(--md-sys-motion-easing-emphasized-accelerate\)/,
    )

    // Dialog: medium1 emphasized-decelerate open, shorter short3 emphasized-accelerate close
    const openOpts = MD3_DIALOG_OPEN_ANIMATION.dialog?.[0]?.[1] as KeyframeAnimationOptions
    const closeOpts = MD3_DIALOG_CLOSE_ANIMATION.dialog?.[0]?.[1] as KeyframeAnimationOptions
    expect(openOpts.duration).toBe(MD3_DURATION.medium1)
    expect(openOpts.easing).toBe(MD3_EASING.emphasizedDecelerate)
    expect(closeOpts.duration).toBe(MD3_DURATION.short3)
    expect(closeOpts.easing).toBe(MD3_EASING.emphasizedAccelerate)
    expect(Number(closeOpts.duration)).toBeLessThan(Number(openOpts.duration))

    // FAB: decelerate enter, shorter accelerate exit
    expect(globalsClean).toMatch(
      /md-fab\.app-fab\s*\{[^}]*var\(--md-sys-motion-duration-short4\)\s+var\(--md-sys-motion-easing-standard-decelerate\),\s*transform\s+var\(--md-sys-motion-duration-medium1\)\s+var\(--md-sys-motion-easing-emphasized-decelerate\)/,
    )
    expect(globalsClean).toMatch(
      /md-fab\.app-fab--away\s*\{[^}]*var\(--md-sys-motion-duration-short3\)\s+var\(--md-sys-motion-easing-standard-accelerate\),\s*transform\s+var\(--md-sys-motion-duration-short3\)\s+var\(--md-sys-motion-easing-emphasized-accelerate\)/,
    )

    // Snackbar: medium1 emphasized-decelerate enter
    const snackbarCss = stripComments(readFileSync(resolve(srcRoot, 'components/Snackbar.css'), 'utf8'))
    expect(snackbarCss).toMatch(
      /\.snackbar\s*\{[^}]*animation:\s*snackbar-in\s+var\(--md-sys-motion-duration-medium1\)\s+var\(--md-sys-motion-easing-emphasized-decelerate\)\s+both/,
    )

    // Route transitions: decelerate curves, backwards fill-mode, no will-change
    for (const cls of ['.route-transition--tab', '.route-transition--push', '.route-transition--pop']) {
      const rule = globalsClean.match(new RegExp(`\\${cls}\\s*\\{([^}]*)\\}`))
      expect(rule, `${cls} should exist`).not.toBeNull()
      expect(rule![1]).toContain('decelerate')
      expect(rule![1]).toContain('backwards')
      expect(rule![1]).not.toContain('will-change')
    }
  })

  it('wires MdDialog to M3 animations and enables quick under prefers-reduced-motion', () => {
    const mockMatchMedia = (matches: boolean) =>
      vi.spyOn(window, 'matchMedia').mockImplementation(
        (query: string) =>
          ({
            matches: query.includes('prefers-reduced-motion') ? matches : false,
            media: query,
            onchange: null,
            addListener: vi.fn(),
            removeListener: vi.fn(),
            addEventListener: vi.fn(),
            removeEventListener: vi.fn(),
            dispatchEvent: vi.fn(),
          }) as MediaQueryList,
      )

    mockMatchMedia(false)
    const { rerender } = render(<MdDialog visible title="Тест" content="Обычный режим" />)
    let dialog = document.body.querySelector('md-dialog') as (HTMLElement & {
      quick: boolean
      getOpenAnimation: () => unknown
      getCloseAnimation: () => unknown
    }) | null
    expect(dialog).not.toBeNull()
    expect(dialog?.quick).toBe(false)
    expect(dialog?.getOpenAnimation()).toBe(MD3_DIALOG_OPEN_ANIMATION)
    expect(dialog?.getCloseAnimation()).toBe(MD3_DIALOG_CLOSE_ANIMATION)

    mockMatchMedia(true)
    rerender(<MdDialog visible title="Тест" content="Меньше движения" />)
    dialog = document.body.querySelector('md-dialog') as typeof dialog
    expect(dialog?.quick).toBe(true)
  })
})
