/**
 * Cross-Platform PWA & Distribution Hub Controller
 */
import { safeSet, showToast } from '../core/dom.js';

export function initDownloadHub(studio) {
    // ─── Cross-Platform Download Hub Controller ───────────────────────────
    const modalDownload = document.getElementById('modal-download-hub');
    const btnOpenDownload = document.getElementById('btn-studio-download-hub');
    const btnCloseDownload = document.getElementById('btn-close-download-modal');

    function openDownloadHubModal(platform = 'web') {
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
            renderDownloadHubContent(tab.dataset.platform);
        });
    });

    let deferredPwaPrompt = null;
    window.addEventListener('beforeinstallprompt', (e) => {
        e.preventDefault();
        deferredPwaPrompt = e;
    });

    window.triggerStudioPwaInstall = async function() {
        if (deferredPwaPrompt) {
            deferredPwaPrompt.prompt();
            const choice = await deferredPwaPrompt.userChoice;
            deferredPwaPrompt = null;
            if (choice && choice.outcome === 'accepted') {
                showToast('CarboxMol PWA installed successfully!', 'success');
            }
        } else {
            showToast('Use your browser menu: "Install CarboxMol" (Chrome/Edge) or "Add to Dock / Home Screen" (Safari).', 'info');
        }
    };

    function renderDownloadHubContent(platform = 'web') {
        const container = document.getElementById('download-platform-content');
        if (!container) return;

        const platforms = {
            web: {
                title: 'CarboxMol Web Studio & Progressive Web App (PWA)',
                badge: 'Zero-Install Web App',
                content: `
                    <div style="margin-bottom: 12px; font-size: 12px; color: #cbd5e1; line-height: 1.6;">
                        <strong>CarboxMol</strong> runs natively in modern browsers using WebGL2 and installs as a lightweight <strong>Progressive Web App (PWA)</strong> across macOS, Windows, Linux, iOS, and Android — no standalone desktop installer is required.
                    </div>
                    <div style="display: flex; gap: 8px; flex-wrap: wrap; margin-bottom: 12px;">
                        <button type="button" onclick="window.triggerStudioPwaInstall()" class="chip-btn primary" style="padding: 8px 16px; font-weight: 700; background: linear-gradient(135deg, #10b981, #06b6d4); color: #fff; border: none; cursor: pointer;">
                            <i class="fa-solid fa-mobile-screen-button"></i> Install CarboxMol as PWA
                        </button>
                        <a href="downloads.html" class="chip-btn" style="text-decoration: none; padding: 8px 14px;">
                            <i class="fa-solid fa-book-open"></i> Open PWA &amp; Access Guide
                        </a>
                    </div>
                    <div style="font-size: 11px; color: #94a3b8; line-height: 1.6;">
                        Instant RCSB / PDBe / PDB-REDO streaming, real-time 2mFo-DFc &amp; mFo-DFc carving, CXL macro automation, and offline PWA asset caching.
                    </div>
                `
            },
            desktop_pwa: {
                title: 'Install CarboxMol PWA on Desktop (macOS · Windows · Linux)',
                badge: 'Chrome · Edge · Safari',
                content: `
                    <div style="font-size: 12px; color: #cbd5e1; line-height: 1.7;">
                        <strong>Chrome / Edge / Brave (macOS, Windows, Linux):</strong><br>
                        1. Open <code>https://carboxmol.github.io/studio.html</code>.<br>
                        2. Click the <strong>Install CarboxMol</strong> icon in the address bar (or menu → <em>Install CarboxMol</em>).<br><br>
                        <strong>Safari on macOS (Sonoma / Sequoia+):</strong><br>
                        1. Open <code>https://carboxmol.github.io/studio.html</code> in Safari.<br>
                        2. Choose <strong>File → Add to Dock…</strong> to pin CarboxMol as a clean app window with its official high-DPI icon.
                    </div>
                `
            },
            mobile_pwa: {
                title: 'Install CarboxMol PWA on Phones & Tablets (iOS · Android)',
                badge: 'iOS · iPadOS · Android',
                content: `
                    <div style="font-size: 12px; color: #cbd5e1; line-height: 1.7;">
                        <strong>iPhone &amp; iPad (Safari):</strong><br>
                        1. Tap the <strong>Share</strong> button in Safari.<br>
                        2. Select <strong>Add to Home Screen</strong> and confirm <strong>CarboxMol</strong>.<br><br>
                        <strong>Android (Chrome / Edge / Samsung Internet):</strong><br>
                        1. Tap the browser menu (<strong>⋮</strong>) and choose <strong>Install app</strong> or <strong>Add to Home screen</strong>.
                    </div>
                `
            },
            python: {
                title: 'Carbox Computational Python Engine (CLI — Pre-Release Source)',
                badge: 'Python 3.9–3.14',
                content: `
                    <div style="margin-bottom: 10px; font-size: 12px; color: #cbd5e1; line-height: 1.6;">
                        The companion <strong>Carbox</strong> computational engine (<code>carbox-xtal</code>) is currently in pre-release pending manuscript publication. Collaborators with repository access can install it directly from source:
                    </div>
                    <div style="background: #020617; border: 1px solid #334155; border-radius: 6px; padding: 10px; margin-bottom: 12px; font-family: var(--font-mono); font-size: 11.5px; color: #38bdf8; display: flex; justify-content: space-between; align-items: center; gap: 8px;">
                        <code>git clone https://github.com/project-carbox/carbox.git &amp;&amp; cd carbox &amp;&amp; pip install -e .</code>
                        <button class="chip-btn" onclick="navigator.clipboard.writeText('git clone https://github.com/project-carbox/carbox.git && cd carbox && pip install -e .'); showToast('Copied to clipboard!', 'info');"><i class="fa-solid fa-copy"></i></button>
                    </div>
                    <div style="font-size: 11px; color: #94a3b8; line-height: 1.6;">
                        <strong>Verified Carbox CLI Entrypoints:</strong><br>
                        • <code>carbox --version</code> — Print installed Carbox engine version.<br>
                        • <code>carbox analyze 1OEW</code> — Run full carboxyl screening, pKa &amp; validation analysis.<br>
                        • <code>carbox density 3X2M</code> — Compute real-space electron density correlation.<br>
                        • <code>carbox refine 1OEW</code> — Generate REFMAC5 / Servalcat external restraint directives.
                    </div>
                `
            }
        };

        const current = platforms[platform] || platforms.web;
        container.innerHTML = `
            <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 12px; border-bottom: 1px solid var(--border-color); padding-bottom: 8px;">
                <h3 style="font-size: 14px; font-weight: 700; color: #fff; margin: 0;">${current.title}</h3>
                <span style="background: rgba(16,185,129,0.2); color: #34d399; font-size: 10px; font-weight: 700; padding: 2px 8px; border-radius: 12px; border: 1px solid #10b981;">${current.badge}</span>
            </div>
            ${current.content}
        `;
    }


    return { closeDownloadHubModal };
}
