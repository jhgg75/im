export const WEB_DESKTOP_BREAKPOINT = 860;
const mediaQueryText = `(min-width: ${WEB_DESKTOP_BREAKPOINT}px)`;
const subscribers = new Set();
let mediaQuery;
let scheduledFrame;
let lastSnapshot;

export function getWebLayout() {
    if (typeof window === 'undefined') return { desktop: false, width: 0, height: 0 };
    const width = window.innerWidth || document.documentElement.clientWidth || 0;
    return {
        desktop: window.matchMedia ? window.matchMedia(mediaQueryText).matches : width >= WEB_DESKTOP_BREAKPOINT,
        width,
        height: window.innerHeight || document.documentElement.clientHeight || 0
    };
}

function notifyLayout() {
    scheduledFrame = undefined;
    const snapshot = getWebLayout();
    if (lastSnapshot && Object.keys(snapshot).every(key => snapshot[key] === lastSnapshot[key])) return;
    lastSnapshot = snapshot;
    subscribers.forEach(subscriber => subscriber(snapshot));
}

function scheduleLayout() {
    if (scheduledFrame === undefined) scheduledFrame = window.requestAnimationFrame(notifyLayout);
}

function attach() {
    mediaQuery = window.matchMedia?.(mediaQueryText);
    if (mediaQuery?.addEventListener) mediaQuery.addEventListener('change', scheduleLayout);
    else mediaQuery?.addListener(scheduleLayout);
    window.addEventListener('resize', scheduleLayout);
    window.addEventListener('orientationchange', scheduleLayout);
    window.addEventListener('pageshow', scheduleLayout);
    window.visualViewport?.addEventListener('resize', scheduleLayout);
}

function detach() {
    if (mediaQuery?.removeEventListener) mediaQuery.removeEventListener('change', scheduleLayout);
    else mediaQuery?.removeListener(scheduleLayout);
    window.removeEventListener('resize', scheduleLayout);
    window.removeEventListener('orientationchange', scheduleLayout);
    window.removeEventListener('pageshow', scheduleLayout);
    window.visualViewport?.removeEventListener('resize', scheduleLayout);
    if (scheduledFrame !== undefined) window.cancelAnimationFrame(scheduledFrame);
    scheduledFrame = undefined;
    mediaQuery = undefined;
    lastSnapshot = undefined;
}

export function subscribeWebLayout(subscriber) {
    if (typeof window === 'undefined') return () => {};
    if (!subscribers.size) attach();
    subscribers.add(subscriber);
    subscriber(getWebLayout());
    return () => {
        subscribers.delete(subscriber);
        if (!subscribers.size) detach();
    };
}

if (import.meta.hot) {
    import.meta.hot.dispose(() => {
        if (subscribers.size) detach();
        subscribers.clear();
    });
}
