export type PushPlatform = 'ios' | 'android' | 'desktop';

export interface PlatformGuide {
  id: PushPlatform;
  title: string;
  steps: string[];
}

const GUIDES: Record<PushPlatform, PlatformGuide> = {
  android: {
    id: 'android',
    title: 'Android (Chrome)',
    steps: [
      'Нажмите значок настроек слева от адреса сайта',
      'Откройте «Разрешения», затем «Уведомления»',
      'Выберите «Разрешить» и нажмите «Проверить снова»',
    ],
  },
  ios: {
    id: 'ios',
    title: 'iPhone (Safari)',
    steps: [
      'Откройте «Настройки» телефона',
      'Перейдите в «Уведомления» и выберите «Petzy»',
      'Включите «Допуск уведомлений», затем вернитесь сюда',
    ],
  },
  desktop: {
    id: 'desktop',
    title: 'Компьютер',
    steps: [
      'Нажмите значок замка или настроек слева от адресной строки',
      'Найдите пункт «Уведомления» и выберите «Разрешить»',
      'Нажмите «Проверить снова»',
    ],
  },
};

export function detectPushPlatform(ua?: string): PushPlatform {
  const source = ua ?? (typeof navigator !== 'undefined' ? navigator.userAgent : '');
  if (/iphone|ipad|ipod/i.test(source)) return 'ios';
  if (/android/i.test(source)) return 'android';
  if (
    ua === undefined &&
    typeof window !== 'undefined' &&
    (window.innerWidth <= 768 || (typeof navigator !== 'undefined' && navigator.maxTouchPoints > 0))
  ) {
    return 'android';
  }
  return 'desktop';
}

export function pushPlatformHelp(ua?: string): { current: PlatformGuide; others: PlatformGuide[] } {
  const detected = detectPushPlatform(ua);
  const order: PushPlatform[] = ['ios', 'android', 'desktop'];
  return {
    current: GUIDES[detected],
    others: order.filter((id) => id !== detected).map((id) => GUIDES[id]),
  };
}
