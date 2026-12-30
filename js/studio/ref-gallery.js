/**
 * Reference Benchmark Gallery Modal Controller
 */
import { getCarboxApiBase, hasCarboxApiBackend } from '../core/config.js';
import { showToast } from '../core/dom.js';
import { LOCAL_REFERENCE_STRUCTURES } from './catalog-data.js?v=0.9.4';

export function initReferenceGallery(studio) {
    let referenceStructuresCatalog = [...LOCAL_REFERENCE_STRUCTURES];
    // ─── Ref Structures Modal Controller ────────────────────────────────────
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
        // 1. Initialize with local golden reference structures
        let localGoldenMap = new Map();
        LOCAL_REFERENCE_STRUCTURES.forEach(s => localGoldenMap.set(s.pdbId.toUpperCase(), { ...s }));

        // 2. Fetch server pre-cached benchmark catalog if available (routed through API base)
        try {
            if (hasCarboxApiBackend()) {
                const apiBase = getCarboxApiBase();
                const res = await fetch(`${apiBase}/api/reference-structures`, { mode: apiBase ? 'cors' : 'same-origin' });
                if (res.ok) {
                    const data = await res.json();
                    if (data.status === 'success' && Array.isArray(data.structures) && data.structures.length > 0) {
                        data.structures.forEach(s => {
                            const upperId = s.pdb_id.toUpperCase();
                            const existing = localGoldenMap.get(upperId);
                            localGoldenMap.set(upperId, {
                                pdbId: upperId,
                                title: s.title || s.header || (existing ? existing.title : 'Benchmark Structure'),
                                res: s.resolution || 1.0,
                                resLabel: s.resolution_str || `${s.resolution} Å`,
                                tier: s.tier || (s.resolution < 1.0 ? 'Atomic' : s.resolution <= 1.2 ? 'Ultra' : s.resolution <= 1.5 ? 'High' : 'Standard'),
                                lbhb: s.has_lbhb || (s.top_pair && parseFloat(s.top_pair.distance) <= 2.55) || (existing ? existing.lbhb : false),
                                spaceGrp: s.space_group || (existing ? existing.spaceGrp : 'N/A'),
                                meanB: s.mean_b_factor || 12.0,
                                pairsCount: s.carboxyl_pairs_count || (s.pairs ? s.pairs.length : 0),
                                topDist: s.top_pair ? `${s.top_pair.distance} Å` : (existing ? existing.topDist : '–'),
                                isLocal: true,
                                isAnomaly: existing ? existing.lbhb : false,
                                pairs: s.pairs || []
                            });
                        });
                    }
                }
            }
        } catch (err) {
            console.warn('[RefCatalog] Reference structures API unavailable, using local catalog + data.json');
        }

        // 3. Fetch full Carbox survey anomaly dataset (data.json: 929 contacts across 377 PDBs)
        try {
            const dataRes = await fetch('data.json?v=' + Date.now())
                .catch(() => fetch('../data.json?v=' + Date.now()))
                .catch(() => fetch('/data.json?v=' + Date.now()));

            if (dataRes && dataRes.ok) {
                const records = await dataRes.json();
                if (Array.isArray(records) && records.length > 0) {
                    const pdbGroups = new Map();
                    records.forEach(r => {
                        if (!r.PDB) return;
                        const id = r.PDB.toUpperCase().trim();
                        if (!pdbGroups.has(id)) pdbGroups.set(id, []);
                        pdbGroups.get(id).push(r);
                    });

                    pdbGroups.forEach((pairsList, pdbId) => {
                        const existing = localGoldenMap.get(pdbId);
                        let minD = 999.0;
                        let bestPair = pairsList[0];
                        let hasLbhb = false;
                        let hasUltraShort = false;
                        let hasBuried = false;

                        pairsList.forEach(p => {
                            const d = parseFloat(p.Distance_A) || 999.0;
                            if (d < minD) {
                                minD = d;
                                bestPair = p;
                            }
                            if (d <= 2.55) hasLbhb = true;
                            if (p.Is_Ultra_Short === true || p.Is_Ultra_Short === 'True' || d <= 2.60) hasUltraShort = true;
                            if (p.Is_Buried === true || p.Is_Buried === 'True' || (p.Environment && p.Environment.includes('Buried'))) hasBuried = true;
                        });

                        const resVal = parseFloat(bestPair.Resolution) || (existing ? existing.res : 1.5);
                        const tier = resVal < 1.0 ? 'Atomic' : resVal <= 1.2 ? 'Ultra' : resVal <= 1.5 ? 'High' : 'Standard';
                        const topDistStr = minD < 999.0 ? `${minD.toFixed(2)} Å` : (existing ? existing.topDist : '–');
                        const pairTypeStr = bestPair.PairType || 'Carboxyl Pair';
                        const envStr = hasBuried ? 'Buried' : 'Exposed';
                        const titleStr = `${pairTypeStr} (${topDistStr}) · ${envStr} (PDB ${pdbId})`;

                        localGoldenMap.set(pdbId, {
                            pdbId: pdbId,
                            title: existing ? existing.title : titleStr,
                            res: resVal,
                            resLabel: `${resVal.toFixed(2)} Å`,
                            tier: tier,
                            lbhb: hasLbhb || (existing ? existing.lbhb : false),
                            isUltraShort: hasUltraShort,
                            isBuried: hasBuried,
                            pairType: pairTypeStr,
                            environment: envStr,
                            spaceGrp: existing ? existing.spaceGrp : 'N/A',
                            meanB: existing ? existing.meanB : 15.0,
                            pairsCount: Math.max(pairsList.length, existing ? existing.pairsCount : 0),
                            topDist: topDistStr,
                            isLocal: existing ? existing.isLocal : false,
                            isAnomaly: true,
                            pairs: pairsList
                        });
                    });
                }
            }
        } catch (err) {
            console.warn('[RefCatalog] data.json survey dataset fetch:', err);
        }

        referenceStructuresCatalog = Array.from(localGoldenMap.values());
        // Sort: LBHBs first, then shortest distance
        referenceStructuresCatalog.sort((a, b) => {
            if (a.lbhb && !b.lbhb) return -1;
            if (!a.lbhb && b.lbhb) return 1;
            const distA = parseFloat(a.topDist) || 999.0;
            const distB = parseFloat(b.topDist) || 999.0;
            return distA - distB;
        });

        isCatalogLoaded = true;
    }

    const tr = (k, v) => (typeof studio.t === 'function' ? studio.t(k, v) : k);

    function buildRefStructCard(s) {
        const tierClass = s.tier === 'Atomic' || s.res < 1.0 ? 'res-atomic' : (s.tier === 'Ultra' || s.res <= 1.2) ? 'res-ultra' : 'res-high';
        const lbhbBadge = s.lbhb
            ? `<span class="ref-struct-tag lbhb"><i class="fa-solid fa-bolt"></i> LBHB (${s.topDist})</span>`
            : '';
        const anomalyBadge = s.isAnomaly
            ? `<span class="ref-struct-tag anomaly-tag"><i class="fa-solid fa-triangle-exclamation"></i> ${tr('ref_badge_anomaly')}</span>`
            : '';
        const buriedBadge = s.isBuried
            ? `<span class="ref-struct-tag"><i class="fa-solid fa-shield-halved"></i> ${tr('ref_badge_buried')}</span>`
            : '';
        const localBadge = s.isLocal
            ? `<span class="ref-struct-tag" style="background:rgba(74,222,128,0.1);color:#4ade80;border-color:rgba(74,222,128,0.3);"><i class="fa-solid fa-bolt-lightning"></i> ${tr('ref_badge_local')}</span>`
            : '';
        const pairsBadge = s.pairsCount > 0
            ? `<span class="ref-struct-tag"><i class="fa-solid fa-dna"></i> ${tr('pairs_count_fmt', { n: s.pairsCount })}</span>`
            : `<span class="ref-struct-tag" style="color:var(--text-muted);">${tr('pairs_count_fmt', { n: 0 })}</span>`;

        return `
        <div class="ref-struct-card" data-pdbid="${s.pdbId}" data-tier="${s.tier}" onclick="loadRefStructure('${s.pdbId}')" style="cursor: pointer;">
            <div class="ref-struct-card-header">
                <span class="ref-struct-pdb-id">
                    <i class="fa-solid fa-cube"></i>
                    ${s.pdbId}
                </span>
                <div style="display:flex;gap:4px;align-items:center;">
                    <span class="ref-struct-res-badge ${tierClass}">${s.resLabel}</span>
                </div>
            </div>
            <div class="ref-struct-title" title="${s.title}">${s.title}</div>
            <div class="ref-struct-badge-row">
                ${localBadge}
                ${anomalyBadge}
                ${pairsBadge}
                ${lbhbBadge}
                ${buriedBadge}
            </div>
            <div class="ref-struct-meta">
                <span><i class="fa-solid fa-cubes" style="color:var(--text-muted);font-size:9px;"></i> ${s.spaceGrp || 'N/A'}</span>
                <span><i class="fa-solid fa-arrows-left-right" style="color:var(--text-muted);font-size:9px;"></i> ${tr('ref_min_d')} ${s.topDist}</span>
            </div>
            <div class="ref-struct-actions">
                <button class="ref-struct-btn" onclick="event.stopPropagation(); loadRefStructure('${s.pdbId}')">
                    <i class="fa-solid fa-arrow-right-to-bracket"></i> ${tr('ref_btn_load3d')}
                </button>
                <button class="ref-struct-btn secondary"
                    onclick="event.stopPropagation(); openDensityProfileForRef('${s.pdbId}', '${(s.title || '').replace(/'/g, "\\'")}', ${s.res || 1.0}, '${s.tier || 'Standard'}', ${!!s.lbhb}, ${s.meanB || 15.0}, '${s.topDist || '–'}')">
                    <i class="fa-solid fa-wave-square" style="color:#38bdf8;"></i> ${tr('ref_btn_1d')}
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
            else if (filter === 'ultra_short') matchFilter = s.isUltraShort === true || (s.topDist && parseFloat(s.topDist) < 2.60);
            else if (filter === 'buried') matchFilter = s.isBuried === true || (s.environment && s.environment.toLowerCase().includes('buried'));
            else if (filter === 'Atomic') matchFilter = s.tier === 'Atomic' || s.res < 1.0;
            else if (filter === 'Ultra') matchFilter = s.tier === 'Ultra';
            else if (filter === 'High') matchFilter = s.tier === 'High';

            const matchQuery = !q
                || s.pdbId.toLowerCase().includes(q)
                || (s.title && s.title.toLowerCase().includes(q))
                || (s.pairType && s.pairType.toLowerCase().includes(q))
                || (s.environment && s.environment.toLowerCase().includes(q))
                || (s.topDist && s.topDist.includes(q))
                || (s.spaceGrp && s.spaceGrp.toLowerCase().includes(q));
            return matchFilter && matchQuery;
        });

        refStructGrid.innerHTML = filtered.length
            ? filtered.map(buildRefStructCard).join('')
            : `<div style="grid-column:1/-1;text-align:center;padding:40px;color:var(--text-muted);font-size:13px;">
                <i class="fa-solid fa-magnifying-glass" style="font-size:24px;display:block;margin-bottom:8px;opacity:0.4;"></i>
                ${tr('ref_no_match')}
               </div>`;
        if (refStructCount) refStructCount.textContent = tr('ref_count_total', { n: filtered.length, tot: referenceStructuresCatalog.length });
        const allFilterBtn = document.getElementById('ref-filter-all');
        if (allFilterBtn) {
            allFilterBtn.textContent = `${tr('btn_all_short')} (${referenceStructuresCatalog.length})`;
        }
    }

    // Dynamic registration for future PDB / UniProt / AlphaFold structures explored by user
    window.registerStructureInLibrary = function(pdbId, pairs, resolution) {
        if (!pdbId) return;
        const upper = pdbId.toUpperCase().trim();
        let entry = referenceStructuresCatalog.find(s => s.pdbId === upper);
        if (!entry) {
            let minD = 999.0;
            let hasLbhb = false;
            let hasUltraShort = false;
            if (Array.isArray(pairs)) {
                pairs.forEach(p => {
                    const d = parseFloat(p.dist || p.distance || p.Distance_A) || 999.0;
                    if (d < minD) minD = d;
                    if (d <= 2.55) hasLbhb = true;
                    if (d <= 2.60) hasUltraShort = true;
                });
            }
            const resVal = parseFloat(resolution) || 1.5;
            entry = {
                pdbId: upper,
                title: `Analyzed Structure ${upper}`,
                res: resVal,
                resLabel: `${resVal.toFixed(2)} Å`,
                tier: resVal < 1.0 ? 'Atomic' : resVal <= 1.2 ? 'Ultra' : 'High',
                lbhb: hasLbhb,
                isUltraShort: hasUltraShort,
                isBuried: false,
                pairsCount: Array.isArray(pairs) ? pairs.length : 0,
                topDist: minD < 999.0 ? `${minD.toFixed(2)} Å` : '–',
                isLocal: false,
                isAnomaly: hasLbhb || hasUltraShort,
                pairs: pairs || []
            };
            referenceStructuresCatalog.unshift(entry);
            if (refStructCount) refStructCount.textContent = `${referenceStructuresCatalog.length} structures total`;
        }
    };

    async function openRefStructModal() {
        if (modalRefStructures) {
            modalRefStructures.style.display = 'flex';
            if (!isCatalogLoaded || referenceStructuresCatalog.length <= 28) {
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

    window.loadRefStructure = function(pdbId) {
        closeRefStructModal();
        const upperPdb = pdbId.toUpperCase();
        if (typeof studio.loadStructure === 'function') {
            studio.loadStructure(upperPdb);
        } else if (typeof studio.loadPdb === 'function') {
            studio.loadPdb(upperPdb);
        } else {
            const inp = document.getElementById('studio-pdb-input');
            if (inp) {
                inp.value = upperPdb;
                const btn = document.getElementById('btn-studio-load');
                if (btn) btn.click();
            }
        }
        showToast(`Loading structure ${upperPdb}…`, 'info');
    };

    if (btnOpenRefStructures) btnOpenRefStructures.addEventListener('click', openRefStructModal);
    if (btnCloseRefStructures) btnCloseRefStructures.addEventListener('click', closeRefStructModal);
    if (btnSyncRefCatalog) {
        btnSyncRefCatalog.addEventListener('click', async () => {
            btnSyncRefCatalog.innerHTML = `<i class="fa-solid fa-spinner fa-spin"></i> ${tr('ref_syncing')}`;
            await fetchServerReferenceCatalog();
            renderRefStructGrid(refActiveFilter, refStructSearch ? refStructSearch.value : '');
            btnSyncRefCatalog.innerHTML = `<i class="fa-solid fa-arrows-rotate"></i> <span data-i18n="ref_btn_sync">${tr('ref_btn_sync')}</span>`;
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

    // Filter tabs
    ['ref-filter-all','ref-filter-lbhb','ref-filter-ultra-short','ref-filter-buried','ref-filter-atomic'].forEach(id => {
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
