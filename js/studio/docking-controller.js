/**
 * CarboxMol Molecular Docking Studio UI Controller
 * Dual-Runtime Architecture:
 *   1. Native AutoDock Vina (`vina` via local server.py `/api/docking/*`) when available
 *   2. Browser-Native Vina-Calibrated Docking Engine (`docking-engine.js`) on static web/PWA
 *      hosts (https://carboxmol.github.io) or hosts without `vina` installed.
 */
import { getCarboxApiBase, hasCarboxApiBackend } from '../core/config.js';
import { escapeHtml, showToast } from '../core/dom.js';
import {
    PRESET_LIGANDS,
    parseSdfLigand,
    parsePdbLigand,
    buildLigandFromViewerAtoms,
    fetchLigandFromPubChem,
    detectBindingSiteBox,
    buildVinaCliScript,
    runBrowserDocking
} from './docking-engine.js';

const WATER_NAMES = new Set(['HOH', 'WAT', 'DOD', 'H2O', 'SOL', 'TIP', 'TIP3', 'OH2']);
const METAL_NAMES = new Set(['ZN', 'MG', 'CA', 'FE', 'MN', 'CU', 'CO', 'NI', 'NA', 'K', 'CD', 'HG', 'PT', 'AU', 'CL']);

export function initMolecularDockingUI(studio) {
    const btnOpenModal = document.getElementById('btn-studio-docking');
    const modal = document.getElementById('modal-molecular-docking');
    const btnClose = document.getElementById('btn-close-docking-modal');
    const badgeRuntime = document.getElementById('dock-runtime-badge');

    const lblReceptor = document.getElementById('dock-receptor-label');
    const selectSource = document.getElementById('dock-ligand-source');
    const wrapNative = document.getElementById('dock-wrap-native');
    const selectNativeLig = document.getElementById('dock-select-native');
    const wrapPreset = document.getElementById('dock-wrap-preset');
    const selectPreset = document.getElementById('dock-select-preset');
    const wrapPubchem = document.getElementById('dock-wrap-pubchem');
    const inputPubchem = document.getElementById('dock-input-pubchem');
    const btnFetchPubchem = document.getElementById('btn-dock-fetch-pubchem');
    const wrapUpload = document.getElementById('dock-wrap-upload');
    const inputUpload = document.getElementById('dock-input-file');
    const lblLigSummary = document.getElementById('dock-ligand-summary');

    const inputCx = document.getElementById('dock-box-cx');
    const inputCy = document.getElementById('dock-box-cy');
    const inputCz = document.getElementById('dock-box-cz');
    const inputSx = document.getElementById('dock-box-sx');
    const inputSy = document.getElementById('dock-box-sy');
    const inputSz = document.getElementById('dock-box-sz');
    const lblBoxSource = document.getElementById('dock-box-source-label');

    const selectExhaust = document.getElementById('dock-select-exhaustiveness');
    const selectModes = document.getElementById('dock-select-modes');

    const btnAutoBox = document.getElementById('btn-dock-autobox');
    const btnToggleBox = document.getElementById('btn-dock-preview-box');
    const btnRun = document.getElementById('btn-dock-run');
    const btnAbort = document.getElementById('btn-dock-abort');
    const btnClear3D = document.getElementById('btn-dock-clear-3d');
    const btnExportPdb = document.getElementById('btn-dock-export-pdb');
    const btnExportPdbqt = document.getElementById('btn-dock-export-pdbqt');
    const btnExportScript = document.getElementById('btn-dock-export-script');

    const progressWrap = document.getElementById('dock-progress-container');
    const progressFill = document.getElementById('dock-progress-bar-fill');
    const progressText = document.getElementById('dock-current-stage-text');
    const progressPct = document.getElementById('dock-progress-percent');
    const posesTbody = document.getElementById('dock-poses-tbody');
    const consoleOut = document.getElementById('dock-console-output');
    const consoleStatus = document.getElementById('dock-console-status');

    let nativeLigandsCache = [];
    let activeLigand = null;
    let activeExcludeSel = null;
    let lastResult = null;
    let selectedModeIdx = 0;
    let abortFlag = false;
    let boxShapes = [];
    let poseShapes = [];
    let poseLabels = [];
    let dockedModelRef = null;
    let boxPreviewVisible = false;

    function clearBoxPreview() {
        if (studio.viewer) {
            boxShapes.forEach(s => { try { studio.viewer.removeShape(s); } catch (_) {} });
        }
        boxShapes = [];
        boxPreviewVisible = false;
        if (btnToggleBox) btnToggleBox.classList.remove('active');
    }

    function clearDockedPose3D() {
        if (!studio.viewer) return;
        poseShapes.forEach(s => { try { studio.viewer.removeShape(s); } catch (_) {} });
        poseLabels.forEach(l => { try { studio.viewer.removeLabel(l); } catch (_) {} });
        poseShapes = [];
        poseLabels = [];
        if (dockedModelRef && typeof studio.viewer.removeModel === 'function') {
            try { studio.viewer.removeModel(dockedModelRef); } catch (_) {}
            dockedModelRef = null;
        }
        studio.viewer.render();
    }

    function getBoxFromInputs() {
        return {
            center: [
                parseFloat(inputCx?.value) || 0,
                parseFloat(inputCy?.value) || 0,
                parseFloat(inputCz?.value) || 0
            ],
            size: [
                parseFloat(inputSx?.value) || 20,
                parseFloat(inputSy?.value) || 20,
                parseFloat(inputSz?.value) || 20
            ]
        };
    }

    function setBoxInputs(center, size, sourceLabel = '') {
        if (inputCx) inputCx.value = center[0].toFixed(2);
        if (inputCy) inputCy.value = center[1].toFixed(2);
        if (inputCz) inputCz.value = center[2].toFixed(2);
        if (inputSx) inputSx.value = size[0].toFixed(1);
        if (inputSy) inputSy.value = size[1].toFixed(1);
        if (inputSz) inputSz.value = size[2].toFixed(1);
        if (lblBoxSource && sourceLabel) lblBoxSource.textContent = sourceLabel;
    }

    function drawBoxPreviewIn3D() {
        if (!studio.viewer) return;
        clearBoxPreview();
        const { center: [cx, cy, cz], size: [sx, sy, sz] } = getBoxFromInputs();
        const hx = sx * 0.5, hy = sy * 0.5, hz = sz * 0.5;
        const corners = [
            [cx - hx, cy - hy, cz - hz], [cx + hx, cy - hy, cz - hz],
            [cx + hx, cy + hy, cz - hz], [cx - hx, cy + hy, cz - hz],
            [cx - hx, cy - hy, cz + hz], [cx + hx, cy - hy, cz + hz],
            [cx + hx, cy + hy, cz + hz], [cx - hx, cy + hy, cz + hz]
        ];
        const edges = [
            [0, 1], [1, 2], [2, 3], [3, 0],
            [4, 5], [5, 6], [6, 7], [7, 4],
            [0, 4], [1, 5], [2, 6], [3, 7]
        ];
        edges.forEach(([i, j]) => {
            const c = studio.viewer.addCylinder({
                start: { x: corners[i][0], y: corners[i][1], z: corners[i][2] },
                end: { x: corners[j][0], y: corners[j][1], z: corners[j][2] },
                radius: 0.10,
                color: '#f59e0b',
                dashed: true,
                opacity: 0.85
            });
            if (c) boxShapes.push(c);
        });
        boxPreviewVisible = true;
        if (btnToggleBox) btnToggleBox.classList.add('active');
        studio.viewer.render();
    }

    function scanNativeLigands() {
        nativeLigandsCache = [];
        if (!studio.viewer) return;
        const all = studio.viewer.selectedAtoms({ hetflag: true }) || [];
        const groups = new Map();
        for (const a of all) {
            const resn = String(a.resn || '').toUpperCase();
            if (!resn || WATER_NAMES.has(resn) || METAL_NAMES.has(resn)) continue;
            const chain = String(a.chain || 'A');
            const resi = Number(a.resi) || 1;
            const id = `${resn}_${chain}_${resi}`;
            if (!groups.has(id)) groups.set(id, { id, resn, chain, resi, atoms: [] });
            groups.get(id).atoms.push(a);
        }
        for (const g of groups.values()) {
            if (g.atoms.length >= 3) nativeLigandsCache.push(g);
        }
        const tr = (k, v) => (typeof studio.t === 'function' ? studio.t(k, v) : k);
        if (selectNativeLig) {
            selectNativeLig.innerHTML = '';
            if (!nativeLigandsCache.length) {
                selectNativeLig.innerHTML = `<option value="">${escapeHtml(tr('dock_no_native'))}</option>`;
            } else {
                nativeLigandsCache.forEach(g => {
                    const opt = document.createElement('option');
                    opt.value = g.id;
                    opt.textContent = tr('dock_native_opt', { resn: g.resn, ch: g.chain, resi: g.resi, n: g.atoms.length });
                    selectNativeLig.appendChild(opt);
                });
            }
        }
    }

    function updateLigandSummary() {
        const tr = (k, v) => (typeof studio.t === 'function' ? studio.t(k, v) : k);
        if (!lblLigSummary) return;
        if (!activeLigand) {
            lblLigSummary.textContent = tr('dock_no_lig');
            lblLigSummary.style.color = '#94a3b8';
            return;
        }
        lblLigSummary.textContent = tr('dock_lig_summary', { name: activeLigand.name, n: activeLigand.atoms.length, r: activeLigand.nRot });
        lblLigSummary.style.color = '#34d399';
    }

    function syncSourceVisibility() {
        const mode = selectSource ? selectSource.value : 'preset';
        if (wrapNative) wrapNative.style.display = mode === 'native' ? 'block' : 'none';
        if (wrapPreset) wrapPreset.style.display = mode === 'preset' ? 'block' : 'none';
        if (wrapPubchem) wrapPubchem.style.display = mode === 'pubchem' ? 'flex' : 'none';
        if (wrapUpload) wrapUpload.style.display = mode === 'upload' ? 'block' : 'none';

        if (mode === 'preset') {
            const key = selectPreset ? selectPreset.value : 'aspirin';
            const preset = PRESET_LIGANDS[key] || PRESET_LIGANDS.aspirin;
            activeLigand = parsePdbLigand(preset.pdb, preset.resn);
            if (activeLigand) activeLigand.name = preset.name;
            activeExcludeSel = null;
            updateLigandSummary();
        } else if (mode === 'native') {
            const id = selectNativeLig ? selectNativeLig.value : '';
            const found = nativeLigandsCache.find(g => g.id === id) || nativeLigandsCache[0];
            if (found) {
                activeLigand = buildLigandFromViewerAtoms(found.atoms, found.resn);
                if (activeLigand) activeLigand.name = `${found.resn} (${found.chain}:${found.resi} Native Redock)`;
                activeExcludeSel = { chain: found.chain, resi: found.resi, resn: found.resn };
                autoDetectBox(found.atoms);
            } else {
                activeLigand = null;
                activeExcludeSel = null;
            }
            updateLigandSummary();
        }
    }

    function autoDetectBox(overrideLigAtoms = null) {
        const activePair = (studio.discoveredPairs && studio.discoveredPairs[studio.activePairIdx]) || null;
        const ligAtoms = overrideLigAtoms || (nativeLigandsCache.length ? nativeLigandsCache[0].atoms : null);
        const box = detectBindingSiteBox(studio.viewer, { ligandAtoms: ligAtoms, activePair });
        setBoxInputs(box.center, box.size, box.source);
    }

    async function inspectRuntime() {
        if (hasCarboxApiBackend()) {
            try {
                const apiBase = getCarboxApiBase();
                const res = await fetch(`${apiBase}/api/docking/info`, { mode: apiBase ? 'cors' : 'same-origin' });
                if (res.ok) {
                    const data = await res.json();
                    if (data.is_available && badgeRuntime) {
                        badgeRuntime.innerHTML = `<i class="fa-solid fa-circle-check"></i> AutoDock Vina ${escapeHtml(data.version || '')} (Native)`;
                        return;
                    }
                }
            } catch (_) {}
        }
        const tr = (k, v) => (typeof studio.t === 'function' ? studio.t(k, v) : k);
        if (badgeRuntime) {
            badgeRuntime.innerHTML = `<i class="fa-solid fa-bolt"></i> ${tr('dock_runtime_browser')}`;
        }
    }

    function openModal(prefillLigandId = null) {
        try { studio.closeModuleInspectorModal?.(true); } catch (_) {}
        const tr = (k, v) => (typeof studio.t === 'function' ? studio.t(k, v) : k);
        if (!studio.currentModelData || !studio.viewer) {
            showToast(tr('dock_toast_need_pdb'), 'warning');
            return;
        }
        if (!modal) return;
        modal.style.display = 'flex';
        if (lblReceptor) lblReceptor.textContent = (studio.currentPdbId || 'PDB').toUpperCase();
        scanNativeLigands();

        if (prefillLigandId && nativeLigandsCache.some(g => g.id === prefillLigandId)) {
            if (selectSource) selectSource.value = 'native';
            if (selectNativeLig) selectNativeLig.value = prefillLigandId;
        } else if (nativeLigandsCache.length > 0 && !activeLigand) {
            if (selectSource) selectSource.value = 'native';
        } else if (!activeLigand) {
            if (selectSource) selectSource.value = 'preset';
        }
        syncSourceVisibility();
        if (!overrideAlreadyHasBox()) autoDetectBox();
        inspectRuntime();
    }

    function overrideAlreadyHasBox() {
        const cx = parseFloat(inputCx?.value);
        const cy = parseFloat(inputCy?.value);
        const cz = parseFloat(inputCz?.value);
        return Number.isFinite(cx) && Number.isFinite(cy) && Number.isFinite(cz) && (cx !== 0 || cy !== 0 || cz !== 0);
    }

    function closeModal() {
        if (modal) modal.style.display = 'none';
    }

    function renderModeIn3D(modeIdx) {
        if (!lastResult || !lastResult.modes[modeIdx] || !studio.viewer) return;
        selectedModeIdx = modeIdx;
        const m = lastResult.modes[modeIdx];
        clearDockedPose3D();

        dockedModelRef = studio.viewer.addModel(m.pdb, 'pdb');
        studio.viewer.setStyle({ model: dockedModelRef }, {
            stick: { colorscheme: 'greenCarbon', radius: 0.21 },
            sphere: { colorscheme: 'greenCarbon', radius: 0.36, quality: 6 }
        });

        // Draw H-bonds, metal bonds, and key hydrophobic contacts in 3D
        const shownContacts = m.contacts.filter(c => c.type !== 'Hydrophobic').slice(0, 12);
        const fallbackContacts = shownContacts.length ? shownContacts : m.contacts.slice(0, 6);
        fallbackContacts.forEach(c => {
            const cyl = studio.viewer.addCylinder({
                start: { x: c.p1[0], y: c.p1[1], z: c.p1[2] },
                end: { x: c.p2[0], y: c.p2[1], z: c.p2[2] },
                radius: c.type === 'Hydrogen Bond' ? 0.08 : 0.06,
                color: c.color || '#10b981',
                dashed: true
            });
            if (cyl) poseShapes.push(cyl);

            const lbl = studio.viewer.addLabel(`${c.distance.toFixed(2)} Å`, {
                position: {
                    x: (c.p1[0] + c.p2[0]) * 0.5,
                    y: (c.p1[1] + c.p2[1]) * 0.5,
                    z: (c.p1[2] + c.p2[2]) * 0.5
                },
                backgroundColor: 'rgba(15, 23, 42, 0.88)',
                fontColor: c.color || '#10b981',
                fontSize: 10,
                showBackground: true,
                borderColor: c.color || '#10b981',
                borderWidth: 1
            });
            if (lbl) poseLabels.push(lbl);
        });

        drawBoxPreviewIn3D();
        studio.viewer.zoomTo({ model: dockedModelRef }, 500);
        studio.viewer.render();

        if (posesTbody) {
            posesTbody.querySelectorAll('tr[data-mode]').forEach(tr => {
                tr.classList.toggle('dock-row-active', Number(tr.dataset.mode) === modeIdx);
            });
        }
        showToast(`Loaded Docked Mode #${m.mode}: ΔG = ${m.affinity.toFixed(2)} kcal/mol (Ki ≈ ${m.kiLabel})`, 'success');
    }

    function renderPosesTable(result) {
        const tr = (k, v) => (typeof studio.t === 'function' ? studio.t(k, v) : k);
        if (!posesTbody) return;
        if (!result || !result.modes.length) {
            posesTbody.innerHTML = `<tr><td colspan="6" style="text-align:center;color:#94a3b8;padding:18px;">${escapeHtml(tr('dock_empty_table'))}</td></tr>`;
            return;
        }
        posesTbody.innerHTML = result.modes.map((m, idx) => {
            const rmsdStr = m.crystalRmsd !== null
                ? tr('dock_xtal_rmsd', { rmsd: m.rmsdBest.toFixed(2), xtal: m.crystalRmsd.toFixed(2) })
                : `${m.rmsdBest.toFixed(2)} Å`;
            const affColor = m.affinity <= -7.0 ? '#10b981' : (m.affinity <= -5.0 ? '#38bdf8' : '#f59e0b');
            const metPart = m.metals ? tr('dock_met_part', { m: m.metals }) : '';
            const intTxt = tr('dock_int_fmt', { hb: m.hbonds, hyd: m.hydrophobic, met: metPart });
            return `
                <tr data-mode="${idx}" class="${idx === selectedModeIdx ? 'dock-row-active' : ''}" style="cursor:pointer;">
                    <td><strong>#${m.mode}</strong></td>
                    <td dir="ltr"><strong style="color:${affColor};">${m.affinity.toFixed(2)}</strong> kcal/mol</td>
                    <td dir="ltr"><code>${escapeHtml(m.kiLabel)}</code></td>
                    <td dir="ltr">${escapeHtml(rmsdStr)}</td>
                    <td>${escapeHtml(intTxt)}</td>
                    <td>
                        <button type="button" class="chip-btn btn-dock-view-mode" data-mode="${idx}" style="padding:2px 8px;font-size:10px;">
                            <i class="fa-solid fa-cube"></i> ${escapeHtml(tr('dock_btn_view3d'))}
                        </button>
                    </td>
                </tr>
            `;
        }).join('');

        posesTbody.querySelectorAll('tr[data-mode]').forEach(tr => {
            tr.addEventListener('click', () => {
                renderModeIn3D(Number(tr.dataset.mode));
                closeModal();
            });
        });
        posesTbody.querySelectorAll('.btn-dock-view-mode').forEach(btn => {
            btn.addEventListener('click', (e) => {
                e.stopPropagation();
                renderModeIn3D(Number(btn.dataset.mode));
                closeModal();
            });
        });
    }

    // Event bindings
    if (btnOpenModal) btnOpenModal.addEventListener('click', () => openModal());
    if (btnClose) btnClose.addEventListener('click', closeModal);
    if (modal) {
        modal.addEventListener('click', (e) => {
            if (e.target === modal) closeModal();
        });
    }
    window.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && modal && modal.style.display !== 'none') closeModal();
    });

    if (selectSource) selectSource.addEventListener('change', syncSourceVisibility);
    if (selectPreset) selectPreset.addEventListener('change', syncSourceVisibility);
    if (selectNativeLig) selectNativeLig.addEventListener('change', syncSourceVisibility);

    if (inputPubchem && btnFetchPubchem) {
        inputPubchem.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') {
                e.preventDefault();
                btnFetchPubchem.click();
            }
        });
    }

    if (btnFetchPubchem) {
        btnFetchPubchem.addEventListener('click', async () => {
            const q = inputPubchem ? inputPubchem.value.trim() : '';
            if (!q) {
                showToast('Enter a drug name (e.g. aspirin), PubChem CID, or SMILES.', 'warning');
                return;
            }
            try {
                btnFetchPubchem.disabled = true;
                btnFetchPubchem.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i>';
                activeLigand = await fetchLigandFromPubChem(q);
                activeExcludeSel = null;
                updateLigandSummary();
                showToast(`Loaded 3D conformer: ${activeLigand.name} (${activeLigand.atoms.length} heavy atoms)`, 'success');
            } catch (err) {
                showToast(err.message, 'error');
            } finally {
                btnFetchPubchem.disabled = false;
                btnFetchPubchem.innerHTML = '<i class="fa-solid fa-cloud-arrow-down"></i> Fetch 3D';
            }
        });
    }

    if (inputUpload) {
        inputUpload.addEventListener('change', async (e) => {
            const file = e.target.files && e.target.files[0];
            if (!file) return;
            const text = await file.text();
            const lower = file.name.toLowerCase();
            const parsed = (lower.endsWith('.sdf') || lower.endsWith('.mol'))
                ? parseSdfLigand(text, file.name.replace(/\.[^.]+$/, ''))
                : parsePdbLigand(text, file.name.replace(/\.[^.]+$/, ''));
            if (!parsed || !parsed.atoms.length) {
                showToast(`Could not parse 3D heavy atoms from ${file.name}.`, 'error');
                return;
            }
            parsed.name = file.name;
            activeLigand = parsed;
            activeExcludeSel = null;
            updateLigandSummary();
            showToast(`Loaded ligand ${file.name} (${parsed.atoms.length} heavy atoms)`, 'success');
        });
    }

    if (btnAutoBox) {
        btnAutoBox.addEventListener('click', () => {
            const mode = selectSource ? selectSource.value : 'preset';
            const selId = selectNativeLig ? selectNativeLig.value : '';
            const found = mode === 'native' ? nativeLigandsCache.find(g => g.id === selId) : null;
            autoDetectBox(found ? found.atoms : null);
            drawBoxPreviewIn3D();
            showToast(`Centered binding grid box on: ${lblBoxSource?.textContent || 'Active Pocket'}`, 'info');
        });
    }

    if (btnToggleBox) {
        btnToggleBox.addEventListener('click', () => {
            if (boxPreviewVisible) {
                clearBoxPreview();
                if (studio.viewer) studio.viewer.render();
            } else {
                drawBoxPreviewIn3D();
            }
        });
    }

    if (btnClear3D) {
        btnClear3D.addEventListener('click', () => {
            clearDockedPose3D();
            clearBoxPreview();
            showToast('Cleared docked ligand pose and grid box from 3D viewport.', 'info');
        });
    }

    if (btnAbort) {
        btnAbort.addEventListener('click', () => {
            abortFlag = true;
            showToast('Stopping docking search...', 'warning');
        });
    }

    if (btnRun) {
        btnRun.addEventListener('click', async () => {
            if (!activeLigand) {
                syncSourceVisibility();
                if (!activeLigand) {
                    showToast('Select, fetch, or upload a 3D ligand before running docking.', 'warning');
                    return;
                }
            }
            abortFlag = false;
            if (progressWrap) progressWrap.style.display = 'flex';
            if (progressFill) progressFill.style.width = '5%';
            if (progressPct) progressPct.textContent = '5%';
            if (progressText) progressText.textContent = 'Initializing docking search...';
            if (btnRun) btnRun.disabled = true;
            if (btnAbort) btnAbort.style.display = 'inline-flex';
            if (consoleStatus) { consoleStatus.textContent = 'Docking...'; consoleStatus.style.color = '#38bdf8'; }
            if (consoleOut) consoleOut.textContent = '';

            const appendLog = (msg) => {
                if (!consoleOut) return;
                consoleOut.textContent += (consoleOut.textContent ? '\n' : '') + msg;
                consoleOut.scrollTop = consoleOut.scrollHeight;
            };

            try {
                const { center, size } = getBoxFromInputs();
                const exhaustiveness = parseInt(selectExhaust?.value, 10) || 8;
                const numModes = parseInt(selectModes?.value, 10) || 9;

                const result = await runBrowserDocking({
                    viewer: studio.viewer,
                    pdbId: (studio.currentPdbId || 'PDB').toUpperCase(),
                    ligand: activeLigand,
                    boxCenter: center,
                    boxSize: size,
                    exhaustiveness,
                    numModes,
                    excludeLigandSel: activeExcludeSel,
                    onProgress: (pct, txt) => {
                        if (progressFill) progressFill.style.width = `${pct}%`;
                        if (progressPct) progressPct.textContent = `${pct}%`;
                        if (progressText) progressText.textContent = txt;
                    },
                    onLog: appendLog,
                    shouldAbort: () => abortFlag
                });

                lastResult = result;
                selectedModeIdx = 0;
                renderPosesTable(result);
                renderModeIn3D(0);

                if (btnExportPdb) btnExportPdb.style.display = 'inline-flex';
                if (btnExportPdbqt) btnExportPdbqt.style.display = 'inline-flex';
                if (consoleStatus) {
                    consoleStatus.textContent = `Done in ${result.elapsedSec}s · Mode 1: ${result.modes[0].affinity.toFixed(2)} kcal/mol`;
                    consoleStatus.style.color = '#34d399';
                }
            } catch (err) {
                const aborted = String(err.message || '').toLowerCase().includes('abort');
                appendLog(`[${aborted ? 'ABORTED' : 'ERROR'}] ${err.message}`);
                if (consoleStatus) { consoleStatus.textContent = aborted ? 'Cancelled' : 'Error'; consoleStatus.style.color = '#f87171'; }
                showToast(aborted ? 'Docking aborted' : `Docking error: ${err.message}`, aborted ? 'warning' : 'error');
            } finally {
                if (btnRun) btnRun.disabled = false;
                if (btnAbort) btnAbort.style.display = 'none';
            }
        });
    }

    function downloadTextFile(filename, text) {
        const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        a.click();
        URL.revokeObjectURL(url);
    }

    if (btnExportPdb) {
        btnExportPdb.addEventListener('click', () => {
            if (!lastResult || !lastResult.modes[selectedModeIdx]) return;
            const m = lastResult.modes[selectedModeIdx];
            const fname = `${lastResult.pdbId.toLowerCase()}_${lastResult.ligandResn.toLowerCase()}_mode${m.mode}.pdb`;
            downloadTextFile(fname, m.pdb);
            showToast(`Exported ${fname}`, 'success');
        });
    }

    if (btnExportPdbqt) {
        btnExportPdbqt.addEventListener('click', () => {
            if (!lastResult || !lastResult.modes.length) return;
            const allModes = lastResult.modes.map(m => m.pdbqt).join('');
            const fname = `${lastResult.pdbId.toLowerCase()}_${lastResult.ligandResn.toLowerCase()}_docked.pdbqt`;
            downloadTextFile(fname, allModes);
            showToast(`Exported ${fname} (${lastResult.modes.length} modes)`, 'success');
        });
    }

    if (btnExportScript) {
        btnExportScript.addEventListener('click', () => {
            const { center, size } = getBoxFromInputs();
            const script = buildVinaCliScript({
                pdbId: (studio.currentPdbId || '3X2M').toUpperCase(),
                ligandName: activeLigand ? activeLigand.resn : 'ligand',
                boxCenter: center,
                boxSize: size,
                exhaustiveness: parseInt(selectExhaust?.value, 10) || 8,
                numModes: parseInt(selectModes?.value, 10) || 9
            });
            const fname = `carboxmol_vina_${(studio.currentPdbId || '3x2m').toLowerCase()}.sh`;
            downloadTextFile(fname, script);
            showToast(`Exported AutoDock Vina script: ${fname}`, 'success');
        });
    }

    if (typeof studio.onLanguageChange === 'function') {
        studio.onLanguageChange(() => {
            const tr = (k, v) => (typeof studio.t === 'function' ? studio.t(k, v) : k);
            if (badgeRuntime) badgeRuntime.innerHTML = `<i class="fa-solid fa-bolt"></i> ${tr('dock_runtime_browser')}`;
            scanNativeLigands();
            updateLigandSummary();
            if (lastResult) renderPosesTable(lastResult);
        });
    }

    return { openModal, closeModal, clearDockedPose3D };
}
