import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_SHEET_MAX_HEIGHT, DraggableSheetBody } from '../../src/components/DraggableSheetBody'

afterEach(cleanup)

describe('лист, который тянут вниз', () => {
  it('без своей высоты не растёт за экран: длинный список прокручивается внутри', () => {
    render(
      <DraggableSheetBody visible onClose={() => undefined} label="Все прививки и обработки">
        <p>список</p>
      </DraggableSheetBody>,
    )
    expect(screen.getByRole('dialog').style.maxHeight).toBe(DEFAULT_SHEET_MAX_HEIGHT)
  })

  it('своя высота листа важнее общей', () => {
    render(
      <DraggableSheetBody visible onClose={() => undefined} maxHeight="75vh" label="Фильтр">
        <p>список</p>
      </DraggableSheetBody>,
    )
    expect(screen.getByRole('dialog').style.maxHeight).toBe('75vh')
  })

  it('клик по кнопке внутри листа не перехватывается setPointerCapture', () => {
    const onClick = vi.fn()
    render(
      <DraggableSheetBody visible onClose={() => undefined} label="Меню">
        <button type="button" onClick={onClick}>
          Действие
        </button>
      </DraggableSheetBody>,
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
})
