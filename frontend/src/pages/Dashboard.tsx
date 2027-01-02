import { useEffect, useRef, useState, useMemo, type ReactNode } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { MdButton } from '../components/md';
import { AlertTriangle, ChevronRight, ListFilter, PawPrint, Notebook } from 'lucide-react';
import { medicalCardService } from '../services/medicalCard.service';

import { buildEventDisplayConfigs } from '../utils/eventDisplay';
import { buildPetSummaryStats } from '../utils/dashboardSummary';
import { formatDate } from '../utils/dateUtils';
import { useEventTypes } from '../hooks/useEventTypes';
import { usePet } from '../hooks/usePet';
import { useSession } from '../hooks/useSession';
import { hadPets, isOnboardingDismissed, onboardingDismissReason, rememberHavingPets } from '../utils/onboarding';
import { timelineInfiniteQuery, type HealthRecord } from '../services/healthRecords.service';
import { AppPullToRefresh } from '../components/AppPullToRefresh';
import { HistoryItem } from '../components/HistoryItem';
import { HistoryFilterSheet, type HistoryFilterOption } from '../components/HistoryFilterSheet';
import { Segmented } from '../components/Segmented';
import { useHiddenRecords } from '../utils/deferredDelete';
import { uniqueById } from '../utils/uniqueById';
import { Fab } from '../components/Fab';
import { DashboardSkeleton, FeedListSkeleton } from '../components/Skeletons';
import { NextDoseWidget } from '../components/NextDoseWidget';
import { PendingIntakesNotice } from '../components/PendingIntakesNotice';
import { PetSummaryCard } from '../components/PetSummaryCard';
import { QuickAddSheet } from '../components/QuickAddSheet';
import { EmptyState } from '../components/EmptyState';
import { LoadError } from '../components/LoadError';
import { PendingInvites } from '../components/PendingInvites';
import { usePetInvites } from '../hooks/usePetInvites';
import { wallDate } from '../utils/timezone';
import { readDenseFeedCard } from '../utils/feedDensity';
import { defaultTilesFor } from '../utils/species';
import { isAllBuiltinsDefault } from '../utils/tilesConfig';

/** The next page comes when the end of the list comes near (the button stays, for whoever uses it). */
function AutoLoadMore({ onVisible, disabled, children }: { onVisible: () => void; disabled: boolean; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const latest = useRef(onVisible);
  useEffect(() => {
    latest.current = onVisible;
  });
  useEffect(() => {
    const el = ref.current;
    if (!el || disabled || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) latest.current();
    }, { rootMargin: '300px' });
    observer.observe(el);
    return () => observer.disconnect();
  }, [disabled]);
  return <div ref={ref}>{children}</div>;
}

export function Dashboard() {
  const navigate = useNavigate();
  const { selectedPetId, getSelectedPet, pets, isFetched: petsFetched, isError: petsFailed, refetchPets } = usePet();
  const { username } = useSession();
  const { eventTypes } = useEventTypes();
  const historyConfig = useMemo(() => buildEventDisplayConfigs(eventTypes), [eventTypes]);

  const [actionSheetVisible, setActionSheetVisible] = useState(false);
  const [feedScope, setFeedScope] = useState<'today' | 'all'>('all');
  const [filterState, setFilterState] = useState<{ petId: string | null; value: string }>({ petId: selectedPetId, value: 'all' });
  const activeFilter = filterState.petId === selectedPetId ? filterState.value : 'all';
  const setActiveFilter = (value: string) => setFilterState({ petId: selectedPetId, value });
  const [filterSheetVisible, setFilterSheetVisible] = useState(false);
  // After the first week the pet's card is one line: the history starts higher for someone who knows the card by heart.
  const [denseCard] = useState(readDenseFeedCard);
  const invites = usePetInvites();
  const alerts = useQuery({
    queryKey: ['medical-card', selectedPetId, 'alerts'],
    queryFn: () => medicalCardService.alerts(selectedPetId!),
    enabled: !!selectedPetId,
    staleTime: 120_000,
  });
  const overdueMedicalText =
    alerts.data?.vaccination && alerts.data?.parasite
      ? 'Просрочены: прививка и обработка'
      : alerts.data?.vaccination
        ? 'Просрочена прививка'
        : alerts.data?.parasite
          ? 'Просрочена обработка'
          : null;
  useEffect(() => {
    if (pets.length > 0) rememberHavingPets(username);
  }, [pets.length, username]);


  const {
    data,
    fetchNextPage,
    hasNextPage,
    isFetchingNextPage,
    isLoading,
    error,
    refetch,
  } = useInfiniteQuery({
    ...timelineInfiniteQuery(selectedPetId ?? ''),
    enabled: !!selectedPetId,
  });

  // Records deleted a moment ago, «Отменить» still on offer, are left out.
  const hiddenRecords = useHiddenRecords();
  // Only what can be drawn: a record of a kind the app no longer knows would otherwise leave its day with a header and no card.
  const allItems = useMemo(
    () =>
      uniqueById(data?.pages.flatMap(page => page.items) ?? []).filter(
        item => !hiddenRecords.has(item._id) && !!item.record_type && !!historyConfig[item.record_type],
      ),
    [data, hiddenRecords, historyConfig],
  );

  const todayStr = formatDate(new Date());
  const summaryStats = useMemo(
    () => (getSelectedPet ? buildPetSummaryStats(getSelectedPet, allItems, todayStr) : undefined),
    [getSelectedPet, allItems, todayStr],
  );

  const filterOptions = useMemo<HistoryFilterOption[]>(() => {
    const presentKeys = [...new Set(allItems.map((item) => item.record_type).filter((k): k is string => !!k && !!historyConfig[k]))];
    const ts = getSelectedPet?.tiles_settings;
    const speciesDefaults = defaultTilesFor(getSelectedPet?.species).order;
    const candidateKeys =
      ts && !isAllBuiltinsDefault(ts)
        ? (ts.order.length > 0 ? ts.order : speciesDefaults).filter((k) => ts.visible?.[k] === true)
        : speciesDefaults;
    const keys =
      presentKeys.length >= 2
        ? presentKeys
        : [
            ...new Set([
              ...presentKeys,
              ...candidateKeys,
              'medications',
            ]),
          ].filter((k) => !!historyConfig[k]);
    return [
      { id: 'all', label: 'Все типы записей', color: 'gray', Icon: null },
      ...keys.map((key) => ({
        id: key,
        label: historyConfig[key].displayName,
        color: historyConfig[key].color,
        Icon: historyConfig[key].icon,
      })),
    ];
  }, [allItems, historyConfig, getSelectedPet]);

  const visibleItems = useMemo(
    () =>
      allItems.filter((item) => {
        if (feedScope === 'today' && wallDate(String(item.date_time ?? '')) !== todayStr) return false;
        if (activeFilter !== 'all' && item.record_type !== activeFilter) return false;
        return true;
      }),
    [allItems, feedScope, activeFilter, todayStr],
  );

  const groupedItems = useMemo(() => {
    return visibleItems.reduce<Record<string, HealthRecord[]>>((acc, item) => {
      const dateStr = wallDate(String(item.date_time ?? ''));
      if (!acc[dateStr]) acc[dateStr] = [];
      acc[dateStr].push(item);
      return acc;
    }, {});
  }, [visibleItems]);

  const formatDateHeader = (dateStr: string) => {
    const parts = dateStr.split('-');
    if (parts.length !== 3) return dateStr;

    const today = new Date();
    const yesterday = new Date(today);
    yesterday.setDate(today.getDate() - 1);
    const dayBefore = new Date(today);
    dayBefore.setDate(today.getDate() - 2);

    const pad = (n: number) => n.toString().padStart(2, '0');
    const toIso = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

    if (dateStr === toIso(today)) return 'Сегодня';
    if (dateStr === toIso(yesterday)) return 'Вчера';
    if (dateStr === toIso(dayBefore)) return 'Позавчера';

    const parsed = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
    if (!Number.isNaN(parsed.getTime())) {
      return Number(parts[0]) === today.getFullYear()
        ? parsed.toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' })
        : parsed.toLocaleDateString('ru-RU', { day: 'numeric', month: 'short', year: 'numeric' }).replace(/\s?г\.$/, '');
    }

    return `${parts[2]}.${parts[1]}.${parts[0]}`;
  };

  // A brand-new account lands here with nothing to show: send it through
  // onboarding (which ends by adding the first pet). Someone who closed the
  // знакомство at the species step, whether to wait for a shared pet or to
  // look around first, instead gets a plain explanation, not a feed that
  // offers to log events for a pet that doesn't exist.
  // The roster didn't load: that says nothing about whether there are
  // pets, so no onboarding and no «Здесь будут ваши питомцы».
  if (petsFailed) {
    return (
      <div className="page-container">
        <div className="max-width-container">
          <h1 className="sr-only">Лента</h1>
          <LoadError what="питомцев" onRetry={refetchPets} />
        </div>
      </div>
    );
  }

  if (petsFetched && pets.length === 0) {
    // Someone invited to a family's pet answers that first, instead of
    // being walked through adding a pet of their own.
    if (!invites.isFetched) return <DashboardSkeleton />;
    if ((invites.data?.length ?? 0) > 0) {
      return (
        <div className="page-container">
          <div className="max-width-container safe-area-padding">
            <h1 className="sr-only">Лента</h1>
            <PendingInvites />
            <MdButton block variant="text" neutral onClick={() => navigate('/welcome')}>
              Добавить питомца
            </MdButton>
          </div>
        </div>
      );
    }
    const lostAccess = hadPets(username);
    if (!isOnboardingDismissed(username) && !lostAccess) return <Navigate to="/welcome" replace />;
    // «Посмотреть сначала» is not «Со мной поделятся питомцем»: the empty feed must not promise a shared pet
    // to someone who only came to look around.
    const browsingFirst = onboardingDismissReason(username) === 'browse';
    return (
      <div className="page-container">
        <div className="max-width-container">
          <h1 className="sr-only">Лента</h1>
          <EmptyState
            icon={PawPrint}
            title={lostAccess ? 'Доступ к питомцу закрыт' : 'Здесь будут ваши питомцы'}
            description={
              lostAccess
                ? `Владелец закрыл вам доступ или удалил питомца. Если с вами поделятся снова, он появится здесь. Ваш логин: ${username ?? ''}`
                : browsingFirst
                  ? 'Здесь пока пусто. Добавьте питомца, чтобы начать вести ленту'
                  : `Когда с вами поделятся питомцем, он появится здесь. Ваш логин: ${username ?? ''}`
            }
            actionLabel="Добавить питомца"
            onAction={() => navigate('/welcome')}
          />
        </div>
      </div>
    );
  }

  return (
    <>
      {/* ─── Main scrollable content ─── */}
      <div className="page-container fab-page">
        <div className="max-width-container">
          {/* The feed has no visible title (the tab says where you are),
              but a screen reader still needs the page's h1. */}
          <h1 className="sr-only">Лента</h1>
          <AppPullToRefresh onRefresh={() => refetch()}>

          {/* Timeline Content */}
          <div className="safe-area-padding" style={{ display: 'flex', flexDirection: 'column', gap: 'var(--spacing-sm)' }}>
            <PendingInvites />
            {/* Pet at-a-glance summary */}
            {getSelectedPet && (
              <PetSummaryCard pet={getSelectedPet} dense={denseCard} stats={summaryStats} />
            )}

            {selectedPetId && overdueMedicalText && (
              <button
                type="button"
                className="feed-overdue-banner tap-feedback"
                onClick={() => navigate(`/pets/${selectedPetId}/medical-card`)}
              >
                <AlertTriangle size={16} strokeWidth={2.2} aria-hidden style={{ flexShrink: 0 }} />
                <span className="feed-overdue-banner__text">{overdueMedicalText}</span>
                <span className="feed-overdue-banner__cta">
                  Медкарта
                  <ChevronRight size={15} strokeWidth={2.2} aria-hidden />
                </span>
              </button>
            )}

            {/* Widget for upcoming doses and active medications */}
            <div className="feed-widgets">
              <PendingIntakesNotice />
              <NextDoseWidget />
            </div>

            {/* The feed's request waits for a chosen pet, so it is not loading while the list of pets is still
                arriving and there is nothing chosen yet. That is not an empty feed, and «лента пока пуста»
                said so to people whose pet was a second away. */}
            {isLoading || !petsFetched || (pets.length > 0 && !selectedPetId) ? (
              getSelectedPet ? <FeedListSkeleton /> : <DashboardSkeleton />
            ) : error ? (
              <LoadError what="ленту" onRetry={refetch} />
            ) : allItems.length === 0 ? (
              <EmptyState
                icon={Notebook}
                title="Лента пока пуста"
                description="Кормления, вес, лекарства и прививки появятся здесь, как только вы их добавите"
                // The round «+» is right there and does the same thing. The button is here anyway:
                // an empty state that only says what to do elsewhere leaves someone who does not
                // see the corner (or cannot press it) with nothing to press.
                actionLabel="Добавить запись"
                onAction={() => setActionSheetVisible(true)}
              />
            ) : (
              <>
                <div className="feed-controls">
                  <Segmented
                    label="Период ленты"
                    value={feedScope}
                    options={[
                      { value: 'today', label: 'Сегодня' },
                      { value: 'all', label: 'Вся лента' },
                    ]}
                    onChange={setFeedScope}
                  />
                  <button
                    type="button"
                    className={`feed-filter-btn tap-feedback${activeFilter !== 'all' ? ' feed-filter-btn--active' : ''}`}
                    aria-label="Фильтр записей"
                    aria-pressed={activeFilter !== 'all'}
                    onClick={() => setFilterSheetVisible(true)}
                  >
                    <ListFilter size={16} strokeWidth={2} aria-hidden />
                    <span>{activeFilter === 'all' ? 'Фильтр' : (historyConfig[activeFilter]?.displayName ?? 'Фильтр')}</span>
                  </button>
                </div>

                {activeFilter !== 'all' && (
                  <div className="feed-active-filter">
                    <span>{`Тип: ${historyConfig[activeFilter]?.displayName ?? activeFilter}`}</span>
                    <button
                      type="button"
                      className="feed-active-filter__reset touch-target"
                      onClick={() => setActiveFilter('all')}
                    >
                      Сбросить
                    </button>
                  </div>
                )}

                {visibleItems.length === 0 ? (
                  <div className="feed-filtered-empty">
                    <p className="feed-filtered-empty__text">
                      {feedScope === 'today' && activeFilter === 'all'
                        ? 'Записей за сегодня пока нет'
                        : 'По выбранному фильтру записей нет'}
                    </p>
                    <button
                      type="button"
                      className="feed-filtered-empty__action touch-target"
                      onClick={() => {
                        if (feedScope === 'today' && activeFilter === 'all') setFeedScope('all');
                        else setActiveFilter('all');
                      }}
                    >
                      {feedScope === 'today' && activeFilter === 'all' ? 'Показать всю ленту' : 'Сбросить фильтр'}
                    </button>
                  </div>
                ) : (
                  Object.entries(groupedItems).map(([dateStr, itemsForDate]) => (
                    <div key={dateStr}>
                      {/* Date separator */}
                      <h2
                        className="section-header"
                        style={{
                          marginBottom: 'var(--space-section-title)',
                        }}
                      >
                        {formatDateHeader(dateStr)}
                      </h2>

                      {/* Flat rows for the day */}
                      <div className="flat-list">
                        {itemsForDate.map((item: HealthRecord) => {
                          const type = item.record_type;
                          const config = type ? historyConfig[type] : undefined;
                          if (!type || !config) return null; // not reached: the list was filtered to what can be drawn
                          return (
                            <HistoryItem
                              key={item._id}
                              item={item}
                              config={config}
                              type={type}
                            />
                          );
                        })}
                      </div>
                    </div>
                  ))
                )}

                {hasNextPage && feedScope === 'all' && (
                  <AutoLoadMore onVisible={() => { void fetchNextPage(); }} disabled={isFetchingNextPage}>
                    <div style={{ paddingBottom: 'var(--spacing-xl)' }}>
                      <MdButton
                        block
                        variant="outlined"
                        onClick={() => { fetchNextPage(); }}
                        disabled={isFetchingNextPage}
                        loading={isFetchingNextPage}
                      >
                        {isFetchingNextPage ? 'Загружаем…' : 'Загрузить ещё'}
                      </MdButton>
                    </div>
                  </AutoLoadMore>
                )}
              </>
            )}
          </div>
          </AppPullToRefresh>

        </div>
      </div>

      {/* The round «+» is the one every list has (components/Fab): in a portal, and stepping aside on a scroll down, so that it
          does not stand over the time and the arrow of the cards it passes. A real button: a keyboard or a screen reader adds a
          record with it too. */}
      <Fab label="Добавить запись" text="Записать" onClick={() => setActionSheetVisible(true)} popup />

      {/* Add Record — quick-add grid */}
      <QuickAddSheet
        visible={actionSheetVisible}
        onClose={() => setActionSheetVisible(false)}
      />

      <HistoryFilterSheet
        visible={filterSheetVisible}
        onClose={() => setFilterSheetVisible(false)}
        options={filterOptions}
        activeId={activeFilter}
        onSelect={setActiveFilter}
      />
    </>
  );
}
