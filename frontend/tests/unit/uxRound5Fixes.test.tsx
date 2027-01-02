// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { PetSummaryCard } from '../../src/components/PetSummaryCard';
import { ProductPickerSheet } from '../../src/components/ProductPickerSheet';
import { Fab } from '../../src/components/Fab';
import type { Pet } from '../../src/services/pets.service';
import type { PetSummaryStat } from '../../src/utils/dashboardSummary';

vi.mock('../../src/hooks/useAuth', () => ({
  useAuth: () => ({ username: 'demo' }),
}));

vi.mock('../../src/hooks/useFabAway', () => ({
  useFabAway: () => false,
}));

vi.mock('../../src/components/PetShareSheet', () => ({
  PetShareSheet: () => null,
}));

const rex: Pet = {
  _id: 'pet-rex',
  name: 'Рекс',
  species: 'dog',
  owner: 'demo',
  current_user_is_owner: true,
};

const murzik: Pet = {
  _id: 'pet-murzik',
  name: 'Мурзик',
  species: 'cat',
  owner: 'demo',
  current_user_is_owner: true,
};

describe('UX Round 5 regression fixes', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('keeps exactly 3 stat cells when switching from two duplicate empty labels to cat stats', () => {
    const rexStats: PetSummaryStat[] = [
      { label: 'Сегодня нет', value: 'Кормление', actionPath: '/form/feeding', ariaLabel: 'Записать кормление', empty: true },
      { label: 'Сегодня нет', value: 'Выгул', actionPath: '/form/walk', ariaLabel: 'Записать выгул', empty: true },
      { label: 'Вес, 30.12.2026', value: '29,1 кг', actionPath: '/form/weight', ariaLabel: 'Записать вес' },
    ];
    const murzikStats: PetSummaryStat[] = [
      { label: 'Кормление сегодня', value: '1 раз', actionPath: '/form/feeding', ariaLabel: 'Записать кормление' },
      { label: 'Сегодня нет', value: 'Лоток', actionPath: '/form/litter', ariaLabel: 'Записать смену лотка', empty: true },
      { label: 'Вес', value: '4,6 кг', actionPath: '/form/weight', ariaLabel: 'Записать вес' },
    ];

    const { container, rerender } = render(
      <MemoryRouter>
        <PetSummaryCard pet={rex} stats={rexStats} />
      </MemoryRouter>,
    );
    expect(container.querySelectorAll('.pet-summary__stat').length).toBe(3);

    rerender(
      <MemoryRouter>
        <PetSummaryCard pet={murzik} stats={murzikStats} />
      </MemoryRouter>,
    );
    expect(container.querySelectorAll('.pet-summary__stat').length).toBe(3);
  });

  it('gives ProductPickerSheet the prodpick-sheet class for stable height while filtering', () => {
    render(
      <ProductPickerSheet
        visible
        title="Выбрать лекарство"
        placeholder="Поиск"
        groups={[{ key: 'abx', label: 'Антибиотики', items: ['Амоксиклав'] }]}
        earlier={[]}
        onClose={vi.fn()}
        onPick={vi.fn()}
      />,
    );

    expect(document.body.querySelector('.prodpick-sheet')).toBeTruthy();
  });

  it('omits the visible label on Fab at narrow viewports (< 360px) while keeping aria-label', () => {
    const originalMatchMedia = window.matchMedia;
    Object.defineProperty(window, 'matchMedia', {
      writable: true,
      configurable: true,
      value: vi.fn().mockImplementation((query: string) => ({
        matches: query.includes('max-width: 359px'),
        media: query,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      })),
    });

    try {
      render(<Fab label="Добавить запись" text="Записать" onClick={vi.fn()} />);
      const fab = document.body.querySelector('md-fab.app-fab');
      expect(fab).toBeTruthy();
      expect(fab?.getAttribute('label')).toBeNull();
      expect(fab?.getAttribute('aria-label')).toBe('Добавить запись');
    } finally {
      Object.defineProperty(window, 'matchMedia', {
        writable: true,
        configurable: true,
        value: originalMatchMedia,
      });
    }
  });
});
