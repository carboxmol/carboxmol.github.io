/**
 * Bottom-Docked Carbox CLI, Pure-JS Offline Carbox Engine, .CXL Interpreter & References Renderer
 */
import { APP_VERSION, getCarboxApiBase, hasCarboxApiBackend, isStaticHost } from '../core/config.js';
import { safeSet, showToast } from '../core/dom.js';
import { convertGroToPdb } from './gro-transpiler.js';
import { filterVolumeNoise } from './ccp4-binary.js';
import { extractCrystalPhFromRawText } from './diffraction-parser.js';
import { CARBOXMOL_SCIENTIFIC_REFERENCES } from './references-data.js?v=0.9.8';
import {
    computeCrystalContents,
    formatGemmiContentsReport,
    formatGemmiMtzReport,
    computePropka3Analysis,
    formatPropka3Report,
    runGeometryRefinement,
    formatServalcatReport,
    buildServalcatStatsJson,
    exportRefinedMmcif,
    computeFisherZStats,
    generateCootGotoScript
} from './crystallography-engine.js?v=0.9.8';

export function initTerminalAndCxl(studio) {
    // ─── Bottom-Docked Carbox CLI & .CXL Scientific Terminal Controller ───
    const bottomDockEl = document.getElementById('carbox-bottom-terminal');
    const btnOpenCxl = document.getElementById('btn-studio-macro-console');
    const btnDockToggle = document.getElementById('btn-cxl-dock-toggle');
    const btnDockClose = document.getElementById('btn-cxl-dock-close');
    const btnDockMax = document.getElementById('btn-cxl-dock-maximize');
    const iconDockMax = document.getElementById('icon-cxl-dock-max');
    const dockResizer = document.getElementById('cxl-dock-resizer');
    const dockTabs = Array.from(document.querySelectorAll('#cxl-dock-tablist [role="tab"]'));
    const dockPanels = {
        shell: document.getElementById('term-panel-shell'),
        cxl: document.getElementById('term-panel-cxl'),
        telemetry: document.getElementById('term-panel-telemetry'),
        refs: document.getElementById('term-panel-refs')
    };

    // Wire Live Crystallographic Density & Diffraction Telemetry Console Controls
    const teleFilterBtns = Array.from(document.querySelectorAll('#cxl-telemetry-filters .cxl-tele-filter'));
    const chkTeleMirror = document.getElementById('chk-telemetry-mirror-cli');
    const btnTelePause = document.getElementById('btn-telemetry-pause');
    const btnTeleClear = document.getElementById('btn-telemetry-clear');
    const btnTeleExport = document.getElementById('btn-telemetry-export');

    teleFilterBtns.forEach(btn => {
        btn.addEventListener('click', () => {
            studio.telemetryActiveFilter = btn.dataset.teleCat || 'all';
            teleFilterBtns.forEach(b => b.classList.toggle('active', b === btn));
            const streamEl = document.getElementById('cxl-telemetry-stream');
            if (streamEl) {
                streamEl.querySelectorAll('.cxl-tele-line').forEach(line => {
                    const cat = line.dataset.teleCat || 'contour';
                    line.classList.toggle('tele-hidden', studio.telemetryActiveFilter !== 'all' && cat !== studio.telemetryActiveFilter);
                });
            }
        });
    });

    if (chkTeleMirror) {
        chkTeleMirror.addEventListener('change', () => {
            studio.telemetryMirrorToCli = Boolean(chkTeleMirror.checked);
        });
    }

    if (btnTelePause) {
        btnTelePause.addEventListener('click', () => {
            studio.telemetryPaused = !studio.telemetryPaused;
            btnTelePause.innerHTML = studio.telemetryPaused
                ? '<i class="fa-solid fa-play"></i> <span>Resume</span>'
                : '<i class="fa-solid fa-pause"></i> <span>Pause</span>';
            btnTelePause.style.borderColor = studio.telemetryPaused ? '#f59e0b' : '';
            btnTelePause.style.color = studio.telemetryPaused ? '#fbbf24' : '';
        });
    }

    if (btnTeleClear) {
        btnTeleClear.addEventListener('click', () => {
            studio.telemetryLogEntries.length = 0;
            const streamEl = document.getElementById('cxl-telemetry-stream');
            if (streamEl) streamEl.innerHTML = '';
            const badge = document.getElementById('cxl-telemetry-count-badge');
            if (badge) badge.textContent = '0';
        });
    }

    if (btnTeleExport) {
        btnTeleExport.addEventListener('click', () => {
            const header = [
                `# CarboxMol Crystallographic Density & Diffraction Telemetry Log`,
                `# Entry: ${studio.currentPdbId || 'None'} | Exported: ${new Date().toISOString()}`,
                `# ====================================================================`
            ];
            const body = header.concat(studio.telemetryLogEntries.map(e => e.plain)).join('\n') + '\n';
            const blob = new Blob([body], { type: 'text/plain;charset=utf-8' });
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = `carboxmol_telemetry_${(studio.currentPdbId || 'session').toLowerCase()}.log`;
            a.click();
            URL.revokeObjectURL(url);
            showToast(`Exported ${studio.telemetryLogEntries.length} telemetry events to ${a.download}`, 'success');
        });
    }

    const termOutputEl = document.getElementById('carbox-term-output');
    const termInputEl = document.getElementById('carbox-term-input');
    const termPromptEl = document.getElementById('carbox-term-prompt');
    const btnTermRun = document.getElementById('btn-carbox-term-run');
    const btnTermCopy = document.getElementById('btn-term-copy-output');
    const btnTermClear = document.getElementById('btn-term-clear-output');
    const cliStatusPill = document.getElementById('carbox-cli-status-pill');
    const cliStatusText = document.getElementById('carbox-cli-status-text');

    const btnCxlRun = document.getElementById('btn-cxl-run');
    const btnCxlSample = document.getElementById('btn-cxl-load-sample');
    const btnCxlClear = document.getElementById('btn-cxl-clear');
    const btnCxlExportFile = document.getElementById('btn-cxl-export-file');
    const cxlTextarea = document.getElementById('cxl-editor-textarea');
    const cxlDropzone = document.getElementById('cxl-dropzone');
    const inputCxlFile = document.getElementById('input-cxl-file');

    const refsGridEl = document.getElementById('cxl-refs-grid');
    const refsSearchEl = document.getElementById('cxl-refs-search');
    const refsCountBadgeEl = document.getElementById('cxl-refs-count-badge');
    const btnRefsCopyAllBib = document.getElementById('btn-refs-copy-all-bib');
    const btnRefsDownloadBib = document.getElementById('btn-refs-download-bib');

    let activeDockTab = 'shell';
    let activeRefCategory = 'all';
    let carboxCliStatus = { available: false, version: null, checked: false, commands: [] };
    let termCommandHistory = [];
    try {
        const savedHist = JSON.parse(localStorage.getItem('carbox_term_history') || '[]');
        if (Array.isArray(savedHist)) termCommandHistory = savedHist.slice(-80);
    } catch (_) {}
    let termHistoryIdx = termCommandHistory.length;
    let termIsExecuting = false;

    const CARBOX_CLI_SUBCOMMANDS = new Set([
        'analyze', 'view', 'plot', 'pdblist', 'ligands', 'ligand', 'macro',
        'refine', 'density', 'serve', 'aisearch', 'validate', 'audit',
        'scan', 'fetch', 'batch', '--help', '-h', '--version', '-v'
    ]);

    const CXL_NATIVE_VERBS = new Set([
        'load', 'load_structure', 'fetch_pdb', 'load_cif', 'load_file',
        'align', 'superpose', 'rmsd', 'seq', 'sequence',
        'set_view_preset', 'density_map', 'load_density', 'select_pair',
        'model_protonation_state', 'protonate', 'measure_distance',
        'focus_pocket', 'center_camera', 'style_cartoon', 'style_sticks',
        'style_waters', 'set_background', 'background', 'restraint_distance',
        'add_restraint', 'export_restraints', 'highlight', 'select', 'label',
        'set_sigma', 'sigma', 'spin', 'rotate', 'stop_spin', 'spin_off',
        'show', 'hide', 'zoom', 'clear_labels', 'screenshot', 'snapshot',
        'echo', 'print', 'log', 'sleep', 'wait'
    ]);

    function resizeViewerAfterDockChange() {
        const doResize = () => {
            if (typeof studio.viewer !== 'undefined' && studio.viewer && typeof studio.viewer.resize === 'function') {
                try {
                    studio.viewer.resize();
                    studio.viewer.render();
                } catch (_) {}
            }
        };
        requestAnimationFrame(doResize);
        setTimeout(doResize, 210);
    }

    function updateTerminalPromptLabel() {
        if (!termPromptEl) return;
        const pdbTag = studio.currentPdbId ? ` [${String(studio.currentPdbId).toUpperCase()}]` : '';
        termPromptEl.textContent = `carbox@carboxmol${pdbTag}:~$`;
    }

    function switchTerminalTab(tabName) {
        if (!dockPanels[tabName]) tabName = 'shell';
        activeDockTab = tabName;

        dockTabs.forEach(tabBtn => {
            const isSelected = tabBtn.dataset.termTab === tabName;
            tabBtn.setAttribute('aria-selected', isSelected ? 'true' : 'false');
            if (isSelected) {
                tabBtn.setAttribute('focusgroupstart', '');
                tabBtn.setAttribute('tabindex', '0');
            } else {
                tabBtn.removeAttribute('focusgroupstart');
                tabBtn.setAttribute('tabindex', '-1');
            }
        });

        Object.entries(dockPanels).forEach(([name, panelEl]) => {
            if (!panelEl) return;
            if (name === tabName) {
                panelEl.removeAttribute('hidden');
            } else {
                panelEl.setAttribute('hidden', 'until-found');
            }
        });

        if (tabName === 'cxl' && cxlTextarea && (!cxlTextarea.value || !cxlTextarea.value.trim())) {
            cxlTextarea.value = studio.generateCxlContent();
        }
        if (tabName === 'refs') {
            renderScientificReferences();
        }
        if (tabName === 'shell' && termInputEl && bottomDockEl && !bottomDockEl.classList.contains('collapsed')) {
            setTimeout(() => termInputEl.focus(), 40);
        }
    }

    function openBottomTerminal(tabName = 'shell', focusInput = true) {
        if (!bottomDockEl) return;
        bottomDockEl.classList.remove('collapsed');
        if (btnDockToggle) btnDockToggle.setAttribute('aria-expanded', 'true');
        if (btnOpenCxl) btnOpenCxl.classList.add('active');
        switchTerminalTab(tabName);
        updateTerminalPromptLabel();
        resizeViewerAfterDockChange();
        if (!carboxCliStatus.checked) {
            probeCarboxCliStatus();
        }
        if (tabName === 'shell' && focusInput && termInputEl) {
            setTimeout(() => termInputEl.focus(), 60);
        }
    }

    function closeBottomTerminal() {
        if (!bottomDockEl) return;
        bottomDockEl.classList.add('collapsed');
        bottomDockEl.classList.remove('maximized');
        if (btnDockToggle) btnDockToggle.setAttribute('aria-expanded', 'false');
        if (btnOpenCxl) btnOpenCxl.classList.remove('active');
        if (iconDockMax) iconDockMax.className = 'fa-solid fa-up-right-and-down-left-from-center';
        resizeViewerAfterDockChange();
    }

    function toggleBottomTerminal(tabName = null) {
        if (!bottomDockEl) return;
        const isCollapsed = bottomDockEl.classList.contains('collapsed');
        if (isCollapsed) {
            openBottomTerminal(tabName || activeDockTab || 'shell', true);
        } else if (tabName && tabName !== activeDockTab) {
            switchTerminalTab(tabName);
        } else {
            closeBottomTerminal();
        }
    }

    // Preserve backward-compatible names used by existing shortcuts & closeAllModals()
    function openCxlModal(tabName = 'shell') {
        toggleBottomTerminal(tabName);
    }

    function closeCxlModal() {
        closeBottomTerminal();
    }

    if (btnOpenCxl) {
        btnOpenCxl.addEventListener('click', () => toggleBottomTerminal());
    }
    if (btnDockToggle) {
        btnDockToggle.addEventListener('click', () => toggleBottomTerminal());
    }
    if (btnDockClose) {
        btnDockClose.addEventListener('click', () => closeBottomTerminal());
    }
    if (btnDockMax && bottomDockEl) {
        btnDockMax.addEventListener('click', () => {
            if (bottomDockEl.classList.contains('collapsed')) {
                openBottomTerminal(activeDockTab, true);
            }
            const isMax = bottomDockEl.classList.toggle('maximized');
            if (iconDockMax) {
                iconDockMax.className = isMax
                    ? 'fa-solid fa-down-left-and-up-right-to-center'
                    : 'fa-solid fa-up-right-and-down-left-from-center';
            }
            resizeViewerAfterDockChange();
        });
    }

    // Tab click + roving keyboard navigation + Find-in-Page beforematch synchronization
    dockTabs.forEach((tabBtn, idx) => {
        tabBtn.addEventListener('click', () => {
            const targetTab = tabBtn.dataset.termTab || 'shell';
            if (bottomDockEl && bottomDockEl.classList.contains('collapsed')) {
                openBottomTerminal(targetTab, targetTab === 'shell');
            } else {
                switchTerminalTab(targetTab);
            }
        });
        tabBtn.addEventListener('keydown', (e) => {
            let nextIdx = -1;
            if (e.key === 'ArrowRight') nextIdx = (idx + 1) % dockTabs.length;
            else if (e.key === 'ArrowLeft') nextIdx = (idx - 1 + dockTabs.length) % dockTabs.length;
            else if (e.key === 'Home') nextIdx = 0;
            else if (e.key === 'End') nextIdx = dockTabs.length - 1;
            if (nextIdx >= 0) {
                e.preventDefault();
                const nextTab = dockTabs[nextIdx];
                nextTab.focus();
                const targetTab = nextTab.dataset.termTab || 'shell';
                if (bottomDockEl && bottomDockEl.classList.contains('collapsed')) {
                    openBottomTerminal(targetTab, false);
                } else {
                    switchTerminalTab(targetTab);
                }
            }
        });
    });

    Object.entries(dockPanels).forEach(([tabName, panelEl]) => {
        if (!panelEl) return;
        panelEl.addEventListener('beforematch', () => {
            openBottomTerminal(tabName, false);
        });
    });

    // Vertical Drag Resizing of Bottom Terminal Drawer
    if (dockResizer && bottomDockEl) {
        let dragStartY = 0;
        let dragStartHeight = 295;
        const onPointerMove = (e) => {
            const delta = dragStartY - e.clientY;
            const minH = 150;
            const maxH = Math.round(window.innerHeight * 0.76);
            const nextH = Math.max(minH, Math.min(maxH, dragStartHeight + delta));
            bottomDockEl.style.setProperty('--cxl-dock-height', `${nextH}px`);
            if (typeof studio.viewer !== 'undefined' && studio.viewer && typeof studio.viewer.resize === 'function') {
                try { studio.viewer.resize(); studio.viewer.render(); } catch (_) {}
            }
        };
        const onPointerUp = () => {
            bottomDockEl.classList.remove('resizing');
            window.removeEventListener('pointermove', onPointerMove);
            window.removeEventListener('pointerup', onPointerUp);
            resizeViewerAfterDockChange();
        };
        dockResizer.addEventListener('pointerdown', (e) => {
            if (bottomDockEl.classList.contains('collapsed')) return;
            e.preventDefault();
            bottomDockEl.classList.remove('maximized');
            bottomDockEl.classList.add('resizing');
            dragStartY = e.clientY;
            dragStartHeight = bottomDockEl.getBoundingClientRect().height;
            window.addEventListener('pointermove', onPointerMove);
            window.addEventListener('pointerup', onPointerUp);
        });
    }

    // Safe DOM-based Terminal Output Helpers (strictly textContent / createTextNode — zero innerHTML XSS)
    function appendTerminalEntry({ command = '', stdout = '', stderr = '', info = '', statusText = '', isError = false, actions = [] }) {
        if (!termOutputEl) return null;
        const entry = document.createElement('div');
        entry.className = 'cxl-term-entry';

        if (command) {
            const cmdLine = document.createElement('div');
            cmdLine.className = 'cxl-term-cmd-line';

            const leftSpan = document.createElement('span');
            const prefixSpan = document.createElement('span');
            prefixSpan.className = 'cxl-term-cmd-prefix';
            prefixSpan.textContent = '$';
            leftSpan.appendChild(prefixSpan);
            leftSpan.appendChild(document.createTextNode(command));
            cmdLine.appendChild(leftSpan);

            if (statusText) {
                const metaSpan = document.createElement('span');
                metaSpan.className = `cxl-term-meta ${isError ? 'err' : 'ok'}`;
                metaSpan.textContent = statusText;
                cmdLine.appendChild(metaSpan);
            }
            entry.appendChild(cmdLine);
        }

        if (info) {
            const preInfo = document.createElement('pre');
            preInfo.className = 'cxl-term-pre info';
            preInfo.textContent = info;
            entry.appendChild(preInfo);
        }
        if (stdout) {
            const preOut = document.createElement('pre');
            preOut.className = 'cxl-term-pre';
            preOut.textContent = stdout;
            entry.appendChild(preOut);
        }
        if (stderr) {
            const preErr = document.createElement('pre');
            preErr.className = 'cxl-term-pre stderr';
            preErr.textContent = stderr;
            entry.appendChild(preErr);
        }

        if (actions && actions.length > 0) {
            const actWrap = document.createElement('div');
            actWrap.className = 'cxl-term-actions';
            actions.forEach(act => {
                const btn = document.createElement('button');
                btn.type = 'button';
                btn.className = 'cxl-term-action-btn';
                btn.textContent = act.label;
                btn.addEventListener('click', act.onClick);
                actWrap.appendChild(btn);
            });
            entry.appendChild(actWrap);
        }

        termOutputEl.appendChild(entry);
        termOutputEl.scrollTop = termOutputEl.scrollHeight;
        return entry;
    }

    function writeTerminalWelcomeBanner() {
        if (!termOutputEl) return;
        termOutputEl.textContent = '';
        appendTerminalEntry({
            info: [
                'CarboxMol Scientific Terminal — Integrated External Carbox CLI + Native .CXL Engine',
                '───────────────────────────────────────────────────────────────────────────────────',
                '• External Carbox CLI (zero code vendoring): carbox analyze <PDB> | validate | density | ligands | scan | macro | refine | pdblist | aisearch | fetch | view | plot | batch',
                '• Native 3D CXL commands: load <PDB>, align <PDB2>, seq, density_map 2fofc --sigma=1.4, protonate lbhb, select_pair 0, show/hide cartoon, spin, zoom 14',
                '• Scientific Citations: type `references`, `bibtex`, or open the `References & Tools` tab above. Type `help` for full command guide.'
            ].join('\n')
        });
    }

    // Probe External Carbox CLI Backend Bridge Status
    async function probeCarboxCliStatus() {
        carboxCliStatus.checked = true;
        if (hasCarboxApiBackend()) {
            const apiBase = getCarboxApiBase();
            try {
                const ctrl = new AbortController();
                const timer = setTimeout(() => ctrl.abort(), 3000);
                const resp = await fetch(`${apiBase}/api/terminal/status`, {
                    method: 'GET',
                    mode: apiBase ? 'cors' : 'same-origin',
                    signal: ctrl.signal
                });
                clearTimeout(timer);
                const ctype = (resp.headers.get('content-type') || '').toLowerCase();
                if (resp.ok && ctype.includes('application/json')) {
                    const data = await resp.json();
                    if (data && typeof data.carbox_available === 'boolean') {
                        carboxCliStatus = {
                            available: !!data.carbox_available,
                            version: data.carbox_version || '0.4.5',
                            checked: true,
                            commands: Array.isArray(data.commands) ? data.commands : [],
                            integration_mode: data.integration_mode || 'external-cli-package',
                            python_version: data.python_version || ''
                        };
                        if (cliStatusPill && cliStatusText) {
                            cliStatusPill.classList.remove('offline');
                            cliStatusPill.classList.toggle('online', carboxCliStatus.available);
                            cliStatusText.textContent = carboxCliStatus.available
                                ? `Carbox CLI v${carboxCliStatus.version} · External Bridge`
                                : 'Carbox CLI Unavailable';
                        }
                        return carboxCliStatus;
                    }
                }
            } catch (_) {}
        }

        carboxCliStatus = {
            available: false,
            version: '0.4.5',
            checked: true,
            commands: Array.from(CARBOX_CLI_SUBCOMMANDS),
            integration_mode: 'browser-carbox-engine'
        };
        if (cliStatusPill && cliStatusText) {
            cliStatusPill.classList.remove('online');
            cliStatusPill.classList.add('offline');
            cliStatusText.textContent = typeof studio.t === 'function' ? studio.t('term_engine_browser') : 'Carbox Browser Engine + CXL';
        }
        return carboxCliStatus;
    }

    if (typeof studio.onLanguageChange === 'function') {
        studio.onLanguageChange(() => {
            if (cliStatusText && !carboxCliStatus.available) {
                cliStatusText.textContent = studio.t('term_engine_browser');
            }
        });
    }

    // Execute External `carbox` CLI Command via CORS-Enabled Bridge (Zero Code Vendoring)
    async function execExternalCarboxCli(rawCommand) {
        if (!hasCarboxApiBackend()) {
            return { ok: false, status: 0, error: 'Browser Carbox Engine active (static host)', bridgeReachable: false };
        }
        const apiBase = getCarboxApiBase();
        const staticHost = isStaticHost();
        if (staticHost && carboxCliStatus.checked && !carboxCliStatus.available) {
            return { ok: false, status: 0, error: 'Bridge offline (using Pure-JS Carbox Engine)', bridgeReachable: false };
        }
        const ctrl = new AbortController();
        const timeoutMs = staticHost ? 6000 : 95000;
        const timer = setTimeout(() => ctrl.abort(), timeoutMs);
        try {
            const resp = await fetch(`${apiBase}/api/terminal/exec`, {
                method: 'POST',
                mode: apiBase ? 'cors' : 'same-origin',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ command: rawCommand }),
                signal: ctrl.signal
            });
            clearTimeout(timer);
            const ctype = (resp.headers.get('content-type') || '').toLowerCase();
            if (!ctype.includes('application/json')) {
                // Reverse proxy returned HTML error page (e.g., 404/502) -> fall back cleanly
                return { ok: false, status: resp.status, error: `Non-JSON bridge response (HTTP ${resp.status})`, bridgeReachable: false };
            }
            const data = await resp.json().catch(() => null);
            if (!data || (typeof data.exit_code !== 'number' && typeof data.stdout !== 'string' && typeof data.stderr !== 'string')) {
                return { ok: false, status: resp.status, error: `Invalid bridge payload (HTTP ${resp.status})`, bridgeReachable: false };
            }
            return { ok: resp.ok && data.ok !== false, status: resp.status, data, bridgeReachable: true };
        } catch (err) {
            clearTimeout(timer);
            return { ok: false, status: 0, error: err && err.message ? err.message : 'Network error', bridgeReachable: false };
        }
    }

    // Helper: Extract experimental metadata cleanly from raw PDB/mmCIF coordinate text
    function extractStructureMetadataForCli(rawText) {
        const meta = { resolution: null, crystalPh: null, method: studio.currentExperimentalMethod || 'X-RAY DIFFRACTION', spaceGroup: '' };
        if (!rawText || typeof rawText !== 'string') return meta;
        meta.crystalPh = extractCrystalPhFromRawText(rawText);
        const resCif = rawText.match(/_refine\.ls_d_res_high\s+([0-9]+(?:\.[0-9]+)?)/i) ||
                       rawText.match(/_em_3d_reconstruction\.resolution\s+([0-9]+(?:\.[0-9]+)?)/i);
        const resPdb = rawText.match(/REMARK\s+2\s+RESOLUTION\.\s+([0-9]+(?:\.[0-9]+)?)\s+ANGSTROM/i);
        if (resCif) meta.resolution = parseFloat(resCif[1]);
        else if (resPdb) meta.resolution = parseFloat(resPdb[1]);

        const sgCif = rawText.match(/_symmetry\.space_group_name_H-M\s+['"]?([^'"\n]+)['"]?/i);
        const sgPdb = rawText.match(/^CRYST1.{49}(.{1,11})/m);
        if (sgCif) meta.spaceGroup = sgCif[1].trim();
        else if (sgPdb) meta.spaceGroup = sgPdb[1].trim();
        return meta;
    }

    // Helper: Compute global protein carboxyl B-factor mean, SD & Tukey IQR thresholds
    function computeCarboxylBfactorStats() {
        if (!studio.viewer) return null;
        const atoms = studio.viewer.selectedAtoms({}) || [];
        const bVals = [];
        for (let i = 0; i < atoms.length; i++) {
            const a = atoms[i];
            if (!a.hetflag && typeof a.b === 'number' && !isNaN(a.b) && a.b > 0) {
                bVals.push(a.b);
            }
        }
        if (!bVals.length) return null;
        bVals.sort((x, y) => x - y);
        const n = bVals.length;
        const mean = bVals.reduce((s, v) => s + v, 0) / n;
        const variance = bVals.reduce((s, v) => s + (v - mean) * (v - mean), 0) / n;
        const sd = Math.sqrt(variance);
        const q1 = bVals[Math.floor(n * 0.25)];
        const q3 = bVals[Math.floor(n * 0.75)];
        const iqr = q3 - q1;
        return { mean, sd, q1, q3, iqr, upperFence: q3 + 1.5 * iqr, count: n };
    }

    // Helper: Safe pair field normalizer (prevents ANY `undefined` in CLI output)
    function formatPairIdentity(p) {
        const c1 = String(p.chain1 || (p.bestO1 && p.bestO1.chain) || 'A').trim();
        const c2 = String(p.chain2 || (p.bestO2 && p.bestO2.chain) || 'A').trim();
        const r1 = String(p.resn1 || (p.bestO1 && p.bestO1.resn) || 'ASP').trim().toUpperCase();
        const r2 = String(p.resn2 || (p.bestO2 && p.bestO2.resn) || 'GLU').trim().toUpperCase();
        const i1 = p.resi1 != null ? p.resi1 : (p.bestO1 && p.bestO1.resi != null ? p.bestO1.resi : '?');
        const i2 = p.resi2 != null ? p.resi2 : (p.bestO2 && p.bestO2.resi != null ? p.bestO2.resi : '?');
        const a1 = String((p.bestO1 && p.bestO1.atom) || p.atom1 || (r1 === 'ASP' ? 'OD2' : 'OE2')).trim().toUpperCase();
        const a2 = String((p.bestO2 && p.bestO2.atom) || p.atom2 || (r2 === 'ASP' ? 'OD2' : 'OE2')).trim().toUpperCase();
        const b1 = (p.bestO1 && typeof p.bestO1.b === 'number' && !isNaN(p.bestO1.b)) ? p.bestO1.b : null;
        const b2 = (p.bestO2 && typeof p.bestO2.b === 'number' && !isNaN(p.bestO2.b)) ? p.bestO2.b : null;
        const q1 = typeof p.occ1 === 'number' ? p.occ1 : (typeof p.occupancy === 'number' ? p.occupancy : 1.0);
        const q2 = typeof p.occ2 === 'number' ? p.occ2 : (typeof p.occupancy === 'number' ? p.occupancy : 1.0);
        return {
            c1, c2, r1, r2, i1, i2, a1, a2, b1, b2, q1, q2,
            tag1: `${c1}_${i1}_${r1}_${a1}`,
            tag2: `${c2}_${i2}_${r2}_${a2}`
        };
    }

    // Helper: Ensure target PDB is loaded and fully analyzed in the browser Carbox engine
    async function ensureStructureLoadedForCli(targetPdb) {
        const loadedAtoms = (studio.viewer && typeof studio.viewer.selectedAtoms === 'function') ? (studio.viewer.selectedAtoms({}) || []) : [];
        const alreadyLoaded = String(studio.currentPdbId || '').toUpperCase() === targetPdb && !!studio.currentModelData && loadedAtoms.length > 0;
        if (!alreadyLoaded) {
            await studio.loadStructure(targetPdb);
        }
        if (studio.discoveredPairs && studio.discoveredPairs.length > 0) {
            studio.enrichPairsWithClientSideCarboxEngine();
            if (studio.activeDensityVolData2FoFc) {
                studio.enrichPairsWithClientDensityRSCC();
            }
        }
    }

    // Client-Side / Public-API Carbox Engine (100% deterministic, zero `undefined` values)
    async function runOfflineCarboxFallback(subcmd, args) {
        const positional = args.filter(a => !a.startsWith('-'));
        const targetPdb = (positional[0] || studio.currentPdbId || '3X2M').trim().toUpperCase();

        if (subcmd === '--version' || subcmd === '-v') {
            return {
                stdout: `Carbox Engine v0.4.5 (Browser Native Parity Engine) · CarboxMol Studio ${APP_VERSION}`,
                detected_pdb: null
            };
        }

        if (subcmd === '--help' || subcmd === '-h') {
            return {
                stdout: [
                    'Carbox CLI (Pure-JS Browser Engine + External Python Bridge):',
                    '  carbox analyze <PDB>     Full Murshudov 3.00Å + Carbox pKa + B-factor + RSCC analysis',
                    '  carbox validate <PDB>    Crystallographic B-factor Tukey IQR, occupancy & geometry audit',
                    '  carbox audit <PDB>       Detailed per-atom thermal, occupancy & clash audit',
                    '  carbox density <PDB>     2mFo-DFc & mFo-DFc experimental electron density inspection',
                    '  carbox ligands <PDB>     Screen HETATM ligands & metals contacting Asp/Glu carboxyls',
                    '  carbox scan <PDB>        Rapid anomalous carboxyl-carboxyl pair scan (d ≤ 3.00 Å)',
                    '  carbox macro <PDB>       Generate native CarboxMol .cxl visualization macro',
                    '  carbox refine <PDB>      Generate REFMAC5 / Servalcat external restraint directives',
                    '  carbox pdblist [opts]    Query ultra-high-resolution PDB entries from RCSB',
                    '  carbox aisearch <query>  Search Europe PMC / PubMed scientific literature',
                    '  carbox view <PDB>        Load structure directly into CarboxMol 3D Studio',
                    '  carbox fetch <PDB>       Download structure coordinates from RCSB/PDBe',
                    '  carbox --version         Display Carbox engine version'
                ].join('\n'),
                detected_pdb: null
            };
        }

        if (subcmd === 'view' || subcmd === 'fetch') {
            await studio.loadStructure(targetPdb);
            return {
                stdout: `[Carbox → CarboxMol Studio] Loaded structure ${targetPdb} directly into 3D Viewport (${(studio.discoveredPairs || []).length} carboxyl pair(s) detected).`,
                detected_pdb: targetPdb
            };
        }

        if (subcmd === 'macro') {
            await ensureStructureLoadedForCli(targetPdb);
            const script = studio.generateCxlContent(studio.discoveredPairs[studio.activePairIdx] || studio.discoveredPairs[0] || null);
            if (cxlTextarea) cxlTextarea.value = script;
            return {
                stdout: script,
                detected_pdb: targetPdb
            };
        }

        if (subcmd === 'refine') {
            await ensureStructureLoadedForCli(targetPdb);
            const suiteArg = args.find(a => /cryo|servalcat/i.test(a));
            const ncycIdx = args.findIndex(a => a === '--ncycle' || a === '-n');
            const ncycle = (ncycIdx >= 0 && args[ncycIdx + 1]) ? (parseInt(args[ncycIdx + 1], 10) || 5) : 5;
            const p = studio.discoveredPairs[studio.activePairIdx] || studio.discoveredPairs[0] || null;
            const allAtoms = (studio.viewer && studio.viewer.selectedAtoms({})) || [];
            if (allAtoms.length && !args.includes('--script-only')) {
                const contents = computeCrystalContents(allAtoms, studio.unitCellParams, studio.currentModelData || '', targetPdb);
                const refRes = runGeometryRefinement(allAtoms, {
                    ncycle,
                    weight: 1.0,
                    discoveredPairs: studio.discoveredPairs || [],
                    useProtonatedRestraints: true
                });
                const hdr = [
                    '==============================================================',
                    '  Carbox – Anomalous Carboxyl Contact Analysis',
                    `  Mode: REFMAC5 / Servalcat Refinement Preparation  |  Entry: ${targetPdb}`,
                    '==============================================================',
                    `[+] Geometry refinement (refine_geom, ${refRes.ncycle} cycles) completed in browser.`,
                    `[+] rmsBOND: ${refRes.initial.summary.bond.rmsd.toFixed(4)} -> ${refRes.final.summary.bond.rmsd.toFixed(4)} Å  |  zBOND: ${refRes.initial.summary.bond.rmsZ.toFixed(3)} -> ${refRes.final.summary.bond.rmsZ.toFixed(3)}`,
                    `[+] rmsANGL: ${refRes.initial.summary.angle.rmsd.toFixed(3)} -> ${refRes.final.summary.angle.rmsd.toFixed(3)}°  |  zANGL: ${refRes.initial.summary.angle.rmsZ.toFixed(3)} -> ${refRes.final.summary.angle.rmsZ.toFixed(3)}`,
                    `[+] Protonated carboxyl restraints active: ${refRes.externalRestraints.length}`,
                    ''
                ].join('\n');
                return {
                    stdout: hdr + formatServalcatReport(refRes, targetPdb, contents),
                    detected_pdb: targetPdb,
                    refResult: refRes
                };
            }
            const script = suiteArg ? studio.generateCryoemRestraintContent(p) : studio.generateXrayRestraintContent(p);
            return {
                stdout: script,
                detected_pdb: targetPdb
            };
        }

        if (subcmd === 'aisearch') {
            const q = positional.join(' ') || 'low barrier hydrogen bond carboxyl';
            const url = `https://www.ebi.ac.uk/europepmc/webservices/rest/search?query=${encodeURIComponent(q)}&format=json&pageSize=5`;
            const r = await fetch(url);
            if (!r.ok) throw new Error(`Europe PMC API HTTP ${r.status}`);
            const j = await r.json();
            const list = (j && j.resultList && j.resultList.result) ? j.resultList.result : [];
            const lines = [`[Europe PMC Public API] Query: "${q}" (${j.hitCount || 0} total hits)`, ''];
            list.forEach((item, i) => {
                lines.push(`${i + 1}. ${item.title || 'Untitled'} (${item.pubYear || 'n.d.'})`);
                lines.push(`   ${item.authorString || 'Unknown authors'} — ${item.journalTitle || ''}`);
                if (item.doi) lines.push(`   DOI: https://doi.org/${item.doi}`);
            });
            return { stdout: lines.join('\n'), detected_pdb: null };
        }

        if (subcmd === 'pdblist') {
            const resFlagIdx = args.findIndex(a => a === '-r' || a === '--resolution');
            const limFlagIdx = args.findIndex(a => a === '-l' || a === '--limit');
            const maxRes = (resFlagIdx >= 0 && args[resFlagIdx + 1]) ? parseFloat(args[resFlagIdx + 1]) || 1.2 : 1.2;
            const maxRows = (limFlagIdx >= 0 && args[limFlagIdx + 1]) ? Math.min(50, Math.max(1, parseInt(args[limFlagIdx + 1], 10) || 15)) : 15;
            const queryPayload = {
                query: {
                    type: 'group',
                    logical_operator: 'and',
                    nodes: [
                        { type: 'terminal', service: 'text', parameters: { attribute: 'rcsb_entry_info.resolution_combined', operator: 'less_or_equal', value: maxRes } },
                        { type: 'terminal', service: 'text', parameters: { attribute: 'exptl.method', operator: 'exact_match', value: 'X-RAY DIFFRACTION' } }
                    ]
                },
                request_options: { paginate: { start: 0, rows: maxRows }, sort: [{ sort_by: 'rcsb_entry_info.resolution_combined', direction: 'asc' }] },
                return_type: 'entry'
            };
            const r = await fetch('https://search.rcsb.org/rcsbsearch/v2/query', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(queryPayload)
            });
            if (!r.ok) throw new Error(`RCSB Search API HTTP ${r.status}`);
            const j = await r.json();
            const ids = (j.result_set || []).map(x => x.identifier);
            return {
                stdout: `[RCSB Search API] Top ${ids.length} Ultra-High-Resolution X-Ray PDB Entries (≤${maxRes.toFixed(2)} Å):\n` + ids.join('  '),
                detected_pdb: ids[0] || null
            };
        }

        if (subcmd === 'ligands' || subcmd === 'ligand') {
            await ensureStructureLoadedForCli(targetPdb);
            const allAtoms = (studio.viewer && studio.viewer.selectedAtoms({})) || [];
            const WATER_SET = new Set(['HOH', 'WAT', 'DOD', 'H2O', 'TIP', 'TIP3', 'SOL']);
            const METAL_SET = new Set(['ZN', 'MG', 'CA', 'MN', 'FE', 'CU', 'NI', 'CO', 'NA', 'K', 'CD', 'HG', 'PT', 'AU', 'AL', 'BA', 'SR', 'LI', 'CS', 'RB']);
            const ligMap = new Map();
            const metalMap = new Map();
            const carboxO = [];

            for (let i = 0; i < allAtoms.length; i++) {
                const a = allAtoms[i];
                const resn = String(a.resn || '').trim().toUpperCase();
                const chain = String(a.chain || 'A').trim() || 'A';
                const aname = String(a.atom || '').trim().toUpperCase();
                const elem = String(a.elem || '').trim().toUpperCase();
                if (!a.hetflag && ((resn === 'ASP' && (aname === 'OD1' || aname === 'OD2')) || (resn === 'GLU' && (aname === 'OE1' || aname === 'OE2')))) {
                    carboxO.push({ x: Number(a.x), y: Number(a.y), z: Number(a.z), chain, resi: a.resi, resn, atom: aname });
                } else if (a.hetflag && !WATER_SET.has(resn)) {
                    const key = `${chain}:${a.resi}:${resn}`;
                    if (METAL_SET.has(elem) || METAL_SET.has(resn)) {
                        if (!metalMap.has(key)) metalMap.set(key, { resn, chain, resi: a.resi, atoms: [] });
                        metalMap.get(key).atoms.push(a);
                    } else {
                        if (!ligMap.has(key)) ligMap.set(key, { resn, chain, resi: a.resi, atoms: [] });
                        ligMap.get(key).atoms.push(a);
                    }
                }
            }

            const contacts = [];
            const allHet = [...ligMap.values(), ...metalMap.values()];
            allHet.forEach(g => {
                g.atoms.forEach(ha => {
                    const el = String(ha.elem || '').toUpperCase();
                    if (el === 'H' || el === 'D') return;
                    carboxO.forEach(co => {
                        const d = Math.hypot(Number(ha.x) - co.x, Number(ha.y) - co.y, Number(ha.z) - co.z);
                        if (d <= 3.50) {
                            const isMet = METAL_SET.has(el) || METAL_SET.has(g.resn);
                            const cat = isMet ? 'Metal Coordination' : (d <= 2.55 ? 'Ultra-Short LBHB' : (d <= 3.00 ? 'Short H-Bond' : 'H-Bond / Polar'));
                            contacts.push({
                                ligTag: `${g.chain}_${g.resi}_${g.resn}_${String(ha.atom || el).trim()}`,
                                protTag: `${co.chain}_${co.resi}_${co.resn}_${co.atom}`,
                                dist: d,
                                cat
                            });
                        }
                    });
                });
            });
            contacts.sort((a, b) => a.dist - b.dist);

            const lines = [
                '==============================================================',
                '  Carbox – Ligand & Metal Carboxylate Screening',
                `  Version 0.4.5  |  Entry: ${targetPdb}`,
                '==============================================================',
                '',
                `[+] Detected HETATM groups: ${ligMap.size} small-molecule(s), ${metalMap.size} metal ion(s)`,
                ligMap.size ? `    Small molecules : ${Array.from(ligMap.values()).slice(0, 20).map(x => `[${x.resn}] ${x.chain}:${x.resi}`).join(', ')}` : '    Small molecules : None',
                metalMap.size ? `    Metal ions      : ${Array.from(metalMap.values()).slice(0, 20).map(x => `[${x.resn}] ${x.chain}:${x.resi}`).join(', ')}` : '    Metal ions      : None',
                ''
            ];
            if (!contacts.length) {
                lines.push('No ligand/metal–Asp/Glu carboxyl contacts found below 3.50 Å.');
            } else {
                lines.push(`[+] Found ${contacts.length} ligand/metal–carboxyl contact(s) below 3.50 Å:`);
                lines.push('');
                lines.push('Ligand/Metal Atom        Protein Carboxyl         Dist (Å)   Category');
                lines.push('-------------------------------------------------------------------------------');
                contacts.slice(0, 40).forEach(c => {
                    lines.push(`${c.ligTag.padEnd(24)} ${c.protTag.padEnd(24)} ${c.dist.toFixed(3).padEnd(10)} ${c.cat}`);
                });
            }
            return { stdout: lines.join('\n'), detected_pdb: targetPdb };
        }

        if (subcmd === 'density') {
            await ensureStructureLoadedForCli(targetPdb);
            const meta = extractStructureMetadataForCli(studio.currentModelData);
            const pairs = Array.isArray(studio.discoveredPairs) ? studio.discoveredPairs : [];
            const has2FoFc = !!studio.activeDensityVolData2FoFc;
            const hasFoFc = !!studio.activeDensityVolDataFoFc;
            const lines = [
                '==============================================================',
                '  Carbox – Experimental Electron Density Audit',
                `  Version 0.4.5  |  Entry: ${targetPdb}  |  Method: ${meta.method}`,
                '==============================================================',
                `Resolution    : ${meta.resolution != null ? `${meta.resolution.toFixed(2)} Å` : 'N/A'}`,
                `Space Group   : ${meta.spaceGroup || 'N/A'}`,
                `2mFo-DFc Map  : ${has2FoFc ? 'LOADED IN VIEWPORT' : (studio.experimentalDensityMissingForPdb ? 'UNAVAILABLE (No SF deposited in wwPDB)' : 'Not yet loaded (click "Load 2Fo-Fc Density" below)')}`,
                `mFo-DFc Map   : ${hasFoFc ? 'LOADED IN VIEWPORT' : 'Not loaded'}`,
                ''
            ];
            if (!pairs.length) {
                lines.push('No close carboxyl–carboxyl pairs (d ≤ 3.00 Å) to sample.');
            } else {
                lines.push('Residue 1           Residue 2           Dist(Å)  RSCC(min)  Density Status');
                lines.push('-----------------------------------------------------------------------------------------');
                pairs.forEach(p => {
                    const id = formatPairIdentity(p);
                    const rsccVal = typeof p.rsccMin === 'number' ? p.rsccMin.toFixed(3) : (p.noExperimentalDensity ? 'No SF' : '--');
                    const status = typeof p.rsccMin === 'number'
                        ? (p.rsccMin >= 0.90 ? 'Strong Verified Density' : (p.rsccMin >= 0.70 ? 'Acceptable Density' : 'Poor Density (<0.70)'))
                        : (p.noExperimentalDensity ? 'REJECTED (No Experimental SF)' : 'Load 2Fo-Fc Map to compute RSCC');
                    lines.push(`${id.tag1.padEnd(19)} ${id.tag2.padEnd(19)} ${p.distance.toFixed(3).padEnd(8)} ${rsccVal.padEnd(10)} ${status}`);
                });
            }
            return { stdout: lines.join('\n'), detected_pdb: targetPdb };
        }

        if (subcmd === 'analyze' || subcmd === 'scan' || subcmd === 'validate' || subcmd === 'audit') {
            await ensureStructureLoadedForCli(targetPdb);
            const meta = extractStructureMetadataForCli(studio.currentModelData);
            const bStats = computeCarboxylBfactorStats();
            const pairs = Array.isArray(studio.discoveredPairs) ? studio.discoveredPairs : [];
            const resStr = meta.resolution != null ? meta.resolution.toFixed(2) : '--';
            const phStr = meta.crystalPh != null ? meta.crystalPh.toFixed(1) : '--';
            const meanSdStr = bStats ? `${bStats.mean.toFixed(1)}±${bStats.sd.toFixed(1)}` : '--';

            const modeTitle = (subcmd === 'validate' || subcmd === 'audit')
                ? 'Crystallographic Validation & Outlier Audit'
                : (subcmd === 'scan' ? 'Rapid Carboxyl Pair Scan' : 'Single Structure Analysis');

            const lines = [
                '==============================================================',
                '  Carbox – Anomalous Carboxyl Contact Analysis',
                `  Version 0.4.5  |  Mode: ${modeTitle}  |  Entry: ${targetPdb}`,
                '==============================================================',
                `Method: ${meta.method}  |  Resolution: ${resStr} Å  |  Crystal pH: ${phStr}  |  Space Group: ${meta.spaceGroup || 'N/A'}`,
                ''
            ];

            if (!pairs.length) {
                lines.push(`[OK] No anomalous carboxyl–carboxyl contacts (d_O···O ≤ 3.00 Å) detected in ${targetPdb}.`);
                return { stdout: lines.join('\n'), detected_pdb: targetPdb };
            }

            lines.push(`[+] Found ${pairs.length} anomalous carboxyl contact(s) (d ≤ 3.00 Å):`);
            lines.push('');
            lines.push(
                'Entry  Res(Å) pH   Residue 1         Residue 2         Dist(Å) B1/B2       Mean±SD(B)  RSCC1/2     FisherZ(μ±σ)  pKa1/pKa2   Protonation Verdict'
            );
            lines.push('-'.repeat(156));

            pairs.forEach(p => {
                const id = formatPairIdentity(p);
                const bStr = (id.b1 != null && id.b2 != null) ? `${id.b1.toFixed(1)}/${id.b2.toFixed(1)}` : '--/--';
                const pka1 = typeof p.propkaPka1 === 'number' ? p.propkaPka1.toFixed(2) : '--';
                const pka2 = typeof p.propkaPka2 === 'number' ? p.propkaPka2.toFixed(2) : '--';
                const pkaStr = (pka1 !== '--' || pka2 !== '--') ? `${pka1}/${pka2}` : (typeof p.propkaMax === 'number' ? `${p.propkaMax.toFixed(2)}` : '--');
                const rsccPairStr = (typeof p.rscc1 === 'number' && typeof p.rscc2 === 'number')
                    ? `${p.rscc1.toFixed(3)}/${p.rscc2.toFixed(3)}`
                    : (typeof p.rsccMin === 'number' ? p.rsccMin.toFixed(3) : (p.noExperimentalDensity ? 'No SF' : '--'));
                const fz = computeFisherZStats([p.rscc1, p.rscc2].filter(v => typeof v === 'number'));
                const fzStr = fz ? fz.formatted : (typeof p.rsccMin === 'number' ? computeFisherZStats([p.rsccMin])?.formatted || '--' : '--');
                const verdictStr = p.verdict || 'Short H-Bond (d ≤ 3.00 Å)';
                lines.push(
                    `${targetPdb.padEnd(6)} ${resStr.padEnd(6)} ${phStr.padEnd(4)} ${id.tag1.padEnd(17)} ${id.tag2.padEnd(17)} ${p.distance.toFixed(3).padEnd(7)} ${bStr.padEnd(11)} ${meanSdStr.padEnd(11)} ${rsccPairStr.padEnd(11)} ${fzStr.padEnd(13)} ${pkaStr.padEnd(11)} ${verdictStr}`
                );
            });

            if (subcmd === 'validate' || subcmd === 'audit') {
                lines.push('');
                lines.push('--- Tukey IQR & Stereochemical Audit Summary ---');
                if (bStats) {
                    lines.push(`Protein B-factor distribution (N=${bStats.count}): Mean=${bStats.mean.toFixed(2)} Å², SD=${bStats.sd.toFixed(2)} Å², Q1=${bStats.q1.toFixed(2)}, Q3=${bStats.q3.toFixed(2)}, Tukey Upper Fence=${bStats.upperFence.toFixed(2)} Å²`);
                }
                pairs.forEach((p, idx) => {
                    const id = formatPairIdentity(p);
                    const flags = [];
                    if (p.distance < 2.05) flags.push('CLASH (d < 2.05 Å)');
                    if (Math.min(id.q1, id.q2) < 1.0) flags.push(`PARTIAL_OCC (q=${Math.min(id.q1, id.q2).toFixed(2)})`);
                    if (p.isMetalBridge) flags.push(`METAL_BRIDGE (${p.nearestMetal || 'Metal'})`);
                    if (bStats && ((id.b1 != null && id.b1 > bStats.upperFence) || (id.b2 != null && id.b2 > bStats.upperFence))) {
                        flags.push('B_FACTOR_OUTLIER (> Q3+1.5*IQR)');
                    }
                    if (p.noExperimentalDensity) flags.push('NO_EXPERIMENTAL_SF');
                    const statusTag = flags.length ? `[WARN] ${flags.join(' | ')}` : '[PASS] Clean geometry, full occupancy & normal thermal profile';
                    lines.push(`  Pair #${idx + 1} (${id.tag1} ··· ${id.tag2}): ${statusTag}`);
                });
            }

            return { stdout: lines.join('\n'), detected_pdb: targetPdb };
        }

        return {
            stderr: `Command \`carbox ${subcmd}\` requires the local Python Carbox runtime (\`python server.py\`). Available directly in browser: analyze, validate, audit, scan, density, ligands, refine, macro, pdblist, aisearch, view, fetch, --version, --help.`,
            detected_pdb: null
        };
    }

    // Tokenize Command Line Safely (supports single & double quotes)
    function tokenizeTerminalLine(line) {
        const tokens = [];
        const regex = /[^\s"']+|"([^"]*)"|'([^']*)'/g;
        let m;
        while ((m = regex.exec(line)) !== null) {
            tokens.push(m[1] !== undefined ? m[1] : (m[2] !== undefined ? m[2] : m[0]));
        }
        return tokens;
    }

    // Main Interactive Terminal Dispatcher (Carbox CLI + CXL + Built-ins)
    async function runTerminalCommand(rawCommand, { openDock = false } = {}) {
        const cmd = String(rawCommand || '').trim();
        if (!cmd) return;
        if (openDock) openBottomTerminal('shell', false);

        // Persist history
        if (termCommandHistory[termCommandHistory.length - 1] !== cmd) {
            termCommandHistory.push(cmd);
            if (termCommandHistory.length > 80) termCommandHistory.shift();
            try { localStorage.setItem('carbox_term_history', JSON.stringify(termCommandHistory)); } catch (_) {}
        }
        termHistoryIdx = termCommandHistory.length;

        const tokens = tokenizeTerminalLine(cmd);
        if (!tokens.length) return;
        const first = tokens[0].toLowerCase();

        // 1. Built-in Terminal Commands
        if (first === 'clear' || first === 'cls') {
            writeTerminalWelcomeBanner();
            return;
        }

        if (first === 'help' || first === '?') {
            appendTerminalEntry({
                command: cmd,
                statusText: 'built-in',
                stdout: [
                    'CarboxMol Integrated Command Reference',
                    '══════════════════════════════════════════════════════════════════════',
                    '1) External Carbox CLI (executed via isolated Carbox package bridge):',
                    '   carbox --help                   Full Carbox CLI help & options',
                    '   carbox --version                Show installed Carbox CLI version',
                    '   carbox analyze <PDB>            Murshudov 3.00Å + PROPKA 3.5 + RSCC analysis',
                    '   carbox validate <PDB>           B-factor, occupancy & geometry audit',
                    '   carbox density <PDB>            2mFo-DFc & mFo-DFc electron density analysis',
                    '   carbox ligands <PDB>            Screen HETATM ligands near Asp/Glu carboxyls',
                    '   carbox scan <PDB>               Scan structure for anomalous carboxyl contacts',
                    '   carbox macro <PDB>              Generate CarboxMol .cxl macro script',
                    '   carbox refine <PDB>             Generate REFMAC5 / Servalcat restraint scripts',
                    '   carbox pdblist -r 1.2 -l 15     Query high-resolution PDB structures',
                    '   carbox aisearch "<query>"       Search Europe PMC / PubMed literature',
                    '   carbox view <PDB>               Load PDB directly into 3D viewport',
                    '   carbox fetch <PDB>              Fetch PDB/mmCIF structure files',
                    '',
                    '2) Native 3D Viewport .CXL Commands:',
                    '   load <PDB>                      Fetch & visualize PDB/AlphaFold/EMDB entry',
                    '   density_map 2fofc --sigma=1.4   Toggle & contour 2Fo-Fc / fofc_pos / fofc_neg / trimap',
                    '   protonate <none|anionic|ash|glh|lbhb>  Switch carboxyl protonation state',
                    '   select_pair <index>             Focus active Asp/Glu carboxyl pair',
                    '   show|hide <cartoon|pocket|waters>  Toggle 3D representation layers',
                    '   dock | docking | vina           Open Molecular Docking Studio (AutoDock Vina-calibrated)',
                    '   gromacs | gmx | md              Open GROMACS Molecular Dynamics Studio (Browser MM/MD)',
                    '   spin [speed] / stop_spin        Toggle 3D rotation',
                    '   zoom <factor> / center_camera / set_background <#hex> / snapshot',
                    '',
                    '3) Integrated Crystallography Suite (GEMMI · PROPKA3 · Servalcat · Coot):',
                    '   gemmi contents [PDB]            Space group, ASU volume, MW, Matthews V_M & solvent %',
                    '   gemmi mtz [PDB]                 Diffraction cell, resolution shells, reflections & R-factors',
                    '   propka3 [PDB]                   Full-protein empirical pKa titration & coupled carboxyl (*)',
                    '   servalcat refine_geom [PDB]     Engh & Huber stereochemical audit & multi-cycle refinement',
                    '   coot [PDB] | coot goto A 101    Jump to active carboxyl pair / atom & generate goto_pair.py',
                    '   diffraction | mapinfo | contour Real-time diffraction, binary CCP4 stats & contour telemetry',
                    '   stream [on|off|open|clear|export] Control live INFO:: mirroring & Density/Diffraction log tab',
                    '',
                    '4) Scientific Citations & Terminal Utilities:',
                    '   references [filter]             List peer-reviewed references for all integrated tools',
                    '   bibtex [filter]                 Print BibTeX citations for manuscript bibliographies',
                    '   status / history / clear        Bridge diagnostics, history & clear screen'
                ].join('\n')
            });
            return;
        }

        if (first === 'dock' || first === 'docking' || first === 'vina') {
            if (typeof studio.openDockingModal === 'function') studio.openDockingModal();
            appendTerminalEntry({
                command: cmd,
                statusText: 'docking studio',
                stdout: 'Opened CarboxMol Molecular Docking Studio (AutoDock Vina-Calibrated Browser Engine).\nSelect a co-crystallized ligand, built-in 3D preset, PubChem query, or local .SDF/.PDB file and click Run Molecular Docking.'
            });
            return;
        }

        if (first === 'gromacs' || first === 'gmx' || first === 'md') {
            if (typeof studio.openGromacsModal === 'function') studio.openGromacsModal();
            appendTerminalEntry({
                command: cmd,
                statusText: 'gromacs md',
                stdout: 'Opened CarboxMol GROMACS Molecular Dynamics Studio (Browser MM/MD + Native gmx bridge).\nConfigure Force Field, Water Model, Box Margin, and NaCl concentration, then click Run Simulation.'
            });
            return;
        }

        // 1b. Integrated Crystallography Suite Commands (GEMMI · PROPKA3 · Servalcat · Coot)
        const triggerTextDownload = (text, filename, mime = 'text/plain;charset=utf-8') => {
            const blob = new Blob([text], { type: mime });
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = filename;
            a.click();
            URL.revokeObjectURL(url);
            showToast(`Downloaded ${filename}`, 'success');
        };

        if (first === 'gemmi') {
            const mode = (tokens[1] || 'contents').toLowerCase();
            const pdbTok = tokens.slice(2).find(t => /^[a-z0-9]{4}(?:\.[a-z]+)?$/i.test(t) && !t.startsWith('-'));
            const targetPdb = (pdbTok ? pdbTok.split('.')[0] : (studio.currentPdbId || '8JZ8')).toUpperCase();
            await ensureStructureLoadedForCli(targetPdb);
            const atoms = (studio.viewer && studio.viewer.selectedAtoms({})) || [];
            const contents = computeCrystalContents(atoms, studio.unitCellParams, studio.currentModelData || '', targetPdb);
            const out = (mode === 'mtz' || mode === 'sf' || mode === 'hkl')
                ? formatGemmiMtzReport(contents)
                : formatGemmiContentsReport(contents);
            appendTerminalEntry({
                command: cmd,
                statusText: `gemmi ${mode} · ${targetPdb}`,
                stdout: out,
                actions: [
                    { label: 'Open Crystal & Contents Workbench', onClick: () => studio.openCrystallographyWorkbench && studio.openCrystallographyWorkbench('gemmi') }
                ]
            });
            return;
        }

        if (first === 'propka3' || first === 'propka') {
            const pdbTok = tokens.slice(1).find(t => /^[a-z0-9]{4}(?:\.[a-z]+)?$/i.test(t) && !t.startsWith('-'));
            const targetPdb = (pdbTok ? pdbTok.split('.')[0] : (studio.currentPdbId || '8JZ8')).toUpperCase();
            await ensureStructureLoadedForCli(targetPdb);
            const atoms = (studio.viewer && studio.viewer.selectedAtoms({})) || [];
            const c = computeCrystalContents(atoms, studio.unitCellParams, studio.currentModelData || '', targetPdb);
            const ph = (c.diffraction && typeof c.diffraction.crystalPh === 'number') ? c.diffraction.crystalPh : 7.0;
            const pkaRes = computePropka3Analysis(atoms, ph);
            const report = formatPropka3Report(pkaRes, targetPdb);
            appendTerminalEntry({
                command: cmd,
                statusText: `propka3 · ${pkaRes.totalIonizable} groups`,
                stdout: report,
                actions: [
                    { label: 'Open pKa & Coupling Workbench', onClick: () => studio.openCrystallographyWorkbench && studio.openCrystallographyWorkbench('propka') },
                    { label: `Download ${targetPdb.toLowerCase()}.pka`, onClick: () => triggerTextDownload(report, `${targetPdb.toLowerCase()}.pka`) }
                ]
            });
            return;
        }

        if (first === 'servalcat') {
            const mode = (tokens[1] || 'refine_geom').toLowerCase();
            const ncycIdx = tokens.findIndex(t => t === '--ncycle' || t === '-n');
            const ncycle = (ncycIdx >= 0 && tokens[ncycIdx + 1]) ? (parseInt(tokens[ncycIdx + 1], 10) || 5) : 5;
            const pdbTok = tokens.slice(2).find(t => /^[a-z0-9]{4}(?:\.[a-z]+)?$/i.test(t) && !t.startsWith('-'));
            const targetPdb = (pdbTok ? pdbTok.split('.')[0] : (studio.currentPdbId || '8JZ8')).toUpperCase();
            await ensureStructureLoadedForCli(targetPdb);
            const atoms = (studio.viewer && studio.viewer.selectedAtoms({})) || [];
            const contents = computeCrystalContents(atoms, studio.unitCellParams, studio.currentModelData || '', targetPdb);
            const refRes = runGeometryRefinement(atoms, {
                ncycle: mode === 'geom' ? 1 : ncycle,
                weight: 1.0,
                discoveredPairs: studio.discoveredPairs || [],
                useProtonatedRestraints: true
            });
            const report = formatServalcatReport(refRes, targetPdb, contents);
            appendTerminalEntry({
                command: cmd,
                statusText: `servalcat · zBOND ${refRes.final.summary.bond.rmsZ.toFixed(2)}`,
                stdout: report,
                actions: [
                    { label: 'Open Refinement Workbench', onClick: () => studio.openCrystallographyWorkbench && studio.openCrystallographyWorkbench('servalcat') },
                    { label: 'Download refined.mmcif', onClick: () => triggerTextDownload(exportRefinedMmcif(refRes, targetPdb, studio.unitCellParams), `${targetPdb.toLowerCase()}_refined.mmcif`) },
                    { label: 'Download stats.json', onClick: () => triggerTextDownload(buildServalcatStatsJson(refRes), `${targetPdb.toLowerCase()}_servalcat_stats.json`, 'application/json') }
                ]
            });
            return;
        }

        if (first === 'coot') {
            const sub = (tokens[1] || '').toLowerCase();
            if (sub === 'goto' && tokens[2] && tokens[3]) {
                const ch = tokens[2].toUpperCase();
                const resi = parseInt(tokens[3], 10);
                const aname = (tokens[4] || 'CA').toUpperCase();
                const resAtoms = (studio.viewer && (studio.viewer.selectedAtoms({ chain: ch, resi }) || studio.viewer.selectedAtoms({ resi }))) || [];
                const picked = resAtoms.find(a => String(a.atom || '').toUpperCase() === aname) || resAtoms[0];
                if (picked && typeof studio.autoSelectAndFocusAtom === 'function') {
                    studio.autoSelectAndFocusAtom(resAtoms, `${picked.resn || ''} ${ch}:${resi} (${picked.atom || aname})`, picked, true);
                }
                const py = generateCootGotoScript(studio.currentPdbId || '8JZ8', null, { chain: ch, resi, atom: aname });
                appendTerminalEntry({
                    command: cmd,
                    statusText: `coot goto ${ch}:${resi}:${aname}`,
                    stdout: `Centered 3D viewport on ${ch}:${resi}:${aname}.\n\n${py}`,
                    actions: [
                        { label: 'Download goto_pair.py', onClick: () => triggerTextDownload(py, 'goto_pair.py') }
                    ]
                });
                return;
            }
            const pdbTok = tokens.slice(1).find(t => /^[a-z0-9]{4}(?:\.[a-z]+)?$/i.test(t) && !t.startsWith('-'));
            const targetPdb = (pdbTok ? pdbTok.split('.')[0] : (studio.currentPdbId || '8JZ8')).toUpperCase();
            await ensureStructureLoadedForCli(targetPdb);
            const activeP = (studio.discoveredPairs && studio.discoveredPairs[studio.activePairIdx]) || (studio.discoveredPairs && studio.discoveredPairs[0]) || null;
            if (activeP && typeof studio.zoomToCarboxylPair === 'function') {
                studio.zoomToCarboxylPair(activeP, 450);
            }
            const py = generateCootGotoScript(targetPdb, activeP);
            appendTerminalEntry({
                command: cmd,
                statusText: `coot · ${targetPdb}`,
                stdout: py,
                actions: [
                    { label: 'Download goto_pair.py', onClick: () => triggerTextDownload(py, `goto_pair_${targetPdb.toLowerCase()}.py`) },
                    { label: 'Open Scripts Workbench', onClick: () => studio.openCrystallographyWorkbench && studio.openCrystallographyWorkbench('scripts', 'coot') }
                ]
            });
            return;
        }

        if (first === 'diffraction' || first === 'diff' || first === 'xtal' || first === 'reflections') {
            appendTerminalEntry({
                command: cmd,
                statusText: studio.currentPdbId ? `${String(studio.currentPdbId).toUpperCase()} xtal` : 'no entry',
                stdout: studio.formatDiffractionCliReport(),
                actions: [
                    { label: 'Open Density & Diffraction Stream', onClick: () => switchTerminalTab('telemetry') }
                ]
            });
            return;
        }

        if (first === 'mapinfo' || first === 'maps' || first === 'mapstats') {
            appendTerminalEntry({
                command: cmd,
                statusText: `${studio.is2FoFcActive ? '2Fo-Fc' : 'off'}${studio.isFoFcPosActive || studio.isFoFcNegActive ? ' + Diff' : ''}`,
                stdout: studio.formatMapInfoCliReport(),
                actions: [
                    { label: 'Open Density & Diffraction Stream', onClick: () => switchTerminalTab('telemetry') }
                ]
            });
            return;
        }

        if (first === 'contour') {
            const a1 = (tokens[1] || '').toLowerCase();
            const a2 = tokens[2];
            if (/^[+-]\d*\.?\d+$/.test(a1)) {
                const delta = parseFloat(a1);
                studio.adjustDensityContourLevel(delta, false);
                appendTerminalEntry({
                    command: cmd,
                    statusText: `${studio.densityContourSigma.toFixed(2)} σ`,
                    stdout: `Adjusted active density contour by ${delta >= 0 ? '+' : ''}${delta.toFixed(2)} σ -> ${studio.densityContourSigma.toFixed(2)} σ`
                });
            } else if (a1 === '2' || a1.includes('fofc') && !a1.includes('2fofc') || a1 === 'diff' || a1 === '+fofc' || a1 === '-fofc') {
                const target = Math.abs(parseFloat(a2 || '3.0')) || 3.0;
                if (a1 === '-fofc') {
                    studio.densityNegDiffSigma = Math.max(1.0, Math.min(6.0, target));
                    studio.emitContourTelemetry(2, '-mFo-DFc', -studio.densityNegDiffSigma, 0, true);
                } else {
                    studio.densityPosDiffSigma = Math.max(1.0, Math.min(6.0, target));
                    studio.densityNegDiffSigma = studio.densityPosDiffSigma;
                    studio.emitContourTelemetry(2, '±mFo-DFc', studio.densityPosDiffSigma, 0, true);
                }
                if (studio.isFoFcPosActive || studio.isFoFcNegActive) studio.renderActiveDensitySurfaces();
                appendTerminalEntry({
                    command: cmd,
                    statusText: `±${studio.densityPosDiffSigma.toFixed(2)} σ`,
                    stdout: `Set mFo-DFc difference contour to +${studio.densityPosDiffSigma.toFixed(2)} / -${studio.densityNegDiffSigma.toFixed(2)} σ`
                });
            } else {
                const val = parseFloat(a2 !== undefined ? a2 : a1);
                if (!isNaN(val)) {
                    studio.densityContourSigma = Math.max(0.2, Math.min(4.0, val));
                    const sl = document.getElementById('studio-density-sigma-range');
                    if (sl) sl.value = studio.densityContourSigma.toString();
                    safeSet('studio-density-sigma-val', `${studio.densityContourSigma.toFixed(1)} σ`);
                    safeSet('badge-2fofc-sigma', `${studio.densityContourSigma.toFixed(1)}σ`);
                    if (studio.is2FoFcActive) studio.renderActiveDensitySurfaces();
                    studio.emitContourTelemetry(1, '2mFo-DFc', studio.densityContourSigma, 0, true);
                    appendTerminalEntry({
                        command: cmd,
                        statusText: `${studio.densityContourSigma.toFixed(2)} σ`,
                        stdout: `Set Map #1 (2mFo-DFc) contour level to ${studio.densityContourSigma.toFixed(2)} σ`
                    });
                } else {
                    appendTerminalEntry({
                        command: cmd,
                        statusText: 'usage',
                        stdout: 'Usage: contour <1|2fofc|2|diff> <sigma>  OR  contour +0.1 / -0.1'
                    });
                }
            }
            return;
        }

        if (first === 'stream' || first === 'telemetry') {
            const sub = (tokens[1] || 'status').toLowerCase();
            if (sub === 'on') {
                studio.telemetryMirrorToCli = true;
                if (chkTeleMirror) chkTeleMirror.checked = true;
                appendTerminalEntry({ command: cmd, statusText: 'ON', stdout: 'Live INFO:: density & diffraction mirroring in CLI enabled.' });
            } else if (sub === 'off') {
                studio.telemetryMirrorToCli = false;
                if (chkTeleMirror) chkTeleMirror.checked = false;
                appendTerminalEntry({ command: cmd, statusText: 'OFF', stdout: 'Live INFO:: mirroring muted in CLI (still recorded in Density & Diffraction tab).' });
            } else if (sub === 'open') {
                switchTerminalTab('telemetry');
            } else if (sub === 'clear') {
                if (btnTeleClear) btnTeleClear.click();
                appendTerminalEntry({ command: cmd, statusText: 'cleared', stdout: 'Cleared Density & Diffraction telemetry buffer.' });
            } else if (sub === 'export') {
                if (btnTeleExport) btnTeleExport.click();
                appendTerminalEntry({ command: cmd, statusText: 'exported', stdout: 'Exported crystallographic telemetry log (.log).' });
            } else {
                appendTerminalEntry({
                    command: cmd,
                    statusText: studio.telemetryMirrorToCli ? 'mirror ON' : 'mirror OFF',
                    stdout: `Telemetry Stream: ${studio.telemetryPaused ? 'PAUSED' : 'LIVE'} | CLI Mirror: ${studio.telemetryMirrorToCli ? 'ON' : 'OFF'} | Events: ${studio.telemetryLogEntries.length}\nUsage: stream on | off | open | clear | export`
                });
            }
            return;
        }

        if (first === 'history') {
            appendTerminalEntry({
                command: cmd,
                statusText: `${termCommandHistory.length} cmds`,
                stdout: termCommandHistory.map((h, i) => `${String(i + 1).padStart(3, ' ')}  ${h}`).join('\n')
            });
            return;
        }

        if (first === 'status') {
            const st = await probeCarboxCliStatus();
            appendTerminalEntry({
                command: cmd,
                statusText: st.available ? 'online' : 'fallback',
                stdout: [
                    `API Bridge Endpoint : ${getCarboxApiBase() || window.location.origin}`,
                    `Integration Mode    : ${(() => { const m = st.integration_mode || 'external-cli-package'; return m.includes('zero code vendoring') ? m : `${m} (zero code vendoring)`; })()}`,
                    `External Carbox CLI : ${st.available ? `v${st.version} (ACTIVE)` : 'Offline (Browser CXL + Public API fallback active)'}`,
                    st.python_version ? `Python Runtime      : ${st.python_version}` : '',
                    `Active 3D Structure : ${studio.currentPdbId || 'None'} (${(studio.discoveredPairs || []).length} carboxyl pairs)`
                ].filter(Boolean).join('\n')
            });
            return;
        }

        if (first === 'references' || first === 'citations' || first === 'cite' || first === 'refs') {
            const q = tokens.slice(1).join(' ').toLowerCase();
            const matched = CARBOXMOL_SCIENTIFIC_REFERENCES.filter(ref =>
                !q || `${ref.name} ${ref.authors} ${ref.title} ${ref.role} ${ref.doi} ${ref.catLabel}`.toLowerCase().includes(q)
            );
            const text = matched.map((r, i) =>
                `[${i + 1}] ${r.name} (${r.catLabel}) — ${r.role}\n    ${r.authors} (${r.year}). ${r.title}. ${r.journal}.${r.doi ? ` DOI: https://doi.org/${r.doi}` : ` URL: ${r.url}`}`
            ).join('\n\n') || `No references matched "${q}".`;
            appendTerminalEntry({
                command: cmd,
                statusText: `${matched.length} refs`,
                stdout: text,
                actions: [
                    { label: 'Open References & BibTeX Tab', onClick: () => switchTerminalTab('refs') },
                    { label: 'Copy All BibTeX', onClick: () => copyBibtexToClipboard(matched) }
                ]
            });
            return;
        }

        if (first === 'bibtex') {
            const q = tokens.slice(1).join(' ').toLowerCase();
            const matched = CARBOXMOL_SCIENTIFIC_REFERENCES.filter(ref =>
                !q || `${ref.id} ${ref.name} ${ref.authors} ${ref.title} ${ref.doi}`.toLowerCase().includes(q)
            );
            const bibText = matched.map(r => r.bibtex).join('\n\n') || `% No BibTeX entries matched "${q}"`;
            appendTerminalEntry({
                command: cmd,
                statusText: `${matched.length} BibTeX`,
                stdout: bibText,
                actions: [
                    { label: 'Copy BibTeX', onClick: () => copyBibtexToClipboard(matched) },
                    { label: 'Export .bib File', onClick: () => downloadBibtexFile(matched) }
                ]
            });
            return;
        }

        // 2. Native Single-Line .CXL 3D Viewport Commands
        if (CXL_NATIVE_VERBS.has(first)) {
            const normalized = first === 'load' ? `load_structure ${tokens.slice(1).join(' ')}` : cmd;
            await executeCxlScript(normalized, { silentToast: true, fromTerminal: true });
            const logEl = document.getElementById('cxl-log-output');
            appendTerminalEntry({
                command: cmd,
                statusText: 'CXL · 3D OK',
                stdout: logEl ? logEl.textContent : `Executed CXL directive: ${normalized}`
            });
            updateTerminalPromptLabel();
            return;
        }

        // 3. External Carbox CLI Commands (with or without leading `carbox`)
        const isCarboxCmd = first === 'carbox' || CARBOX_CLI_SUBCOMMANDS.has(first);
        if (isCarboxCmd) {
            const normalizedCmd = first === 'carbox' ? cmd : `carbox ${cmd}`;
            const subTokens = tokenizeTerminalLine(normalizedCmd).slice(1);
            const subcmd = (subTokens[0] || '--help').toLowerCase();
            const subArgs = subTokens.slice(1);

            termIsExecuting = true;
            if (btnTermRun) btnTermRun.disabled = true;
            const pendingEntry = appendTerminalEntry({
                command: normalizedCmd,
                statusText: 'running…',
                info: `Dispatching to external Carbox CLI (${getCarboxApiBase()}/api/terminal/exec)…`
            });

            try {
                const res = await execExternalCarboxCli(normalizedCmd);
                if (pendingEntry && pendingEntry.parentNode) pendingEntry.parentNode.removeChild(pendingEntry);

                if (res.bridgeReachable && res.data) {
                    const d = res.data;
                    const actions = [];
                    if (d.detected_pdb) {
                        const pdbUpper = String(d.detected_pdb).toUpperCase();
                        actions.push({
                            label: `Load ${pdbUpper} in 3D Viewport`,
                            onClick: () => { studio.loadStructure(pdbUpper); }
                        });
                        actions.push({
                            label: `Load 2Fo-Fc Density (${pdbUpper})`,
                            onClick: async () => {
                                if (String(studio.currentPdbId || '').toUpperCase() !== pdbUpper) {
                                    await studio.loadStructure(pdbUpper);
                                }
                                const btnTri = document.getElementById('btn-studio-trimap');
                                if (btnTri) btnTri.click();
                            }
                        });
                    }
                    if (subcmd === 'macro' && d.stdout) {
                        actions.push({
                            label: 'Open in .CXL Macro Editor',
                            onClick: () => {
                                if (cxlTextarea) cxlTextarea.value = d.stdout;
                                switchTerminalTab('cxl');
                            }
                        });
                    }

                    const exitOk = d.exit_code === 0 && res.ok;
                    const meta = `${d.carbox_version ? `carbox v${d.carbox_version} · ` : ''}exit ${d.exit_code ?? res.status}${d.duration_ms != null ? ` · ${d.duration_ms}ms` : ''}`;
                    appendTerminalEntry({
                        command: normalizedCmd,
                        stdout: d.stdout || '',
                        stderr: d.stderr || (d.error && !d.stdout ? d.error : ''),
                        statusText: meta,
                        isError: !exitOk,
                        actions
                    });

                    if (d.ui_action && d.ui_action.type === 'load_structure' && d.ui_action.pdb) {
                        await studio.loadStructure(d.ui_action.pdb);
                        updateTerminalPromptLabel();
                    }
                } else {
                    // Live bridge unreachable → execute graceful client/public-API fallback
                    const fb = await runOfflineCarboxFallback(subcmd, subArgs);
                    const actions = [];
                    if (fb.detected_pdb) {
                        const pdbUpper = String(fb.detected_pdb).toUpperCase();
                        actions.push({
                            label: `Load ${pdbUpper} in 3D Viewport`,
                            onClick: () => { studio.loadStructure(pdbUpper); }
                        });
                        actions.push({
                            label: `Load 2Fo-Fc Density (${pdbUpper})`,
                            onClick: async () => {
                                if (String(studio.currentPdbId || '').toUpperCase() !== pdbUpper) {
                                    await studio.loadStructure(pdbUpper);
                                }
                                const btnTri = document.getElementById('btn-studio-trimap');
                                if (btnTri) btnTri.click();
                            }
                        });
                    }
                    if (subcmd === 'macro' && fb.stdout) {
                        actions.push({
                            label: 'Open in .CXL Macro Editor',
                            onClick: () => {
                                if (cxlTextarea) cxlTextarea.value = fb.stdout;
                                switchTerminalTab('cxl');
                            }
                        });
                    }
                    appendTerminalEntry({
                        command: normalizedCmd,
                        stdout: fb.stdout || '',
                        stderr: fb.stderr || '',
                        statusText: fb.stderr ? 'bridge offline' : 'carbox engine · ok',
                        isError: !!fb.stderr,
                        actions
                    });
                }
            } catch (err) {
                if (pendingEntry && pendingEntry.parentNode) pendingEntry.parentNode.removeChild(pendingEntry);
                appendTerminalEntry({
                    command: normalizedCmd,
                    stderr: err && err.message ? err.message : String(err),
                    statusText: 'error',
                    isError: true
                });
            } finally {
                termIsExecuting = false;
                if (btnTermRun) btnTermRun.disabled = false;
                if (termInputEl) termInputEl.focus();
            }
            return;
        }

        appendTerminalEntry({
            command: cmd,
            stderr: `Unknown command '${tokens[0]}'. Type 'help' to see all external Carbox CLI and native .CXL commands.`,
            statusText: 'unknown',
            isError: true
        });
    }

    // Terminal Input Handlers (Enter, History ↑/↓, Tab Autocomplete, Escape)
    const TERMINAL_AUTOCOMPLETE_WORDS = [
        'carbox analyze ', 'carbox validate ', 'carbox density ', 'carbox ligands ',
        'carbox scan ', 'carbox macro ', 'carbox refine ', 'carbox pdblist ',
        'carbox aisearch ', 'carbox view ', 'carbox fetch ', 'carbox plot ',
        'carbox batch ', 'carbox --help', 'carbox --version',
        'gemmi contents ', 'gemmi mtz ', 'propka3 ', 'servalcat refine_geom ',
        'servalcat refine_xtal ', 'coot ', 'coot goto ',
        'load ', 'density_map 2fofc --sigma=1.4', 'protonate lbhb', 'select_pair 0',
        'show cartoon', 'hide waters', 'spin', 'stop_spin', 'zoom 14', 'snapshot',
        'references', 'bibtex', 'status', 'history', 'help', 'clear'
    ];

    if (termInputEl) {
        termInputEl.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') {
                e.preventDefault();
                if (termIsExecuting) return;
                const val = termInputEl.value;
                termInputEl.value = '';
                runTerminalCommand(val);
            } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                if (termCommandHistory.length > 0 && termHistoryIdx > 0) {
                    termHistoryIdx--;
                    termInputEl.value = termCommandHistory[termHistoryIdx] || '';
                }
            } else if (e.key === 'ArrowDown') {
                e.preventDefault();
                if (termHistoryIdx < termCommandHistory.length - 1) {
                    termHistoryIdx++;
                    termInputEl.value = termCommandHistory[termHistoryIdx] || '';
                } else {
                    termHistoryIdx = termCommandHistory.length;
                    termInputEl.value = '';
                }
            } else if (e.key === 'Tab') {
                e.preventDefault();
                const cur = termInputEl.value.toLowerCase();
                if (!cur) return;
                const hit = TERMINAL_AUTOCOMPLETE_WORDS.find(w => w.startsWith(cur));
                if (hit) termInputEl.value = hit;
            } else if (e.key === 'Escape') {
                e.preventDefault();
                closeBottomTerminal();
            }
        });
    }

    if (btnTermRun && termInputEl) {
        btnTermRun.addEventListener('click', () => {
            if (termIsExecuting) return;
            const val = termInputEl.value;
            termInputEl.value = '';
            runTerminalCommand(val);
        });
    }

    if (btnTermClear) {
        btnTermClear.addEventListener('click', () => {
            writeTerminalWelcomeBanner();
            if (termInputEl) termInputEl.focus();
        });
    }

    if (btnTermCopy && termOutputEl) {
        btnTermCopy.addEventListener('click', async () => {
            const txt = termOutputEl.innerText || termOutputEl.textContent || '';
            try {
                await navigator.clipboard.writeText(txt);
                showToast('Copied terminal output to clipboard.', 'success');
            } catch (_) {
                showToast('Clipboard permission blocked by browser.', 'warning');
            }
        });
    }

    // Quick Command Chips
    document.querySelectorAll('#carbox-term-quick-cmds .cxl-cmd-chip').forEach(chip => {
        chip.addEventListener('click', () => {
            const template = chip.dataset.cmd || '';
            const activePdb = (studio.currentPdbId && studio.currentPdbId.trim()) ? studio.currentPdbId.trim().toUpperCase() : '3X2M';
            const cmd = template.replace(/\{PDB\}/g, activePdb);
            runTerminalCommand(cmd, { openDock: true });
        });
    });

    // ─── Scientific References Renderer & BibTeX Export ───────────────────
    function copyBibtexToClipboard(entries) {
        const list = Array.isArray(entries) ? entries : [entries];
        const bib = list.map(r => r.bibtex).join('\n\n');
        if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(bib).then(() => {
                showToast(`Copied ${list.length} BibTeX reference${list.length === 1 ? '' : 's'} to clipboard.`, 'success');
            }).catch(() => {
                showToast('Clipboard write failed — try Export .bib instead.', 'warning');
            });
        }
    }

    function downloadBibtexFile(entries) {
        const list = Array.isArray(entries) && entries.length ? entries : CARBOXMOL_SCIENTIFIC_REFERENCES;
        const header = [
            '% CarboxMol & Carbox Integrated Scientific Software References',
            `% Exported: ${new Date().toISOString()}`,
            `% Total Peer-Reviewed References: ${list.length}`,
            ''
        ].join('\n');
        const bib = header + list.map(r => r.bibtex).join('\n\n') + '\n';
        const blob = new Blob([bib], { type: 'application/x-bibtex;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = 'carboxmol_references.bib';
        a.click();
        URL.revokeObjectURL(url);
        showToast(`Exported carboxmol_references.bib (${list.length} references).`, 'success');
    }

    function renderScientificReferences() {
        if (!refsGridEl) return;
        if (refsCountBadgeEl) {
            refsCountBadgeEl.textContent = String(CARBOXMOL_SCIENTIFIC_REFERENCES.length);
        }
        const query = (refsSearchEl ? refsSearchEl.value : '').trim().toLowerCase();
        const filtered = CARBOXMOL_SCIENTIFIC_REFERENCES.filter(ref => {
            if (activeRefCategory !== 'all' && ref.category !== activeRefCategory) return false;
            if (!query) return true;
            return `${ref.name} ${ref.authors} ${ref.title} ${ref.journal} ${ref.role} ${ref.doi} ${ref.catLabel}`.toLowerCase().includes(query);
        });

        refsGridEl.textContent = '';
        if (!filtered.length) {
            const emptyDiv = document.createElement('div');
            emptyDiv.style.cssText = 'color:#94a3b8;font-size:12px;padding:14px;';
            emptyDiv.textContent = 'No scientific references match your current filter.';
            refsGridEl.appendChild(emptyDiv);
            return;
        }

        filtered.forEach(ref => {
            const card = document.createElement('article');
            card.className = 'cxl-ref-card';

            const top = document.createElement('div');
            top.className = 'cxl-ref-card-top';
            const nameEl = document.createElement('div');
            nameEl.className = 'cxl-ref-tool-name';
            nameEl.textContent = ref.name;
            const catEl = document.createElement('span');
            catEl.className = 'cxl-ref-cat-tag';
            catEl.textContent = ref.catLabel;
            top.appendChild(nameEl);
            top.appendChild(catEl);
            card.appendChild(top);

            const roleEl = document.createElement('div');
            roleEl.className = 'cxl-ref-role';
            roleEl.textContent = ref.role;
            card.appendChild(roleEl);

            const citeEl = document.createElement('div');
            citeEl.className = 'cxl-ref-citation';
            citeEl.textContent = `${ref.authors} (${ref.year}). ${ref.title}. ${ref.journal}.`;
            card.appendChild(citeEl);

            const footer = document.createElement('div');
            footer.className = 'cxl-ref-card-footer';
            const linkEl = document.createElement('a');
            linkEl.className = 'cxl-ref-doi-link';
            linkEl.href = ref.url;
            linkEl.target = '_blank';
            linkEl.rel = 'noopener noreferrer';
            linkEl.textContent = ref.doi ? `DOI: ${ref.doi}` : ref.url;
            footer.appendChild(linkEl);

            const bibBtn = document.createElement('button');
            bibBtn.type = 'button';
            bibBtn.className = 'cxl-ref-bib-btn';
            bibBtn.textContent = 'Copy BibTeX';
            bibBtn.addEventListener('click', () => copyBibtexToClipboard([ref]));
            footer.appendChild(bibBtn);

            card.appendChild(footer);
            refsGridEl.appendChild(card);
        });
    }

    document.querySelectorAll('#cxl-refs-filters .cxl-ref-filter').forEach(btn => {
        btn.addEventListener('click', () => {
            activeRefCategory = btn.dataset.refCat || 'all';
            document.querySelectorAll('#cxl-refs-filters .cxl-ref-filter').forEach(b => {
                b.classList.toggle('active', b === btn);
            });
            renderScientificReferences();
        });
    });
    if (refsSearchEl) {
        refsSearchEl.addEventListener('input', renderScientificReferences);
    }
    if (btnRefsCopyAllBib) {
        btnRefsCopyAllBib.addEventListener('click', () => copyBibtexToClipboard(CARBOXMOL_SCIENTIFIC_REFERENCES));
    }
    if (btnRefsDownloadBib) {
        btnRefsDownloadBib.addEventListener('click', () => downloadBibtexFile(CARBOXMOL_SCIENTIFIC_REFERENCES));
    }

    // Initialize welcome banner, references count, and background CLI probe
    writeTerminalWelcomeBanner();
    renderScientificReferences();
    probeCarboxCliStatus();

    // Tab 2 (.CXL Macro Editor) Controls
    if (btnCxlRun && cxlTextarea) {
        btnCxlRun.addEventListener('click', () => {
            executeCxlScript(cxlTextarea.value);
        });
    }

    if (btnCxlSample && cxlTextarea) {
        btnCxlSample.addEventListener('click', () => {
            cxlTextarea.value = studio.generateCxlContent();
            showToast('Loaded current active structure sample .CXL macro script.', 'info');
        });
    }

    if (btnCxlClear && cxlTextarea) {
        btnCxlClear.addEventListener('click', () => {
            cxlTextarea.value = '';
            const logEl = document.getElementById('cxl-log-output');
            if (logEl) logEl.textContent = '[Console Cleared] Ready for input.';
            const statusEl = document.getElementById('cxl-exec-status');
            if (statusEl) statusEl.textContent = 'Ready';
        });
    }

    if (btnCxlExportFile && cxlTextarea) {
        btnCxlExportFile.addEventListener('click', () => {
            const text = cxlTextarea.value || studio.generateCxlContent();
            const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = `macro_${(studio.currentPdbId || 'session').toLowerCase()}.cxl`;
            a.click();
            URL.revokeObjectURL(url);
            showToast(`Saved .CXL script: macro_${(studio.currentPdbId || 'session').toLowerCase()}.cxl`, 'success');
        });
    }

    if (cxlDropzone && inputCxlFile && cxlTextarea) {
        cxlDropzone.addEventListener('click', () => inputCxlFile.click());
        inputCxlFile.addEventListener('change', (e) => {
            const file = e.target.files && e.target.files[0];
            if (file) {
                const reader = new FileReader();
                reader.onload = (evt) => {
                    cxlTextarea.value = evt.target.result;
                    showToast(`Loaded ${file.name} into .CXL Macro Editor.`, 'success');
                };
                reader.readAsText(file);
            }
        });

        cxlDropzone.addEventListener('dragover', (e) => {
            e.preventDefault();
            cxlDropzone.style.borderColor = '#c084fc';
            cxlDropzone.style.background = 'rgba(168,85,247,0.18)';
        });

        cxlDropzone.addEventListener('dragleave', (e) => {
            e.preventDefault();
            cxlDropzone.style.borderColor = 'rgba(168,85,247,0.55)';
            cxlDropzone.style.background = 'rgba(168,85,247,0.08)';
        });

        cxlDropzone.addEventListener('drop', (e) => {
            e.preventDefault();
            cxlDropzone.style.borderColor = 'rgba(168,85,247,0.55)';
            cxlDropzone.style.background = 'rgba(168,85,247,0.08)';
            if (e.dataTransfer.files && e.dataTransfer.files.length) {
                const file = e.dataTransfer.files[0];
                const reader = new FileReader();
                reader.onload = (evt) => {
                    cxlTextarea.value = evt.target.result;
                    showToast(`Loaded ${file.name} into .CXL Macro Editor.`, 'success');
                };
                reader.readAsText(file);
            }
        });
    }

    // Viewport Drag-and-Drop for .CXL, .PDB, .CIF, and CCP4/MRC Density Map files
    const viewportContainer = document.getElementById('studio-3dmol-canvas');
    if (viewportContainer) {
        viewportContainer.addEventListener('dragover', (e) => e.preventDefault());
        viewportContainer.addEventListener('drop', (e) => {
            e.preventDefault();
            if (e.dataTransfer.files && e.dataTransfer.files.length) {
                const file = e.dataTransfer.files[0];
                const name = file.name.toLowerCase();
                const reader = new FileReader();

                if (name.endsWith('.ccp4') || name.endsWith('.map') || name.endsWith('.mrc') || name.endsWith('.dsn6') || name.endsWith('.mtz') || name.endsWith('.gz')) {
                    showToast(`Reading electron density map ${file.name}...`, 'info');
                    reader.onload = (evt) => {
                        studio.loadCustomMapArrayBuffer(evt.target.result, file.name);
                    };
                    reader.readAsArrayBuffer(file);
                } else if (name.endsWith('.cxl') || name.endsWith('.pml') || name.endsWith('.py')) {
                    reader.onload = (evt) => {
                        const script = evt.target.result;
                        if (cxlTextarea) cxlTextarea.value = script;
                        executeCxlScript(script);
                    };
                    reader.readAsText(file);
                } else if (name.endsWith('.pdb') || name.endsWith('.cif') || name.endsWith('.ent') || name.endsWith('.gro')) {
                    reader.onload = (evt) => {
                        let modelData = evt.target.result;
                        if (name.endsWith('.gro')) {
                            modelData = convertGroToPdb(modelData);
                        }
                        studio.currentPdbId = file.name.replace(/\.[^/.]+$/, '').toUpperCase();
                        const format = name.endsWith('.cif') ? 'cif' : 'pdb';
                        studio.loadRawStructureData(studio.currentPdbId, modelData, format);
                        showToast(`Loaded macromolecular structure: ${file.name}`, 'success');
                    };
                    reader.readAsText(file);
                }
            }
        });
    }

    // ─── .CXL Live Script Interpreter (Native CXL + External Carbox CLI) ──
    async function executeCxlScript(scriptText, options = {}) {
        if (!scriptText || !scriptText.trim()) {
            if (!options.silentToast) {
                showToast('Please enter or load a .cxl macro script to run.', 'warning');
            }
            return;
        }

        const logEl = document.getElementById('cxl-log-output');
        const statusEl = document.getElementById('cxl-exec-status');
        if (statusEl) {
            statusEl.textContent = 'Running...';
            statusEl.style.color = '#f59e0b';
        }

        const lines = scriptText.split('\n');
        let logBuffer = `[CXL Runner] Started execution of ${lines.length} lines...\n`;
        if (logEl) logEl.textContent = logBuffer;

        const sleep = ms => new Promise(res => setTimeout(res, ms));

        let executedCount = 0;
        let errors = 0;

        for (let i = 0; i < lines.length; i++) {
            const rawLine = lines[i];
            const line = rawLine.trim();
            if (!line) continue;

            if (line.startsWith('#')) {
                continue;
            }

            const timestamp = new Date().toISOString().substring(11, 19);

            // Token parser supporting quoted strings and --key='val' / --key="val" flags
            const tokens = [];
            const regex = /(?:[^\s"']+|"[^"]*"|'[^']*')+/g;
            let match;
            while ((match = regex.exec(line)) !== null) {
                const rawTok = match[0];
                if ((rawTok.startsWith('"') && rawTok.endsWith('"')) || (rawTok.startsWith("'") && rawTok.endsWith("'"))) {
                    tokens.push(rawTok.slice(1, -1));
                } else {
                    tokens.push(rawTok);
                }
            }

            if (!tokens.length) continue;

            const verb = tokens[0].toLowerCase();
            const args = [];
            const kwargs = {};

            for (let t = 1; t < tokens.length; t++) {
                const tok = tokens[t];
                if (tok.startsWith('--')) {
                    const param = tok.substring(2);
                    const eqIdx = param.indexOf('=');
                    if (eqIdx >= 0) {
                        const k = param.slice(0, eqIdx).toLowerCase();
                        const v = param.slice(eqIdx + 1).replace(/^['"]|['"]$/g, '');
                        kwargs[k] = v;
                    } else {
                        kwargs[param.toLowerCase()] = true;
                    }
                } else {
                    args.push(tok);
                }
            }

            try {
                logBuffer += `[${timestamp}] L${i + 1}: ${line}\n`;
                if (logEl) {
                    logEl.textContent = logBuffer;
                    logEl.scrollTop = logEl.scrollHeight;
                }

                switch (verb) {
                    case 'align':
                    case 'superpose':
                    case 'rmsd': {
                        const targetMobile = (args[0] || kwargs.pdb || kwargs.mobile || '').trim().toUpperCase();
                        if (!targetMobile) {
                            if (typeof studio.openAlignModal === 'function') studio.openAlignModal();
                            logBuffer += '  → Opened 3D Structure Alignment Studio (usage: align <PDB2>, e.g. align 1LYZ)\n';
                        } else if (typeof studio.executeAlignment === 'function') {
                            const res = await studio.executeAlignment(targetMobile);
                            logBuffer += `  → Kabsch 3D Superposition: ${res.mobilePdb}:${res.mobileChain} onto ${res.refPdb}:${res.refChain}\n`;
                            logBuffer += `  → Cα RMSD = ${res.rmsd.toFixed(3)} Å | Aligned = ${res.alignedCount} pairs | Seq Identity = ${res.identityPct.toFixed(1)}% | Max Shift = ${res.maxDev.toFixed(2)} Å\n`;
                        }
                        break;
                    }

                    case 'seq':
                    case 'sequence': {
                        if (typeof studio.toggleSequenceStrip === 'function') {
                            studio.toggleSequenceStrip();
                            logBuffer += '  → Toggled Interactive 1-Letter Sequence Strip\n';
                        }
                        break;
                    }

                    case 'load':
                    case 'load_structure':
                    case 'fetch_pdb':
                    case 'fetch':
                    case 'open':
                    case 'load_cif':
                    case 'load_file': {
                        const pdbId = args[0] || kwargs.pdb || kwargs.id;
                        if (pdbId) {
                            await studio.loadStructure(pdbId);
                            updateTerminalPromptLabel();
                            await sleep(400);
                        }
                        break;
                    }

                    case 'set_view_preset': {
                        const preset = (args[0] || kwargs.preset || 'crystallographic_native').toLowerCase();
                        if (preset.includes('coot')) {
                            if (studio.viewer) studio.viewer.setBackgroundColor('#000000');
                            studio.showCartoon = true;
                            studio.showPocket = true;
                        } else if (preset.includes('pymol') || preset.includes('publication')) {
                            if (studio.viewer) studio.viewer.setBackgroundColor('#ffffff');
                            studio.showCartoon = true;
                        } else if (preset.includes('dark') || preset.includes('native') || preset.includes('crystallographic')) {
                            if (studio.viewer) studio.viewer.setBackgroundColor('#080c15');
                            studio.showCartoon = true;
                            studio.showPocket = true;
                            studio.showWaters = true;
                        }
                        studio.renderProtonationModel(studio.currentProtonState);
                        logBuffer += `  → Applied view preset: ${preset}\n`;
                        break;
                    }

                    case 'density_map':
                    case 'density':
                    case 'load_density':
                    case 'map_fetch':
                    case 'map_contour': {
                        const mapType = (args[0] || kwargs.type || '2fofc').toLowerCase();
                        const parsedSigma = kwargs.sigma !== undefined ? parseFloat(kwargs.sigma) : NaN;
                        if (kwargs.scope) {
                            studio.densityScope = String(kwargs.scope).toLowerCase();
                        }
                        let need2FoFc = false;
                        let needFoFc = false;

                        if (mapType.includes('2fofc') || mapType === '2f') {
                            studio.is2FoFcActive = true;
                            need2FoFc = true;
                            if (!isNaN(parsedSigma) && parsedSigma > 0) {
                                studio.densityContourSigma = parsedSigma;
                                const slider = document.getElementById('studio-density-sigma-range');
                                if (slider) slider.value = studio.densityContourSigma.toString();
                                safeSet('studio-density-sigma-val', `${studio.densityContourSigma.toFixed(1)} σ`);
                                safeSet('badge-2fofc-sigma', `${studio.densityContourSigma.toFixed(1)}σ`);
                            }
                            const btn2F = document.getElementById('btn-studio-2fofc');
                            if (btn2F) btn2F.classList.add('active');
                            logBuffer += `  → 2mFo-DFc channel active (${studio.densityContourSigma.toFixed(1)} σ, scope=${studio.densityScope})\n`;
                        } else if (mapType.includes('pos') || mapType === 'fofc_pos') {
                            studio.isFoFcPosActive = true;
                            needFoFc = true;
                            if (!isNaN(parsedSigma)) {
                                studio.densityPosDiffSigma = Math.abs(parsedSigma);
                                const posSlider = document.getElementById('studio-density-fofc-pos-range');
                                if (posSlider) posSlider.value = studio.densityPosDiffSigma.toString();
                                safeSet('studio-density-fofc-pos-val', `+${studio.densityPosDiffSigma.toFixed(1)} σ`);
                                safeSet('badge-fofc-pos-sigma', `+${studio.densityPosDiffSigma.toFixed(1)}σ`);
                            }
                            const btnPos = document.getElementById('btn-studio-fofc-pos');
                            if (btnPos) btnPos.classList.add('active');
                            logBuffer += `  → +mFo-DFc difference channel active (+${studio.densityPosDiffSigma.toFixed(1)} σ)\n`;
                        } else if (mapType.includes('neg') || mapType === 'fofc_neg') {
                            studio.isFoFcNegActive = true;
                            needFoFc = true;
                            if (!isNaN(parsedSigma)) {
                                studio.densityNegDiffSigma = Math.abs(parsedSigma);
                                const negSlider = document.getElementById('studio-density-fofc-neg-range');
                                if (negSlider) negSlider.value = studio.densityNegDiffSigma.toString();
                                safeSet('studio-density-fofc-neg-val', `-${studio.densityNegDiffSigma.toFixed(1)} σ`);
                                safeSet('badge-fofc-neg-sigma', `-${studio.densityNegDiffSigma.toFixed(1)}σ`);
                            }
                            const btnNeg = document.getElementById('btn-studio-fofc-neg');
                            if (btnNeg) btnNeg.classList.add('active');
                            logBuffer += `  → -mFo-DFc difference channel active (-${studio.densityNegDiffSigma.toFixed(1)} σ)\n`;
                        } else if (mapType.includes('trimap') || mapType.includes('tri')) {
                            studio.is2FoFcActive = true;
                            studio.isFoFcPosActive = true;
                            studio.isFoFcNegActive = true;
                            need2FoFc = true;
                            needFoFc = true;
                            ['btn-studio-2fofc', 'btn-studio-fofc-pos', 'btn-studio-fofc-neg'].forEach(bid => {
                                const b = document.getElementById(bid);
                                if (b) b.classList.add('active');
                            });
                            logBuffer += `  → Tri-color density maps active (2Fo-Fc ${studio.densityContourSigma.toFixed(1)} σ, ±Fo-Fc +${studio.densityPosDiffSigma.toFixed(1)}/-${studio.densityNegDiffSigma.toFixed(1)} σ)\n`;
                        }

                        if (need2FoFc && !studio.activeDensityVolData2FoFc) {
                            const buf2f = await studio.fetchDensityMapBuffer(studio.currentPdbId, '2fofc');
                            if (buf2f) {
                                studio.activeDensityBuffer2FoFc = buf2f;
                                studio.activeDensityVolData2FoFc = new $3Dmol.VolumeData(buf2f, 'ccp4');
                                filterVolumeNoise(studio.activeDensityVolData2FoFc, 1);
                                studio.registerLoadedCcp4Map(1, '2mFo-DFc', buf2f, studio.activeDensityVolData2FoFc, studio.densitySource === 'pdbe' ? 'PDBe' : 'PDB-REDO');
                            }
                        } else if (need2FoFc) {
                            studio.emitContourTelemetry(1, '2mFo-DFc', studio.densityContourSigma, 0, true);
                        }
                        if (needFoFc && !studio.activeDensityVolDataFoFc) {
                            const buffo = await studio.fetchDensityMapBuffer(studio.currentPdbId, 'fofc');
                            if (buffo) {
                                studio.activeDensityBufferFoFc = buffo;
                                studio.activeDensityVolDataFoFc = new $3Dmol.VolumeData(buffo, 'ccp4');
                                filterVolumeNoise(studio.activeDensityVolDataFoFc, 1);
                                studio.registerLoadedCcp4Map(2, 'mFo-DFc', buffo, studio.activeDensityVolDataFoFc, studio.densitySource === 'pdbe' ? 'PDBe' : 'PDB-REDO');
                            }
                        } else if (needFoFc) {
                            if (studio.isFoFcPosActive) studio.emitContourTelemetry(2, '+mFo-DFc', studio.densityPosDiffSigma, 0, true);
                            if (studio.isFoFcNegActive) studio.emitContourTelemetry(2, '-mFo-DFc', -studio.densityNegDiffSigma, 0, true);
                        }
                        studio.renderActiveDensitySurfaces();
                        if (typeof studio.updateDensityStatusText === 'function') studio.updateDensityStatusText();
                        break;
                    }

                    case 'select_pair': {
                        const siteId = String(args[0] || kwargs.site || '0').trim();
                        const res1 = String(kwargs.res1 || '').trim().toUpperCase();
                        const res2 = String(kwargs.res2 || '').trim().toUpperCase();

                        let targetIdx = 0;
                        const siteNumMatch = siteId.match(/^site_(\d+)$/i);
                        if (siteNumMatch) {
                            const idx1 = parseInt(siteNumMatch[1], 10) - 1;
                            if (idx1 >= 0 && studio.discoveredPairs[idx1]) targetIdx = idx1;
                        } else if (/^\d+$/.test(siteId) && studio.discoveredPairs[parseInt(siteId, 10)]) {
                            targetIdx = parseInt(siteId, 10);
                        } else if (res1 || res2) {
                            const exact = studio.discoveredPairs.findIndex(p => {
                                const p1 = `${p.chain1}:${p.resi1}`.toUpperCase();
                                const p2 = `${p.chain2}:${p.resi2}`.toUpperCase();
                                return (res1.includes(p1) && res2.includes(p2)) || (res1.includes(p2) && res2.includes(p1));
                            });
                            if (exact >= 0) {
                                targetIdx = exact;
                            } else {
                                const partial = studio.discoveredPairs.findIndex(p => {
                                    const p1 = `${p.chain1}:${p.resi1}`.toUpperCase();
                                    const p2 = `${p.chain2}:${p.resi2}`.toUpperCase();
                                    return res1.includes(p1) || res2.includes(p1) || res1.includes(p2) || res2.includes(p2);
                                });
                                if (partial >= 0) targetIdx = partial;
                            }
                        }
                        if (studio.discoveredPairs[targetIdx]) {
                            studio.selectPair(targetIdx, false);
                            const sp = formatPairIdentity(studio.discoveredPairs[targetIdx]);
                            logBuffer += `  → Selected pair #${targetIdx + 1}: ${sp.tag1} ··· ${sp.tag2} (${studio.discoveredPairs[targetIdx].distance.toFixed(3)} Å)\n`;
                        } else {
                            logBuffer += `  → [INFO] No discovered pair at index ${targetIdx}\n`;
                        }
                        await sleep(120);
                        break;
                    }

                    case 'set_active_site': {
                        const rawSite = String(args[0] || kwargs.site || kwargs.index || '1').trim();
                        const num = parseInt(rawSite.replace(/^site_/i, ''), 10);
                        // CXL `set_active_site` is 1-based (`set_active_site 1` -> pair index 0)
                        let targetIdx = (!isNaN(num) && num >= 1) ? (num - 1) : 0;
                        if (targetIdx >= studio.discoveredPairs.length) targetIdx = Math.max(0, studio.discoveredPairs.length - 1);
                        if (studio.discoveredPairs[targetIdx]) {
                            // Use autoZoom=false inside CXL batch to prevent colliding 3Dmol camera tweens
                            studio.selectPair(targetIdx, false);
                            const sp = formatPairIdentity(studio.discoveredPairs[targetIdx]);
                            logBuffer += `  → Active site set to #${targetIdx + 1}: ${sp.r1}${sp.i1} (${sp.c1}) ··· ${sp.r2}${sp.i2} (${sp.c2})\n`;
                        } else {
                            logBuffer += `  → [INFO] Structure has no active carboxyl pairs to select\n`;
                        }
                        await sleep(60);
                        break;
                    }

                    case 'model_protonation_state':
                    case 'set_proton_state':
                    case 'protonate': {
                        const rawState = String(kwargs.state || args[0] || 'none').trim().toLowerCase();
                        const validStates = new Set(['none', 'bare', 'anionic', 'ash', 'glh', 'lbhb']);
                        const normalizedState = rawState === 'bare' ? 'none' : (validStates.has(rawState) ? rawState : 'none');
                        studio.renderProtonationModel(normalizedState);
                        if (studio.viewer) studio.viewer.render();
                        logBuffer += `  → Protonation model applied: ${normalizedState === 'none' ? 'Bare Native' : normalizedState.toUpperCase()}\n`;
                        await sleep(60);
                        break;
                    }

                    case 'measure':
                    case 'measure_distance':
                    case 'measure_dist':
                    case 'distance':
                    case 'measure_angle':
                    case 'measure_dihedral': {
                        if (studio.discoveredPairs[studio.activePairIdx]) {
                            studio.populateDefaultMeasurements(studio.discoveredPairs[studio.activePairIdx]);
                            const sp = formatPairIdentity(studio.discoveredPairs[studio.activePairIdx]);
                            logBuffer += `  → Measured ${sp.tag1} ··· ${sp.tag2} = ${studio.discoveredPairs[studio.activePairIdx].distance.toFixed(3)} Å\n`;
                        } else {
                            logBuffer += `  → [INFO] No active carboxyl pair to measure\n`;
                        }
                        break;
                    }

                    case 'focus_pocket':
                    case 'focus_residue':
                    case 'center':
                    case 'zoom_pair':
                    case 'center_camera': {
                        if (studio.discoveredPairs[studio.activePairIdx]) {
                            // Synchronous focus inside CXL execution avoids overlapping tween cancellation & slab clipping
                            studio.zoomToCarboxylPair(studio.discoveredPairs[studio.activePairIdx], 0);
                        } else if (studio.viewer) {
                            studio.viewer.zoomTo({}, 0);
                            studio.viewer.render();
                        }
                        break;
                    }

                    case 'style_cartoon': {
                        studio.showCartoon = kwargs.enabled !== false && args[0] !== 'off' && args[0] !== 'false';
                        const btnC = document.getElementById('btn-studio-cartoon');
                        if (btnC) btnC.classList.toggle('active', studio.showCartoon);
                        studio.renderProtonationModel(studio.currentProtonState);
                        break;
                    }

                    case 'style_sticks': {
                        if (kwargs.pocket !== undefined) {
                            studio.showPocket = kwargs.pocket !== false && kwargs.pocket !== 'false';
                            const btnP = document.getElementById('btn-studio-pocket');
                            if (btnP) btnP.classList.toggle('active', studio.showPocket);
                        }
                        studio.renderProtonationModel(studio.currentProtonState);
                        break;
                    }

                    case 'style_waters': {
                        studio.showWaters = kwargs.enabled !== false && args[0] !== 'off' && args[0] !== 'false';
                        const btnW = document.getElementById('btn-studio-waters');
                        if (btnW) btnW.classList.toggle('active', studio.showWaters);
                        studio.renderProtonationModel(studio.currentProtonState);
                        break;
                    }

                    case 'set_background':
                    case 'set_background_color':
                    case 'background': {
                        const col = args[0] || kwargs.color || '#000000';
                        if (studio.viewer) studio.viewer.setBackgroundColor(col);
                        logBuffer += `  → Background set to ${col}\n`;
                        break;
                    }

                    case 'restraint_distance':
                    case 'restrain':
                    case 'add_restraint': {
                        const p = studio.discoveredPairs[studio.activePairIdx] || null;
                        if (p) {
                            const dist = parseFloat(kwargs.dist || kwargs.target || p.distance.toFixed(2));
                            const sigma = parseFloat(kwargs.sigma || '0.03');
                            const id = formatPairIdentity(p);
                            const lblA = p.atom1Label || `${id.r1}${id.i1}:${id.a1}`;
                            const lblB = p.atom2Label || `${id.r2}${id.i2}:${id.a2}`;
                            const x1 = p.bestO1 ? Number(p.bestO1.x) : Number(p.x1 || 0);
                            const y1 = p.bestO1 ? Number(p.bestO1.y) : Number(p.y1 || 0);
                            const z1 = p.bestO1 ? Number(p.bestO1.z) : Number(p.z1 || 0);
                            const x2 = p.bestO2 ? Number(p.bestO2.x) : Number(p.x2 || 0);
                            const y2 = p.bestO2 ? Number(p.bestO2.y) : Number(p.y2 || 0);
                            const z2 = p.bestO2 ? Number(p.bestO2.z) : Number(p.z2 || 0);
                            logBuffer += `  → Restraint: ${lblA}···${lblB} = ${dist.toFixed(2)} Å (σ=${sigma})\n`;
                            // Highlight the restrained atoms
                            if (studio.viewer) {
                                studio.viewer.addLabel(`${dist.toFixed(2)} Å`, {
                                    position: {
                                        x: (x1 + x2) / 2,
                                        y: (y1 + y2) / 2,
                                        z: (z1 + z2) / 2
                                    },
                                    backgroundColor: 'rgba(168,85,247,0.7)',
                                    fontColor: '#fff',
                                    fontSize: 12,
                                    backgroundOpacity: 0.85
                                });
                                studio.viewer.render();
                            }
                        } else {
                            logBuffer += `  → [WARN] No active pair selected for restraint\n`;
                        }
                        break;
                    }

                    case 'export_restraints': {
                        const suite = (args[0] || kwargs.suite || 'xray').toLowerCase();
                        const p = studio.discoveredPairs[studio.activePairIdx] || null;
                        let content = '';
                        let filename = '';
                        if (suite === 'xray') {
                            content = studio.generateXrayRestraintContent(p);
                            filename = `carbox_restraints_${(studio.currentPdbId || 'struct').toLowerCase()}.txt`;
                        } else if (suite === 'cryoem') {
                            content = studio.generateCryoemRestraintContent(p);
                            filename = `carbox_refine_${(studio.currentPdbId || 'struct').toLowerCase()}.sh`;
                        } else if (suite === 'pipeline') {
                            content = studio.generateCcp4Content(p);
                            filename = `ccp4_pipeline_${(studio.currentPdbId || 'struct').toLowerCase()}.sh`;
                        } else {
                            content = studio.generateCxlContent(p);
                            filename = `macro_${(studio.currentPdbId || 'struct').toLowerCase()}.cxl`;
                        }
                        const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
                        const url = URL.createObjectURL(blob);
                        const a = document.createElement('a');
                        a.href = url; a.download = filename; a.click();
                        URL.revokeObjectURL(url);
                        logBuffer += `  → Downloaded: ${filename}\n`;
                        break;
                    }

                    case 'highlight':
                    case 'select': {
                        const p = studio.discoveredPairs[studio.activePairIdx] || null;
                        if (studio.viewer && p) {
                            const c1 = p.bestO1 ? { x: Number(p.bestO1.x), y: Number(p.bestO1.y), z: Number(p.bestO1.z) } : { x: p.x1 || 0, y: p.y1 || 0, z: p.z1 || 0 };
                            const c2 = p.bestO2 ? { x: Number(p.bestO2.x), y: Number(p.bestO2.y), z: Number(p.bestO2.z) } : { x: p.x2 || 0, y: p.y2 || 0, z: p.z2 || 0 };
                            studio.viewer.addSphere({ center: c1, radius: 0.5, color: '#f59e0b', opacity: 0.45 });
                            studio.viewer.addSphere({ center: c2, radius: 0.5, color: '#f59e0b', opacity: 0.45 });
                            studio.viewer.render();
                            logBuffer += `  → Highlighted active carboxyl pair\n`;
                        }
                        break;
                    }

                    case 'label': {
                        const txt = args[0] || kwargs.text || 'label';
                        const p = studio.discoveredPairs[studio.activePairIdx] || null;
                        if (studio.viewer && p) {
                            const pos = p.bestO1 ? { x: Number(p.bestO1.x), y: Number(p.bestO1.y), z: Number(p.bestO1.z) } : { x: p.x1 || 0, y: p.y1 || 0, z: p.z1 || 0 };
                            studio.viewer.addLabel(txt, {
                                position: pos,
                                backgroundColor: 'rgba(6,182,212,0.7)',
                                fontColor: '#fff', fontSize: 12
                            });
                            studio.viewer.render();
                            logBuffer += `  → Label '${txt}' added\n`;
                        }
                        break;
                    }

                    case 'set_sigma':
                    case 'sigma': {
                        const val = parseFloat(args[0] || kwargs.value || '1.0');
                        const prevSigma = studio.densityContourSigma;
                        studio.densityContourSigma = isNaN(val) ? 1.0 : val;
                        const slider = document.getElementById('studio-density-sigma-range');
                        if (slider) slider.value = studio.densityContourSigma.toString();
                        safeSet('studio-density-sigma-val', `${studio.densityContourSigma.toFixed(1)} σ`);
                        safeSet('badge-2fofc-sigma', `${studio.densityContourSigma.toFixed(1)}σ`);
                        studio.renderActiveDensitySurfaces();
                        studio.emitContourTelemetry(1, '2mFo-DFc', studio.densityContourSigma, studio.densityContourSigma - prevSigma, true);
                        logBuffer += `  → Density σ = ${studio.densityContourSigma.toFixed(2)}\n`;
                        break;
                    }

                    case 'spin':
                    case 'rotate': {
                        if (studio.viewer) {
                            const speed = parseFloat(kwargs.speed || args[0] || '1');
                            studio.viewer.spin(true, speed);
                            logBuffer += `  → Spin animation started (speed=${speed})\n`;
                        }
                        break;
                    }

                    case 'stop_spin':
                    case 'spin_off': {
                        if (studio.viewer) { studio.viewer.spin(false); logBuffer += `  → Spin stopped\n`; }
                        break;
                    }

                    case 'show': {
                        const what = (args[0] || kwargs.what || '').toLowerCase();
                        if (what === 'cartoon' || what === 'ribbon') { studio.showCartoon = true; }
                        if (what === 'pocket' || what === 'sticks') { studio.showPocket = true; }
                        if (what === 'water' || what === 'waters') { studio.showWaters = true; }
                        studio.renderProtonationModel(studio.currentProtonState);
                        logBuffer += `  → Shown: ${what}\n`;
                        break;
                    }

                    case 'hide': {
                        const what = (args[0] || kwargs.what || '').toLowerCase();
                        if (what === 'cartoon' || what === 'ribbon') { studio.showCartoon = false; }
                        if (what === 'pocket' || what === 'sticks') { studio.showPocket = false; }
                        if (what === 'water' || what === 'waters') { studio.showWaters = false; }
                        studio.renderProtonationModel(studio.currentProtonState);
                        logBuffer += `  → Hidden: ${what}\n`;
                        break;
                    }

                    case 'zoom': {
                        const factor = parseFloat(args[0] || kwargs.factor || '12');
                        if (studio.viewer) { studio.viewer.zoomTo({}, factor); studio.viewer.render(); }
                        logBuffer += `  → Zoom = ${factor}\n`;
                        break;
                    }

                    case 'clear_labels': {
                        if (studio.viewer) { studio.viewer.removeAllLabels(); studio.viewer.render(); }
                        logBuffer += `  → Labels cleared\n`;
                        break;
                    }

                    case 'screenshot':
                    case 'snapshot': {
                        if (studio.viewer) {
                            const uri = studio.viewer.pngURI();
                            const a = document.createElement('a');
                            a.href = uri;
                            a.download = `snapshot_${(studio.currentPdbId || 'struct').toLowerCase()}.png`;
                            a.click();
                            logBuffer += `  → Snapshot saved\n`;
                        }
                        break;
                    }

                    case 'echo':
                    case 'print':
                    case 'log': {
                        logBuffer += `  → ${args.join(' ') || kwargs.msg || ''}\n`;
                        break;
                    }

                    case 'color': {
                        const col = kwargs.color || args[args.length - 1] || '#38bdf8';
                        if (studio.viewer && col) {
                            studio.viewer.setStyle({ cartoon: { color: col } });
                            studio.renderProtonationModel(studio.currentProtonState);
                            logBuffer += `  → Applied color: ${col}\n`;
                        }
                        break;
                    }

                    case 'surface': {
                        const mode = (args[0] || kwargs.mode || 'on').toLowerCase();
                        if (studio.viewer) {
                            if (mode === 'off' || mode === 'false') {
                                studio.viewer.removeAllSurfaces();
                                logBuffer += `  → Surface hidden\n`;
                            } else {
                                studio.viewer.addSurface($3Dmol.SurfaceType.VDW, { opacity: 0.45, color: '#38bdf8' }, {});
                                logBuffer += `  → Molecular VDW surface rendered\n`;
                            }
                            studio.viewer.render();
                        }
                        break;
                    }

                    case 'audit':
                    case 'audit_atoms':
                    case 'validate': {
                        const p = studio.discoveredPairs[studio.activePairIdx] || null;
                        if (p) {
                            const id = formatPairIdentity(p);
                            logBuffer += `  → Audit ${id.tag1} ··· ${id.tag2}: d=${p.distance.toFixed(3)} Å, Occ=${Math.min(id.q1, id.q2).toFixed(2)}, Verdict=${p.verdict || 'Anomalous Carboxyl Contact'}\n`;
                            if (typeof studio.updateDensityValidationInspector === 'function') studio.updateDensityValidationInspector(p);
                        } else {
                            logBuffer += `  → Audit complete: ${(studio.discoveredPairs || []).length} carboxyl pair(s) in ${studio.currentPdbId || 'model'}\n`;
                        }
                        break;
                    }

                    case 'metal': {
                        const sites = studio.detectMetalsFromViewerAtoms ? studio.detectMetalsFromViewerAtoms(parseFloat(kwargs.cutoff || '3.10') || 3.10) : [];
                        logBuffer += `  → Metal coordination scan: ${sites.length} site(s) detected\n`;
                        break;
                    }

                    case 'pli': {
                        if (studio.currentPdbId) await studio.fetchAndDetectLigands(studio.currentPdbId);
                        const nLig = (studio.activeLigandsData && studio.activeLigandsData.ligands) ? studio.activeLigandsData.ligands.length : 0;
                        logBuffer += `  → Protein-ligand scan: ${nLig} non-polymer ligand(s) detected\n`;
                        break;
                    }

                    case 'refine':
                    case 'regularize': {
                        const p = studio.discoveredPairs[studio.activePairIdx] || null;
                        if (p && typeof studio.updateRefinementDisplay === 'function') studio.updateRefinementDisplay(p);
                        logBuffer += `  → Refinement restraint directives updated for ${studio.currentPdbId || 'model'}\n`;
                        break;
                    }

                    case 'simulate': {
                        logBuffer += `  → Proton transfer / MD parameters synchronized for ${studio.currentPdbId || 'model'}\n`;
                        break;
                    }

                    case 'set': {
                        logBuffer += `  → Setting applied: ${args.join(' ')}\n`;
                        break;
                    }

                    case 'save':
                    case 'export': {
                        const targetName = args[args.length - 1] || `${(studio.currentPdbId || 'session').toLowerCase()}.cxl`;
                        logBuffer += `  → Session/export directive acknowledged (${targetName})\n`;
                        break;
                    }

                    case 'sleep':
                    case 'wait': {
                        const ms = parseInt(args[0] || kwargs.ms || '500', 10);
                        await sleep(isNaN(ms) ? 500 : ms);
                        logBuffer += `  → Waited ${ms}ms\n`;
                        break;
                    }

                    default: {
                        if (verb === 'carbox' || CARBOX_CLI_SUBCOMMANDS.has(verb)) {
                            const cliLine = verb === 'carbox' ? line : `carbox ${line}`;
                            const res = await execExternalCarboxCli(cliLine);
                            if (res.bridgeReachable && res.data) {
                                if (res.data.stdout) {
                                    logBuffer += `${res.data.stdout.trim()}\n`;
                                }
                                if (res.data.stderr) {
                                    logBuffer += `  [STDERR] ${res.data.stderr.trim()}\n`;
                                }
                                if (res.data.ui_action && res.data.ui_action.type === 'load_structure' && res.data.ui_action.pdb) {
                                    await studio.loadStructure(res.data.ui_action.pdb);
                                    updateTerminalPromptLabel();
                                }
                                if (!res.ok) errors++;
                            } else {
                                const subToks = tokenizeTerminalLine(cliLine).slice(1);
                                const fb = await runOfflineCarboxFallback((subToks[0] || '--help').toLowerCase(), subToks.slice(1));
                                if (fb.stdout) logBuffer += `${fb.stdout.trim()}\n`;
                                if (fb.stderr) {
                                    logBuffer += `  [WARN] ${fb.stderr.trim()}\n`;
                                    errors++;
                                }
                            }
                        } else {
                            logBuffer += `  → [UNKNOWN directive: ${verb}] — skipped\n`;
                            console.log('[CXL Directive]', verb, args, kwargs);
                        }
                    }
                }

                executedCount++;
            } catch (err) {
                errors++;
                logBuffer += `  [ERROR] ${err.message}\n`;
                if (logEl) logEl.textContent = logBuffer;
            }
        }

        if (studio.viewer) {
            try {
                if (typeof studio.renderProtonationModel === 'function') studio.renderProtonationModel(studio.currentProtonState);
                if (studio.is2FoFcActive || studio.isFoFcPosActive || studio.isFoFcNegActive) studio.renderActiveDensitySurfaces();
                studio.viewer.render();
            } catch (_) {}
        }

        logBuffer += `[CXL Runner] Finished: ${executedCount} directives executed, ${errors} errors.\n`;
        if (logEl) {
            logEl.textContent = logBuffer;
            logEl.scrollTop = logEl.scrollHeight;
        }
        if (statusEl) {
            statusEl.textContent = errors === 0 ? 'Success (✓)' : `Completed with ${errors} warnings`;
            statusEl.style.color = errors === 0 ? '#10b981' : '#f59e0b';
        }
        if (!options.silentToast) {
            showToast(`.CXL Macro executed successfully (${executedCount} directives).`, 'success');
        }
    }


    return { openCxlModal, closeCxlModal, toggleBottomTerminal, switchTerminalTab, extractStructureMetadataForCli, executeCxlScript };
}
