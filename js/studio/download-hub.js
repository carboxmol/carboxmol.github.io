/**
 * Cross-Platform PWA & Distribution Hub Controller
 */
import { copyTextToClipboard, safeSet, showToast } from '../core/dom.js';

export function initDownloadHub(studio = {}) {
    const s = studio || {};
    // ─── Cross-Platform Download Hub Controller ───────────────────────────
    const modalDownload = document.getElementById('modal-download-hub');
    const btnOpenDownload = document.getElementById('btn-studio-download-hub');
    const btnCloseDownload = document.getElementById('btn-close-download-modal');

    let activePlatformTab = 'web';

    function openDownloadHubModal(platform = 'web') {
        try { studio.closeModuleInspectorModal?.(true); } catch (_) {}
        activePlatformTab = platform;
        if (modalDownload) {
            modalDownload.style.display = 'flex';
            document.querySelectorAll('#download-platform-tabs .modal-tab').forEach(t => {
                t.classList.toggle('active', t.dataset.platform === platform);
            });
            renderDownloadHubContent(platform);
        }
    }

    function closeDownloadHubModal() {
        if (modalDownload) modalDownload.style.display = 'none';
    }

    if (btnOpenDownload) btnOpenDownload.addEventListener('click', () => openDownloadHubModal('web'));
    if (btnCloseDownload) btnCloseDownload.addEventListener('click', closeDownloadHubModal);
    if (modalDownload) {
        modalDownload.addEventListener('click', (e) => {
            if (e.target === modalDownload) closeDownloadHubModal();
        });
    }

    document.querySelectorAll('#download-platform-tabs .modal-tab').forEach(tab => {
        tab.addEventListener('click', () => {
            document.querySelectorAll('#download-platform-tabs .modal-tab').forEach(t => t.classList.remove('active'));
            tab.classList.add('active');
            activePlatformTab = tab.dataset.platform;
            renderDownloadHubContent(activePlatformTab);
        });
    });

    if (typeof s.onLanguageChange === 'function') {
        s.onLanguageChange(() => {
            if (modalDownload && modalDownload.style.display !== 'none') {
                renderDownloadHubContent(activePlatformTab);
            }
        });
    }

    let deferredPwaPrompt = null;
    window.addEventListener('beforeinstallprompt', (e) => {
        e.preventDefault();
        deferredPwaPrompt = e;
    });

    window.triggerStudioPwaInstall = async function() {
        if (window.CarboxPWA && typeof window.CarboxPWA.triggerInstall === 'function' && window.CarboxPWA.hasInstallPrompt?.()) {
            const res = await window.CarboxPWA.triggerInstall();
            if (res && res.outcome === 'accepted') {
                showToast('CarboxMol PWA installed successfully!', 'success');
            }
            return;
        }
        if (deferredPwaPrompt) {
            deferredPwaPrompt.prompt();
            const choice = await deferredPwaPrompt.userChoice;
            deferredPwaPrompt = null;
            if (choice && choice.outcome === 'accepted') {
                showToast('CarboxMol PWA installed successfully!', 'success');
            }
        } else {
            const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
            const msg = isIOS
                ? 'Safari (iOS/iPadOS): Tap Share (↑) → "Add to Home Screen" → CarboxMol.'
                : 'Use your browser menu: "Install CarboxMol" (Chrome/Edge) or "File → Add to Dock" (macOS Safari).';
            showToast(msg, 'info');
        }
    };

    function renderDownloadHubContent(platform = 'web') {
        const container = document.getElementById('download-platform-content');
        if (!container) return;
        const tr = (k, v) => (typeof s.t === 'function' ? s.t(k, v) : k);

        const platforms = {
            web: {
                title: tr('dl_web_title'),
                badge: tr('dl_web_badge'),
                content: `
                    <div style="margin-bottom: 12px; font-size: 12px; color: #cbd5e1; line-height: 1.6;">
                        ${tr('dl_web_p1')}
                    </div>
                    <div style="display: flex; gap: 8px; flex-wrap: wrap; margin-bottom: 12px;">
                        <button type="button" onclick="window.triggerStudioPwaInstall()" class="chip-btn primary" style="padding: 8px 16px; font-weight: 700; background: linear-gradient(135deg, #10b981, #06b6d4); color: #fff; border: none; cursor: pointer;">
                            <i class="fa-solid fa-mobile-screen-button"></i> ${tr('dl_web_btn_install')}
                        </button>
                        <a href="downloads.html" class="chip-btn" style="text-decoration: none; padding: 8px 14px;">
                            <i class="fa-solid fa-book-open"></i> ${tr('dl_web_btn_guide')}
                        </a>
                    </div>
                    <div style="font-size: 11px; color: #94a3b8; line-height: 1.6;">
                        ${tr('dl_web_p2')}
                    </div>
                `
            },
            desktop_pwa: {
                title: tr('dl_desk_title'),
                badge: tr('dl_desk_badge'),
                content: `<div style="font-size: 12px; color: #cbd5e1; line-height: 1.7;">${tr('dl_desk_body')}</div>`
            },
            mobile_pwa: {
                title: tr('dl_mob_title'),
                badge: tr('dl_mob_badge'),
                content: `<div style="font-size: 12px; color: #cbd5e1; line-height: 1.7;">${tr('dl_mob_body')}</div>`
            },
            python: {
                title: tr('dl_py_title'),
                badge: 'Python 3.9–3.14',
                content: `
                    <div style="margin-bottom: 10px; font-size: 12px; color: #cbd5e1; line-height: 1.6;">
                        ${tr('dl_py_p1')}
                    </div>
                    <div style="background: #020617; border: 1px solid #334155; border-radius: 6px; padding: 10px; margin-bottom: 12px; font-family: var(--font-mono); font-size: 11.5px; color: #38bdf8; display: flex; justify-content: space-between; align-items: center; gap: 8px; overflow-x: auto;" dir="ltr">
                        <code>git clone https://github.com/project-carbox/carbox.git &amp;&amp; cd carbox &amp;&amp; pip install -e .</code>
                        <button type="button" class="chip-btn" id="btn-dl-copy-git" aria-label="Copy install command"><i class="fa-solid fa-copy"></i></button>
                    </div>
                    <div style="font-size: 11px; color: #94a3b8; line-height: 1.6;">
                        ${tr('dl_py_p2')}
                    </div>
                `
            }
        };

        const current = platforms[platform] || platforms.web;
        container.innerHTML = `
            <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 12px; border-bottom: 1px solid var(--border-color); padding-bottom: 8px; gap: 8px; flex-wrap: wrap;">
                <h3 style="font-size: 14px; font-weight: 700; color: #fff; margin: 0;">${current.title}</h3>
                <span style="background: rgba(16,185,129,0.2); color: #34d399; font-size: 10px; font-weight: 700; padding: 2px 8px; border-radius: 12px; border: 1px solid #10b981;">${current.badge}</span>
            </div>
            ${current.content}
        `;
        const copyGitBtn = container.querySelector('#btn-dl-copy-git');
        if (copyGitBtn) {
            copyGitBtn.addEventListener('click', async () => {
                const ok = await copyTextToClipboard('git clone https://github.com/project-carbox/carbox.git && cd carbox && pip install -e .');
                showToast(ok ? 'Install command copied to clipboard!' : 'Clipboard access denied.', ok ? 'success' : 'warning');
            });
        }
    }


    return { closeDownloadHubModal };
}
