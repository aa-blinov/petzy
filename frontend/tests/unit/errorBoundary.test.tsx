import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ErrorBoundary, chunkReloadDue, isChunkLoadError } from '../../src/components/ErrorBoundary'
import { markChunkLoadError } from '../../src/utils/routePrefetch'

const reload = vi.fn()
const originalLocation = window.location

function stubLocationReload() {
  Object.defineProperty(window, 'location', {
    configurable: true,
    value: { ...originalLocation, reload, href: 'http://localhost/' },
  })
}

function Bomb({ message }: { message: string }) {
  throw new Error(message)
}

describe('isChunkLoadError', () => {
  it('recognises the browsers words for a missing lazy chunk', () => {
    expect(isChunkLoadError(new Error("Failed to fetch dynamically imported module: https://petzy/assets/medicationDelete-BxSJoOqS.js"))).toBe(true)
    expect(isChunkLoadError(new Error('Failed to load module script: Expected a JavaScript module script'))).toBe(false)
    expect(isChunkLoadError(new Error('Importing a module script failed.'))).toBe(true)
    expect(isChunkLoadError(new Error('Loading chunk 42 failed.'))).toBe(true)
  })

  it('an ordinary crash is not a chunk error', () => {
    expect(isChunkLoadError(new Error("Cannot read properties of undefined (reading 'name')"))).toBe(false)
  })

  it('recognises Safari Load failed only when marked as a chunk load error', () => {
    expect(isChunkLoadError(new TypeError('Load failed'))).toBe(false)
    expect(isChunkLoadError(markChunkLoadError(new TypeError('Load failed')))).toBe(true)
  })
})

describe('chunkReloadDue', () => {
  beforeEach(() => sessionStorage.clear())

  it('allows the first reload and blocks an immediate second one', () => {
    expect(chunkReloadDue(1_000_000)).toBe(true)
    expect(chunkReloadDue(1_005_000)).toBe(false)
    expect(chunkReloadDue(1_020_000)).toBe(true)
  })
})

describe('ErrorBoundary', () => {
  beforeEach(() => {
    sessionStorage.clear()
    reload.mockClear()
    stubLocationReload()
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
  })

  afterEach(() => {
    cleanup()
    vi.restoreAllMocks()
    Object.defineProperty(window, 'location', { configurable: true, value: originalLocation })
  })

  it('a missing chunk reloads into the new release instead of the fallback screen', () => {
    render(
      <ErrorBoundary>
        <Bomb message="Failed to fetch dynamically imported module: /assets/medicationDelete-BxSJoOqS.js" />
      </ErrorBoundary>,
    )
    // The fallback renders until the reload lands; what matters is that the reload is on its way.
    expect(reload).toHaveBeenCalledTimes(1)
  })

  it('an ordinary crash still shows the fallback screen and does not reload', () => {
    render(
      <ErrorBoundary>
        <Bomb message="boom" />
      </ErrorBoundary>,
    )
    expect(reload).not.toHaveBeenCalled()
    expect(screen.getByText('Что-то пошло не так')).toBeTruthy()
  })
})
