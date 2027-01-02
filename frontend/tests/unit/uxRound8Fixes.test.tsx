// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { DocumentForm } from '../../src/pages/DocumentForm';
import { MedicationDetailSheet } from '../../src/components/MedicationDetailSheet';
import { ProductPickerSheet } from '../../src/components/ProductPickerSheet';
import { MedicalShareSheet } from '../../src/components/MedicalShareSheet';
import { NextDoseWidget } from '../../src/components/NextDoseWidget';
import { medicalShareService } from '../../src/services/medicalShare.service';
import { medicationsService, type Medication, type UpcomingDose } from '../../src/services/medications.service';
import {
  closeSnackbar,
  dismissTransientSnackbar,
  getSnackbar,
  showSnackbar,
} from '../../src/utils/snackbar';
import { formatDate } from '../../src/utils/dateUtils';

vi.mock('../../src/hooks/usePet', () => ({
  usePet: () => ({
    pets: [{ _id: 'pet1', name: 'Рекс', species: 'dog' }],
    selectedPetId: 'pet1',
    selectedPetName: 'Рекс',
    getSelectedPet: { _id: 'pet1', name: 'Рекс', species: 'dog', shared_with: ['olga'], member_names: { olga: 'Ольга' } },
    selectPet: vi.fn(),
  }),
}));

vi.mock('../../src/hooks/useAuth', () => ({
  useAuth: () => ({ username: 'marina' }),
}));

vi.mock('../../src/hooks/useSession', () => ({
  useSession: () => ({ username: 'marina' }),
}));

vi.mock('../../src/hooks/useUnsavedChangesGuard', () => ({
  useUnsavedChangesGuard: () => ({ dialog: null, release: vi.fn() }),
}));

vi.mock('../../src/hooks/useSessionDraft', () => ({
  useSessionDraft: () => undefined,
}));

const baseMed: Medication = {
  _id: 'med1',
  pet_id: 'pet1',
  name: 'Дронтал Плюс',
  type: 'tablet',
  dosage: '1 таб',
  default_dose: 1,
  dose_unit: 'таб',
  schedule: { days: [0, 1, 2, 3, 4, 5, 6], times: ['10:00'] },
  is_active: true,
  inventory_enabled: true,
  inventory_current: 0,
  username: 'olga',
  created_at: '2027-01-01T10:00:00Z',
};

function renderWithClient(ui: React.ReactElement, initialEntries: string[] = ['/']) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={initialEntries}>{ui}</MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('UX Round 8 regression fixes', () => {
  beforeEach(() => {
    const jsdomStorage = (window as unknown as { _localStorage?: Storage })._localStorage;
    if (jsdomStorage) vi.stubGlobal('localStorage', jsdomStorage);
    localStorage.clear();
  });

  afterEach(() => {
    const open = getSnackbar();
    if (open) closeSnackbar(open.id);
    cleanup();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('uses neutral title placeholders in DocumentForm before category selection and for other', async () => {
    renderWithClient(<DocumentForm />, ['/documents/new']);
    expect(screen.getByPlaceholderText('Например, ветпаспорт или анализ крови')).toBeTruthy();

    cleanup();
    renderWithClient(<DocumentForm />, ['/documents/new?category=other']);
    expect(screen.getByPlaceholderText('Например, ветпаспорт или справка')).toBeTruthy();

    cleanup();
    renderWithClient(<DocumentForm />, ['/documents/new?category=vaccination']);
    expect(screen.getByPlaceholderText('Например, ветпаспорт')).toBeTruthy();
  });

  it('dismisses passive snackbars on session transition without closing action or callback snackbars', () => {
    showSnackbar({ message: 'Аккаунт удалён', tone: 'success' });
    expect(getSnackbar()?.message).toBe('Аккаунт удалён');
    dismissTransientSnackbar();
    expect(getSnackbar()).toBeNull();

    const run = vi.fn();
    showSnackbar({ message: 'Запись удалена', action: { label: 'Отменить', run } });
    dismissTransientSnackbar();
    expect(getSnackbar()?.message).toBe('Запись удалена');
  });

  it('positions transient snackbars at the top on auth-shell screens', () => {
    const css = readFileSync(resolve(__dirname, '../../src/components/Snackbar.css'), 'utf8');
    const authRule = css.indexOf('body:has(.auth-shell) .snackbar:not(.snackbar--update)');
    expect(authRule).toBeGreaterThan(-1);
    expect(css.slice(authRule)).toContain('bottom: auto;');
    expect(css.slice(authRule)).toContain('height: fit-content;');
  });

  it('formats zero stock without duplication in MedicationDetailSheet', () => {
    renderWithClient(
      <MedicationDetailSheet
        medication={baseMed}
        pet={{ _id: 'pet1', name: 'Рекс', species: 'dog', shared_with: ['olga'], member_names: { olga: 'Ольга' } }}
        currentUsername="marina"
        onClose={vi.fn()}
      />,
    );

    expect(screen.getByText(/Остаток по дневнику:/)).toBeTruthy();
    expect(screen.getByText(/0 таб/)).toBeTruthy();
    expect(screen.queryByText(/Остаток:\s*Осталось/)).toBeNull();
  });

  it('shows «О курсе» affordance, diary-based zero stock copy, and non-overlapping restock button in NextDoseWidget', async () => {
    const today = formatDate(new Date());
    const dose: UpcomingDose = {
      medication_id: 'med1',
      name: 'Дронтал Плюс',
      date: today,
      time: '10:00',
      is_overdue: true,
      inventory_warning: true,
    };
    vi.spyOn(medicationsService, 'getUpcoming').mockResolvedValue([dose]);
    vi.spyOn(medicationsService, 'getList').mockResolvedValue([baseMed]);

    renderWithClient(<NextDoseWidget />);

    expect(await screen.findByText('О курсе')).toBeTruthy();
    expect(screen.getByText('По дневнику осталось 0 таб')).toBeTruthy();
    const restockBtn = screen.getByRole('button', { name: 'Обновить остаток' });
    expect(restockBtn.getAttribute('style') ?? '').not.toContain('margin: -8px');
  });

  it('renders inline allergy warnings inside ProductPickerSheet rows', () => {
    render(
      <ProductPickerSheet
        visible
        title="Лекарство"
        placeholder="Название лекарства"
        groups={[{ key: 'abx', label: 'Антибиотики', items: ['Амоксиклав', 'Цефалексин'] }]}
        earlier={[]}
        warningFor={(name) => (name === 'Амоксиклав' ? 'Возможная аллергия: Амоксициллин' : null)}
        onClose={vi.fn()}
        onPick={vi.fn()}
      />,
    );

    expect(screen.getByText('Возможная аллергия: Амоксициллин')).toBeTruthy();
  });

  it('shows an immediate «Отозвать ссылку» button in MedicalShareSheet after creating a link', async () => {
    vi.spyOn(medicalShareService, 'list').mockResolvedValue([]);
    vi.spyOn(medicalShareService, 'create').mockResolvedValue({
      path: '/share/medical/token-123',
      share: {
        id: 's1',
        expires_at: '2027-01-09T12:00:00Z',
        created_at: '2027-01-02T12:00:00Z',
        username: 'marina',
        include_documents: false,
      },
    });

    renderWithClient(
      <MedicalShareSheet visible petId="pet1" petName="Рекс" onClose={vi.fn()} />,
    );

    fireEvent.click(await screen.findByText('Создать ссылку'));
    expect(await screen.findByText('Отозвать ссылку')).toBeTruthy();
  });
});
