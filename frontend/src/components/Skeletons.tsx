/**
 * Skeleton placeholders for list/card loading states.
 *
 * Mimics the silhouette of HistoryItem, PetCard and MedicationCard
 * so the swap from skeleton → real card is visually seamless.
 */

export function HistoryItemSkeleton() {
  return (
    <div className="card-soft" style={{
      display: 'flex',
      alignItems: 'flex-start',
      gap: '12px',
      padding: 'var(--spacing-lg)',
    }}>
      <div className="skeleton" style={{ width: 44, height: 44, borderRadius: 'var(--radius-md)', flexShrink: 0 }} />
      <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 8 }}>
        <div className="skeleton" style={{ height: 14, width: '45%' }} />
        <div className="skeleton" style={{ height: 10, width: '30%' }} />
        <div className="skeleton" style={{ height: 12, width: '65%' }} />
      </div>
    </div>
  );
}

export function PetCardSkeleton() {
  return (
    <div className="card-soft" style={{ padding: 16, display: 'flex', alignItems: 'center', gap: 12 }}>
      <div className="skeleton" style={{ width: 96, height: 96, borderRadius: 'var(--radius-md)', flexShrink: 0 }} />
      <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 8 }}>
        <div className="skeleton" style={{ height: 18, width: '55%' }} />
        <div className="skeleton" style={{ height: 12, width: '70%' }} />
        <div className="skeleton" style={{ height: 20, width: 60, borderRadius: 'var(--radius-pill)' }} />
      </div>
    </div>
  );
}

export function MedicationCardSkeleton() {
  return (
    <div className="card-soft" style={{ padding: 'var(--spacing-lg)' }}>
      <div style={{ display: 'flex', gap: 12, alignItems: 'center', marginBottom: 12 }}>
        <div className="skeleton" style={{ width: 36, height: 36, borderRadius: 'var(--radius-md)' }} />
        <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div className="skeleton" style={{ height: 16, width: '45%' }} />
          <div className="skeleton" style={{ height: 12, width: '60%' }} />
        </div>
      </div>
      <div className="skeleton" style={{ height: 10, width: '80%', marginBottom: 8 }} />
      <div className="skeleton" style={{ height: 10, width: '65%' }} />
    </div>
  );
}

export function DashboardSkeleton() {
  return (
    // skeleton-list: same 300 ms wait as SkeletonList, so a quick load never flashes it.
    <div role="status" className="skeleton-list" style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
      <span className="sr-only">Загрузка</span>
      {/* Pet hero skeleton. 112px is the real card's photo (PetSummaryCard), so the list doesn't
          jump the moment the pet arrives. */}
      <div className="card-soft" style={{ overflow: 'hidden' }}>
        <div className="skeleton" style={{ width: '100%', height: 112, borderRadius: 0 }} />
        <div style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div className="skeleton" style={{ height: 14, width: '30%' }} />
          <div style={{ display: 'flex', gap: 8 }}>
            <div className="skeleton" style={{ flex: 1, height: 56, borderRadius: 'var(--radius-md)' }} />
            <div className="skeleton" style={{ flex: 1, height: 56, borderRadius: 'var(--radius-md)' }} />
          </div>
        </div>
      </div>
      <div className="skeleton" style={{ height: 24, width: 80, marginTop: 4 }} />
      <HistoryItemSkeleton />
      <HistoryItemSkeleton />
      <HistoryItemSkeleton />
    </div>
  );
}

/** Placeholder for feed entries when the PetSummaryCard above is already mounted. */
export function FeedListSkeleton() {
  return (
    <div role="status" className="skeleton-list" style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
      <span className="sr-only">Загрузка</span>
      <div className="skeleton" style={{ height: 24, width: 80, marginTop: 4 }} />
      <HistoryItemSkeleton />
      <HistoryItemSkeleton />
      <HistoryItemSkeleton />
    </div>
  );
}

/**
 * Stack of N skeletons with the same spacing the real list will use,
 * so the swap from skeleton → real items is visually seamless.
 */
interface SkeletonListProps {
  /** Number of skeletons to render. */
  count?: number;
  /** Gap between skeletons in px — match your real list's gap. */
  gap?: number;
  /** Top padding — set this to match where the real list starts. */
  topPadding?: number;
  /** Which skeleton to repeat. Defaults to HistoryItemSkeleton. */
  render?: (index: number) => React.ReactNode;
  /** Without the page's side gutter, for a list that already sits inside a padded block. */
  flush?: boolean;
}

import * as React from 'react';

export function SkeletonList({
  count = 4,
  gap = 12,
  topPadding = 0,
  render = () => <HistoryItemSkeleton />,
  flush = false,
}: SkeletonListProps) {
  return (
    <div
      // skeleton-list: hidden for the first 300 ms (globals.css), so a
      // quick load never flashes it.
      className={flush ? 'skeleton-list' : 'safe-area-padding skeleton-list'}
      role="status"
      style={{
        marginTop: 'var(--spacing-sm)',
        display: 'flex',
        flexDirection: 'column',
        gap,
        paddingTop: topPadding || undefined,
      }}
    >
      <span className="sr-only">Загрузка</span>
      {Array.from({ length: count }).map((_, i) => (
        <div key={i} aria-hidden>{render(i)}</div>
      ))}
    </div>
  );
}

/**
 * A medical card while it loads: the bar where its title goes (the same row as the real title),
 * then the passport of the pet and the blocks of the document — the shape that is coming, in the
 * sheets it comes in, so the page does not jump when the card arrives.
 */
export function MedicalCardSkeleton({ lines = 5 }: { lines?: number }) {
  return (
    <div role="status" className="skeleton-list" style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
      <span className="sr-only">Загрузка</span>
      <div className="screen-head" aria-hidden>
        <div className="skeleton" style={{ height: 24, width: '55%' }} />
      </div>
      {/* The passport: facts only, no portrait (the photo belongs to the feed). */}
      <div className="card-soft" style={{ display: 'flex', flexDirection: 'column', gap: 8, padding: 'var(--spacing-md)' }} aria-hidden>
        <div className="skeleton" style={{ height: 16, width: '50%' }} />
        <div className="skeleton" style={{ height: 12, width: '80%' }} />
        <div className="skeleton" style={{ height: 12, width: '35%' }} />
      </div>
      {/* The blocks: a heading and the sheet under it, as in the document itself. */}
      {Array.from({ length: lines }).map((_, i) => (
        <div key={i} aria-hidden>
          <div className="skeleton" style={{ height: 20, width: '45%', marginBottom: 8 }} />
          <div className="card-soft" style={{ padding: 'var(--spacing-md)', display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div className="skeleton" style={{ height: 12, width: `${92 - ((i * 17) % 30)}%` }} />
            <div className="skeleton" style={{ height: 12, width: `${64 - ((i * 11) % 24)}%` }} />
          </div>
        </div>
      ))}
    </div>
  );
}
