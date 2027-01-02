/**
 * Curated 20 100%-Confirmed Protonated Carboxyl–Carboxyl Cases Modal Controller
 * Displays exclusively the 20 experimentally & PROPKA3-verified protonation states
 * without exposing unpublished full-PDB survey datasets.
 */
import { escapeHtml, showToast } from '../core/dom.js';
import { CONFIRMED_PROTONATED_20 } from './catalog-data.js?v=0.9.9';

export function initReferenceGallery(studio) {
    let referenceStructuresCatalog = CONFIRMED_PROTONATED_20.map(s => ({ ...s }));
    const modalRefStructures = document.getElementById('modal-ref-structures');
    const btnOpenRefStructures = document.getElementById('btn-studio-ref-structures');
    const btnCloseRefStructures = document.getElementById('btn-close-ref-structures');
    const refStructGrid = document.getElementById('ref-struct-grid');
    const refStructSearch = document.getElementById('ref-struct-search');
    const refStructCount = document.getElementById('ref-struct-count');
    const btnSyncRefCatalog = document.getElementById('btn-sync-ref-catalog');

    let refActiveFilter = 'all';
    let isCatalogLoaded = false;

    async function fetchServerReferenceCatalog() {
        // Strictly serve ONLY the 20 100%-confirmed protonated carboxyl cases (zero leakage of private survey)
        referenceStructuresCatalog = CONFIRMED_PROTONATED_20.map(s => ({ ...s }));
        referenceStructuresCatalog.sort((a, b) => (a.dist || 99) - (b.dist || 99));
        isCatalogLoaded = true;
    }

    const tr = (k, v) => (typeof studio.t === 'function' ? studio.t(k, v) : k);

    function buildRefStructCard(s, idx) {
        const tierClass = s.tier === 'Atomic' || s.res < 1.0 ? 'res-atomic' : 'res-ultra';
        const confirmedBadge = `<span class="ref-struct-tag" style="background:rgba(16,185,129,0.14);color:#34d399;border-color:rgba(16,185,129,0.35);"><i class="fa-solid fa-circle-check"></i> ${escapeHtml(tr('ref_badge_confirmed'))}</span>`;
        const lbhbBadge = s.lbhb
            ? `<span class="ref-struct-tag lbhb"><i class="fa-solid fa-bolt"></i> LBHB (${escapeHtml(s.topDist)})</span>`
            : `<span class="ref-struct-tag"><i class="fa-solid fa-link"></i> ${escapeHtml(s.topDist)}</span>`;
        const pkaBadge = typeof s.pkaMax === 'number'
            ? `<span class="ref-struct-tag" style="background:rgba(56,189,248,0.12);color:#38bdf8;border-color:rgba(56,189,248,0.30);" dir="ltr">pKa ${s.pkaMax.toFixed(2)}</span>`
            : '';
        const rsccVal = (typeof s.rscc1 === 'number' && typeof s.rscc2 === 'number') ? Math.min(s.rscc1, s.rscc2) : null;
        const rsccBadge = rsccVal != null
            ? `<span class="ref-struct-tag" style="background:rgba(168,85,247,0.12);color:#c084fc;border-color:rgba(168,85,247,0.30);" dir="ltr">RSCC ${rsccVal.toFixed(3)}</span>`
            : '';
        const buriedBadge = s.isBuried
            ? `<span class="ref-struct-tag"><i class="fa-solid fa-shield-halved"></i> ${escapeHtml(tr('ref_badge_buried'))}</span>`
            : '';

        const safeCaseId = escapeHtml(s.caseId || `${s.pdbId}_${idx}`);
        const safeTitle = (s.title || '').replace(/'/g, "\\'");

        return `
        <div class="ref-struct-card" data-pdbid="${escapeHtml(s.pdbId)}" data-caseid="${safeCaseId}" data-tier="${escapeHtml(s.tier)}" onclick="loadRefStructure('${escapeHtml(s.pdbId)}', '${safeCaseId}')" style="cursor: pointer;">
            <div class="ref-struct-card-header">
                <span class="ref-struct-pdb-id" dir="ltr">
                    <i class="fa-solid fa-cube"></i>
                    ${escapeHtml(s.pdbId)} <span style="font-size:10px;color:#94a3b8;font-weight:600;">#${idx + 1}</span>
                </span>
                <div style="display:flex;gap:4px;align-items:center;">
                    <span class="ref-struct-res-badge ${tierClass}" dir="ltr">${escapeHtml(s.resLabel)}</span>
                </div>
            </div>
            <div class="ref-struct-title" dir="ltr" style="color:#38bdf8;font-family:var(--font-mono);font-size:11.5px;font-weight:700;" title="${escapeHtml(s.pairLabel)}">${escapeHtml(s.pairLabel)}</div>
            <div style="font-size:10.5px;color:var(--text-muted);margin-top:-2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;" title="${escapeHtml(s.proteinName || s.title)}">${escapeHtml(s.proteinName || s.title)}</div>
            <div class="ref-struct-badge-row">
                ${confirmedBadge}
                ${lbhbBadge}
                ${pkaBadge}
                ${rsccBadge}
                ${buriedBadge}
            </div>
            <div class="ref-struct-meta" dir="ltr">
                <span><i class="fa-solid fa-cubes" style="color:var(--text-muted);font-size:9px;"></i> ${escapeHtml(s.spaceGrp || 'N/A')}</span>
                <span><i class="fa-solid fa-arrows-left-right" style="color:var(--text-muted);font-size:9px;"></i> ${escapeHtml(tr('ref_min_d'))} ${escapeHtml(s.topDist)}</span>
            </div>
            <div class="ref-struct-actions">
                <button type="button" class="ref-struct-btn" onclick="event.stopPropagation(); loadRefStructure('${escapeHtml(s.pdbId)}', '${safeCaseId}')">
                    <i class="fa-solid fa-arrow-right-to-bracket"></i> ${escapeHtml(tr('ref_btn_load3d'))}
                </button>
                <button type="button" class="ref-struct-btn secondary"
                    onclick="event.stopPropagation(); openDensityProfileForRef('${escapeHtml(s.pdbId)}', '${safeTitle}', ${s.res || 0.9}, '${escapeHtml(s.tier || 'Atomic')}', ${!!s.lbhb}, ${s.meanB || 8.0}, '${escapeHtml(s.topDist || '2.50 Å')}')">
                    <i class="fa-solid fa-wave-square" style="color:#38bdf8;"></i> ${escapeHtml(tr('ref_btn_1d'))}
                </button>
            </div>
        </div>`;
    }

    function renderRefStructGrid(filter, query) {
        if (!refStructGrid) return;
        const q = (query || '').toLowerCase().trim();
        const filtered = referenceStructuresCatalog.filter(s => {
            let matchFilter = true;
            if (filter === 'all') matchFilter = true;
            else if (filter === 'lbhb') matchFilter = s.lbhb === true;
            else if (filter === 'ultra_short') matchFilter = s.isUltraShort === true || (s.dist && s.dist < 2.60);
            else if (filter === 'buried') matchFilter = s.isBuried === true;
            else if (filter === 'Atomic') matchFilter = s.tier === 'Atomic' || s.res < 1.0;

            const matchQuery = !q
                || s.pdbId.toLowerCase().includes(q)
                || (s.title && s.title.toLowerCase().includes(q))
                || (s.proteinName && s.proteinName.toLowerCase().includes(q))
                || (s.pairLabel && s.pairLabel.toLowerCase().includes(q))
                || (s.pairType && s.pairType.toLowerCase().includes(q))
                || (s.topDist && s.topDist.includes(q))
                || (s.spaceGrp && s.spaceGrp.toLowerCase().includes(q));
            return matchFilter && matchQuery;
        });

        refStructGrid.innerHTML = filtered.length
            ? filtered.map((item, idx) => buildRefStructCard(item, idx)).join('')
            : `<div style="grid-column:1/-1;text-align:center;padding:40px;color:var(--text-muted);font-size:13px;">
                <i class="fa-solid fa-magnifying-glass" style="font-size:24px;display:block;margin-bottom:8px;opacity:0.4;"></i>
                ${escapeHtml(tr('ref_no_match'))}
               </div>`;
        if (refStructCount) refStructCount.textContent = tr('ref_count_total', { n: filtered.length, tot: referenceStructuresCatalog.length });
        const allFilterBtn = document.getElementById('ref-filter-all');
        if (allFilterBtn) {
            allFilterBtn.textContent = `${tr('btn_all_short')} (${referenceStructuresCatalog.length})`;
        }
    }

    // Keep no-op hook for backward compatibility without inflating the curated 20 confirmed cases
    window.registerStructureInLibrary = function() {};

    async function openRefStructModal() {
        try { studio.closeModuleInspectorModal?.(true); } catch (_) {}
        if (modalRefStructures) {
            modalRefStructures.style.display = 'flex';
            if (!isCatalogLoaded) {
                await fetchServerReferenceCatalog();
            }
            renderRefStructGrid(refActiveFilter, refStructSearch ? refStructSearch.value : '');
        }
    }

    function closeRefStructModal() {
        if (modalRefStructures) modalRefStructures.style.display = 'none';
    }

    window.loadStructure = studio.loadStructure;
    window.loadPdb = studio.loadStructure;
    window.showEmptyState = studio.showEmptyState;
    window.hideEmptyState = studio.hideEmptyState;

    window.loadRefStructure = async function(pdbId, caseId = null) {
        closeRefStructModal();
        const upperPdb = String(pdbId || '').toUpperCase();
        const targetCase = caseId ? referenceStructuresCatalog.find(c => c.caseId === caseId) : null;
        showToast(targetCase ? `Loading ${upperPdb} (${targetCase.pairLabel})…` : `Loading structure ${upperPdb}…`, 'info');

        if (typeof studio.loadStructure === 'function') {
            await studio.loadStructure(upperPdb);
        } else if (typeof studio.loadPdb === 'function') {
            await studio.loadPdb(upperPdb);
        } else {
            const inp = document.getElementById('studio-pdb-input');
            if (inp) {
                inp.value = upperPdb;
                const btn = document.getElementById('btn-studio-load');
                if (btn) btn.click();
            }
        }

        // Automatically select and zoom to the exact confirmed protonated pair when multiple pairs exist
        if (targetCase && Array.isArray(studio.discoveredPairs) && studio.discoveredPairs.length && typeof studio.selectPair === 'function') {
            const idx = studio.discoveredPairs.findIndex(p => {
                const fwd = String(p.chain1) === String(targetCase.chain1) && Number(p.resi1) === Number(targetCase.resi1)
                    && String(p.chain2) === String(targetCase.chain2) && Number(p.resi2) === Number(targetCase.resi2);
                const rev = String(p.chain1) === String(targetCase.chain2) && Number(p.resi1) === Number(targetCase.resi2)
                    && String(p.chain2) === String(targetCase.chain1) && Number(p.resi2) === Number(targetCase.resi1);
                return fwd || rev;
            });
            if (idx >= 0) {
                studio.selectPair(idx, true);
            }
        }
    };

    if (btnOpenRefStructures) btnOpenRefStructures.addEventListener('click', openRefStructModal);
    if (btnCloseRefStructures) btnCloseRefStructures.addEventListener('click', closeRefStructModal);
    if (btnSyncRefCatalog) {
        btnSyncRefCatalog.addEventListener('click', async () => {
            btnSyncRefCatalog.innerHTML = `<i class="fa-solid fa-spinner fa-spin"></i> ${escapeHtml(tr('ref_syncing'))}`;
            await fetchServerReferenceCatalog();
            renderRefStructGrid(refActiveFilter, refStructSearch ? refStructSearch.value : '');
            btnSyncRefCatalog.innerHTML = `<i class="fa-solid fa-arrows-rotate"></i> <span data-i18n="ref_btn_sync">${escapeHtml(tr('ref_btn_sync'))}</span>`;
            showToast(tr('ref_count_total', { n: referenceStructuresCatalog.length, tot: referenceStructuresCatalog.length }), 'success');
        });
    }
    if (typeof studio.onLanguageChange === 'function') {
        studio.onLanguageChange(() => {
            if (isCatalogLoaded) renderRefStructGrid(refActiveFilter, refStructSearch ? refStructSearch.value : '');
        });
    }
    if (modalRefStructures) {
        modalRefStructures.addEventListener('click', e => {
            if (e.target === modalRefStructures) closeRefStructModal();
        });
    }

    if (refStructSearch) {
        refStructSearch.addEventListener('input', () => {
            renderRefStructGrid(refActiveFilter, refStructSearch.value);
        });
    }

    ['ref-filter-all', 'ref-filter-lbhb', 'ref-filter-ultra-short', 'ref-filter-buried', 'ref-filter-atomic'].forEach(id => {
        const btn = document.getElementById(id);
        if (!btn) return;
        btn.addEventListener('click', () => {
            document.querySelectorAll('#modal-ref-structures .density-scope-btn').forEach(b => b.classList.remove('active'));
            btn.classList.add('active');
            refActiveFilter = btn.dataset.filter;
            renderRefStructGrid(refActiveFilter, refStructSearch ? refStructSearch.value : '');
        });
    });

    return { closeRefStructModal, getCatalog: () => referenceStructuresCatalog };
}
