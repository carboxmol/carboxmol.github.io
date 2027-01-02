/**
 * CarboxMol Crystallographic Refinement, Contents & Validation Workbench Controller (v0.9.9)
 * Orchestrates the 5-tab interactive suite inside #modal-refinement-suite:
 *  1. Crystal & Contents (GEMMI-calibrated)
 *  2. pKa & Coupling (PROPKA3-calibrated)
 *  3. Geometry & Refinement (Servalcat / Engh & Huber multi-cycle optimizer + Canvas chart)
 *  4. Restraints & Scripts (REFMAC5 / Servalcat / Coot goto_pair.py / Full Pipeline / CXL)
 *  5. Methods & Citations (Peer-reviewed references + BibTeX)
 */

import { copyTextToClipboard, escapeHtml, showToast } from '../core/dom.js';
import {
    XRAY_SCATTERING_FACTORS,
    computeCrystalContents,
    formatGemmiContentsReport,
    computePropka3Analysis,
    formatPropka3Report,
    auditStereochemistry,
    runGeometryRefinement,
    buildServalcatStatsJson,
    exportRefinedPdb,
    exportRefinedMmcif,
    generateCootGotoScript
} from './crystallography-engine.js?v=0.9.9';
import { CARBOXMOL_SCIENTIFIC_REFERENCES } from './references-data.js?v=0.9.9';

const METHOD_REF_IDS = new Set([
    'carbox_platform', 'gemmi', 'propka3', 'propka3_ligands',
    'servalcat', 'refmac5', 'ccp4', 'coot', 'engh_huber',
    'matthews_solvent', 'scattering_factors'
]);

export function initCrystallographyWorkbench(studio) {
    const s = studio || {};
    const tr = (k, v) => (typeof s.t === 'function' ? s.t(k, v) : k);

    let activeTab = 'gemmi';
    let lastContents = null;
    let lastPropka = null;
    let lastAudit = null;
    let lastRefinement = null;
    let originalCoordsBackup = null;
    let pkaFilter = 'all';
    let outlierFilter = 'all';

    function downloadText(content, filename, mime = 'text/plain;charset=utf-8') {
        const blob = new Blob([content], { type: mime });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        a.click();
        URL.revokeObjectURL(url);
        showToast(tr('wb_toast_downloaded', { file: filename }), 'success');
    }

    function getActiveAtoms() {
        if (!s.viewer) return [];
        try {
            return s.viewer.selectedAtoms({}) || [];
        } catch (_) {
            return [];
        }
    }

    function switchWorkbenchTab(tabName) {
        const valid = new Set(['gemmi', 'propka', 'servalcat', 'scripts', 'methods']);
        activeTab = valid.has(tabName) ? tabName : 'gemmi';

        document.querySelectorAll('#wb-main-tabs .wb-main-tab').forEach(btn => {
            const isSel = btn.dataset.wbTab === activeTab;
            btn.classList.toggle('active', isSel);
            btn.setAttribute('aria-selected', isSel ? 'true' : 'false');
        });
        document.querySelectorAll('.wb-tab-panel').forEach(panel => {
            panel.style.display = panel.dataset.wbPanel === activeTab ? 'flex' : 'none';
        });

        if (activeTab === 'gemmi') refreshGemmiPanel();
        else if (activeTab === 'propka') refreshPropkaPanel();
        else if (activeTab === 'servalcat') refreshServalcatPanel();
        else if (activeTab === 'methods') renderMethodsCitations();
    }

    function openWorkbench(tabName = 'gemmi', scriptSuite = null) {
        try { s.closeModuleInspectorModal?.(true); } catch (_) {}
        const modal = document.getElementById('modal-refinement-suite');
        if (!modal) return;
        modal.style.display = 'flex';
        if (scriptSuite && typeof s.setModalRefineSuite === 'function') {
            s.setModalRefineSuite(scriptSuite);
            document.querySelectorAll('#modal-suite-tabs .modal-tab').forEach(t => {
                t.classList.toggle('active', t.dataset.suite === scriptSuite);
            });
            if (typeof s.updateModalRefinePreview === 'function') s.updateModalRefinePreview();
        }
        switchWorkbenchTab(tabName);
    }

    function syncEmptyBanner(panelName, isEmpty) {
        const panel = document.querySelector(`.wb-tab-panel[data-wb-panel="${panelName}"]`);
        if (!panel) return;
        panel.classList.toggle('wb-empty-state', Boolean(isEmpty));
        let banner = panel.querySelector('.wb-empty-banner');
        if (!isEmpty) {
            if (banner) banner.remove();
            return;
        }
        if (!banner) {
            banner = document.createElement('div');
            banner.className = 'wb-empty-banner';
            panel.prepend(banner);
        }
        banner.innerHTML = `
            <div class="wb-empty-banner-icon"><i class="fa-solid fa-cubes"></i></div>
            <h4>${escapeHtml(tr('wb_empty_title'))}</h4>
            <p>${escapeHtml(tr('wb_no_struct'))}</p>
            <div class="wb-empty-quick-row">
                <span style="font-size:11px;color:#64748b;">${escapeHtml(tr('wb_empty_quick_hint'))}</span>
                ${['8JZ8', '3X2M', '1OEW'].map(pdb => `<button type="button" class="chip-btn primary wb-quick-load-btn" data-pdb="${pdb}"><i class="fa-solid fa-bolt"></i> ${pdb}</button>`).join('')}
            </div>
        `;
        banner.querySelectorAll('.wb-quick-load-btn').forEach(btn => {
            btn.addEventListener('click', async () => {
                const pdb = btn.dataset.pdb;
                if (!pdb || typeof s.loadStructure !== 'function') return;
                btn.disabled = true;
                const modal = document.getElementById('modal-refinement-suite');
                if (modal) modal.style.display = 'none';
                await s.loadStructure(pdb);
            });
        });
    }

    // ─── Tab 1: Crystal & Contents (GEMMI) ────────────────────────────────────
    function refreshGemmiPanel() {
        const atoms = getActiveAtoms();
        const pdb = String(s.currentPdbId || 'STRUCT').toUpperCase();
        const kpiEl = document.getElementById('wb-gemmi-kpis');
        const chainsEl = document.getElementById('wb-gemmi-chains');
        const sfBody = document.getElementById('wb-gemmi-sf-tbody');
        const shellWrap = document.getElementById('wb-gemmi-shells-wrap');
        const shellBody = document.getElementById('wb-gemmi-shells-tbody');
        const preEl = document.getElementById('wb-gemmi-report-pre');
        if (!kpiEl) return;

        if (!atoms.length) {
            syncEmptyBanner('gemmi', true);
            kpiEl.innerHTML = '';
            if (chainsEl) chainsEl.innerHTML = '';
            if (sfBody) sfBody.innerHTML = '';
            if (preEl) preEl.textContent = '';
            return;
        }
        syncEmptyBanner('gemmi', false);

        lastContents = computeCrystalContents(atoms, s.unitCellParams, s.currentModelData || '', pdb);
        const c = lastContents;
        const d = c.diffraction || {};

        const kpis = [
            { label: tr('wb_kpi_sg'), val: `${c.spaceGroup} (#${c.spaceGroupNum})`, sub: `${c.symOps} ${tr('wb_sym_ops')}`, color: '#38bdf8' },
            { label: tr('wb_kpi_cell_vol'), val: c.cellVolume != null ? `${Math.round(c.cellVolume).toLocaleString()} Å³` : 'N/A', sub: c.asuVolume != null ? `ASU: ${Math.round(c.asuVolume).toLocaleString()} Å³` : tr('wb_non_crystal'), color: '#818cf8' },
            { label: tr('wb_kpi_matthews'), val: c.matthewsVm != null ? `${c.matthewsVm.toFixed(3)} Å³/Da` : 'N/A', sub: c.solventPct135 != null ? `${tr('wb_solvent')}: ${c.solventPct135.toFixed(1)}%` : '--', color: '#34d399' },
            { label: tr('wb_kpi_mw'), val: `${(c.mwModel / 1000).toFixed(2)} kDa`, sub: `${c.macroResidueCount} res · ${c.waterCount} HOH`, color: '#f59e0b' },
            { label: tr('wb_kpi_atoms'), val: `${Math.round(c.heavyTotal).toLocaleString()}`, sub: `H: ${Math.round(c.hydrogensInFile)} / ~${c.estHydrogens}`, color: '#e2e8f0' },
            { label: tr('wb_kpi_diffr'), val: d.resHigh != null ? `${d.resHigh.toFixed(2)} Å` : 'N/A', sub: d.rWork != null ? `R: ${d.rWork.toFixed(3)} / ${d.rFree != null ? d.rFree.toFixed(3) : '--'}` : (d.crystalPh != null ? `pH ${d.crystalPh.toFixed(1)}` : '--'), color: '#f472b6' }
        ];

        kpiEl.innerHTML = kpis.map(k => `
            <div class="wb-kpi-card">
                <div class="wb-kpi-label">${escapeHtml(k.label)}</div>
                <div class="wb-kpi-value" dir="ltr" style="color:${k.color};">${escapeHtml(k.val)}</div>
                <div class="wb-kpi-sub" dir="ltr">${escapeHtml(k.sub)}</div>
            </div>
        `).join('');

        if (chainsEl) {
            chainsEl.innerHTML = c.chains.map(ch => `
                <span class="wb-chain-pill" dir="ltr">
                    <strong>${escapeHtml(tr('wb_chain_lbl'))} ${escapeHtml(ch.chain)}</strong>
                    <span>${ch.macroRes} res (${escapeHtml(ch.rangeStr)})</span>
                    <span>${ch.waters} HOH</span>
                    ${ch.ligands.length ? `<span class="wb-chain-lig">${escapeHtml(ch.ligands.join(', '))}</span>` : ''}
                </span>
            `).join('');
        }

        if (sfBody) {
            sfBody.innerHTML = c.scatteringElements.map(el => {
                const sf = XRAY_SCATTERING_FACTORS[el];
                if (!sf) return '';
                return `<tr dir="ltr">
                    <td><strong>${el}</strong></td>
                    <td>${sf.a[0].toFixed(4)}</td><td>${sf.a[1].toFixed(4)}</td><td>${sf.a[2].toFixed(4)}</td><td>${sf.a[3].toFixed(4)}</td>
                    <td>${sf.b[0].toFixed(3)}</td><td>${sf.b[1].toFixed(3)}</td><td>${sf.b[2].toFixed(3)}</td><td>${sf.b[3].toFixed(3)}</td>
                    <td>${sf.c.toFixed(5)}</td>
                </tr>`;
            }).join('');
        }

        if (shellWrap && shellBody) {
            if (d.shells && d.shells.length) {
                shellWrap.style.display = 'block';
                shellBody.innerHTML = d.shells.slice(0, 20).map(sh => `
                    <tr dir="ltr">
                        <td>${sh.dMax.toFixed(2)} – ${sh.dMin.toFixed(2)} Å</td>
                        <td>${sh.invD2.toFixed(4)}</td>
                        <td>${sh.completeness != null ? sh.completeness.toFixed(1) + '%' : '--'}</td>
                        <td>${sh.rWork != null ? sh.rWork.toFixed(4) : '--'}</td>
                        <td>${sh.rFree != null ? sh.rFree.toFixed(4) : '--'}</td>
                        <td>${sh.iOverSig != null ? sh.iOverSig.toFixed(1) : '--'}</td>
                    </tr>
                `).join('');
            } else {
                shellWrap.style.display = 'none';
            }
        }

        if (preEl) preEl.textContent = formatGemmiContentsReport(c);
    }

    // ─── Tab 2: PROPKA3 Empirical pKa & Coupled Carboxyl Decomposition ────────
    function refreshPropkaPanel() {
        const atoms = getActiveAtoms();
        const kpiEl = document.getElementById('wb-propka-kpis');
        const tbody = document.getElementById('wb-propka-tbody');
        if (!kpiEl || !tbody) return;

        if (!atoms.length) {
            syncEmptyBanner('propka', true);
            kpiEl.innerHTML = '';
            tbody.innerHTML = '';
            return;
        }
        syncEmptyBanner('propka', false);

        const c = lastContents || computeCrystalContents(atoms, s.unitCellParams, s.currentModelData || '', s.currentPdbId);
        const crystalPh = (c && c.diffraction && typeof c.diffraction.crystalPh === 'number') ? c.diffraction.crystalPh : 7.0;
        lastPropka = computePropka3Analysis(atoms, crystalPh);

        kpiEl.innerHTML = [
            { label: tr('wb_pka_kpi_total'), val: String(lastPropka.totalIonizable), color: '#38bdf8' },
            { label: tr('wb_pka_kpi_carbox'), val: String(lastPropka.carboxylCount), color: '#f59e0b' },
            { label: tr('wb_pka_kpi_coupled'), val: String(lastPropka.coupledCount), color: '#f43f5e' },
            { label: tr('wb_pka_kpi_shifted'), val: String(lastPropka.anomalousCount), color: '#a855f7' },
            { label: tr('wb_pka_kpi_ph'), val: `pH ${lastPropka.crystalPh.toFixed(1)}`, color: '#34d399' }
        ].map(k => `
            <div class="wb-kpi-card compact">
                <div class="wb-kpi-label">${escapeHtml(k.label)}</div>
                <div class="wb-kpi-value" dir="ltr" style="color:${k.color};">${escapeHtml(k.val)}</div>
            </div>
        `).join('');

        renderPropkaRows();
    }

    function renderPropkaRows() {
        const tbody = document.getElementById('wb-propka-tbody');
        if (!tbody || !lastPropka) return;
        const searchEl = document.getElementById('wb-propka-search');
        const q = (searchEl ? searchEl.value : '').trim().toLowerCase();

        const filtered = lastPropka.groups.filter(g => {
            if (pkaFilter === 'carboxyl' && g.resn !== 'ASP' && g.resn !== 'GLU') return false;
            if (pkaFilter === 'coupled' && !g.coupledPartner) return false;
            if (pkaFilter === 'anomalous' && !(Math.abs(g.deltaPka) >= 1.5 || g.coupledPartner)) return false;
            if (!q) return true;
            const hay = `${g.resn} ${g.resi} ${g.chain} ${g.coupledPartner || ''} ${g.topInteractions.map(x => x.partner).join(' ')}`.toLowerCase();
            return hay.includes(q);
        });

        if (!filtered.length) {
            tbody.innerHTML = `<tr><td colspan="9" class="wb-empty-td">${escapeHtml(tr('wb_pka_empty'))}</td></tr>`;
            return;
        }

        tbody.innerHTML = filtered.map(g => {
            const isPerturbed = (g.resn === 'ASP' || g.resn === 'GLU') && (g.pka >= 6.5 || g.coupledPartner);
            const starHtml = g.coupledPartner ? `<span class="wb-couple-star" title="Coupled carboxyl contact (${g.coupledDist ? g.coupledDist.toFixed(2) + ' Å' : ''})">*</span>` : '';
            const deltaColor = g.deltaPka >= 1.5 ? '#f43f5e' : (g.deltaPka <= -1.5 ? '#38bdf8' : '#cbd5e1');
            const topInt = g.topInteractions[0]
                ? `${g.topInteractions[0].delta >= 0 ? '+' : ''}${g.topInteractions[0].delta.toFixed(2)} ${g.topInteractions[0].partner}`
                : '--';
            return `<tr class="wb-clickable-row ${isPerturbed ? 'wb-row-highlight' : ''}" data-chain="${escapeHtml(g.chain)}" data-resi="${g.resi}" data-atom="${escapeHtml(g.atomName)}">
                <td dir="ltr"><strong>${escapeHtml(g.resn)} ${g.resi} ${escapeHtml(g.chain)}</strong></td>
                <td dir="ltr" style="font-weight:800;color:${isPerturbed ? '#fb7185' : '#e2e8f0'};">${g.pka.toFixed(2)}${starHtml}</td>
                <td dir="ltr">${g.modelPka.toFixed(2)}</td>
                <td dir="ltr" style="color:${deltaColor};font-weight:700;">${g.deltaPka >= 0 ? '+' : ''}${g.deltaPka.toFixed(2)}</td>
                <td dir="ltr">${g.burialPct}%</td>
                <td dir="ltr">${g.desolvShift >= 0 ? '+' : ''}${g.desolvShift.toFixed(2)}</td>
                <td dir="ltr">${g.hbondShift >= 0 ? '+' : ''}${g.hbondShift.toFixed(2)}</td>
                <td dir="ltr">${(g.coulombShift + g.coupleShift) >= 0 ? '+' : ''}${(g.coulombShift + g.coupleShift).toFixed(2)}</td>
                <td dir="ltr" class="wb-partner-cell">${escapeHtml(topInt)}</td>
            </tr>`;
        }).join('');

        tbody.querySelectorAll('tr.wb-clickable-row').forEach(row => {
            row.addEventListener('click', () => {
                focusAtomIn3D(row.dataset.chain, parseInt(row.dataset.resi, 10), row.dataset.atom);
            });
        });
    }

    // ─── Tab 3: Servalcat Geometry Audit & Multi-Cycle Refinement ─────────────
    function refreshServalcatPanel() {
        const atoms = getActiveAtoms();
        const kpiEl = document.getElementById('wb-serv-kpis');
        if (!kpiEl) return;
        if (!atoms.length) {
            syncEmptyBanner('servalcat', true);
            kpiEl.innerHTML = '';
            return;
        }
        syncEmptyBanner('servalcat', false);
        if (!lastRefinement || lastRefinement._pdbId !== String(s.currentPdbId || '').toUpperCase()) {
            const useProt = document.getElementById('wb-serv-chk-prot')?.checked !== false;
            lastAudit = auditStereochemistry(atoms, {
                discoveredPairs: s.discoveredPairs || [],
                useProtonatedRestraints: useProt
            });
            lastRefinement = null;
            renderServalcatMetrics(lastAudit, null);
        } else {
            renderServalcatMetrics(lastRefinement.final, lastRefinement);
        }
    }

    function executeServalcatRefinement() {
        const atoms = getActiveAtoms();
        if (!atoms.length) {
            showToast(tr('wb_no_struct'), 'warning');
            return;
        }
        const ncycle = parseInt(document.getElementById('wb-serv-ncycle')?.value, 10) || 5;
        const weight = parseFloat(document.getElementById('wb-serv-weight')?.value) || 1.0;
        const useProt = document.getElementById('wb-serv-chk-prot')?.checked !== false;

        // Snapshot original viewer atom coordinates once per structure so Restore Original works cleanly
        const pdbKey = String(s.currentPdbId || 'STRUCT').toUpperCase();
        if (!originalCoordsBackup || originalCoordsBackup.pdbId !== pdbKey) {
            const coords = new Map();
            atoms.forEach(a => {
                const k = `${String(a.chain || 'A').trim()}|${parseInt(a.resi, 10)}|${String(a.icode || '').trim()}|${String(a.atom || '').trim().toUpperCase()}`;
                if (!coords.has(k)) coords.set(k, { x: a.x, y: a.y, z: a.z });
            });
            originalCoordsBackup = { pdbId: pdbKey, coords };
        }

        const t0 = performance.now();
        const result = runGeometryRefinement(atoms, {
            ncycle,
            weight,
            discoveredPairs: s.discoveredPairs || [],
            useProtonatedRestraints: useProt
        });
        result._pdbId = pdbKey;
        result._elapsedMs = Math.round(performance.now() - t0);
        lastRefinement = result;
        lastAudit = result.final;

        renderServalcatMetrics(result.final, result);
        showToast(
            tr('wb_toast_refined', {
                n: result.ncycle,
                zb0: result.initial.summary.bond.rmsZ.toFixed(2),
                zb1: result.final.summary.bond.rmsZ.toFixed(2),
                ms: result._elapsedMs
            }),
            'success'
        );
    }

    function renderServalcatMetrics(metrics, refResult) {
        const kpiEl = document.getElementById('wb-serv-kpis');
        const sumBody = document.getElementById('wb-serv-summary-tbody');
        const adpBody = document.getElementById('wb-serv-adp-tbody');
        const dsWrap = document.getElementById('wb-serv-disulf-row');
        const applyBtn = document.getElementById('wb-btn-apply-refined-3d');
        const restoreBtn = document.getElementById('wb-btn-restore-orig-3d');
        const exportRow = document.getElementById('wb-serv-export-row');
        if (!kpiEl || !metrics) return;

        const init = refResult ? refResult.initial : null;
        const sm = metrics.summary;
        const deltaStr = (a, b, digits = 3) => (init ? `${a.toFixed(digits)} → ${b.toFixed(digits)}` : b.toFixed(digits));

        kpiEl.innerHTML = [
            { label: 'rmsBOND (Å)', val: deltaStr(init ? init.summary.bond.rmsd : sm.bond.rmsd, sm.bond.rmsd, 4), sub: `zBOND: ${deltaStr(init ? init.summary.bond.rmsZ : sm.bond.rmsZ, sm.bond.rmsZ, 3)}`, color: '#38bdf8' },
            { label: 'rmsANGL (°)', val: deltaStr(init ? init.summary.angle.rmsd : sm.angle.rmsd, sm.angle.rmsd, 2), sub: `zANGL: ${deltaStr(init ? init.summary.angle.rmsZ : sm.angle.rmsZ, sm.angle.rmsZ, 3)}`, color: '#818cf8' },
            { label: tr('wb_kpi_outliers'), val: init ? `${init.totalOutliers} → ${metrics.totalOutliers}` : String(metrics.totalOutliers), sub: '|Z| ≥ 5.0', color: metrics.totalOutliers > 0 ? '#f59e0b' : '#34d399' },
            { label: 'geom_x', val: init ? `${Math.round(init.geomPenalty)} → ${Math.round(metrics.geomPenalty)}` : String(Math.round(metrics.geomPenalty)), sub: refResult ? `${refResult.ncycle} cyc · ${refResult._elapsedMs}ms` : tr('wb_cycle0_audit'), color: '#34d399' },
            { label: tr('wb_kpi_disulf'), val: String((metrics.disulfides || []).length), sub: `EXTE: ${metrics.externalRestraintCount || 0}`, color: '#c084fc' }
        ].map(k => `
            <div class="wb-kpi-card compact">
                <div class="wb-kpi-label">${escapeHtml(k.label)}</div>
                <div class="wb-kpi-value" dir="ltr" style="color:${k.color};font-size:13px;">${escapeHtml(k.val)}</div>
                <div class="wb-kpi-sub" dir="ltr">${escapeHtml(k.sub)}</div>
            </div>
        `).join('');

        if (sumBody) {
            const rows = [
                [tr('wb_rest_bond'), sm.bond],
                [tr('wb_rest_angle'), sm.angle],
                [tr('wb_rest_torsion'), sm.torsion],
                [tr('wb_rest_chiral'), sm.chiral],
                [tr('wb_rest_plane'), sm.plane],
                [tr('wb_rest_vdw'), sm.vdw],
                [tr('wb_rest_bbond'), sm.bBond]
            ];
            sumBody.innerHTML = rows.map(([lbl, r]) => `
                <tr>
                    <td>${escapeHtml(lbl)}</td>
                    <td dir="ltr">${r.n}</td>
                    <td dir="ltr">${r.rmsd.toFixed(4)}</td>
                    <td dir="ltr" style="color:${r.rmsZ > 1.5 ? '#f59e0b' : '#34d399'};font-weight:700;">${r.rmsZ.toFixed(3)}</td>
                    <td dir="ltr">${r.meanSig.toFixed(3)}</td>
                </tr>
            `).join('');
        }

        if (adpBody) {
            adpBody.innerHTML = (metrics.adpByChain || []).map(c => `
                <tr dir="ltr">
                    <td><strong>${escapeHtml(c.chain)}</strong> (${c.count})</td>
                    <td>${c.min.toFixed(1)}</td>
                    <td>${c.q1.toFixed(1)}</td>
                    <td><strong>${c.med.toFixed(1)}</strong></td>
                    <td>${c.q3.toFixed(1)}</td>
                    <td>${c.max.toFixed(1)}</td>
                </tr>
            `).join('');
        }

        if (dsWrap) {
            const ds = metrics.disulfides || [];
            dsWrap.innerHTML = ds.length
                ? ds.map(d => `<span class="wb-disulf-pill" dir="ltr"><i class="fa-solid fa-link"></i> ${escapeHtml(d.atom1)} — ${escapeHtml(d.atom2)} (${d.dist.toFixed(2)} Å)</span>`).join('')
                : `<span class="wb-muted-note">${escapeHtml(tr('wb_no_disulf'))}</span>`;
        }

        if (applyBtn) applyBtn.disabled = !refResult;
        if (restoreBtn) restoreBtn.disabled = !originalCoordsBackup;
        if (exportRow) exportRow.style.opacity = refResult ? '1' : '0.65';

        drawConvergenceChart(refResult);
        renderOutlierRows(metrics);
    }

    function drawConvergenceChart(refResult) {
        const canvas = document.getElementById('wb-refine-chart-canvas');
        if (!canvas) return;
        const ctx = canvas.getContext('2d');
        const dpr = window.devicePixelRatio || 1;
        const w = canvas.clientWidth || 540;
        const h = canvas.clientHeight || 150;
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
        ctx.scale(dpr, dpr);

        ctx.fillStyle = '#030712';
        ctx.fillRect(0, 0, w, h);

        if (!refResult || !refResult.cycles || refResult.cycles.length < 2) {
            ctx.fillStyle = '#64748b';
            ctx.font = '12px Inter, system-ui, sans-serif';
            ctx.textAlign = 'center';
            ctx.fillText(tr('wb_chart_prompt'), w / 2, h / 2 + 4);
            return;
        }

        const cycs = refResult.cycles;
        const pad = { l: 42, r: 16, t: 22, b: 26 };
        const pw = w - pad.l - pad.r;
        const ph = h - pad.t - pad.b;

        const maxZ = Math.max(1.2, ...cycs.map(c => Math.max(c.summary.bond.rmsZ, c.summary.angle.rmsZ))) * 1.12;
        const maxPen = Math.max(1, cycs[0].geomPenalty);

        // Gridlines
        ctx.strokeStyle = 'rgba(148,163,184,0.14)';
        ctx.lineWidth = 1;
        for (let g = 0; g <= 4; g++) {
            const y = pad.t + (ph * g) / 4;
            ctx.beginPath(); ctx.moveTo(pad.l, y); ctx.lineTo(w - pad.r, y); ctx.stroke();
            const val = maxZ * (1 - g / 4);
            ctx.fillStyle = '#64748b';
            ctx.font = '10px JetBrains Mono, monospace';
            ctx.textAlign = 'right';
            ctx.fillText(val.toFixed(2), pad.l - 6, y + 3);
        }

        // X ticks
        ctx.textAlign = 'center';
        cycs.forEach((c, i) => {
            const x = pad.l + (pw * i) / Math.max(1, cycs.length - 1);
            ctx.fillStyle = '#94a3b8';
            ctx.fillText(`C${c.cycle}`, x, h - 8);
        });

        const plotSeries = (getter, maxVal, color) => {
            ctx.strokeStyle = color;
            ctx.lineWidth = 2.2;
            ctx.beginPath();
            cycs.forEach((c, i) => {
                const x = pad.l + (pw * i) / Math.max(1, cycs.length - 1);
                const y = pad.t + ph * (1 - Math.min(1, getter(c) / maxVal));
                if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
            });
            ctx.stroke();
            cycs.forEach((c, i) => {
                const x = pad.l + (pw * i) / Math.max(1, cycs.length - 1);
                const y = pad.t + ph * (1 - Math.min(1, getter(c) / maxVal));
                ctx.fillStyle = color;
                ctx.beginPath(); ctx.arc(x, y, 3.2, 0, Math.PI * 2); ctx.fill();
            });
        };

        plotSeries(c => c.summary.bond.rmsZ, maxZ, '#38bdf8');
        plotSeries(c => c.summary.angle.rmsZ, maxZ, '#a78bfa');
        plotSeries(c => (c.geomPenalty / maxPen) * maxZ * 0.9, maxZ, '#34d399');

        // Legend
        const legend = [
            ['zBOND', '#38bdf8'],
            ['zANGL', '#a78bfa'],
            ['geom_x (norm)', '#34d399']
        ];
        let lx = pad.l + 4;
        ctx.font = '10.5px JetBrains Mono, monospace';
        ctx.textAlign = 'left';
        legend.forEach(([txt, col]) => {
            ctx.fillStyle = col;
            ctx.fillRect(lx, 7, 10, 4);
            ctx.fillStyle = '#cbd5e1';
            ctx.fillText(txt, lx + 14, 12);
            lx += ctx.measureText(txt).width + 30;
        });
    }

    function renderOutlierRows(metrics) {
        const tbody = document.getElementById('wb-serv-outliers-tbody');
        if (!tbody || !metrics) return;
        const o = metrics.outliers || {};
        let rows = [];
        if (outlierFilter === 'all' || outlierFilter === 'bond') rows = rows.concat(o.bonds || []);
        if (outlierFilter === 'all' || outlierFilter === 'angle') rows = rows.concat(o.angles || []);
        if (outlierFilter === 'all' || outlierFilter === 'torsion') rows = rows.concat(o.torsions || []);
        if (outlierFilter === 'all' || outlierFilter === 'chiral') rows = rows.concat(o.chirals || []);
        if (outlierFilter === 'all' || outlierFilter === 'plane') rows = rows.concat(o.planes || []);
        if (outlierFilter === 'all' || outlierFilter === 'vdw') rows = rows.concat(o.vdw || []);

        rows.sort((a, b) => Math.abs(b.z) - Math.abs(a.z));

        if (!rows.length) {
            tbody.innerHTML = `<tr><td colspan="6" class="wb-empty-td" style="color:#34d399;">${escapeHtml(tr('wb_no_outliers'))}</td></tr>`;
            return;
        }

        tbody.innerHTML = rows.slice(0, 60).map(item => {
            const desc = item.atom3
                ? `${item.atom1} – ${item.atom2} – ${item.atom3}`
                : (item.atom2 ? `${item.atom1} — ${item.atom2}` : item.atom1);
            const zAbs = Math.abs(item.z);
            const zCol = zAbs >= 8 ? '#f43f5e' : '#fbbf24';
            return `<tr class="wb-clickable-row" data-chain="${escapeHtml(item.chain || 'A')}" data-resi="${item.resi || 1}" data-atom="${escapeHtml(item.atom || 'CA')}">
                <td><span class="wb-type-badge wb-type-${escapeHtml(item.type)}">${escapeHtml(item.type.toUpperCase())}</span></td>
                <td dir="ltr">${escapeHtml(desc)}</td>
                <td dir="ltr">${item.value.toFixed(3)}</td>
                <td dir="ltr">${item.ideal.toFixed(3)}</td>
                <td dir="ltr" style="color:${zCol};font-weight:800;">${item.z >= 0 ? '+' : ''}${item.z.toFixed(2)}</td>
                <td><button type="button" class="wb-mini-go-btn"><i class="fa-solid fa-crosshairs"></i></button></td>
            </tr>`;
        }).join('');

        tbody.querySelectorAll('tr.wb-clickable-row').forEach(row => {
            row.addEventListener('click', () => {
                focusAtomIn3D(row.dataset.chain, parseInt(row.dataset.resi, 10), row.dataset.atom);
            });
        });
    }

    function applyRefinedTo3D() {
        if (!lastRefinement || !s.viewer) return;
        const atoms = getActiveAtoms();
        let moved = 0;
        atoms.forEach(a => {
            const k = `${String(a.chain || 'A').trim()}|${parseInt(a.resi, 10)}|${String(a.icode || '').trim()}|${String(a.atom || '').trim().toUpperCase()}`;
            const updated = lastRefinement.refinedCoordsMap.get(k);
            if (updated) {
                a.x = updated.x; a.y = updated.y; a.z = updated.z;
                moved++;
            }
        });
        try {
            s.viewer.render();
            if (typeof s.renderProtonationModel === 'function') s.renderProtonationModel(s.currentProtonState || 'none');
        } catch (_) {}
        const modal = document.getElementById('modal-refinement-suite');
        if (modal) modal.style.display = 'none';
        showToast(tr('wb_toast_applied_3d', { n: moved }), 'success');
    }

    function restoreOriginal3D() {
        if (!originalCoordsBackup || !s.viewer) return;
        const atoms = getActiveAtoms();
        let restored = 0;
        atoms.forEach(a => {
            const k = `${String(a.chain || 'A').trim()}|${parseInt(a.resi, 10)}|${String(a.icode || '').trim()}|${String(a.atom || '').trim().toUpperCase()}`;
            const orig = originalCoordsBackup.coords.get(k);
            if (orig) {
                a.x = orig.x; a.y = orig.y; a.z = orig.z;
                restored++;
            }
        });
        lastRefinement = null;
        try { s.viewer.render(); } catch (_) {}
        refreshServalcatPanel();
        showToast(tr('wb_toast_restored_3d', { n: restored }), 'info');
    }

    function focusAtomIn3D(chain, resi, atomName) {
        if (!s.viewer) return;
        const modal = document.getElementById('modal-refinement-suite');
        if (modal) modal.style.display = 'none';
        const resAtoms = s.viewer.selectedAtoms({ chain, resi }) || s.viewer.selectedAtoms({ resi }) || [];
        const picked = resAtoms.find(a => String(a.atom || '').toUpperCase() === String(atomName || '').toUpperCase()) || resAtoms[0];
        if (picked && typeof s.autoSelectAndFocusAtom === 'function') {
            s.autoSelectAndFocusAtom(resAtoms, `${picked.resn || ''} ${chain}:${resi} (${picked.atom || atomName})`, picked, true);
        } else if (resAtoms.length) {
            s.viewer.zoomTo({ chain, resi }, 450);
            s.viewer.render();
        }
        showToast(`${tr('wb_toast_focused')} ${chain}:${resi} (${atomName})`, 'info');
    }

    // ─── Tab 5: Methods & Citations (Reverse-Engineered Attribution Registry) ─
    function renderMethodsCitations() {
        const container = document.getElementById('wb-methods-grid');
        if (!container) return;
        const refs = CARBOXMOL_SCIENTIFIC_REFERENCES.filter(r => METHOD_REF_IDS.has(r.id));
        container.innerHTML = refs.map(r => `
            <div class="wb-method-card">
                <div class="wb-method-top">
                    <strong>${escapeHtml(r.name)}</strong>
                    <span class="wb-method-tag">${escapeHtml(r.catLabel)}</span>
                </div>
                <div class="wb-method-role">${escapeHtml(r.role)}</div>
                <div class="wb-method-cite">${escapeHtml(r.authors)} (${r.year}). <em>${escapeHtml(r.title)}</em>. ${escapeHtml(r.journal)}.</div>
                <div class="wb-method-foot">
                    <a href="${escapeHtml(r.url)}" target="_blank" rel="noopener noreferrer" dir="ltr">${escapeHtml(r.doi ? 'DOI: ' + r.doi : r.url)}</a>
                    <button type="button" class="chip-btn wb-copy-bib-btn" data-ref-id="${escapeHtml(r.id)}"><i class="fa-solid fa-quote-right"></i> BibTeX</button>
                </div>
            </div>
        `).join('');

        container.querySelectorAll('.wb-copy-bib-btn').forEach(btn => {
            btn.addEventListener('click', async () => {
                const ref = refs.find(x => x.id === btn.dataset.refId);
                if (ref) {
                    const ok = await copyTextToClipboard(ref.bibtex);
                    showToast(ok ? `BibTeX copied: ${ref.name}` : 'Clipboard access denied.', ok ? 'success' : 'warning');
                }
            });
        });
    }

    // ─── Wire All Event Listeners ─────────────────────────────────────────────
    document.querySelectorAll('#wb-main-tabs .wb-main-tab').forEach(btn => {
        btn.addEventListener('click', () => switchWorkbenchTab(btn.dataset.wbTab));
    });

    const btnTopCrystal = document.getElementById('btn-studio-crystallography');
    if (btnTopCrystal) {
        btnTopCrystal.addEventListener('click', () => openWorkbench('servalcat'));
    }

    // GEMMI tab buttons
    document.getElementById('wb-btn-copy-gemmi')?.addEventListener('click', async () => {
        const txt = document.getElementById('wb-gemmi-report-pre')?.textContent || '';
        if (txt) {
            const ok = await copyTextToClipboard(txt);
            showToast(ok ? tr('wb_toast_copied') : 'Clipboard access denied.', ok ? 'success' : 'warning');
        }
    });
    document.getElementById('wb-btn-dl-gemmi')?.addEventListener('click', () => {
        const txt = document.getElementById('wb-gemmi-report-pre')?.textContent || '';
        if (txt) downloadText(txt, `${String(s.currentPdbId || 'struct').toLowerCase()}_gemmi_contents.txt`);
    });

    // PROPKA3 tab controls
    document.querySelectorAll('#wb-propka-filters .wb-filter-pill').forEach(btn => {
        btn.addEventListener('click', () => {
            pkaFilter = btn.dataset.pkaFilter || 'all';
            document.querySelectorAll('#wb-propka-filters .wb-filter-pill').forEach(b => b.classList.toggle('active', b === btn));
            renderPropkaRows();
        });
    });
    document.getElementById('wb-propka-search')?.addEventListener('input', renderPropkaRows);
    document.getElementById('wb-btn-dl-pka')?.addEventListener('click', () => {
        if (!lastPropka) refreshPropkaPanel();
        if (lastPropka) {
            const pdb = String(s.currentPdbId || 'struct').toUpperCase();
            downloadText(formatPropka3Report(lastPropka, pdb), `${pdb.toLowerCase()}.pka`);
        }
    });

    // Servalcat Geometry & Refinement tab controls
    document.getElementById('wb-btn-run-refine')?.addEventListener('click', executeServalcatRefinement);
    document.getElementById('wb-btn-apply-refined-3d')?.addEventListener('click', applyRefinedTo3D);
    document.getElementById('wb-btn-restore-orig-3d')?.addEventListener('click', restoreOriginal3D);

    document.querySelectorAll('#wb-serv-outlier-filters .wb-filter-pill').forEach(btn => {
        btn.addEventListener('click', () => {
            outlierFilter = btn.dataset.outFilter || 'all';
            document.querySelectorAll('#wb-serv-outlier-filters .wb-filter-pill').forEach(b => b.classList.toggle('active', b === btn));
            renderOutlierRows(lastRefinement ? lastRefinement.final : lastAudit);
        });
    });

    document.getElementById('wb-btn-dl-mmcif')?.addEventListener('click', () => {
        if (!lastRefinement) executeServalcatRefinement();
        const pdb = String(s.currentPdbId || 'struct').toLowerCase();
        downloadText(exportRefinedMmcif(lastRefinement, pdb, s.unitCellParams), `${pdb}_refined.mmcif`);
    });
    document.getElementById('wb-btn-dl-pdb')?.addEventListener('click', () => {
        if (!lastRefinement) executeServalcatRefinement();
        const pdb = String(s.currentPdbId || 'struct').toLowerCase();
        downloadText(exportRefinedPdb(lastRefinement, pdb, s.unitCellParams), `${pdb}_refined.pdb`);
    });
    document.getElementById('wb-btn-dl-stats')?.addEventListener('click', () => {
        if (!lastRefinement) executeServalcatRefinement();
        const pdb = String(s.currentPdbId || 'struct').toLowerCase();
        downloadText(buildServalcatStatsJson(lastRefinement), `${pdb}_servalcat_stats.json`, 'application/json;charset=utf-8');
    });
    document.getElementById('wb-btn-dl-coot')?.addEventListener('click', () => {
        const pdb = String(s.currentPdbId || 'struct').toUpperCase();
        const activeP = (s.discoveredPairs && s.discoveredPairs[s.activePairIdx]) || (s.discoveredPairs && s.discoveredPairs[0]) || null;
        downloadText(generateCootGotoScript(pdb, activeP), `goto_pair_${pdb.toLowerCase()}.py`);
    });

    // Re-render live text when user toggles EN / AZ / HE
    if (typeof s.onLanguageChange === 'function') {
        s.onLanguageChange(() => {
            const modal = document.getElementById('modal-refinement-suite');
            if (modal && modal.style.display !== 'none') {
                switchWorkbenchTab(activeTab);
            }
        });
    }

    return {
        openWorkbench,
        switchWorkbenchTab,
        refreshGemmiPanel,
        refreshPropkaPanel,
        refreshServalcatPanel,
        executeServalcatRefinement,
        invalidateCache: () => {
            lastContents = null;
            lastPropka = null;
            lastAudit = null;
            lastRefinement = null;
            originalCoordsBackup = null;
        }
    };
}
