import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import type { ReactNode } from 'react';
import { MedicalCardEntry } from '../../src/components/RequirePet';
import { PetLookSettings } from '../../src/pages/PetLookSettings';
import { FormDefaults } from '../../src/pages/FormDefaults';

const mockUsePet = vi.fn();

vi.mock('../../src/hooks/usePet', () => ({
  usePet: () => mockUsePet(),
}));

function renderScreen(node: ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/test']}>{node}</MemoryRouter>
    </QueryClientProvider>,
  );
}

afterEach(() => {
  cleanup();
  mockUsePet.mockReset();
});

const screens: Array<{ name: string; node: ReactNode }> = [
  { name: 'MedicalCardEntry', node: <MedicalCardEntry /> },
  { name: 'PetLookSettings', node: <PetLookSettings /> },
  { name: 'FormDefaults', node: <FormDefaults /> },
];

describe('pet-dependent loading and error states', () => {
  for (const { name, node } of screens) {
    it(`${name} shows loading while pets are not fetched`, () => {
      mockUsePet.mockReturnValue({
        pets: [],
        selectedPetId: null,
        selectedPetName: null,
        getSelectedPet: null,
        isLoading: true,
        isFetched: false,
        isError: false,
        refetchPets: vi.fn(),
      });
      const { container } = renderScreen(node);
      expect(container.textContent).not.toBe('');
      expect(screen.queryByText('Сначала добавьте питомца')).toBeNull();
      expect(screen.getByText('Загружаем…')).toBeTruthy();
    });

    it(`${name} shows retryable error when pets request failed`, () => {
      mockUsePet.mockReturnValue({
        pets: [],
        selectedPetId: null,
        selectedPetName: null,
        getSelectedPet: null,
        isLoading: false,
        isFetched: true,
        isError: true,
        refetchPets: vi.fn(),
      });
      renderScreen(node);
      expect(screen.queryByText('Сначала добавьте питомца')).toBeNull();
      expect(screen.getByText('Повторить').tagName.toLowerCase()).toBe('md-filled-button');
    });

    it(`${name} shows NoPetState only after pets fetched empty`, () => {
      mockUsePet.mockReturnValue({
        pets: [],
        selectedPetId: null,
        selectedPetName: null,
        getSelectedPet: null,
        isLoading: false,
        isFetched: true,
        isError: false,
        refetchPets: vi.fn(),
      });
      renderScreen(node);
      expect(screen.getByText('Сначала добавьте питомца')).toBeTruthy();
    });
  }
});
