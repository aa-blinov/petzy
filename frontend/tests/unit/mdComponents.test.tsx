import { createRef } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import {
  MdActionSheet,
  MdBottomSheet,
  MdButton,
  MdCheckboxField,
  MdCircularProgress,
  MdDatePicker,
  MdDialog,
  mdConfirm,
  MdFabElement,
  MdFilterChip,
  MdForm,
  MdFormHeader,
  MdFormItem,
  MdIconButton,
  MdImageViewer,
  MdInput,
  type MdInputRef,
  MdLinearProgress,
  MdList,
  MdListItem,
  MdPicker,
  MdPullToRefresh,
  MdSearchBar,
  type MdSearchBarRef,
  MdSelector,
  MdSlider,
  MdSwitch,
  MdTextArea,
  type MdTextAreaRef,
} from '../../src/components/md';
import { ChoiceChip, ChoiceChips } from '../../src/components/ChoiceChips';

afterEach(() => cleanup());

describe('@material/web React wrappers', () => {
  it('renders MdButton variants, sizes, neutral, icon, aria-expanded, and loading state', () => {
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

    rerender(
      <MdButton variant="outlined" neutral size="small" icon={<span data-testid="btn-icon">+</span>} aria-expanded={true}>
        Добавить
      </MdButton>,
    );
    const neutral = container.querySelector('md-outlined-button');
    expect(neutral?.className).toContain('md-button--neutral');
    expect(neutral?.className).toContain('md-button--small');
    expect(neutral?.getAttribute('aria-expanded')).toBe('true');
    expect(neutral?.querySelector('[slot="icon"] [data-testid="btn-icon"]')).not.toBeNull();

    rerender(<MdButton variant="text" size="mini">Отмена</MdButton>);
    expect(container.querySelector('md-text-button')?.className).toContain('md-button--mini');

    rerender(<MdButton variant="tonal">Повторить</MdButton>);
    expect(container.querySelector('md-filled-tonal-button')).not.toBeNull();
  });

  it('renders MdIconButton with danger state and aria-label', () => {
    const onClick = vi.fn();
    const { container } = render(
      <MdIconButton danger aria-label="Удалить время" onClick={onClick}>
        <span>×</span>
      </MdIconButton>,
    );
    const btn = container.querySelector('md-icon-button');
    expect(btn).not.toBeNull();
    expect(btn?.className).toContain('md-icon-button--danger');
    expect(btn?.getAttribute('aria-label')).toBe('Удалить время');
    fireEvent.click(btn!);
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it('prevents default on MdFilterChip click so React stays in control of selected', () => {
    const onClick = vi.fn();
    const { container } = render(
      <MdFilterChip label="Пн" selected compact onClick={onClick} />,
    );
    const chip = container.querySelector('md-filter-chip') as (HTMLElement & { selected: boolean }) | null;
    expect(chip).not.toBeNull();
    expect(chip?.selected).toBe(true);
    expect(chip?.className).toContain('md-filter-chip--compact');
    const event = new MouseEvent('click', { bubbles: true, cancelable: true });
    chip!.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it('supports single and multiple selection in MdSelector', () => {
    const onSingle = vi.fn();
    const { container, rerender } = render(
      <MdSelector
        aria-label="Тип"
        columns={2}
        options={[
          { label: 'Текст', value: 'text' },
          { label: 'Число', value: 'number' },
        ]}
        value={['text']}
        onChange={onSingle}
      />,
    );
    const chips = container.querySelectorAll('md-filter-chip');
    expect(chips.length).toBe(2);
    fireEvent.click(chips[1]);
    expect(onSingle).toHaveBeenCalledWith(['number']);

    const onMulti = vi.fn();
    rerender(
      <MdSelector
        aria-label="Дни"
        multiple
        columns={7}
        options={[
          { label: 'Пн', value: 1 },
          { label: 'Вт', value: 2 },
        ]}
        value={[1]}
        onChange={onMulti}
      />,
    );
    const multiChips = container.querySelectorAll('md-filter-chip');
    expect(multiChips[0].className).toContain('md-filter-chip--compact');
    fireEvent.click(multiChips[1]);
    expect(onMulti).toHaveBeenCalledWith([1, 2]);
    fireEvent.click(multiChips[0]);
    expect(onMulti).toHaveBeenCalledWith([]);
  });

  it('supports change, clear, enter search, and ref focus in MdSearchBar', () => {
    const onChange = vi.fn();
    const onClear = vi.fn();
    const onSearch = vi.fn();
    const ref = createRef<MdSearchBarRef>();
    const { container, getByRole } = render(
      <MdSearchBar
        ref={ref}
        value="кот"
        placeholder="Найти"
        onChange={onChange}
        onClear={onClear}
        onSearch={onSearch}
      />,
    );
    const input = container.querySelector('input')!;
    ref.current?.focus();
    expect(document.activeElement).toBe(input);

    fireEvent.change(input, { target: { value: 'пёс' } });
    expect(onChange).toHaveBeenCalledWith('пёс');

    fireEvent.keyDown(input, { key: 'Enter' });
    expect(onSearch).toHaveBeenCalledWith('кот');

    fireEvent.click(getByRole('button', { name: 'Очистить поиск' }));
    expect(onChange).toHaveBeenCalledWith('');
    expect(onClear).toHaveBeenCalledTimes(1);
  });

  it('renders MdList and MdListItem', () => {
    const { container } = render(
      <MdList>
        <MdListItem type="button">
          <span slot="headline">Анализ крови</span>
        </MdListItem>
      </MdList>,
    );
    expect(container.querySelector('md-list')).not.toBeNull();
    expect(container.querySelector('md-list-item')).not.toBeNull();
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

  it('renders MdDialog actions and respects closeOnMaskClick on cancel', () => {
    const onClose = vi.fn();
    const onAction = vi.fn();
    const { rerender } = render(
      <MdDialog
        visible
        title="Подтверждение"
        content="Удалить запись?"
        closeOnMaskClick={false}
        onClose={onClose}
        actions={[
          { key: 'ok', text: 'Удалить', danger: true, onClick: onAction },
          { key: 'cancel', text: 'Отмена', onClick: onClose },
        ]}
      />,
    );
    const dialog = document.body.querySelector('md-dialog')!;
    expect(dialog).not.toBeNull();
    expect(dialog.textContent).toContain('Подтверждение');
    expect(dialog.textContent).toContain('Удалить запись?');

    const cancelEvent = new Event('cancel', { bubbles: true, cancelable: true });
    dialog.dispatchEvent(cancelEvent);
    expect(cancelEvent.defaultPrevented).toBe(true);
    expect(onClose).not.toHaveBeenCalled();

    const actionBtns = dialog.querySelectorAll('.md-dialog__action');
    fireEvent.click(actionBtns[0]);
    expect(onAction).toHaveBeenCalledTimes(1);

    rerender(
      <MdDialog
        visible
        title="Подтверждение"
        closeOnMaskClick
        onClose={onClose}
        actions={[{ key: 'cancel', text: 'Отмена', onClick: onClose }]}
      />,
    );
    dialog.dispatchEvent(new Event('cancel', { bubbles: true, cancelable: true }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('resolves mdConfirm true/false and removes its host element', async () => {
    let confirmPromise!: Promise<boolean>;
    act(() => {
      confirmPromise = mdConfirm({
        title: 'Удалить?',
        content: 'Нельзя отменить',
        confirmText: 'Удалить',
        cancelText: 'Отмена',
        danger: true,
      });
    });
    const dialog = await waitFor(() => {
      const el = document.body.querySelector('md-dialog');
      expect(el).not.toBeNull();
      return el!;
    });
    const buttons = dialog.querySelectorAll('.md-dialog__action');
    fireEvent.click(buttons[0]);
    await expect(confirmPromise).resolves.toBe(true);
    await waitFor(() => {
      expect(document.body.querySelector('md-dialog')).toBeNull();
    });

    let cancelPromise!: Promise<boolean>;
    act(() => {
      cancelPromise = mdConfirm({
        title: 'Закрыть?',
        confirmText: 'Да',
        cancelText: 'Нет',
      });
    });
    const dialog2 = await waitFor(() => {
      const el = document.body.querySelector('md-dialog');
      expect(el).not.toBeNull();
      return el!;
    });
    fireEvent.click(dialog2.querySelectorAll('.md-dialog__action')[1]);
    await expect(cancelPromise).resolves.toBe(false);
    await waitFor(() => {
      expect(document.body.querySelector('md-dialog')).toBeNull();
    });
  });

  it('handles scrim clicks in MdBottomSheet and actions in MdActionSheet', () => {
    const onClose = vi.fn();
    const { rerender } = render(
      <MdBottomSheet visible label="Тест" closeOnMaskClick={false} onClose={onClose}>
        <div>Содержимое</div>
      </MdBottomSheet>,
    );
    const scrim = document.body.querySelector('.md-sheet__scrim')!;
    fireEvent.click(scrim);
    expect(onClose).not.toHaveBeenCalled();

    rerender(
      <MdBottomSheet visible label="Тест" closeOnMaskClick onClose={onClose}>
        <div>Содержимое</div>
      </MdBottomSheet>,
    );
    fireEvent.click(document.body.querySelector('.md-sheet__scrim')!);
    expect(onClose).toHaveBeenCalledTimes(1);

    const onAction = vi.fn();
    const onSheetClose = vi.fn();
    rerender(
      <MdActionSheet
        visible
        onClose={onSheetClose}
        actions={[{ key: 'delete', text: 'Удалить', danger: true, onClick: onAction }]}
      />,
    );
    const item = document.body.querySelector('.md-action-sheet__item')!;
    expect(item.className).toContain('md-action-sheet__item--danger');
    fireEvent.click(item);
    expect(onSheetClose).toHaveBeenCalledTimes(1);
    expect(onAction).toHaveBeenCalledTimes(1);
  });

  it('links MdFormItem label to MdInput, sets aria-required, handles keyboard clickable rows and submit', () => {
    const onFinish = vi.fn();
    const onRowClick = vi.fn();
    const { container, getByText } = render(
      <MdForm layout="vertical" onFinish={onFinish}>
        <MdFormHeader>Основное</MdFormHeader>
        <MdFormItem label="Имя" required>
          <MdInput value="Рекс" onChange={() => {}} />
        </MdFormItem>
        <MdFormItem label="Дата" clickable arrow onClick={onRowClick}>
          <span>20.10.2026</span>
        </MdFormItem>
        <button type="submit">Сохранить</button>
      </MdForm>,
    );

    const input = container.querySelector('input')!;
    const label = container.querySelector('label')!;
    expect(label.htmlFor).toBe(input.id);
    expect(input.getAttribute('aria-required')).toBe('true');

    const clickableRow = container.querySelector<HTMLElement>('.md-form-item--clickable')!;
    expect(clickableRow.getAttribute('role')).toBe('button');
    expect(clickableRow.tabIndex).toBe(0);
    fireEvent.keyDown(clickableRow, { key: 'Enter' });
    fireEvent.keyDown(clickableRow, { key: ' ' });
    expect(onRowClick).toHaveBeenCalledTimes(2);

    fireEvent.click(getByText('Сохранить'));
    expect(onFinish).toHaveBeenCalledTimes(1);
  });

  it('handles MdInput change, clear button, onEnterPress, and ref focus', () => {
    const ref = createRef<MdInputRef>();
    const onChange = vi.fn();
    const onEnterPress = vi.fn();
    const { container } = render(
      <MdInput ref={ref} value="Синулокс" clearable onChange={onChange} onEnterPress={onEnterPress} />,
    );

    const input = container.querySelector('input')!;
    ref.current?.focus();
    expect(document.activeElement).toBe(input);

    fireEvent.change(input, { target: { value: 'Мелоксидил' } });
    expect(onChange).toHaveBeenCalledWith('Мелоксидил');

    fireEvent.keyDown(input, { key: 'Enter' });
    expect(onEnterPress).toHaveBeenCalledTimes(1);

    const clear = container.querySelector<HTMLButtonElement>('.md-input__clear')!;
    fireEvent.click(clear);
    expect(onChange).toHaveBeenLastCalledWith('');
    expect(document.activeElement).toBe(input);
  });

  it('handles MdTextArea change, autoSize height clamp, and ref focus', () => {
    const ref = createRef<MdTextAreaRef>();
    const onChange = vi.fn();
    const { container } = render(
      <MdTextArea ref={ref} value="Заметка" autoSize={{ minRows: 2, maxRows: 4 }} onChange={onChange} />,
    );

    const textarea = container.querySelector('textarea')!;
    ref.current?.focus();
    expect(document.activeElement).toBe(textarea);
    expect(textarea.style.height).toBe('44px');

    fireEvent.change(textarea, { target: { value: 'Новая заметка' } });
    expect(onChange).toHaveBeenCalledWith('Новая заметка');
  });

  it('applies grid classes and data-fill when ChoiceChips uses columns', () => {
    const { container } = render(
      <ChoiceChips label="Когда" columns={2}>
        <ChoiceChip pressed={false} onClick={vi.fn()}>Сейчас</ChoiceChip>
        <ChoiceChip pressed={true} onClick={vi.fn()}>Час назад</ChoiceChip>
      </ChoiceChips>,
    );
    const group = container.querySelector('[role="group"][aria-label="Когда"]')!;
    expect(group.className).toContain('choice-chips--grid');
    expect(group.className).toContain('choice-chips--cols-2');
    const chips = [...group.querySelectorAll('md-filter-chip')];
    expect(chips).toHaveLength(2);
    expect(chips.every((chip) => chip.hasAttribute('data-fill'))).toBe(true);
  });

  it('handles MdPicker selection, keyboard navigation, confirm, cancel, and stopPropagation', () => {
    const onSelect = vi.fn();
    const onConfirm = vi.fn();
    const onClose = vi.fn();
    const onParentClick = vi.fn();
    const columns = [[
      { label: 'Утро', value: 'morning' },
      { label: 'День', value: 'day' },
      { label: 'Вечер', value: 'evening' },
    ]];

    const { rerender } = render(
      <div onClick={onParentClick}>
        <MdPicker
          visible
          title="Когда"
          columns={columns}
          value={['day']}
          onSelect={onSelect}
          onConfirm={onConfirm}
          onClose={onClose}
        />
      </div>,
    );

    const options = [...document.querySelectorAll<HTMLButtonElement>('.md-picker__item')];
    expect(options[1].getAttribute('aria-selected')).toBe('true');

    fireEvent.click(options[2]);
    expect(onSelect).toHaveBeenCalledWith(['evening']);
    expect(onParentClick).not.toHaveBeenCalled();

    const column = document.querySelector<HTMLElement>('.md-picker__column')!;
    fireEvent.keyDown(column, { key: 'ArrowUp' });
    expect(onSelect).toHaveBeenLastCalledWith(['day']);

    fireEvent.click(document.querySelector<HTMLButtonElement>('.md-picker__action--confirm')!);
    expect(onConfirm).toHaveBeenCalledWith(['day']);
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onParentClick).not.toHaveBeenCalled();

    rerender(
      <div onClick={onParentClick}>
        <MdPicker
          visible
          title="Когда"
          columns={columns}
          value={['morning']}
          onSelect={onSelect}
          onConfirm={onConfirm}
          onClose={onClose}
        />
      </div>,
    );
    fireEvent.click(document.querySelector<HTMLButtonElement>('.md-picker__action--cancel')!);
    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(2);
    expect(onParentClick).not.toHaveBeenCalled();
  });

  it('clamps MdDatePicker within min/max bounds and confirms a Date', () => {
    const onConfirm = vi.fn();
    const onClose = vi.fn();
    render(
      <MdDatePicker
        visible
        title="День рождения"
        min={new Date(2025, 0, 10)}
        max={new Date(2025, 0, 20)}
        value={new Date(2024, 5, 1)}
        onConfirm={onConfirm}
        onClose={onClose}
      />,
    );
    const cols = [...document.querySelectorAll('.md-picker__column')];
    expect(cols).toHaveLength(3);
    const days = [...cols[0].querySelectorAll('.md-picker__item')].map((el) => el.textContent);
    expect(days[0]).toBe('10');
    expect(days[days.length - 1]).toBe('20');

    fireEvent.click(document.querySelector<HTMLButtonElement>('.md-picker__action--confirm')!);
    expect(onConfirm).toHaveBeenCalledTimes(1);
    const confirmed = onConfirm.mock.calls[0][0] as Date;
    expect(confirmed.getFullYear()).toBe(2025);
    expect(confirmed.getMonth()).toBe(0);
    expect(confirmed.getDate()).toBe(10);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('renders MdImageViewer portal with topLeft slot, Escape close, and afterClose', () => {
    const onClose = vi.fn();
    const afterClose = vi.fn();
    const onEdit = vi.fn();
    const { rerender } = render(
      <MdImageViewer
        visible
        image="https://example.com/photo.webp"
        onClose={onClose}
        afterClose={afterClose}
        topLeft={<button type="button" onClick={onEdit}>Изменить</button>}
      />,
    );

    const dialog = document.querySelector<HTMLElement>('.md-image-viewer')!;
    expect(dialog).not.toBeNull();
    fireEvent.click(dialog.querySelector('button:not(.md-image-viewer__close)')!);
    expect(onEdit).toHaveBeenCalledTimes(1);
    expect(onClose).not.toHaveBeenCalled();

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);

    rerender(
      <MdImageViewer
        visible={false}
        image=""
        onClose={onClose}
        afterClose={afterClose}
      />,
    );
    expect(document.querySelector('.md-image-viewer')).toBeNull();
    expect(afterClose).toHaveBeenCalledTimes(1);
  });

  it('triggers MdPullToRefresh onRefresh after pulling down past threshold', async () => {
    const onRefresh = vi.fn().mockResolvedValue(undefined);
    const { container } = render(
      <MdPullToRefresh onRefresh={onRefresh}>
        <div>Контент</div>
      </MdPullToRefresh>,
    );
    const root = container.querySelector<HTMLElement>('.md-pull-to-refresh')!;
    fireEvent.touchStart(root, { touches: [{ clientX: 100, clientY: 100 }] });
    fireEvent.touchMove(root, { touches: [{ clientX: 100, clientY: 260 }] });
    await act(async () => {
      fireEvent.touchEnd(root, { changedTouches: [{ clientX: 100, clientY: 260 }] });
    });
    expect(onRefresh).toHaveBeenCalledTimes(1);
  });

  it('stops click bubbling from MdDialog portal layer to parent handlers', () => {
    const onParentClick = vi.fn();
    render(
      <div onClick={onParentClick}>
        <MdDialog visible title="Диалог" content="Текст" />
      </div>,
    );
    const layer = document.querySelector<HTMLElement>('.md-dialog-layer')!;
    expect(layer).not.toBeNull();
    fireEvent.click(layer);
    expect(onParentClick).not.toHaveBeenCalled();
  });

  it('ignores repeated clicks while an async MdDialog action is still pending', async () => {
    let resolveAction!: () => void;
    const onAction = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          resolveAction = resolve;
        }),
    );
    const onClose = vi.fn();
    render(
      <MdDialog
        visible
        title="Удалить?"
        closeOnAction
        onClose={onClose}
        actions={[{ key: 'delete', text: 'Удалить', danger: true, onClick: onAction }]}
      />,
    );
    const actionButton = document.querySelector<HTMLElement>('.md-dialog__action')!;
    fireEvent.click(actionButton);
    fireEvent.click(actionButton);
    expect(onAction).toHaveBeenCalledTimes(1);
    expect(onClose).not.toHaveBeenCalled();

    await act(async () => {
      resolveAction();
    });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('toggles password visibility in MdInput', () => {
    const { container } = render(
      <MdInput type="password" value="secret123" clearable onChange={vi.fn()} />,
    );
    const input = container.querySelector('input')!;
    const toggle = container.querySelector<HTMLButtonElement>('.md-input__toggle')!;
    expect(input.type).toBe('password');
    expect(toggle.getAttribute('aria-label')).toBe('Показать пароль');
    expect(toggle.getAttribute('aria-pressed')).toBe('false');

    fireEvent.click(toggle);
    expect(input.type).toBe('text');
    expect(toggle.getAttribute('aria-label')).toBe('Скрыть пароль');
    expect(toggle.getAttribute('aria-pressed')).toBe('true');

    fireEvent.click(toggle);
    expect(input.type).toBe('password');
  });

  it('ignores Enter in MdSearchBar during IME composition', () => {
    const onSearch = vi.fn();
    const { container } = render(
      <MdSearchBar value="кот" onChange={vi.fn()} onSearch={onSearch} />,
    );
    const input = container.querySelector('input')!;
    fireEvent.keyDown(input, { key: 'Enter', isComposing: true });
    expect(onSearch).not.toHaveBeenCalled();
  });
});
