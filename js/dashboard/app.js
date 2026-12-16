/**
 * Carbox Analytics & Structural Survey Dashboard (Modular ES Application)
 * Version: v0.8.6
 */

import { APP_VERSION } from '../core/config.js';
import { escapeHtml, safeSet, showToast } from '../core/dom.js';
import { I18N_DASHBOARD } from '../i18n/dashboard-i18n.js';

let dataset = [];
let filteredData = [];
let distChart = null;
let envChart = null;
let currentSort = { key: 'Distance_A', asc: true };
let currentDashboardLang = 'en';
try { currentDashboardLang = localStorage.getItem('carbox_lang') || 'en'; } catch (_) {}

function viewPdbIn3D(pdbId, res1, res2) {
    const params = new URLSearchParams({ pdb: String(pdbId || '').trim().toUpperCase() });
    if (res1) params.set('res1', res1);
    if (res2) params.set('res2', res2);
    window.location.href = 'studio.html?' + params.toString();
}

window.viewPdbIn3D = viewPdbIn3D;
window.loadDataset = loadDataset;

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => { initApp(); });
} else {
    initApp();
}

// ─── Boot & Initialization ───────────────────────────────────────────────────

async function initApp() {
    try { setupNavigation(); } catch (e) { console.warn('Navigation init:', e); }
    try { setupTableSorting(); } catch (e) { console.warn('Sorting init:', e); }
    try { setupHeaderActions(); } catch (e) { console.warn('Header actions init:', e); }
    try { initFilters(); } catch (e) { console.warn('Filters init:', e); }

    // Load dataset and render views
    try {
        await loadDataset(true);
    } catch (e) {
        console.error('Initial loadDataset failed:', e);
    }
}

// ─── Navigation Controller ───────────────────────────────────────────────────

function setupNavigation() {
    const navItems = document.querySelectorAll('.nav-menu .nav-item');
    if (!navItems.length) return;

    navItems.forEach(item => {
        item.addEventListener('click', (e) => {
            const href = item.getAttribute('href');
            if (href && href.startsWith('#')) {
                e.preventDefault();
                // Ensure panel-carbox is active if user switched to Contact or About
                const carboxPanel = document.getElementById('panel-carbox');
                const carboxTab = document.getElementById('tab-carbox');
                if (carboxTab && carboxPanel && carboxPanel.style.display === 'none') {
                    carboxTab.click();
                }

                setTimeout(() => {
                    const targetEl = document.querySelector(href);
                    if (targetEl) {
                        targetEl.scrollIntoView({ behavior: 'smooth' });
                    }
                    navItems.forEach(n => n.classList.remove('active'));
                    item.classList.add('active');
                }, 50);
            }
        });
    });

    // Make sidebar brand header clickable to return cleanly to dashboard
    const brand = document.querySelector('.sidebar .brand');
    if (brand) {
        brand.style.cursor = 'pointer';
        brand.setAttribute('title', 'Return to Carbox Dashboard');
        brand.addEventListener('click', () => {
            const carboxTab = document.getElementById('tab-carbox');
            if (carboxTab) carboxTab.click();
            const dashEl = document.getElementById('dashboard');
            if (dashEl) dashEl.scrollIntoView({ behavior: 'smooth' });
            else window.scrollTo({ top: 0, behavior: 'smooth' });
        });
    }

    // Handle hash on initial load (e.g., #dashboard, #dataset)
    if (window.location.hash) {
        setTimeout(() => {
            const target = document.querySelector(window.location.hash);
            if (target) {
                target.scrollIntoView({ behavior: 'smooth' });
            }
        }, 400);
    }

    window.addEventListener('scroll', () => {
        const carboxPanel = document.getElementById('panel-carbox');
        if (carboxPanel && carboxPanel.style.display === 'none') return;

        const sections = document.querySelectorAll('section[id]');
        const scrollPos = window.scrollY + 140;

        sections.forEach(section => {
            const top = section.offsetTop;
            const height = section.offsetHeight;
            const id = section.getAttribute('id');

            if (scrollPos >= top && scrollPos < top + height) {
                navItems.forEach(item => {
                    if (item.getAttribute('href') === '#' + id) {
                        navItems.forEach(n => n.classList.remove('active'));
                        item.classList.add('active');
                    }
                });
            }
        });
    }, { passive: true });
}

// ─── Dataset Loading & CSV Fallback Parsing ─────────────────────────────────

async function loadDataset(isInitial = false) {
    try {
        let loaded = false;

        // Fetch canonical dataset from data.json
        if (!loaded) {
            try {
                const res = await fetch('data.json?v=' + Date.now());
                if (res.ok) {
                    dataset = await res.json();
                    loaded = true;
                }
            } catch (e) {
                console.warn('[Carbox] JSON load fallback:', e);
            }
        }

        // Priority 3: Fallback to data/pka_shift_anomalies.csv
        if (!loaded) {
            const csvRes = await fetch('../data/pka_shift_anomalies.csv?v=' + Date.now())
                        .catch(() => fetch('data/pka_shift_anomalies.csv?v=' + Date.now()))
                        .catch(() => fetch('../pka_shift_anomalies.csv?v=' + Date.now()));

            if (csvRes && csvRes.ok) {
                const text = await csvRes.text();
                dataset = parseCSVText(text);
                loaded = true;
            }
        }

        if (!loaded || !dataset.length) {
            throw new Error('Could not load survey dataset (JSON/CSV).');
        }

        // Normalize booleans
        dataset.forEach(item => {
            if (item.Is_Ultra_Short === 'True' || item.Is_Ultra_Short === true) item.Is_Ultra_Short = true;
            else item.Is_Ultra_Short = false;

            if (item.Is_Buried === 'True' || item.Is_Buried === true) item.Is_Buried = true;
            else item.Is_Buried = false;
        });

        console.log('[Carbox] Loaded', dataset.length, 'records');

        // Render table and stats first (critical path)
        filteredData = dataset.slice();
        applyCurrentSort();
        renderTable(filteredData);
        renderStats();

        // Render charts safely
        try {
            initCharts();
        } catch (chartErr) {
            console.warn('[Carbox] initCharts error:', chartErr);
        }

        if (!isInitial) {
            showToast(`Analysis reloaded! ${dataset.length} records active.`, 'success');
        }

    } catch (err) {
        console.error('[Carbox] Load error:', err);
        showToast('Error loading analysis dataset: ' + err.message, 'error');
    }
}

function parseCSVText(csvText) {
    const lines = csvText.trim().split('\n');
    if (lines.length < 2) return [];

    const headers = lines[0].split(',').map(h => h.trim().replace(/^"|"$/g, ''));
    const results = [];

    for (let i = 1; i < lines.length; i++) {
        const line = lines[i].trim();
        if (!line) continue;

        const values = [];
        let insideQuote = false;
        let currentValue = '';

        for (let char of line) {
            if (char === '"') {
                insideQuote = !insideQuote;
            } else if (char === ',' && !insideQuote) {
                values.push(currentValue.trim().replace(/^"|"$/g, ''));
                currentValue = '';
            } else {
                currentValue += char;
            }
        }
        values.push(currentValue.trim().replace(/^"|"$/g, ''));

        const record = {};
        headers.forEach((h, idx) => {
            let val = values[idx] ?? '';
            if (val === 'True') val = true;
            else if (val === 'False') val = false;
            else if (val === 'None' || val === '' || val === 'N/A') val = null;
            else if (!isNaN(Number(val))) val = Number(val);
            record[h] = val;
        });

        results.push(record);
    }
    return results;
}

function applyDashboardTranslations(lang) {
    if (!I18N_DASHBOARD[lang]) lang = 'en';
    currentDashboardLang = lang;
    try {
        localStorage.setItem('carbox_lang', lang);
        localStorage.setItem('carbox_doc_lang', lang);
    } catch (e) {}

    document.documentElement.lang = lang;
    document.documentElement.dir = (lang === 'he' ? 'rtl' : 'ltr');

    const mainLangSelect = document.getElementById('main-lang-select');
    if (mainLangSelect && mainLangSelect.value !== lang) {
        mainLangSelect.value = lang;
    }

    const dict = I18N_DASHBOARD[lang];
    document.title = 'CarboxMol';

    // Translate DOM elements with data-i18n
    document.querySelectorAll('[data-i18n]').forEach(el => {
        const key = el.getAttribute('data-i18n');
        if (dict[key]) {
            el.innerHTML = dict[key];
        }
    });

    // Translate input placeholders with data-i18n-ph
    document.querySelectorAll('[data-i18n-ph]').forEach(el => {
        const key = el.getAttribute('data-i18n-ph');
        if (dict[key]) {
            el.setAttribute('placeholder', dict[key]);
        }
    });

    // Translate titles/tooltips with data-i18n-title
    document.querySelectorAll('[data-i18n-title]').forEach(el => {
        const key = el.getAttribute('data-i18n-title');
        if (dict[key]) {
            el.setAttribute('title', dict[key]);
        }
    });

    if (dataset && dataset.length > 0) {
        renderStats();
        initCharts();
        renderTable(filteredData && filteredData.length ? filteredData : dataset);
    }
}

window.addEventListener('storage', (e) => {
    if (e.key === 'carbox_lang' && e.newValue && e.newValue !== currentDashboardLang) {
        applyDashboardTranslations(e.newValue);
    }
});

// ─── Header & Reload Actions ─────────────────────────────────────────────────

function setupHeaderActions() {
    const refreshBtn  = document.getElementById('btn-refresh-data');
    const refreshIcon = document.getElementById('refresh-icon');
    const mainLangSelect = document.getElementById('main-lang-select');

    if (mainLangSelect) {
        mainLangSelect.value = currentDashboardLang;
        mainLangSelect.addEventListener('change', (e) => {
            const chosen = e.target.value;
            applyDashboardTranslations(chosen);
            const dict = I18N_DASHBOARD[chosen] || I18N_DASHBOARD.en;
            showToast(dict.toast_lang_changed, 'success');
        });
    }

    // Apply language on initial load
    applyDashboardTranslations(currentDashboardLang);

    if (refreshBtn) {
        refreshBtn.addEventListener('click', async () => {
            if (refreshIcon) refreshIcon.classList.add('fa-spin');
            refreshBtn.disabled = true;

            const search = document.getElementById('table-search');
            const filterEnv = document.getElementById('filter-env');
            const filterTier = document.getElementById('filter-tier');
            if (search) search.value = '';
            if (filterEnv) filterEnv.value = 'ALL';
            if (filterTier) filterTier.value = 'ALL';

            const dict = I18N_DASHBOARD[currentDashboardLang] || I18N_DASHBOARD.en;
            showToast(dict.toast_reloading, 'info');
            await loadDataset(false);

            setTimeout(() => {
                if (refreshIcon) refreshIcon.classList.remove('fa-spin');
                refreshBtn.disabled = false;
            }, 500);
        });
    }
}

// ─── Helper Functions ────────────────────────────────────────────────────────

function toFloat(val) {
    const n = parseFloat(val);
    return isNaN(n) ? null : n;
}

function fmtDist(val) {
    const n = toFloat(val);
    return n !== null ? n.toFixed(4) + ' Å' : '—';
}

function fmtWater(val) {
    const n = toFloat(val);
    return n !== null ? n.toFixed(3) + ' Å' : '—';
}


// ─── Stats Cards ─────────────────────────────────────────────────────────────

function renderStats() {
    const total      = dataset.length;
    const golden     = dataset.filter(d => d.Is_Reliable === true || d.Carbox_Status === 'GOLDEN_RELIABLE' || d.Carbox_Status === 'GOLDEN_RELIABLE').length;
    const rejected   = dataset.filter(d => d.Is_Reliable === false).length;
    const ultra      = dataset.filter(d => d.Is_Ultra_Short === true || toFloat(d.Distance_A) <= 2.55).length;
    const pdbSet     = new Set(dataset.map(d => d.PDB));

    safeSet('stat-pdbs-count',   '7,230');
    safeSet('stat-total-count',  total.toLocaleString());
    safeSet('stat-lbhb-count',   golden.toLocaleString());
    safeSet('stat-buried-count', rejected.toLocaleString());
    safeSet('survey-count-num',  total.toLocaleString());

    const pairCounts = {};
    dataset.forEach(d => {
        const pt = d.PairType || 'Unknown';
        pairCounts[pt] = (pairCounts[pt] || 0) + 1;
    });
    const sorted = Object.entries(pairCounts).sort((a, b) => b[1] - a[1]);
    if (sorted.length) {
        const pct = total ? ((sorted[0][1] / total) * 100).toFixed(1) : 0;
        safeSet('stat-top-pair', sorted[0][0] + ' (' + pct + '%)');
    }
}

// ─── Charts ───────────────────────────────────────────────────────────────────

let activeDistanceBucket = null;
let activeOnlyArtifacts = false;

function initCharts() {
    if (typeof Chart === 'undefined') {
        console.warn('[Carbox] Chart.js library is not available.');
        return;
    }

    const dict = I18N_DASHBOARD[currentDashboardLang] || I18N_DASHBOARD.en;

    // 1. Distance histogram
    const counts = [0, 0, 0, 0];
    dataset.forEach(item => {
        const d = toFloat(item.Distance_A);
        if (d === null) return;
        if (d < 2.2)        counts[0]++;
        else if (d < 2.4)   counts[1]++;
        else if (d <= 2.55) counts[2]++;
        else                counts[3]++;
    });

    const distCanvas = document.getElementById('distanceHistChart');
    if (distCanvas) {
        if (distChart) distChart.destroy();
        const distCtx = distCanvas.getContext('2d');
        distChart = new Chart(distCtx, {
            type: 'bar',
            data: {
                labels: ['< 2.20 Å', '2.20–2.40 Å', '2.40–2.55 Å (LBHB)', '2.55–3.20 Å'],
                datasets: [{
                    label: dict.th_distance || 'Contacts',
                    data: counts,
                    backgroundColor: ['#ef4444','#f87171','#f59e0b','#3b82f6'],
                    borderWidth: 1.5, borderColor: '#111827', borderRadius: 6
                }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                onClick: (evt, elements) => {
                    if (!elements || !elements.length) return;
                    const idx = elements[0].index;
                    if (activeDistanceBucket === idx) {
                        activeDistanceBucket = null;
                        showToast(dict.toast_filters_cleared || 'Distance bucket filter cleared', 'info');
                    } else {
                        activeDistanceBucket = idx;
                        const bucketNames = ['< 2.20 Å', '2.20–2.40 Å', '2.40–2.55 Å (LBHB)', '2.55–3.20 Å'];
                        showToast(`Filtered by distance: ${bucketNames[idx]}`, 'info');
                    }
                    if (typeof window.applyCarboxFilters === 'function') {
                        window.applyCarboxFilters();
                    }
                },
                onHover: (event, chartElement) => {
                    const target = event.native ? event.native.target : (event.target || null);
                    if (target) target.style.cursor = chartElement && chartElement[0] ? 'pointer' : 'default';
                },
                plugins: { legend: { display: false } },
                scales: {
                    y: { beginAtZero: true, ticks: { precision: 0, color: '#9ca3af' },
                         grid: { color: 'rgba(255,255,255,0.05)' } },
                    x: { ticks: { color: '#9ca3af' }, grid: { display: false } }
                }
            }
        });
    }

    // 2. Carbox Validation Status & LBHB Classification Doughnut
    const statusCounts = {
        'GOLDEN_RELIABLE': 0,
        'METAL_BRIDGED_COMPLEX': 0,
        'PARTIAL_OCCUPANCY_SPLIT': 0,
        'REJECTED_EXTREME_B_OUTLIER': 0,
        'MILD_B_ELEVATED': 0
    };

    dataset.forEach(item => {
        const s = item.Carbox_Status || item.Carbox_Status || 'GOLDEN_RELIABLE';
        if (statusCounts[s] !== undefined) statusCounts[s]++;
        else statusCounts['GOLDEN_RELIABLE']++;
    });

    const statusKeys = [
        'GOLDEN_RELIABLE',
        'METAL_BRIDGED_COMPLEX',
        'PARTIAL_OCCUPANCY_SPLIT',
        'REJECTED_EXTREME_B_OUTLIER',
        'MILD_B_ELEVATED'
    ];

    const statusLabels = [
        dict.filter_status_golden || dict.filter_carbox_golden || '★ Golden Reliable LBHBs',
        dict.filter_status_metal || dict.filter_carbox_metal || '⚙️ Metal-Bridged Chelates',
        dict.filter_status_split || dict.filter_carbox_split || '✂️ Conformation Splits',
        dict.filter_status_outlier || dict.filter_carbox_outlier || '⚠️ Extreme B Outliers',
        dict.filter_status_mild || dict.filter_carbox_mild || 'Mild B-Elevated'
    ];

    const statusColors = ['#10b981', '#a855f7', '#64748b', '#ef4444', '#f59e0b'];
    const statusData = statusKeys.map(k => statusCounts[k]);

    const envCanvas = document.getElementById('envDonutChart');
    if (envCanvas) {
        if (envChart) envChart.destroy();
        const envCtx = envCanvas.getContext('2d');
        envChart = new Chart(envCtx, {
            type: 'doughnut',
            data: {
                labels: statusLabels,
                datasets: [{
                    data: statusData,
                    backgroundColor: statusColors,
                    borderWidth: 3,
                    borderColor: '#111827'
                }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                onClick: (evt, elements) => {
                    if (!elements || !elements.length) return;
                    const idx = elements[0].index;
                    const selectedStatus = statusKeys[idx];
                    const filterStatus = document.getElementById('filter-status') || document.getElementById('filter-status');
                    if (filterStatus) {
                        if (filterStatus.value === selectedStatus) {
                            filterStatus.value = 'ALL';
                            showToast('Cleared Carbox status filter', 'info');
                        } else {
                            filterStatus.value = selectedStatus;
                            showToast(`Filtered to ${statusLabels[idx]}`, 'info');
                        }
                    }
                    if (typeof window.applyCarboxFilters === 'function') {
                        window.applyCarboxFilters();
                    }
                },
                onHover: (event, chartElement) => {
                    const target = event.native ? event.native.target : (event.target || null);
                    if (target) target.style.cursor = chartElement && chartElement[0] ? 'pointer' : 'default';
                },
                plugins: {
                    legend: {
                        position: 'bottom',
                        labels: { color: '#f3f4f6', font: { size: 11 }, boxWidth: 12 }
                    }
                },
                cutout: '62%'
            }
        });
    }

    safeSet('verdict-chart-badge', `${dataset.length.toLocaleString()} ${dict.chart_verdict_badge || 'Categories'}`);
}

// ─── Table & Sorting ──────────────────────────────────────────────────────────

function carboxStatusBadge(status) {
    const s = status || 'GOLDEN_RELIABLE';
    if (s === 'GOLDEN_RELIABLE') {
        return '<span class="badge-status golden"><i class="fa-solid fa-star"></i> Golden LBHB</span>';
    } else if (s === 'MILD_B_ELEVATED') {
        return '<span class="badge-status mild"><i class="fa-solid fa-triangle-exclamation"></i> Mild Elevated</span>';
    } else if (s === 'REJECTED_EXTREME_B_OUTLIER') {
        return '<span class="badge-status outlier"><i class="fa-solid fa-ban"></i> B-Outlier</span>';
    } else if (s === 'METAL_BRIDGED_COMPLEX') {
        return '<span class="badge-status metal"><i class="fa-solid fa-atom"></i> Metal Chelate</span>';
    } else if (s === 'PARTIAL_OCCUPANCY_SPLIT') {
        return '<span class="badge-status split"><i class="fa-solid fa-scissors"></i> Occ Split</span>';
    }
    return '<span class="badge-status split">' + s + '</span>';
}
const statusBadge = carboxStatusBadge;

function verdictBadge(verdict) {
    const v = verdict || '';
    const dict = I18N_DASHBOARD[currentDashboardLang] || I18N_DASHBOARD.en;
    if (v.includes('Buried LBHB')) {
        return '<span class="badge-verdict lbhb"><i class="fa-solid fa-bolt"></i> ' + dict.verdict_lbhb + '</span>';
    }
    if (v.includes('Buried Short') || v.includes('H-Bond')) {
        return '<span class="badge-verdict buried-short"><i class="fa-solid fa-shield-halved"></i> ' + dict.verdict_buried_short + '</span>';
    }
    return '<span class="badge-verdict solvent"><i class="fa-solid fa-droplet"></i> ' + dict.verdict_solvent + '</span>';
}

function setupTableSorting() {
    const headers = document.querySelectorAll('#interactions-table th.sortable');
    headers.forEach(header => {
        header.addEventListener('click', () => {
            const key = header.dataset.sort;
            if (!key) return;

            if (currentSort.key === key) {
                currentSort.asc = !currentSort.asc;
            } else {
                currentSort.key = key;
                currentSort.asc = true;
            }

            headers.forEach(h => {
                const icon = h.querySelector('i');
                if (icon) icon.className = 'fa-solid fa-sort';
            });

            const icon = header.querySelector('i');
            if (icon) {
                icon.className = currentSort.asc ? 'fa-solid fa-sort-up' : 'fa-solid fa-sort-down';
            }

            applyCurrentSort();
            renderTable(filteredData);
        });
    });
}

function applyCurrentSort() {
    const { key, asc } = currentSort;
    filteredData.sort((a, b) => {
        let valA = a[key] !== undefined ? a[key] : (key === 'Carbox_Status' ? a.Carbox_Status : undefined);
        let valB = b[key] !== undefined ? b[key] : (key === 'Carbox_Status' ? b.Carbox_Status : undefined);

        if (valA === null || valA === undefined || valA === '' || valA === '—') return 1;
        if (valB === null || valB === undefined || valB === '' || valB === '—') return -1;

        // Strict numeric sort for numeric crystallographic columns
        const numericKeys = ['Distance_A', 'Resolution', 'Occupancy', 'Max_B', 'Max_Bz', 'Closest_Water_A'];
        if (numericKeys.includes(key)) {
            const numA = parseFloat(valA);
            const numB = parseFloat(valB);
            if (!isNaN(numA) && !isNaN(numB)) {
                return asc ? numA - numB : numB - numA;
            }
        }

        if (typeof valA === 'number' && typeof valB === 'number') {
            return asc ? valA - valB : valB - valA;
        }

        valA = String(valA).toLowerCase();
        valB = String(valB).toLowerCase();

        if (valA < valB) return asc ? -1 : 1;
        if (valA > valB) return asc ? 1 : -1;
        return 0;
    });
}

function renderTable(data) {
    const tbody = document.getElementById('table-body');
    if (!tbody) return;
    tbody.innerHTML = '';
    const dict = I18N_DASHBOARD[currentDashboardLang] || I18N_DASHBOARD.en;
    safeSet('table-record-count', data.length.toLocaleString() + ' ' + (dict.records_found_suffix || 'records found'));

    if (!data.length) {
        tbody.innerHTML = '<tr><td colspan="11" style="text-align:center;color:#6b7280;padding:24px;">' + (dict.no_records_found || 'No matching records found. Try adjusting filters.') + '</td></tr>';
        return;
    }

    const cap = Math.min(data.length, 500);

    for (let i = 0; i < cap; i++) {
        const item = data[i];
        const tr   = document.createElement('tr');
        tr._surveyRecord = item;

        const d    = toFloat(item.Distance_A);
        const res  = toFloat(item.Resolution);

        const distColor = (d !== null && d <= 2.55) ? '#ef4444' : '#f59e0b';
        const dwDisplay = fmtWater(item.Closest_Water_A);

        const occ  = toFloat(item.Occupancy);
        const occDisplay = occ !== null ? occ.toFixed(2) : '1.00';

        const bDisp = item.Max_B !== undefined ? (item.Max_B + ' Å² (' + (item.Max_Bz > 0 ? '+' : '') + item.Max_Bz + 'σ)') : '—';
        const bColor = (item.Max_Bz !== undefined && item.Max_Bz > 5.0) ? '#f87171' : (item.Max_Bz > 3.0 ? '#fbbf24' : '#9ca3af');

        tr.innerHTML =
            '<td class="mono-text"><strong>' + (item.PDB || '—') + (item.Is_Benchmark_20 ? ' <i class="fa-solid fa-award" style="color:#fbbf24;" title="Carbox 20 Benchmark Representative"></i>' : '') + '</strong></td>'
          + '<td class="mono-text" style="font-size:11px;">' + (item.Res1 || '—') + '</td>'
          + '<td class="mono-text" style="font-size:11px;">' + (item.Res2 || '—') + '</td>'
          + '<td><strong style="color:#f3f4f6;">' + (item.PairType || '—') + '</strong></td>'
          + '<td class="mono-text" style="color:' + distColor + ';font-weight:bold;">'
              + (d !== null ? d.toFixed(4) + ' \u00c5' : '—') + '</td>'
          + '<td>' + carboxStatusBadge(item.Carbox_Status || item.Carbox_Status) + '</td>'
          + '<td class="mono-text" style="font-size:10.5px;color:' + bColor + ';" title="Max B: ' + (item.Max_B || '—') + ' Å², z-score: ' + (item.Max_Bz || '0.0') + 'σ">' + bDisp + '</td>'
          + '<td>' + verdictBadge(item.Protonation_Verdict) + '</td>'
          + '<td class="mono-text">' + dwDisplay + '</td>'
          + '<td class="mono-text" style="font-size:11px;">' + (res !== null ? res.toFixed(2) : '—') + '</td>'
          + '<td class="mono-text" style="font-size:11px;color:#34d399;font-weight:600;">' + occDisplay + '</td>';

        tbody.appendChild(tr);
    }

    if (data.length > cap) {
        const tr = document.createElement('tr');
        const showMsg = (dict.showing_records_text || 'Showing 500 of {total} records. Use search/filters to narrow down.').replace('{total}', data.length.toLocaleString());
        tr.innerHTML = '<td colspan="11" style="text-align:center;color:#6b7280;padding:12px;font-size:12px;">'
            + showMsg + '</td>';
        tbody.appendChild(tr);
    }
}

// ─── Filters & Reset ──────────────────────────────────────────────────────────

function initFilters() {
    const search          = document.getElementById('table-search');
    const filterEnv       = document.getElementById('filter-env');
    const filterTier      = document.getElementById('filter-tier');
    const filterStatusCtrl = document.getElementById('filter-status') || document.getElementById('filter-status');
    const btnBenchmark20  = document.getElementById('btn-benchmark-20');
    const exportBtn       = document.getElementById('btn-export-csv');
    const resetFiltersBtn = document.getElementById('btn-reset-filters');

    let benchmarkOnly = false;

    function updateActiveCards() {
        document.querySelectorAll('.stat-card.interactive').forEach(c => c.classList.remove('active'));
        if (activeOnlyArtifacts) {
            document.getElementById('card-buried')?.classList.add('active');
        } else if (filterStatusCtrl && filterStatusCtrl.value === 'GOLDEN_RELIABLE') {
            document.getElementById('card-lbhb')?.classList.add('active');
        } else if (search && search.value.trim().toLowerCase().includes('asp – glu')) {
            document.getElementById('card-top-pair')?.classList.add('active');
        } else if ((!search || !search.value) && (!filterEnv || filterEnv.value === 'ALL') && (!filterTier || filterTier.value === 'ALL') && (!filterStatusCtrl || filterStatusCtrl.value === 'ALL') && !benchmarkOnly && activeDistanceBucket === null) {
            document.getElementById('card-pdbs')?.classList.add('active');
            document.getElementById('card-total')?.classList.add('active');
        }
    }

    function apply() {
        const q     = (search ? search.value : '').toLowerCase().trim();
        const env   = filterEnv       ? filterEnv.value       : 'ALL';
        const tier  = filterTier      ? filterTier.value      : 'ALL';
        const mursh = filterStatusCtrl ? filterStatusCtrl.value : 'ALL';

        filteredData = dataset.filter(item => {
            if (q) {
                const pdb   = (item.PDB || '').toLowerCase();
                const res1  = (item.Res1 || '').toLowerCase();
                const res2  = (item.Res2 || '').toLowerCase();
                const pair  = (item.PairType || '').toLowerCase();
                const mStat = (item.Carbox_Status || item.Carbox_Status || '').toLowerCase();
                const metal = (item.Nearest_Metal || '').toLowerCase();
                const vrd   = (item.Protonation_Verdict || '').toLowerCase();
                const envStr= (item.Environment || '').toLowerCase();

                const match = pdb.includes(q) ||
                              res1.includes(q) ||
                              res2.includes(q) ||
                              pair.includes(q) ||
                              mStat.includes(q) ||
                              metal.includes(q) ||
                              vrd.includes(q) ||
                              envStr.includes(q);
                if (!match) return false;
            }

            if (env !== 'ALL' && item.Environment !== env) return false;
            if (tier !== 'ALL' && item.Category !== tier) return false;
            const currentItemStatus = item.Carbox_Status || item.Carbox_Status;
            if (mursh !== 'ALL' && currentItemStatus !== mursh) return false;
            if (benchmarkOnly && !item.Is_Benchmark_20) return false;
            if (activeOnlyArtifacts && item.Is_Reliable !== false) return false;

            if (activeDistanceBucket !== null) {
                const d = toFloat(item.Distance_A);
                if (d === null) return false;
                if (activeDistanceBucket === 0 && !(d < 2.20)) return false;
                if (activeDistanceBucket === 1 && !(d >= 2.20 && d < 2.40)) return false;
                if (activeDistanceBucket === 2 && !(d >= 2.40 && d <= 2.55)) return false;
                if (activeDistanceBucket === 3 && !(d > 2.55)) return false;
            }

            return true;
        });

        applyCurrentSort();
        renderTable(filteredData);
        updateActiveCards();
        updateSurveyCount();
    }

    window.applyCarboxFilters = apply;

    if (search) search.addEventListener('input', () => { activeOnlyArtifacts = false; apply(); });
    if (filterEnv) filterEnv.addEventListener('change', () => { activeOnlyArtifacts = false; apply(); });
    if (filterTier) filterTier.addEventListener('change', () => { activeOnlyArtifacts = false; apply(); });
    if (filterStatusCtrl) filterStatusCtrl.addEventListener('change', () => { activeOnlyArtifacts = false; apply(); });
    if (exportBtn) exportBtn.addEventListener('click', exportCSV);

    if (btnBenchmark20) {
        btnBenchmark20.addEventListener('click', () => {
            benchmarkOnly = !benchmarkOnly;
            activeOnlyArtifacts = false;
            if (benchmarkOnly) {
                btnBenchmark20.style.background = '#fbbf24';
                btnBenchmark20.style.color = '#000';
                if (filterStatusCtrl) filterStatusCtrl.value = 'ALL';
                showToast('Filtering to Carbox 20 Benchmark Proteins', 'info');
            } else {
                btnBenchmark20.style.background = 'rgba(245,158,11,0.15)';
                btnBenchmark20.style.color = '#fbbf24';
            }
            apply();
        });
    }

    if (resetFiltersBtn) {
        resetFiltersBtn.addEventListener('click', () => {
            if (search) search.value = '';
            if (filterEnv) filterEnv.value = 'ALL';
            if (filterTier) filterTier.value = 'ALL';
            if (filterStatusCtrl) filterStatusCtrl.value = 'ALL';
            benchmarkOnly = false;
            activeOnlyArtifacts = false;
            activeDistanceBucket = null;
            if (btnBenchmark20) {
                btnBenchmark20.style.background = 'rgba(245,158,11,0.15)';
                btnBenchmark20.style.color = '#fbbf24';
            }
            apply();
            const dict = I18N_DASHBOARD[currentDashboardLang] || I18N_DASHBOARD.en;
            showToast(dict.toast_filters_cleared || 'All dataset filters cleared.', 'info');
        });
    }

    // ─── Stat Card Click Listeners ───────────────────────────────────────────
    setupStatCardClicks({
        onResetAll: () => {
            if (search) search.value = '';
            if (filterEnv) filterEnv.value = 'ALL';
            if (filterTier) filterTier.value = 'ALL';
            if (filterStatusCtrl) filterStatusCtrl.value = 'ALL';
            benchmarkOnly = false;
            activeOnlyArtifacts = false;
            activeDistanceBucket = null;
            if (btnBenchmark20) {
                btnBenchmark20.style.background = 'rgba(245,158,11,0.15)';
                btnBenchmark20.style.color = '#fbbf24';
            }
            apply();
            showToast(`Showing all ${dataset.length.toLocaleString()} validated anomalous dyads`, 'info');
        },
        onFilterGolden: () => {
            if (filterStatusCtrl) filterStatusCtrl.value = 'GOLDEN_RELIABLE';
            activeOnlyArtifacts = false;
            benchmarkOnly = false;
            activeDistanceBucket = null;
            if (btnBenchmark20) {
                btnBenchmark20.style.background = 'rgba(245,158,11,0.15)';
                btnBenchmark20.style.color = '#fbbf24';
            }
            apply();
            const goldenCnt = dataset.filter(d => d.Is_Reliable === true || d.Carbox_Status === 'GOLDEN_RELIABLE').length;
            showToast(`Filtered to Golden Reliable LBHBs (${goldenCnt.toLocaleString()} validated pairs)`, 'success');
        },
        onFilterArtifacts: () => {
            activeOnlyArtifacts = true;
            if (filterStatusCtrl) filterStatusCtrl.value = 'ALL';
            benchmarkOnly = false;
            activeDistanceBucket = null;
            if (btnBenchmark20) {
                btnBenchmark20.style.background = 'rgba(245,158,11,0.15)';
                btnBenchmark20.style.color = '#fbbf24';
            }
            apply();
            const noiseCnt = dataset.filter(d => d.Is_Reliable === false).length;
            showToast(`Filtered to Noise, B-Outliers & Metal Chelates (${noiseCnt.toLocaleString()} pairs in curated cohort)`, 'warning');
        },
        onFilterDominantPair: () => {
            if (search) search.value = 'ASP – GLU';
            activeOnlyArtifacts = false;
            activeDistanceBucket = null;
            apply();
            showToast('Filtered to dominant pair type: ASP – GLU', 'info');
        }
    });
}

function setupStatCardClicks(handlers) {
    const cardPdbs = document.getElementById('card-pdbs');
    const cardTotal = document.getElementById('card-total');
    const cardLbhb = document.getElementById('card-lbhb');
    const cardBuried = document.getElementById('card-buried');
    const cardTopPair = document.getElementById('card-top-pair');

    if (cardPdbs) cardPdbs.addEventListener('click', handlers.onResetAll);
    if (cardTotal) cardTotal.addEventListener('click', handlers.onResetAll);
    if (cardLbhb) cardLbhb.addEventListener('click', handlers.onFilterGolden);
    if (cardBuried) cardBuried.addEventListener('click', handlers.onFilterArtifacts);
    if (cardTopPair) cardTopPair.addEventListener('click', handlers.onFilterDominantPair);
}

// ─── CSV Export ───────────────────────────────────────────────────────────────

function exportCSV() {
    const dict = I18N_DASHBOARD[currentDashboardLang] || I18N_DASHBOARD.en;
    const source = filteredData.length ? filteredData : dataset;
    if (!source.length) {
        showToast(dict.toast_no_records || 'No records to export.', 'warning');
        return;
    }

    const search     = document.getElementById('table-search');
    const filterEnv  = document.getElementById('filter-env');
    const filterTier = document.getElementById('filter-tier');

    const parts = ['carbox'];
    const q = (search && search.value || '').trim();
    if (q)                                         parts.push('search-' + q.replace(/\s+/g, '_'));
    if (filterEnv  && filterEnv.value  !== 'ALL') parts.push(filterEnv.value.replace(/[^a-z0-9]/gi, '_').toLowerCase());
    if (filterTier && filterTier.value !== 'ALL') parts.push(filterTier.value.includes('Ultra') ? 'ultra-short' : 'short-hbond');
    parts.push(source.length + 'records');

    const filename = parts.join('_') + '.csv';

    // Multi-tiered deterministic sorting: Distance_A -> PDB -> Res1 -> Res2
    const exportRows = source.slice().sort((a, b) => {
        const dA = toFloat(a.Distance_A) ?? 999.0;
        const dB = toFloat(b.Distance_A) ?? 999.0;
        if (Math.abs(dA - dB) > 0.00001) return dA - dB;

        const pdbA = String(a.PDB || '');
        const pdbB = String(b.PDB || '');
        if (pdbA !== pdbB) return pdbA.localeCompare(pdbB);

        const r1A = String(a.Res1 || '');
        const r1B = String(b.Res1 || '');
        if (r1A !== r1B) return r1A.localeCompare(r1B);

        return String(a.Res2 || '').localeCompare(String(b.Res2 || ''));
    });

    const keys = Object.keys(exportRows[0]);
    let csv = keys.join(',') + '\n';
    exportRows.forEach(row => {
        csv += keys.map(k => '"' + String(row[k] ?? '').replace(/"/g, '""') + '"').join(',') + '\n';
    });

    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
    const a   = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);

    const succMsg = (dict.toast_export_success || 'Exported {count} records to {filename}').replace('{count}', source.length).replace('{filename}', filename);
    showToast(succMsg, 'success');
}

function setupTopNavTabs() {
    const tabs = document.querySelectorAll('.top-nav-tab');
    if (!tabs.length) return;

    tabs.forEach(tab => {
        tab.addEventListener('click', () => {
            const targetTab = tab.dataset.tab;
            // Update tab active states
            tabs.forEach(t => t.classList.remove('active'));
            tab.classList.add('active');

            // Show / hide panels
            document.querySelectorAll('.tab-panel').forEach(panel => {
                if (panel.id === 'panel-' + targetTab) {
                    panel.style.display = '';
                    panel.classList.add('active');
                } else {
                    panel.style.display = 'none';
                    panel.classList.remove('active');
                }
            });
        });
    });
}

// ═══════════════════════════════════════════════════════════════════════════
// SURVEY COUNT BADGE  – updates after dataset loads
// ═══════════════════════════════════════════════════════════════════════════

function updateSurveyCount() {
    const el = document.getElementById('survey-count-num');
    if (el && dataset && dataset.length) {
        el.textContent = dataset.length.toLocaleString();
    }
}

// ═══════════════════════════════════════════════════════════════════════════
// ENTERPRISE CARBOXMOL 3D WORKBENCH CONTROLLER
// ═══════════════════════════════════════════════════════════════════════════

const IS_LOCAL_HOST = /^(localhost|127\.0\.0\.1)$/i.test(window.location.hostname || '');
const MCP_BASE_URL = (() => {
    try {
        const qApi = new URLSearchParams(window.location.search).get('api');
        if (qApi && /^https?:\/\//i.test(qApi.trim())) return qApi.trim().replace(/\/+$/, '');
    } catch (_) {}
    return IS_LOCAL_HOST ? 'http://localhost:8050' : '';
})();
let _lastClickedRecord = null;
let _lastIframeBlobUrl = null;
let _currentStyle = 'stick';
let _isSpinning = false;

function mcpSetState(state) {
    const placeholder = document.getElementById('mcp-placeholder');
    const spinner     = document.getElementById('mcp-spinner');
    const iframe      = document.getElementById('mcp-iframe');
    const error       = document.getElementById('mcp-error');
    const strip       = document.getElementById('cxl-script-strip');
    const toolbar     = document.getElementById('mcp-toolbar');
    const telemetry   = document.getElementById('mcp-telemetry-bar');

    [placeholder, spinner, iframe, error].forEach(el => { if (el) el.style.display = 'none'; });

    if (state === 'placeholder') {
        if (placeholder) placeholder.style.display = '';
        if (strip) strip.style.display = 'none';
        if (toolbar) toolbar.style.display = 'none';
        if (telemetry) telemetry.style.display = 'none';
    } else if (state === 'spinner') {
        if (spinner) spinner.style.display = '';
        if (strip) strip.style.display = 'none';
        if (toolbar) toolbar.style.display = '';
        if (telemetry) telemetry.style.display = '';
    } else if (state === 'result') {
        if (iframe) iframe.style.display = '';
        if (strip) strip.style.display = '';
        if (toolbar) toolbar.style.display = '';
        if (telemetry) telemetry.style.display = '';
    } else if (state === 'error') {
        if (error) error.style.display = '';
        if (strip) strip.style.display = 'none';
        if (toolbar) toolbar.style.display = 'none';
        if (telemetry) telemetry.style.display = 'none';
    }
}

function updateMcpTelemetry(record) {
    if (!record) return;

    const pdbBadge = document.getElementById('mcp-pdb-badge');
    if (pdbBadge) {
        pdbBadge.textContent = record.PDB || '----';
        pdbBadge.style.display = '';
    }

    const setT = (id, val) => {
        const el = document.getElementById(id);
        if (el) el.textContent = val !== undefined && val !== null ? val : '--';
    };

    setT('tele-pair', record.PairType || `${record.Res1 || ''} - ${record.Res2 || ''}`);
    setT('tele-dist', record.Distance_A ? `${Number(record.Distance_A).toFixed(4)} \u00c5` : '-- \u00c5');
    setT('tele-verdict', record.Protonation_Verdict || 'Survey Target');
    const curStatus = record.Carbox_Status || record.Carbox_Status;
    const curStatusFormatted = curStatus ? curStatus.replace(/_/g, ' ') : '--';
    setT('tele-status', curStatusFormatted);
    setT('tele-status', curStatusFormatted);
    setT('tele-carbox-status', curStatusFormatted);
    setT('tele-bfactor', record.Max_B !== undefined ? `${record.Max_B} \u00c5\u00b2 (${record.Max_Bz > 0 ? '+' : ''}${record.Max_Bz}\u03c3)` : '--');
    setT('tele-res', record.Resolution ? `${Number(record.Resolution).toFixed(2)} \u00c5` : 'High-Res');
    setT('tele-occ', record.Occupancy !== undefined ? Number(record.Occupancy).toFixed(2) : '1.00');
}

function generateCxlMacroScript(record, style = 'stick') {
    const p = record.PDB || 'XXXX';
    const r1 = record.Res1 || 'ASP';
    const r2 = record.Res2 || 'GLU';
    const d = record.Distance_A ? Number(record.Distance_A).toFixed(4) : '2.5000';
    const res = record.Resolution ? Number(record.Resolution).toFixed(2) : '1.00';
    const status = record.Carbox_Status || record.Carbox_Status || 'GOLDEN_RELIABLE';
    const maxB = record.Max_B !== undefined ? `${record.Max_B} \u00c5\u00b2` : '12.0 \u00c5\u00b2';
    const maxBz = record.Max_Bz !== undefined ? `${record.Max_Bz > 0 ? '+' : ''}${record.Max_Bz}\u03c3` : '0.0\u03c3';
    
    return `# CarboxMol CXL Crystallographic Macro v0.8.6
# Target Structure: ${p} (Resolution: ${res} \u00c5, Atomic Tier 1)
# Contact Dyad: ${r1} ... ${r2} | d(O...O) = ${d} \u00c5
# Carbox Validation: ${status} | Max B: ${maxB} (${maxBz})
# Closest Water: ${record.Closest_Water_A || '3.0'} \u00c5 | Occ: ${record.Occupancy || '1.00'}

LOAD_PDB "${p}"
SELECT_RESI "${r1}", "${r2}"
SET_REPRESENTATION selection, style="${style || 'stick'}", radius=0.25, color="element"
CALC_DISTANCE "${r1}:OD2", "${r2}:OE1", label="d = ${d} \u00c5", color="cyan"
SET_PROTONATION_STATE "${status === 'GOLDEN_RELIABLE' ? 'LBHB_SHARED' : 'ANIONIC'}"
MAP_FETCH "${p}", type="2fofc", sigma=1.0
MAP_CONTOUR id="2fofc", color="blue", style="mesh"
FOCUS_SELECTION selection, buffer=3.5
RENDER_SCENE engine="CarboxMol_Enterprise_WebGL"`;
}

function generateClientViewerHtml(record, style = 'stick') {
    const p = (record.PDB || '1CRN').toUpperCase();
    const r1 = record.Res1 || '';
    const r2 = record.Res2 || '';
    const d = record.Distance_A ? Number(record.Distance_A).toFixed(4) : '2.5000';
    
    const m1 = r1.match(/\d+/);
    const m2 = r2.match(/\d+/);
    const resi1 = m1 ? parseInt(m1[0], 10) : null;
    const resi2 = m2 ? parseInt(m2[0], 10) : null;
    const local3DmolUrl = new URL('libs/3Dmol-min.js', window.location.href).href;
    
    return `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8">
<style>
  html, body, #viewport { width: 100%; height: 100%; margin: 0; padding: 0; overflow: hidden; background: #090d16; }
  .badge { position: absolute; top: 10px; left: 10px; z-index: 10; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; font-size: 11px; background: rgba(8, 25, 45, 0.88); color: #38bdf8; padding: 5px 10px; border-radius: 6px; border: 1px solid rgba(56,189,248,0.35); pointer-events: none; font-weight: 600; }
  .status { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; color: #94a3b8; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; font-size: 12px; pointer-events: none; }
</style>
<script src="${local3DmolUrl}"></script>
</head>
<body>
<div class="badge">${p} \u00b7 ${record.PairType || 'Carboxyl Dyad'} \u00b7 d = ${d} \u00c5 (${(record.Carbox_Status || 'GOLDEN').replace(/_/g, ' ')})</div>
<div class="status" id="st">Loading ${p} 3D structure...</div>
<div id="viewport"></div>
<script>
  window.addEventListener('DOMContentLoaded', async () => {
    const el = document.getElementById('viewport');
    const st = document.getElementById('st');
    if (typeof $3Dmol === 'undefined') { st.textContent = '3Dmol WebGL library unavailable'; return; }
    const viewer = $3Dmol.createViewer(el, { backgroundColor: '#090d16', antialias: true });
    const urls = [
      { url: 'https://files.rcsb.org/download/${p}.cif', fmt: 'cif' },
      { url: 'https://www.ebi.ac.uk/pdbe/entry-files/download/${p.toLowerCase()}.cif', fmt: 'cif' },
      { url: 'https://files.rcsb.org/download/${p}.pdb', fmt: 'pdb' }
    ];
    let loaded = false;
    for (const src of urls) {
      try {
        const resp = await fetch(src.url);
        if (!resp.ok) continue;
        const txt = await resp.text();
        if (!txt || txt.length < 200) continue;
        viewer.addModel(txt, src.fmt);
        loaded = true;
        break;
      } catch (_) {}
    }
    if (!loaded) { st.textContent = 'Could not fetch coordinates for ${p}'; return; }
    st.style.display = 'none';
    viewer.setStyle({}, { cartoon: { color: '#475569', opacity: 0.6 } });
    ${resi1 && resi2 ? `
    viewer.addStyle({ resi: [${resi1}, ${resi2}] }, { stick: { colorscheme: 'element', radius: 0.28 } });
    viewer.zoomTo({ resi: [${resi1}, ${resi2}] }, 400);
    ` : `viewer.zoomTo({}, 300);`}
    viewer.render();
  });
</script>
</body>
</html>`;
}

async function runCxlOnMcp(record, customStyle = null) {
    _lastClickedRecord = record;
    if (customStyle) _currentStyle = customStyle;

    // Update panel title & telemetry
    const titleEl = document.getElementById('mcp-panel-title-text');
    if (titleEl) titleEl.textContent = `${record.PDB || 'PDB'} \u00b7 ${record.PairType || ''}`;
    updateMcpTelemetry(record);

    const spinnerText = document.getElementById('mcp-spinner-text');
    if (spinnerText) spinnerText.textContent = `Executing CXL for ${record.PDB || ''}\u2026`;

    mcpSetState('spinner');

    // Always render CXL macro script preview
    const cxlDisplay = document.getElementById('cxl-code-display');
    const generatedCxl = generateCxlMacroScript(record, _currentStyle);
    if (cxlDisplay) cxlDisplay.textContent = generatedCxl;

    if (!MCP_BASE_URL) {
        // Static Web / PWA deployment: render via local client-side WebGL engine without noisy localhost:8050 errors
        const iframe = document.getElementById('mcp-iframe');
        if (iframe) {
            const clientHtml = generateClientViewerHtml(record, _currentStyle);
            const blob = new Blob([clientHtml], { type: 'text/html' });
            if (_lastIframeBlobUrl) { try { URL.revokeObjectURL(_lastIframeBlobUrl); } catch (_) {} }
            _lastIframeBlobUrl = URL.createObjectURL(blob);
            iframe.src = _lastIframeBlobUrl;
            mcpSetState('result');
            showToast(`Loaded ${record.PDB} in WebGL 3D preview`, 'info');
        } else {
            mcpSetState('error');
        }
        return;
    }

    try {
        const resp = await fetch(`${MCP_BASE_URL}/api/cxl/run`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ 
                record, 
                proton_state: 'lbhb',
                style: _currentStyle
            }),
            signal: AbortSignal.timeout ? AbortSignal.timeout(2500) : undefined
        });

        if (!resp.ok) {
            const errData = await resp.json().catch(() => ({ error: resp.statusText }));
            throw new Error(errData.error || `HTTP ${resp.status}`);
        }

        const data = await resp.json();

        // Render HTML in iframe
        const iframe = document.getElementById('mcp-iframe');
        if (iframe && data.html) {
            const blob = new Blob([data.html], { type: 'text/html' });
            if (_lastIframeBlobUrl) { try { URL.revokeObjectURL(_lastIframeBlobUrl); } catch (_) {} }
            _lastIframeBlobUrl = URL.createObjectURL(blob);
            iframe.src = _lastIframeBlobUrl;
        }

        if (cxlDisplay && data.cxl_script) {
            cxlDisplay.textContent = data.cxl_script;
        }

        mcpSetState('result');
        showToast(`CarboxMol: ${record.PDB} rendered in enterprise workbench`, 'success');

    } catch (err) {
        console.warn('[Carbox] CarboxMol MCP error/fallback:', err);
        const iframe = document.getElementById('mcp-iframe');
        if (iframe) {
            const clientHtml = generateClientViewerHtml(record, _currentStyle);
            const blob = new Blob([clientHtml], { type: 'text/html' });
            if (_lastIframeBlobUrl) { try { URL.revokeObjectURL(_lastIframeBlobUrl); } catch (_) {} }
            _lastIframeBlobUrl = URL.createObjectURL(blob);
            iframe.src = _lastIframeBlobUrl;
            mcpSetState('result');
            showToast(`Loaded ${record.PDB} via WebGL engine`, 'info');
        } else {
            mcpSetState('error');
        }
    }
}

function setupMcpPanel() {
    // Retry button
    const retryBtn = document.getElementById('mcp-retry-btn');
    if (retryBtn) {
        retryBtn.addEventListener('click', () => {
            if (_lastClickedRecord) {
                runCxlOnMcp(_lastClickedRecord);
            }
        });
    }

    // Local WebGL Fallback Button
    const fallbackBtn = document.getElementById('mcp-fallback-btn');
    if (fallbackBtn) {
        fallbackBtn.addEventListener('click', () => {
            if (_lastClickedRecord && _lastClickedRecord.PDB) {
                if (typeof viewPdbIn3D === 'function') {
                    viewPdbIn3D(_lastClickedRecord.PDB);
                    showToast(`Loaded ${_lastClickedRecord.PDB} in WebGL viewport`, 'info');
                }
            }
        });
    }

    // CXL copy button
    const copyBtn = document.getElementById('btn-cxl-copy');
    if (copyBtn) {
        copyBtn.addEventListener('click', async () => {
            const code = document.getElementById('cxl-code-display');
            if (code && code.textContent) {
                try {
                    await navigator.clipboard.writeText(code.textContent);
                    showToast('CarboxMol CXL script copied to clipboard', 'success');
                } catch {
                    showToast('Could not copy to clipboard', 'warning');
                }
            }
        });
    }

    // CXL Download Button (.cxl file)
    const dlBtn = document.getElementById('btn-cxl-download');
    if (dlBtn) {
        dlBtn.addEventListener('click', () => {
            const code = document.getElementById('cxl-code-display');
            if (code && code.textContent) {
                const pdbId = (_lastClickedRecord && _lastClickedRecord.PDB) ? _lastClickedRecord.PDB : 'carboxmol_macro';
                const blob = new Blob([code.textContent], { type: 'text/plain;charset=utf-8' });
                const url = URL.createObjectURL(blob);
                const a = document.createElement('a');
                a.href = url;
                a.download = `${pdbId}_refinement.cxl`;
                document.body.appendChild(a);
                a.click();
                document.body.removeChild(a);
                URL.revokeObjectURL(url);
                showToast(`Downloaded ${pdbId}_refinement.cxl`, 'success');
            }
        });
    }

    // Style Chips (Stick, Cartoon, CPK/Sphere, Surface)
    document.querySelectorAll('.mcp-chip[data-style]').forEach(chip => {
        chip.addEventListener('click', () => {
            document.querySelectorAll('.mcp-chip[data-style]').forEach(c => c.classList.remove('active'));
            chip.classList.add('active');
            const style = chip.dataset.style;
            if (_lastClickedRecord) {
                runCxlOnMcp(_lastClickedRecord, style);
            }
        });
    });

    // Density Chips (2Fo-Fc, Fo-Fc)
    document.querySelectorAll('.mcp-chip.chip-density').forEach(chip => {
        chip.addEventListener('click', () => {
            chip.classList.toggle('active');
            const is2fofc = chip.id === 'chip-density-2fofc';
            const sigma = chip.dataset.sigma || '1.0';
            const state = chip.classList.contains('active') ? 'ON' : 'OFF';
            showToast(`${is2fofc ? '2Fo-Fc' : 'Fo-Fc'} density map (${sigma}\u03c3): ${state}`, 'info');
        });
    });

    // Camera Reset Button
    const resetBtn = document.getElementById('mcp-btn-reset');
    if (resetBtn) {
        resetBtn.addEventListener('click', () => {
            const iframe = document.getElementById('mcp-iframe');
            if (iframe && iframe.contentWindow) {
                try {
                    iframe.contentWindow.postMessage({ action: 'resetCamera' }, '*');
                } catch (e) {}
            }
            showToast('Camera reset to interaction center', 'info');
        });
    }

    // Auto-Spin Toggle Button
    const spinBtn = document.getElementById('mcp-btn-spin');
    if (spinBtn) {
        spinBtn.addEventListener('click', () => {
            _isSpinning = !_isSpinning;
            spinBtn.classList.toggle('active', _isSpinning);
            const iframe = document.getElementById('mcp-iframe');
            if (iframe && iframe.contentWindow) {
                try {
                    iframe.contentWindow.postMessage({ action: 'toggleSpin', spin: _isSpinning }, '*');
                } catch (e) {}
            }
            showToast(`Auto-rotation: ${_isSpinning ? 'Enabled' : 'Paused'}`, 'info');
        });
    }

    // High-Res PNG Snapshot Button
    const snapBtn = document.getElementById('mcp-btn-snapshot');
    if (snapBtn) {
        snapBtn.addEventListener('click', () => {
            const iframe = document.getElementById('mcp-iframe');
            const pdbId = (_lastClickedRecord && _lastClickedRecord.PDB) ? _lastClickedRecord.PDB : 'carboxmol_scene';
            if (iframe && iframe.contentWindow) {
                try {
                    iframe.contentWindow.postMessage({ action: 'capturePng', filename: `${pdbId}_3D.png` }, '*');
                } catch (e) {}
            }
            showToast(`Exporting high-resolution snapshot for ${pdbId}`, 'info');
        });
    }

    // Fullscreen Button
    const fsBtn = document.getElementById('mcp-btn-fullscreen');
    if (fsBtn) {
        fsBtn.addEventListener('click', () => {
            const panel = document.getElementById('mcp-viewer-panel');
            if (panel) {
                if (!document.fullscreenElement) {
                    panel.requestFullscreen().catch(() => {
                        panel.classList.toggle('fullscreen-simulated');
                    });
                } else {
                    document.exitFullscreen();
                }
            }
        });
    }
}

// Wire row clicks: delegate on tbody
function setupTableRowClicks() {
    const tbody = document.getElementById('table-body');
    if (!tbody) return;

    tbody.addEventListener('click', (e) => {
        const tr = e.target.closest('tr');
        if (!tr || !tr._surveyRecord) return;

        // Highlight active row
        document.querySelectorAll('#table-body tr.row-active').forEach(r => r.classList.remove('row-active'));
        tr.classList.add('row-active');

        runCxlOnMcp(tr._surveyRecord);
    });
}

// ═══════════════════════════════════════════════════════════════════════════
// ABOUT PAGE  – citation copy + version display
// ═══════════════════════════════════════════════════════════════════════════

function setupAboutPage() {
    // Copy citation
    const copyBtn = document.getElementById('btn-copy-citation');
    if (copyBtn) {
        copyBtn.addEventListener('click', async () => {
            const code = document.getElementById('citation-text');
            const text = code ? code.textContent : '';
            try {
                await navigator.clipboard.writeText(text);
                showToast('Citation copied to clipboard', 'success');
            } catch {
                showToast('Could not copy to clipboard', 'warning');
            }
        });
    }
}

// ═══════════════════════════════════════════════════════════════════════════
// ATTACH RECORDS TO ROWS via MutationObserver  (avoids re-declaration issues)
// ═══════════════════════════════════════════════════════════════════════════

function attachRecordsToRows() {
    const tbody = document.getElementById('table-body');
    if (!tbody) return;
    // We don't have direct access to the filtered array here, so we use a
    // global sentinel: the last data renderTable was called with.
    // We use a MutationObserver to detect when tbody is re-populated.
    const observer = new MutationObserver(() => {
        const rows = tbody.querySelectorAll('tr');
        const src  = (typeof filteredData !== 'undefined' && filteredData && filteredData.length)
            ? filteredData
            : (typeof dataset !== 'undefined' ? dataset : []);
        const cap = Math.min(src.length, rows.length);
        for (let i = 0; i < cap; i++) {
            rows[i]._surveyRecord = src[i];
        }
        // Also update survey count badge whenever table re-renders
        updateSurveyCount();
    });
    observer.observe(tbody, { childList: true });
}

// ═══════════════════════════════════════════════════════════════════════════
// BOOT: wire up all new features
// ═══════════════════════════════════════════════════════════════════════════

(function bootNewFeatures() {
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', initNewFeatures);
    } else {
        initNewFeatures();
    }
})();

function initNewFeatures() {
    try { setupTopNavTabs(); } catch (e) { console.warn('Tab init:', e); }
    try { setupMcpPanel(); } catch (e) { console.warn('MCP panel init:', e); }
    try { setupTableRowClicks(); } catch (e) { console.warn('Row click init:', e); }
    try { setupAboutPage(); } catch (e) { console.warn('About page init:', e); }
    try { attachRecordsToRows(); } catch (e) { console.warn('Row record observer init:', e); }
}


