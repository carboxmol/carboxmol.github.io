/**
 * Carbox & CarboxMol — Universal PWA Lifecycle & Silent Background Sync Controller
 * Version: v0.9.9
 */

(function () {
    'use strict';

    const PWA_VERSION = 'v0.9.9';
    let swRegistration = null;
    let deferredInstallPrompt = null;

    function initPwaEngine() {
        // Enforce clean native app title 'CarboxMol' across browsers & PWA standalone windows
        document.title = 'CarboxMol';

        window.addEventListener('online', () => {
            if (swRegistration) {
                swRegistration.update().catch(() => {});
                if (navigator.serviceWorker.controller) {
                    navigator.serviceWorker.controller.postMessage({ type: 'TRIGGER_SYNC' });
                }
            }
        });

        const isLocalDev = window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1';
        if ('serviceWorker' in navigator && isLocalDev) {
            navigator.serviceWorker.getRegistrations()
                .then((regs) => regs.forEach((r) => r.unregister().catch(() => {})))
                .catch(() => {});
        } else if ('serviceWorker' in navigator) {
            let swReloadTriggered = false;
            navigator.serviceWorker.register('sw.js', { scope: './' }).then((reg) => {
                swRegistration = reg;

                reg.addEventListener('updatefound', () => {
                    const newWorker = reg.installing;
                    if (!newWorker) return;
                    newWorker.addEventListener('statechange', () => {
                        if (newWorker.state === 'installed') {
                            newWorker.postMessage({ type: 'SKIP_WAITING' });
                        }
                    });
                });

                setTimeout(() => {
                    if (navigator.onLine) reg.update().catch(() => {});
                }, 1500);

                setInterval(() => {
                    if (navigator.onLine) reg.update().catch(() => {});
                }, 60000);
            }).catch((err) => {
                console.warn('[Carbox PWA] Service Worker registration note:', err);
            });

            navigator.serviceWorker.addEventListener('message', (event) => {
                if (!event.data) return;
                if (event.data.type === 'PWA_ACTIVATED') {
                    if (event.data.version && event.data.version !== PWA_VERSION && !swReloadTriggered) {
                        swReloadTriggered = true;
                        window.location.reload();
                    }
                }
            });
        }

        document.addEventListener('visibilitychange', () => {
            if (document.visibilityState === 'visible' && navigator.onLine && swRegistration) {
                swRegistration.update().catch(() => {});
            }
        });

        window.addEventListener('beforeinstallprompt', (e) => {
            e.preventDefault();
            deferredInstallPrompt = e;
            const installBtns = document.querySelectorAll('.btn-pwa-install');
            installBtns.forEach((btn) => {
                btn.style.display = 'inline-flex';
                btn.addEventListener('click', async () => {
                    if (!deferredInstallPrompt) return;
                    deferredInstallPrompt.prompt();
                    const { outcome } = await deferredInstallPrompt.userChoice;
                    if (outcome === 'accepted') {
                        installBtns.forEach((b) => { b.style.display = 'none'; });
                    }
                    deferredInstallPrompt = null;
                }, { once: true });
            });
        });

        window.addEventListener('appinstalled', () => {
            document.querySelectorAll('.btn-pwa-install').forEach((b) => { b.style.display = 'none'; });
        });
    }

    window.CarboxPWA = {
        version: PWA_VERSION,
        isOnline: () => navigator.onLine,
        hasInstallPrompt: () => Boolean(deferredInstallPrompt),
        triggerInstall: async () => {
            if (!deferredInstallPrompt) return { available: false, outcome: 'manual' };
            deferredInstallPrompt.prompt();
            const choice = await deferredInstallPrompt.userChoice;
            if (choice && choice.outcome === 'accepted') {
                document.querySelectorAll('.btn-pwa-install').forEach((b) => { b.style.display = 'none'; });
            }
            deferredInstallPrompt = null;
            return { available: true, outcome: (choice && choice.outcome) || 'dismissed' };
        },
        checkUpdate: () => (swRegistration && navigator.onLine ? swRegistration.update() : Promise.resolve()),
        syncNow: () => {
            if (navigator.serviceWorker && navigator.serviceWorker.controller) {
                navigator.serviceWorker.controller.postMessage({ type: 'TRIGGER_SYNC' });
            }
        }
    };

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', initPwaEngine);
    } else {
        initPwaEngine();
    }
})();
