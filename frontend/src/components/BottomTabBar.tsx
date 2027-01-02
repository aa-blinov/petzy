import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useLocation } from 'react-router-dom';
import { BookOpen, FileHeart, FileText, Pill, SlidersHorizontal } from 'lucide-react';
import { usePet } from '../hooks/usePet';
import { useSession } from '../hooks/useSession';
import { isSigningOut } from '../services/api';
import { medicalCardService } from '../services/medicalCard.service';
import { activeTabForPath, type TabKey } from '../utils/navigation';
import { isPublicPage } from '../utils/publicPages';
import { prefetchRoute } from '../utils/routePrefetch';
import { scrollToTop } from '../utils/scroll';

const tabs: { key: TabKey; to: string; title: string; Icon: typeof BookOpen }[] = [
  { key: 'feed', to: '/', title: 'Лента', Icon: BookOpen },
  { key: 'medications', to: '/medications', title: 'Лекарства', Icon: Pill },
  { key: 'medical', to: '', title: 'Медкарта', Icon: FileHeart },
  { key: 'documents', to: '/documents', title: 'Документы', Icon: FileText },
  { key: 'settings', to: '/settings', title: 'Настройки', Icon: SlidersHorizontal },
];

/**
 * Real links in a <nav>. antd-mobile's TabBar rendered each tab as a
 * bare div with an onClick: unreachable by Tab, silent to a screen
 * reader, and the current tab was marked by colour alone. A link gives
 * Enter/Space and a link role; aria-current="page" is set on the current tab.
 */
export function BottomTabBar() {
  const { pathname, state } = useLocation();
  const fromTab = (state as { fromTab?: TabKey } | null)?.fromTab;
  const { selectedPetId } = usePet();
  const { isAuthenticated } = useSession();
  const queryClient = useQueryClient();
  const hidden = isPublicPage(pathname) || pathname === '/welcome' || pathname === '/oauth/authorize';
  // Something overdue on the chosen pet's card: a dot on the tab, so that it is seen without opening the card. Under the
  // card's key, so that everything that changes the card (a record, the profile, a document) refreshes it too.
  const alerts = useQuery({
    queryKey: ['medical-card', selectedPetId, 'alerts'],
    queryFn: () => medicalCardService.alerts(selectedPetId!),
    enabled: !!selectedPetId && !hidden && isAuthenticated === true && !isSigningOut(),
    staleTime: 120_000,
    // A dose becomes overdue with time, not with a change anyone makes.
    refetchInterval: 300_000,
    refetchIntervalInBackground: false,
  });
  const overdue = !!alerts.data && (alerts.data.vaccination || alerts.data.parasite);
  // A dose not marked an hour after its time: the dot is on «Лекарства», where it is marked.
  const doseLate = !!alerts.data?.medication;

  // Login and onboarding own the whole viewport
  if (hidden) {
    return null;
  }

  const activeTab = fromTab ?? activeTabForPath(pathname);

  return (
    <nav className="bottom-tab-bar-container" aria-label="Разделы">
      <ul className="app-tab-bar">
        {tabs.map(({ key, to: fixed, title, Icon }) => {
          // No pet chosen yet: the card has nobody to open, the list of pets is where one is added.
          const to = key === 'medical' ? (selectedPetId ? `/pets/${selectedPetId}/medical-card` : '/medical-card') : fixed;
          const current = activeTab === key;
          const statusSuffix =
            key === 'medical' && overdue
              ? 'есть просроченное'
              : key === 'medications' && doseLate
                ? 'есть неотмеченный приём'
                : '';
          return (
            <li key={key}>
              <Link
                to={to}
                aria-current={current ? 'page' : undefined}
                aria-label={statusSuffix ? `${title}, ${statusSuffix}` : undefined}
                onPointerEnter={() => prefetchRoute(to, queryClient, selectedPetId)}
                onPointerDown={() => prefetchRoute(to, queryClient, selectedPetId)}
                onFocus={() => prefetchRoute(to, queryClient, selectedPetId)}
                // The tab you are on: nothing to open, so scroll it to the top (as a native tab bar does) instead of
                // pushing the same page.
                onClick={(event) => {
                  if (pathname === to) {
                    event.preventDefault();
                    scrollToTop();
                  }
                }}
                className={`app-tab-bar__item${current ? ' app-tab-bar__item--active' : ''}`}
              >
                <span className="app-tab-bar__icon" aria-hidden>
                  <Icon size={22} strokeWidth={current ? 2.3 : 1.8} />
                  {((key === 'medical' && overdue) || (key === 'medications' && doseLate)) && <span className="app-tab-bar__dot" />}
                </span>
                <span className="app-tab-bar__title">{title}</span>
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
