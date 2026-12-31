import api from './api';
import { requiredZone, toDeviceClock } from '../utils/timezone';

export interface PaginatedResponse<T> {
  items: T[];
  page: number;
  page_size: number;
  total: number;
}

export interface HealthRecord {
  _id: string;
  pet_id: string;
  type?: string;
  date_time: string;
  username?: string;
  record_type?: string;
  medication_name?: string;
  comment?: string;
  /** The zone of the clock date_time was entered on. */
  tz?: string | null;
  fields: Record<string, unknown>;
  [key: string]: unknown;
}

/** The record's time on this device's clock (see toDeviceClock). */
function onThisClock<T extends HealthRecord>(record: T): T {
  return record.date_time ? { ...record, date_time: toDeviceClock(record.date_time, record.tz) } : record;
}

export type TimelineResponse = PaginatedResponse<HealthRecord>;
export type EventListResponse = PaginatedResponse<HealthRecord>;

export interface EventCreate {
  pet_id: string;
  date: string;
  time: string;
  comment?: string;
  fields: Record<string, unknown>;
}

export interface EventUpdate {
  date?: string;
  time?: string;
  comment?: string;
  fields?: Record<string, unknown>;
}

/** CRUD against the generic /api/events endpoint. `type` is an event-type
 *  registry key (a builtin one or a custom one) — the API doesn't special-
 *  case it. Medications go through their own service instead. */
export interface TimelinePage {
  items: HealthRecord[];
  page: number;
  total: number;
  hasMore: boolean;
}

export const TIMELINE_PAGE_SIZE = 20;

export function timelineInfiniteQuery(petId: string) {
  return {
    queryKey: ['timeline', petId] as const,
    queryFn: async ({ pageParam = 1 }): Promise<TimelinePage> => {
      if (!petId) return { items: [], page: 1, total: 0, hasMore: false };
      const response = await healthRecordsService.getTimeline(petId, pageParam as number, TIMELINE_PAGE_SIZE, 'all');
      return {
        items: response.items || [],
        page: response.page,
        total: response.total,
        hasMore: response.page * TIMELINE_PAGE_SIZE < response.total,
      };
    },
    getNextPageParam: (lastPage: TimelinePage) => (lastPage.hasMore ? lastPage.page + 1 : undefined),
    initialPageParam: 1,
    refetchOnWindowFocus: true,
  };
}

export function petWeightSummaryQuery(petId: string) {
  return {
    queryKey: ['pet-summary', 'weight', petId] as const,
    queryFn: () => healthRecordsService.getList('weight', petId, 1, 1),
    staleTime: 30_000,
  };
}

export const healthRecordsService = {
  async create(type: string, data: EventCreate): Promise<{ message: string; id?: string }> {
    const response = await api.post<{ message: string; id?: string }>('/events', { ...data, type, tz: requiredZone() });
    return response.data;
  },

  async getList(type: string, petId: string, page: number = 1, pageSize: number = 100): Promise<EventListResponse> {
    const response = await api.get<EventListResponse>('/events', {
      params: { pet_id: petId, type, page, page_size: pageSize },
    });
    return { ...response.data, items: response.data.items.map(onThisClock) };
  },

  async get(recordId: string): Promise<HealthRecord> {
    const response = await api.get<HealthRecord>(`/events/${recordId}`);
    return onThisClock(response.data);
  },

  async update(recordId: string, data: EventUpdate): Promise<{ message: string }> {
    const response = await api.put<{ message: string }>(`/events/${recordId}`, { ...data, tz: requiredZone() });
    return response.data;
  },

  async delete(recordId: string): Promise<void> {
    await api.delete(`/events/${recordId}`);
  },

  async getStats(
    type: string,
    petId: string,
    days: number = 30
  ): Promise<{ data: { date: string; value: number | string }[] }> {
    const response = await api.get<{ data: { date: string; value: number | string }[] }>(`/stats/health`, {
      params: { pet_id: petId, type, days }
    });
    return response.data;
  },

  async getTimeline(
    petId: string,
    page: number = 1,
    pageSize: number = 100,
    type: string = 'all'
  ): Promise<TimelineResponse> {
    const response = await api.get<TimelineResponse>('/history/timeline', {
      params: { pet_id: petId, page, page_size: pageSize, type }
    });
    return { ...response.data, items: response.data.items.map(onThisClock) };
  }
};
