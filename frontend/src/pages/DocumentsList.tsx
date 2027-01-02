import { useEffect, useMemo, useRef, useState } from 'react';
import { markSeen, wasSeen } from '../utils/seenImages';
import { createPortal } from 'react-dom';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { MdDialog, MdImageViewer, MdSearchBar } from '../components/md';
import { FileText, Pencil, Trash2, X } from 'lucide-react';

/**
 * The badge of a document: its picture when there is one, its kind when there is not.
 *
 * A photograph is known by its picture, so the row shows the server's small version of it. A file whose scan
 * was never made, and an image whose bytes are gone, left a pale empty square the size of a photo: a hole in
 * the row that says nothing. The kind of file stands in that square instead, in the same colours the row
 * uses when there is no picture at all.
 */
function DocThumb({ url, label, bg, fg }: { url: string | null; label: string; bg: string; fg: string }) {
    const [broken, setBroken] = useState(false);
    if (!url || broken) {
        return (
            <div
                aria-hidden
                className="docs__thumb docs__thumb--kind"
                style={{ background: bg, color: fg }}
            >
                {label}
            </div>
        );
    }
    return (
        <img
            src={url}
            alt=""
            aria-hidden
            loading={wasSeen(url) ? 'eager' : 'lazy'}
            onLoad={() => markSeen(url)}
            onError={() => setBroken(true)}
            decoding="async"
            className="docs__thumb"
        />
    );
}

import { AppPullToRefresh } from '../components/AppPullToRefresh';
import { usePet } from '../hooks/usePet';
import { useAuth } from '../hooks/useAuth';
import { hapticFeedback } from '../utils/haptic';
import { parseRecordDate, pluralRu } from '../utils/relativeTime';
import { formatFileSize } from '../utils/fileSize';
import { showToast } from '../utils/toast';
import { getApiErrorMessage } from '../utils/apiError';
import { httpStatus } from '../services/api';
import {
  documentsListQuery,
  documentsService,
  documentDeleteText,
  documentLocalStamp,
  formatDocumentAdded,
  isCoveredByMedicalCard,
  isInMedicalCard,
  DOCUMENT_CATEGORY_LABELS,
  type DocumentCategory,
  type PetDocument,
} from '../services/documents.service';
import { SwipeableRow } from '../components/SwipeableRow';
import { EmptyState } from '../components/EmptyState';
import { deleteWithUndo, useHiddenRecords } from '../utils/deferredDelete';
import { NoPetState } from '../components/NoPetState';
import { matchesDocumentQuery } from '../utils/documentSearch';
import { formatDate } from '../utils/medicalCardFormat';
import './DocumentsList.css';
import { LoadError } from '../components/LoadError';
import { DocumentFab, DocumentSheet } from '../components/DocumentSheet';
import { AttachToRecordSheet } from '../components/AttachToRecordSheet';
import { UserAvatar } from '../components/UserAvatar';
import { memberDisplayName } from '../utils/memberDisplay';
import { SkeletonList, MedicationCardSkeleton } from '../components/Skeletons';
import { loadDocumentForm } from '../utils/routePrefetch';

/**
 * Category display order — the insertion order of DOCUMENT_CATEGORY_LABELS,
 * so adding a category there is enough; nothing here needs to stay in sync
 * by hand.
 */
const CATEGORY_ORDER = Object.keys(DOCUMENT_CATEGORY_LABELS) as DocumentCategory[];

/** The list while the server has not answered: one array for every render, so the memos below keep their result. */
const NO_DOCUMENTS: PetDocument[] = [];

/** The line under the list when the server holds more documents than the list shows: the newest N of M. */
function shownDocumentsNote(shown: number, total: number): string | null {
  return total > shown ? `Показаны первые ${shown} документов из ${total}` : null;
}

/**
 * One badge per format this app accepts (see ALLOWED_CONTENT_TYPES in
 * web/documents.py) — always a short text label, never an actual image
 * preview: a cropped 40×40 thumbnail of a real photo (especially a
 * mostly-white infographic or a scanned document) reads as an
 * unrecognisable blur. Every format gets its own colour so the list
 * reads at a glance, uniformly — no format singled out as "the icon
 * one" while the rest get text.
 */
const FORMAT_BADGES: Record<string, { label: string; bg: string; fg: string }> = {
  jpeg: { label: 'JPG', bg: 'var(--md-sys-color-surface-container)', fg: 'var(--app-text-secondary)' },
  png: { label: 'PNG', bg: 'var(--md-sys-color-surface-container)', fg: 'var(--app-text-secondary)' },
  webp: { label: 'WEBP', bg: 'var(--md-sys-color-surface-container)', fg: 'var(--app-text-secondary)' },
  heic: { label: 'HEIC', bg: 'var(--md-sys-color-surface-container)', fg: 'var(--app-text-secondary)' },
  heif: { label: 'HEIF', bg: 'var(--md-sys-color-surface-container)', fg: 'var(--app-text-secondary)' },
  pdf: { label: 'PDF', bg: 'var(--md-sys-color-surface-container)', fg: 'var(--app-text-secondary)' },
};
const DEFAULT_FORMAT_BADGE = { label: 'FILE', bg: 'var(--md-sys-color-surface-container)', fg: 'var(--app-text-secondary)' };

/** Scans read as film: the page's own text and ground swapped, so the
 *  chip is dark on a light theme and light on a dark one. The label is
 *  the archive's extension (".tar.gz" and ".tgz" share a content type). */
const SCAN_BADGE_COLORS = { bg: 'var(--app-text-color)', fg: 'var(--app-page-background)' };

function scanBadgeLabel(filename: string): string {
  const lower = filename.toLowerCase();
  if (lower.endsWith('.tar.gz') || lower.endsWith('.tgz')) return 'TGZ';
  if (lower.endsWith('.dcm')) return 'DCM';
  return lower.split('.').pop()?.toUpperCase().slice(0, 4) || 'ZIP';
}

function formatBadge(doc: PetDocument) {
  if (doc.scan) return { ...SCAN_BADGE_COLORS, label: scanBadgeLabel(doc.original_filename) };
  const subtype = doc.content_type.split('/')[1]?.toLowerCase() ?? '';
  return FORMAT_BADGES[subtype] ?? { ...DEFAULT_FORMAT_BADGE, label: subtype ? subtype.toUpperCase().slice(0, 4) : 'FILE' };
}

/** How many days out "expiring soon" starts — matches the backend's own
 *  DOCUMENT_EXPIRY_REMINDER_DAYS_BEFORE in send_medication_reminders.py,
 *  so the badge that turns orange here is the same window that triggers
 *  a push notification, not two independently-tuned thresholds. */
const EXPIRY_WARNING_DAYS = 14;

function describeExpiry(expiresAt: string): { text: string; color: string; bg: string } | null {
  const expiryDate = parseRecordDate(expiresAt);
  if (!expiryDate) return null;

  const today = new Date();
  const startOfToday = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  const startOfExpiry = new Date(expiryDate.getFullYear(), expiryDate.getMonth(), expiryDate.getDate());
  const daysUntil = Math.round((startOfExpiry.getTime() - startOfToday.getTime()) / 86_400_000);
  const formatted = expiryDate.toLocaleDateString('ru-RU');

  if (daysUntil < 0) {
    return { text: `Истёк ${formatted}`, color: 'var(--app-danger-text)', bg: 'var(--app-danger-soft)' };
  }
  if (daysUntil <= EXPIRY_WARNING_DAYS) {
    return { text: `Истекает ${formatted}`, color: 'var(--app-warning-text)', bg: 'var(--app-warning-soft)' };
  }
  // Secondary, not tertiary: tertiary on the soft copper tint was 4.4:1.
  return { text: `До ${formatted}`, color: 'var(--app-text-secondary)', bg: 'var(--app-accent-soft)' };
}

export function DocumentsList() {
  const { selectedPetId, getSelectedPet, pets, isFetched: petsFetched, isError: petsError, refetchPets } = usePet();
  const { username: currentUsername } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const [searchQuery, setSearchQuery] = useState('');
  const [activeCategory, setActiveCategory] = useState<'all' | DocumentCategory>('all');
  const [addOpen, setAddOpen] = useState(false);
  const [deleteDialog, setDeleteDialog] = useState<{ visible: boolean; document: PetDocument | null }>({
    visible: false,
    document: null,
  });
  const [imageViewer, setImageViewer] = useState<{ visible: boolean; image: string | null; id: string | null }>({
    visible: false,
    image: null,
    id: null,
  });
  // The document being attached to a record: the sheet of the pet's records is open for it.
  const [attachTo, setAttachTo] = useState<PetDocument | null>(null);
  // Non-image documents (PDFs) open in an in-app viewer rather than a new
  // tab or a same-tab navigation — window.open is unreliable here (a popup
  // blocker can silently swallow it, and installed as a PWA there is often
  // no browser chrome to open a tab in at all), and navigating away loses
  // the whole SPA. An <iframe> keeps the user on this screen and works
  // everywhere a browser can render a PDF at all.
  const [fileViewer, setFileViewer] = useState<{ visible: boolean; url: string | null; title: string; id: string | null }>({
    visible: false,
    url: null,
    title: '',
    id: null,
  });

  // Esc closes whichever viewer is open. Needed most for the image
  // viewer: it has no close button of its own and normally relies on
  // tapping the image to dismiss — which does nothing when the "image"
  // is a format the browser can't decode (HEIC, most places outside
  // Safari) and never actually renders, leaving no tap target at all.
  useEffect(() => {
    if (!imageViewer.visible && !fileViewer.visible) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      setImageViewer((prev) => (prev.visible ? { ...prev, visible: false } : prev));
      setFileViewer((prev) => (prev.visible ? { ...prev, visible: false } : prev));
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [imageViewer.visible, fileViewer.visible]);

  const {
    data: list,
    isLoading,
    isError,
    refetch,
  } = useQuery({
    ...documentsListQuery(selectedPetId ?? ''),
    enabled: !!selectedPetId,
  });
  // The list asks the server for its first page only; the total says how many documents there are in all.
  const documents = list?.documents ?? NO_DOCUMENTS;
  const shownNote = shownDocumentsNote(documents.length, list?.total ?? 0);

  // A document deleted a moment ago, «Отменить» still on offer, is left out of the list.
  const hiddenDocuments = useHiddenRecords();
  const searchedDocuments = useMemo(() => {
    const shown = documents.filter((doc) => !hiddenDocuments.has(doc._id));
    return shown.filter((doc) => matchesDocumentQuery(doc, searchQuery));
  }, [documents, searchQuery, hiddenDocuments]);

  const presentCategories = useMemo(() => {
    const seen = new Set<DocumentCategory>();
    for (const doc of documents) {
      if (hiddenDocuments.has(doc._id)) continue;
      seen.add(doc.category in DOCUMENT_CATEGORY_LABELS ? doc.category : 'other');
    }
    return CATEGORY_ORDER.filter((category) => seen.has(category));
  }, [documents, hiddenDocuments]);

  const effectiveCategory: 'all' | DocumentCategory =
    activeCategory !== 'all' && presentCategories.includes(activeCategory) ? activeCategory : 'all';

  // The day a file belongs to: explicit document_date, else the linked visit/shot date, else the day it was added. Newest first.
  const documentDay = (doc: PetDocument) =>
    doc.document_date || doc.medical_records?.[0]?.date || documentLocalStamp(doc).slice(0, 10);

  // Sections replace the old category filter — with the handful of
  // documents a pet typically has, always showing every category beats
  // hiding them behind a filter sheet the user has to open first.
  // Categories with no matching documents (right now, or under the
  // current search) are skipped rather than shown as empty sections.
  const groupedDocuments = useMemo(() => {
    const byCategory = new Map<DocumentCategory, PetDocument[]>();
    for (const doc of [...searchedDocuments].sort((a, b) => documentDay(b).localeCompare(documentDay(a)))) {
      // A file of a kind this screen does not draw (an old record) is under «Другое», not nowhere.
      const category: DocumentCategory = doc.category in DOCUMENT_CATEGORY_LABELS ? doc.category : 'other';
      if (effectiveCategory !== 'all' && category !== effectiveCategory) continue;
      const list = byCategory.get(category);
      if (list) list.push(doc);
      else byCategory.set(category, [doc]);
    }
    return CATEGORY_ORDER
      .map((category) => [category, byCategory.get(category) ?? []] as const)
      .filter(([, docs]) => docs.length > 0);
  }, [searchedDocuments, effectiveCategory]);

  // The file is not wiped at the tap: the card goes at once and «Отменить» waits a few seconds (as for a record); the server
  // is asked when that time is up, and a failure says so and brings the card back.
  const removeDocument = (doc: PetDocument) =>
    deleteWithUndo({
      id: doc._id,
      path: `/documents/${doc._id}`,
      message: 'Документ удалён',
      onDeleted: () =>
        Promise.all([
          queryClient.invalidateQueries({ queryKey: ['documents', selectedPetId] }),
          queryClient.invalidateQueries({ queryKey: ['medical-card'] }),
        ]),
    });

  const handleDelete = (doc: PetDocument) => {
    hapticFeedback('light');
    setDeleteDialog({ visible: true, document: doc });
  };

  // A double tap shouldn't start the same 500 MB download twice.
  const fetchingDownload = useRef(false);

  // A record of the medical card points at its file with ?open=<id>: it opens here once the list is in.
  const [searchParams, setSearchParams] = useSearchParams();
  const openId = searchParams.get('open');
  const handleOpen = (doc: PetDocument) => {
    hapticFeedback('light');
    if (doc.scan) {
      if (fetchingDownload.current) return;
      fetchingDownload.current = true;
      // An archive has nothing to preview. The link is fetched first, so
      // a failure is a toast here rather than an error page in place of
      // the app; the link itself downloads (sent as an attachment), so
      // following it leaves the app where it is.
      documentsService
        .getDownloadUrl(doc._id)
        .then((link) => {
          window.location.assign(link);
          showToast.info('Скачивание началось');
        })
        .catch((err: unknown) => {
          showToast.failure(getApiErrorMessage(err, 'Не удалось скачать архив'));
          // Deleted meanwhile, or no longer shared: drop the stale card.
          if ([403, 404].includes(httpStatus(err) ?? 0)) {
            queryClient.invalidateQueries({ queryKey: ['documents', selectedPetId] });
          }
        })
        .finally(() => {
          fetchingDownload.current = false;
        });
      return;
    }
    const url = documentsService.getFileUrl(doc._id);
    // Images are stored as WebP, which every browser draws. A HEIC that reached storage as itself
    // (Pillow could not open it) is the exception: only Safari draws it, and a viewer waiting for
    // an image that never renders has nothing to show. It opens like a PDF instead: the file's name
    // and a way to open it in the browser.
    const undrawable = /^image\/hei[cf]$/i.test(doc.content_type);
    if (doc.content_type.startsWith('image/') && !undrawable) {
      setImageViewer({ visible: true, image: url, id: doc._id });
    } else {
      setFileViewer({ visible: true, url, title: doc.title, id: doc._id });
    }
  };

  useEffect(() => {
    if (!openId) return;
    const doc = documents.find((d) => d._id === openId);
    if (!doc) return;
    setSearchParams((params) => {
      params.delete('open');
      return params;
    }, { replace: true });
    handleOpen(doc);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openId, documents]);

  if (!selectedPetId) {
    if (petsError) {
      return (
        <div className="page-container">
          <div className="max-width-container safe-area-padding">
            <LoadError what="документы" onRetry={refetchPets} />
          </div>
        </div>
      );
    }
    if (!petsFetched || pets.length > 0) {
      return (
        <div className="page-container fab-page">
          <div className="max-width-container">
            <div
              className="safe-area-padding"
              style={{
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'flex-start',
                marginBottom: 'var(--space-screen-head)',
              }}
            >
              <div className="screen-head">
                <h1 className="screen-title screen-title--display display-headline">
                  Документы
                </h1>
              </div>
            </div>
            <SkeletonList count={3} render={() => <MedicationCardSkeleton />} />
          </div>
        </div>
      );
    }
    return <NoPetState what="Документы" />;
  }

  return (
    <div className="page-container fab-page">
      <div className="max-width-container">
        <div
          className="safe-area-padding"
          style={{
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'flex-start',
            marginBottom: 'var(--space-screen-head)',
          }}
        >
          <div className="screen-head">
            <h1 className="screen-title screen-title--display display-headline">
              Документы
            </h1>
          </div>
        </div>

        {(documents.length > 0 || Boolean(searchQuery)) && (
          <div className="safe-area-padding" style={{ marginBottom: presentCategories.length >= 2 && !isLoading && documents.length > 0 ? 'var(--spacing-sm)' : 'var(--space-section)' }}>
            <MdSearchBar
              placeholder="Название, запись, клиника"
              value={searchQuery}
              onChange={setSearchQuery}
              onClear={() => setSearchQuery('')}
            />
          </div>
        )}

        {presentCategories.length >= 2 && !isLoading && documents.length > 0 && (
          <div className="safe-area-padding docs__cats" role="group" aria-label="Категории документов">
            <button
              type="button"
              className={`docs__cat-chip tap-feedback${effectiveCategory === 'all' ? ' docs__cat-chip--active' : ''}`}
              aria-pressed={effectiveCategory === 'all'}
              onClick={() => setActiveCategory('all')}
            >
              Все
            </button>
            {presentCategories.map((category) => (
              <button
                key={category}
                type="button"
                className={`docs__cat-chip tap-feedback${effectiveCategory === category ? ' docs__cat-chip--active' : ''}`}
                aria-pressed={effectiveCategory === category}
                onClick={() => setActiveCategory(category)}
              >
                {DOCUMENT_CATEGORY_LABELS[category]}
              </button>
            ))}
          </div>
        )}

        {isLoading ? (
          <SkeletonList count={3} render={() => <MedicationCardSkeleton />} />
        ) : isError && documents.length === 0 ? (
          <LoadError what="документы" onRetry={refetch} />
        ) : documents.length === 0 ? (
          <EmptyState
            icon={FileText}
            title="Здесь будут документы питомца"
            description="Справки о прививках, анализы, снимки МРТ и КТ, страховка в одном месте"
            actionLabel="Добавить документ"
            onAction={() => setAddOpen(true)}
          />
        ) : searchedDocuments.length === 0 ? (
          <EmptyState
            icon={FileText}
            title="Ничего не нашлось"
            description="Попробуйте изменить запрос"
          />
        ) : (
          <AppPullToRefresh onRefresh={() => refetch()}>
            <div
              className="safe-area-padding"
              style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-section)' }}
            >
              {groupedDocuments.map(([category, docs]) => (
                <div key={category}>
                  <h2 className="section-header pattern-plate" style={{ marginBottom: 'var(--space-section-title)' }}>
                    {DOCUMENT_CATEGORY_LABELS[category]}
                  </h2>
                  <div className="flat-list">
                    {docs.map((doc) => {
                      // Preview reflects the file's actual format — the
                      // category already reads from the section header above.
                      const badge = formatBadge(doc);
                      const inCard = isInMedicalCard(doc);
                      // The record's own reminder speaks for the document only when the record has a repeat date.
                      const covered = doc.expires_at ? isCoveredByMedicalCard(doc) : false;
                      const expiry = doc.expires_at && !covered ? describeExpiry(doc.expires_at) : null;
                      // The badge is hidden when the record itself reminds (a second, possibly stale, verdict is
                      // worse), but the date is still the document's: it says so in words, so a file that has
                      // run out does not look current.
                      const coveredExpiry = covered && doc.expires_at ? formatDate(doc.expires_at) : null;
                      return (
                        <SwipeableRow
                          key={doc._id}
                          itemLabel={doc.title}
                          openAction={{ label: doc.scan ? 'Скачать' : 'Открыть', onTrigger: () => handleOpen(doc) }}
                          extraActions={[
                            ...((doc.medical_records ?? []).length > 0 && selectedPetId
                              ? [{
                                  label: 'Открыть запись',
                                  onTrigger: () => navigate(`/pets/${selectedPetId}/medical-records/${doc.medical_records![0].id}`, { state: { fromLabel: 'Документы', fromTab: 'documents' } }),
                                }]
                              : []),
                            {
                              label: 'Поделиться',
                              onTrigger: () => {
                                const shareTarget = doc.scan ? null : documentsService.getFileUrl(doc._id);
                                if (shareTarget && typeof navigator.share === 'function') {
                                  void navigator.share({ title: doc.title, url: new URL(shareTarget, window.location.origin).toString() }).catch(() => undefined);
                                } else {
                                  handleOpen(doc);
                                }
                              },
                            },
                            { label: 'Прикрепить к записи', onTrigger: () => setAttachTo(doc) },
                          ]}
                          // Tap opens the file here, so edit and delete sit
                          // behind a visible button as well as the swipe.
                          menuVisible
                          leftAction={{
                            icon: <Pencil size={20} strokeWidth={2.4} />,
                            label: 'Изменить',
                            color: 'var(--app-accent)',
                            onTrigger: () => navigate(`/documents/${doc._id}/edit`),
                          }}
                          rightAction={{
                            icon: <Trash2 size={20} strokeWidth={2.4} />,
                            label: 'Удалить',
                            color: 'var(--app-danger-color)',
                            onTrigger: () => handleDelete(doc),
                          }}
                        >
                          <div
                            role="button"
                            tabIndex={0}
                            aria-label={`${doc.title}, ${doc.scan ? 'скачать документ' : 'открыть документ'}`}
                            className="card-soft card-soft--interactive"
                            style={{ padding: 0, cursor: 'pointer' }}
                            onClick={() => handleOpen(doc)}
                            onKeyDown={(e) => {
                              if (e.target !== e.currentTarget) return;
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault();
                                handleOpen(doc);
                              }
                            }}
                          >
                            <div
                              style={{ padding: 'var(--space-row-y) 40px var(--space-row-y) 0', display: 'flex', gap: 'var(--spacing-md)' }}
                              onPointerEnter={() => void loadDocumentForm().catch(() => undefined)}
                              onPointerDown={() => void loadDocumentForm().catch(() => undefined)}
                            >
                              {doc.content_type.startsWith('image/') && !doc.scan ? (
                                // A photo is known by its picture: the server's own small version (cached, WebP), not the 10 MB original.
                                <DocThumb
                                  url={`${documentsService.getFileUrl(doc._id)}?w=128&h=128`}
                                  label={badge.label}
                                  bg={badge.bg}
                                  fg={badge.fg}
                                />
                              ) : (
                                <div
                                  aria-hidden
                                  style={{
                                    width: 36,
                                    height: 36,
                                    borderRadius: 'var(--radius-md)',
                                    background: badge.bg,
                                    color: badge.fg,
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'center',
                                    flexShrink: 0,
                                    fontSize: 'var(--text-xs)',
                                    fontWeight: 600,
                                    letterSpacing: '0.02em',
                                  }}
                                >
                                  {badge.label}
                                </div>
                              )}
                              <div style={{ minWidth: 0, flex: 1 }}>
                                <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--spacing-sm)', flexWrap: 'wrap' }}>
                                  <h3 style={{ margin: 0, fontSize: 'var(--text-md)', lineHeight: 1.3, fontWeight: 500 }}>{doc.title}</h3>
                                  {expiry && (
                                    <span
                                      style={{
                                        fontSize: 'var(--text-xs)',
                                        fontWeight: 500,
                                        color: expiry.color,
                                        background: 'transparent',
                                        padding: 0,
                                        borderRadius: 0,
                                        whiteSpace: 'nowrap',
                                      }}
                                    >
                                      {expiry.text}
                                    </span>
                                  )}
                                </div>
                                {coveredExpiry && (
                                  <div style={{ marginTop: '4px', fontSize: 'var(--text-xs)', color: 'var(--app-text-secondary)' }}>
                                    Действует до {coveredExpiry}. Напомнит запись из медкарты
                                  </div>
                                )}
                                <p
                                  style={{
                                    margin: '4px 0 0',
                                    display: 'flex',
                                    flexWrap: 'wrap',
                                    columnGap: 'var(--spacing-md)',
                                    fontSize: 'var(--text-xs)',
                                    color: 'var(--app-text-tertiary)',
                                    fontVariantNumeric: 'tabular-nums',
                                  }}
                                >
                                  {doc.document_date && <span>От {formatDate(doc.document_date)}</span>}
                                  <span>Добавлен {formatDocumentAdded(documentLocalStamp(doc))}</span>
                                  {doc.file_size > 0 && <span>{formatFileSize(doc.file_size)}</span>}
                                </p>
                                {(((doc.medical_records ?? []).length > 0 && selectedPetId) || (doc.category === 'vaccination' && !inCard && selectedPetId)) && (
                                  <div className="docs__card-actions">
                                    {(doc.medical_records ?? []).length > 0 && selectedPetId && (() => {
                                      // Where the file came from: the record that holds it, one tap to it. The newest is named; the rest are counted.
                                      const [first, ...rest] = doc.medical_records ?? [];
                                      return (
                                        <button
                                          type="button"
                                          className="docs__source"
                                          onClick={(e) => {
                                            e.stopPropagation();
                                            navigate(`/pets/${selectedPetId}/medical-records/${first.id}`, { state: { fromLabel: 'Документы', fromTab: 'documents' } });
                                          }}
                                        >
                                          Из записи: {first.title}
                                          {first.date && <span style={{ whiteSpace: 'nowrap' }}>{`, ${formatDate(first.date)}`}</span>}
                                          {/* The rest in words: «и ещё 2» read as a leftover count, «и ещё 2 записи»
                                              as how many records hold this file. */}
                                          {rest.length > 0 && ` и ещё ${rest.length} ${pluralRu(rest.length, 'запись', 'записи', 'записей')}`}
                                        </button>
                                      );
                                    })()}
                                    {doc.category === 'vaccination' && !inCard && selectedPetId && (
                                      <>
                                        <button
                                          type="button"
                                          className="docs__action-link"
                                          onClick={(e) => {
                                            e.stopPropagation();
                                            navigate(`/pets/${selectedPetId}/medical-records/new?kind=vaccination&doc=${doc._id}`, { state: { fromLabel: 'Документы', fromTab: 'documents' } });
                                          }}
                                        >
                                          Оформить как запись
                                        </button>
                                        <button
                                          type="button"
                                          className="docs__action-link"
                                          onClick={(e) => {
                                            e.stopPropagation();
                                            setAttachTo(doc);
                                          }}
                                        >
                                          Прикрепить к записи
                                        </button>
                                      </>
                                    )}
                                  </div>
                                )}
                                {doc.username && doc.username !== currentUsername && (
                                  <button
                                    type="button"
                                    className="touch-target"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      navigate(`/users/${doc.username}`, { state: { fromLabel: 'Документы', fromTab: 'documents' } });
                                    }}
                                    style={{
                                      display: 'inline-flex',
                                      alignItems: 'center',
                                      gap: 'var(--spacing-sm)',
                                      minHeight: 'var(--touch-min)',
                                      margin: '-6px 0',
                                      background: 'none',
                                      border: 'none',
                                      padding: 0,
                                      cursor: 'pointer',
                                      font: 'inherit',
                                      fontSize: 'var(--text-xs)',
                                      color: 'var(--app-text-tertiary)',
                                    }}
                                  >
                                    <UserAvatar username={doc.username} fullName={memberDisplayName(doc.username, getSelectedPet?.member_names)} size={16} />
                                    Автор: {memberDisplayName(doc.username, getSelectedPet?.member_names)}
                                  </button>
                                )}
                              </div>
                            </div>
                          </div>
                        </SwipeableRow>
                      );
                    })}
                  </div>
                </div>
              ))}
              {shownNote && <p className="docs__more">{shownNote}</p>}
            </div>
          </AppPullToRefresh>
        )}
      </div>

      <MdImageViewer
        image={imageViewer.image || ''}
        visible={imageViewer.visible}
        onClose={() => setImageViewer((prev) => ({ ...prev, visible: false }))}
        afterClose={() => setImageViewer({ visible: false, image: null, id: null })}
        topLeft={
          imageViewer.id ? (
            <button
              type="button"
              onClick={() => {
                hapticFeedback('light');
                const docId = imageViewer.id;
                setImageViewer({ visible: false, image: null, id: null });
                navigate(`/documents/${docId}/edit`);
              }}
              className="touch-target"
              style={{
                background: 'var(--app-scrim)',
                color: 'var(--app-text-on-dark)',
                border: 'none',
                borderRadius: 'var(--radius-pill)',
                minHeight: 36,
                padding: '0 var(--spacing-md)',
                display: 'flex',
                alignItems: 'center',
                gap: 'var(--spacing-sm)',
                fontFamily: 'inherit',
                fontSize: 'var(--text-sm)',
                fontWeight: 500,
                cursor: 'pointer',
              }}
            >
              <Pencil size={16} strokeWidth={2.4} aria-hidden />
              Изменить
            </button>
          ) : undefined
        }
      />

      {fileViewer.visible && createPortal(
        <div
          className="app-modal"
          role="dialog"
          aria-modal="true"
          aria-label={fileViewer.title}
          style={{
            position: 'fixed',
            inset: 0,
            // The page content sits inside RouteTransition, whose slide
            // animation transforms it — that opens a new stacking
            // context while it runs, so a z-index here would
            // only ever compete within it and never actually beat the
            // Navbar's fixed z-index:1000 sitting outside it. Portalling
            // to <body> escapes that context entirely, same as antd-mobile's
            // own ImageViewer/Dialog/Popup already do for this exact reason.
            zIndex: 1001,
            background: 'var(--app-page-background)',
            display: 'flex',
            flexDirection: 'column',
          }}
        >
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 'var(--spacing-md)',
              padding: 'var(--spacing-md) var(--spacing-lg)',
              paddingTop: 'calc(env(safe-area-inset-top) + var(--spacing-md))',
              flexShrink: 0,
            }}
          >
            <h3
              style={{
                margin: 0,
                fontSize: 'var(--text-md)',
                fontWeight: 500,
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
            >
              {fileViewer.title}
            </h3>
            <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--spacing-sm)', flexShrink: 0 }}>
            {fileViewer.id && (
              <button
                type="button"
                onClick={() => {
                  hapticFeedback('light');
                  const docId = fileViewer.id;
                  setFileViewer({ visible: false, url: null, title: '', id: null });
                  navigate(`/documents/${docId}/edit`);
                }}
                className="touch-target"
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 'var(--spacing-sm)',
                  padding: '6px 12px',
                  border: 'none',
                  borderRadius: 'var(--radius-pill)',
                  background: 'var(--app-accent-soft)',
                  color: 'var(--app-accent-deep)',
                  fontFamily: 'inherit',
                  fontSize: 'var(--text-sm)',
                  fontWeight: 500,
                  cursor: 'pointer',
                }}
              >
                <Pencil size={16} strokeWidth={2.4} aria-hidden />
                Изменить
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                hapticFeedback('light');
                setFileViewer({ visible: false, url: null, title: '', id: null });
              }}
              className="touch-target"
              aria-label="Закрыть"
              style={{
                background: 'var(--app-accent-soft)',
                color: 'var(--app-text-color)',
                border: 'none',
                borderRadius: 'var(--radius-round)',
                width: 32,
                height: 32,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: 'pointer',
                flexShrink: 0,
              }}
            >
              <X size={18} strokeWidth={2.4} />
            </button>
            </div>
          </div>
          {fileViewer.url && (
            <iframe
              src={fileViewer.url.includes('#') ? fileViewer.url : `${fileViewer.url}#view=FitH`}
              title={fileViewer.title}
              style={{ flex: 1, width: '100%', border: 'none' }}
            />
          )}
          {fileViewer.url && (
            // Not every mobile browser draws a PDF inside a frame (Chrome on
            // Android shows an empty one): the file itself is one tap away.
            <a
              href={fileViewer.url}
              target="_blank"
              rel="noopener noreferrer"
              className="touch-target"
              style={{
                flexShrink: 0,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                padding: 'var(--spacing-md) var(--spacing-lg)',
                paddingBottom: 'calc(env(safe-area-inset-bottom) + var(--spacing-md))',
                color: 'var(--app-accent-deep)',
                fontSize: 'var(--text-sm)',
                fontWeight: 500,
                textDecoration: 'none',
              }}
            >
              Не видно файл? Открыть в браузере
            </a>
          )}
        </div>,
        document.body,
      )}

      {/* The same round «+» as the feed's and the card's, at the bottom under the thumb. Hidden when empty so there is one primary CTA. */}
      {documents.length > 0 && <DocumentFab onOpen={() => setAddOpen(true)} />}
      <DocumentSheet visible={addOpen} onClose={() => setAddOpen(false)} />
      {selectedPetId && attachTo && (
        <AttachToRecordSheet visible petId={selectedPetId} documentId={attachTo._id} onClose={() => setAttachTo(null)} />
      )}

      <MdDialog
        visible={deleteDialog.visible}
        title="Удалить документ?"
        aria-label="Удалить документ?"
        content={deleteDialog.document && <span>{documentDeleteText(deleteDialog.document)}</span>}
        onClose={() => setDeleteDialog((prev) => ({ ...prev, visible: false }))}
        afterClose={() => setDeleteDialog({ visible: false, document: null })}
        actions={[
          {
            key: 'delete',
            text: 'Удалить',
            danger: true,
            onClick: () => {
              if (deleteDialog.document) removeDocument(deleteDialog.document);
              setDeleteDialog((prev) => ({ ...prev, visible: false }));
            },
          },
          {
            key: 'cancel',
            text: 'Отмена',
            onClick: () => setDeleteDialog((prev) => ({ ...prev, visible: false })),
          },
        ]}
      />
    </div>
  );
}
