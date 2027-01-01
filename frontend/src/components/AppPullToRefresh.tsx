import type { ReactNode } from 'react';
import { MdPullToRefresh } from './md';
import { hapticFeedback } from '../utils/haptic';

/**
 * «Потянуть для обновления» на экранах-вкладках: один жест, один отклик, одно место.
 */
export function AppPullToRefresh({
    onRefresh,
    children,
}: {
    onRefresh: () => Promise<unknown> | unknown;
    children: ReactNode;
}) {
    return (
        <MdPullToRefresh
            headHeight={48}
            onRefresh={async () => {
                hapticFeedback('medium');
                await onRefresh();
            }}
        >
            {children}
        </MdPullToRefresh>
    );
}
