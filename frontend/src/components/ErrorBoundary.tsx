import { Component, type ErrorInfo, type ReactNode } from 'react';
import { Result, Button } from 'antd-mobile';
import { FrownOutline } from 'antd-mobile-icons';
import { reportError } from '../utils/observability';

interface Props {
    children?: ReactNode;
}

interface State {
    hasError: boolean;
    error?: Error;
}

/** A lazy screen's chunk is not on the server any more: the build that named it was replaced by a deploy
 *  (or its assets were cleaned), while this page still runs the previous release in memory. The cure is
 *  the new release, not the fallback screen. */
export function isChunkLoadError(error: Error): boolean {
    return /dynamically imported module|module script failed|Loading chunk|mini-css/i.test(error.message);
}

const CHUNK_RELOAD_KEY = 'petzy:chunk-reload-at';
const CHUNK_RELOAD_GUARD_MS = 10_000;

/** One reload per burst: if the fresh build also cannot load its chunk, the fallback screen stands. */
export function chunkReloadDue(now: number): boolean {
    try {
        const last = Number(sessionStorage.getItem(CHUNK_RELOAD_KEY) ?? 0);
        if (now - last < CHUNK_RELOAD_GUARD_MS) return false;
        sessionStorage.setItem(CHUNK_RELOAD_KEY, String(now));
        return true;
    } catch {
        return true;
    }
}

export class ErrorBoundary extends Component<Props, State> {
    public state: State = {
        hasError: false
    };

    public static getDerivedStateFromError(error: Error): State {
        // Update state so the next render will show the fallback UI.
        return { hasError: true, error };
    }

    public componentDidCatch(error: Error, errorInfo: ErrorInfo) {
        // A chunk of a replaced release is an expected casualty of a deploy, not a crash to report:
        // ask the service worker for the new release, then reload into it (once per burst, see above).
        if (isChunkLoadError(error) && chunkReloadDue(Date.now())) {
            const reload = () => window.location.reload();
            if ('serviceWorker' in navigator) {
                navigator.serviceWorker.addEventListener('controllerchange', reload, { once: true });
                navigator.serviceWorker
                    .getRegistration()
                    .then((registration) => registration?.update())
                    .catch(() => undefined);
                // No controller change (already current, or none): reload anyway after the check settles.
                window.setTimeout(reload, 1200);
            } else {
                reload();
            }
            return;
        }
        console.error('Uncaught error:', error, errorInfo);
        // A crash that took the screen down: to Sentry, with the component
        // stack that shows where (no-op when Sentry is off).
        reportError(error, errorInfo.componentStack ?? undefined);
    }

    private handleReset = () => {
        // Instead of just resetting state, we should redirect to home
        // to ensure a clean state if the error was due to specific route data
        window.location.href = '/';
    };

    public render() {
        if (this.state.hasError) {
            return (
                <div className="page-container safe-area-padding error-boundary-container">
                    <Result
                        status="error"
                        icon={<FrownOutline className="error-boundary-icon" />}
                        title="Что-то пошло не так"
                        description="Произошла непредвиденная ошибка. Попробуйте обновить страницу"
                    />
                    <div className="error-boundary-content">
                        <Button
                            block
                            color="primary"
                            onClick={this.handleReset}
                        >
                            К ленте
                        </Button>

                        {import.meta.env.DEV && this.state.error && (
                            <div className="error-boundary-details">
                                <strong>Подробности ошибки:</strong>
                                <pre>
                                    {this.state.error.stack || this.state.error.message}
                                </pre>
                            </div>
                        )}
                    </div>
                </div>
            );
        }

        return this.props.children;
    }
}
