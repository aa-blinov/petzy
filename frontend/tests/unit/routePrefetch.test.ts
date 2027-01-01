import { beforeEach, describe, expect, it, vi } from 'vitest';
import { QueryClient } from '@tanstack/react-query';
import { _resetRouteLoaderCache, loadDashboard, loadWithRetry, prefetchPetData, prefetchRoute, prefetchRouteCode, shouldPrefetchTabs } from '../../src/utils/routePrefetch';
import { isChunkLoadError } from '../../src/components/ErrorBoundary';

vi.mock('../../src/pages/Dashboard', () => ({ Dashboard: () => null }));
vi.mock('../../src/pages/MedicationsList', () => ({ MedicationsList: () => null }));
vi.mock('../../src/pages/DocumentsList', () => ({ DocumentsList: () => null }));
vi.mock('../../src/pages/MedicalCard', () => ({ MedicalCard: () => null }));
vi.mock('../../src/pages/Settings', () => ({ Settings: () => null }));
vi.mock('../../src/pages/Pets', () => ({ Pets: () => null }));

vi.mock('../../src/services/healthRecords.service', () => ({
  TIMELINE_PAGE_SIZE: 20,
  healthRecordsService: {
    getList: vi.fn(() => Promise.resolve({ items: [], page: 1, page_size: 12, total: 0 })),
  },
  timelineInfiniteQuery: (petId: string) => ({
    queryKey: ['timeline', petId] as const,
    queryFn: vi.fn(() => Promise.resolve({ items: [], page: 1, total: 0, hasMore: false })),
    getNextPageParam: () => undefined,
    initialPageParam: 1,
  }),
  petWeightSummaryQuery: (petId: string) => ({
    queryKey: ['pet-summary', 'weight', petId] as const,
    queryFn: vi.fn(() => Promise.resolve({ items: [], page: 1, page_size: 1, total: 0 })),
    staleTime: 30_000,
  }),
}));

vi.mock('../../src/services/medications.service', () => ({
  medicationsListQuery: (petId: string) => ({
    queryKey: ['medications', petId] as const,
    queryFn: vi.fn(() => Promise.resolve([])),
    staleTime: 15_000,
  }),
  upcomingDosesQuery: (petId: string) => ({
    queryKey: ['medications', 'upcoming', petId] as const,
    queryFn: vi.fn(() => Promise.resolve([])),
    staleTime: 15_000,
  }),
}));

vi.mock('../../src/services/documents.service', () => ({
  documentsListQuery: (petId: string) => ({
    queryKey: ['documents', petId] as const,
    queryFn: vi.fn(() => Promise.resolve({ documents: [], page: 1, page_size: 1000, total: 0 })),
  }),
}));

vi.mock('../../src/services/medicalCard.service', () => ({
  medicalCardQuery: (petId: string) => ({
    queryKey: ['medical-card', petId] as const,
    queryFn: vi.fn(() => Promise.resolve({})),
    staleTime: 30_000,
  }),
}));

vi.mock('../../src/services/api', () => ({
  serverVersionQuery: () => ({
    queryKey: ['server-version'] as const,
    queryFn: vi.fn(() => Promise.resolve({ short: 'abc', known: true })),
    staleTime: Infinity,
  }),
}));

vi.mock('../../src/services/account.service', () => ({
  ACCOUNT_QUERY_KEY: ['account'] as const,
  accountService: {
    get: vi.fn(() => Promise.resolve({ username: 'demo' })),
  },
}));

vi.mock('../../src/services/eventTypes.service', () => ({
  eventTypesService: {
    list: vi.fn(() => Promise.resolve([])),
  },
}));

beforeEach(() => {
  _resetRouteLoaderCache();
});

describe('routePrefetch', () => {
  it('reuses the same promise for repeated loads of a route', () => {
    const first = loadDashboard();
    const second = loadDashboard();
    expect(second).toBe(first);
  });

  it('prefetches route data for main tabs and strips query strings', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const prefetchQuery = vi.spyOn(client, 'prefetchQuery');
    const prefetchInfinite = vi.spyOn(client, 'prefetchInfiniteQuery');

    prefetchRoute('/?pet=p1', client, 'p1');
    expect(prefetchInfinite).toHaveBeenCalledWith(expect.objectContaining({ queryKey: ['timeline', 'p1'] }));
    expect(prefetchQuery).toHaveBeenCalledWith(expect.objectContaining({ queryKey: ['medications', 'upcoming', 'p1'] }));
    expect(prefetchQuery).toHaveBeenCalledWith(expect.objectContaining({ queryKey: ['medications', 'p1'] }));

    prefetchQuery.mockClear();
    prefetchRoute('/documents?open=d1', client, 'p1');
    expect(prefetchQuery).toHaveBeenCalledWith(expect.objectContaining({ queryKey: ['documents', 'p1'] }));

    prefetchQuery.mockClear();
    prefetchRoute('/pets/p2/medical-card/vaccines', client, 'p1');
    expect(prefetchQuery).toHaveBeenCalledWith(expect.objectContaining({ queryKey: ['medical-card', 'p2'] }));

    prefetchQuery.mockClear();
    prefetchRoute('/settings', client, 'p1');
    expect(prefetchQuery).toHaveBeenCalledWith(expect.objectContaining({ queryKey: ['server-version'] }));
    expect(prefetchQuery).toHaveBeenCalledWith(expect.objectContaining({ queryKey: ['account'] }));

    prefetchQuery.mockClear();
    prefetchRoute('/settings/email', client, 'p1');
    expect(prefetchQuery).toHaveBeenCalledWith(expect.objectContaining({ queryKey: ['account'] }));

    prefetchQuery.mockClear();
    prefetchRoute('/form/weight', client, 'p1');
    expect(prefetchQuery).toHaveBeenCalledWith(expect.objectContaining({ queryKey: ['event-types'] }));
    expect(prefetchQuery).toHaveBeenCalledWith(expect.objectContaining({ queryKey: ['recent-values', 'p1', 'weight'] }));

    // Also verify prefetchRouteCode tolerates unknown paths without throwing.
    expect(() => prefetchRouteCode('/does-not-exist')).not.toThrow();
  });

  it('prefetches weight summaries for cached pets on /pets', () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    client.setQueryData(['pets'], [{ _id: 'p1', name: 'Рекс', owner: 'demo' }, { _id: 'p2', name: 'Бар', owner: 'demo' }]);
    const prefetchQuery = vi.spyOn(client, 'prefetchQuery');

    prefetchRoute('/pets', client, 'p1');
    expect(prefetchQuery).toHaveBeenCalledWith(expect.objectContaining({ queryKey: ['pet-summary', 'weight', 'p1'] }));
    expect(prefetchQuery).toHaveBeenCalledWith(expect.objectContaining({ queryKey: ['pet-summary', 'weight', 'p2'] }));
  });

  it('prefetches current route data for the hovered pet', () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const prefetchQuery = vi.spyOn(client, 'prefetchQuery');

    prefetchPetData(client, { _id: 'p9', name: 'Мурзик', owner: 'demo' }, '/medications');
    expect(prefetchQuery).toHaveBeenCalledWith(expect.objectContaining({ queryKey: ['medications', 'p9'] }));

    prefetchQuery.mockClear();
    prefetchPetData(client, { _id: 'p9', name: 'Мурзик', owner: 'demo' }, '/pets/p1/medical-card');
    expect(prefetchQuery).toHaveBeenCalledWith(expect.objectContaining({ queryKey: ['medical-card', 'p9'] }));
  });

  it('allows tab prefetch only for authenticated non-public sessions with a pet', () => {
    expect(shouldPrefetchTabs('p1', true, false)).toBe(true);
    expect(shouldPrefetchTabs(null, true, false)).toBe(false);
    expect(shouldPrefetchTabs('p1', undefined, false)).toBe(false);
    expect(shouldPrefetchTabs('p1', false, false)).toBe(false);
    expect(shouldPrefetchTabs('p1', true, true)).toBe(false);
  });

  it('retries failed lazy imports and resolves on a later success', async () => {
    const loader = vi
      .fn<() => Promise<{ ok: boolean }>>()
      .mockRejectedValueOnce(new TypeError('Load failed'))
      .mockResolvedValueOnce({ ok: true });

    await expect(loadWithRetry(loader, 3, 1)).resolves.toEqual({ ok: true });
    expect(loader).toHaveBeenCalledTimes(2);
  });

  it('marks the error as a chunk load error after all retries fail', async () => {
    const loader = vi.fn<() => Promise<unknown>>().mockRejectedValue(new TypeError('Load failed'));

    await expect(loadWithRetry(loader, 2, 1)).rejects.toSatisfy(
      (err: unknown) => err instanceof Error && isChunkLoadError(err),
    );
    expect(loader).toHaveBeenCalledTimes(2);
  });
});
