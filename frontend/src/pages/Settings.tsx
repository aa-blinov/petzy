import { useEffect, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { isAxiosError } from 'axios';
import { MdDialog, MdSwitch } from '../components/md';
import {
  Bell,
  Bot,
  ChevronDown,
  CircleHelp,
  Compass,
  Download,
  HeartPulse,
  KeyRound,
  LayoutGrid,
  Link2,
  LogOut,
  Mail,
  MonitorSmartphone,
  Palette,
  PawPrint,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  SunMoon,
  Trash2,
  UserRound,
  Users,
} from 'lucide-react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { serverVersionQuery } from '../services/api';
import { accountService, ACCOUNT_QUERY_KEY, type Account } from '../services/account.service';
import { loadLogin, prefetchRoute } from '../utils/routePrefetch';

import { useTheme } from '../hooks/useTheme';
import { useAuth } from '../hooks/useAuth';
import { useAdmin } from '../hooks/useAdmin';
import { SettingsRow } from '../components/SettingsRow';
import { Segmented } from '../components/Segmented';
import { ExportModal, ALL_TYPES } from '../components/ExportModal';
import { AppPullToRefresh } from '../components/AppPullToRefresh';
import { usePet } from '../hooks/usePet';
import { showToast } from '../utils/toast';
import { closeSnackbar, getSnackbar } from '../utils/snackbar';
import { getApiErrorMessage } from '../utils/apiError';
import {
  getPushSubscriptionState,
  initialPushState,
  needsHomeScreenForPush,
  subscribeToPush,
  unsubscribeFromPush,
  type PushSupportState,
} from '../utils/pushNotifications';
import { pushPlatformHelp } from '../utils/pushPlatformHelp';

/** A titled group of rows: every group of the settings looks the same and sits the same distance from the one above. */
function Group({ title, badge, first = false, children }: { title: string; badge?: ReactNode; first?: boolean; children: ReactNode }) {
  return (
    <section style={{ marginTop: first ? 0 : 'var(--space-section)' }}>
      <div className="settings-group__head">
        <h2 className="section-header" style={{ margin: 0, flexShrink: 0 }}>
          {title}
        </h2>
        {badge}
      </div>
      <div className="settings-group">
        {children}
      </div>
    </section>
  );
}

export function Settings() {
  const navigate = useNavigate();
  const openHelp = () => {
    const openBar = getSnackbar();
    if (openBar && !openBar.action && !openBar.onDismiss) closeSnackbar(openBar.id);
    navigate('/help');
  };
  const queryClient = useQueryClient();
  const { pets, selectedPetId, selectedPetName, getSelectedPet, isLoading: petsLoading } = usePet();
  const [exportVisible, setExportVisible] = useState(false);
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [pushHowOpen, setPushHowOpen] = useState(false);
  const [pushOthersOpen, setPushOthersOpen] = useState(false);
  const platformHelp = pushPlatformHelp();
  const { theme, setTheme } = useTheme();
  const { logout, username } = useAuth();
  const { isAdmin } = useAdmin();
  const { data: account, isLoading: accountLoading, isError: accountFailed, refetch: refetchAccount } = useQuery({
    queryKey: ACCOUNT_QUERY_KEY,
    queryFn: () => accountService.get(),
  });
  const [logoutDialogVisible, setLogoutDialogVisible] = useState(false);
  const [logoutEverywhereVisible, setLogoutEverywhereVisible] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);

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

  const petBadge = getSelectedPet ? (
    <span className="settings-pet-badge">
      <span className="settings-pet-badge__name">{selectedPetName}</span>
    </span>
  ) : undefined;

  // Start from the browser's remembered state so the switch and description don't jump after mount.
  const [pushState, setPushState] = useState<PushSupportState | null>(initialPushState);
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

  const recheckPush = async () => {
    setPushBusy(true);
    try {
      const next = await getPushSubscriptionState();
      setPushState(next);
      if (next === 'on') showToast.success('Напоминания включены');
      else if (next === 'off') showToast.info('Разрешение есть. Теперь можно включить напоминания');
      else if (next === 'denied') showToast.info('Напоминания пока отключены в настройках браузера');
      else showToast.info('Этот браузер не поддерживает напоминания');
    } finally {
      setPushBusy(false);
    }
  };

  const openLogoutDialog = () => {
    void loadLogin().catch(() => undefined);
    setLogoutDialogVisible(true);
  };

  const openLogoutEverywhereDialog = () => {
    void loadLogin().catch(() => undefined);
    setLogoutEverywhereVisible(true);
  };

  const confirmLogout = async () => {
    setLoggingOut(true);
    try {
      // useAuth.logout() handles the navigate('/login', {replace:true}) itself,
      // so we don't need to navigate again here.
      await logout();
    } finally {
      setLoggingOut(false);
    }
  };

  const confirmLogoutEverywhere = async () => {
    setLoggingOut(true);
    try {
      await logout({ everywhere: true });
    } finally {
      setLoggingOut(false);
    }
  };

  return (
    <div className="page-container">
      <div className="max-width-container">
        <AppPullToRefresh onRefresh={() => refetchAccount()}>
        <div className="safe-area-padding" style={{ marginBottom: 'var(--space-screen-head)' }}>
          <div className="screen-head" style={{ justifyContent: 'space-between', gap: 'var(--spacing-sm)' }}>
            <h1 className="screen-title screen-title--display display-headline">
              Настройки
            </h1>
            <button
              type="button"
              className="screen-head__action tap-feedback"
              onClick={openHelp}
              onPointerEnter={intent('/help')}
              onPointerDown={intent('/help')}
            >
              <CircleHelp size={16} strokeWidth={2} aria-hidden style={{ display: 'block', flexShrink: 0 }} />
              <span>Справка</span>
            </button>
          </div>
        </div>

        <div className="safe-area-padding">
          {/* Order: by scope. First settings across all pets, then the selected pet only, per-device app
              settings (theme and reminders), the person's account, admin (when applicable), help and legal
              info, sign-out/deletion, and a quiet version footer at the bottom. */}

          <Group title="Питомцы и напоминания" first>
            <SettingsRow
              icon={<PawPrint size={18} strokeWidth={2} style={{ display: 'block' }} />}
              label="Мои питомцы"
              description={!petsLoading && pets.length === 0 ? 'Добавьте первого питомца' : 'Питомцы и доступ для семьи'}
              chevron
              onIntent={intent('/pets')}
              onClick={() => navigate('/pets')}
            />
            <SettingsRow
              icon={<Link2 size={18} strokeWidth={2} style={{ display: 'block' }} />}
              label="Ссылки на медкарту"
              description="Ссылки для врача по всем питомцам: отозвать может любой, у кого есть доступ к питомцу"
              chevron
              onIntent={intent('/settings/medical-links')}
              onClick={() => navigate('/settings/medical-links')}
            />
            <SettingsRow
              icon={<Bell size={18} strokeWidth={2} style={{ display: 'block' }} />}
              label="Напоминания"
              description={
                pushState === 'unsupported'
                  ? needsHomeScreenForPush()
                    ? 'На iPhone напоминания работают, когда Petzy добавлен на экран «Домой». Добавьте его оттуда и включите напоминания здесь'
                    : 'Этот браузер не поддерживает напоминания. Они придут в другое приложение, если оно установлено'
                  : pushState === 'denied'
                    ? 'Отключены в браузере'
                    : pushState === 'on'
                      ? 'Включены: лекарства, прививки и документы'
                      : 'Лекарства, прививки и документы'
              }
              control={
                <MdSwitch
                  aria-label="Напоминания"
                  checked={pushState === 'on'}
                  disabled={pushState === null || pushState === 'unsupported' || pushState === 'denied' || pushBusy}
                  onChange={handlePushToggle}
                />
              }
            />
            {pushState === 'denied' && (
              <div style={{ padding: '0 var(--spacing-md) var(--spacing-sm) 52px' }}>
                <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 'var(--spacing-md)' }}>
                  <button
                    type="button"
                    className="form-disclosure tap-feedback touch-target"
                    aria-expanded={pushHowOpen}
                    onClick={() => setPushHowOpen((v) => !v)}
                    style={{ width: 'auto', minHeight: 'var(--touch-min)', padding: 0, fontSize: 'var(--text-sm)' }}
                  >
                    <span>Как включить</span>
                    <ChevronDown size={15} strokeWidth={2} className="form-disclosure__chevron" aria-hidden />
                  </button>
                  <button
                    type="button"
                    className="form-disclosure tap-feedback touch-target"
                    disabled={pushBusy}
                    onClick={() => void recheckPush()}
                    style={{ width: 'auto', minHeight: 'var(--touch-min)', padding: 0, fontSize: 'var(--text-sm)', color: 'var(--app-accent-deep)' }}
                  >
                    Проверить снова
                  </button>
                </div>
                {pushHowOpen && (
                  <div style={{ marginTop: 'var(--spacing-2xs)', display: 'grid', gap: 'var(--spacing-xs)' }}>
                    <div style={{ fontSize: 'var(--text-sm)', fontWeight: 600, color: 'var(--app-text-primary)' }}>
                      {platformHelp.current.title}
                    </div>
                    <ol style={{ margin: 0, paddingLeft: '20px', fontSize: 'var(--text-sm)', lineHeight: 1.5, color: 'var(--app-text-primary)' }}>
                      {platformHelp.current.steps.map((step) => (
                        <li key={step}>{step}</li>
                      ))}
                    </ol>
                    <button
                      type="button"
                      className="form-disclosure tap-feedback touch-target"
                      aria-expanded={pushOthersOpen}
                      onClick={() => setPushOthersOpen((v) => !v)}
                      style={{ width: 'auto', minHeight: 'var(--touch-min)', padding: 0, fontSize: 'var(--text-sm)' }}
                    >
                      <span>Для других устройств</span>
                      <ChevronDown size={14} strokeWidth={2} className="form-disclosure__chevron" aria-hidden />
                    </button>
                    {pushOthersOpen && (
                      <div style={{ display: 'grid', gap: 'var(--spacing-xs)' }}>
                        {platformHelp.others.map((guide) => (
                          <div key={guide.id}>
                            <div style={{ fontSize: 'var(--text-sm)', fontWeight: 600, color: 'var(--app-text-secondary)' }}>{guide.title}</div>
                            <ol style={{ margin: '2px 0 0', paddingLeft: '18px', fontSize: 'var(--text-sm)', lineHeight: 1.45, color: 'var(--app-text-secondary)' }}>
                              {guide.steps.map((step) => (
                                <li key={step}>{step}</li>
                              ))}
                            </ol>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
          </Group>

          <Group title="Питомец" badge={petBadge}>
            <SettingsRow
              icon={<HeartPulse size={18} strokeWidth={2} style={{ display: 'block' }} />}
              label="Данные для врача"
              description={petRowText('Анкета медкарты: аллергии, хроника, чип и клиники')}
              {...petRow(`/pets/${selectedPetId}/medical-profile`)}
            />
            <SettingsRow
              icon={<LayoutGrid size={18} strokeWidth={2} style={{ display: 'block' }} />}
              label="Кнопки в меню «+»"
              description={
                getSelectedPet && getSelectedPet.current_user_is_owner === false
                  ? 'Меняет только владелец питомца'
                  : petRowText('Порядок и состав меню')
              }
              {...(getSelectedPet && getSelectedPet.current_user_is_owner === false ? {} : petRow('/pet-events'))}
            />
            <SettingsRow
              icon={<Sparkles size={18} strokeWidth={2} style={{ display: 'block' }} />}
              label="Свои типы записей"
              description="Свои виды и поля"
              chevron
              onIntent={intent('/event-types')}
              onClick={() => navigate('/event-types')}
            />
            <SettingsRow
              icon={<SlidersHorizontal size={18} strokeWidth={2} style={{ display: 'block' }} />}
              label="Значения по умолчанию"
              description={petRowText('Корм, порции и другое')}
              {...petRow('/form-defaults')}
            />
            <SettingsRow
              icon={<Download size={18} strokeWidth={2} style={{ display: 'block' }} />}
              label="Экспорт записей"
              description={petRowText('Скачать записи питомца таблицей (CSV, Excel)')}
              {...(selectedPetId
                ? { chevron: true, onClick: () => setExportVisible(true) }
                : petsLoading
                  ? {}
                  : { chevron: true, onIntent: intent('/pets'), onClick: () => navigate('/pets') })}
            />
            <SettingsRow
              icon={<Palette size={18} strokeWidth={2} style={{ display: 'block' }} />}
              label="Оформление питомца"
              description={petRowText('Цвет, шрифт, рамка и фон')}
              {...petRow('/pet-look')}
            />
          </Group>

          <Group title="Внешний вид">
            <div className="setting-theme-block">
              <div className="settings-theme-block__head">
                <div className="setting-row__icon" aria-hidden>
                  <SunMoon size={18} strokeWidth={2} style={{ display: 'block' }} />
                </div>
                <div className="setting-row__body">
                  <div className="setting-row__label" id="theme-label">Тема оформления</div>
                  <div className="setting-row__description">Сохраняется на этом устройстве</div>
                </div>
              </div>
              <Segmented
                label="Тема оформления"
                value={theme}
                options={[
                  { value: 'light', label: 'Светлая' },
                  { value: 'dark', label: 'Тёмная' },
                  { value: 'system', label: 'Системная' },
                ]}
                onChange={setTheme}
              />
            </div>
          </Group>

          {/* The email is what a forgotten password is recovered with, so its state is on the row itself. */}
          <Group title="Аккаунт">
            <SettingsRow
              icon={<UserRound size={18} strokeWidth={2} style={{ display: 'block' }} />}
              label="Мой профиль"
              description={accountText((a) => (a.full_name?.trim() ? `${a.full_name.trim()}. Логин: ${a.username}` : `Логин: ${a.username}`))}
              chevron
              onIntent={intent(`/users/${username}`)}
              onClick={() => navigate(`/users/${username}`)}
            />
            <SettingsRow
              icon={<Mail size={18} strokeWidth={2} style={{ display: 'block' }} />}
              label="Почта"
              description={accountText((a) =>
                a.pending_email
                  ? `${a.email_verified && a.email ? `Подтверждена: ${a.email}. ` : ''}Ждёт подтверждения: ${a.pending_email}`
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
              chevron
              onIntent={intent('/settings/password')}
              onClick={() => navigate('/settings/password')}
            />
          </Group>

          <section style={{ marginTop: 'var(--space-section)' }}>
            <button
              type="button"
              className="form-disclosure tap-feedback"
              aria-expanded={advancedOpen}
              onClick={() => setAdvancedOpen((v) => !v)}
            >
              <span>Дополнительно</span>
              <ChevronDown size={18} strokeWidth={2} className="form-disclosure__chevron" aria-hidden />
            </button>
            {advancedOpen && (
              <div className="settings-group" style={{ marginTop: 'var(--spacing-xs)' }}>
                <SettingsRow
                  icon={<Bot size={18} strokeWidth={2} style={{ display: 'block' }} />}
                  label="Доступ для ассистентов"
                  description="Подключить внешнего ИИ-помощника"
                  chevron
                  onIntent={intent('/settings/assistants')}
                  onClick={() => navigate('/settings/assistants')}
                />
              </div>
            )}
          </section>

          {/* Admin: used to be its own bottom-tab entry shown only to admins, a whole tab-bar slot for one link. As a row here it
              needs no dedicated chrome and is reached like every other secondary screen. */}
          {isAdmin && (
            <Group title="Администрирование">
              <SettingsRow
                icon={<Users size={18} strokeWidth={2} style={{ display: 'block' }} />}
                label="Пользователи"
                description="Создание и управление аккаунтами"
                chevron
                onIntent={intent('/admin')}
                onClick={() => navigate('/admin')}
              />
            </Group>
          )}

          <Group title="О приложении">
            <SettingsRow
              icon={<CircleHelp size={18} strokeWidth={2} style={{ display: 'block' }} />}
              label="Справка"
              chevron
              onIntent={intent('/help')}
              onClick={openHelp}
            />
            <SettingsRow
              icon={<Compass size={18} strokeWidth={2} style={{ display: 'block' }} />}
              label="Знакомство с Petzy"
              chevron
              onIntent={intent('/welcome?replay=1')}
              onClick={() => navigate('/welcome?replay=1')}
            />
            <SettingsRow
              icon={<ShieldCheck size={18} strokeWidth={2} style={{ display: 'block' }} />}
              label="Политика конфиденциальности"
              chevron
              onIntent={intent('/privacy')}
              onClick={() => navigate('/privacy')}
            />
          </Group>

          {/* All sign-out actions and account deletion together at the bottom. */}
          <Group title="Выход и удаление аккаунта">
            <SettingsRow
              icon={<LogOut size={18} strokeWidth={2} style={{ display: 'block' }} />}
              label="Выйти из аккаунта"
              description="Только на этом устройстве"
              onClick={openLogoutDialog}
            />
            <SettingsRow
              icon={<MonitorSmartphone size={18} strokeWidth={2} style={{ display: 'block' }} />}
              label="Выйти на всех устройствах"
              description="Закрыть вход на других телефонах и в браузерах"
              onClick={openLogoutEverywhereDialog}
            />
            {!isAdmin ? (
              <SettingsRow
                icon={<Trash2 size={18} strokeWidth={2} style={{ display: 'block' }} />}
                label="Удалить аккаунт"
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

          <VersionFooter />
        </div>
        </AppPullToRefresh>
      </div>

      <MdDialog
        visible={logoutDialogVisible}
        title="Выйти из аккаунта?"
        aria-label="Выйти из аккаунта?"
        content="На этом телефоне придётся войти заново"
        closeOnAction
        closeOnMaskClick={!loggingOut}
        onClose={() => { if (!loggingOut) setLogoutDialogVisible(false); }}
        actions={[
          [
            // Destructive action first, cancel second — antd stacks
            // dialog actions vertically, and the four delete dialogs
            // (курс, питомец, пользователь, запись) all put the
            // destructive one on top. This one had them reversed, so
            // the dangerous button changed position between screens.
            { key: 'confirm', text: loggingOut ? 'Выходим…' : 'Выйти', danger: true, loading: loggingOut, onClick: confirmLogout },
            { key: 'cancel', text: 'Отмена', disabled: loggingOut, onClick: () => setLogoutDialogVisible(false) },
          ],
        ]}
      />

      <MdDialog
        visible={logoutEverywhereVisible}
        title="Выйти на всех устройствах?"
        aria-label="Выйти на всех устройствах?"
        content="Войти придётся заново и на этом устройстве, и на остальных"
        closeOnAction
        closeOnMaskClick={!loggingOut}
        onClose={() => { if (!loggingOut) setLogoutEverywhereVisible(false); }}
        actions={[
          [
            { key: 'confirm', text: loggingOut ? 'Выходим…' : 'Выйти везде', danger: true, loading: loggingOut, onClick: confirmLogoutEverywhere },
            { key: 'cancel', text: 'Отмена', disabled: loggingOut, onClick: () => setLogoutEverywhereVisible(false) },
          ],
        ]}
      />

      {selectedPetId && <ExportModal visible={exportVisible} onClose={() => setExportVisible(false)} petId={selectedPetId} defaultType={ALL_TYPES} />}
    </div>
  );
}

/** «Версия»: the build on this phone and the one the server runs, each by its commit, so a bug report and a release
 *  say the same number. Both come from the deploy (the commit it built), nothing is numbered by hand. */
function VersionFooter() {
  const app = (import.meta.env.VITE_SENTRY_RELEASE as string | undefined) || '';
  const built = import.meta.env.VITE_BUILD_TIME as string | undefined;
  const { data: server } = useQuery(serverVersionQuery());
  const date = built ? new Date(built).toLocaleDateString('ru-RU') : '';
  const parts = [app ? `Приложение ${app}${date ? ` от ${date}` : ''}` : 'Приложение: локальная сборка'];
  if (server?.known) parts.push(`сервер ${server.short}`);
  return (
    <footer className="settings-version">
      <span className="settings-version__label">Версия</span>
      <span>{parts.join(', ')}</span>
    </footer>
  );
}
