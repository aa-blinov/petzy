import { useEffect, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { isAxiosError } from 'axios';
import { Dialog, Switch } from 'antd-mobile';
import { Bell, Bot, CircleHelp, HeartPulse, Link2, Compass, Download, History as KeyRound, Mail, SlidersHorizontal, LayoutGrid, Palette, LogOut, PawPrint, ShieldCheck, Sparkles, Tag, Trash2, UserRound, Users } from 'lucide-react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { serverVersionQuery } from '../services/api';
import { accountService, ACCOUNT_QUERY_KEY, type Account } from '../services/account.service';
import { prefetchRoute } from '../utils/routePrefetch';

import { useTheme } from '../hooks/useTheme';
import { useAuth } from '../hooks/useAuth';
import { useAdmin } from '../hooks/useAdmin';
import { SettingsRow } from '../components/SettingsRow';
import { Segmented } from '../components/Segmented';
import { ExportModal, ALL_TYPES } from '../components/ExportModal';
import { AppPullToRefresh } from '../components/AppPullToRefresh';
import { usePet } from '../hooks/usePet';
import { showToast } from '../utils/toast';
import { getApiErrorMessage } from '../utils/apiError';
import {
  getPushSubscriptionState,
  needsHomeScreenForPush,
  rememberedPushState,
  subscribeToPush,
  unsubscribeFromPush,
  type PushSupportState,
} from '../utils/pushNotifications';

/** A titled card of rows: every group of the settings looks the same and sits the same distance from the one above. */
function Group({ title, badge, first = false, children }: { title: string; badge?: string | null; first?: boolean; children: ReactNode }) {
  return (
    <section style={{ marginTop: first ? 0 : 'var(--spacing-xl)' }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 'var(--spacing-sm)', marginBottom: 'var(--spacing-sm)' }}>
        <h2 className="section-header" style={{ margin: 0 }}>
          {title}
        </h2>
        {badge && <span className="chip">{badge}</span>}
      </div>
      <div className="card-soft" style={{ overflow: 'hidden' }}>
        {children}
      </div>
    </section>
  );
}

export function Settings() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { selectedPetId, selectedPetName, getSelectedPet, isLoading: petsLoading } = usePet();
  const [exportVisible, setExportVisible] = useState(false);
  const { theme, setTheme } = useTheme();
  const { logout, username } = useAuth();
  const { isAdmin } = useAdmin();
  const { data: account, isLoading: accountLoading, isError: accountFailed, refetch: refetchAccount } = useQuery({
    queryKey: ACCOUNT_QUERY_KEY,
    queryFn: () => accountService.get(),
  });
  const [logoutDialogVisible, setLogoutDialogVisible] = useState(false);
  const [logoutEverywhereVisible, setLogoutEverywhereVisible] = useState(false);

  // A row about the account says what it knows, and says that it doesn't know yet. While the request is in
  // flight the description was a single space: an empty line under a label, which reads as a screen that
  // failed to load rather than one still loading.
  const accountText = (ready: (account: Account) => string) =>
    accountFailed ? 'Не удалось загрузить' : !account || accountLoading ? 'Загружаем…' : ready(account);

  // A row that acts on one pet says what it can do only when that pet is known. While the roster loads the
  // row says nothing at all (there is nothing true to say yet), and when there is no pet the row leads to
  // the pet list instead of a toast: a toast «сначала выберите питомца» was read by people who had pets
  // but whose roster had not arrived yet, and it said nothing about where to go.
  const petRowText = (text: string) => (selectedPetId ? text : petsLoading ? ' ' : 'Сначала добавьте питомца');
  const intent = (path: string) => () => prefetchRoute(path, queryClient, selectedPetId);
  const petRow = (path: string) =>
    selectedPetId
      ? { chevron: true, onClick: () => navigate(path), onIntent: intent(path) }
      : petsLoading
        ? {}
        : { chevron: true, onClick: () => navigate('/pets'), onIntent: intent('/pets') };

  // Start from the browser's remembered state so the switch and description don't jump after mount.
  const [pushState, setPushState] = useState<PushSupportState | null>(rememberedPushState);
  const [pushBusy, setPushBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    getPushSubscriptionState().then((state) => {
      if (!cancelled) setPushState(state);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const handlePushToggle = async (checked: boolean) => {
    setPushBusy(true);
    try {
      if (checked) {
        await subscribeToPush();
        setPushState('on');
        showToast.success('Напоминания включены');
      } else {
        await unsubscribeFromPush();
        setPushState('off');
        showToast.success('Напоминания отключены');
      }
    } catch (error) {
      // pushNotifications.ts throws plain Errors with an already
      // user-facing message (unsupported browser, permission denied,
      // etc.); getApiErrorMessage only unwraps axios errors (e.g. the
      // backend's "push_not_configured"), so a plain Error needs its
      // own .message instead of falling through to a generic fallback.
      const message = isAxiosError(error)
        ? getApiErrorMessage(error, 'Не удалось изменить настройку напоминаний')
        : error instanceof Error
          ? error.message
          : 'Не удалось изменить настройку напоминаний';
      showToast.failure(message);
    } finally {
      setPushBusy(false);
    }
  };

  const confirmLogout = async () => {
    setLogoutDialogVisible(false);
    // useAuth.logout() handles the navigate('/login', {replace:true}) itself,
    // so we don't need to navigate again here.
    await logout();
  };

  const confirmLogoutEverywhere = async () => {
    setLogoutEverywhereVisible(false);
    await logout({ everywhere: true });
  };

  return (
    <div className="page-container">
      <div className="max-width-container">
        <AppPullToRefresh onRefresh={() => refetchAccount()}>
        <div className="safe-area-padding" style={{ marginBottom: 'var(--spacing-lg)' }}>
          <div className="screen-head">
            <h1
              className="screen-title display-headline"
              style={{ fontSize: 'var(--text-display)', margin: 0 }}
            >
              Настройки
            </h1>
          </div>
        </div>

        <div className="safe-area-padding">
          {/* Order: by whose it is. First the pet (its list, look, record types, defaults, the data for the vet and the
              links given to a vet), then the records (the household's types and the export), the look of the app, the
              person's account (reminders and signing out of this phone included), help and the version, and the leaving
              and deleting at the very bottom. A pet's own settings act on the pet that is selected in the switcher. */}

          <Group title="Питомец" badge={selectedPetName} first>
            <SettingsRow
              icon={<PawPrint size={18} strokeWidth={2} style={{ display: 'block' }} />}
              label="Мои питомцы"
              description="Добавить, изменить или удалить питомца"
              chevron
              onIntent={intent('/pets')}
              onClick={() => navigate('/pets')}
            />
            <SettingsRow
              icon={<Palette size={18} strokeWidth={2} style={{ display: 'block' }} />}
              label="Оформление питомца"
              description="Образ, цвет, подпись, рамка фото и фоны: карточки и экранов"
              chevron
              onIntent={intent('/pet-look')}
              onClick={() => navigate('/pet-look')}
            />
            <SettingsRow
              icon={<LayoutGrid size={18} strokeWidth={2} style={{ display: 'block' }} />}
              label="Типы записей питомца"
              description={
                getSelectedPet && getSelectedPet.current_user_is_owner === false
                  ? 'Меняет только владелец питомца'
                  : 'Какие записи предлагает «+» и в каком порядке'
              }
              {...(getSelectedPet && getSelectedPet.current_user_is_owner === false ? {} : { chevron: true, onIntent: intent('/pet-events'), onClick: () => navigate('/pet-events') })}
            />
            {/* What a new form of this pet starts with: of everything on this screen, the only thing that is
                not the pet itself, but the pet's own values, so it sits with the pet. */}
            <SettingsRow
              icon={<SlidersHorizontal size={18} strokeWidth={2} style={{ display: 'block' }} />}
              label="Значения по умолчанию"
              description="Что запомнено для выбранного питомца: поправить или забыть"
              chevron
              onIntent={intent('/form-defaults')}
              onClick={() => navigate('/form-defaults')}
            />
            {/* The medical card's own settings: what a vet asks (the profile of the selected pet) and the links given to a vet. */}
            <SettingsRow
              icon={<HeartPulse size={18} strokeWidth={2} style={{ display: 'block' }} />}
              label="Данные для врача"
              description={petRowText('Всё, что врач спросит о выбранном питомце')}
              {...petRow(`/pets/${selectedPetId}/medical-profile`)}
            />
            <SettingsRow
              icon={<Link2 size={18} strokeWidth={2} style={{ display: 'block' }} />}
              label="Ссылки на медкарту"
              description="Общие ссылки на медкарты: открыть и отозвать может любой, у кого есть доступ к питомцу"
              chevron
              onIntent={intent('/settings/medical-links')}
              onClick={() => navigate('/settings/medical-links')}
            />
          </Group>

          {/* The history screen is not a tab: this group's export and the card's «Вес» lead to it. The types of record
              themselves: builtin ones can be relabelled and recoloured, custom ones made from scratch. They are the
              household's, not one pet's: they are added to a pet in «Типы записей питомца». */}
          <Group title="Записи">
            <SettingsRow
              icon={<Sparkles size={18} strokeWidth={2} style={{ display: 'block' }} />}
              label="Типы записей"
              description="Свои типы записей со своими полями"
              chevron
              onIntent={intent('/event-types')}
              onClick={() => navigate('/event-types')}
            />
            <SettingsRow
              icon={<Download size={18} strokeWidth={2} style={{ display: 'block' }} />}
              label="Экспорт записей"
              description={petRowText('Скачать записи питомца таблицей')}
              {...(selectedPetId
                ? { chevron: true, onClick: () => setExportVisible(true) }
                : petsLoading
                  ? {}
                  : { chevron: true, onIntent: intent('/pets'), onClick: () => navigate('/pets') })}
            />
          </Group>

          <Group title="Внешний вид">
            <div style={{ padding: 'var(--spacing-md)', display: 'grid', gap: 'var(--spacing-sm)' }}>
              {/* One choice of three, where there were two switches that had to be read together: «Тёмная тема» off and
                  «Следовать за системой» on said nothing about which theme was showing. */}
              <div className="setting-row__label" id="theme-label">Тема оформления</div>
              <Segmented
                label="Тема оформления"
                value={theme}
                options={[
                  { value: 'light', label: 'Светлая' },
                  { value: 'dark', label: 'Тёмная' },
                  { value: 'system', label: 'Как в системе' },
                ]}
                onChange={setTheme}
              />
              {/* The theme lives in this browser, not in the account: a person signed in on a second device
                  would otherwise look for the setting there and not find it. */}
              <div className="setting-row__description">Сохраняется на этом устройстве</div>
            </div>
          </Group>

          {/* The email is what a forgotten password is recovered with, so its state is on the row itself. The reminders
              are the person's too (they are switched on per phone), and signing out of this phone sits with the account. */}
          <Group title="Аккаунт">
            {/* The profile is not only something you look at when someone else opens it: it is the answer to
                «кто я у человека, с которым делюсь питомцем». */}
            <SettingsRow
              icon={<UserRound size={18} strokeWidth={2} style={{ display: 'block' }} />}
              label="Мой профиль"
              description="Как вас видят те, с кем вы делитесь питомцем"
              chevron
              onIntent={intent(`/users/${username}`)}
              onClick={() => navigate(`/users/${username}`)}
            />
            <SettingsRow
              icon={<Mail size={18} strokeWidth={2} style={{ display: 'block' }} />}
              label="Почта"
              description={accountText((a) =>
                a.pending_email
                  ? `${a.email_verified && a.email ? `Подтверждена: ${a.email} ` : ''}Ждёт подтверждения: ${a.pending_email}`
                  : a.email_verified
                    ? a.email
                    : 'Не указана. Нужна, чтобы восстановить пароль'
              )}
              chevron
              onIntent={intent('/settings/email')}
              onClick={() => navigate('/settings/email')}
            />
            <SettingsRow
              icon={<KeyRound size={18} strokeWidth={2} style={{ display: 'block' }} />}
              label="Пароль"
              description={accountText((a) => `Логин: ${a.username}`)}
              chevron
              onIntent={intent('/settings/password')}
              onClick={() => navigate('/settings/password')}
            />
            {/* The row itself only ever shows a switch: the states where it cannot be turned on disable it and
                say, in the row, both why and what to do about it. On iPhone push works in an app added to the
                home screen, so plain Safari is not «браузер не поддерживает» (the same wording is in
                components/PushOffNotice.tsx). */}
            <SettingsRow
              icon={<Bell size={18} strokeWidth={2} style={{ display: 'block' }} />}
              label="Напоминания"
              description={
                pushState === 'unsupported'
                  ? needsHomeScreenForPush()
                    ? 'На iPhone напоминания работают, когда Petzy добавлен на экран «Домой». Добавьте его оттуда и включите напоминания здесь'
                    : 'Этот браузер не поддерживает напоминания. Они придут в другое приложение, если оно установлено'
                  : pushState === 'denied'
                    ? 'Заблокированы в настройках браузера. Разрешите их для Petzy в настройках браузера или телефона'
                    : pushState === 'on'
                      ? 'Включены на этом телефоне: лекарства, прививки и обработки, документы, необычные показатели'
                      : 'Лекарства, прививки и обработки, документы, необычные показатели'
              }
              control={
                <Switch
                  aria-label="Напоминания"
                  checked={pushState === 'on'}
                  disabled={pushState === null || pushState === 'unsupported' || pushState === 'denied' || pushBusy}
                  onChange={handlePushToggle}
                />
              }
            />
            <SettingsRow
              icon={<Bot size={18} strokeWidth={2} style={{ display: 'block' }} />}
              label="Доступ для ассистентов"
              description="Личные доступы для скриптов и ассистентов: что они читают и пишут, и отзыв"
              chevron
              onIntent={intent('/settings/assistants')}
              onClick={() => navigate('/settings/assistants')}
            />
            <SettingsRow
              icon={<LogOut size={18} strokeWidth={2} style={{ display: 'block' }} />}
              label="Выйти из аккаунта"
              description="На этом телефоне"
              onClick={() => setLogoutDialogVisible(true)}
            />
          </Group>

          <Group title="О приложении">
            <SettingsRow
              icon={<CircleHelp size={18} strokeWidth={2} style={{ display: 'block' }} />}
              label="Справка"
              description="Частые вопросы и как устроен каждый экран"
              chevron
              onIntent={intent('/help')}
              onClick={() => navigate('/help')}
            />
            <SettingsRow
              icon={<Compass size={18} strokeWidth={2} style={{ display: 'block' }} />}
              label="Знакомство с Petzy"
              description="Показать вводные экраны ещё раз"
              chevron
              onIntent={intent('/welcome?replay=1')}
              onClick={() => navigate('/welcome?replay=1')}
            />
            <SettingsRow
              icon={<ShieldCheck size={18} strokeWidth={2} style={{ display: 'block' }} />}
              label="Политика конфиденциальности"
              description="Какие данные хранятся и где"
              chevron
              onIntent={intent('/privacy')}
              onClick={() => navigate('/privacy')}
            />
            <VersionRow />
          </Group>

          {/* Admin: used to be its own bottom-tab entry shown only to admins, a whole tab-bar slot for one link. As a row here it
              needs no dedicated chrome and is reached like every other secondary screen. */}
          {isAdmin && (
            <Group title="Администрирование">
              <SettingsRow
                icon={<Users size={18} strokeWidth={2} style={{ display: 'block' }} />}
                label="Пользователи"
                description="Создание и отключение аккаунтов"
                chevron
                onIntent={intent('/admin')}
                onClick={() => navigate('/admin')}
              />
            </Group>
          )}

          {/* Leaving everywhere and deleting, apart from everything else and last: rare, and the second one cannot be undone. */}
          <Group title="Выход">
            <SettingsRow
              icon={<LogOut size={18} strokeWidth={2} style={{ display: 'block' }} />}
              label="Выйти на всех устройствах"
              description="Со всех телефонов и браузеров"
              onClick={() => setLogoutEverywhereVisible(true)}
            />
            {!isAdmin ? (
              <SettingsRow
                icon={<Trash2 size={18} strokeWidth={2} style={{ display: 'block' }} />}
                label="Удалить аккаунт"
                description="Насовсем, вместе с данными"
                danger
                chevron
                onIntent={intent('/settings/delete-account')}
                onClick={() => navigate('/settings/delete-account')}
              />
            ) : (
              // The admin's account is never deletable, so the row is not hidden from them: it is shown without a
              // chevron, with the reason in place of what it would have said.
              <SettingsRow
                icon={<Trash2 size={18} strokeWidth={2} style={{ display: 'block' }} />}
                label="Удалить аккаунт"
                description="Аккаунт администратора удалить нельзя"
              />
            )}
          </Group>
        </div>
        </AppPullToRefresh>
      </div>

      <Dialog
        visible={logoutDialogVisible}
        title="Выйти из аккаунта?"
        aria-label="Выйти из аккаунта?"
        content="На этом телефоне придётся войти заново"
        closeOnAction
        onClose={() => setLogoutDialogVisible(false)}
        actions={[
          [
            // Destructive action first, cancel second — antd stacks
            // dialog actions vertically, and the four delete dialogs
            // (курс, питомец, пользователь, запись) all put the
            // destructive one on top. This one had them reversed, so
            // the dangerous button changed position between screens.
            { key: 'confirm', text: 'Выйти', danger: true, onClick: confirmLogout },
            { key: 'cancel', text: 'Отмена', onClick: () => setLogoutDialogVisible(false) },
          ],
        ]}
      />

      <Dialog
        visible={logoutEverywhereVisible}
        title="Выйти на всех устройствах?"
        aria-label="Выйти на всех устройствах?"
        content="Войти придётся заново и на этом устройстве, и на остальных"
        closeOnAction
        onClose={() => setLogoutEverywhereVisible(false)}
        actions={[
          [
            { key: 'confirm', text: 'Выйти везде', danger: true, onClick: confirmLogoutEverywhere },
            { key: 'cancel', text: 'Отмена', onClick: () => setLogoutEverywhereVisible(false) },
          ],
        ]}
      />

      {selectedPetId && <ExportModal visible={exportVisible} onClose={() => setExportVisible(false)} petId={selectedPetId} defaultType={ALL_TYPES} />}
    </div>
  );
}

/** «Версия»: the build on this phone and the one the server runs, each by its commit, so a bug report and a release
 *  say the same number. Both come from the deploy (the commit it built), nothing is numbered by hand. */
function VersionRow() {
  const app = (import.meta.env.VITE_SENTRY_RELEASE as string | undefined) || '';
  const built = import.meta.env.VITE_BUILD_TIME as string | undefined;
  const { data: server } = useQuery(serverVersionQuery());
  const date = built ? new Date(built).toLocaleDateString('ru-RU') : '';
  const parts = [app ? `Приложение ${app}${date ? ` от ${date}` : ''}` : 'Приложение: локальная сборка'];
  if (server) parts.push(server.known ? `сервер ${server.short}` : 'сервер: локальный');
  return <SettingsRow icon={<Tag size={18} strokeWidth={2} style={{ display: 'block' }} />} label="Версия" description={parts.join(', ')} />;
}
