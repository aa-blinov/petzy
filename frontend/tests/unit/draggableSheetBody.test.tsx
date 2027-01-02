import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_SHEET_MAX_HEIGHT, MdBottomSheet } from '../../src/components/md'

afterEach(cleanup)

describe('единая шторка MdBottomSheet', () => {
  it('без своей высоты не растёт за экран: длинный список прокручивается внутри', () => {
    render(
      <MdBottomSheet visible onClose={() => undefined} label="Все прививки и обработки">
        <p>список</p>
      </MdBottomSheet>,
    )
    expect(screen.getByRole('dialog').style.maxHeight).toBe(DEFAULT_SHEET_MAX_HEIGHT)
  })

  it('своя высота листа важнее общей', () => {
    render(
      <MdBottomSheet visible onClose={() => undefined} maxHeight="75vh" label="Фильтр">
        <p>список</p>
      </MdBottomSheet>,
    )
    expect(screen.getByRole('dialog').style.maxHeight).toBe('75vh')
  })

  it('клик по кнопке внутри листа не перехватывается setPointerCapture', () => {
    const onClick = vi.fn()
    render(
      <MdBottomSheet visible onClose={() => undefined} label="Меню">
        <button type="button" onClick={onClick}>
          Действие
        </button>
      </MdBottomSheet>,
    )
    const button = screen.getByRole('button', { name: 'Действие' })
    const content = button.parentElement!
    const capture = vi.fn()
    content.setPointerCapture = capture

    fireEvent.pointerDown(button, { button: 0, clientY: 200, isPrimary: true, pointerId: 1, pointerType: 'mouse' })
    fireEvent.pointerUp(button, { button: 0, clientY: 200, isPrimary: true, pointerId: 1, pointerType: 'mouse' })
    fireEvent.click(button)

    expect(capture).not.toHaveBeenCalled()
    expect(onClick).toHaveBeenCalledTimes(1)
  })

  it('кнопка закрытия видна при обычном закрытии и скрыта при closeOnMaskClick={false}', () => {
    const { rerender } = render(
      <MdBottomSheet visible onClose={() => undefined} label="Обычная шторка">
        <p>текст</p>
      </MdBottomSheet>,
    )
    const closeButton = document.body.querySelector('.md-sheet__close')!
    expect(closeButton.getAttribute('aria-label')).toBe('Закрыть')
    const interactiveHandle = document.body.querySelector('.md-sheet__handle')!
    expect(interactiveHandle.getAttribute('role')).toBeNull()
    expect(interactiveHandle.getAttribute('aria-hidden')).toBe('true')

    rerender(
      <MdBottomSheet visible closeOnMaskClick={false} onClose={() => undefined} label="Форма с подтверждением">
        <p>текст</p>
      </MdBottomSheet>,
    )
    expect(document.body.querySelector('.md-sheet__close')).toBeNull()
    const staticHandle = document.body.querySelector('.md-sheet__handle')!
    expect(staticHandle.className).toContain('md-sheet__handle--static')
    expect(staticHandle.getAttribute('role')).toBeNull()
    expect(staticHandle.getAttribute('aria-hidden')).toBe('true')
  })
})
