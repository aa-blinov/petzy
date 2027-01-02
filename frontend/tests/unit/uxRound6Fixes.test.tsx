// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, renderHook, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { clearLocalAuthState } from '../../src/services/api';
import { useLocalStorage } from '../../src/hooks/useLocalStorage';
import { MedicalShareSheet } from '../../src/components/MedicalShareSheet';
import { SharedMedicalCard } from '../../src/pages/SharedMedicalCard';
import { medicalShareService } from '../../src/services/medicalShare.service';
import type { MedicalCard } from '../../src/services/medicalCard.service';

vi.mock('../../src/hooks/useAuth', () => ({
  useAuth: () => ({ username: 'demo' }),
}));

vi.mock('../../src/hooks/usePet', () => ({
  usePet: () => ({
    pets: [{ _id: 'pet-1', name: 'Рекс', species: 'dog', owner: 'demo', current_user_is_owner: true }],
    selectedPetId: 'pet-1',
    selectedPetName: 'Рекс',
    getSelectedPet: { _id: 'pet-1', name: 'Рекс', species: 'dog', owner: 'demo', current_user_is_owner: true },
    isLoading: false,
  }),
}));

const sampleCard: MedicalCard = {
  visit_prep: null,
  pet: { name: 'Рекс', species: 'dog', breed: null, birth_date: null, age_text: null, gender: null, neutered_text: null, health_notes: null },
  profile: { allergies: [], allergies_none_known: false, conditions: [], clinics: [] },
  weight: null,
  records: { vaccination: [], parasite: [], visit: [], procedure: [] },
  record_counts: { vaccination: 0, parasite: 0, visit: 0, procedure: 0 },
  medications: [],
  past_courses: [],
  past_courses_total: 0,
  vaccinations: [],
  documents: [],
  generated_at: '2027-01-02T10:00:00',
  can_edit: false,
};

describe('UX Round 6 regression fixes', () => {
  beforeEach(() => {
    const jsdomStorage = (window as unknown as { _localStorage?: Storage })._localStorage;
    if (jsdomStorage) {
      vi.stubGlobal('localStorage', jsdomStorage);
    }
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('resets mounted useLocalStorage selectedPetId and selectedPetName when clearLocalAuthState runs', () => {
    const { result: idHook } = renderHook(() => useLocalStorage<string | null>('selectedPetId', 'old-pet'));
    const { result: nameHook } = renderHook(() => useLocalStorage<string | null>('selectedPetName', 'Пиксель'));

    act(() => {
      clearLocalAuthState();
    });

    expect(idHook.current[0]).toBeNull();
    expect(nameHook.current[0]).toBeNull();
  });

  it('does not duplicate active link count in MedicalShareSheet when below limit', async () => {
    vi.spyOn(medicalShareService, 'list').mockResolvedValueOnce([
      {
        id: 's1',
        username: 'demo',
        created_at: '2027-01-02T10:00:00Z',
        expires_at: '2027-01-09T10:00:00Z',
        include_documents: false,
      },
    ]);
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });

    render(
      <QueryClientProvider client={client}>
        <MemoryRouter>
          <MedicalShareSheet visible petId="pet-1" petName="Рекс" onClose={vi.fn()} />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    expect(await screen.findByText('Действующих ссылок: 1 из 10')).toBeTruthy();
    expect(screen.queryByText(/Активных ссылок:/)).toBeNull();
  });

  it('shows «Только для чтения» in the top stamp of SharedMedicalCard', async () => {
    vi.spyOn(medicalShareService, 'open').mockResolvedValueOnce({
      card: sampleCard,
      expires_at: '2027-01-09T10:00:00Z',
      include_documents: false,
    });
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });

    render(
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={['/share/medical/tok123']}>
          <Routes>
            <Route path="/share/medical/:token" element={<SharedMedicalCard />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );

    expect(await screen.findByText(/Только для чтения\. Собрано из записей питомца на/)).toBeTruthy();
  });
});
