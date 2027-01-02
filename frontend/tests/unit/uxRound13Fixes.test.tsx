// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { defaultCourseTime } from '../../src/utils/medicationDefaults';
import { strengthIncludedInName } from '../../src/utils/stock';
import { ProductPickerSheet } from '../../src/components/ProductPickerSheet';
import { MedicationDetailSheet } from '../../src/components/MedicationDetailSheet';
import { MedicalShareSheet } from '../../src/components/MedicalShareSheet';
import { medicalShareService } from '../../src/services/medicalShare.service';
import type { Medication } from '../../src/services/medications.service';

describe('UX Round 13 regression fixes', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('picks a non-overdue defaultCourseTime for new courses', () => {
    expect(defaultCourseTime(new Date(2027, 0, 2, 7, 30))).toBe('08:00');
    expect(defaultCourseTime(new Date(2027, 0, 2, 17, 37))).toBe('18:00');
    expect(defaultCourseTime(new Date(2027, 0, 2, 23, 15))).toBe('08:00');
  });

  it('hides duplicate custom-name button when compact spelling matches catalog item', () => {
    render(
      <ProductPickerSheet
        visible
        title="Название лекарства"
        placeholder="Поиск"
        groups={[{ key: 'abx', label: 'Антибиотики', items: ['Синулокс 50 мг'] }]}
        earlier={[]}
        onClose={vi.fn()}
        onPick={vi.fn()}
      />,
    );

    const search = screen.getByPlaceholderText('Поиск');
    fireEvent.change(search, { target: { value: 'Синулокс 50мг' } });
    expect(screen.getByText('Синулокс 50 мг')).toBeTruthy();
    expect(screen.queryByText(/Использовать «/)).toBeNull();
  });

  it('suppresses duplicate strength when already contained in medication name', () => {
    expect(strengthIncludedInName('Синулокс 50 мг', '50 мг')).toBe(true);
    expect(strengthIncludedInName('Синулокс 50мг', '50 мг')).toBe(true);
    expect(strengthIncludedInName('Амоксиклав', '250 мг')).toBe(false);

    const med: Medication = {
      _id: 'm2',
      pet_id: 'p1',
      name: 'Синулокс 50 мг',
      type: 'Таблетка',
      strength: '50 мг',
      dosage: '1 таб',
      default_dose: 1,
      dose_unit: 'таб',
      schedule: { days: [0, 1, 2, 3, 4, 5, 6], times: ['18:00'] },
      inventory_enabled: false,
      is_active: true,
    };

    render(
      <MemoryRouter>
        <MedicationDetailSheet
          medication={med}
          pet={{ _id: 'p1', name: 'Пиксель', species: 'cat', current_user_is_owner: true }}
          currentUsername="ux_artem"
          onClose={vi.fn()}
        />
      </MemoryRouter>,
    );

    expect(document.body.textContent).toContain('Доза: по 1\u00A0таб');
    expect(document.body.textContent).not.toContain('50 мг, по');
  });

  it('renders «Посмотреть карту» instead of «Открыть как врач» in MedicalShareSheet', async () => {
    const shareItem = {
      id: 's1',
      pet_id: 'p1',
      created_at: '2027-01-02T17:00:00Z',
      expires_at: '2027-01-09T17:00:00Z',
      include_documents: false,
      username: 'ux_oleg',
    };
    vi.spyOn(medicalShareService, 'list').mockResolvedValue([]);
    vi.spyOn(medicalShareService, 'create').mockResolvedValue({
      share: shareItem,
      url: 'http://localhost:3001/share/medical/test-token',
    });

    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <MemoryRouter>
        <QueryClientProvider client={client}>
          <MedicalShareSheet
            visible
            petId="p1"
            petName="Рекс"
            owner
            onClose={vi.fn()}
          />
        </QueryClientProvider>
      </MemoryRouter>,
    );

    fireEvent.click(await screen.findByText('Создать ссылку'));
    expect(await screen.findByText('Посмотреть карту')).toBeTruthy();
    expect(screen.queryByText('Открыть как врач')).toBeNull();
  });

  it('right-aligns quiet section actions and ensures 44px onboarding chip height and action-sheet padding', () => {
    const medCardCss = readFileSync(resolve(__dirname, '../../src/pages/MedicalCard.css'), 'utf8');
    expect(medCardCss).toMatch(/\.medcard__block-links\s*\{[^}]*justify-content:\s*flex-end;/);

    const medsCss = readFileSync(resolve(__dirname, '../../src/pages/MedicationsList.css'), 'utf8');
    expect(medsCss).toMatch(/\.med-card__aside-row\s*\{[^}]*justify-content:\s*flex-end;/);

    const globals = readFileSync(resolve(__dirname, '../../src/styles/globals.css'), 'utf8');
    expect(globals).toMatch(/\.md-action-sheet \.md-sheet__content\s*\{[^}]*padding:\s*var\(--spacing-sm\)/);

    const onbCss = readFileSync(resolve(__dirname, '../../src/pages/Onboarding.css'), 'utf8');
    expect(onbCss).toMatch(/\.onb__chip\s*\{[^}]*min-height:\s*var\(--touch-min\);/);
  });
});
