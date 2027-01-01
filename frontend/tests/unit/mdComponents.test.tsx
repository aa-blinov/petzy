import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import {
  MdButton,
  MdCheckboxField,
  MdCircularProgress,
  MdFabElement,
  MdLinearProgress,
  MdSlider,
  MdSwitch,
} from '../../src/components/md';

afterEach(() => cleanup());

describe('@material/web React wrappers', () => {
  it('renders MdButton variants and loading state', () => {
    const { container, rerender } = render(
      <MdButton variant="filled" block size="large" data-enter-submit>
        Сохранить
      </MdButton>,
    );
    const filled = container.querySelector('md-filled-button');
    expect(filled).not.toBeNull();
    expect(filled?.className).toContain('md-button--block');
    expect(filled?.className).toContain('md-button--large');
    expect(filled?.hasAttribute('data-enter-submit')).toBe(true);

    rerender(
      <MdButton variant="outlined" danger loading>
        Удалить
      </MdButton>,
    );
    const outlined = container.querySelector('md-outlined-button');
    expect(outlined).not.toBeNull();
    expect(outlined?.className).toContain('md-button--danger');
    expect(outlined?.getAttribute('aria-busy')).toBe('true');
    expect(outlined?.hasAttribute('disabled')).toBe(true);
    expect(outlined?.querySelector('md-circular-progress')).not.toBeNull();

    rerender(<MdButton variant="text">Отмена</MdButton>);
    expect(container.querySelector('md-text-button')).not.toBeNull();

    rerender(<MdButton variant="tonal">Повторить</MdButton>);
    expect(container.querySelector('md-filled-tonal-button')).not.toBeNull();
  });

  it('forwards MdSwitch selected state and change event', () => {
    const onChange = vi.fn();
    const { container } = render(
      <MdSwitch checked aria-label="Напоминания" onChange={onChange} />,
    );
    const el = container.querySelector('md-switch') as (HTMLElement & { selected: boolean }) | null;
    expect(el).not.toBeNull();
    expect(el?.selected).toBe(true);
    el!.selected = false;
    el!.dispatchEvent(new Event('change', { bubbles: true }));
    expect(onChange).toHaveBeenCalledWith(false);
  });

  it('links MdCheckboxField label to md-checkbox and emits change', () => {
    const onChange = vi.fn();
    const { container } = render(
      <MdCheckboxField checked={false} onChange={onChange}>
        Согласие
      </MdCheckboxField>,
    );
    const checkbox = container.querySelector('md-checkbox') as (HTMLElement & { checked: boolean }) | null;
    const label = container.querySelector('label');
    expect(checkbox).not.toBeNull();
    expect(label?.getAttribute('for')).toBe(checkbox?.getAttribute('id'));
    checkbox!.checked = true;
    checkbox!.dispatchEvent(new Event('change', { bubbles: true }));
    expect(onChange).toHaveBeenCalledWith(true);
  });

  it('emits MdSlider updates on both input and change', () => {
    const onChange = vi.fn();
    const { container } = render(
      <MdSlider min={1} max={3} step={0.01} value={1.5} aria-label="Масштаб" onChange={onChange} />,
    );
    const slider = container.querySelector('md-slider') as (HTMLElement & { value: number }) | null;
    expect(slider).not.toBeNull();
    slider!.value = 2.25;
    slider!.dispatchEvent(new Event('input', { bubbles: true }));
    slider!.value = 2.5;
    slider!.dispatchEvent(new Event('change', { bubbles: true }));
    expect(onChange).toHaveBeenNthCalledWith(1, 2.25);
    expect(onChange).toHaveBeenNthCalledWith(2, 2.5);
  });

  it('renders MdFabElement and progress indicators', () => {
    const { container } = render(
      <>
        <MdFabElement aria-label="Добавить" />
        <MdCircularProgress indeterminate />
        <MdLinearProgress indeterminate />
      </>,
    );
    expect(container.querySelector('md-fab')).not.toBeNull();
    expect(container.querySelector('md-circular-progress')).not.toBeNull();
    expect(container.querySelector('md-linear-progress')).not.toBeNull();
  });
});
