/**
 * CarboxMol — Macromolecular Crystallographic Workbench (Modular ES Entry Point)
 * Version: v0.9.4
 * Authors: Suleiman M Hajizadeh & Garib N Murshudov
 */

import { APP_VERSION, DEFAULT_SLAB_DEPTH_A, WATER_RESNAMES, AA_MAP, getCarboxApiBase, hasCarboxApiBackend } from '../core/config.js?v=0.9.4';
import { escapeHtml, safeSet, showToast, logNonFatal } from '../core/dom.js';
import { I18N, tr } from '../i18n/studio-i18n.js?v=0.9.4c';
import { convertGroToPdb } from './gro-transpiler.js';
import {
    decompressGzipIfNeeded,
    ensureMode2MapBuffer,
    boxCcp4BufferToProtein,
    filterVolumeNoise,
    computeMapRMS as computeMapRMSCore,
    computeUnitCellVolume,
    inspectCcp4MapHeader,
    sampleRawVoxelAtPoint,
    decodeVolumeServerBcifToCcp4
} from './ccp4-binary.js';
import { addChickenWireIsosurface } from './chicken-wire.js?v=0.9.4';
import { parseLinksAndDisulfides, findUnmodelledBlobs } from './crystal-nav.js?v=0.9.4';
import { renderSymmetryMatesInViewer } from './symmetry-mates.js';
import { computeDensityHistogram, drawDensityHistogramCanvas } from './density-histogram.js?v=0.9.4';
import {
    extractCrystalPhFromRawText,
    parseDiffractionTelemetryFromText as parseDiffractionHeaderCore,
    formatDiffractionCliReport as formatDiffractionCliReportCore,
    formatMapInfoCliReport as formatMapInfoCliReportCore
} from './diffraction-parser.js';
import { createRestraintGenerators } from './restraints-gen.js?v=0.9.4';
import { createProtonSimulationEngine } from './proton-simulation.js?v=0.9.4';
import { createMetalCoordinationSuite } from './metal-coordination.js?v=0.9.4';
import { initLigandPocketSuite } from './ligand-pocket.js?v=0.9.4';
import { initTerminalAndCxl } from './cli-terminal.js?v=0.9.4';
import { initDownloadHub } from './download-hub.js?v=0.9.4';
import { initReferenceGallery } from './ref-gallery.js?v=0.9.4c';
import { initDensityProfileInspector } from './density-profile.js?v=0.9.4';
import { initGromacsStudioUI } from './gromacs-controller.js?v=0.9.4';
import { initMolecularDockingUI } from './docking-controller.js?v=0.9.4';
import { initSequenceAndAlignmentSuite } from './sequence-align.js?v=0.9.4';
import { initCrystallographyWorkbench } from './refinement-workbench.js?v=0.9.4';

    function computeMapRMS(volData, buffer = null) {
        const rawBuf = buffer || (volData === activeDensityVolData2FoFc ? activeDensityBuffer2FoFc : (volData === activeDensityVolDataFoFc ? activeDensityBufferFoFc : null));
        return computeMapRMSCore(volData, rawBuf);
    }

    // ─── Workbench State ────────────────────────────────────────────────────────
    let viewer = null;
    let currentPdbId = '3X2M';
    let currentModelData = null;
    let discoveredPairs = [];
    let activePairIdx = 0;
    let experimentalDensityMissingForPdb = false;
    let currentExperimentalMethod = '';
    let currentEnsembleRawText = null;
    let currentEnsembleFormat = 'pdb';
    let currentEnsembleModelIds = [];
    let currentActiveModelId = '1';
    
    let currentProtonState = 'none';
    let showCartoon = false; // Default OFF for crystal-clear atomic density & ligand inspection (toggleable via Ribbon)
    let showPocket = true;
    let showAllSidechains = true; // All sidechains displayed across the macromolecule by default
    let showAllAtoms = false;
    let showLines = false;
    let showSpheres = false;
    let showWaters = true; // Crystallographic solvent waters (HOH) displayed by default
    let showPairLabels = true; // 3D residue & H-bond labels (toggleable via 'Q' or Focus HUD 'Lbl [Q]')
    let showSymmetryMates = false; // Real-time Space Group symmetry mates (toggle via button or 'I')
    let symmetryMateShapes = [];
    let discoveredLinks = [];
    let discoveredBlobs = [];
    let blobMarkerShapes = [];
    let showBlobMarkers = false;
    let blobNegateMode = false;
    let _scanBlobsHookFn = null;
    let stickRadiusScale = 1.0; // Adjustable stick thickness (0.65x – 1.80x, Home/End or -/+)
    let depthCueingEnabled = true; // Distant background atoms fade into dark obsidian fog
    let depthContrastLevel = 1.0; // 0.0 - 1.0 (100% default: High (100%))
    let whiteFocusEnabled = false; // Off by default: golden-yellow carbons & rose-red oxygens maximize contrast with cobalt chicken-wire
    let stickColorScheme = 'carboxmol'; // 'carboxmol' (default: yellow carbons) | 'cpk' | 'chain' | 'spectrum' | 'type'
    let showHBonds = false;
    let showBFactor = false;
    let showUnitCell = false;
    let unitCellParams = null;
    let unitCellShapes = [];
    let currentFocusTarget = null; // { type: 'pair', pair } | { type: 'residue', chain, resi } | { type: 'atom', atom }
    let currentRotationPivot = null; // { x, y, z, label }
    let lastDensityCarveCenter = null; // Last focal XYZ used for scope='sphere' density carving
    let activeCameraGlideRaf = null; // Active smooth quadratic camera glide handle (prevents competing animations)
    let pivotMarkerShape = null;
    let densityDiffSigma = 3.0; // Calibrated ±3.0σ for Fo-Fc difference maps (suppresses >95% background noise)

    let measureMode = 'dist'; // 'dist' | 'angle' | 'dihedral'
    let linkDensityWithMeasurements = false; // Default OFF: distance measurement strictly measures geometry without triggering electron density!
    let pickedAtoms = [];
    let activeMeasurements = [];
    let measurementShapes = [];
    let measureIdCounter = 1;

    // ─── Deep Internationalization (i18n) Engine (EN / AZ / HE) ───────────────────
    let currentLanguage = 'en';
    try {
        currentLanguage = localStorage.getItem('carbox_lang') || 'en';
    } catch (e) {}


    function getLocalizedVerdict(verdictKey) {
        if (!verdictKey) return '--';
        const v = String(verdictKey);
        const lang = currentLanguage || 'en';
        const dict = I18N[lang] || I18N.en;
        if (v.includes('Buried LBHB')) {
            return dict.verdict_lbhb || v;
        } else if (v.includes('Buried Short H-Bond')) {
            return dict.verdict_short || v;
        } else if (v.includes('Solvent Exposed') || v.includes('Solvent-Exposed')) {
            return dict.verdict_exposed || v;
        } else if (v.includes('Metal') || v.includes('REJECT_METAL')) {
            return dict.verdict_metal || v;
        } else if (v.includes('Clash') || v.includes('REJECT_CLASH')) {
            return dict.verdict_clash || v;
        } else if (v.includes('Partial Occupancy') || v.includes('REJECTED_PARTIAL_OCCUPANCY')) {
            return dict.verdict_partial_occ || v;
        } else if (v.includes('No Experimental Electron Density') || v.includes('No SF Data')) {
            return dict.verdict_no_sf || v;
        } else if (v.includes('Poor Electron Density')) {
            return dict.verdict_poor_rscc || v;
        } else if (v.includes('Confirmed Protonated')) {
            return dict.verdict_confirmed_pka || v;
        } else if (v.includes('Acidic Crystal')) {
            return dict.verdict_acidic_pka || v;
        } else if (v.includes('Elevated')) {
            return dict.verdict_elevated_pka || v;
        } else if (v.includes('Suspicious Short Contact')) {
            return dict.verdict_suspicious_pka || v;
        }
        return v;
    }

    function getLocalizedPkaShift(pair) {
        if (!pair) return '--';
        const s = String(pair.pkaShift || '');
        if (s.includes('ASH/GLH Favored')) return t('pka_favored');
        if (s.includes('3.2 (LBHB)')) return t('pka_lbhb');
        if (s.includes('2.6')) return t('pka_prot_26');
        if (s.includes('2.0')) return t('pka_prot_20');
        if (s.includes('Unphysical Clash')) return t('pka_clash');
        if (s.includes('Fractional Density')) return t('pka_frac');
        if (s.startsWith('Coordinated to ')) {
            const m = s.match(/^Coordinated to\s+([^\s(]+)\s+\(([^)]+)\s*Å\)/);
            if (m) return t('pka_metal_fmt', { m: m[1], d: m[2] });
        }
        return s || '--';
    }

    function getLocalizedDielectric(pair) {
        if (!pair) return '--';
        const s = String(pair.dielectric || '');
        if (s.includes('Buried Low-Dielectric')) return t('diel_buried');
        if (s.includes('Partially Buried')) return t('diel_part_buried');
        if (s.includes('Solvent-Exposed')) return t('diel_exposed');
        if (s.includes('Solvent-Accessible')) return t('diel_accessible');
        if (s.includes('Metal Bridged')) return t('diel_metal');
        if (s.includes('Unphysical')) return t('diel_clash');
        if (s.startsWith('Alternate Conformer')) {
            const m = s.match(/q\s*=\s*([0-9.]+)/);
            if (m) return t('diel_alt_fmt', { q: m[1] });
        }
        return s || '--';
    }

    const langChangeListeners = [];
    const t = (key, vars) => tr(currentLanguage, key, vars);

    function getLocalizedStickLabel(scheme) {
        if (scheme === 'spectrum') return t('stick_rainbow_lbl');
        if (scheme === 'type') return t('stick_residue_lbl');
        return t('stick_carboxmol_lbl');
    }

    function getLocalizedContrastLabel(pct) {
        const v = Math.round(Number(pct) || 0);
        if (v >= 75) return t('contrast_high', { v });
        if (v >= 40) return t('contrast_med', { v });
        if (v > 0) return t('contrast_soft', { v });
        return t('contrast_off');
    }

    function updateMeasureHint() {
        const hintEl = document.getElementById('studio-measure-hint');
        const dict = I18N[currentLanguage] || I18N.en;
        if (hintEl) {
            if (measureMode === 'dist') {
                hintEl.textContent = dict.measure_hint_dist || 'Click any 2 atoms in the 3D viewport to measure interatomic distance in Ångströms (Å).';
            } else if (measureMode === 'angle') {
                hintEl.textContent = dict.measure_hint_angle || 'Click any 3 atoms in order (1 -> Vertex -> 3) to measure bond angle in degrees (°).';
            } else if (measureMode === 'dihedral') {
                hintEl.textContent = dict.measure_hint_dihedral || 'Click any 4 atoms in sequence (1 -> 2 -> 3 -> 4) to calculate dihedral torsion angle (χ°).';
            } else {
                hintEl.textContent = t('measure_inactive_hint');
            }
        }
        renderMeasurePresets();
    }

    function setLanguage(lang) {
        if (!I18N[lang]) lang = 'en';
        currentLanguage = lang;
        try {
            localStorage.setItem('carbox_lang', lang);
            localStorage.setItem('carbox_doc_lang', lang);
        } catch (e) {}

        document.documentElement.lang = lang;
        document.documentElement.dir = (lang === 'he' ? 'rtl' : 'ltr');

        document.querySelectorAll('.lang-flag-btn').forEach(btn => {
            const bLang = btn.getAttribute('data-lang');
            btn.classList.toggle('active', bLang === lang);
            btn.setAttribute('aria-pressed', bLang === lang ? 'true' : 'false');
        });

        const dict = I18N[lang];

        // Translate text nodes with data-i18n (preserve active telemetry & audit cards only when populated)
        const livePreservedIds = new Set(['val-verdict-title', 'val-verdict-desc', 'studio-density-status-text', 'studio-val-status-badge', 'atom-audit-verdict', 'atom-audit-desc']);
        if (lastAuditedAtomResult) {
            livePreservedIds.add('studio-atom-audit-badge');
            livePreservedIds.add('studio-atom-audit-target');
            livePreservedIds.add('studio-atom-audit-sub');
        }
        document.querySelectorAll('[data-i18n]').forEach(el => {
            if (currentModelData && el.id && livePreservedIds.has(el.id)) return;
            const key = el.getAttribute('data-i18n');
            if (dict[key]) {
                if (el.tagName === 'OPTION') {
                    el.textContent = String(dict[key]).replace(/<[^>]+>/g, '');
                } else {
                    el.innerHTML = dict[key];
                }
            }
        });

        // Translate input placeholders with data-i18n-ph
        document.querySelectorAll('[data-i18n-ph]').forEach(el => {
            const key = el.getAttribute('data-i18n-ph');
            if (dict[key]) {
                el.setAttribute('placeholder', dict[key]);
            }
        });

        // Translate element tooltips/titles with data-i18n-title
        document.querySelectorAll('[data-i18n-title]').forEach(el => {
            const key = el.getAttribute('data-i18n-title');
            if (dict[key]) {
                el.setAttribute('title', dict[key]);
            }
        });

        // Translate optgroup/element labels with data-i18n-label
        document.querySelectorAll('[data-i18n-label]').forEach(el => {
            const key = el.getAttribute('data-i18n-label');
            if (dict[key]) {
                el.setAttribute('label', dict[key]);
            }
        });

        // Re-render dynamic components with translated strings
        if (discoveredPairs && discoveredPairs.length > 0) {
            renderPairCards();
            if (discoveredPairs[activePairIdx]) {
                const pair = discoveredPairs[activePairIdx];
                safeSet('studio-overlay-verdict', getLocalizedVerdict(pair.verdict));
                safeSet('studio-overlay-water', pair.closestWater ? `${pair.closestWater.toFixed(2)} Å` : (lang === 'az' ? '> 10 Å (Qapalı)' : (lang === 'he' ? '> 10 Å (קבור)' : '> 10 Å (Buried)')));
                const occ1 = pair.bestO1 && typeof pair.bestO1.occupancy === 'number' ? pair.bestO1.occupancy : 1.0;
                const occ2 = pair.bestO2 && typeof pair.bestO2.occupancy === 'number' ? pair.bestO2.occupancy : 1.0;
                const occEl = document.getElementById('studio-overlay-occupancy');
                if (occEl) {
                    occEl.textContent = (occ1 === 1.0 && occ2 === 1.0) ? '1.00' : `${occ1.toFixed(2)} / ${occ2.toFixed(2)}`;
                    occEl.style.color = (occ1 === 1.0 && occ2 === 1.0) ? '#10b981' : '#ef4444';
                }
                safeSet('studio-stat-pka', getLocalizedPkaShift(pair));
                safeSet('studio-stat-dielectric', getLocalizedDielectric(pair));
            }
        } else if (currentModelData) {
            renderPairCards();
            safeSet('studio-overlay-dist', t('none_detected'));
            safeSet('studio-overlay-verdict', t('no_carboxyl_pairs'));
        } else {
            safeSet('studio-pairs-count', t('pairs_count_fmt', { n: 0 }));
            safeSet('studio-overlay-verdict', dict.verdict_ready || t('ready_for_input'));
            const pairContainer = document.getElementById('studio-pair-list');
            if (pairContainer && !pairContainer.querySelector('.pair-card-item')) {
                pairContainer.innerHTML = `<div style="color: var(--text-muted); font-size:12px; padding:12px 0; text-align: center;">${escapeHtml(t('pair_empty_init'))}</div>`;
            }
        }

        // Translate active proton state badge, stick color, contrast, slab
        const badge = document.getElementById('studio-active-state-badge');
        if (badge) {
            const stateLabels = {
                anionic: dict.pill_anionic ? dict.pill_anionic.replace(/<[^>]+>/g, '') : 'Anionic',
                ash: dict.pill_ash ? dict.pill_ash.replace(/<[^>]+>/g, '') : 'Neutral ASH',
                glh: dict.pill_glh ? dict.pill_glh.replace(/<[^>]+>/g, '') : 'Neutral GLH',
                lbhb: dict.pill_lbhb ? dict.pill_lbhb.replace(/<[^>]+>/g, '') : 'Shared LBHB',
                none: dict.pill_bare ? dict.pill_bare.replace(/<[^>]+>/g, '') : 'Bare'
            };
            badge.textContent = stateLabels[currentProtonState] || currentProtonState;
        }
        safeSet('studio-stick-color-val', getLocalizedStickLabel(stickColorScheme));
        const contrastRange = document.getElementById('studio-contrast-range');
        if (contrastRange) safeSet('studio-contrast-val', getLocalizedContrastLabel(contrastRange.value));
        const slabRange = document.getElementById('studio-slab-range');
        if (slabRange && parseInt(slabRange.value, 10) >= 100) {
            safeSet('studio-slab-val', t('slab_full_depth'));
        }

        updateMeasureHint();
        renderMeasurementsTable();

        // Re-sync live status badges, crystal topbar, atom audit, and sub-modules
        try {
            if (typeof updateDensityStatusText === 'function') updateDensityStatusText();
            if (typeof renderDensityHistograms === 'function') renderDensityHistograms();
            if (currentExperimentalMethod && currentExperimentalMethod.includes('NMR') && typeof applyNmrValidationCardUI === 'function') {
                applyNmrValidationCardUI();
            } else if (window._reapplyLastDensityValidation) {
                window._reapplyLastDensityValidation();
            } else if (discoveredPairs && discoveredPairs[activePairIdx] && typeof updateDensityValidationInspector === 'function') {
                updateDensityValidationInspector(discoveredPairs[activePairIdx]);
            }
            if (discoveredPairs && discoveredPairs[activePairIdx] && typeof updateAutomatedGeometricTelemetry === 'function') {
                updateAutomatedGeometricTelemetry(discoveredPairs[activePairIdx]);
            }
            if (currentPdbId && typeof updateDatabaseRegistry === 'function') {
                updateDatabaseRegistry(currentPdbId, discoveredPairs ? discoveredPairs[activePairIdx] : null);
            }
            if (typeof renderAtomAuditUI === 'function' && lastAuditedAtomResult) {
                renderAtomAuditUI(lastAuditedAtomResult);
            }
            if (currentModelData && typeof window.populateCrystallographicTopbar === 'function') {
                window.populateCrystallographicTopbar();
                if (typeof updateEnsembleModelSelector === 'function' && currentEnsembleModelIds && currentEnsembleModelIds.length > 1) {
                    updateEnsembleModelSelector(currentEnsembleModelIds, currentActiveModelId);
                }
            } else {
                const setOpt0 = (id, txt) => { const s = document.getElementById(id); if (s) s.innerHTML = `<option value="">${escapeHtml(txt)}</option>`; };
                setOpt0('crystal-sel-metals', `${t('ct_metals')} (0)`);
                setOpt0('crystal-sel-ligands', `${t('ct_ligands')} (0)`);
                setOpt0('crystal-sel-nonstd', `${t('ct_nonstd')} (0)`);
                setOpt0('crystal-sel-pairs', `${t('ct_pairs')} (0)`);
                setOpt0('crystal-sel-sites', `${t('ct_sites')} (0)`);
                setOpt0('crystal-sel-links', `${t('ct_links')} (0)`);
                setOpt0('crystal-sel-blobs', t('ct_blobs'));
            }
            langChangeListeners.forEach(fn => { try { fn(lang); } catch (_) {} });
        } catch (_) {}
    }

    // ─── Initialization on DOM Ready or Immediate Execution ──────────────────────
    function initApp() {
        initStudioViewer();
        setupEventListeners();
        setLanguage(currentLanguage);
        parseUrlParameters();
        initPwaIntegration();
    }

    let pendingLigandPreset = null;

    function parseUrlParameters() {
        const params = new URLSearchParams(window.location.search);
        const pdbParam = params.get('pdb') || (window.location.pathname.includes('3d-view/') ? window.location.pathname.split('3d-view/')[1].split('?')[0].split('/')[0] : null);
        const pairParam = parseInt(params.get('pair') || '0', 10);
        const stateParam = params.get('state') || null;
        const langParam = params.get('lang') || null;
        const presetParam = params.get('preset') || null;
        const ligandParam = params.get('label_asym_id') || params.get('ligand') || null;

        if (langParam && (langParam === 'az' || langParam === 'he' || langParam === 'en')) {
            setLanguage(langParam);
        }

        activePairIdx = isNaN(pairParam) ? 0 : pairParam;
        if (stateParam) currentProtonState = stateParam;

        if (presetParam === 'ligandInteraction' || ligandParam) {
            pendingLigandPreset = { ligand: ligandParam };
        }

        if (pdbParam && pdbParam.trim()) {
            loadStructure(pdbParam.trim());
        } else {
            showEmptyState();
        }
    }

    function initPwaIntegration() {
        // PWA installation and Service Worker registration are managed centrally by pwa-sync.js
        window.addEventListener('appinstalled', () => {
            showToast('CarboxMol installed as a standalone desktop/mobile app.', 'success');
        });
    }

    // ─── 3Dmol Viewport Setup ───────────────────────────────────────────────────
    function get3Dmol() {
        if (typeof $3Dmol !== 'undefined' && $3Dmol && typeof $3Dmol.createViewer === 'function') {
            return $3Dmol;
        }
        if (typeof window !== 'undefined') {
            if (window.$3Dmol && typeof window.$3Dmol.createViewer === 'function') return window.$3Dmol;
            if (window['3Dmol'] && typeof window['3Dmol'].createViewer === 'function') {
                window.$3Dmol = window['3Dmol'];
                return window['3Dmol'];
            }
        }
        return null;
    }

    /**
     * 3D Coordinate Orientation Tripod (X, Y, Z Axes Widget)
     * Renders a real-time orientation indicator in the top-left corner of the viewport,
     * reflecting the exact camera rotation matrix / quaternion around the focused atom.
     */
    function updateOrientationTripod() {
        const canvas = document.getElementById('studio-orientation-tripod');
        if (!canvas || !viewer) return;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        const w = canvas.width;
        const h = canvas.height;
        ctx.clearRect(0, 0, w, h);

        const cx = 35;
        const cy = 38;
        const armLen = 22;

        let qx = 0, qy = 0, qz = 0, qw = 1;
        try {
            if (viewer.rotationGroup && viewer.rotationGroup.quaternion) {
                const q = viewer.rotationGroup.quaternion;
                qx = q.x; qy = q.y; qz = q.z; qw = q.w;
            } else {
                const v = viewer.getView();
                if (Array.isArray(v) && v.length >= 8) {
                    qx = v[4]; qy = v[5]; qz = v[6]; qw = v[7];
                }
            }
        } catch (e) {}

        function rotateVector(vx, vy, vz) {
            const rx = qx, ry = qy, rz = qz, rw = qw;
            const tx = 2 * (ry * vz - rz * vy + rw * vx);
            const ty = 2 * (rz * vx - rx * vz + rw * vy);
            const tz = 2 * (rx * vy - ry * vx + rw * vz);
            return {
                x: vx + (ry * tz - rz * ty),
                y: vy + (rz * tx - rx * tz),
                z: vz + (rx * ty - ry * tx)
            };
        }

        const axes = [
            { name: 'X', color: '#ef4444', dir: rotateVector(1, 0, 0) },
            { name: 'Y', color: '#22c55e', dir: rotateVector(0, 1, 0) },
            { name: 'Z', color: '#38bdf8', dir: rotateVector(0, 0, 1) }
        ];

        axes.sort((a, b) => a.dir.z - b.dir.z);

        axes.forEach(axis => {
            const endX = cx + axis.dir.x * armLen;
            const endY = cy - axis.dir.y * armLen;

            ctx.beginPath();
            ctx.moveTo(cx, cy);
            ctx.lineTo(endX, endY);
            ctx.strokeStyle = axis.color;
            ctx.lineWidth = 2.0;
            ctx.lineCap = 'round';
            ctx.stroke();

            ctx.fillStyle = axis.color;
            ctx.font = 'bold 9.5px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            const lx = cx + axis.dir.x * (armLen + 6);
            const ly = cy - axis.dir.y * (armLen + 6);
            ctx.fillText(axis.name, lx, ly);
        });

        ctx.beginPath();
        ctx.arc(cx, cy, 2.5, 0, Math.PI * 2);
        ctx.fillStyle = '#ffffff';
        ctx.fill();
    }

    let pivotOrbitShapes = [];
    function renderPivotOrbitGuide(focal, radius = 9.5) {
        if (!viewer) return;
        pivotOrbitShapes.forEach(s => {
            try { viewer.removeShape(s); } catch (e) {}
        });
        pivotOrbitShapes = [];
        // Orbit ring overlay intentionally disabled: clean crystallographic viewport without guide clutter
    }

    /**
     * Applies crystallographic asymmetric 1:3 slab clipping around the focal plane:
     * Front 25% clips distracting foreground clutter; back 75% gives deep spatial
     * context that dissolves smoothly into pure black GPU fog.
     */
    function applyAsymmetricSlab(slabWidthA) {
        if (!viewer || typeof viewer.setSlab !== 'function') return;
        const w = Number(slabWidthA);
        if (!isFinite(w) || w >= 100 || w <= 0) {
            try { viewer.setSlab(-1000, 1000); } catch (_) {}
            return;
        }
        const nearClip = -Math.max(1.0, w * 0.25);
        const farClip = Math.max(3.0, w * 0.75);
        try { viewer.setSlab(nearClip, farClip); } catch (_) {}
    }

    function ensureViewer() {
        const mol = get3Dmol();
        if (!viewer && mol) {
            const container = document.getElementById('studio-3dmol-canvas');
            if (container) {
                viewer = mol.createViewer(container, {
                    backgroundColor: '#000000',
                    antialias: true,
                    preserveDrawingBuffer: true,
                    powerPreference: 'high-performance'
                });
                try {
                    // Crystallographic orthographic projection: zero perspective distortion +
                    // exact linear [0..1] Z-depth across sticks, spheres, waters, and chicken-wire
                    if (typeof viewer.setProjection === 'function') viewer.setProjection('orthographic');
                    if (typeof viewer.enableFog === 'function') viewer.enableFog(true);
                    if (viewer.config) viewer.config.disableFog = false;
                    viewer.fogStart = 0.14;
                    if (viewer.scene && viewer.scene.fog && viewer.scene.fog.color && typeof viewer.scene.fog.color.setHex === 'function') {
                        viewer.scene.fog.color.setHex(0x000000);
                    }
                    // Studio upper-left directional key light (-0.2, 0.3, 1.0) for crisp 3D volume on WebGL sphere/stick imposters
                    if (viewer.scene && Array.isArray(viewer.scene.__lights) && viewer.scene.__lights[0]) {
                        const keyLight = viewer.scene.__lights[0];
                        if (keyLight.position && typeof keyLight.position.set === 'function') {
                            keyLight.position.set(-0.22, 0.32, 1.0).normalize();
                        }
                        keyLight.intensity = 1.12;
                    }
                } catch (e) {}

                // Calibrate WebGL linear smoothstep fog across the asymmetric 1:3 slab:
                // In orthographic mode, gl_FragCoord.z / gl_FragCoord.w = gl_FragCoord.z spans [0..1] linearly
                // identically across all shaders (lines, lambert sticks/spheres, imposters, cartoons, sprites).
                if (typeof viewer.setSlabAndFog === 'function') {
                    const origSetSlabAndFog = viewer.setSlabAndFog.bind(viewer);
                    viewer.setSlabAndFog = function () {
                        origSetSlabAndFog();
                        if (!viewer.scene || !viewer.scene.fog || !viewer.camera) return;
                        if (!depthCueingEnabled || depthContrastLevel <= 0.01) {
                            viewer.scene.fog.near = viewer.camera.ortho ? 2.0 : viewer.camera.far;
                            viewer.scene.fog.far = viewer.camera.ortho ? 2.0 : viewer.camera.far;
                            return;
                        }
                        const cam = viewer.camera;
                        const n = cam.near;
                        const f = cam.far;
                        const span = Math.max(0.5, f - n);
                        const e = Math.max(1, (cam.position ? cam.position.z : 50) - (viewer.rotationGroup ? viewer.rotationGroup.position.z : 0));
                        if (cam.ortho) {
                            if (span <= 60) {
                                // Asymmetric 1:3 slab: target sits at z=0.25 (~90% bright),
                                // back layers behind focal plane attenuate smoothly into pure black #000000
                                viewer.scene.fog.near = Math.max(0.05, 0.24 - 0.16 * depthContrastLevel);
                                viewer.scene.fog.far = Math.min(1.06, 1.00 - 0.08 * depthContrastLevel);
                            } else {
                                // Full-Depth orthographic mode: gentle Z fade behind focal plane
                                const dNear = Math.max(n, e + 1.0);
                                const dFar = Math.min(f, e + (40 - 24 * depthContrastLevel));
                                viewer.scene.fog.near = (dNear - n) / span;
                                viewer.scene.fog.far = Math.min(1.0, Math.max(viewer.scene.fog.near + 0.002, (dFar - n) / span));
                            }
                        } else if (span <= 60) {
                            const nearFrac = Math.max(0.05, 0.26 - 0.16 * depthContrastLevel);
                            const farFrac = Math.min(1.06, 1.00 - 0.08 * depthContrastLevel);
                            viewer.scene.fog.near = f * nearFrac;
                            viewer.scene.fog.far = f * farFrac;
                        } else {
                            const dNear = Math.max(n, e + 1.5);
                            const dFar = Math.min(f, e + (42 - 24 * depthContrastLevel));
                            viewer.scene.fog.near = f * (dNear - n) / span;
                            viewer.scene.fog.far = Math.max(viewer.scene.fog.near + 1, f * (dFar - n) / span);
                        }
                    };
                }
                enableAtomClickInteraction();

                // Wrap render to synchronously update orientation tripod on camera rotation
                const origRender = viewer.render.bind(viewer);
                viewer.render = function () {
                    origRender();
                    updateOrientationTripod();
                };

                // Track mouse/touch drag for continuous 60fps tripod updates and 3-axis rotation (X, Y, Z)
                let lastPointerX = 0;
                let lastPointerY = 0;
                let isDraggingPointer = false;
                let dragMode = 'orbit'; // 'orbit' (X, Y axes) or 'roll' (Z axis)

                container.addEventListener('pointerdown', function (e) {
                    if (typeof cancelActiveCameraGlide === 'function') cancelActiveCameraGlide();
                    lastPointerX = e.clientX;
                    lastPointerY = e.clientY;
                    isDraggingPointer = true;

                    const rect = container.getBoundingClientRect();
                    const cx = rect.left + rect.width / 2;
                    const cy = rect.top + rect.height / 2;
                    const r = Math.min(rect.width, rect.height) / 2;
                    const distFromCenter = Math.hypot(e.clientX - cx, e.clientY - cy);

                    // Alt key, Shift+Right button, or dragging in outer 18% ring performs Z-axis roll
                    if (e.altKey || (e.shiftKey && e.button === 2) || (e.button === 0 && distFromCenter > r * 0.82)) {
                        dragMode = 'roll';
                    } else {
                        dragMode = 'orbit';
                    }
                });

                container.addEventListener('pointermove', function (e) {
                    if (e.buttons !== 0 && isDraggingPointer) {
                        const rect = container.getBoundingClientRect();
                        const cx = rect.left + rect.width / 2;
                        const cy = rect.top + rect.height / 2;

                        if (e.altKey || (e.shiftKey && e.buttons === 2) || dragMode === 'roll') {
                            if (viewer && typeof viewer.rotate === 'function') {
                                const prevAngle = Math.atan2(lastPointerY - cy, lastPointerX - cx);
                                const currAngle = Math.atan2(e.clientY - cy, e.clientX - cx);
                                let dDeg = (currAngle - prevAngle) * (180 / Math.PI);
                                if (isNaN(dDeg) || Math.abs(dDeg) < 0.05) {
                                    dDeg = (e.clientX - lastPointerX) * 0.4;
                                }
                                if (Math.abs(dDeg) > 0.05 && Math.abs(dDeg) < 30) {
                                    viewer.rotate(dDeg, 'z');
                                    viewer.render();
                                }
                            }
                        }
                        lastPointerX = e.clientX;
                        lastPointerY = e.clientY;
                        updateOrientationTripod();
                    }
                });

                container.addEventListener('pointerup', function () {
                    isDraggingPointer = false;
                    dragMode = 'orbit';
                    updateOrientationTripod();
                });
            }
        }
        return viewer;
    }

    let currentRotationPivotCoord = null;

    /**
     * Crystallographic Focal Coordinate Engine
     * Centers 3Dmol viewer camera rotation directly onto an atom coordinate (x, y, z)
     * so that mouse drag strictly orbits this atom on X, Y, and Z axes without NaN or zoom distortion.
     */
    function cancelActiveCameraGlide() {
        if (activeCameraGlideRaf !== null) {
            cancelAnimationFrame(activeCameraGlideRaf);
            activeCameraGlideRaf = null;
        }
        try {
            if (viewer && viewer.animated > 0) viewer.animated = 0;
        } catch (_) {}
    }

    /**
     * Crystallographic Smooth Focal Glide Engine (Quadratic Ease-In-Out)
     * Mirrors crystallographic go_to(): glides smoothly along a quadratic ease-in-out
     * curve while strictly preserving viewing orientation (quaternion) and
     * asymmetric slab clipping, cancelling cleanly on user input.
     */
    function centerOnCoordinate(x, y, z, animDuration = 0, targetRotZ = null, onComplete = null) {
        if (!viewer) return;
        const nx = Number(x), ny = Number(y), nz = Number(z);
        if (isNaN(nx) || isNaN(ny) || isNaN(nz)) return;

        cancelActiveCameraGlide();

        const mg = viewer.modelGroup || (typeof viewer.getModelGroup === 'function' ? viewer.getModelGroup() : null);
        const rg = viewer.rotationGroup || null;
        const slabRange = document.getElementById('studio-slab-range');
        const userSlab = slabRange ? parseInt(slabRange.value, 10) : DEFAULT_SLAB_DEPTH_A;

        const targetX = -nx, targetY = -ny, targetZ = -nz;
        const hasTargetZoom = (typeof targetRotZ === 'number' && !isNaN(targetRotZ) && rg && rg.position);

        if (!mg || !mg.position || animDuration <= 0 || typeof requestAnimationFrame !== 'function') {
            try {
                if (mg && mg.position) mg.position.set(targetX, targetY, targetZ);
                if (hasTargetZoom) {
                    rg.position.z = typeof viewer.adjustZoomToLimits === 'function'
                        ? viewer.adjustZoomToLimits(targetRotZ)
                        : targetRotZ;
                }
            } catch (_) {}
            try { applyAsymmetricSlab(userSlab); } catch (_) {}
            if (typeof viewer.render === 'function') viewer.render();
            if (typeof onComplete === 'function') {
                try { onComplete(); } catch (_) {}
            }
            return;
        }

        const startX = Number(mg.position.x || 0);
        const startY = Number(mg.position.y || 0);
        const startZ = Number(mg.position.z || 0);
        const startRotZ = (rg && rg.position) ? Number(rg.position.z || 0) : 0;
        const clampedGoalRotZ = hasTargetZoom
            ? (typeof viewer.adjustZoomToLimits === 'function' ? viewer.adjustZoomToLimits(targetRotZ) : targetRotZ)
            : startRotZ;

        const moveDist = Math.hypot(targetX - startX, targetY - startY, targetZ - startZ);
        const zoomDelta = hasTargetZoom ? Math.abs(clampedGoalRotZ - startRotZ) : 0;
        if (moveDist < 0.015 && zoomDelta < 0.05) {
            mg.position.set(targetX, targetY, targetZ);
            if (hasTargetZoom) rg.position.z = clampedGoalRotZ;
            try { applyAsymmetricSlab(userSlab); } catch (_) {}
            if (typeof viewer.render === 'function') viewer.render();
            if (typeof onComplete === 'function') {
                try { onComplete(); } catch (_) {}
            }
            return;
        }

        const durationMs = Math.max(120, Number(animDuration) || 520);
        const startTime = performance.now();

        const step = (now) => {
            if (!viewer || !mg || !mg.position) {
                activeCameraGlideRaf = null;
                return;
            }
            const t = Math.min(1, Math.max(0, (now - startTime) / durationMs));
            // Quadratic ease-in-out curve for smooth crystallographic glide
            const ease = t < 0.5 ? 2 * t * t : -2 * t * (t - 2) - 1;

            mg.position.set(
                startX + (targetX - startX) * ease,
                startY + (targetY - startY) * ease,
                startZ + (targetZ - startZ) * ease
            );
            if (hasTargetZoom && rg && rg.position) {
                rg.position.z = startRotZ + (clampedGoalRotZ - startRotZ) * ease;
            }
            try { applyAsymmetricSlab(userSlab); } catch (_) {}
            if (typeof viewer.render === 'function') viewer.render();

            if (t < 1) {
                activeCameraGlideRaf = requestAnimationFrame(step);
            } else {
                activeCameraGlideRaf = null;
                mg.position.set(targetX, targetY, targetZ);
                if (hasTargetZoom && rg && rg.position) rg.position.z = clampedGoalRotZ;
                try { applyAsymmetricSlab(userSlab); } catch (_) {}
                if (typeof viewer.render === 'function') viewer.render();
                if (typeof onComplete === 'function') {
                    try { onComplete(); } catch (_) {}
                }
            }
        };

        activeCameraGlideRaf = requestAnimationFrame(step);
    }

    /**
     * Crystallographic Rotation Pivot Engine
     * Centers 3Dmol viewer camera rotation directly onto a specific atom, residue, or carboxyl dyad.
     * When cursor dragging occurs, rotation strictly orbits this selected focal point on X, Y, and Z axes.
     */
    function setRotationPivot(x, y, z, label = 'Center', showFloating = true, animateCamera = false, targetRotZ = null, onComplete = null) {
        if (isNaN(x) || isNaN(y) || isNaN(z)) return;
        const nx = Number(x), ny = Number(y), nz = Number(z);
        currentRotationPivot = { x: nx, y: ny, z: nz, label: label || 'Center' };
        currentRotationPivotCoord = { x: nx, y: ny, z: nz };

        if (viewer) {
            try {
                centerOnCoordinate(nx, ny, nz, animateCamera ? 520 : 0, targetRotZ, onComplete);
            } catch (e) {
                console.warn('setRotationPivot center error:', e);
            }

            try {
                if (pivotMarkerShape) {
                    try { viewer.removeShape(pivotMarkerShape); } catch (e) {}
                    pivotMarkerShape = null;
                }
                pivotMarkerShape = viewer.addSphere({
                    center: { x: nx, y: ny, z: nz },
                    radius: 0.20,
                    color: '#38bdf8',
                    wireframe: true,
                    opacity: 0.85,
                    clickable: false,
                    quality: 3
                });
                setTimeout(() => {
                    if (pivotMarkerShape && viewer) {
                        try { viewer.removeShape(pivotMarkerShape); } catch (e) {}
                        pivotMarkerShape = null;
                        viewer.render();
                    }
                }, 2500);
            } catch (e) {}

            renderPivotOrbitGuide({ x: nx, y: ny, z: nz }, densityMapRadius);
            updateOrientationTripod();
        }

        const hudVal = document.getElementById('studio-rotation-pivot-val');
        if (hudVal) {
            hudVal.textContent = label || `${nx.toFixed(1)}, ${ny.toFixed(1)}, ${nz.toFixed(1)}`;
        }

        const badge = document.getElementById('studio-pivot-floating-badge');
        const badgeText = document.getElementById('studio-pivot-floating-text');
        if (badge && badgeText && showFloating) {
            const lang = currentLanguage || 'en';
            const pivotPrefix = lang === 'az' ? 'Fırlanma mərkəzi:' : (lang === 'he' ? 'ציר סיבוב:' : 'Rotation Pivot:');
            const axesLabel = lang === 'az' ? '(X, Y, Z oxları)' : (lang === 'he' ? '(צירי X, Y, Z)' : '(X, Y, Z axes)');
            badgeText.innerHTML = `${pivotPrefix} <strong style="color:var(--accent-cyan);">${escapeHtml(label || 'Atom')}</strong> <span style="opacity:0.8;font-size:10px;">${axesLabel}</span>`;
            badge.style.display = 'flex';
            badge.style.opacity = '1';
            clearTimeout(badge._hideTimer);
            badge._hideTimer = setTimeout(() => {
                badge.style.opacity = '0';
                setTimeout(() => {
                    if (badge.style.opacity === '0') badge.style.display = 'none';
                }, 250);
            }, 2800);
        }
    }

    function getPairFocalCoords(pair) {
        if (!pair) return null;
        if (pair.bestO1 && pair.bestO2) {
            return {
                x: (Number(pair.bestO1.x) + Number(pair.bestO2.x)) / 2,
                y: (Number(pair.bestO1.y) + Number(pair.bestO2.y)) / 2,
                z: (Number(pair.bestO1.z) + Number(pair.bestO2.z)) / 2
            };
        }
        const atoms1 = findAtomsForResidue(pair.chain1, pair.resi1);
        const atoms2 = findAtomsForResidue(pair.chain2, pair.resi2);
        const all = [...atoms1, ...atoms2];
        if (all.length > 0) {
            let sx = 0, sy = 0, sz = 0;
            for (let a of all) { sx += Number(a.x); sy += Number(a.y); sz += Number(a.z); }
            return { x: sx / all.length, y: sy / all.length, z: sz / all.length };
        }
        return null;
    }

    function recenterPivotOnActiveTarget() {
        if (!viewer) return;
        if (currentFocusTarget && currentFocusTarget.type === 'atom' && currentFocusTarget.atom) {
            const a = currentFocusTarget.atom;
            setRotationPivot(a.x, a.y, a.z, `${a.resn || ''}${a.resi}:${a.atom} (${a.chain || 'A'})`, true, true);
            showToast(`Rotation center locked on ${a.resn || ''}${a.resi}:${a.atom}`, 'info');
            return;
        }
        if (discoveredPairs && discoveredPairs.length && discoveredPairs[activePairIdx]) {
            const p = discoveredPairs[activePairIdx];
            const focal = getPairFocalCoords(p);
            if (focal) {
                setRotationPivot(focal.x, focal.y, focal.z, `${p.resn1 || 'ASP'}${p.resi1} · ${p.resn2 || 'GLU'}${p.resi2}`, true, true);
                showToast(`Rotation center locked on active pair ${p.resn1 || 'ASP'}${p.resi1} · ${p.resn2 || 'GLU'}${p.resi2}`, 'info');
                return;
            }
        }
        const all = viewer.selectedAtoms({}) || [];
        if (all.length > 0) {
            let sx = 0, sy = 0, sz = 0, minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity, minZ = Infinity, maxZ = -Infinity;
            for (let i = 0; i < all.length; i++) {
                const ax = Number(all[i].x || 0), ay = Number(all[i].y || 0), az = Number(all[i].z || 0);
                sx += ax; sy += ay; sz += az;
                if (ax < minX) minX = ax; if (ax > maxX) maxX = ax;
                if (ay < minY) minY = ay; if (ay > maxY) maxY = ay;
                if (az < minZ) minZ = az; if (az > maxZ) maxZ = az;
            }
            const cx = sx / all.length, cy = sy / all.length, cz = sz / all.length;
            const span = Math.max(20, Math.hypot(maxX - minX, maxY - minY, maxZ - minZ));
            const camZ = viewer.CAMERA_Z || 150;
            const tanHalf = Math.tan((Math.PI * (viewer.fov || 20)) / 360) || 0.176327;
            const targetRotZ = camZ - ((0.5 * span) / tanHalf);
            setRotationPivot(cx, cy, cz, 'Macromolecule Centroid', true, true, targetRotZ);
        } else {
            viewer.center({}, 300);
            setRotationPivot(0, 0, 0, 'Macromolecule Centroid', true, true);
        }
        showToast('Rotation center reset to macromolecule centroid', 'info');
    }


    function initStudioViewer() {
        ensureViewer();

        // Setup Drag & Drop and File Picker
        const dropzone = document.getElementById('studio-empty-dropzone');
        const fileInput = document.getElementById('studio-file-input');

        function isDensityMapFilename(name) {
            const n = String(name || '').toLowerCase();
            return n.endsWith('.ccp4') || n.endsWith('.map') || n.endsWith('.mrc') ||
                   n.endsWith('.dsn6') || n.endsWith('.mtz') || n.endsWith('.gz');
        }

        function handleFileObject(file) {
            if (!file) return;
            if (isDensityMapFilename(file.name)) {
                showToast(`Reading electron density map ${file.name}...`, 'info');
                const reader = new FileReader();
                reader.onload = function (evt) {
                    loadCustomMapArrayBuffer(evt.target.result, file.name);
                };
                reader.onerror = function () {
                    showToast(`Failed to read map file ${file.name}`, 'error');
                };
                reader.readAsArrayBuffer(file);
                return;
            }

            const reader = new FileReader();
            const fname = file.name.toUpperCase();
            const isGro = fname.endsWith('.GRO');
            const fmt = fname.endsWith('.CIF') || fname.endsWith('.MMCIF') ? 'cif' : 'pdb';
            const code = file.name.split('.')[0].toUpperCase();

            showToast(`Reading ${file.name}...`, 'info');
            reader.onload = function (evt) {
                let data = evt.target.result;
                if (isGro) {
                    data = convertGroToPdb(data);
                    showToast(`Loaded GROMACS structure: ${file.name}`, 'success');
                }
                loadRawStructureData(code, data, isGro ? 'pdb' : fmt);
            };
            reader.onerror = function () {
                showToast(`Failed to read file ${file.name}`, 'error');
            };
            reader.readAsText(file);
        }

        if (dropzone && fileInput) {
            dropzone.addEventListener('click', () => {
                fileInput.click();
            });
            fileInput.addEventListener('change', (e) => {
                if (e.target.files && e.target.files[0]) {
                    handleFileObject(e.target.files[0]);
                }
            });
        }

        // Global and Dropzone drag & drop events
        ['dragenter', 'dragover'].forEach(evtName => {
            window.addEventListener(evtName, (e) => {
                e.preventDefault();
                e.stopPropagation();
                if (dropzone) dropzone.classList.add('drag-active');
            });
        });

        ['dragleave', 'dragend'].forEach(evtName => {
            window.addEventListener(evtName, (e) => {
                e.preventDefault();
                e.stopPropagation();
                if (dropzone) dropzone.classList.remove('drag-active');
            });
        });

        window.addEventListener('drop', (e) => {
            e.preventDefault();
            e.stopPropagation();
            if (dropzone) dropzone.classList.remove('drag-active');
            if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0]) {
                handleFileObject(e.dataTransfer.files[0]);
            }
        });
    }

    function hideEmptyState() {
        const emptyState = document.getElementById('studio-empty-state');
        if (emptyState) {
            emptyState.style.display = 'none';
        }
        const btnClear = document.getElementById('btn-studio-clear');
        if (btnClear) {
            btnClear.style.display = 'inline-flex';
        }
        if (viewer) {
            try { viewer.resize(); } catch (e) {}
        }
    }

    // Universal High-Performance In-Memory Structure & Density Cache
    // Caches raw mmCIF/PDB and density maps to eliminate repeat downloads and prevent thread freeze
    const activeStructureCache = new Map();

    /**
     * Purges all lingering macromolecular telemetry, inspection badges, PES curves,
     * atom audits, and module cards from the right sidebar. Ensures that when switching
     * or closing molecules, no stale data or lingering badges bleed across structures.
     */
    function purgeMacromolecularTelemetryAndPanels() {
        experimentalDensityMissingForPdb = false;
        currentExperimentalMethod = '';
        currentEnsembleRawText = null;
        currentEnsembleModelIds = [];
        currentActiveModelId = '1';
        const modelSelReset = document.getElementById('crystal-sel-model');
        if (modelSelReset) {
            modelSelReset.style.display = 'none';
            modelSelReset.textContent = '';
        }
        // 1. Live Geometric Signatures
        const geomBadge = document.getElementById('studio-geom-badge');
        if (geomBadge) {
            geomBadge.textContent = 'Auto Standby';
            geomBadge.style.cssText = 'background: rgba(148, 163, 184, 0.12); color: #94a3b8; border-color: rgba(148, 163, 184, 0.25);';
        }
        safeSet('geom-val-dist', '-- Å');
        safeSet('geom-sub-dist', 'LBHB ≤ 2.55 Å');
        safeSet('geom-val-theta1', '-- °');
        safeSet('geom-val-theta2', '-- °');
        safeSet('geom-val-dihedral', '-- °');
        safeSet('geom-val-chi-res1', 'Res1: --');
        safeSet('geom-val-chi-res2', 'Res2: --');

        // 2. Density & Model Validation
        const valBadge = document.getElementById('studio-val-status-badge');
        if (valBadge) {
            valBadge.textContent = 'Standby';
            valBadge.style.cssText = 'background: rgba(148, 163, 184, 0.12); color: #94a3b8; border-color: rgba(148, 163, 184, 0.25);';
        }
        safeSet('val-res1-density', '-- σ');
        safeSet('val-res2-density', '-- σ');
        safeSet('val-res1-diff-sub', 'Fo-Fc: -- σ');
        safeSet('val-res2-diff-sub', 'Fo-Fc: -- σ');
        const verdictTitle = document.getElementById('val-verdict-title');
        if (verdictTitle) {
            verdictTitle.textContent = 'Experimental Density Validation';
            verdictTitle.style.color = 'var(--text-main)';
        }
        const verdictDesc = document.getElementById('val-verdict-desc');
        if (verdictDesc) {
            verdictDesc.textContent = 'Select a carboxyl pair to inspect experimental 2Fo-Fc electron density and difference map validation.';
        }
        const verdictIcon = document.getElementById('val-verdict-icon');
        if (verdictIcon) {
            verdictIcon.className = 'fa-solid fa-circle-info';
            verdictIcon.style.color = '#94a3b8';
        }
        const verdictCard = document.getElementById('val-model-verdict-card');
        if (verdictCard) verdictCard.style.borderLeftColor = 'transparent';

        // 3. Carbox Atom Auditor
        const auditBadge = document.getElementById('studio-atom-audit-badge');
        if (auditBadge) {
            auditBadge.style.display = 'none';
            auditBadge.textContent = 'Normal';
            auditBadge.className = 'badge';
            auditBadge.style.cssText = 'display:none; font-size: 10px; padding: 2px 8px; border-radius: 6px; font-weight: 700;';
        }
        safeSet('studio-atom-audit-target', t('lbl_pick_audit'));
        safeSet('studio-atom-audit-sub', 'Detects short carboxyl contacts, LBHBs, clashes & B-factor outliers via Carbox Engine.');
        const btnAuditCarbox = document.getElementById('btn-audit-atom-carbox');
        if (btnAuditCarbox) btnAuditCarbox.style.display = 'none';
        const auditDetails = document.getElementById('studio-atom-audit-details');
        if (auditDetails) auditDetails.style.display = 'none';
        const auditFlags = document.getElementById('studio-atom-audit-flags');
        if (auditFlags) auditFlags.innerHTML = '';
        const auditRec = document.getElementById('studio-atom-audit-rec');
        if (auditRec) auditRec.textContent = '';
        const auditRestraintBox = document.getElementById('studio-atom-audit-restraint-box');
        if (auditRestraintBox) auditRestraintBox.style.display = 'none';
        const auditRestraintText = document.getElementById('studio-atom-audit-restraint-text');
        if (auditRestraintText) auditRestraintText.textContent = '';
        lastAuditedAtomResult = null;

        // 4. Protonation Simulation & Validation (PES)
        const protonBadge = document.getElementById('studio-proton-regime-badge');
        if (protonBadge) {
            protonBadge.textContent = 'LBHB / PES';
            protonBadge.style.cssText = 'font-size: 10px; padding: 2px 8px; border-radius: 6px; font-weight: 700; background: rgba(56, 189, 248, 0.15); color: #38bdf8; border: 1px solid rgba(56, 189, 248, 0.3);';
        }
        safeSet('val-sim-barrier', '-- kcal/mol');
        safeSet('val-sim-zpe', 'ZPE: -- kcal/mol');
        const simVerdict = document.getElementById('val-sim-verdict');
        if (simVerdict) {
            simVerdict.textContent = 'STANDBY';
            simVerdict.style.color = '#94a3b8';
        }
        safeSet('val-sim-pka', 'pKa Shift: --');
        const pesCanvas = document.getElementById('canvas-proton-pes');
        if (pesCanvas) {
            try {
                const ctx = pesCanvas.getContext('2d');
                if (ctx) ctx.clearRect(0, 0, pesCanvas.width, pesCanvas.height);
            } catch (_) {}
        }
        safeSet('sim-diagnostic-text', 'Click "Run Simulation" or "Swap Mouths" to simulate forward/reverse proton exchange trajectory.');
        if (_protonSimMod) _protonSimMod.reset();

        // 5. Metal Coordination & Coloring
        const metalBadge = document.getElementById('studio-metal-count-badge');
        if (metalBadge) {
            metalBadge.textContent = 'Metals';
            metalBadge.style.cssText = 'font-size: 10px; padding: 2px 8px; border-radius: 6px; font-weight: 700; background: rgba(168, 85, 247, 0.15); color: #c084fc; border: 1px solid rgba(168, 85, 247, 0.3);';
        }
        const metalSitesContainer = document.getElementById('metal-sites-container');
        if (metalSitesContainer) {
            metalSitesContainer.innerHTML = `<span data-i18n="metal_empty_hint" style="font-size: 10px; color: #64748b;">${escapeHtml(t('metal_empty_hint'))}</span>`;
        }
        const metalDetailBox = document.getElementById('metal-site-detail-box');
        if (metalDetailBox) metalDetailBox.style.display = 'none';
        const metalDetailLigands = document.getElementById('metal-detail-ligands');
        if (metalDetailLigands) metalDetailLigands.innerHTML = '';
        const metalGeomBox = document.getElementById('metal-geometry-telemetry-box');
        if (metalGeomBox) metalGeomBox.style.display = 'none';
        if (_metalMod) _metalMod.reset();
        const btnGeom = document.getElementById('btn-color-metals-elem');
        if (btnGeom) btnGeom.classList.remove('active');
        if (typeof clearMetalVisualShapes === 'function') clearMetalVisualShapes();

        // 6. Measurements
        activeMeasurements = [];
        pendingPickShapes = [];
        pickedAtoms = [];
        measureMode = 'dist';
        isMeasurementModeActive = false;
        document.querySelectorAll('.measure-tab').forEach(t => t.classList.remove('active'));
        updateMeasureHint();
        renderMeasurementsTable();
        const activeMeasuresList = document.getElementById('studio-active-measurements-list');
        if (activeMeasuresList) activeMeasuresList.innerHTML = '';
        if (viewer) {
            try {
                if (typeof viewer.removeAllShapes === 'function') viewer.removeAllShapes();
                if (typeof viewer.removeAllLabels === 'function') viewer.removeAllLabels();
            } catch (_) {}
        }

        // 7. Unit Cell & Symmetry + Crystallographic Telemetry State
        const spaceGroupBadge = document.getElementById('studio-spacegroup-badge');
        if (spaceGroupBadge) spaceGroupBadge.textContent = 'P 1';
        safeSet('studio-cell-lengths', '-- Å');
        safeSet('studio-cell-angles', '-- °');
        unitCellParams = null;
        activeDiffractionTelemetry = null;
        crystallographicMapMeta[1] = null;
        crystallographicMapMeta[2] = null;
        if (contourSettleTimers[1]) { clearTimeout(contourSettleTimers[1]); contourSettleTimers[1] = null; }
        if (contourSettleTimers[2]) { clearTimeout(contourSettleTimers[2]); contourSettleTimers[2] = null; }
        if (typeof updateTelemetryRibbon === 'function') updateTelemetryRibbon();

        // 8. Microenvironment & pKa
        safeSet('studio-stat-pka', '--');
        safeSet('studio-stat-dielectric', '--');

        // 9. Database Cross-References
        const dbBadge = document.getElementById('studio-db-badge');
        if (dbBadge) {
            dbBadge.textContent = 'Standby';
            dbBadge.style.cssText = 'background: rgba(148, 163, 184, 0.12); color: #94a3b8; border-color: rgba(148, 163, 184, 0.25);';
        }
        const dbGrid = document.getElementById('studio-db-registry-grid');
        if (dbGrid) {
            dbGrid.innerHTML = `<div style="font-size: 11px; color: var(--text-muted); padding: 8px 0;">${escapeHtml(t('db_none'))}</div>`;
        }

        // 10. Refinement & Restraints
        const refBlock = document.getElementById('studio-refinement-block');
        if (refBlock) refBlock.textContent = '# No active structure loaded.\n# Select or fetch a structure to generate Servalcat/REFMAC5 restraints.';

        // 11. Overlays & HUD Telemetry
        safeSet('studio-overlay-occupancy', '--');
        const occEl = document.getElementById('studio-overlay-occupancy');
        if (occEl) occEl.style.color = '#38bdf8';
        safeSet('studio-overlay-dist', '--');
        safeSet('studio-overlay-verdict', t('ready_for_input'));
        safeSet('studio-overlay-water', '--');

        // 12. Solvents & Topbar Selectors
        const crystalSelMetals = document.getElementById('crystal-sel-metals');
        if (crystalSelMetals) crystalSelMetals.innerHTML = `<option value="">${escapeHtml(t('ct_metals'))} (0)</option>`;
        const crystalSelLigands = document.getElementById('crystal-sel-ligands');
        if (crystalSelLigands) crystalSelLigands.innerHTML = `<option value="">${escapeHtml(t('ct_ligands'))} (0)</option>`;
        const crystalSelNonstd = document.getElementById('crystal-sel-nonstd');
        if (crystalSelNonstd) crystalSelNonstd.innerHTML = `<option value="">${escapeHtml(t('ct_nonstd'))} (0)</option>`;
        const crystalSelPairs = document.getElementById('crystal-sel-pairs');
        if (crystalSelPairs) crystalSelPairs.innerHTML = `<option value="">${escapeHtml(t('ct_pairs'))} (0)</option>`;
        const crystalSelSites = document.getElementById('crystal-sel-sites');
        if (crystalSelSites) crystalSelSites.innerHTML = `<option value="">${escapeHtml(t('ct_sites'))} (0)</option>`;
        const crystalSelLinks = document.getElementById('crystal-sel-links');
        if (crystalSelLinks) crystalSelLinks.innerHTML = `<option value="">${escapeHtml(t('ct_links'))} (0)</option>`;
        const crystalSelBlobs = document.getElementById('crystal-sel-blobs');
        if (crystalSelBlobs) {
            crystalSelBlobs.innerHTML = `<option value="">${escapeHtml(t('ct_blobs'))}</option>`;
            crystalSelBlobs.classList.remove('active-blobs');
        }
        discoveredLinks = [];
        discoveredBlobs = [];
        showBlobMarkers = false;
        blobMarkerShapes = [];
        safeSet('crystal-topbar-pdb', '--');
        safeSet('crystal-topbar-sg', '--');

        // 13. Pair list reset
        const pairContainer = document.getElementById('studio-pair-list');
        if (pairContainer) {
            pairContainer.innerHTML = `<div style="color: var(--text-muted); font-size:12px; padding:12px 0; text-align: center;">${escapeHtml(t('pair_empty_init'))}</div>`;
        }
    }

    function showEmptyState() {
        const emptyState = document.getElementById('studio-empty-state');
        if (emptyState) {
            emptyState.style.display = 'flex';
        }
        const btnClear = document.getElementById('btn-studio-clear');
        if (btnClear) {
            btnClear.style.display = 'none';
        }

        currentPdbId = '';
        currentModelData = null;
        discoveredPairs = [];
        activePairIdx = -1;

        // Execute complete purge of previous macromolecular data and badges
        purgeMacromolecularTelemetryAndPanels();

        const pdbInput = document.getElementById('studio-pdb-input');
        if (pdbInput) pdbInput.value = '';
        const emptyPdbInput = document.getElementById('studio-empty-pdb-input');
        if (emptyPdbInput) {
            emptyPdbInput.value = '';
            setTimeout(() => { try { emptyPdbInput.focus(); } catch (e) {} }, 80);
        }

        activeDensityBuffer2FoFc = null;
        activeDensityBufferFoFc = null;
        activeDensityVolData2FoFc = null;
        activeDensityVolDataFoFc = null;
        clearDensityMeshes();
        is2FoFcActive = false;
        isFoFcPosActive = false;
        isFoFcNegActive = false;
        const btn2F = document.getElementById('btn-studio-2fofc');
        if (btn2F) btn2F.classList.remove('active');
        const btnFP = document.getElementById('btn-studio-fofc-pos');
        if (btnFP) btnFP.classList.remove('active');
        const btnFN = document.getElementById('btn-studio-fofc-neg');
        if (btnFN) btnFN.classList.remove('active');
        updateDensityStatusText();

        if (viewer) {
            try {
                viewer.clear();
                viewer.render();
            } catch (e) {}
        }
    }

    // ─── Native Crystallographic Telemetry Parser & Enricher ─────────────────────
    // 3Dmol.js does not parse occupancy or B-factors from mmCIF and skips occupancy
    // columns from PDB files, leaving atom.occupancy and atom.occ undefined.
    // This engine parses authentic experimental crystallographic telemetry directly
    // from raw structure text and binds exact occupancy, B-factor, and altLoc to
    // every atom in the 3D scene with 100% precision.
    function enrichAtomsWithCrystallographicTelemetry(rawText, format) {
        if (!viewer || !rawText) return;
        const viewerAtoms = viewer.selectedAtoms({}) || [];
        if (!viewerAtoms.length) return;

        const isCif = (format === 'cif' || format === 'mcif' || format === 'mmcif') || rawText.startsWith('data_') || rawText.includes('_atom_site.');
        const recordsByRes = new Map();

        if (!isCif) {
            // High-precision PDB Column-Based Crystallographic Telemetry Parser
            const lines = rawText.split(/\r?\n/);
            for (let i = 0; i < lines.length; i++) {
                const line = lines[i];
                if (!line.startsWith('ATOM  ') && !line.startsWith('HETATM')) continue;
                const chain = (line.substring(21, 22).trim() || 'A');
                const resi = parseInt(line.substring(22, 26).trim(), 10);
                const atom = line.substring(12, 16).trim().toUpperCase();
                const altLoc = line.substring(16, 17).trim();
                const x = parseFloat(line.substring(30, 38));
                const y = parseFloat(line.substring(38, 46));
                const z = parseFloat(line.substring(46, 54));
                const occVal = parseFloat(line.substring(54, 60));
                const bVal = parseFloat(line.substring(60, 66));
                const occ = !isNaN(occVal) ? occVal : 1.0;
                const b = !isNaN(bVal) ? bVal : undefined;

                const key = chain + '_' + resi + '_' + atom;
                if (!recordsByRes.has(key)) recordsByRes.set(key, []);
                recordsByRes.get(key).push({ altLoc, occ, b, x, y, z });
            }
        } else {
            // High-precision mmCIF Crystallographic Loop Parser
            const lines = rawText.split(/\r?\n/);
            let inAtomSite = false;
            let headers = [];
            for (let i = 0; i < lines.length; i++) {
                const line = lines[i].trim();
                if (line.startsWith('loop_')) {
                    inAtomSite = false;
                    headers = [];
                    continue;
                }
                if (line.startsWith('_atom_site.')) {
                    inAtomSite = true;
                    headers.push(line);
                    continue;
                }
                if (inAtomSite) {
                    if (line.startsWith('_') || line.startsWith('#') || line.startsWith('loop_') || line.length === 0) {
                        if (line.startsWith('#') || line.length === 0) continue;
                        inAtomSite = false;
                        headers = [];
                        continue;
                    }
                    const tokens = line.match(/(?:[^\s\"']+|\"[^\"]*\"|'[^']*')+/g);
                    if (!tokens || tokens.length < headers.length) continue;
                    
                    let chain = 'A', resi = 0, atom = '', altLoc = '', occ = 1.0, b = undefined, x = 0, y = 0, z = 0;
                    for (let h = 0; h < headers.length; h++) {
                        const tag = headers[h];
                        const val = tokens[h];
                        if (tag === '_atom_site.auth_asym_id' || tag === '_atom_site.label_asym_id') {
                            if (chain === 'A' && val && val !== '.') chain = val.trim();
                        } else if (tag === '_atom_site.auth_seq_id' || tag === '_atom_site.label_seq_id') {
                            if (resi === 0 && val) resi = parseInt(val.trim(), 10);
                        } else if (tag === '_atom_site.auth_atom_id' || tag === '_atom_site.label_atom_id') {
                            if (!atom && val) atom = val.trim().replace(/[\"']/g, '').toUpperCase();
                        } else if (tag === '_atom_site.label_alt_id') {
                            if (val && val !== '.' && val !== '?') altLoc = val.trim();
                        } else if (tag === '_atom_site.occupancy') {
                            const parsedOcc = parseFloat(val);
                            if (!isNaN(parsedOcc)) occ = parsedOcc;
                        } else if (tag === '_atom_site.B_iso_or_equiv') {
                            const parsedB = parseFloat(val);
                            if (!isNaN(parsedB)) b = parsedB;
                        } else if (tag === '_atom_site.Cartn_x') {
                            x = parseFloat(val);
                        } else if (tag === '_atom_site.Cartn_y') {
                            y = parseFloat(val);
                        } else if (tag === '_atom_site.Cartn_z') {
                            z = parseFloat(val);
                        }
                    }
                    const key = chain + '_' + resi + '_' + atom;
                    if (!recordsByRes.has(key)) recordsByRes.set(key, []);
                    recordsByRes.get(key).push({ altLoc, occ, b, x, y, z });
                }
            }
        }

        // Enrich every 3Dmol atom with exact crystallographic occupancy and thermal factor
        for (let a of viewerAtoms) {
            const chain = (a.chain || 'A').trim();
            const resi = a.resi;
            const atom = (a.atom || '').trim().toUpperCase();
            const key = chain + '_' + resi + '_' + atom;
            const records = recordsByRes.get(key);
            if (!records || !records.length) {
                if (typeof a.occupancy !== 'number') a.occupancy = 1.0;
                if (typeof a.occ !== 'number') a.occ = 1.0;
                continue;
            }

            let rec = null;
            if (records.length === 1) {
                rec = records[0];
            } else {
                if (a.altLoc) {
                    rec = records.find(r => r.altLoc === a.altLoc);
                }
                if (!rec && typeof a.x === 'number') {
                    let bestDistSq = 999999;
                    for (let r of records) {
                        const dx = a.x - r.x, dy = a.y - r.y, dz = a.z - r.z;
                        const dSq = dx*dx + dy*dy + dz*dz;
                        if (dSq < bestDistSq) {
                            bestDistSq = dSq;
                            rec = r;
                        }
                    }
                }
                if (!rec) rec = records[0];
            }

            if (rec) {
                a.occupancy = rec.occ;
                a.occ = rec.occ;
                if (rec.b !== undefined && (a.b === undefined || isNaN(a.b))) a.b = rec.b;
                if (rec.altLoc && !a.altLoc) a.altLoc = rec.altLoc;
            }
        }
    }

    /**
     * Detects the experimental structure determination method (X-RAY, SOLUTION NMR,
     * ELECTRON MICROSCOPY, NEUTRON, ALPHAFOLD) directly from PDB or mmCIF headers.
     */
    function detectExperimentalMethod(rawText, format) {
        if (!rawText || typeof rawText !== 'string') return '';
        const head = rawText.slice(0, 60000);
        if (format === 'pdb' || head.startsWith('HEADER') || /\nEXPDTA\s+/.test(head)) {
            const m = head.match(/^EXPDTA\s+(.+)$/m);
            if (m && m[1]) return m[1].trim().toUpperCase();
        }
        const cifExptl = head.match(/_exptl\.method\s+(?:'([^']+)'|"([^"]+)"|(\S+))/i);
        if (cifExptl) {
            return (cifExptl[1] || cifExptl[2] || cifExptl[3] || '').trim().toUpperCase();
        }
        if (/_ma_model_list\./.test(head) || /AlphaFold/i.test(head.slice(0, 4000))) {
            return 'ALPHAFOLD PREDICTED';
        }
        return '';
    }

    /**
     * Extracts a single conformer model (default: representative Model 1) from multi-model
     * NMR ensembles or MD trajectory PDB/mmCIF files so 3Dmol.js renders one clean conformer
     * and geometric scanners never measure phantom cross-model steric clashes across models.
     */
    function extractSingleModelFromStructure(rawText, format, requestedModelId = null) {
        if (!rawText || typeof rawText !== 'string') {
            return { text: rawText, modelIds: ['1'], activeModelId: '1', isMultiModel: false };
        }
        const fmt = String(format || '').toLowerCase();
        const isCif = fmt === 'cif' || (!fmt && (rawText.trimStart().startsWith('data_') || rawText.includes('_atom_site.')));

        if (!isCif) {
            // PDB multi-model format: MODEL <n> ... ENDMDL
            const modelRegex = /^MODEL\s+(\S+)/gm;
            const foundIds = [];
            let m;
            while ((m = modelRegex.exec(rawText)) !== null) {
                foundIds.push(String(m[1]).trim());
            }
            if (foundIds.length <= 1) {
                return { text: rawText, modelIds: foundIds.length ? foundIds : ['1'], activeModelId: foundIds[0] || '1', isMultiModel: false };
            }
            const targetId = (requestedModelId && foundIds.includes(String(requestedModelId)))
                ? String(requestedModelId)
                : foundIds[0];

            const lines = rawText.split(/\r?\n/);
            const out = [];
            let seenFirstModel = false;
            let inTargetModel = false;
            let insideAnyModel = false;

            for (let i = 0; i < lines.length; i++) {
                const line = lines[i];
                if (/^MODEL\s+/.test(line)) {
                    seenFirstModel = true;
                    insideAnyModel = true;
                    const idMatch = line.match(/^MODEL\s+(\S+)/);
                    const thisId = idMatch ? idMatch[1].trim() : '';
                    inTargetModel = (thisId === targetId);
                    if (inTargetModel) out.push(line);
                    continue;
                }
                if (/^ENDMDL\b/.test(line)) {
                    if (inTargetModel) out.push(line);
                    inTargetModel = false;
                    insideAnyModel = false;
                    continue;
                }
                if (!seenFirstModel) {
                    out.push(line);
                } else if (inTargetModel) {
                    out.push(line);
                } else if (!insideAnyModel && /^(CONECT|MASTER|END\b|REMARK)/.test(line)) {
                    out.push(line);
                }
            }
            return { text: out.join('\n'), modelIds: foundIds, activeModelId: targetId, isMultiModel: true };
        }

        // mmCIF multi-model format: filter `_atom_site.` loop rows by `_atom_site.pdbx_PDB_model_num`
        if (!rawText.includes('_atom_site.pdbx_PDB_model_num')) {
            return { text: rawText, modelIds: ['1'], activeModelId: '1', isMultiModel: false };
        }

        const lines = rawText.split(/\r?\n/);
        let loopStart = -1;
        let dataStart = -1;
        let dataEnd = lines.length;
        let modelColIdx = -1;
        let colCount = 0;

        for (let i = 0; i < lines.length; i++) {
            const t = lines[i].trim();
            if (t === 'loop_') {
                let j = i + 1;
                const cols = [];
                while (j < lines.length && lines[j].trim().startsWith('_atom_site.')) {
                    cols.push(lines[j].trim());
                    j++;
                }
                if (cols.length > 0) {
                    loopStart = i;
                    dataStart = j;
                    colCount = cols.length;
                    modelColIdx = cols.indexOf('_atom_site.pdbx_PDB_model_num');
                    break;
                }
            }
        }

        if (loopStart < 0 || modelColIdx < 0) {
            return { text: rawText, modelIds: ['1'], activeModelId: '1', isMultiModel: false };
        }

        function getCifRowModelNum(rowLine, colIdx, totalCols) {
            const trimmed = rowLine.trim();
            if (!trimmed) return null;
            // Fast path when pdbx_PDB_model_num is the final column (standard RCSB/PDBe mmCIF layout)
            if (colIdx === totalCols - 1 && !trimmed.endsWith("'") && !trimmed.endsWith('"')) {
                const lastSpace = trimmed.lastIndexOf(' ');
                if (lastSpace > 0) return trimmed.slice(lastSpace + 1);
            }
            // General quote-aware mmCIF tokenizer
            const toks = [];
            let idx = 0;
            const len = trimmed.length;
            while (idx < len && toks.length <= colIdx) {
                while (idx < len && (trimmed[idx] === ' ' || trimmed[idx] === '\t')) idx++;
                if (idx >= len) break;
                const ch = trimmed[idx];
                if (ch === "'" || ch === '"') {
                    const q = ch;
                    let end = idx + 1;
                    while (end < len) {
                        if (trimmed[end] === q && (end + 1 >= len || trimmed[end + 1] === ' ' || trimmed[end + 1] === '\t')) break;
                        end++;
                    }
                    toks.push(trimmed.slice(idx + 1, end));
                    idx = end + 1;
                } else {
                    let end = idx;
                    while (end < len && trimmed[end] !== ' ' && trimmed[end] !== '\t') end++;
                    toks.push(trimmed.slice(idx, end));
                    idx = end;
                }
            }
            return toks[colIdx] || null;
        }

        const modelSet = new Set();
        const modelIds = [];
        for (let i = dataStart; i < lines.length; i++) {
            const t = lines[i].trim();
            if (!t) continue;
            if (t === '#' || t === 'loop_' || t.startsWith('_') || t.startsWith('data_') || t.startsWith('save_')) {
                dataEnd = i;
                break;
            }
            if (t.startsWith('ATOM') || t.startsWith('HETATM')) {
                const mNum = getCifRowModelNum(lines[i], modelColIdx, colCount);
                if (mNum && !modelSet.has(mNum)) {
                    modelSet.add(mNum);
                    modelIds.push(mNum);
                }
            }
        }

        if (modelIds.length <= 1) {
            return { text: rawText, modelIds: modelIds.length ? modelIds : ['1'], activeModelId: modelIds[0] || '1', isMultiModel: false };
        }

        const targetId = (requestedModelId && modelSet.has(String(requestedModelId)))
            ? String(requestedModelId)
            : modelIds[0];

        const filtered = lines.slice(0, dataStart);
        for (let i = dataStart; i < dataEnd; i++) {
            const t = lines[i].trim();
            if (t.startsWith('ATOM') || t.startsWith('HETATM')) {
                const mNum = getCifRowModelNum(lines[i], modelColIdx, colCount);
                if (mNum === targetId) filtered.push(lines[i]);
            }
        }
        for (let i = dataEnd; i < lines.length; i++) {
            filtered.push(lines[i]);
        }

        return { text: filtered.join('\n'), modelIds, activeModelId: targetId, isMultiModel: true };
    }

    function updateEnsembleModelSelectorUI(modelIds, activeModelId) {
        const sel = document.getElementById('crystal-sel-model');
        if (!sel) return;
        if (!Array.isArray(modelIds) || modelIds.length <= 1) {
            sel.style.display = 'none';
            sel.textContent = '';
            return;
        }
        sel.textContent = '';
        modelIds.forEach((mId, idx) => {
            const opt = document.createElement('option');
            opt.value = String(mId);
            opt.textContent = `${t('ct_model')} ${mId}/${modelIds.length}${idx === 0 ? t('ct_rep_tag') : ''}`;
            if (String(mId) === String(activeModelId)) opt.selected = true;
            sel.appendChild(opt);
        });
        sel.style.display = 'inline-block';
    }

    /**
     * Assigns standard crystallographic covalent double-bond orders (bondOrder = 2)
     * across peptide carbonyls (C=O), carboxylates (ASP CG=OD1, GLU CD=OE1),
     * amides (ASN/GLN), guanidinium (ARG), aromatic rings (PHE/TYR/HIS/TRP),
     * and nucleobases so 3Dmol natively renders crisp parallel twin double bonds.
     */
    const DOUBLE_BOND_PAIRS_BY_RESN = {
        '*':   [['C', 'O'], ['C', 'OXT']],
        'ASP': [['CG', 'OD1']],
        'ASH': [['CG', 'OD1']],
        'GLU': [['CD', 'OE1']],
        'GLH': [['CD', 'OE1']],
        'ASN': [['CG', 'OD1']],
        'GLN': [['CD', 'OE1']],
        'ARG': [['CZ', 'NH1']],
        'PHE': [['CG', 'CD1'], ['CE1', 'CZ'], ['CD2', 'CE2']],
        'TYR': [['CG', 'CD1'], ['CE1', 'CZ'], ['CD2', 'CE2']],
        'HIS': [['CG', 'CD2'], ['CE1', 'ND1']],
        'HID': [['CG', 'CD2'], ['CE1', 'ND1']],
        'HIE': [['CG', 'CD2'], ['CE1', 'ND1']],
        'HIP': [['CG', 'CD2'], ['CE1', 'ND1']],
        'TRP': [['CG', 'CD1'], ['CD2', 'CE2'], ['CE3', 'CZ3'], ['CZ2', 'CH2']],
        'A':   [['C2', 'N3'], ['C4', 'C5'], ['C6', 'N1'], ['C8', 'N7']],
        'DA':  [['C2', 'N3'], ['C4', 'C5'], ['C6', 'N1'], ['C8', 'N7']],
        'G':   [['C6', 'O6'], ['C2', 'N3'], ['C4', 'C5'], ['C8', 'N7']],
        'DG':  [['C6', 'O6'], ['C2', 'N3'], ['C4', 'C5'], ['C8', 'N7']],
        'C':   [['C2', 'O2'], ['C4', 'N3'], ['C5', 'C6']],
        'DC':  [['C2', 'O2'], ['C4', 'N3'], ['C5', 'C6']],
        'U':   [['C2', 'O2'], ['C4', 'O4'], ['C5', 'C6']],
        'T':   [['C2', 'O2'], ['C4', 'O4'], ['C5', 'C6']],
        'DT':  [['C2', 'O2'], ['C4', 'O4'], ['C5', 'C6']]
    };

    function assignCrystallographicBondOrders(targetViewer) {
        if (!targetViewer) return;
        try {
            const atoms = targetViewer.selectedAtoms({}) || [];
            if (!atoms.length) return;
            const byIndex = new Map();
            const byResidue = new Map();
            for (let i = 0; i < atoms.length; i++) {
                const a = atoms[i];
                if (!a) continue;
                byIndex.set(a.index, a);
                if (!a.bonds || !a.bonds.length) continue;
                // Keep explicit bond orders ONLY on non-water heterogens (ligands/cofactors);
                // standard polymer residues use single crystallographic cylinders for uncluttered density views.
                const resn = String(a.resn || '').trim().toUpperCase();
                if (!a.hetflag || WATER_RESNAMES.includes(resn)) continue;
                const key = `${a.chain || ''}_${a.resi}_${a.icode || ''}_${a.resn || ''}`;
                let bucket = byResidue.get(key);
                if (!bucket) {
                    bucket = [];
                    byResidue.set(key, bucket);
                }
                bucket.push(a);
            }
            for (const resAtoms of byResidue.values()) {
                const resn = String(resAtoms[0].resn || '').trim().toUpperCase();
                const specific = DOUBLE_BOND_PAIRS_BY_RESN[resn];
                const rules = specific ? DOUBLE_BOND_PAIRS_BY_RESN['*'].concat(specific) : DOUBLE_BOND_PAIRS_BY_RESN['*'];
                const byName = new Map();
                for (let i = 0; i < resAtoms.length; i++) {
                    const nm = String(resAtoms[i].atom || '').trim().toUpperCase();
                    if (nm && !byName.has(nm)) byName.set(nm, resAtoms[i]);
                }
                for (let r = 0; r < rules.length; r++) {
                    const a1 = byName.get(rules[r][0]);
                    const a2 = byName.get(rules[r][1]);
                    if (!a1 || !a2 || !a1.bonds || !a2.bonds) continue;
                    const idx1 = a1.bonds.indexOf(a2.index);
                    const idx2 = a2.bonds.indexOf(a1.index);
                    if (idx1 !== -1 && idx2 !== -1) {
                        if (a1.bondOrder && a1.bondOrder[idx1] <= 1) a1.bondOrder[idx1] = 2;
                        if (a2.bondOrder && a2.bondOrder[idx2] <= 1) a2.bondOrder[idx2] = 2;
                    }
                }
            }
            // Render metal-coordination bonds at sleek half-width on BOTH metal and donor halves
            const METAL_SET = new Set(['ZN', 'MG', 'CA', 'FE', 'MN', 'CU', 'NI', 'CO', 'CD', 'HG', 'NA', 'K', 'PB', 'AU', 'PT', 'SR', 'BA']);
            for (let i = 0; i < atoms.length; i++) {
                const m = atoms[i];
                if (!m || !m.bonds || !m.bonds.length) continue;
                const el = String(m.elem || m.atom || '').trim().toUpperCase();
                const rn = String(m.resn || '').trim().toUpperCase();
                if (!METAL_SET.has(el) && !METAL_SET.has(rn)) continue;
                if (!m.bondStyles) m.bondStyles = [];
                for (let j = 0; j < m.bonds.length; j++) {
                    const partner = byIndex.get(m.bonds[j]);
                    if (!partner) continue;
                    m.bondStyles[j] = { radius: 0.041, singleBond: true };
                    if (partner.bonds) {
                        const rev = partner.bonds.indexOf(m.index);
                        if (rev !== -1) {
                            if (!partner.bondStyles) partner.bondStyles = [];
                            partner.bondStyles[rev] = { radius: 0.041, singleBond: true };
                        }
                    }
                }
            }
        } catch (_) {}
    }

    function addSingleConformerToViewer(rawText, format, requestedModelId = null) {
        currentExperimentalMethod = detectExperimentalMethod(rawText, format);
        const extracted = extractSingleModelFromStructure(rawText, format, requestedModelId);
        currentEnsembleRawText = rawText;
        currentEnsembleFormat = format;
        currentEnsembleModelIds = extracted.modelIds;
        currentActiveModelId = extracted.activeModelId;
        updateEnsembleModelSelectorUI(extracted.modelIds, extracted.activeModelId);
        viewer.addModel(extracted.text, format);
        assignCrystallographicBondOrders(viewer);
        return extracted;
    }

    function switchActiveEnsembleModel(targetModelId) {
        if (!viewer || !currentEnsembleRawText || !currentEnsembleModelIds || currentEnsembleModelIds.length <= 1) return;
        const nextId = String(targetModelId || currentEnsembleModelIds[0]);
        if (nextId === String(currentActiveModelId)) return;

        viewer.clear();
        const extracted = addSingleConformerToViewer(currentEnsembleRawText, currentEnsembleFormat, nextId);
        currentModelData = extracted.text;
        try { enrichAtomsWithCrystallographicTelemetry(extracted.text, currentEnsembleFormat); } catch (_) {}
        discoveredPairs = scanCarboxylPairs();
        safeSet('studio-pairs-count', t('pairs_count_fmt', { n: discoveredPairs.length }));
        renderPairCards();
        buildSequenceRibbon();

        if (discoveredPairs && discoveredPairs.length > 0) {
            selectPair(0, false);
        } else {
            activePairIdx = -1;
            safeSet('studio-overlay-dist', t('none_detected'));
            safeSet('studio-overlay-verdict', t('no_carboxyl_pairs'));
            safeSet('studio-overlay-water', '--');
            safeSet('studio-overlay-occupancy', '--');
        }
        renderProtonationModel(currentProtonState || 'none');
        if (typeof window.populateCrystallographicTopbar === 'function') window.populateCrystallographicTopbar();
        viewer.render();
        showToast(`Switched ${currentPdbId} to NMR / Ensemble Model ${extracted.activeModelId} of ${extracted.modelIds.length} (${discoveredPairs.length} carboxyl pairs).`, 'info');
    }

    function loadRawStructureData(pdbCode, rawText, format) {
        ensureViewer();
        if (!viewer) return;

        // Purge previous macromolecular data, badges, and residue metrics
        purgeMacromolecularTelemetryAndPanels();

        hideEmptyState();
        currentPdbId = pdbCode;
        safeSet('studio-target-pdb', pdbCode);
        safeSet('carbox-term-prompt', `carbox@carboxmol [${pdbCode}]:~$`);

        viewer.clear();
        const extracted = addSingleConformerToViewer(rawText, format, null);
        const singleModelText = extracted.text;
        const multiMsg = extracted.isMultiModel ? ` · ${extracted.modelIds.length}-model ensemble (Model ${extracted.activeModelId})` : '';
        showToast(`Loaded local file ${pdbCode} (${format.toUpperCase()}${multiMsg})`, 'success');

        currentModelData = singleModelText;
        activeStructureCache.set(pdbCode, { text: rawText, format });
        try {
            enrichAtomsWithCrystallographicTelemetry(singleModelText, format);
        } catch (e) {
            console.warn('[Crystallography] enrich error:', e);
        }
        parseCrystallographicUnitCell(singleModelText, format);
        discoveredPairs = scanCarboxylPairs();
        safeSet('studio-pairs-count', t('pairs_count_fmt', { n: discoveredPairs.length }));
        renderPairCards();
        buildSequenceRibbon();

        if (discoveredPairs && discoveredPairs.length > 0) {
            selectPair(0, false);
        } else {
            activePairIdx = -1;
            const allAtomsInitial = viewer.selectedAtoms({}) || [];
            const hasProteinOrLigand = allAtomsInitial.some(a => !WATER_RESNAMES.includes(String(a.resn || '').trim().toUpperCase()));
            if (allAtomsInitial.length > 0 && !hasProteinOrLigand) {
                showWaters = true;
                const btnWaters = document.getElementById('btn-studio-waters');
                if (btnWaters) btnWaters.classList.add('active');
                safeSet('studio-overlay-dist', 'GROMACS Box');
                safeSet('studio-overlay-verdict', `Solvent Box (${allAtomsInitial.length} Water Atoms)`);
            } else {
                safeSet('studio-overlay-dist', 'None Detected');
                safeSet('studio-overlay-verdict', 'No Carboxyl Pairs (d ≤ 3.0Å)');
            }
            safeSet('studio-overlay-water', '--');
            safeSet('studio-overlay-occupancy', '--');
        }
        renderProtonationModel(currentProtonState || 'none');
        const nonSolventSel = { resn: WATER_RESNAMES, invert: true };
        const nonSolventAtoms = viewer.selectedAtoms(nonSolventSel) || [];
        if (nonSolventAtoms.length > 0) {
            viewer.zoomTo(nonSolventSel, 600);
        } else {
            viewer.zoomTo({}, 600);
        }
        viewer.render();
        if (typeof window.populateCrystallographicTopbar === 'function') window.populateCrystallographicTopbar();
    }

    // ─── Multi-Source Structure Loader ──────────────────────────────────────────
    async function loadStructure(pdbCode) {
        ensureViewer();
        if (!viewer) {
            showToast('3D Engine is initializing, please retry Fetch in a moment.', 'info');
            return;
        }
        const cleanPdb = String(pdbCode || '').trim().toUpperCase().replace(/[^A-Z0-9_-]/gi, '');
        if (!cleanPdb) {
            showToast('Please enter a valid PDB ID.', 'error');
            return;
        }

        // Cleanly purge all telemetry and lingering badges from previous structures
        purgeMacromolecularTelemetryAndPanels();

        currentPdbId = cleanPdb;
        safeSet('studio-target-pdb', cleanPdb);
        safeSet('carbox-term-prompt', `carbox@carboxmol [${cleanPdb}]:~$`);

        const pdbInput = document.getElementById('studio-pdb-input');
        if (pdbInput) pdbInput.value = cleanPdb;
        const emptyPdbInput = document.getElementById('studio-empty-pdb-input');
        if (emptyPdbInput) emptyPdbInput.value = cleanPdb;

        const btnLoad = document.getElementById('btn-studio-load');
        const btnEmptyLoad = document.getElementById('btn-empty-load');
        function restoreButtons() {
            if (btnLoad) {
                btnLoad.innerHTML = `<i class="fa-solid fa-bolt"></i> <span data-i18n="btn_fetch">${escapeHtml(t('btn_fetch'))}</span>`;
                btnLoad.disabled = false;
            }
            if (btnEmptyLoad) {
                btnEmptyLoad.innerHTML = `<i class="fa-solid fa-bolt"></i> <span data-i18n="btn_empty_fetch">${escapeHtml(t('btn_empty_fetch'))}</span>`;
                btnEmptyLoad.disabled = false;
            }
        }

        if (btnLoad) {
            btnLoad.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Fetching...';
            btnLoad.disabled = true;
        }
        if (btnEmptyLoad) {
            btnEmptyLoad.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Fetching...';
            btnEmptyLoad.disabled = true;
        }

        showToast(`Fetching macromolecular structure ${cleanPdb}...`, 'info');
        hideEmptyState();

        // Priority 0: Check in-memory fast structure cache (0ms instant load, zero freeze)
        if (activeStructureCache.has(cleanPdb)) {
            const cached = activeStructureCache.get(cleanPdb);
            hideEmptyState();
            viewer.clear();
            const ext = addSingleConformerToViewer(cached.text, cached.format, null);
            onLoaded(ext.text, cached.format, ext);
            return;
        }

        function onLoaded(data, format, extractedMeta = null) {
            hideEmptyState();
            currentModelData = data;
            const isNmr = currentExperimentalMethod.includes('NMR');
            const isAlphaFold = currentExperimentalMethod.includes('ALPHAFOLD');
            const isCryoEm = currentExperimentalMethod.includes('ELECTRON MICROSCOPY');
            try {
                if (viewer) viewer.resize();
            } catch (e) {}

            try {
                enrichAtomsWithCrystallographicTelemetry(data, format);
            } catch (e) {
                console.warn('[Crystallography] enrich error:', e);
            }

            try {
                parseCrystallographicUnitCell(data, format);
            } catch (e) {
                console.warn('[UnitCell] parse error:', e);
            }

            try {
                discoveredPairs = scanCarboxylPairs();
            } catch (e) {
                console.error('[Scanner] scanCarboxylPairs error:', e);
                discoveredPairs = [];
            }

            try {
                safeSet('studio-pairs-count', t('pairs_count_fmt', { n: discoveredPairs.length }));
                renderPairCards();
                if (!isNmr) {
                    syncPairsWithCarboxBackend(cleanPdb);
                }
            } catch (e) {
                console.warn('[PairCards] render error:', e);
            }

            try {
                buildSequenceRibbon();
            } catch (e) {
                console.warn('[SequenceRibbon] build error:', e);
            }

            // Reset measurement and density map states for the fresh structure
            activeMeasurements = [];
            pendingPickShapes = [];
            pickedAtoms = [];
            measureMode = 'dist';
            isMeasurementModeActive = false;
            document.querySelectorAll('.measure-tab').forEach(t => t.classList.remove('active'));
            updateMeasureHint();
            enableAtomClickInteraction();
            renderMeasurementsTable();

            // Cancel any in-flight density downloads from previous structure and bump epoch
            densityLoadEpoch++;
            if (activeDensityAbortController) {
                try { activeDensityAbortController.abort(); } catch (_) {}
                activeDensityAbortController = null;
            }
            cachedBcifMapBundle = null;
            inFlightBcifPromise = null;
            isDensityFetching = false;
            experimentalDensityMissingForPdb = false;

            // Reset focus target & rotation pivot so previous protein coordinates never clip/carve new structure
            cancelActiveCameraGlide();
            currentFocusTarget = null;
            currentRotationPivotCoord = null;
            currentRotationPivot = null;
            lastDensityCarveCenter = null;
            try { renderPivotOrbitGuide(null); } catch (_) {}
            const stalePickedBox = document.getElementById('studio-overlay-picked-box');
            if (stalePickedBox) stalePickedBox.style.display = 'none';
            const stalePickedVal = document.getElementById('studio-overlay-picked-val');
            if (stalePickedVal) stalePickedVal.textContent = '';

            activeDensityBuffer2FoFc = null;
            activeDensityBufferFoFc = null;
            activeDensityVolData2FoFc = null;
            activeDensityVolDataFoFc = null;
            cachedHist2FoFc = null;
            cachedHistFoFc = null;
            clearDensityMeshes();
            clearSymmetryMateShapes();
            updateDensityHistogramUI(true);

            if (discoveredPairs && discoveredPairs.length > 0) {
                selectPair(0, false);
            } else {
                activePairIdx = -1;
                safeSet('studio-overlay-dist', 'None Detected');
                safeSet('studio-overlay-verdict', 'No Carboxyl Pairs (d ≤ 3.0Å)');
                safeSet('studio-overlay-water', '--');
                safeSet('studio-overlay-occupancy', '--');
                // Anchor initial focus to the central macromolecule atom (never stale previous-PDB coords)
                try {
                    const allLoadedAtoms = (viewer && viewer.selectedAtoms({})) || [];
                    const waterSet = new Set(WATER_RESNAMES.map(w => w.toUpperCase()));
                    const macroAtoms = allLoadedAtoms.filter(a => !waterSet.has(String(a.resn || '').trim().toUpperCase()));
                    const pool = macroAtoms.length ? macroAtoms : allLoadedAtoms;
                    if (pool.length) {
                        let cx = 0, cy = 0, cz = 0;
                        for (let i = 0; i < pool.length; i++) {
                            cx += Number(pool[i].x || 0);
                            cy += Number(pool[i].y || 0);
                            cz += Number(pool[i].z || 0);
                        }
                        cx /= pool.length; cy /= pool.length; cz /= pool.length;
                        let bestAtom = pool[0], bestD2 = Infinity;
                        for (let i = 0; i < pool.length; i++) {
                            const dx = Number(pool[i].x || 0) - cx;
                            const dy = Number(pool[i].y || 0) - cy;
                            const dz = Number(pool[i].z || 0) - cz;
                            const d2 = dx * dx + dy * dy + dz * dz;
                            if (d2 < bestD2) { bestD2 = d2; bestAtom = pool[i]; }
                        }
                        if (bestAtom) {
                            const atomLbl = `${bestAtom.resn || ''}${bestAtom.resi || ''}:${bestAtom.atom || 'CA'} (${bestAtom.chain || 'A'})`;
                            currentFocusTarget = { type: 'atom', atom: bestAtom };
                            setRotationPivot(bestAtom.x, bestAtom.y, bestAtom.z, atomLbl, false, false);
                            updateDensityFocusUI(`${bestAtom.atom || 'CA'} ${bestAtom.resn || ''}${bestAtom.resi || ''} (${bestAtom.chain || 'A'})`);
                        }
                    }
                } catch (_) {}
                if (isNmr) {
                    applyNmrValidationCardUI();
                }
            }
            try {
                updateDatabaseRegistry(cleanPdb, (discoveredPairs && discoveredPairs[0]) || null);
            } catch (e) {}
            try {
                renderProtonationModel(currentProtonState || 'none');
            } catch (e) {}

            try {
                if (typeof viewer.resize === 'function') viewer.resize();
                if (discoveredPairs && discoveredPairs.length > 0) {
                    zoomToCarboxylPair(discoveredPairs[0], 0);
                } else {
                    const anchor = currentFocusTarget && currentFocusTarget.atom;
                    if (anchor && !isNaN(parseInt(anchor.resi, 10))) {
                        const r0 = parseInt(anchor.resi, 10);
                        const sel = anchor.chain ? { chain: anchor.chain, resi: [r0 - 1, r0, r0 + 1] } : { resi: [r0 - 1, r0, r0 + 1] };
                        const nearAtoms = viewer.selectedAtoms(sel) || [];
                        if (nearAtoms.length > 0) {
                            viewer.zoomTo(sel, 0);
                            viewer.zoom(viewer.camera && viewer.camera.ortho ? 1.75 : 1.12, 0);
                        } else {
                            viewer.zoomTo({ model: 0 }, 0);
                        }
                    } else {
                        viewer.zoomTo({ model: 0 }, 0);
                    }
                    if (currentRotationPivotCoord) {
                        try { centerOnCoordinate(currentRotationPivotCoord.x, currentRotationPivotCoord.y, currentRotationPivotCoord.z, 0); } catch (_) {}
                    }
                    applyDepthCueingAndContrast();
                    viewer.render();
                }
            } catch (e) {}

            // Reset active density maps cleanly for fresh structure
            is2FoFcActive = false;
            isFoFcPosActive = false;
            isFoFcNegActive = false;
            const btn2F = document.getElementById('btn-studio-2fofc');
            if (btn2F) btn2F.classList.remove('active');
            const btnFP = document.getElementById('btn-studio-fofc-pos');
            if (btnFP) btnFP.classList.remove('active');
            const btnFN = document.getElementById('btn-studio-fofc-neg');
            if (btnFN) btnFN.classList.remove('active');
            updateDensityStatusText();

            restoreButtons();

            try {
                if (pendingLigandPreset) {
                    _ligandSuiteApi?.fetchAndDetectLigands(cleanPdb, pendingLigandPreset.ligand);
                    setTimeout(() => _ligandSuiteApi?.openLigandModal(), 300);
                } else {
                    _ligandSuiteApi?.fetchAndDetectLigands(cleanPdb);
                }
            } catch (e) {}
            const isMulti = extractedMeta && extractedMeta.isMultiModel && extractedMeta.modelIds && extractedMeta.modelIds.length > 1;
            const loadNote = isMulti
                ? `Loaded ${cleanPdb} (${currentExperimentalMethod || 'Ensemble'} · ${extractedMeta.modelIds.length} models — displaying representative Model ${extractedMeta.activeModelId}). Discovered ${discoveredPairs.length} Asp/Glu pairs.`
                : `Loaded ${cleanPdb} successfully. Discovered ${discoveredPairs.length} Asp/Glu pairs.`;
            showToast(loadNote, 'success');
            try {
                if (typeof window.populateCrystallographicTopbar === 'function') window.populateCrystallographicTopbar();
            } catch (e) {
                console.warn('[CrystalTopbar] populate error:', e);
            }
            try {
                _seqAlignApi?.refreshSequenceStrip();
                _crystallographyApi?.invalidateCache();
            } catch (_) {}

            // Auto-fetch and render 2Fo-Fc electron density map ONLY for crystalline X-ray structures (never NMR/AlphaFold/Cryo-EM)
            if (!isNmr && !isAlphaFold && !isCryoEm && unitCellParams && unitCellParams.a > 5.0) {
                setTimeout(() => {
                    try {
                        toggle2FoFcDensityMap(true);
                    } catch (e) {
                        console.warn('[Density] Auto 2Fo-Fc map load deferred:', e);
                    }
                }, 350);
            }
        }

        // Priority 1: Check embedded offline structures cache
        const embeddedCache = window.EMBEDDED_STRUCTURES || {};
        const cachedRaw = embeddedCache[cleanPdb] || embeddedCache[cleanPdb.toUpperCase()] || embeddedCache[cleanPdb.toLowerCase()];
        if (cachedRaw) {
            const isPdb = cachedRaw.startsWith('HEADER') || cachedRaw.includes('CRYST1') || cachedRaw.includes('\nATOM  ');
            let cachedFmt = isPdb ? 'pdb' : 'cif';
            try {
                viewer.clear();
                const ext = addSingleConformerToViewer(cachedRaw, cachedFmt, null);
                onLoaded(ext.text, cachedFmt, ext);
                return;
            } catch (e) {
                console.warn('[Loader] Cache model parse warning:', e);
                try {
                    const altFmt = (cachedFmt === 'cif') ? 'pdb' : 'cif';
                    viewer.clear();
                    const ext = addSingleConformerToViewer(cachedRaw, altFmt, null);
                    onLoaded(ext.text, altFmt, ext);
                    return;
                } catch (e2) {
                    console.error('[Loader] Cache model fallback parse error:', e2);
                }
            }
        }

        const cleanUniprot = cleanPdb.replace(/^AF-/i, '').split('-')[0];
        const isAlphaFoldQuery = /^AF-/i.test(cleanPdb) || (cleanUniprot.length >= 6 && /^[A-Z0-9]{6,10}$/i.test(cleanUniprot));

        // List of candidate URL endpoints to cascade through
        const isStaticHost = typeof window !== 'undefined' && (
            window.location.hostname.includes('github.io') ||
            window.location.hostname.includes('vercel.app') ||
            window.location.protocol === 'file:'
        );

        const alphaFoldEndpoints = [
            { url: `https://alphafold.ebi.ac.uk/files/AF-${cleanUniprot}-F1-model_v6.cif`, defaultFmt: 'cif' },
            { url: `https://alphafold.ebi.ac.uk/files/AF-${cleanUniprot}-F1-model_v4.cif`, defaultFmt: 'cif' },
            { url: `https://alphafold.ebi.ac.uk/files/AF-${cleanUniprot}-F1-model_v4.pdb`, defaultFmt: 'pdb' }
        ];

        const endpoints = isAlphaFoldQuery ? [
            ...alphaFoldEndpoints,
            { url: `https://files.rcsb.org/download/${cleanPdb}.cif`, defaultFmt: 'cif' }
        ] : (isStaticHost ? [
            { url: `https://files.rcsb.org/download/${cleanPdb}.pdb`, defaultFmt: 'pdb' },
            { url: `https://www.ebi.ac.uk/pdbe/entry-files/download/${cleanPdb.toLowerCase()}.cif`, defaultFmt: 'cif' },
            { url: `https://files.rcsb.org/download/${cleanPdb}.cif`, defaultFmt: 'cif' },
            { url: `https://www.ebi.ac.uk/pdbe/entry-files/download/pdb${cleanPdb.toLowerCase()}.ent`, defaultFmt: 'pdb' },
            { url: `https://models.rcsb.org/v1/${cleanPdb.toLowerCase()}/atoms?type=cif`, defaultFmt: 'cif' },
            ...alphaFoldEndpoints,
            ...(getCarboxApiBase() ? [
                { url: `${getCarboxApiBase()}/api/structure/${encodeURIComponent(cleanPdb)}`, defaultFmt: 'pdb' },
                { url: `${getCarboxApiBase()}/api/structure/${encodeURIComponent(cleanPdb)}?format=cif`, defaultFmt: 'cif' }
            ] : [])
        ] : [
            { url: `/api/structure/${encodeURIComponent(cleanPdb)}`, defaultFmt: 'pdb' },
            { url: `/api/structure/${encodeURIComponent(cleanPdb)}?format=pdb`, defaultFmt: 'pdb' },
            { url: `/api/structure/${encodeURIComponent(cleanPdb)}?format=cif`, defaultFmt: 'cif' },
            { url: `https://files.rcsb.org/download/${cleanPdb}.pdb`, defaultFmt: 'pdb' },
            { url: `https://www.ebi.ac.uk/pdbe/entry-files/download/${cleanPdb.toLowerCase()}.cif`, defaultFmt: 'cif' },
            { url: `https://files.rcsb.org/download/${cleanPdb}.cif`, defaultFmt: 'cif' },
            ...alphaFoldEndpoints,
            { url: `https://models.rcsb.org/v1/${cleanPdb.toLowerCase()}/atoms?type=cif`, defaultFmt: 'cif' },
            { url: `https://www.ebi.ac.uk/pdbe/entry-files/download/pdb${cleanPdb.toLowerCase()}.ent`, defaultFmt: 'pdb' }
        ]);

        for (let ep of endpoints) {
            try {
                let controller = null;
                let signal = undefined;
                if (typeof AbortController !== 'undefined') {
                    controller = new AbortController();
                    signal = controller.signal;
                    setTimeout(() => { try { controller.abort(); } catch (_) {} }, 6000);
                }
                const res = await fetch(ep.url, { mode: 'cors', signal });
                if (res.ok) {
                    const text = await res.text();
                    const trimmed = (text || '').trim();
                    // Reject HTML / JSON error payloads
                    if (trimmed.startsWith('<!DOCTYPE') || trimmed.startsWith('<html') || trimmed.startsWith('{"error"') || trimmed.startsWith('{"detail"')) {
                        continue;
                    }
                    if (text && text.length > 200) {
                        let fmt = ep.defaultFmt || 'pdb';
                        const hdrFmt = res.headers.get('X-Structure-Format');
                        const ctype = res.headers.get('Content-Type') || '';
                        if (hdrFmt) fmt = hdrFmt;
                        else if (ctype.includes('pdb')) fmt = 'pdb';
                        else if (ctype.includes('cif')) fmt = 'cif';
                        else if (text.startsWith('HEADER') || text.includes('\nATOM  ') || text.startsWith('CRYST1')) fmt = 'pdb';
                        else if (text.startsWith('data_') || text.includes('_atom_site.')) fmt = 'cif';

                        hideEmptyState();
                        viewer.clear();
                        let modelAdded = false;
                        let extractedMeta = null;
                        try {
                            extractedMeta = addSingleConformerToViewer(text, fmt, null);
                            modelAdded = true;
                        } catch (addErr) {
                            console.warn(`[Loader] addModel error with format ${fmt}:`, addErr);
                            try {
                                const altFmt = (fmt === 'cif') ? 'pdb' : 'cif';
                                viewer.clear();
                                extractedMeta = addSingleConformerToViewer(text, altFmt, null);
                                fmt = altFmt;
                                modelAdded = true;
                            } catch (altErr) {
                                console.error('[Loader] Failed alternate format parse:', altErr);
                            }
                        }

                        if (modelAdded) {
                            activeStructureCache.set(cleanPdb, { text, format: fmt });
                            try {
                                onLoaded((extractedMeta && extractedMeta.text) ? extractedMeta.text : text, fmt, extractedMeta);
                            } catch (onLoadedErr) {
                                console.error('[Loader] Secondary UI initialization error in onLoaded:', onLoadedErr);
                                hideEmptyState();
                                restoreButtons();
                                try {
                                    viewer.setStyle({}, { cartoon: { color: 'spectrum' } });
                                    viewer.zoomTo({}, 0);
                                    viewer.render();
                                } catch (e) {}
                            }
                            return;
                        }
                    }
                }
            } catch (e) {
                console.warn(`[Loader] Candidate endpoint ${ep.url} failed:`, e);
                // Continue to next endpoint
            }
        }

        // Priority AlphaFold DB API (for UniProt / AF IDs)
        try {
            const afRes = await fetch(`https://alphafold.ebi.ac.uk/api/prediction/${cleanUniprot}`);
            if (afRes.ok) {
                const json = await afRes.json();
                if (json && json[0] && (json[0].cifUrl || json[0].pdbUrl)) {
                    const modelUrl = json[0].cifUrl || json[0].pdbUrl;
                    const modelFmt = modelUrl.endsWith('.pdb') ? 'pdb' : 'cif';
                    const cifRes = await fetch(modelUrl);
                    if (cifRes.ok) {
                        const cifText = await cifRes.text();
                        viewer.clear();
                        const ext = addSingleConformerToViewer(cifText, modelFmt, null);
                        activeStructureCache.set(cleanPdb, { text: cifText, format: modelFmt });
                        onLoaded(ext.text, modelFmt, ext);
                        return;
                    }
                }
            }
        } catch (e) {}

        // Fallback to embedded reference benchmark structure 5GY6 if target was 5GY6 or offline
        const fallback5GY6 = embeddedCache['5GY6'] || embeddedCache['5gy6'];
        if (fallback5GY6 && cleanPdb === '5GY6') {
            try {
                viewer.clear();
                const ext = addSingleConformerToViewer(fallback5GY6, 'pdb', null);
                onLoaded(ext.text, 'pdb', ext);
                showToast(`Loaded reference benchmark structure 5GY6 (Ribonuclease T1).`, 'success');
                return;
            } catch (e) {}
        }

        // Reset buttons on failure
        restoreButtons();

        showToast(`Could not fetch PDB structure for '${cleanPdb}'. Please check the accession code or upload a local .pdb/.cif file.`, 'error');
    }


    // ─── Discovered Carboxyl Pairs Scanner ──────────────────────────────────────
    function scanCarboxylPairs() {
        if (!viewer) return [];
        try {
            const allAtoms = viewer.selectedAtoms({}) || [];
            if (!allAtoms || !allAtoms.length) return [];

            const carboxylResnames = new Set(['ASP', 'GLU', 'ASH', 'GLH', 'D-ASP', 'D-GLU']);
            const residues = new Map();

            allAtoms.forEach(atom => {
                const resnUpper = String(atom.resn || '').trim().toUpperCase();
                if (!carboxylResnames.has(resnUpper)) return;

                // ── Retain authentic crystallographic occupancy and alternate conformers ──────
                // Partial-occupancy atoms and alternate conformers are preserved with their authentic
                // occupancy values so the CarboxMol workbench and 3D visualizer display accurate,
                // real crystallographic telemetry (e.g. 0.42 / 1.00) and flag artifacts truthfully.
                const atomOcc = typeof atom.occupancy === 'number' ? atom.occupancy
                              : typeof atom.occ       === 'number' ? atom.occ
                              : 1.0;

                const chainStr = String(atom.chain || 'A').trim() || 'A';
                const key = `${chainStr}_${atom.resi}_${resnUpper}`;
                if (!residues.has(key)) {
                    residues.set(key, {
                        chain: chainStr,
                        resi: atom.resi,
                        resn: resnUpper,
                        oxygens: [],
                        carbons: []
                    });
                }
                const res = residues.get(key);
                const aname = String(atom.atom || '').trim().toUpperCase();
                // Strictly carboxylate sidechain oxygens (exclude backbone carbonyl 'O')
                if (['OD1', 'OD2', 'OE1', 'OE2', 'OXT'].includes(aname)) {
                    res.oxygens.push(atom);
                } else if (['CG', 'CD', 'CB', 'CA'].includes(aname)) {
                    res.carbons.push(atom);
                }
            });

            const resList = Array.from(residues.values()).filter(r => r.oxygens.length > 0);
            // Precalculate spatial bounding box for each residue for O(1) early rejection
            resList.forEach(r => {
                let minX = 99999, maxX = -99999, minY = 99999, maxY = -99999, minZ = 99999, maxZ = -99999;
                for (let o of r.oxygens) {
                    if (o.x < minX) minX = o.x;
                    if (o.x > maxX) maxX = o.x;
                    if (o.y < minY) minY = o.y;
                    if (o.y > maxY) maxY = o.y;
                    if (o.z < minZ) minZ = o.z;
                    if (o.z > maxZ) maxZ = o.z;
                }
                r.bbox = { minX, maxX, minY, maxY, minZ, maxZ };
            });

            // Extract solvent waters once from allAtoms to avoid repeated 3Dmol scene traversals
            const waterUpperSet = new Set(WATER_RESNAMES.map(w => w.toUpperCase()));
            const waters = allAtoms.filter(a => waterUpperSet.has(String(a.resn || '').trim().toUpperCase()));

            // Extract transition and divalent metal cations for coordination bridge detection
            const metalElements = new Set([
                'ZN', 'MG', 'CA', 'FE', 'MN', 'CU', 'NI', 'CO', 'CD', 'HG', 'PB', 'NA', 'K', 'SR', 'BA'
            ]);
            const metals = allAtoms.filter(a => {
                const elem = String(a.elem || '').trim().toUpperCase();
                const resn = String(a.resn || '').trim().toUpperCase();
                return metalElements.has(elem) || metalElements.has(resn);
            });

            const pairs = [];

            for (let i = 0; i < resList.length; i++) {
                const r1 = resList[i];
                const b1 = r1.bbox;

                for (let j = i + 1; j < resList.length; j++) {
                    const r2 = resList[j];
                    const b2 = r2.bbox;

                    // Fast bounding box distance rejection (threshold 3.00Å strictly conforming to Garib Murshudov criteria)
                    if (b1.minX - b2.maxX > 3.00 || b2.minX - b1.maxX > 3.00) continue;
                    if (b1.minY - b2.maxY > 3.00 || b2.minY - b1.maxY > 3.00) continue;
                    if (b1.minZ - b2.maxZ > 3.00 || b2.minZ - b1.maxZ > 3.00) continue;

                    let minDistance = 999.0;
                    let bestO1 = null;
                    let bestO2 = null;

                    for (let o1 of r1.oxygens) {
                        for (let o2 of r2.oxygens) {
                            const dx = o1.x - o2.x, dy = o1.y - o2.y, dz = o1.z - o2.z;
                            if (Math.abs(dx) > 3.00 || Math.abs(dy) > 3.00 || Math.abs(dz) > 3.00) continue;
                            const distSq = dx * dx + dy * dy + dz * dz;
                            if (distSq < minDistance * minDistance) {
                                minDistance = Math.sqrt(distSq);
                                bestO1 = {
                                    x: Number(o1.x),
                                    y: Number(o1.y),
                                    z: Number(o1.z),
                                    atom: String(o1.atom),
                                    elem: String(o1.elem || 'O'),
                                    resi: o1.resi,
                                    resn: o1.resn,
                                    chain: o1.chain || r1.chain,
                                    occupancy: typeof o1.occupancy === 'number' ? o1.occupancy : (typeof o1.occ === 'number' ? o1.occ : 1.0),
                                    b: typeof o1.b === 'number' ? o1.b : undefined
                                };
                                bestO2 = {
                                    x: Number(o2.x),
                                    y: Number(o2.y),
                                    z: Number(o2.z),
                                    atom: String(o2.atom),
                                    elem: String(o2.elem || 'O'),
                                    resi: o2.resi,
                                    resn: o2.resn,
                                    chain: o2.chain || r2.chain,
                                    occupancy: typeof o2.occupancy === 'number' ? o2.occupancy : (typeof o2.occ === 'number' ? o2.occ : 1.0),
                                    b: typeof o2.b === 'number' ? o2.b : undefined
                                };
                            }
                        }
                    }

                    if (minDistance <= 3.00 && bestO1 && bestO2) {
                        let closestWater = 999.0;
                        let closestWaterSq = 999.0 * 999.0;
                        if (waters.length > 0) {
                            for (let w of waters) {
                                const dx1 = w.x - bestO1.x, dy1 = w.y - bestO1.y, dz1 = w.z - bestO1.z;
                                const dw1Sq = dx1 * dx1 + dy1 * dy1 + dz1 * dz1;
                                if (dw1Sq < closestWaterSq) {
                                    closestWaterSq = dw1Sq;
                                }
                                const dx2 = w.x - bestO2.x, dy2 = w.y - bestO2.y, dz2 = w.z - bestO2.z;
                                const dw2Sq = dx2 * dx2 + dy2 * dy2 + dz2 * dz2;
                                if (dw2Sq < closestWaterSq) {
                                    closestWaterSq = dw2Sq;
                                }
                            }
                            closestWater = Math.sqrt(closestWaterSq);
                        }

                        // Check proximity to divalent/transition metals (e.g. Mn in 1E9G, Zn, Mg)
                        let nearestMetal = null;
                        let nearestMetalDist = 999.0;
                        if (metals.length > 0) {
                            for (let m of metals) {
                                const dx1 = m.x - bestO1.x, dy1 = m.y - bestO1.y, dz1 = m.z - bestO1.z;
                                const d1 = Math.sqrt(dx1 * dx1 + dy1 * dy1 + dz1 * dz1);
                                const dx2 = m.x - bestO2.x, dy2 = m.y - bestO2.y, dz2 = m.z - bestO2.z;
                                const d2 = Math.sqrt(dx2 * dx2 + dy2 * dy2 + dz2 * dz2);
                                const minD = Math.min(d1, d2);
                                if (minD < nearestMetalDist) {
                                    nearestMetalDist = minD;
                                    nearestMetal = {
                                        elem: String(m.elem || m.resn || 'M').trim().toUpperCase(),
                                        resn: String(m.resn || '').trim().toUpperCase(),
                                        resi: m.resi,
                                        chain: m.chain || 'A',
                                        dist: minD
                                    };
                                }
                            }
                        }
                        const isMetalBridge = nearestMetalDist <= 2.80;

                        const isUltraShort = minDistance <= 2.55;
                        const isBuried = closestWater > 3.00;

                        const occ1 = (bestO1 && typeof bestO1.occupancy === 'number') ? bestO1.occupancy : 1.0;
                        const occ2 = (bestO2 && typeof bestO2.occupancy === 'number') ? bestO2.occupancy : 1.0;
                        const isPartialOcc = (occ1 < 0.9999 || occ2 < 0.9999);
                        const minOcc = Math.min(occ1, occ2);
                        const pairOcc = (!isPartialOcc) ? 1.0 : minOcc;

                        let verdict = 'Short H-Bond – COOH···COO⁻ (d ≤ 3.00 Å)';
                        let pkaShift = '+2.0 (Protonated Carboxyl)';
                        let dielectric = 'Solvent-Accessible (ε ≈ 40–80)';

                        if (isPartialOcc) {
                            verdict = `Rejected – Partial Occupancy (Alt Conformer q = ${minOcc.toFixed(2)})`;
                            pkaShift = 'Fractional Density Artifact';
                            dielectric = `Alternate Conformer (q = ${minOcc.toFixed(2)})`;
                        } else if (minDistance < 2.05) {
                            verdict = 'Steric Clash / Alternate Conformation Mismodel';
                            pkaShift = 'Unphysical Clash';
                            dielectric = 'Unphysical (d < 2.05 Å)';
                        } else if (isMetalBridge && nearestMetal) {
                            verdict = 'Metal-Coordinated Anionic Bridge';
                            pkaShift = `Coordinated to ${nearestMetal.resn || nearestMetal.elem} (${nearestMetalDist.toFixed(2)} Å)`;
                            dielectric = 'Metal Bridged (Anionic)';
                        } else if (isUltraShort && isBuried) {
                            verdict = 'Likely Protonated – Buried LBHB';
                            pkaShift = '+3.8 (ASH/GLH Favored)';
                            dielectric = 'Buried Low-Dielectric (ε ≈ 2–4)';
                        } else if (isUltraShort) {
                            verdict = 'Likely Protonated – Solvent-Exposed LBHB';
                            pkaShift = '+3.2 (LBHB)';
                            dielectric = 'Solvent-Exposed (ε ≈ 40–80)';
                        } else if (isBuried) {
                            verdict = 'Likely Protonated – Buried Short H-Bond';
                            pkaShift = '+2.6 (Protonated Carboxyl)';
                            dielectric = 'Partially Buried (ε ≈ 6–10)';
                        } else {
                            verdict = 'Likely Protonated – Solvent-Exposed Short H-Bond';
                            pkaShift = '+2.0 (Protonated Carboxyl)';
                            dielectric = 'Solvent-Accessible (ε ≈ 40–80)';
                        }

                        pairs.push({
                            resi1: r1.resi,
                            resi2: r2.resi,
                            resn1: r1.resn,
                            resn2: r2.resn,
                            chain1: r1.chain,
                            chain2: r2.chain,
                            distance: minDistance,
                            closestWater: closestWater < 999.0 ? closestWater : null,
                            verdict,
                            pkaShift,
                            dielectric,
                            bestO1,
                            bestO2,
                            isUltraShort,
                            isBuried,
                            nearestMetal: nearestMetal ? `${nearestMetal.chain}:${nearestMetal.resn}${nearestMetal.resi}:${nearestMetal.elem} (${nearestMetalDist.toFixed(2)} Å)` : null,
                            nearestMetalDist: nearestMetalDist < 999.0 ? nearestMetalDist : null,
                            isMetalBridge,
                            isPartialOccupancy: isPartialOcc,
                            occupancy: pairOcc,
                            occ1: occ1,
                            occ2: occ2
                        });
                    }
                }
            }

            pairs.sort((a, b) => a.distance - b.distance);
            return pairs;
        } catch (e) {
            console.error('[CarboxMol] Scanner error:', e);
            return [];
        }
    }


    /**
     * Exact Garib N. Murshudov 4-step scientific verdict hierarchy
     * (1:1 parity with carbox/analysis/analyze.py `_build_murshudov_verdict`).
     */
    function buildClientMurshudovVerdict(pair, engineTag = 'Carbox') {
        const dist = Number(pair.distance || 0);
        const isUltraShort = dist <= 2.55;
        const rsccMin = typeof pair.rsccMin === 'number' ? pair.rsccMin : null;
        const pkaMax = typeof pair.propkaMax === 'number' ? pair.propkaMax : null;
        const crystalPh = typeof pair.crystalPh === 'number' ? pair.crystalPh : null;
        const isRealPdb = /^[0-9][A-Z0-9]{3}$/i.test(String(currentPdbId || '').trim());

        if (dist < 2.05) {
            return 'Suspect Model Error – Steric Clash (d < 2.05 Å)';
        }
        if (pair.noExperimentalDensity || (isRealPdb && experimentalDensityMissingForPdb && rsccMin === null)) {
            return 'REJECTED – No Experimental Electron Density (No SF Data)';
        }
        if (rsccMin !== null && rsccMin < 0.70) {
            return `Suspect Model Error – Poor Electron Density (RSCC=${rsccMin.toFixed(2)} < 0.70)`;
        }
        if (pair.isMetalBridge) {
            return 'Metal-Coordinated Anionic Bridge (COO⁻···M···COO⁻)';
        }
        if (pkaMax !== null) {
            const tierTag = isUltraShort ? ' [LBHB]' : ' [H-Bond]';
            if (pkaMax >= 8.0) {
                return `Confirmed Protonated (COOH···COO⁻) – ${engineTag} pKa=${pkaMax.toFixed(2)} > 8.0${tierTag}`;
            }
            if (crystalPh !== null && crystalPh <= (pkaMax + 0.5)) {
                return `Likely Protonated in Acidic Crystal (pH ${crystalPh.toFixed(1)} ≤ pKa ${pkaMax.toFixed(2)})${tierTag}`;
            }
            if (pkaMax >= 6.5) {
                return `Likely Protonated – Elevated ${engineTag} pKa=${pkaMax.toFixed(2)}${tierTag}`;
            }
            return `Suspicious Short Contact – Low ${engineTag} pKa=${pkaMax.toFixed(2)} (Verify Density/pH)`;
        }
        return pair.verdict;
    }

    /**
     * Pure-JS Multi-Atom Real-Space Correlation Coefficient (RSCC) from experimental 2Fo-Fc map.
     * Sums electron-weighted isotropic Gaussians of all neighboring heavy atoms within 3.0 A
     * (authentic crystallographic model density superposition, eliminating single-atom neighbor
     * distortion at atomic resolution).
     */
    function computeClientSideAtomRSCC(atom, volData, allHeavyAtoms = null) {
        if (!atom || !volData || typeof volData.getIndex !== 'function' || !volData.data) return null;
        const ax = Number(atom.x), ay = Number(atom.y), az = Number(atom.z);
        if (isNaN(ax) || isNaN(ay) || isNaN(az)) return null;

        const ATOM_Z = { C: 6, N: 7, O: 8, S: 16, P: 15, SE: 34, MG: 12, CA: 20, ZN: 30, FE: 26, MN: 25, CL: 17, F: 9 };
        const neighbors = [];
        const srcPool = Array.isArray(allHeavyAtoms) ? allHeavyAtoms : (viewer ? (viewer.selectedAtoms({}) || []) : []);
        const nbrCutSq = 3.2 * 3.2;

        for (let i = 0; i < srcPool.length; i++) {
            const a = srcPool[i];
            const el = String(a.elem || '').trim().toUpperCase();
            if (el === 'H' || el === 'D') continue;
            const nx = Number(a.x), ny = Number(a.y), nz = Number(a.z);
            const dx = nx - ax, dy = ny - ay, dz = nz - az;
            const d2 = dx * dx + dy * dy + dz * dz;
            if (d2 <= nbrCutSq) {
                const bIso = (typeof a.b === 'number' && !isNaN(a.b) && a.b > 0) ? a.b : 16.0;
                const sigmaSq = (bIso / (8.0 * Math.PI * Math.PI)) + 0.14;
                neighbors.push({
                    x: nx, y: ny, z: nz,
                    zWeight: ATOM_Z[el] || 7,
                    invTwoSigmaSq: 1.0 / (2.0 * sigmaSq)
                });
            }
        }
        if (!neighbors.length) {
            const bIso = (typeof atom.b === 'number' && !isNaN(atom.b) && atom.b > 0) ? atom.b : 16.0;
            neighbors.push({ x: ax, y: ay, z: az, zWeight: 8, invTwoSigmaSq: 1.0 / (2.0 * ((bIso / (8.0 * Math.PI * Math.PI)) + 0.14)) });
        }

        const radius = 1.5;
        const step = 0.35;
        const rSqCut = radius * radius;
        const obs = [];
        const calc = [];

        for (let dx = -radius; dx <= radius + 1e-6; dx += step) {
            const dx2 = dx * dx;
            const px = ax + dx;
            for (let dy = -radius; dy <= radius + 1e-6; dy += step) {
                const dxy2 = dx2 + dy * dy;
                if (dxy2 > rSqCut) continue;
                const py = ay + dy;
                for (let dz = -radius; dz <= radius + 1e-6; dz += step) {
                    const d2 = dxy2 + dz * dz;
                    if (d2 > rSqCut) continue;
                    const pz = az + dz;
                    const idx = volData.getIndex(px, py, pz);
                    if (idx < 0 || idx >= volData.data.length) continue;
                    obs.push(volData.data[idx]);
                    let rhoCalc = 0.0;
                    for (let k = 0; k < neighbors.length; k++) {
                        const nb = neighbors[k];
                        const rx = px - nb.x, ry = py - nb.y, rz = pz - nb.z;
                        rhoCalc += nb.zWeight * Math.exp(-(rx * rx + ry * ry + rz * rz) * nb.invTwoSigmaSq);
                    }
                    calc.push(rhoCalc);
                }
            }
        }
        if (obs.length < 6) return null;
        let meanO = 0, meanC = 0;
        for (let i = 0; i < obs.length; i++) { meanO += obs[i]; meanC += calc[i]; }
        meanO /= obs.length;
        meanC /= calc.length;
        let num = 0, denO = 0, denC = 0;
        for (let i = 0; i < obs.length; i++) {
            const doV = obs[i] - meanO;
            const dcV = calc[i] - meanC;
            num += doV * dcV;
            denO += doV * doV;
            denC += dcV * dcV;
        }
        if (denO < 1e-10 || denC < 1e-10) return null;
        const cc = num / Math.sqrt(denO * denC);
        return Math.max(-0.999, Math.min(0.999, Math.round(cc * 1000) / 1000));
    }

    /**
     * Updates pair RSCC (CC) and peak sigma directly from the loaded experimental 2Fo-Fc map
     * so bottom verdict banner and right Density Validation card remain 100% consistent.
     */
    function enrichPairsWithClientDensityRSCC() {
        if (!activeDensityVolData2FoFc || !discoveredPairs || !discoveredPairs.length) return;
        const allHeavy = viewer ? (viewer.selectedAtoms({}) || []) : [];
        const rms2f = computeMapRMS(activeDensityVolData2FoFc, activeDensityBuffer2FoFc);
        let updated = false;
        discoveredPairs.forEach(pair => {
            if (pair._backendSynced && typeof pair.rsccMin === 'number') return;
            const cc1 = pair.bestO1 ? computeClientSideAtomRSCC(pair.bestO1, activeDensityVolData2FoFc, allHeavy) : null;
            const cc2 = pair.bestO2 ? computeClientSideAtomRSCC(pair.bestO2, activeDensityVolData2FoFc, allHeavy) : null;
            const vals = [cc1, cc2].filter(v => typeof v === 'number' && !isNaN(v));
            const raw1 = pair.bestO1 ? sampleRawVoxelAtPoint(pair.bestO1, activeDensityVolData2FoFc) : null;
            const raw2 = pair.bestO2 ? sampleRawVoxelAtPoint(pair.bestO2, activeDensityVolData2FoFc) : null;
            if (raw1 !== null && rms2f > 1e-5) pair.densityZ1 = raw1 / rms2f;
            if (raw2 !== null && rms2f > 1e-5) pair.densityZ2 = raw2 / rms2f;
            if (vals.length) {
                pair.rscc1 = typeof cc1 === 'number' && !isNaN(cc1) ? cc1 : null;
                pair.rscc2 = typeof cc2 === 'number' && !isNaN(cc2) ? cc2 : null;
                pair.rsccMin = Math.min(...vals);
                pair.noExperimentalDensity = false;
                experimentalDensityMissingForPdb = false;
                if (!pair._backendSynced) {
                    pair.verdict = buildClientMurshudovVerdict(pair, pair.propkaEngine || 'Carbox');
                }
                updated = true;
            }
        });
        if (updated) {
            renderPairCards();
            if (activePairIdx >= 0 && discoveredPairs[activePairIdx]) {
                safeSet('studio-overlay-verdict', discoveredPairs[activePairIdx].verdict);
            }
        }
    }

    /**
     * Pure-JS Carbox Native Empirical pKa Engine (1:1 port of carbox/analysis/pka_analyzer.py `_calculate_native_pka`)
     * Runs instantaneously offline / on static GitHub Pages whenever Python PROPKA backend is unreachable.
     */
    function enrichPairsWithClientSideCarboxEngine() {
        if (!viewer || !discoveredPairs || !discoveredPairs.length) return;
        const allAtoms = viewer.selectedAtoms({}) || [];
        if (!allAtoms.length) return;

        const MODEL_PKA = { ASP: 3.80, GLU: 4.50, HIS: 6.50, CYS: 9.00, TYR: 10.00, LYS: 10.50, ARG: 12.50 };
        const heavyAtoms = [];
        const titrMap = new Map();

        for (let i = 0; i < allAtoms.length; i++) {
            const a = allAtoms[i];
            const el = String(a.elem || '').trim().toUpperCase();
            if (el === 'H' || el === 'D') continue;
            const resn = String(a.resn || '').trim().toUpperCase();
            const chain = String(a.chain || 'A').trim() || 'A';
            const resi = parseInt(a.resi, 10);
            const aname = String(a.atom || '').trim().toUpperCase();
            heavyAtoms.push({ x: Number(a.x), y: Number(a.y), z: Number(a.z), el, resn, resi, chain });

            if (MODEL_PKA[resn] !== undefined) {
                const key = `${chain}_${resi}`;
                const isCenter =
                    (resn === 'ASP' && (aname === 'CG' || aname === 'OD1')) ||
                    (resn === 'GLU' && (aname === 'CD' || aname === 'OE1')) ||
                    (resn === 'HIS' && (aname === 'NE2' || aname === 'ND1')) ||
                    (resn === 'CYS' && aname === 'SG') ||
                    (resn === 'TYR' && aname === 'OH') ||
                    (resn === 'LYS' && aname === 'NZ') ||
                    (resn === 'ARG' && (aname === 'CZ' || aname === 'NE'));
                if (isCenter && (!titrMap.has(key) || aname === 'CG' || aname === 'CD')) {
                    titrMap.set(key, { chain, resi, resn, x: Number(a.x), y: Number(a.y), z: Number(a.z), modelPka: MODEL_PKA[resn] });
                }
            }
        }
        const titrList = Array.from(titrMap.values());

        function calcResPka(chain, resi, resn) {
            const cKey = `${String(chain || 'A').trim() || 'A'}_${parseInt(resi, 10)}`;
            const center = titrMap.get(cKey);
            if (!center) return null;
            const cx = center.x, cy = center.y, cz = center.z;
            let nNeighbors = 0, hbondShift = 0.0, coulombShift = 0.0;

            for (let i = 0; i < heavyAtoms.length; i++) {
                const h = heavyAtoms[i];
                if (h.chain === center.chain && h.resi === center.resi) continue;
                const dx = cx - h.x, dy = cy - h.y, dz = cz - h.z;
                const d2 = dx * dx + dy * dy + dz * dz;
                if (d2 <= 49.0) {
                    nNeighbors++;
                    if (d2 <= 10.24) {
                        const d = Math.sqrt(d2);
                        if ((h.resn === 'ASP' || h.resn === 'GLU') && h.el === 'O') {
                            if (d <= 2.70) hbondShift += 2.8;
                            else if (d <= 3.10) hbondShift += 1.4;
                        } else if ((h.el === 'N' || h.el === 'O') && h.resn !== 'ASP' && h.resn !== 'GLU') {
                            hbondShift -= 0.35;
                        }
                    }
                }
            }

            const burialRatio = Math.min(1.0, Math.max(0.0, nNeighbors / 28.0));
            const desolvShift = 4.20 * burialRatio * burialRatio;

            for (let i = 0; i < titrList.length; i++) {
                const other = titrList[i];
                if (other.chain === center.chain && other.resi === center.resi) continue;
                const dx = cx - other.x, dy = cy - other.y, dz = cz - other.z;
                const d2 = dx * dx + dy * dy + dz * dz;
                if (d2 >= 4.0 && d2 <= 144.0) {
                    const coupling = 60.75 / d2;
                    const qOther = (other.resn === 'ASP' || other.resn === 'GLU') ? -1.0 : 1.0;
                    coulombShift += (qOther < 0 ? 1 : -1) * coupling * 0.45;
                }
            }

            const pred = Math.max(0.5, Math.min(14.0, center.modelPka + desolvShift + hbondShift + coulombShift));
            return Math.round(pred * 100) / 100;
        }

        const parsedPh = extractCrystalPhFromRawText(currentModelData);
        let updated = false;
        discoveredPairs.forEach(pair => {
            if (pair._backendSynced) return;
            if (parsedPh !== null && typeof pair.crystalPh !== 'number') {
                pair.crystalPh = parsedPh;
            }
            const p1 = calcResPka(pair.chain1, pair.resi1, pair.resn1);
            const p2 = calcResPka(pair.chain2, pair.resi2, pair.resn2);
            if (p1 !== null || p2 !== null) {
                pair.propkaPka1 = p1;
                pair.propkaPka2 = p2;
                pair.propkaMax = Math.max(p1 !== null ? p1 : 0, p2 !== null ? p2 : 0);
                pair.propkaEngine = 'Carbox';
                pair.verdict = buildClientMurshudovVerdict(pair, 'Carbox');
                updated = true;
            }
        });

        if (activeDensityVolData2FoFc) {
            enrichPairsWithClientDensityRSCC();
        }
        if (updated) {
            renderPairCards();
            if (activePairIdx >= 0 && discoveredPairs[activePairIdx]) {
                const active = discoveredPairs[activePairIdx];
                safeSet('studio-overlay-verdict', active.verdict);
                if (typeof active.propkaMax === 'number') {
                    safeSet('studio-stat-pka', `${active.propkaMax.toFixed(2)}`);
                }
            }
        }
    }

    async function syncPairsWithCarboxBackend(pdbId) {
        const clean = String(pdbId || currentPdbId || '').trim().toUpperCase();
        if (!clean || clean.length !== 4 || !/^[A-Z0-9]{4}$/.test(clean)) return;
        if (!discoveredPairs || !discoveredPairs.length) return;

        // Tier 1: Immediately compute client-side Crystal pH + Carbox pKa + Murshudov Verdict (<3ms, works everywhere including offline github.io)
        enrichPairsWithClientSideCarboxEngine();

        // Tier 2: Upgrade to Official Python Carbox Backend when a local or explicit API backend is configured
        if (!hasCarboxApiBackend()) return;
        const apiBase = getCarboxApiBase();
        const analyzeUrl = `${apiBase}/api/analyze/${encodeURIComponent(clean)}?max_distance=3.00`;

        try {
            const ctrl = new AbortController();
            const timer = setTimeout(() => ctrl.abort(), apiBase ? 9000 : 15000);
            const resp = await fetch(analyzeUrl, { mode: 'cors', signal: ctrl.signal });
            clearTimeout(timer);
            if (!resp.ok) return;
            const payload = await resp.json();
            if (!payload || payload.status !== 'success' || !Array.isArray(payload.records)) return;

            const recByKey = new Map();
            payload.records.forEach(rec => {
                const p1 = String(rec.Res1 || '').split('_');
                const p2 = String(rec.Res2 || '').split('_');
                if (p1.length >= 2 && p2.length >= 2) {
                    const kA = `${p1[0]}_${p1[1]}__${p2[0]}_${p2[1]}`;
                    const kB = `${p2[0]}_${p2[1]}__${p1[0]}_${p1[1]}`;
                    recByKey.set(kA, rec);
                    recByKey.set(kB, rec);
                }
            });

            let enrichedAny = false;
            discoveredPairs.forEach(pair => {
                const k = `${pair.chain1}_${pair.resi1}__${pair.chain2}_${pair.resi2}`;
                const rec = recByKey.get(k);
                if (!rec) return;
                pair._backendSynced = true;
                pair.propkaPka1 = typeof rec.pKa_Res1 === 'number' ? rec.pKa_Res1 : null;
                pair.propkaPka2 = typeof rec.pKa_Res2 === 'number' ? rec.pKa_Res2 : null;
                pair.propkaMax = typeof rec.pKa_Max === 'number' ? rec.pKa_Max : null;
                pair.propkaEngine = rec.pKa_Engine || 'PROPKA';
                pair.crystalPh = typeof rec.Crystal_pH === 'number' ? rec.Crystal_pH : pair.crystalPh;
                const hasRealRscc = typeof rec.RSCC_Min === 'number';
                pair.rsccMin = hasRealRscc ? rec.RSCC_Min : null;
                pair.noExperimentalDensity = !hasRealRscc && (
                    payload.experimental_density_available === false ||
                    String(rec.Density_Status || '').includes('No Experimental Density') ||
                    String(rec.Protonation_Verdict || '').includes('No Experimental Electron Density')
                );
                if (pair.noExperimentalDensity) {
                    experimentalDensityMissingForPdb = true;
                } else if (hasRealRscc) {
                    experimentalDensityMissingForPdb = false;
                }
                pair.maxBz = typeof rec.Max_Bz === 'number' ? rec.Max_Bz : null;
                pair.protPct74 = typeof rec.Protonated_Pct_pH74 === 'number' ? rec.Protonated_Pct_pH74 : null;
                if (rec.Protonation_Verdict) pair.verdict = rec.Protonation_Verdict;
                if (rec.pKa_Assessment) pair.pkaShift = rec.pKa_Assessment;
                enrichedAny = true;
            });

            if (enrichedAny) {
                renderPairCards();
                if (activePairIdx >= 0 && discoveredPairs[activePairIdx]) {
                    const active = discoveredPairs[activePairIdx];
                    safeSet('studio-overlay-verdict', active.verdict);
                    if (active.propkaMax !== null) {
                        safeSet('studio-stat-pka', `${active.propkaMax.toFixed(2)}`);
                    }
                    updateDensityValidationInspector(active);
                }
            }
        } catch (e) {
            // Backend offline: Tier 1 Pure-JS Carbox Engine (pKa + RSCC + Crystal pH + Murshudov Verdict) stays active
        }
    }

    function renderPairCards() {
        const container = document.getElementById('studio-pair-list');
        const countBadge = document.getElementById('studio-pairs-count');
        if (!container) return;
        container.innerHTML = '';

        const lang = currentLanguage || 'en';
        const pairWord = lang === 'az' ? 'Cütlük' : (lang === 'he' ? 'זוגות' : 'Pairs');
        if (countBadge) countBadge.textContent = `${discoveredPairs.length} ${pairWord}`;

        if (!discoveredPairs.length) {
            const noMsg = lang === 'az' ? 'Karboksil cütü tapılmadı (d ≤ 3.0Å)' : (lang === 'he' ? 'לא נמצאו מגעים קרבוקסיליים (d ≤ 3.0Å)' : 'No close Asp/Glu pairs found (≤3.0Å).');
            container.innerHTML = `<div style="color: var(--text-muted); font-size:12px; padding:10px 0; text-align: center;">${escapeHtml(noMsg)}</div>`;
            return;
        }

        discoveredPairs.forEach((pair, idx) => {
            const card = document.createElement('div');
            card.className = `pair-card-item ${idx === activePairIdx ? 'active' : ''}`;
            const locVerdict = getLocalizedVerdict(pair.verdict);
            const dwText = pair.closestWater ? pair.closestWater.toFixed(2) + 'Å' : (lang === 'az' ? '>10Å (Qapalı)' : (lang === 'he' ? '>10Å (קבור)' : '>10Å (Buried)'));
            const metalTag = pair.isMetalBridge ? `<span style="font-size:9px;background:rgba(239,68,68,0.2);color:#f87171;padding:1px 4px;border-radius:3px;font-weight:600;margin-right:4px;">METAL</span>` : '';
            const occTag = `<span style="font-size:9px;color:${pair.occupancy === 1.0 ? 'var(--accent-emerald, #10b981)' : '#ef4444'};font-family:var(--font-mono);margin-left:4px;">q=${pair.occupancy !== undefined ? pair.occupancy.toFixed(2) : '1.00'}</span>`;
            const pkaBadge = (typeof pair.propkaMax === 'number')
                ? `<span style="font-size:9px;background:rgba(56,189,248,0.16);color:#38bdf8;padding:1px 4px;border-radius:3px;font-family:var(--font-mono);margin-left:4px;">pKa ${pair.propkaMax.toFixed(1)}</span>`
                : '';
            const rsccBadge = (typeof pair.rsccMin === 'number')
                ? `<span style="font-size:9px;color:${pair.rsccMin >= 0.70 ? '#10b981' : '#ef4444'};font-family:var(--font-mono);margin-left:4px;">CC ${pair.rsccMin.toFixed(2)}</span>`
                : ((pair.noExperimentalDensity || String(pair.verdict || '').includes('No Experimental Electron Density'))
                    ? `<span style="font-size:9px;background:rgba(239,68,68,0.18);color:#f87171;padding:1px 4px;border-radius:3px;font-family:var(--font-mono);margin-left:4px;" title="No experimental structure factors (SF) deposited in wwPDB">No SF</span>`
                    : '');
            card.innerHTML = `
                <div class="pair-card-top">
                    <span>${metalTag}${pair.resn1} ${pair.chain1}:${pair.resi1} &middot;&middot;&middot; ${pair.resn2} ${pair.chain2}:${pair.resi2}</span>
                    <span style="color: ${pair.isUltraShort ? '#ef4444' : '#f59e0b'}; font-family: var(--font-mono);">${pair.distance.toFixed(3)}Å${occTag}${pkaBadge}${rsccBadge}</span>
                </div>
                <div class="pair-card-bottom">
                    <span>${locVerdict}</span>
                    <span>${typeof pair.crystalPh === 'number' ? 'pH ' + pair.crystalPh.toFixed(1) + ' · ' : ''}dw: ${dwText}</span>
                </div>
            `;
            card.addEventListener('click', (e) => {
                e.stopPropagation();
                selectPair(idx, true);
            });
            container.appendChild(card);
        });
    }

    function selectPair(idx, autoZoom = true) {
        if (!discoveredPairs[idx]) return;
        activePairIdx = idx;
        const pair = discoveredPairs[idx];

        // Update active class on card list
        document.querySelectorAll('.pair-card-item').forEach((c, i) => {
            c.classList.toggle('active', i === idx);
        });

        // Update Overlays
        const lang = currentLanguage || 'en';
        safeSet('studio-overlay-dist', `${pair.distance.toFixed(4)} Å`);
        safeSet('studio-overlay-verdict', getLocalizedVerdict(pair.verdict));
        safeSet('studio-overlay-water', pair.closestWater ? `${pair.closestWater.toFixed(2)} Å` : (lang === 'az' ? '> 10 Å (Qapalı)' : (lang === 'he' ? '> 10 Å (קבור)' : '> 10 Å (Buried)')));
        
        // Update Crystallographic Occupancy HUD indicator
        const occ1 = pair.bestO1 && typeof pair.bestO1.occupancy === 'number' ? pair.bestO1.occupancy : 1.0;
        const occ2 = pair.bestO2 && typeof pair.bestO2.occupancy === 'number' ? pair.bestO2.occupancy : 1.0;
        const occEl = document.getElementById('studio-overlay-occupancy');
        if (occEl) {
            if (occ1 >= 0.9999 && occ2 >= 0.9999) {
                occEl.textContent = '1.00';
                occEl.style.color = 'var(--accent-emerald, #10b981)';
            } else {
                occEl.textContent = `${occ1.toFixed(2)} / ${occ2.toFixed(2)}`;
                occEl.style.color = '#ef4444';
            }
        }

        safeSet('studio-stat-pka', getLocalizedPkaShift(pair));
        safeSet('studio-stat-dielectric', getLocalizedDielectric(pair));

        // Update Crystallographic Refinement & Restraints Module
        updateRefinementDisplay(pair);
        updateDatabaseRegistry(currentPdbId, pair);
        setFocusTarget({ type: 'pair', pair: pair }, false);

        renderProtonationModel(currentProtonState || 'none');

        if (autoZoom) {
            zoomToCarboxylPair(pair, 500);
        } else {
            if (viewer) viewer.render();
        }
        highlightActiveSequence(pair.resi1, pair.resi2, pair.chain1);
        renderMeasurePresets();
        updateAutomatedGeometricTelemetry(pair);
        updateDensityValidationInspector(pair);
        try {
            if (typeof emitFocusDensityTelemetry === 'function') {
                emitFocusDensityTelemetry(`${pair.resn1}${pair.resi1}···${pair.resn2}${pair.resi2} (${pair.chain1})`, null, pair);
            }
        } catch (_) {}
        if (is2FoFcActive || isFoFcPosActive || isFoFcNegActive) {
            renderActiveDensitySurfaces();
        }
    }

    function findAtomsForResidue(chain, resi) {
        if (!viewer) return [];
        const resiStr = String(resi || '').trim();
        const resiNum = parseInt(resi, 10);
        const chainStr = String(chain || '').trim();

        // 1. Try with chain if present
        let atoms = [];
        if (chainStr) {
            atoms = viewer.selectedAtoms({ chain: chainStr, resi: resiStr }) || [];
            if (!atoms.length && !isNaN(resiNum)) {
                atoms = viewer.selectedAtoms({ chain: chainStr, resi: resiNum }) || [];
            }
        }

        // 2. Try without chain
        if (!atoms.length) {
            atoms = viewer.selectedAtoms({ resi: resiStr }) || [];
            if (!atoms.length && !isNaN(resiNum)) {
                atoms = viewer.selectedAtoms({ resi: resiNum }) || [];
            }
        }

        // 3. Fallback: inspect all selected atoms manually
        if (!atoms.length) {
            const all = viewer.selectedAtoms({}) || [];
            atoms = all.filter(a => {
                const aResi = String(a.resi || '').trim();
                const aChain = String(a.chain || '').trim();
                const resiMatch = (aResi === resiStr || (!isNaN(resiNum) && parseInt(aResi, 10) === resiNum));
                const chainMatch = (!chainStr || !aChain || aChain.toUpperCase() === chainStr.toUpperCase());
                return resiMatch && chainMatch;
            });
        }
        return atoms;
    }

    function safeZoomToAtoms(atomsOrSel, animDuration = 600) {
        if (!viewer) return;
        try {
            if (atomsOrSel && atomsOrSel.resi) {
                viewer.zoomTo(atomsOrSel, animDuration);
                applyDepthCueingAndContrast();
                viewer.render();
                if (animDuration > 0) {
                    setTimeout(() => {
                        applyDepthCueingAndContrast();
                        if (viewer) viewer.render();
                    }, animDuration + 50);
                }
                return;
            }

            let atoms = [];
            if (Array.isArray(atomsOrSel)) {
                atoms = atomsOrSel;
            } else if (atomsOrSel && typeof atomsOrSel === 'object') {
                if (typeof atomsOrSel.x === 'number' && !isNaN(atomsOrSel.x)) {
                    atoms = [atomsOrSel];
                } else {
                    atoms = viewer.selectedAtoms(atomsOrSel) || [];
                }
            }

            const resis = Array.from(new Set((atoms || []).map(a => parseInt(a.resi, 10)).filter(r => !isNaN(r))));
            if (resis.length) {
                const chains = Array.from(new Set((atoms || []).map(a => a.chain).filter(Boolean)));
                if (chains.length === 1) {
                    viewer.zoomTo({ chain: chains[0], resi: resis }, animDuration);
                } else {
                    viewer.zoomTo({ resi: resis }, animDuration);
                }
                applyDepthCueingAndContrast();
                viewer.render();
                if (animDuration > 0) {
                    setTimeout(() => {
                        applyDepthCueingAndContrast();
                        if (viewer) viewer.render();
                    }, animDuration + 50);
                }
                return;
            }

            viewer.zoomTo({}, animDuration);
            applyDepthCueingAndContrast();
            viewer.render();
            if (animDuration > 0) {
                setTimeout(() => {
                    applyDepthCueingAndContrast();
                    if (viewer) viewer.render();
                }, animDuration + 50);
            }
        } catch (err) {
            console.warn('[CarboxMol] safeZoomToAtoms fallback:', err);
            try {
                viewer.zoomTo({}, animDuration);
                applyDepthCueingAndContrast();
                viewer.render();
            } catch (e) {}
        }
    }

    // ─── Crystallographic Atom-Level Depth Cueing & Focal Contrast Engine ───────
    const CHAIN_PALETTE = {
        A: '#22c55e', // Emerald Green
        B: '#06b6d4', // Cyan
        C: '#a855f7', // Purple
        D: '#f59e0b', // Amber
        E: '#ec4899', // Pink
        F: '#3b82f6', // Royal Blue
        G: '#14b8a6', // Teal
        H: '#e11d48'  // Rose
    };

    function getResidueTypeColor(resn) {
        const r = String(resn || '').toUpperCase().trim();
        if (['ASP', 'GLU'].includes(r)) return '#ef4444'; // Acidic Red
        if (['LYS', 'ARG', 'HIS'].includes(r)) return '#3b82f6'; // Basic Blue
        if (['SER', 'THR', 'ASN', 'GLN', 'TYR', 'CYS'].includes(r)) return '#10b981'; // Polar Green
        if (['ALA', 'VAL', 'LEU', 'ILE', 'MET', 'PHE', 'TRP', 'PRO', 'GLY'].includes(r)) return '#f59e0b'; // Hydrophobic Amber
        return '#64748b';
    }

    function getRainbowColor(resi, maxResi = 450) {
        const h = Math.max(0, Math.min(300, (Number(resi || 0) / maxResi) * 300));
        const s = 0.85, l = 0.55;
        const c = (1 - Math.abs(2 * l - 1)) * s;
        const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
        const m = l - c / 2;
        let r = 0, g = 0, b = 0;
        if (h < 60) { r = c; g = x; b = 0; }
        else if (h < 120) { r = x; g = c; b = 0; }
        else if (h < 180) { r = 0; g = c; b = x; }
        else if (h < 240) { r = 0; g = x; b = c; }
        else { r = x; g = 0; b = c; }
        const red = Math.round((r + m) * 255);
        const green = Math.round((g + m) * 255);
        const blue = Math.round((b + m) * 255);
        return '#' + ((1 << 24) + (red << 16) + (green << 8) + blue).toString(16).slice(1);
    }

    function getActiveFocalCenter() {
        if (currentFocusTarget) {
            if (currentFocusTarget.type === 'atom' && currentFocusTarget.atom) {
                const a = currentFocusTarget.atom;
                return {
                    type: 'atom',
                    x: Number(a.x || 0),
                    y: Number(a.y || 0),
                    z: Number(a.z || 0),
                    targetAtom: a,
                    r1: parseInt(a.resi, 10),
                    r2: -999,
                    c1: String(a.chain || '').trim().toUpperCase(),
                    c2: ''
                };
            }
            if (currentFocusTarget.type === 'residue' || currentFocusTarget.type === 'ligand') {
                const rNum = parseInt(currentFocusTarget.resi, 10);
                const cStr = String(currentFocusTarget.chain || '').trim().toUpperCase();
                const resnStr = String(currentFocusTarget.resn || '').trim().toUpperCase();
                let atoms = findAtomsForResidue(cStr, currentFocusTarget.resi);
                if (resnStr && atoms.length) {
                    const matchResn = atoms.filter(a => String(a.resn || '').trim().toUpperCase() === resnStr);
                    if (matchResn.length) atoms = matchResn;
                }
                if (atoms && atoms.length) {
                    let sx = 0, sy = 0, sz = 0;
                    atoms.forEach(at => {
                        sx += Number(at.x || 0);
                        sy += Number(at.y || 0);
                        sz += Number(at.z || 0);
                    });
                    return {
                        type: 'residue',
                        x: sx / atoms.length,
                        y: sy / atoms.length,
                        z: sz / atoms.length,
                        r1: rNum,
                        r2: -999,
                        c1: cStr,
                        c2: '',
                        resn: resnStr
                    };
                }
            }
            if (currentFocusTarget.type === 'pair' && currentFocusTarget.pair) {
                const pair = currentFocusTarget.pair;
                if (pair.bestO1 && pair.bestO2) {
                    return {
                        type: 'pair',
                        x: (Number(pair.bestO1.x) + Number(pair.bestO2.x)) / 2.0,
                        y: (Number(pair.bestO1.y) + Number(pair.bestO2.y)) / 2.0,
                        z: (Number(pair.bestO1.z) + Number(pair.bestO2.z)) / 2.0,
                        r1: parseInt(pair.resi1, 10),
                        r2: parseInt(pair.resi2, 10),
                        c1: String(pair.chain1 || '').trim().toUpperCase(),
                        c2: String(pair.chain2 || '').trim().toUpperCase()
                    };
                }
                if (pair.resi1 && pair.resi2) {
                    const r1 = parseInt(pair.resi1, 10);
                    const r2 = parseInt(pair.resi2, 10);
                    const a1 = findAtomsForResidue(pair.chain1, pair.resi1);
                    const a2 = findAtomsForResidue(pair.chain2, pair.resi2);
                    if (a1 && a1.length && a2 && a2.length) {
                        return {
                            type: 'pair',
                            x: (Number(a1[0].x) + Number(a2[0].x)) / 2.0,
                            y: (Number(a1[0].y) + Number(a2[0].y)) / 2.0,
                            z: (Number(a1[0].z) + Number(a2[0].z)) / 2.0,
                            r1: r1,
                            r2: r2,
                            c1: String(pair.chain1 || '').trim().toUpperCase(),
                            c2: String(pair.chain2 || '').trim().toUpperCase()
                        };
                    }
                }
            }
        }

        const pair = (discoveredPairs && discoveredPairs.length) ? discoveredPairs[activePairIdx] : null;
        if (pair) {
            if (pair.bestO1 && pair.bestO2) {
                return {
                    type: 'pair',
                    x: (Number(pair.bestO1.x) + Number(pair.bestO2.x)) / 2.0,
                    y: (Number(pair.bestO1.y) + Number(pair.bestO2.y)) / 2.0,
                    z: (Number(pair.bestO1.z) + Number(pair.bestO2.z)) / 2.0,
                    r1: parseInt(pair.resi1, 10),
                    r2: parseInt(pair.resi2, 10),
                    c1: String(pair.chain1 || '').trim().toUpperCase(),
                    c2: String(pair.chain2 || '').trim().toUpperCase()
                };
            }
            if (pair.resi1 && pair.resi2) {
                const r1 = parseInt(pair.resi1, 10);
                const r2 = parseInt(pair.resi2, 10);
                const a1 = findAtomsForResidue(pair.chain1, pair.resi1);
                const a2 = findAtomsForResidue(pair.chain2, pair.resi2);
                if (a1 && a1.length && a2 && a2.length) {
                    return {
                        type: 'pair',
                        x: (Number(a1[0].x) + Number(a2[0].x)) / 2.0,
                        y: (Number(a1[0].y) + Number(a2[0].y)) / 2.0,
                        z: (Number(a1[0].z) + Number(a2[0].z)) / 2.0,
                        r1: r1,
                        r2: r2,
                        c1: String(pair.chain1 || '').trim().toUpperCase(),
                        c2: String(pair.chain2 || '').trim().toUpperCase()
                    };
                }
            }
        }
        if (viewer && viewer.rotationGroup && viewer.rotationGroup.position) {
            return {
                type: 'viewer',
                x: -viewer.rotationGroup.position.x || 0,
                y: -viewer.rotationGroup.position.y || 0,
                z: -viewer.rotationGroup.position.z || 0,
                r1: -999,
                r2: -999,
                c1: '',
                c2: ''
            };
        }
        return { type: 'origin', x: 0, y: 0, z: 0, r1: -999, r2: -999, c1: '', c2: '' };
    }

    // Coot-dark crystallographic metal & ion palette (unlisted metals use neutral grey)
    const METAL_ELEMENT_COLORS = {
        MG: '#c0c0c0', CA: '#ffffff', MN: '#ff90c0', FE: '#a03000', NI: '#00ff80', CL: '#a0ff60',
        ZN: '#a0a0a0', CU: '#a0a0a0', CO: '#a0a0a0', CD: '#a0a0a0', NA: '#a0a0a0', K: '#a0a0a0',
        HG: '#a0a0a0', PT: '#a0a0a0'
    };

    function getDepthAtomColor(atom) {
        if (!atom) return '#22c55e';
        let elem = String(atom.elem || '').trim().toUpperCase();
        if (!elem && atom.atom) elem = String(atom.atom).trim().charAt(0).toUpperCase();
        if (!elem && atom.name) elem = String(atom.name).trim().charAt(0).toUpperCase();
        if (!elem) elem = 'C';

        const center = getActiveFocalCenter();
        const aResi = parseInt(atom.resi, 10);
        const aChain = String(atom.chain || 'A').trim().toUpperCase();
        const aname = String(atom.atom || atom.name || '').trim().toUpperCase();

        let isFocused = false;
        let isResidueFocused = false;
        if (center.type === 'atom') {
            const targetAname = String(center.targetAtom?.atom || center.targetAtom?.name || '').trim().toUpperCase();
            if (aResi === center.r1 && (!center.c1 || aChain === center.c1)) {
                isResidueFocused = true;
                if (!targetAname || aname === targetAname) {
                    isFocused = true;
                }
            }
        } else if (center.type === 'residue' || center.type === 'ligand') {
            const aResn = String(atom.resn || '').trim().toUpperCase();
            const matchesResn = !center.resn || aResn === center.resn;
            if ((aResi === center.r1 || String(atom.resi).trim() === String(center.r1)) && (!center.c1 || aChain === center.c1) && matchesResn) {
                isFocused = true;
                isResidueFocused = true;
            }
        } else {
            // Active pair or default
            if ((aResi === center.r1 && (!center.c1 || aChain === center.c1)) ||
                (aResi === center.r2 && (!center.c2 || aChain === center.c2))) {
                isFocused = true;
                isResidueFocused = true;
            }
        }

        // Determine base color according to stickColorScheme & element
        let baseColor;
        if ((isFocused || isResidueFocused) && whiteFocusEnabled) {
            // White Focus for focused entity: pure crisp white carbons, glowing heteroatoms
            if (elem === 'C') baseColor = '#ffffff';
            else if (elem === 'O') baseColor = '#ff2d55';
            else if (elem === 'N') baseColor = '#38bdf8';
            else if (elem === 'S') baseColor = '#facc15';
            else if (METAL_ELEMENT_COLORS[elem]) baseColor = METAL_ELEMENT_COLORS[elem];
            else baseColor = '#c084fc';
        } else {
            // Crystallographic element palette calibrated for pure black #000000 & Coot cobalt #3362b2 mesh
            if (elem === 'O') {
                baseColor = '#f24984'; // Soft rose-pink oxygens (clean separation from -Fo-Fc burgundy)
            } else if (elem === 'N') {
                baseColor = '#7eaafb'; // Calm periwinkle sky-blue nitrogens
            } else if (elem === 'S') {
                baseColor = '#45e858'; // Crisp crystallographic sulfur green
            } else if (elem === 'P') {
                baseColor = '#ffc040'; // Amber phosphorus
            } else if (METAL_ELEMENT_COLORS[elem]) {
                baseColor = METAL_ELEMENT_COLORS[elem]; // Coot-dark crystallographic metal / ion palette
            } else if (elem === 'H') {
                baseColor = '#c8cfd8'; // Muted silver
            } else {
                // Carbon (and other elements) colored by selected stick color scheme:
                if (stickColorScheme === 'spectrum') {
                    baseColor = getRainbowColor(aResi, 450);
                } else if (stickColorScheme === 'type') {
                    baseColor = getResidueTypeColor(atom.resn);
                } else {
                    // Coot-calibrated warm olive-gold carbons (zero glare behind blue density mesh)
                    baseColor = '#c4bf24';
                }
            }
        }

        // Focused entity is ALWAYS 100% full foreground brightness and crisp illumination
        if (isFocused || isResidueFocused) {
            return baseColor;
        }

        // If Depth Fog / Depth Cueing is disabled, keep uniform full brightness
        if (!depthCueingEnabled) {
            return baseColor;
        }

        // Subtle radial highlight (true Z-depth fog into pure black is handled natively on GPU by setSlabAndFog)
        const ax = Number(atom.x || 0);
        const ay = Number(atom.y || 0);
        const az = Number(atom.z || 0);
        const dx = ax - center.x;
        const dy = ay - center.y;
        const dz = az - center.z;
        const dist = Math.sqrt(dx * dx + dy * dy + dz * dz);

        // Keep entire close-up focal viewport (~12 Å) at full foreground clarity; GPU Z-fog drives smooth depth cueing
        const rNear = 12.0;
        const rFar = Math.max(24.0, 56.0 - depthContrastLevel * 28.0);

        if (dist <= rNear) {
            return baseColor;
        }

        const u = Math.min(1.0, (dist - rNear) / (rFar - rNear));
        const hermite = u * u * (3.0 - 2.0 * u);
        const maxDim = Math.min(0.14, 0.04 + depthContrastLevel * 0.10);
        const t = hermite * maxDim;

        // Pure obsidian black background: #000000
        const hex = parseInt(baseColor.replace('#', ''), 16);
        const r = (hex >> 16) & 255;
        const g = (hex >> 8) & 255;
        const b = hex & 255;

        const finalR = Math.round(r * (1 - t));
        const finalG = Math.round(g * (1 - t));
        const finalB = Math.round(b * (1 - t));

        return '#' + ((1 << 24) + (finalR << 16) + (finalG << 8) + finalB).toString(16).slice(1);
    }

    // ─── Crystallographic Depth Cueing & Contrast Engine ────────────────────────
    function applyDepthCueingAndContrast(customNear = null, customFar = null) {
        if (!viewer) return;
        try {
            const slabRange = document.getElementById('studio-slab-range');
            const slabVal = document.getElementById('studio-slab-val');
            const userSlab = slabRange ? parseInt(slabRange.value, 10) : DEFAULT_SLAB_DEPTH_A;

            if (!depthCueingEnabled) {
                try {
                    if (typeof viewer.enableFog === 'function') viewer.enableFog(false);
                    if (viewer.config) viewer.config.disableFog = true;
                } catch (e) {}

                applyAsymmetricSlab(userSlab);
                if (slabVal) slabVal.textContent = userSlab >= 100 ? '100% (Full Depth)' : `${userSlab} Å`;
                return;
            }

            // Depth Cueing Enabled: Pure obsidian black #000000 + linear GPU slab-calibrated fog
            try {
                if (typeof viewer.enableFog === 'function') viewer.enableFog(true);
                if (viewer.config) viewer.config.disableFog = false;
            } catch (e) {}

            try {
                if (viewer.setBackgroundColor) viewer.setBackgroundColor('#000000');
                if (viewer.scene && viewer.scene.fog && viewer.scene.fog.color && typeof viewer.scene.fog.color.setHex === 'function') {
                    viewer.scene.fog.color.setHex(0x000000);
                }
            } catch (e) {}

            applyAsymmetricSlab(userSlab);
            if (slabVal) slabVal.textContent = userSlab >= 100 ? '100% (Full Depth)' : `${userSlab} Å`;

            if (typeof viewer.setSlabAndFog === 'function') {
                viewer.setSlabAndFog();
            }
        } catch (e) {
            console.warn('applyDepthCueingAndContrast error:', e);
        }
    }

    function zoomToCarboxylPair(pair, animDuration = 500) {
        if (!viewer || !pair) return;
        try {
            currentFocusTarget = { type: 'pair', pair: pair };
            const focal = getPairFocalCoords(pair);
            if (focal) {
                const label = `${pair.resn1 || 'ASP'}${pair.resi1} · ${pair.resn2 || 'GLU'}${pair.resi2} (${pair.chain1 || 'A'})`;
                currentRotationPivot = { x: focal.x, y: focal.y, z: focal.z, label };
                currentRotationPivotCoord = { x: focal.x, y: focal.y, z: focal.z };
                const hudVal = document.getElementById('studio-rotation-pivot-val');
                if (hudVal) hudVal.textContent = label;
            }

            const atoms1 = findAtomsForResidue(pair.chain1, pair.resi1);
            const atoms2 = findAtomsForResidue(pair.chain2, pair.resi2);
            const pairAtoms = [...atoms1, ...atoms2];

            if (focal && pairAtoms.length > 0 && viewer.rotationGroup) {
                const camZ = viewer.CAMERA_Z || 150;
                const fovDeg = viewer.fov || 20;
                const tanHalf = Math.tan((Math.PI * fovDeg) / 360) || 0.176327;
                let maxR2 = 25;
                for (let i = 0; i < pairAtoms.length; i++) {
                    const a = pairAtoms[i];
                    const dx = Number(a.x) - focal.x;
                    const dy = Number(a.y) - focal.y;
                    const dz = Number(a.z) - focal.z;
                    const d2 = dx * dx + dy * dy + dz * dz;
                    if (d2 > maxR2) maxR2 = d2;
                }
                const span = 2 * Math.sqrt(maxR2);
                let idealDist = (0.5 * span) / tanHalf;
                if (viewer.camera && viewer.camera.ortho) idealDist /= 1.45;
                idealDist = Math.max(17, Math.min(36, idealDist));
                const targetRotZ = camZ - idealDist;
                applyDepthCueingAndContrast();
                centerOnCoordinate(focal.x, focal.y, focal.z, animDuration > 0 ? animDuration : 0, targetRotZ, () => {
                    applyDepthCueingAndContrast();
                    if (is2FoFcActive || isFoFcPosActive || isFoFcNegActive) renderActiveDensitySurfaces();
                    if (viewer) viewer.render();
                });
            } else if (focal) {
                applyDepthCueingAndContrast();
                centerOnCoordinate(focal.x, focal.y, focal.z, animDuration > 0 ? animDuration : 0);
            } else {
                viewer.zoomTo({}, animDuration);
                applyDepthCueingAndContrast();
                viewer.render();
            }
        } catch (err) {
            console.warn('zoomToCarboxylPair fallback error:', err);
            try {
                viewer.zoomTo({}, 0);
                applyDepthCueingAndContrast();
                viewer.render();
            } catch (e) {}
        }
    }

    // ─── Crystallographic Refinement & Restraint Generators (js/studio/restraints-gen.js) ───
    let _restraintsMod = null;
    function getRestraintsMod() {
        if (!_restraintsMod) _restraintsMod = createRestraintGenerators(studioBridge);
        return _restraintsMod;
    }
    const generateCxlContent = (...a) => getRestraintsMod().generateCxlContent(...a);
    const generateXrayRestraintContent = (...a) => getRestraintsMod().generateXrayRestraintContent(...a);
    const generateCryoemRestraintContent = (...a) => getRestraintsMod().generateCryoemRestraintContent(...a);
    const generateCcp4Content = (...a) => getRestraintsMod().generateCcp4Content(...a);
    const updateRefinementDisplay = (...a) => getRestraintsMod().updateRefinementDisplay(...a);
    const updateDatabaseRegistry = (...a) => getRestraintsMod().updateDatabaseRegistry(...a);
    const openRefineModal = (...a) => getRestraintsMod().openRefineModal(...a);
    const closeRefineModal = (...a) => getRestraintsMod().closeRefineModal(...a);
    const updateModalRefinePreview = (...a) => getRestraintsMod().updateModalRefinePreview(...a);
    const downloadRefinementFile = (...a) => getRestraintsMod().downloadRefinementFile(...a);

    // ─── Protonation State Modeling Engine (Full Two-Way Real 3D Toggle) ────────
    function renderProtonationModel(state) {
        currentProtonState = state;
        if (!viewer) return;

        // Sync pill buttons (active only if state matches dataset.state)
        document.querySelectorAll('.studio-pill[data-state]').forEach(pill => {
            pill.classList.toggle('active', state !== null && pill.dataset.state === state);
        });
        safeSet('studio-active-state-badge', state === null ? 'None' : (state === 'none' ? 'Bare Native' : state.toUpperCase()));

        // 1. Clean up ALL previous custom 3Dmol shapes & labels in the WebGL scene
        try {
            viewer.removeAllShapes();
            viewer.removeAllLabels();
        } catch (e) {}

        // 2. Base Macromolecular Representation (Backbone Cartoon Ribbon + Nucleic Acids)
        if (showCartoon) {
            const hasDensity = Boolean(is2FoFcActive || isFoFcPosActive || isFoFcNegActive);
            const ribbonOpacity = hasDensity
                ? 0.24
                : (depthCueingEnabled ? Math.max(0.50, 0.80 - depthContrastLevel * 0.20) : 0.85);
            const cartoonSpec = showBFactor
                ? { colorscheme: 'b', opacity: ribbonOpacity }
                : (stickColorScheme === 'spectrum'
                    ? { color: 'spectrum', opacity: ribbonOpacity }
                    : (stickColorScheme === 'type'
                        ? { colorscheme: 'secondary', opacity: ribbonOpacity }
                        : { color: 'spectrum', opacity: ribbonOpacity }));
            viewer.setStyle({}, {
                cartoon: cartoonSpec
            });
            // Ensure nucleic acids (RNA / DNA) are clearly rendered with slender bonds
            viewer.addStyle({ resn: ['A', 'C', 'G', 'U', 'DA', 'DC', 'DG', 'DT', 'I', 'DI'] }, {
                stick: { colorfunc: getDepthAtomColor, radius: 0.14 },
                sphere: { colorfunc: getDepthAtomColor, radius: 0.15, quality: 4 }
            });
        } else {
            viewer.setStyle({}, {});
        }

        // All amino acid sidechains & atoms across the entire protein (sleek 0.08Å single cylindrical sticks)
        if ((showAllSidechains || showAllAtoms) && !showLines) {
            const rad = (showAllAtoms ? 0.088 : 0.08) * stickRadiusScale;
            viewer.addStyle({ hetflag: false }, {
                stick: showBFactor
                    ? { colorscheme: 'b', radius: rad, singleBonds: true }
                    : { colorfunc: getDepthAtomColor, radius: rad, singleBonds: true },
                sphere: showBFactor
                    ? { colorscheme: 'b', radius: rad * 0.94, quality: 4 }
                    : { colorfunc: getDepthAtomColor, radius: rad * 0.94, quality: 4 }
            });
        }

        // Crystallographic Wireframe Lines (excluding solvent waters)
        if (showLines) {
            viewer.addStyle({ not: { resn: WATER_RESNAMES } }, {
                line: showBFactor
                    ? { colorscheme: 'b', linewidth: 1.8 }
                    : { colorfunc: getDepthAtomColor, linewidth: 1.8 }
            });
        }

        // Spacefill CPK Spheres (excluding solvent waters)
        if (showSpheres) {
            viewer.addStyle({ not: { resn: WATER_RESNAMES } }, {
                sphere: showBFactor
                    ? { colorscheme: 'b', scale: 0.24, quality: 3 }
                    : { colorfunc: getDepthAtomColor, scale: 0.24, quality: 3 }
            });
        }

        // Organic Heterogens/Ligands (2:1 Ball-and-Stick: 0.38Å/0.19Å) vs Metal Ions (0.31Å sphere + sleek 0.041Å coord sticks)
        const METAL_ELEM_LIST = ['MG', 'CA', 'ZN', 'FE', 'MN', 'NA', 'CL', 'K', 'CU', 'CO', 'NI', 'CD', 'HG', 'PT', 'SR', 'BA', 'AU', 'PB'];
        const ligStickRad = 0.19 * stickRadiusScale;
        const ligBallRad = 0.38 * stickRadiusScale;
        const metalStickRad = 0.041 * stickRadiusScale;
        const metalBallRad = 0.31 * stickRadiusScale;
        viewer.addStyle({ hetflag: true, not: { resn: WATER_RESNAMES } }, {
            stick: showBFactor
                ? { colorscheme: 'b', radius: ligStickRad }
                : { colorfunc: getDepthAtomColor, radius: ligStickRad },
            sphere: showBFactor
                ? { colorscheme: 'b', radius: ligBallRad, quality: 6 }
                : { colorfunc: getDepthAtomColor, radius: ligBallRad, quality: 6 }
        });
        viewer.addStyle({ hetflag: true, not: { resn: WATER_RESNAMES }, elem: METAL_ELEM_LIST }, {
            stick: showBFactor
                ? { colorscheme: 'b', radius: metalStickRad }
                : { colorfunc: getDepthAtomColor, radius: metalStickRad },
            sphere: showBFactor
                ? { colorscheme: 'b', radius: metalBallRad, quality: 6 }
                : { colorfunc: getDepthAtomColor, radius: metalBallRad, quality: 6 }
        });
        viewer.addStyle({ hetflag: true, not: { resn: WATER_RESNAMES }, atom: METAL_ELEM_LIST }, {
            stick: showBFactor
                ? { colorscheme: 'b', radius: metalStickRad }
                : { colorfunc: getDepthAtomColor, radius: metalStickRad },
            sphere: showBFactor
                ? { colorscheme: 'b', radius: metalBallRad, quality: 6 }
                : { colorfunc: getDepthAtomColor, radius: metalBallRad, quality: 6 }
        });

        // Render Unit Cell wireframe if enabled
        if (showUnitCell) {
            renderUnitCellBox();
        }

        // Render Real-Time Crystallographic Symmetry Mates if enabled ('I' shortcut)
        if (showSymmetryMates) {
            renderActiveSymmetryMates();
        } else {
            clearSymmetryMateShapes();
        }

        // 3. Highlight Focused Atom, Residue, Ligand, or Metal Ion (never inflate metal sphere/coord sticks)
        if (currentFocusTarget && currentFocusTarget.type === 'atom' && currentFocusTarget.atom) {
            const a = currentFocusTarget.atom;
            const aResi = parseInt(a.resi, 10);
            const aSel = a.chain ? { chain: a.chain, resi: [aResi] } : { resi: [aResi] };
            const aElem = String(a.elem || a.atom || '').trim().toUpperCase();
            const aResn = String(a.resn || '').trim().toUpperCase();
            const isMetal = METAL_ELEM_LIST.includes(aElem) || METAL_ELEM_LIST.includes(aResn);
            if (isMetal) {
                viewer.addStyle(aSel, {
                    stick: { colorfunc: getDepthAtomColor, radius: metalStickRad },
                    sphere: { colorfunc: getDepthAtomColor, radius: metalBallRad, quality: 6 }
                });
            } else if (a.hetflag && !WATER_RESNAMES.includes(aResn)) {
                viewer.addStyle(aSel, {
                    stick: { colorfunc: getDepthAtomColor, radius: ligStickRad },
                    sphere: { colorfunc: getDepthAtomColor, radius: ligBallRad, quality: 6 }
                });
            } else {
                const fRad = 0.088 * stickRadiusScale;
                viewer.addStyle(aSel, {
                    stick: { colorfunc: getDepthAtomColor, radius: fRad, singleBonds: true }
                });
            }
        } else if (currentFocusTarget && (currentFocusTarget.type === 'residue' || currentFocusTarget.type === 'ligand')) {
            const rNum = parseInt(currentFocusTarget.resi, 10);
            const cStr = String(currentFocusTarget.chain || '').trim().toUpperCase();
            const resnStr = String(currentFocusTarget.resn || '').trim().toUpperCase();
            const rSel = cStr ? { chain: cStr, resi: [rNum, String(rNum)] } : { resi: [rNum, String(rNum)] };
            if (resnStr) rSel.resn = resnStr;
            const targetAtoms = viewer.selectedAtoms(rSel) || [];
            const isMetalTarget = METAL_ELEM_LIST.includes(resnStr) || (targetAtoms.length === 1 && METAL_ELEM_LIST.includes(String(targetAtoms[0].elem || '').trim().toUpperCase()));
            const isHetLigand = !isMetalTarget && (currentFocusTarget.type === 'ligand' ||
                (targetAtoms.length > 0 && targetAtoms.every(at => at.hetflag) && !WATER_RESNAMES.includes(resnStr)));
            if (isMetalTarget) {
                viewer.addStyle(rSel, {
                    stick: { colorfunc: getDepthAtomColor, radius: metalStickRad, singleBonds: true },
                    sphere: { colorfunc: getDepthAtomColor, radius: metalBallRad, quality: 6 }
                });
            } else if (isHetLigand) {
                viewer.addStyle(rSel, {
                    stick: { colorfunc: getDepthAtomColor, radius: ligStickRad },
                    sphere: { colorfunc: getDepthAtomColor, radius: ligBallRad, quality: 6 }
                });
            } else {
                const fRad = 0.09 * stickRadiusScale;
                viewer.addStyle(rSel, {
                    stick: { colorfunc: getDepthAtomColor, radius: fRad, singleBonds: true }
                });
            }
        }

        // 3b. Persistent crystallographic label on the selected focus atom
        if (showPairLabels && currentFocusTarget && currentFocusTarget.type === 'atom' && currentFocusTarget.atom) {
            const fa = currentFocusTarget.atom;
            const fx = Number(fa.x), fy = Number(fa.y), fz = Number(fa.z);
            const faResn = String(fa.resn || '').trim().toUpperCase();
            const faChain = String(fa.chain || '').trim().toUpperCase();
            const faResi = parseInt(fa.resi, 10);
            const ap = discoveredPairs && discoveredPairs[activePairIdx];
            const inActivePair = Boolean(ap && (
                (parseInt(ap.resi1, 10) === faResi && String(ap.chain1 || '').trim().toUpperCase() === faChain) ||
                (parseInt(ap.resi2, 10) === faResi && String(ap.chain2 || '').trim().toUpperCase() === faChain)
            ));
            if (isFinite(fx) && isFinite(fy) && isFinite(fz) && faResn !== 'MEAS' && !inActivePair) {
                const isHetLigFocus = Boolean(fa.hetflag && !WATER_RESNAMES.includes(faResn));
                const faName = String(fa.atom || fa.name || fa.elem || '').trim().toUpperCase();
                try {
                    viewer.addLabel(`${faResn} ${faChain || 'A'}:${fa.resi} · ${faName}`, {
                        position: { x: fx + 0.35, y: fy + (isHetLigFocus ? 0.32 : 0.24), z: fz },
                        fontSize: 11,
                        font: 'JetBrains Mono, monospace',
                        fontColor: '#f8fafc',
                        backgroundOpacity: 0,
                        borderThickness: 0,
                        inFront: true
                    });
                } catch (_) {}
            }
        }

        // 4. Highlight Surrounding 5.0Å Polymer Pocket Residues in sticks (never shrink ligand Ball-and-Stick)
        if (showPocket) {
            const focalCenter = getActiveFocalCenter();
            if (focalCenter && (focalCenter.type === 'atom' || focalCenter.type === 'residue') && focalCenter.r1 > 0) {
                const pocketSel = focalCenter.c1 ? { chain: focalCenter.c1, resi: focalCenter.r1 } : { resi: focalCenter.r1 };
                const pRad = 0.082 * stickRadiusScale;
                viewer.addStyle({ within: { distance: 5.0, sel: pocketSel }, hetflag: false, not: { resn: WATER_RESNAMES } }, {
                    stick: showBFactor
                        ? { colorscheme: 'b', radius: pRad, singleBonds: true }
                        : { colorfunc: getDepthAtomColor, radius: pRad, singleBonds: true }
                });
            }
        }

        if (!discoveredPairs.length || !discoveredPairs[activePairIdx]) {
            if (!showCartoon && !showAllSidechains && !showAllAtoms && !showLines && !showSpheres) {
                const bRad = 0.082 * stickRadiusScale;
                viewer.setStyle({ hetflag: false, not: { resn: WATER_RESNAMES } }, {
                    stick: showBFactor
                        ? { colorscheme: 'b', radius: bRad, singleBonds: true }
                        : { colorfunc: getDepthAtomColor, radius: bRad, singleBonds: true }
                });
            }
            // Solvent Waters (glossy 3D rose-pink spheres when enabled; auto-displayed if pure solvent box)
            const allAtomsInScene = viewer.selectedAtoms({}) || [];
            const hasNonWater = allAtomsInScene.some(a => !WATER_RESNAMES.includes(String(a.resn || '').trim().toUpperCase()));
            if (showWaters || !hasNonWater) {
                const waterStyle = showBFactor
                    ? { sphere: { colorscheme: 'b', radius: 0.23 * stickRadiusScale, quality: 6 } }
                    : { sphere: { color: '#f25c93', radius: 0.23 * stickRadiusScale, quality: 6 } };
                viewer.setStyle({ resn: WATER_RESNAMES }, waterStyle);
                viewer.setStyle({ hetflag: true, resn: WATER_RESNAMES }, waterStyle);
                if (!hasNonWater) {
                    viewer.setStyle({}, waterStyle);
                }
            } else {
                viewer.setStyle({ resn: WATER_RESNAMES }, {});
                viewer.setStyle({ hetflag: true, resn: WATER_RESNAMES }, {});
            }
            reRenderActiveMeasurements();
            if (showBlobMarkers && discoveredBlobs.length) {
                try { renderBlobMarkers(); } catch (_) {}
            }
            if (is2FoFcActive || isFoFcPosActive || isFoFcNegActive) {
                renderActiveDensitySurfaces();
            }
            enableAtomClickInteraction();
            applyDepthCueingAndContrast();
            viewer.render();
            return;
        }

        const pair = discoveredPairs[activePairIdx];
        const resn1 = pair.resn1 || (pair.res1_name || 'ASP');
        const resn2 = pair.resn2 || (pair.res2_name || 'GLU');

        const atoms1 = findAtomsForResidue(pair.chain1, pair.resi1);
        const atoms2 = findAtomsForResidue(pair.chain2, pair.resi2);

        const r1 = parseInt(pair.resi1, 10);
        const r2 = parseInt(pair.resi2, 10);
        const resis = [r1, r2].filter(r => !isNaN(r));

        if (showPocket && resis.length) {
            const pocketSels = [];
            if (!isNaN(r1)) pocketSels.push(pair.chain1 ? { chain: pair.chain1, resi: r1 } : { resi: r1 });
            if (!isNaN(r2)) pocketSels.push(pair.chain2 ? { chain: pair.chain2, resi: r2 } : { resi: r2 });
            const pRad = 0.086 * stickRadiusScale;
            viewer.addStyle({ within: { distance: 5.0, sel: pocketSels }, hetflag: false, not: { resn: WATER_RESNAMES } }, {
                stick: showBFactor
                    ? { colorscheme: 'b', radius: pRad, singleBonds: true }
                    : { colorfunc: getDepthAtomColor, radius: pRad, singleBonds: true }
            });
            viewer.addStyle({ within: { distance: 5.0, sel: pocketSels }, hetflag: false, not: { resn: WATER_RESNAMES } }, {
                sphere: showBFactor
                    ? { colorscheme: 'b', radius: pRad * 0.94, quality: 4 }
                    : { colorfunc: getDepthAtomColor, radius: pRad * 0.94, quality: 4 }
            });
            viewer.addStyle({ within: { distance: 5.0, sel: pocketSels }, hetflag: true, not: { resn: WATER_RESNAMES } }, {
                stick: showBFactor
                    ? { colorscheme: 'b', radius: ligStickRad }
                    : { colorfunc: getDepthAtomColor, radius: ligStickRad },
                sphere: showBFactor
                    ? { colorscheme: 'b', radius: ligBallRad, quality: 6 }
                    : { colorfunc: getDepthAtomColor, radius: ligBallRad, quality: 6 }
            });
            viewer.addStyle({ within: { distance: 5.0, sel: pocketSels }, hetflag: true, not: { resn: WATER_RESNAMES }, elem: METAL_ELEM_LIST }, {
                stick: { colorfunc: getDepthAtomColor, radius: metalStickRad },
                sphere: { colorfunc: getDepthAtomColor, radius: metalBallRad, quality: 6 }
            });
            viewer.addStyle({ within: { distance: 5.0, sel: pocketSels }, hetflag: true, not: { resn: WATER_RESNAMES }, atom: METAL_ELEM_LIST }, {
                stick: { colorfunc: getDepthAtomColor, radius: metalStickRad },
                sphere: { colorfunc: getDepthAtomColor, radius: metalBallRad, quality: 6 }
            });
        }

        // 5. Highlight Active Carboxyl Pair in slender high-precision sticks with twin C=O double bonds
        const isPairTarget = !currentFocusTarget || currentFocusTarget.type === 'pair' ||
            (currentFocusTarget.type === 'atom' && currentFocusTarget.atom &&
             (parseInt(currentFocusTarget.atom.resi, 10) === r1 || parseInt(currentFocusTarget.atom.resi, 10) === r2));
        const pairRadius = (whiteFocusEnabled ? 0.115 : 0.10) * stickRadiusScale;
        if (isPairTarget) {
            if (!isNaN(r1)) {
                const sel1 = pair.chain1 ? { chain: pair.chain1, resi: [r1] } : { resi: [r1] };
                viewer.addStyle(sel1, {
                    stick: showBFactor ? { colorscheme: 'b', radius: pairRadius, singleBonds: true } : { colorfunc: getDepthAtomColor, radius: pairRadius, singleBonds: true },
                    sphere: showBFactor ? { colorscheme: 'b', radius: pairRadius * 0.94, quality: 4 } : { colorfunc: getDepthAtomColor, radius: pairRadius * 0.94, quality: 4 }
                });
            }
            if (!isNaN(r2)) {
                const sel2 = pair.chain2 ? { chain: pair.chain2, resi: [r2] } : { resi: [r2] };
                viewer.addStyle(sel2, {
                    stick: showBFactor ? { colorscheme: 'b', radius: pairRadius, singleBonds: true } : { colorfunc: getDepthAtomColor, radius: pairRadius, singleBonds: true },
                    sphere: showBFactor ? { colorscheme: 'b', radius: pairRadius * 0.94, quality: 4 } : { colorfunc: getDepthAtomColor, radius: pairRadius * 0.94, quality: 4 }
                });
            }
            const oxyAtoms = ['OD1', 'OD2', 'OE1', 'OE2', 'O', 'OXT'];
            if (!isNaN(r1)) {
                const oxySel1 = pair.chain1 ? { chain: pair.chain1, resi: [r1], atom: oxyAtoms } : { resi: [r1], atom: oxyAtoms };
                viewer.addStyle(oxySel1, {
                    stick: { color: '#f24984', radius: pairRadius, singleBonds: true },
                    sphere: { color: '#f24984', radius: pairRadius * 0.94, quality: 4 }
                });
            }
            if (!isNaN(r2)) {
                const oxySel2 = pair.chain2 ? { chain: pair.chain2, resi: [r2], atom: oxyAtoms } : { resi: [r2], atom: oxyAtoms };
                viewer.addStyle(oxySel2, {
                    stick: { color: '#f24984', radius: pairRadius, singleBonds: true },
                    sphere: { color: '#f24984', radius: pairRadius * 0.94, quality: 4 }
                });
            }
        }

        // 4b. Solvent Waters (Glossy 3D Rose-Pink Spheres centered inside their 2Fo-Fc peaks)
        if (showWaters) {
            const waterStyle = showBFactor
                ? { sphere: { colorscheme: 'b', radius: 0.23 * stickRadiusScale, quality: 6 } }
                : { sphere: { color: '#f25c93', radius: 0.23 * stickRadiusScale, quality: 6 } };
            viewer.setStyle({ resn: WATER_RESNAMES }, waterStyle);
            viewer.setStyle({ hetflag: true, resn: WATER_RESNAMES }, waterStyle);
        } else {
            viewer.setStyle({ resn: WATER_RESNAMES }, {});
            viewer.setStyle({ hetflag: true, resn: WATER_RESNAMES }, {});
        }

        // 5. Query live atom coordinates from active 3Dmol model
        let liveO1 = null, liveO2 = null;
        try {
            const oxy1 = atoms1.filter(a => ['OD1', 'OD2', 'OE1', 'OE2', 'OXT', 'O'].includes(String(a.atom || a.name || '').toUpperCase()));
            const oxy2 = atoms2.filter(a => ['OD1', 'OD2', 'OE1', 'OE2', 'OXT', 'O'].includes(String(a.atom || a.name || '').toUpperCase()));

            let minD = 999.0;
            for (let o1 of oxy1) {
                for (let o2 of oxy2) {
                    const d = Math.hypot(Number(o1.x) - Number(o2.x), Number(o1.y) - Number(o2.y), Number(o1.z) - Number(o2.z));
                    if (d < minD) {
                        minD = d;
                        liveO1 = { x: Number(o1.x), y: Number(o1.y), z: Number(o1.z), atom: o1.atom || o1.name, resn: o1.resn, resi: o1.resi, chain: o1.chain };
                        liveO2 = { x: Number(o2.x), y: Number(o2.y), z: Number(o2.z), atom: o2.atom || o2.name, resn: o2.resn, resi: o2.resi, chain: o2.chain };
                    }
                }
            }

            if (!liveO1 && atoms1.length) {
                liveO1 = { x: Number(atoms1[0].x), y: Number(atoms1[0].y), z: Number(atoms1[0].z), atom: atoms1[0].atom || atoms1[0].name, resn: atoms1[0].resn, resi: atoms1[0].resi, chain: atoms1[0].chain };
            }
            if (!liveO2 && atoms2.length) {
                liveO2 = { x: Number(atoms2[0].x), y: Number(atoms2[0].y), z: Number(atoms2[0].z), atom: atoms2[0].atom || atoms2[0].name, resn: atoms2[0].resn, resi: atoms2[0].resi, chain: atoms2[0].chain };
            }
        } catch (e) {}

        const bestO1 = liveO1 || pair.bestO1;
        const bestO2 = liveO2 || pair.bestO2;

        // 6. Lightweight non-obstructing 3D labels (toggleable via 'Q' or Focus HUD 'Lbl [Q]')
        if (isPairTarget) {
            if (showPairLabels) {
                try {
                    if (atoms1.length) {
                        const a1 = atoms1.find(a => a.atom === 'CA') || atoms1[Math.floor(atoms1.length / 2)];
                        viewer.addLabel(`${resn1} ${pair.chain1 || 'A'}:${pair.resi1}`, {
                            position: { x: a1.x, y: a1.y + 0.62, z: a1.z },
                            fontSize: 9.5,
                            font: 'JetBrains Mono, monospace',
                            fontColor: '#fde68a',
                            backgroundColor: '#000000',
                            backgroundOpacity: 0.52,
                            borderColor: '#d97706',
                            borderThickness: 0.7,
                            inFront: true
                        });
                    }
                    if (atoms2.length) {
                        const a2 = atoms2.find(a => a.atom === 'CA') || atoms2[Math.floor(atoms2.length / 2)];
                        viewer.addLabel(`${resn2} ${pair.chain2 || 'A'}:${pair.resi2}`, {
                            position: { x: a2.x, y: a2.y + 0.62, z: a2.z },
                            fontSize: 9.5,
                            font: 'JetBrains Mono, monospace',
                            fontColor: '#fda4af',
                            backgroundColor: '#000000',
                            backgroundOpacity: 0.52,
                            borderColor: '#e11d48',
                            borderThickness: 0.7,
                            inFront: true
                        });
                    }
                } catch (e) {}
            }

            // 7. Base inter-carboxyl contact dashed 3D line & optional distance label
            if (bestO1 && bestO2) {
                drawDashedLine3D(viewer, bestO1, bestO2, '#f24b78', 0.036, 0.22, 0.16);
                if (showPairLabels) {
                    const midX = (bestO1.x + bestO2.x) / 2.0;
                    const midY = (bestO1.y + bestO2.y) / 2.0;
                    const midZ = (bestO1.z + bestO2.z) / 2.0;
                    const distVal = Math.hypot(bestO1.x - bestO2.x, bestO1.y - bestO2.y, bestO1.z - bestO2.z);
                    viewer.addLabel(`${distVal.toFixed(3)} Å`, {
                        position: { x: midX, y: midY + 0.45, z: midZ },
                        fontSize: 9.5,
                        font: 'JetBrains Mono, monospace',
                        fontColor: '#ffffff',
                        backgroundColor: '#6b0f2a',
                        backgroundOpacity: 0.62,
                        borderColor: '#f43f5e',
                        borderThickness: 0.7,
                        inFront: true
                    });
                }
            }

            // 7b. Polar H-Bond Network (<= 3.5 Å) if toggled on
            if (showHBonds && bestO1 && bestO2) {
                scanHydrogenBondNetwork(pair, bestO1, bestO2);
            } else {
                clearHBondShapes();
            }
        }

        // 8. Explicit Proton Placement & Electrostatic Models
        if (state === 'none' || !state) {
            // Raw native crystallographic coordinates (Clean View)
        } else if (state === 'anionic') {
            // Render explicit deprotonated carboxylate resonance electron halos & formal charge markers
            if (bestO1) {
                viewer.addSphere({
                    center: { x: bestO1.x, y: bestO1.y, z: bestO1.z },
                    radius: 0.26,
                    color: '#38bdf8',
                    opacity: 0.40,
                    wireframe: true
                });
            }
            if (bestO2) {
                viewer.addSphere({
                    center: { x: bestO2.x, y: bestO2.y, z: bestO2.z },
                    radius: 0.26,
                    color: '#38bdf8',
                    opacity: 0.40,
                    wireframe: true
                });
            }
            showToast('Modeled as Deprotonated Anionic Carboxylates (-COO⁻) with Electrostatic Repulsion', 'info');
        } else if (state === 'ash' || state === 'glh') {
            if (bestO1 && bestO2) {
                const isDonorO1 = (state === 'ash' && resn1.includes('ASP')) || (state === 'glh' && resn1.includes('GLU')) || (!resn1.includes('ASP') && !resn1.includes('GLU') && !resn2.includes('ASP') && !resn2.includes('GLU'));
                const donor = isDonorO1 ? bestO1 : bestO2;
                const acceptor = isDonorO1 ? bestO2 : bestO1;

                const dx = acceptor.x - donor.x, dy = acceptor.y - donor.y, dz = acceptor.z - donor.z;
                const len = Math.hypot(dx, dy, dz) || 1.0;

                const hx = donor.x + (dx / len) * 0.98;
                const hy = donor.y + (dy / len) * 0.98;
                const hz = donor.z + (dz / len) * 0.98;

                viewer.addSphere({
                    center: { x: hx, y: hy, z: hz },
                    radius: 0.14,
                    color: '#ffffff'
                });
                viewer.addCylinder({
                    start: { x: donor.x, y: donor.y, z: donor.z },
                    end:   { x: hx, y: hy, z: hz },
                    radius: 0.07,
                    color: '#ffffff',
                    fromCap: 1,
                    toCap: 1
                });
                viewer.addCylinder({
                    start: { x: hx, y: hy, z: hz },
                    end:   { x: acceptor.x, y: acceptor.y, z: acceptor.z },
                    radius: 0.05,
                    dashed: true,
                    color: '#10b981',
                    fromCap: 1,
                    toCap: 1
                });
                viewer.addLabel(`${state.toUpperCase()} H⁺ (0.98Å)`, {
                    fontSize: 10,
                    fontColor: '#ffffff',
                    backgroundColor: '#047857',
                    backgroundOpacity: 0.90,
                    inFront: true
                }, { x: hx, y: hy + 0.35, z: hz });

                showToast(`Modeled Localized Neutral ${state.toUpperCase()} (Proton placed at d(O-H) = 0.98 Å)`, 'success');
            }
        } else if (state === 'lbhb') {
            if (bestO1 && bestO2) {
                const hx = (bestO1.x + bestO2.x) / 2.0;
                const hy = (bestO1.y + bestO2.y) / 2.0;
                const hz = (bestO1.z + bestO2.z) / 2.0;

                viewer.addSphere({
                    center: { x: hx, y: hy, z: hz },
                    radius: 0.15,
                    color: '#38bdf8'
                });
                viewer.addCylinder({
                    start: { x: bestO1.x, y: bestO1.y, z: bestO1.z },
                    end:   { x: hx, y: hy, z: hz },
                    radius: 0.06,
                    dashed: true,
                    color: '#38bdf8'
                });
                viewer.addCylinder({
                    start: { x: hx, y: hy, z: hz },
                    end:   { x: bestO2.x, y: bestO2.y, z: bestO2.z },
                    radius: 0.06,
                    dashed: true,
                    color: '#f43f5e'
                });
                viewer.addLabel('Shared LBHB H⁺', {
                    fontSize: 10,
                    fontColor: '#ffffff',
                    backgroundColor: '#0284c7',
                    backgroundOpacity: 0.90,
                    inFront: true
                }, { x: hx, y: hy + 0.35, z: hz });

                showToast('Modeled Shared Low-Barrier Hydrogen Bond (LBHB)', 'success');
            }
        }

        // Re-render active measurement shapes & 3D labels
        reRenderActiveMeasurements();

        // Render active electron density maps if enabled
        renderActiveDensitySurfaces();

        // Ensure all atoms in the 3D scene remain interactively clickable & hoverable
        enableAtomClickInteraction();

        applyDepthCueingAndContrast();
        viewer.render();
    }

    // ─── Crystallographic Electron Density Engine (PDBe / EBI / CarboxMol) ──
    let activeDensityBuffer2FoFc = null;
    let activeDensityBufferFoFc = null;
    let activeDensityVolData2FoFc = null;
    let activeDensityVolDataFoFc = null;
    let activeDensityMesh2FoFc = null;
    let activeDensityMeshFoFcPos = null;
    let activeDensityMeshFoFcNeg = null;
    let densityContourSigma = 1.5; // Crystallographic 2mFo-DFc default (1.5σ)
    let densityPosDiffSigma = 3.0; // Positive Fo-Fc difference map contour level (+3.0σ)
    let densityNegDiffSigma = 3.0; // Negative Fo-Fc difference map contour level (-3.0σ)
    let densityScope = 'sphere'; // 'sphere' (15.0Å focal box covering full viewport), 'pocket' (4.5Å), 'residue' (2.0Å), or 'all'
    let densityMeshStyle = 'chicken-wire'; // 'chicken-wire' (orthogonal XY/YZ/XZ iso-lines) | 'surface' (3D Marching Cubes wireframe)
    let densityMapRadius = 15.0; // Wide crystallographic focal radius: 15.0Å unbroken density across viewport
    let densitySource = 'pdb-redo'; // Primary crystallographic source: PDB-REDO (https://pdb-redo.eu/)
    let is2FoFcActive = false;
    let isFoFcPosActive = false;
    let isFoFcNegActive = false;
    let isContourScrollMode = true; // Carbox Precision Density Contour Scroll Mode (default: true for rapid crystallographic adjustment)
    let densityLoadEpoch = 0;
    let activeDensityAbortController = null;
    let isDensityFetching = false;
    let cachedBcifMapBundle = null; // { pdbId, buf2FoFc, bufFoFc, sourceLabel }
    let inFlightBcifPromise = null; // { pdbId, promise }
    let cachedHist2FoFc = null;
    let cachedHistFoFc = null;

    function clearSymmetryMateShapes() {
        if (!viewer || !symmetryMateShapes.length) {
            symmetryMateShapes = [];
            return;
        }
        for (const s of symmetryMateShapes) {
            try {
                if (s && s.linegeo && typeof s.linegeo.dispose === 'function') s.linegeo.dispose();
                viewer.removeShape(s);
            } catch (_) {}
        }
        symmetryMateShapes = [];
    }

    function renderActiveSymmetryMates() {
        clearSymmetryMateShapes();
        if (!viewer || !showSymmetryMates) return;
        if (!unitCellParams || unitCellParams.a <= 5.0) return;
        const focal = getActiveFocalCenter();
        const res = renderSymmetryMatesInViewer(viewer, unitCellParams, focal, currentModelData || '', {
            radiusA: 15.0,
            showWaters: showWaters,
            bondColor: '#818cf8',
            waterColor: '#c084fc'
        });
        symmetryMateShapes = res.shapes || [];
        const sgTag = document.getElementById('badge-symmates-sg');
        if (sgTag) sgTag.textContent = res.operatorCount > 1 ? `${res.operatorCount} ops` : 'I';
        emitCrystallographicTelemetry('symmetry', `INFO:: [SYMMETRY] SG=${res.spaceGroup} | ops=${res.operatorCount} | sym_bonds=${res.mateBondCount} | sym_waters=${res.mateWaterCount}`);
    }

    function updateFocusHudBar() {
        const readout = document.getElementById('focus-hud-readout');
        if (readout) {
            const sg = (unitCellParams && unitCellParams.spaceGroup) ? unitCellParams.spaceGroup : (currentExperimentalMethod || '--');
            const m2f = is2FoFcActive ? `2F ${densityContourSigma.toFixed(1)}σ` : '2F off';
            const mdf = (isFoFcPosActive || isFoFcNegActive) ? ` · ±F ±${densityPosDiffSigma.toFixed(1)}σ` : '';
            const styleLbl = densityMeshStyle === 'chicken-wire' ? 'Chicken-Wire' : '3D Mesh';
            readout.textContent = `${currentPdbId || '--'} · ${sg} · ${m2f}${mdf} · ${styleLbl}`;
        }
        const bTri = document.getElementById('btn-focus-hud-trimap');
        if (bTri) bTri.classList.toggle('active', is2FoFcActive && isFoFcPosActive && isFoFcNegActive);
        const bSym = document.getElementById('btn-focus-hud-sym');
        if (bSym) bSym.classList.toggle('active', showSymmetryMates);
        const bWat = document.getElementById('btn-focus-hud-waters');
        if (bWat) bWat.classList.toggle('active', showWaters);
        const bLbl = document.getElementById('btn-focus-hud-labels');
        if (bLbl) bLbl.classList.toggle('active', showPairLabels);
        const bSty = document.getElementById('btn-focus-hud-style');
        if (bSty) {
            bSty.classList.toggle('active', densityMeshStyle === 'chicken-wire');
            bSty.textContent = densityMeshStyle === 'chicken-wire' ? 'Wire [G]' : 'Mesh [G]';
        }
        const pop = document.getElementById('studio-hist-popover');
        const bHist = document.getElementById('btn-focus-hud-hist');
        if (bHist && pop) bHist.classList.toggle('active', pop.style.display !== 'none');
    }

    function updateDensityHistogramUI(forceRecompute = false) {
        if (forceRecompute || (!cachedHist2FoFc && activeDensityVolData2FoFc)) {
            const rms2f = activeDensityVolData2FoFc ? computeMapRMS(activeDensityVolData2FoFc, activeDensityBuffer2FoFc) : null;
            cachedHist2FoFc = activeDensityVolData2FoFc ? computeDensityHistogram(activeDensityVolData2FoFc, rms2f) : null;
        }
        if (forceRecompute || (!cachedHistFoFc && activeDensityVolDataFoFc)) {
            const rmsFo = activeDensityVolDataFoFc ? computeMapRMS(activeDensityVolDataFoFc, activeDensityBufferFoFc) : null;
            cachedHistFoFc = activeDensityVolDataFoFc ? computeDensityHistogram(activeDensityVolDataFoFc, rmsFo) : null;
        }
        const drawOpts = {
            sigma2FoFc: densityContourSigma,
            sigmaPos: densityPosDiffSigma,
            sigmaNeg: densityNegDiffSigma,
            showFoFcPos: isFoFcPosActive,
            showFoFcNeg: isFoFcNegActive
        };
        const inlineCanvas = document.getElementById('studio-density-hist-canvas');
        if (inlineCanvas) drawDensityHistogramCanvas(inlineCanvas, cachedHist2FoFc, cachedHistFoFc, drawOpts);
        const modalCanvas = document.getElementById('studio-density-hist-modal-canvas');
        const pop = document.getElementById('studio-hist-popover');
        if (modalCanvas && pop && pop.style.display !== 'none') {
            drawDensityHistogramCanvas(modalCanvas, cachedHist2FoFc, cachedHistFoFc, drawOpts);
            const statsEl = document.getElementById('studio-hist-popover-stats');
            if (statsEl && cachedHist2FoFc) {
                statsEl.textContent = `2mFo-DFc: σ=${cachedHist2FoFc.rms.toFixed(4)} e/Å³ · contour=${densityContourSigma.toFixed(1)}σ (${(densityContourSigma * cachedHist2FoFc.rms).toFixed(3)} e/Å³) · range=[${cachedHist2FoFc.minSigma.toFixed(1)}σ .. +${cachedHist2FoFc.maxSigma.toFixed(1)}σ]`;
            }
        }
    }

    function togglePairLabels(forceState = null) {
        showPairLabels = forceState !== null ? Boolean(forceState) : !showPairLabels;
        renderProtonationModel(currentProtonState);
        updateFocusHudBar();
        showToast(showPairLabels ? '3D residue & H-bond labels shown (Q).' : '3D labels hidden for unobstructed density view (Q).', 'info');
    }

    function toggleCrystallographerFocusMode(forceState = null) {
        const enable = forceState !== null ? Boolean(forceState) : !document.body.classList.contains('cxl-focus-mode');
        document.body.classList.toggle('cxl-focus-mode', enable);
        if (enable && document.body.classList.contains('zen-mode')) {
            document.body.classList.remove('zen-mode');
        }
        const btn = document.getElementById('btn-studio-focus-mode');
        if (btn) btn.classList.toggle('active', enable);
        if (enable) {
            renderPivotOrbitGuide(null);
        }
        updateFocusHudBar();
        setTimeout(() => {
            if (viewer) {
                if (typeof viewer.resize === 'function') viewer.resize();
                viewer.render();
            }
        }, 120);
        showToast(enable ? 'Crystallographer Focus Mode enabled (~94% 3D viewport · press Z or Esc to exit).' : 'Standard workbench panels restored.', 'info');
    }

    function toggleSymmetryMates(forceState = null) {
        const next = forceState !== null ? Boolean(forceState) : !showSymmetryMates;
        if (next && (!unitCellParams || unitCellParams.a <= 5.0)) {
            showToast('Symmetry mates require crystallographic unit cell parameters (X-ray structure).', 'warning');
            showSymmetryMates = false;
            const btn = document.getElementById('btn-studio-symmates');
            if (btn) btn.classList.remove('active');
            return;
        }
        showSymmetryMates = next;
        const btn = document.getElementById('btn-studio-symmates');
        if (btn) btn.classList.toggle('active', showSymmetryMates);
        if (showSymmetryMates) {
            renderActiveSymmetryMates();
            if (viewer) viewer.render();
            showToast(`Symmetry Mates enabled (${unitCellParams.spaceGroup || 'Crystal'} · 15 Å radius).`, 'success');
        } else {
            clearSymmetryMateShapes();
            if (viewer) viewer.render();
            showToast('Symmetry Mates hidden.', 'info');
        }
        updateFocusHudBar();
    }

    function setDensityMeshStyle(style) {
        densityMeshStyle = (style === 'surface') ? 'surface' : 'chicken-wire';
        const btnCw = document.getElementById('btn-density-style-chickenwire');
        const btnSf = document.getElementById('btn-density-style-surface');
        if (btnCw) btnCw.classList.toggle('active', densityMeshStyle === 'chicken-wire');
        if (btnSf) btnSf.classList.toggle('active', densityMeshStyle === 'surface');
        if (is2FoFcActive || isFoFcPosActive || isFoFcNegActive) {
            renderActiveDensitySurfaces();
        }
        updateFocusHudBar();
        showToast(densityMeshStyle === 'chicken-wire'
            ? 'Density Style: Orthogonal Chicken-Wire (XY/YZ/XZ iso-lines).'
            : 'Density Style: 3D Marching Cubes Wireframe Mesh.', 'info');
    }

    function toggleDensityHistogramPopover(forceState = null) {
        const pop = document.getElementById('studio-hist-popover');
        if (!pop) return;
        const nextOpen = forceState !== null ? Boolean(forceState) : (pop.style.display === 'none' || !pop.style.display);
        pop.style.display = nextOpen ? 'block' : 'none';
        if (nextOpen) {
            updateDensityHistogramUI(false);
        }
        updateFocusHudBar();
    }

    function getProteinDensityBoxBounds(padA = 4.5) {
        try {
            let atoms = viewer ? (viewer.selectedAtoms({}) || []) : [];
            if (!atoms.length) return null;
            const waterSet = new Set(WATER_RESNAMES.map(w => w.toUpperCase()));
            const macro = atoms.filter(a => !waterSet.has(String(a.resn || '').trim().toUpperCase()));
            const pool = macro.length ? macro : atoms;
            let minX = Infinity, minY = Infinity, minZ = Infinity;
            let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
            const step = pool.length > 4000 ? Math.ceil(pool.length / 4000) : 1;
            for (let i = 0; i < pool.length; i += step) {
                const a = pool[i];
                const x = Number(a.x), y = Number(a.y), z = Number(a.z);
                if (!isFinite(x) || !isFinite(y) || !isFinite(z)) continue;
                if (x < minX) minX = x; if (x > maxX) maxX = x;
                if (y < minY) minY = y; if (y > maxY) maxY = y;
                if (z < minZ) minZ = z; if (z > maxZ) maxZ = z;
            }
            if (!isFinite(minX)) return null;
            return {
                min: [minX - padA, minY - padA, minZ - padA],
                max: [maxX + padA, maxY + padA, maxZ + padA],
                span: Math.max(maxX - minX, maxY - minY, maxZ - minZ)
            };
        } catch (_) {
            return null;
        }
    }

    async function fetchWithTimeoutAndProgress(url, opts = {}) {
        const timeoutMs = opts.timeoutMs || 15000;
        const statusLabel = opts.statusLabel || null;
        const parentSignal = opts.signal || null;
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), timeoutMs);
        const onParentAbort = () => ctrl.abort();
        if (parentSignal) {
            if (parentSignal.aborted) {
                clearTimeout(timer);
                throw new DOMException('Aborted', 'AbortError');
            }
            parentSignal.addEventListener('abort', onParentAbort, { once: true });
        }
        try {
            const resp = await fetch(url, {
                mode: 'cors',
                credentials: 'omit',
                signal: ctrl.signal
            });
            if (!resp.ok) {
                return { ok: false, status: resp.status, buffer: null };
            }
            const contentLength = parseInt(resp.headers.get('content-length') || '0', 10) || 0;
            const statusEl = statusLabel ? document.getElementById('studio-density-status-text') : null;
            if (resp.body && typeof resp.body.getReader === 'function' && statusEl && contentLength > 500000) {
                const reader = resp.body.getReader();
                const chunks = [];
                let received = 0;
                let lastUiTs = 0;
                while (true) {
                    const { done, value } = await reader.read();
                    if (done) break;
                    chunks.push(value);
                    received += value.byteLength;
                    const now = performance.now();
                    if (now - lastUiTs > 200) {
                        lastUiTs = now;
                        const mbDone = (received / 1048576).toFixed(1);
                        const mbTot = (contentLength / 1048576).toFixed(1);
                        statusEl.textContent = `${statusLabel} ${mbDone}/${mbTot} MB`;
                    }
                }
                const merged = new Uint8Array(received);
                let off = 0;
                for (const c of chunks) { merged.set(c, off); off += c.byteLength; }
                return { ok: true, status: resp.status, buffer: merged.buffer };
            }
            const ab = await resp.arrayBuffer();
            return { ok: true, status: resp.status, buffer: ab };
        } finally {
            clearTimeout(timer);
            if (parentSignal) parentSignal.removeEventListener('abort', onParentAbort);
        }
    }

    async function fetchVolumeServerBcifBundle(pdbClean, signal) {
        if (cachedBcifMapBundle && cachedBcifMapBundle.pdbId === pdbClean) {
            return cachedBcifMapBundle;
        }
        if (inFlightBcifPromise && inFlightBcifPromise.pdbId === pdbClean) {
            return await inFlightBcifPromise.promise;
        }

        const task = (async () => {
            const bounds = getProteinDensityBoxBounds(4.5);
            const detail = (bounds && bounds.span > 160) ? 1 : 2;
            const boxPath = bounds
                ? `box/${bounds.min.map(v => v.toFixed(1)).join(',')}/${bounds.max.map(v => v.toFixed(1)).join(',')}?detail=${detail}&encoding=bcif`
                : null;

            const hosts = densitySource === 'pdbe'
                ? [
                    { base: 'https://www.ebi.ac.uk/pdbe/densities/x-ray', label: 'PDBe DensityServer' },
                    { base: 'https://maps.rcsb.org/x-ray', label: 'RCSB VolumeServer' }
                  ]
                : [
                    { base: 'https://maps.rcsb.org/x-ray', label: 'RCSB VolumeServer' },
                    { base: 'https://www.ebi.ac.uk/pdbe/densities/x-ray', label: 'PDBe DensityServer' }
                  ];

            for (const host of hosts) {
                const paths = boxPath ? [boxPath, 'cell?detail=1&encoding=bcif'] : ['cell?detail=1&encoding=bcif'];
                for (const p of paths) {
                    if (signal && signal.aborted) return null;
                    const url = `${host.base}/${pdbClean}/${p}`;
                    try {
                        const res = await fetchWithTimeoutAndProgress(url, {
                            timeoutMs: 14000,
                            statusLabel: 'Streaming Density...',
                            signal
                        });
                        if (res.status === 404) {
                            // Entry is genuinely absent on this host; skip alternate path on same host
                            break;
                        }
                        if (res.ok && res.buffer && res.buffer.byteLength > 128) {
                            const rawAb = await decompressGzipIfNeeded(res.buffer);
                            const decoded = decodeVolumeServerBcifToCcp4(rawAb);
                            if (decoded && (decoded.buf2FoFc || decoded.bufFoFc)) {
                                const bundle = {
                                    pdbId: pdbClean,
                                    buf2FoFc: decoded.buf2FoFc || null,
                                    bufFoFc: decoded.bufFoFc || null,
                                    sourceLabel: host.label
                                };
                                cachedBcifMapBundle = bundle;
                                console.log(`[Density Engine] Loaded BinaryCIF maps from ${url} (${(res.buffer.byteLength / 1024).toFixed(0)} KB)`);
                                return bundle;
                            }
                        }
                    } catch (e) {
                        if (e && e.name === 'AbortError' && signal && signal.aborted) return null;
                        console.warn(`[Density Engine] VolumeServer attempt deferred (${url}):`, e && e.message ? e.message : e);
                    }
                }
            }
            return null;
        })();

        inFlightBcifPromise = { pdbId: pdbClean, promise: task };
        try {
            return await task;
        } finally {
            if (inFlightBcifPromise && inFlightBcifPromise.promise === task) {
                inFlightBcifPromise = null;
            }
        }
    }

    /**
     * Multi-tier crystallographic & cryo-EM density map loader engineered for Safari/WebKit, iOS, Chrome, and Firefox.
     * Tier 0: Local /api/density cache (desktop server mode)
     * Tier 1: RCSB VolumeServer & PDBe DensityServer BinaryCIF (gzip ~300KB-1.5MB, loads BOTH 2Fo-Fc & Fo-Fc in ~1-4s)
     * Tier 2: Full CCP4 Mode-2/Mode-0 streaming from PDBe EBI with strict CORS credentials:omit & live MB progress
     * Tier 3: EMDB Cryo-EM VolumeServer BinaryCIF (fast) -> raw .map.gz fallback
     */
    async function fetchDensityMapBuffer(pdbId, mapType = '2fofc') {
        const pdbClean = String(pdbId || currentPdbId || '').trim().toLowerCase();
        if (!pdbClean) return null;

        const isDiff = mapType === 'fofc' || mapType === 'diff';
        if (!activeDensityAbortController) {
            activeDensityAbortController = new AbortController();
        }
        const sharedSignal = activeDensityAbortController.signal;

        let rawBuffer = null;
        let fromVolumeServer = false;
        const isStaticHost = typeof window !== 'undefined' && (
            window.location.hostname.includes('github.io') ||
            window.location.hostname.includes('vercel.app') ||
            window.location.protocol === 'file:'
        );

        // 0. Try local server density cache endpoint (only when running on a server host with /api)
        if (!isStaticHost) {
            try {
                const localUrl = `/api/density/${pdbClean}?type=${mapType}&source=${densitySource}`;
                const controller = new AbortController();
                const timer = setTimeout(() => controller.abort(), 6000);
                const resp = await fetch(localUrl, { signal: controller.signal });
                clearTimeout(timer);
                if (resp.ok) {
                    const buf = await resp.arrayBuffer();
                    if (buf.byteLength > 1024) rawBuffer = buf;
                }
            } catch (e) {
                console.warn('[Density Engine] Local density fetch timed out or deferred:', e);
            }

            if (!rawBuffer) {
                try {
                    const autoUrl = `/api/density/${pdbClean}?type=${mapType}&source=auto`;
                    const controller = new AbortController();
                    const timer = setTimeout(() => controller.abort(), 4000);
                    const resp = await fetch(autoUrl, { signal: controller.signal });
                    clearTimeout(timer);
                    if (resp.ok) {
                        const buf = await resp.arrayBuffer();
                        if (buf.byteLength > 1024) rawBuffer = buf;
                    }
                } catch (e) {}
            }
        }

        // 0b. Fast RCSB experimental SF pre-check (avoids CORS/404 errors on legacy PDBs like 4HHB without structure factors)
        if (!rawBuffer && !sharedSignal.aborted && /^[0-9][a-z0-9]{3}$/i.test(pdbClean)) {
            try {
                const metaResp = await fetch(`https://data.rcsb.org/rest/v1/core/entry/${pdbClean.toUpperCase()}`, {
                    mode: 'cors',
                    credentials: 'omit',
                    signal: sharedSignal
                });
                if (metaResp.ok) {
                    const metaJson = await metaResp.json();
                    if (metaJson && metaJson.rcsb_accession_info && metaJson.rcsb_accession_info.has_released_experimental_data === 'N') {
                        experimentalDensityMissingForPdb = true;
                        return null;
                    }
                }
            } catch (_) {}
        }

        // 1. Fast Universal VolumeServer BinaryCIF (RCSB maps.rcsb.org -> PDBe densities)
        // Delivers BOTH 2mFo-DFc and mFo-DFc in one gzip-compressed ~300KB-1.5MB response (~1-4s on Safari & Chrome)
        if (!rawBuffer && !sharedSignal.aborted) {
            const bundle = await fetchVolumeServerBcifBundle(pdbClean, sharedSignal);
            if (bundle) {
                const picked = isDiff ? bundle.bufFoFc : bundle.buf2FoFc;
                if (picked && picked.byteLength > 1024) {
                    rawBuffer = picked;
                    fromVolumeServer = true;
                }
            }
        }

        // 2. Full Raw CCP4 Streaming Fallback (PDBe / EBI) with Safari-safe credentials:'omit' & progress
        if (!rawBuffer && !sharedSignal.aborted) {
            const candidateUrls = isDiff
                ? [
                    `https://www.ebi.ac.uk/pdbe/coordinates/files/${pdbClean}_diff.ccp4`,
                    `https://www.ebi.ac.uk/pdbe/entry-files/download/${pdbClean}_diff.ccp4`,
                    `https://www.ebi.ac.uk/pdbe/entry-files/${pdbClean}_diff.ccp4`
                ]
                : [
                    `https://www.ebi.ac.uk/pdbe/coordinates/files/${pdbClean}.ccp4`,
                    `https://www.ebi.ac.uk/pdbe/entry-files/download/${pdbClean}.ccp4`,
                    `https://www.ebi.ac.uk/pdbe/entry-files/${pdbClean}.ccp4`,
                    `https://www.ebi.ac.uk/pdbe/entry-files/download/${pdbClean}_map.ccp4`,
                    `https://www.ebi.ac.uk/pdbe/coordinates/files/${pdbClean}_map.ccp4`
                ];

            for (const candUrl of candidateUrls) {
                if (sharedSignal.aborted) break;
                try {
                    const res = await fetchWithTimeoutAndProgress(candUrl, {
                        timeoutMs: 25000,
                        statusLabel: isDiff ? 'Fetching Fo-Fc...' : 'Fetching 2Fo-Fc...',
                        signal: sharedSignal
                    });
                    if (res.ok && res.buffer && res.buffer.byteLength > 1024) {
                        rawBuffer = res.buffer;
                        console.log(`[Density Engine] Retrieved raw CCP4 map from ${candUrl}`);
                        break;
                    }
                    if (res.status === 404) continue;
                } catch (e) {
                    if (sharedSignal.aborted) break;
                }
            }
        }

        // 3. Cryo-EM / EMDB Associated Volume Retrieval (Fast VolumeServer BinaryCIF first -> raw .map.gz fallback)
        if (!rawBuffer && !sharedSignal.aborted && (mapType === '2fofc' || mapType === 'map')) {
            try {
                const sumResp = await fetch(`https://www.ebi.ac.uk/pdbe/api/pdb/entry/summary/${pdbClean}`, {
                    mode: 'cors',
                    credentials: 'omit',
                    signal: sharedSignal
                });
                if (sumResp.ok) {
                    const sumJson = await sumResp.json();
                    const entryData = sumJson && sumJson[pdbClean] && sumJson[pdbClean][0];
                    if (entryData && Array.isArray(entryData.related_structures)) {
                        const emRel = entryData.related_structures.find(r => r.resource === 'EMDB' || (r.accession && String(r.accession).startsWith('EMD-')));
                        if (emRel && emRel.accession) {
                            const emNum = String(emRel.accession).replace(/[^0-9]/g, '');
                            if (emNum) {
                                console.log(`[Density Engine] Detected Cryo-EM entry with EMDB ID: EMD-${emNum}`);
                                // Fast Cryo-EM BinaryCIF from RCSB VolumeServer (~250KB in ~2s)
                                const emBcifUrls = [
                                    `https://maps.rcsb.org/em/emd-${emNum}/cell?detail=2&encoding=bcif`,
                                    `https://www.ebi.ac.uk/pdbe/densities/emd/emd-${emNum}/cell?detail=2&encoding=bcif`
                                ];
                                for (const emBcifUrl of emBcifUrls) {
                                    if (sharedSignal.aborted) break;
                                    try {
                                        const r = await fetchWithTimeoutAndProgress(emBcifUrl, {
                                            timeoutMs: 14000,
                                            statusLabel: `Streaming EMD-${emNum}...`,
                                            signal: sharedSignal
                                        });
                                        if (r.ok && r.buffer && r.buffer.byteLength > 128) {
                                            const dec = decodeVolumeServerBcifToCcp4(await decompressGzipIfNeeded(r.buffer));
                                            if (dec && dec.buf2FoFc) {
                                                rawBuffer = dec.buf2FoFc;
                                                fromVolumeServer = true;
                                                console.log(`[Density Engine] Loaded Cryo-EM BinaryCIF volume from ${emBcifUrl}`);
                                                break;
                                            }
                                        }
                                    } catch (_) {}
                                }
                                if (!rawBuffer) {
                                    const emUrls = [
                                        `https://ftp.ebi.ac.uk/pub/databases/emdb/structures/EMD-${emNum}/map/emd_${emNum}.map.gz`,
                                        `https://files.rcsb.org/pub/emdb/structures/EMD-${emNum}/map/emd_${emNum}.map.gz`,
                                        `https://ftp.ebi.ac.uk/pub/databases/emdb/structures/EMD-${emNum}/map/emd_${emNum}.map`
                                    ];
                                    for (const emUrl of emUrls) {
                                        if (sharedSignal.aborted) break;
                                        try {
                                            const r = await fetchWithTimeoutAndProgress(emUrl, {
                                                timeoutMs: 25000,
                                                statusLabel: `Fetching EMD-${emNum}...`,
                                                signal: sharedSignal
                                            });
                                            if (r.ok && r.buffer && r.buffer.byteLength > 1024) {
                                                rawBuffer = r.buffer;
                                                console.log(`[Density Engine] Loaded EMDB volume from ${emUrl}`);
                                                break;
                                            }
                                        } catch (e) {}
                                    }
                                }
                            }
                        }
                    }
                }
            } catch (e) {}
        }

        if (sharedSignal.aborted) {
            throw new DOMException('Density fetch cancelled by new structure load', 'AbortError');
        }

        if (!rawBuffer) {
            throw new Error(`No experimental electron density map is deposited for ${pdbClean.toUpperCase()} on RCSB/PDBe/EMDB. (You can load a custom map via 'Custom Map / MTZ').`);
        }

        rawBuffer = await decompressGzipIfNeeded(rawBuffer);
        const mode2Buf = ensureMode2MapBuffer(rawBuffer, (cell) => {
            if (!unitCellParams || unitCellParams.a <= 5.0) {
                unitCellParams = cell;
                safeSet('studio-cell-lengths', `${unitCellParams.a.toFixed(2)}, ${unitCellParams.b.toFixed(2)}, ${unitCellParams.c.toFixed(2)} Å`);
                safeSet('studio-cell-angles', `${unitCellParams.alpha.toFixed(1)}°, ${unitCellParams.beta.toFixed(1)}°, ${unitCellParams.gamma.toFixed(1)}°`);
                safeSet('studio-spacegroup-badge', unitCellParams.spaceGroup);
            }
        });
        return fromVolumeServer ? boxCcp4BufferToProtein(mode2Buf, 4.0, viewer, currentModelData) : boxCcp4BufferToProtein(mode2Buf, 6.0, viewer, currentModelData);
    }

    function clearDensityMeshes() {
        if (!viewer) return;
        const disposeShape = (sh) => {
            if (!sh) return;
            try {
                if (sh.linegeo && typeof sh.linegeo.dispose === 'function') sh.linegeo.dispose();
                viewer.removeShape(sh);
            } catch (_) {}
        };
        disposeShape(activeDensityMesh2FoFc);
        activeDensityMesh2FoFc = null;
        disposeShape(activeDensityMeshFoFcPos);
        activeDensityMeshFoFcPos = null;
        disposeShape(activeDensityMeshFoFcNeg);
        activeDensityMeshFoFcNeg = null;
    }

    /**
     * 3D Isotropic Spatial Filter (7-Point Volume Stencil)
     * Suppresses isolated single-voxel Fourier noise spikes, discretization ripple,
     * and false-positive background wireframes in crystallographic electron density maps,
     * while rigorously preserving physical peak locations and total integrated density.
     */


    function updateDensityFocusUI(customLabel = null) {
        const labelEl = document.getElementById('density-focus-target-label');
        const radiusTag = document.getElementById('density-focus-radius-tag');
        if (!labelEl) return;

        let text = 'Active Atom';
        let rad = `${densityMapRadius.toFixed(1)} Å`;

        if (customLabel) {
            text = customLabel;
        } else if (currentFocusTarget) {
            if (currentFocusTarget.type === 'atom' && currentFocusTarget.atom) {
                const a = currentFocusTarget.atom;
                text = `${a.atom || a.name || 'Atom'} ${a.resn || ''}${a.resi || ''} (${a.chain || 'A'})`;
            } else if (currentFocusTarget.type === 'residue') {
                text = `${currentFocusTarget.resn || 'RES'}${currentFocusTarget.resi || ''} (${currentFocusTarget.chain || 'A'})`;
            } else if (currentFocusTarget.type === 'pair' && currentFocusTarget.pair) {
                const p = currentFocusTarget.pair;
                text = `${p.resn1 || ''}${p.resi1} · ${p.resn2 || ''}${p.resi2} (${p.chain1 || 'A'})`;
            }
        } else if (discoveredPairs && discoveredPairs.length && discoveredPairs[activePairIdx]) {
            const p = discoveredPairs[activePairIdx];
            text = `${p.resn1 || ''}${p.resi1} · ${p.resn2 || ''}${p.resi2} (${p.chain1 || 'A'})`;
        }

        if (densityScope === 'pocket') rad = '4.5 Å';
        else if (densityScope === 'residue') rad = '2.0 Å';
        else if (densityScope === 'all') rad = '2.0 Å Carve';

        labelEl.textContent = text;
        if (radiusTag) {
            radiusTag.innerHTML = `<i class="fa-solid fa-circle-dot"></i> ${escapeHtml(rad)}`;
        }
    }

    function setFocusTarget(target, andRender = true) {
        currentFocusTarget = target;
        if (target) {
            if (target.type === 'atom' && target.atom) {
                const a = target.atom;
                setRotationPivot(a.x, a.y, a.z, `${a.resn || ''}${a.resi}:${a.atom} (${a.chain || 'A'})`, true, andRender);
            } else if (target.type === 'residue' || target.type === 'ligand') {
                const resiNum = parseInt(target.resi, 10);
                const chainStr = String(target.chain || '').trim();
                const resnStr = String(target.resn || '').trim().toUpperCase();
                let atoms = findAtomsForResidue(chainStr, resiNum);
                if (resnStr && atoms.length) {
                    const matchResn = atoms.filter(a => String(a.resn || '').trim().toUpperCase() === resnStr);
                    if (matchResn.length) atoms = matchResn;
                }
                if (atoms && atoms.length) {
                    const mid = atoms[Math.floor(atoms.length / 2)];
                    const labelName = resnStr || atoms[0].resn || 'RES';
                    setRotationPivot(mid.x, mid.y, mid.z, `[${labelName}] ${target.resi} (${chainStr || 'A'})`, true, andRender);
                }
            } else if (target.type === 'pair' && target.pair) {
                const focal = getPairFocalCoords(target.pair);
                if (focal) {
                    setRotationPivot(focal.x, focal.y, focal.z, `${target.pair.resn1 || 'ASP'}${target.pair.resi1} · ${target.pair.resn2 || 'GLU'}${target.pair.resi2}`, true, false);
                }
            }
        }
        updateDensityFocusUI();
        if (andRender) {
            renderProtonationModel(currentProtonState || 'none');
            applyDepthCueingAndContrast();
            if (is2FoFcActive || isFoFcPosActive || isFoFcNegActive) {
                renderActiveDensitySurfaces();
            }
            if (viewer) viewer.render();
        }
    }

    function getActiveCarveCoords(scope = densityScope, isDifference = false) {
        if (!viewer) return null;

        const allAtoms = viewer.selectedAtoms({}) || [];
        if (!allAtoms.length) return null;

        // When scope is explicitly 'all', voxel-space atom carving is applied in renderActiveDensitySurfaces
        if (scope === 'all') {
            updateDensityFocusUI('All Visible Atoms');
            return null;
        }

        // For all focal scopes ('sphere' [Focus], 'pocket', 'residue'), strictly confine to the
        // user's selected atom and its immediate brightened, high-contrast vicinity.
        let focal = null;
        let focalLabel = 'Active Atom';

        if (currentFocusTarget) {
            if (currentFocusTarget.type === 'atom' && currentFocusTarget.atom) {
                const a = currentFocusTarget.atom;
                focal = { x: Number(a.x), y: Number(a.y), z: Number(a.z) };
                focalLabel = `${a.atom || a.name || 'Atom'} ${a.resn || ''}${a.resi || ''} (${a.chain || 'A'})`;
            } else if (currentFocusTarget.type === 'residue') {
                const atoms = findAtomsForResidue(currentFocusTarget.chain, currentFocusTarget.resi);
                if (atoms && atoms.length) {
                    const mid = atoms[Math.floor(atoms.length / 2)];
                    focal = { x: Number(mid.x), y: Number(mid.y), z: Number(mid.z) };
                    focalLabel = `${atoms[0].resn || 'RES'}${currentFocusTarget.resi} (${currentFocusTarget.chain || 'A'})`;
                }
            } else if (currentFocusTarget.type === 'pair' && currentFocusTarget.pair) {
                focal = getPairFocalCoords(currentFocusTarget.pair);
                const p = currentFocusTarget.pair;
                focalLabel = `${p.resn1 || ''}${p.resi1} · ${p.resn2 || ''}${p.resi2} (${p.chain1 || 'A'})`;
            }
        }

        // If no explicit target has been selected yet, anchor to discovered active pair,
        // rotation pivot, active focal center, or first non-solvent macromolecule atom.
        if (!focal) {
            if (discoveredPairs && discoveredPairs.length && discoveredPairs[activePairIdx]) {
                const p = discoveredPairs[activePairIdx];
                focal = getPairFocalCoords(p);
                focalLabel = `${p.resn1 || ''}${p.resi1} · ${p.resn2 || ''}${p.resi2} (${p.chain1 || 'A'})`;
            } else if (currentRotationPivotCoord) {
                focal = { x: currentRotationPivotCoord.x, y: currentRotationPivotCoord.y, z: currentRotationPivotCoord.z };
                focalLabel = (currentRotationPivot && currentRotationPivot.label) || 'Pivot Center';
            } else {
                const center = getActiveFocalCenter();
                if (center && (center.x !== 0 || center.y !== 0 || center.z !== 0)) {
                    focal = { x: center.x, y: center.y, z: center.z };
                    focalLabel = 'Active Focus';
                } else {
                    const nonWater = allAtoms.find(a => !WATER_RESNAMES.includes(String(a.resn || '').trim().toUpperCase())) || allAtoms[0];
                    focal = { x: Number(nonWater.x), y: Number(nonWater.y), z: Number(nonWater.z) };
                    focalLabel = `${nonWater.resn || ''}${nonWater.resi}:${nonWater.atom || ''}`;
                }
            }
        }

        updateDensityFocusUI(focalLabel);

        if (scope === 'sphere') {
            // Full crystallographic map block (axis-aligned box, default half-width 15.0Å) shared by 2Fo-Fc and ±Fo-Fc
            const rBlock = Number(densityMapRadius || 15.0);
            return {
                coords: [focal],
                seldist: rBlock,
                shape: 'box'
            };
        } else if (scope === 'residue') {
            const activePair = (currentFocusTarget && currentFocusTarget.type === 'pair' && currentFocusTarget.pair) ||
                               (discoveredPairs && discoveredPairs[activePairIdx]);
            if (activePair) {
                const r1Atoms = findAtomsForResidue(activePair.chain1, activePair.resi1);
                const r2Atoms = findAtomsForResidue(activePair.chain2, activePair.resi2);
                const pairAtoms = [...r1Atoms, ...r2Atoms];
                if (pairAtoms.length > 0) {
                    return {
                        coords: pairAtoms.map(a => ({ x: Number(a.x), y: Number(a.y), z: Number(a.z) })),
                        seldist: isDifference ? 3.0 : 3.5
                    };
                }
            }
            const targetRes = (currentFocusTarget && currentFocusTarget.type === 'residue') ? currentFocusTarget :
                (currentFocusTarget && currentFocusTarget.atom ? { chain: currentFocusTarget.atom.chain, resi: currentFocusTarget.atom.resi } : null);
            if (targetRes) {
                const resAtoms = findAtomsForResidue(targetRes.chain, targetRes.resi);
                if (resAtoms && resAtoms.length) {
                    return {
                        coords: resAtoms.map(a => ({ x: Number(a.x), y: Number(a.y), z: Number(a.z) })),
                        seldist: isDifference ? 3.0 : 3.5
                    };
                }
            }
            return {
                coords: [focal],
                seldist: isDifference ? 3.0 : 3.5
            };
        } else if (scope === 'pocket') {
            const targetResidues = [];
            if (currentFocusTarget && currentFocusTarget.pair) {
                targetResidues.push({ chain: currentFocusTarget.pair.chain1, resi: currentFocusTarget.pair.resi1 });
                targetResidues.push({ chain: currentFocusTarget.pair.chain2, resi: currentFocusTarget.pair.resi2 });
            } else if (discoveredPairs && discoveredPairs.length && discoveredPairs[activePairIdx]) {
                const p = discoveredPairs[activePairIdx];
                targetResidues.push({ chain: p.chain1, resi: p.resi1 });
                targetResidues.push({ chain: p.chain2, resi: p.resi2 });
            }
            if (targetResidues.length > 0) {
                const pocketAtoms = allAtoms.filter(a => targetResidues.some(tr =>
                    String(a.chain || '').trim().toUpperCase() === String(tr.chain || '').trim().toUpperCase() &&
                    parseInt(a.resi, 10) === parseInt(tr.resi, 10)
                ));
                if (pocketAtoms.length > 0) {
                    return {
                        coords: pocketAtoms.map(a => ({ x: Number(a.x), y: Number(a.y), z: Number(a.z) })),
                        seldist: isDifference ? 4.0 : 4.8
                    };
                }
            }
            return {
                coords: [focal],
                seldist: isDifference ? 4.0 : 4.8
            };
        }

        return {
            coords: [focal],
            seldist: Number(densityMapRadius || 15.0),
            shape: 'box'
        };
    }
    /**
     * Collects all visibly rendered model atoms for exact crystallographic density carving.
     * Excludes hidden crystallographic waters (HOH) when solvent waters are toggled off,
     * preventing floating density peaks around undisplayed water molecules.
     */
    function getVisibleModelAtomsForCarving() {
        if (!viewer) return [];
        const allAtoms = viewer.selectedAtoms({}) || [];
        if (!allAtoms.length) return [];
        const waterSet = new Set(WATER_RESNAMES.map(w => w.toUpperCase()));
        const nonWaterAtoms = allAtoms.filter(a => !waterSet.has(String(a.resn || '').trim().toUpperCase()));
        // If the loaded structure is a pure solvent box (no macromolecule/ligands), carve around all solvent atoms
        if (!nonWaterAtoms.length) return allAtoms;
        return showWaters ? allAtoms : nonWaterAtoms;
    }

    /**
     * Fast O(N) Voxel-Space Crystallographic Atom Carving Engine (PyMOL `carve` / ChimeraX `volume zone` parity).
     * Masks out unmodeled crystal symmetry mates and distant bulk-solvent Fourier noise in ~2-15ms
     * for any crystal system (triclinic, monoclinic, orthorhombic, hexagonal, cubic), while strictly
     * preserving the original unmasked crystallographic RMSD for exact sigma-level contouring.
     */
    function createCarvedVolumeData(volData, atoms, carveRadiusA) {
        if (!volData || !volData.data || !volData.size || !atoms || !atoms.length) return volData;
        const nx = volData.size.x, ny = volData.size.y, nz = volData.size.z;
        const total = nx * ny * nz;
        if (total <= 0 || volData.data.length < total) return volData;

        const cacheKey = `${carveRadiusA.toFixed(2)}_${atoms.length}_${showWaters ? 1 : 0}`;
        if (volData._carvedCache && volData._carvedCache.key === cacheKey && volData._carvedCache.vol) {
            return volData._carvedCache.vol;
        }

        // Trigger 3Dmol's native Matrix4 inverse computation when a crystallographic matrix is present
        let m = null, inv = null;
        if (volData.matrix) {
            try { volData.getIndex(0, 0, 0); } catch (_) {}
            if (volData.matrix.elements && volData.inversematrix && volData.inversematrix.elements) {
                m = volData.matrix.elements;
                inv = volData.inversematrix.elements;
            }
        }

        const ox = volData.origin ? Number(volData.origin.x || 0) : 0;
        const oy = volData.origin ? Number(volData.origin.y || 0) : 0;
        const oz = volData.origin ? Number(volData.origin.z || 0) : 0;
        const ux = volData.unit ? Number(volData.unit.x || 1) : 1;
        const uy = volData.unit ? Number(volData.unit.y || 1) : 1;
        const uz = volData.unit ? Number(volData.unit.z || 1) : 1;

        const R = carveRadiusA;
        const rSq = R * R;

        // Exact Cauchy-Schwarz grid half-extents guaranteed to bound a sphere of radius R in oblique lattices
        let rx, ry, rz;
        if (inv) {
            rx = Math.ceil(R * Math.hypot(inv[0], inv[4], inv[8]));
            ry = Math.ceil(R * Math.hypot(inv[1], inv[5], inv[9]));
            rz = Math.ceil(R * Math.hypot(inv[2], inv[6], inv[10]));
        } else {
            rx = Math.ceil(R / Math.max(Math.abs(ux), 1e-4));
            ry = Math.ceil(R / Math.max(Math.abs(uy), 1e-4));
            rz = Math.ceil(R / Math.max(Math.abs(uz), 1e-4));
        }

        const mask = new Uint8Array(total);
        const yStride = nz;
        const xStride = ny * nz;

        if (m && inv) {
            const m0 = m[0], m1 = m[1], m2 = m[2];
            const m4 = m[4], m5 = m[5], m6 = m[6];
            const m8 = m[8], m9 = m[9], m10 = m[10];
            const m12 = m[12], m13 = m[13], m14 = m[14];
            const i0 = inv[0], i1 = inv[1], i2 = inv[2];
            const i4 = inv[4], i5 = inv[5], i6 = inv[6];
            const i8 = inv[8], i9 = inv[9], i10 = inv[10];
            const i12 = inv[12], i13 = inv[13], i14 = inv[14];

            for (let aIdx = 0; aIdx < atoms.length; aIdx++) {
                const at = atoms[aIdx];
                const ax = Number(at.x), ay = Number(at.y), az = Number(at.z);
                if (isNaN(ax) || isNaN(ay) || isNaN(az)) continue;

                const cgx = i0 * ax + i4 * ay + i8 * az + i12;
                const cgy = i1 * ax + i5 * ay + i9 * az + i13;
                const cgz = i2 * ax + i6 * ay + i10 * az + i14;

                const ix0 = Math.max(0, Math.floor(cgx - rx));
                const ix1 = Math.min(nx - 1, Math.ceil(cgx + rx));
                const iy0 = Math.max(0, Math.floor(cgy - ry));
                const iy1 = Math.min(ny - 1, Math.ceil(cgy + ry));
                const iz0 = Math.max(0, Math.floor(cgz - rz));
                const iz1 = Math.min(nz - 1, Math.ceil(cgz + rz));
                if (ix0 > ix1 || iy0 > iy1 || iz0 > iz1) continue;

                for (let ix = ix0; ix <= ix1; ix++) {
                    const xOff = ix * xStride;
                    const bx0 = m0 * ix + m12 - ax;
                    const by0 = m1 * ix + m13 - ay;
                    const bz0 = m2 * ix + m14 - az;
                    for (let iy = iy0; iy <= iy1; iy++) {
                        const xyOff = xOff + iy * yStride;
                        const bxy0 = bx0 + m4 * iy;
                        const bxy1 = by0 + m5 * iy;
                        const bxy2 = bz0 + m6 * iy;
                        for (let iz = iz0; iz <= iz1; iz++) {
                            const idx = xyOff + iz;
                            if (mask[idx]) continue;
                            const dx = bxy0 + m8 * iz;
                            const dy = bxy1 + m9 * iz;
                            const dz = bxy2 + m10 * iz;
                            if (dx * dx + dy * dy + dz * dz <= rSq) {
                                mask[idx] = 1;
                            }
                        }
                    }
                }
            }
        } else {
            for (let aIdx = 0; aIdx < atoms.length; aIdx++) {
                const at = atoms[aIdx];
                const ax = Number(at.x), ay = Number(at.y), az = Number(at.z);
                if (isNaN(ax) || isNaN(ay) || isNaN(az)) continue;

                const cgx = (ax - ox) / ux;
                const cgy = (ay - oy) / uy;
                const cgz = (az - oz) / uz;

                const ix0 = Math.max(0, Math.floor(cgx - rx));
                const ix1 = Math.min(nx - 1, Math.ceil(cgx + rx));
                const iy0 = Math.max(0, Math.floor(cgy - ry));
                const iy1 = Math.min(ny - 1, Math.ceil(cgy + ry));
                const iz0 = Math.max(0, Math.floor(cgz - rz));
                const iz1 = Math.min(nz - 1, Math.ceil(cgz + rz));
                if (ix0 > ix1 || iy0 > iy1 || iz0 > iz1) continue;

                for (let ix = ix0; ix <= ix1; ix++) {
                    const dx = ox + ix * ux - ax;
                    const dx2 = dx * dx;
                    if (dx2 > rSq) continue;
                    const xOff = ix * xStride;
                    for (let iy = iy0; iy <= iy1; iy++) {
                        const dy = oy + iy * uy - ay;
                        const dxy2 = dx2 + dy * dy;
                        if (dxy2 > rSq) continue;
                        const xyOff = xOff + iy * yStride;
                        for (let iz = iz0; iz <= iz1; iz++) {
                            const idx = xyOff + iz;
                            if (mask[idx]) continue;
                            const dz = oz + iz * uz - az;
                            if (dxy2 + dz * dz <= rSq) {
                                mask[idx] = 1;
                            }
                        }
                    }
                }
            }
        }

        const origData = volData.data;
        const carvedData = new Float32Array(total);
        for (let i = 0; i < total; i++) {
            if (mask[i]) carvedData[i] = origData[i];
        }

        const carvedVol = Object.create(Object.getPrototypeOf(volData));
        carvedVol.size = volData.size;
        carvedVol.origin = volData.origin;
        carvedVol.unit = volData.unit;
        carvedVol.matrix = volData.matrix;
        carvedVol.inversematrix = volData.inversematrix;
        carvedVol.dimensionorder = volData.dimensionorder;
        carvedVol.data = carvedData;
        carvedVol._cachedRMS = volData._cachedRMS;

        volData._carvedCache = { key: cacheKey, vol: carvedVol };
        return carvedVol;
    }

    function renderActiveDensitySurfaces() {
        if (!viewer) return;
        clearDensityMeshes();

        const carveInfo2FoFc = getActiveCarveCoords(densityScope, false);
        const carveInfoDiff = getActiveCarveCoords(densityScope, true);
        if (carveInfo2FoFc && carveInfo2FoFc.coords && carveInfo2FoFc.coords.length) {
            const p0 = carveInfo2FoFc.coords[0];
            if (p0 && typeof p0.x === 'number') lastDensityCarveCenter = { x: p0.x, y: p0.y, z: p0.z };
        } else if (carveInfoDiff && carveInfoDiff.coords && carveInfoDiff.coords.length) {
            const p0 = carveInfoDiff.coords[0];
            if (p0 && typeof p0.x === 'number') lastDensityCarveCenter = { x: p0.x, y: p0.y, z: p0.z };
        } else {
            lastDensityCarveCenter = null;
        }
        const visibleAtoms = getVisibleModelAtomsForCarving();
        const useChickenWire = densityMeshStyle === 'chicken-wire';

        // In focal modes (sphere/pocket/residue), preserve all unmodeled crystallographic peaks;
        // keep atom-carving strictly for 'all' mode to suppress distant unit-cell bulk noise.
        const useAtomCarve = densityScope === 'all' && visibleAtoms.length > 0;
        const atomCarve2FoFcA = 2.6;
        const atomCarveDiffA = 3.6;

        // 1. Render 2mFo-DFc Map (Classic Crystallographic Cobalt #3362b2, 1.5σ default — crisp 3D Marching Cubes wireframe)
        if (is2FoFcActive && activeDensityVolData2FoFc) {
            const rms = computeMapRMS(activeDensityVolData2FoFc, activeDensityBuffer2FoFc);
            const isoval = densityContourSigma * rms;
            if (useChickenWire) {
                try {
                    const cwOpts = {
                        isoval,
                        color: '#3362b2',
                        linewidth: 1.15,
                        opacity: 0.85,
                        wireStyle: 'mc',
                        carveAtoms: useAtomCarve ? visibleAtoms : null,
                        carveRadius: atomCarve2FoFcA,
                        focalShape: (carveInfo2FoFc && carveInfo2FoFc.shape) || 'sphere'
                    };
                    if (carveInfo2FoFc && carveInfo2FoFc.coords && carveInfo2FoFc.coords.length) {
                        cwOpts.coords = carveInfo2FoFc.coords;
                        cwOpts.seldist = carveInfo2FoFc.seldist;
                    }
                    let cwRes = addChickenWireIsosurface(viewer, activeDensityVolData2FoFc, cwOpts);
                    if (cwRes.segmentCount === 0 && cwOpts.coords) {
                        cwRes = addChickenWireIsosurface(viewer, activeDensityVolData2FoFc, {
                            isoval,
                            color: '#3362b2',
                            linewidth: 1.15,
                            opacity: 0.85,
                            wireStyle: 'mc',
                            carveAtoms: useAtomCarve ? visibleAtoms : null,
                            carveRadius: atomCarve2FoFcA
                        });
                    }
                    activeDensityMesh2FoFc = cwRes.shape;
                } catch (e) {
                    console.warn('Error rendering 2Fo-Fc chicken-wire:', e);
                }
            } else {
                const vol2FoFc = useAtomCarve
                    ? createCarvedVolumeData(activeDensityVolData2FoFc, visibleAtoms, atomCarve2FoFcA)
                    : activeDensityVolData2FoFc;
                const shapeOpts = {
                    isoval: isoval,
                    color: '#3362b2',
                    wireframe: true,
                    opacity: 0.78
                };
                if (carveInfo2FoFc && carveInfo2FoFc.coords && carveInfo2FoFc.coords.length) {
                    shapeOpts.coords = carveInfo2FoFc.coords;
                    shapeOpts.seldist = carveInfo2FoFc.seldist;
                }
                try {
                    activeDensityMesh2FoFc = viewer.addIsosurface(vol2FoFc, shapeOpts);
                    const hasVerts = activeDensityMesh2FoFc && activeDensityMesh2FoFc.geo && activeDensityMesh2FoFc.geo.geometryGroups &&
                        activeDensityMesh2FoFc.geo.geometryGroups.some(g => g && g.vertices > 0);
                    if (!hasVerts && shapeOpts.coords) {
                        try { viewer.removeShape(activeDensityMesh2FoFc); } catch (_) {}
                        const fallbackOpts = { isoval: shapeOpts.isoval, color: shapeOpts.color, wireframe: true, opacity: shapeOpts.opacity };
                        activeDensityMesh2FoFc = viewer.addIsosurface(vol2FoFc, fallbackOpts);
                    }
                } catch (e) {
                    console.warn('Error adding 2Fo-Fc isosurface:', e);
                }
            }
        }

        // Pre-compute RMSD (and carved volume only for legacy 3D surface mode)
        let volDiffCarved = activeDensityVolDataFoFc;
        let rmsDiff = 1.0;
        if ((isFoFcPosActive || isFoFcNegActive) && activeDensityVolDataFoFc) {
            rmsDiff = computeMapRMS(activeDensityVolDataFoFc, activeDensityBufferFoFc);
            if (!useChickenWire && useAtomCarve) {
                volDiffCarved = createCarvedVolumeData(activeDensityVolDataFoFc, visibleAtoms, atomCarveDiffA);
            }
        }

        // 2. Render +mFo-DFc Positive Difference Map (Coot Calm Emerald #298029, +3.0σ default)
        if (isFoFcPosActive && activeDensityVolDataFoFc) {
            const posIso = densityPosDiffSigma * rmsDiff;
            if (useChickenWire) {
                try {
                    const posCwOpts = {
                        isoval: posIso,
                        color: '#298029',
                        linewidth: 1.15,
                        opacity: 0.88,
                        wireStyle: 'mc',
                        carveAtoms: useAtomCarve ? visibleAtoms : null,
                        carveRadius: atomCarveDiffA,
                        focalShape: (carveInfoDiff && carveInfoDiff.shape) || 'sphere'
                    };
                    if (carveInfoDiff && carveInfoDiff.coords && carveInfoDiff.coords.length) {
                        posCwOpts.coords = carveInfoDiff.coords;
                        posCwOpts.seldist = carveInfoDiff.seldist;
                    }
                    activeDensityMeshFoFcPos = addChickenWireIsosurface(viewer, activeDensityVolDataFoFc, posCwOpts).shape;
                } catch (e) {
                    console.warn('Error rendering +Fo-Fc chicken-wire:', e);
                }
            } else {
                const posOpts = {
                    isoval: posIso,
                    color: '#2bd965',
                    wireframe: true,
                    opacity: 0.84
                };
                if (carveInfoDiff && carveInfoDiff.coords && carveInfoDiff.coords.length) {
                    posOpts.coords = carveInfoDiff.coords;
                    posOpts.seldist = carveInfoDiff.seldist;
                }
                try {
                    activeDensityMeshFoFcPos = viewer.addIsosurface(volDiffCarved, posOpts);
                } catch (e) {
                    console.warn('Error adding +Fo-Fc isosurface:', e);
                }
            }
        }

        // 3. Render -mFo-DFc Negative Difference Map (Coot Calm Crimson #9e3232, -3.0σ default)
        if (isFoFcNegActive && activeDensityVolDataFoFc) {
            const negIso = -densityNegDiffSigma * rmsDiff;
            if (useChickenWire) {
                try {
                    const negCwOpts = {
                        isoval: negIso,
                        color: '#9e3232',
                        linewidth: 1.15,
                        opacity: 0.88,
                        wireStyle: 'mc',
                        carveAtoms: useAtomCarve ? visibleAtoms : null,
                        carveRadius: atomCarveDiffA,
                        focalShape: (carveInfoDiff && carveInfoDiff.shape) || 'sphere'
                    };
                    if (carveInfoDiff && carveInfoDiff.coords && carveInfoDiff.coords.length) {
                        negCwOpts.coords = carveInfoDiff.coords;
                        negCwOpts.seldist = carveInfoDiff.seldist;
                    }
                    activeDensityMeshFoFcNeg = addChickenWireIsosurface(viewer, activeDensityVolDataFoFc, negCwOpts).shape;
                } catch (e) {
                    console.warn('Error rendering -Fo-Fc chicken-wire:', e);
                }
            } else {
                const negOpts = {
                    isoval: negIso,
                    color: '#f0445c',
                    wireframe: true,
                    opacity: 0.84
                };
                if (carveInfoDiff && carveInfoDiff.coords && carveInfoDiff.coords.length) {
                    negOpts.coords = carveInfoDiff.coords;
                    negOpts.seldist = carveInfoDiff.seldist;
                }
                try {
                    activeDensityMeshFoFcNeg = viewer.addIsosurface(volDiffCarved, negOpts);
                } catch (e) {
                    console.warn('Error adding -Fo-Fc isosurface:', e);
                }
            }
        }

        if (densityScope === 'sphere' && carveInfo2FoFc && carveInfo2FoFc.coords && carveInfo2FoFc.coords.length === 1) {
            renderPivotOrbitGuide(carveInfo2FoFc.coords[0], densityMapRadius);
        } else {
            renderPivotOrbitGuide(null);
        }

        updateDensityHistogramUI(false);
        updateFocusHudBar();
        viewer.render();
    }

    function alignVolumeDataToProtein(volData) {
        // CCP4 crystallographic maps natively share the exact orthogonal Angstrom
        // Cartesian coordinate frame of macromolecular PDB coordinates.
        // Preserving the transformation matrix maintains 1:1 atomic registration without lattice shifts.
        return;
    }


    async function toggleTriMapMode(forceState = null) {
        const allActive = is2FoFcActive && isFoFcPosActive && isFoFcNegActive;
        const targetState = forceState !== null ? forceState : !allActive;

        is2FoFcActive = targetState;
        isFoFcPosActive = targetState;
        isFoFcNegActive = targetState;

        const btnTri = document.getElementById('btn-studio-trimap');
        const btn2FoFc = document.getElementById('btn-studio-2fofc');
        const btnFoFcPos = document.getElementById('btn-studio-fofc-pos');
        const btnFoFcNeg = document.getElementById('btn-studio-fofc-neg');

        if (btnTri) btnTri.classList.toggle('active', targetState);
        if (btn2FoFc) btn2FoFc.classList.toggle('active', targetState);
        if (btnFoFcPos) btnFoFcPos.classList.toggle('active', targetState);
        if (btnFoFcNeg) btnFoFcNeg.classList.toggle('active', targetState);

        if (!targetState) {
            renderActiveDensitySurfaces();
            updateDensityStatusText();
            showToast('Deactivated all crystallographic electron density maps', 'info');
            return;
        }

        const statusEl = document.getElementById('studio-density-status-text');
        if (statusEl) statusEl.textContent = 'Fetching Tri-Color Maps...';
        showToast(`Loading 2Fo-Fc (Blue ${densityContourSigma.toFixed(1)}σ) and ±Fo-Fc (Green +${densityPosDiffSigma.toFixed(1)}σ / Red -${densityNegDiffSigma.toFixed(1)}σ) maps for ${currentPdbId}...`, 'info');
        const myEpoch = densityLoadEpoch;
        isDensityFetching = true;

        try {
            const p1 = (!activeDensityVolData2FoFc) ? fetchDensityMapBuffer(currentPdbId, '2fofc').then(buf => {
                if (myEpoch !== densityLoadEpoch) return;
                activeDensityBuffer2FoFc = buf;
                activeDensityVolData2FoFc = new $3Dmol.VolumeData(buf, 'ccp4');
                alignVolumeDataToProtein(activeDensityVolData2FoFc);
                cachedHist2FoFc = null;
                enrichPairsWithClientDensityRSCC();
                const srcLbl = (cachedBcifMapBundle && cachedBcifMapBundle.sourceLabel) || (densitySource === 'pdb-redo' ? 'PDB-REDO' : 'PDBe (EBI)');
                registerLoadedCcp4Map(1, '2mFo-DFc', buf, activeDensityVolData2FoFc, srcLbl);
            }) : Promise.resolve();

            const p2 = (!activeDensityVolDataFoFc) ? fetchDensityMapBuffer(currentPdbId, 'fofc').then(buf => {
                if (myEpoch !== densityLoadEpoch) return;
                activeDensityBufferFoFc = buf;
                activeDensityVolDataFoFc = new $3Dmol.VolumeData(buf, 'ccp4');
                alignVolumeDataToProtein(activeDensityVolDataFoFc);
                cachedHistFoFc = null;
                const srcLbl = (cachedBcifMapBundle && cachedBcifMapBundle.sourceLabel) || (densitySource === 'pdb-redo' ? 'PDB-REDO' : 'PDBe (EBI)');
                registerLoadedCcp4Map(2, 'mFo-DFc', buf, activeDensityVolDataFoFc, srcLbl);
                if (typeof _scanBlobsHookFn === 'function') _scanBlobsHookFn();
            }) : Promise.resolve();

            const results = await Promise.allSettled([p1, p2]);
            if (myEpoch !== densityLoadEpoch) return;
            const p1Success = results[0] && results[0].status === 'fulfilled' && Boolean(activeDensityVolData2FoFc);
            const p2Success = results[1] && results[1].status === 'fulfilled' && Boolean(activeDensityVolDataFoFc);

            if (!p1Success && !p2Success) {
                throw new Error(`Neither 2Fo-Fc nor Fo-Fc difference maps could be loaded for ${currentPdbId}.`);
            }

            if (p1Success && p2Success) {
                renderActiveDensitySurfaces();
                updateDensityStatusText();
                showToast(`Rendered Tri-Color Density Map: Blue 2Fo-Fc (${densityContourSigma.toFixed(1)}σ), Green +Diff (+${densityPosDiffSigma.toFixed(1)}σ), Red -Diff (-${densityNegDiffSigma.toFixed(1)}σ)`, 'success');
            } else if (p1Success) {
                isFoFcPosActive = false;
                isFoFcNegActive = false;
                if (btnFoFcPos) btnFoFcPos.classList.remove('active');
                if (btnFoFcNeg) btnFoFcNeg.classList.remove('active');
                renderActiveDensitySurfaces();
                updateDensityStatusText();
                showToast(`Rendered 2Fo-Fc map (${densityContourSigma.toFixed(1)}σ). Fo-Fc difference map was not deposited for ${currentPdbId}.`, 'info');
            } else {
                is2FoFcActive = false;
                if (btn2FoFc) btn2FoFc.classList.remove('active');
                renderActiveDensitySurfaces();
                updateDensityStatusText();
                showToast(`Rendered Fo-Fc difference map. Standard 2Fo-Fc map was not deposited for ${currentPdbId}.`, 'info');
            }
            if (discoveredPairs && discoveredPairs[activePairIdx]) {
                updateDensityValidationInspector(discoveredPairs[activePairIdx]);
            }
        } catch (err) {
            if (myEpoch !== densityLoadEpoch || (err && err.name === 'AbortError')) return;
            console.error('Tri-Map load error:', err);
            is2FoFcActive = false;
            isFoFcPosActive = false;
            isFoFcNegActive = false;
            if (btnTri) btnTri.classList.remove('active');
            if (btn2FoFc) btn2FoFc.classList.remove('active');
            if (btnFoFcPos) btnFoFcPos.classList.remove('active');
            if (btnFoFcNeg) btnFoFcNeg.classList.remove('active');
            renderActiveDensitySurfaces();
            updateDensityStatusText();
            showToast(`Could not load electron density maps for ${currentPdbId}. This entry was deposited without diffraction structure factors in WWPDB (or load a custom map).`, 'warning');
        } finally {
            if (myEpoch === densityLoadEpoch) isDensityFetching = false;
        }
    }

    async function toggle2FoFcDensityMap(forceState = null) {
        is2FoFcActive = forceState !== null ? forceState : !is2FoFcActive;
        const btn = document.getElementById('btn-studio-2fofc');
        if (btn) btn.classList.toggle('active', is2FoFcActive);

        if (!is2FoFcActive) {
            renderActiveDensitySurfaces();
            updateDensityStatusText();
            return;
        }

        const statusEl = document.getElementById('studio-density-status-text');

        if (!currentPdbId && !currentModelData) {
            showToast('Please load a macromolecular structure first to view electron density maps.', 'warning');
            is2FoFcActive = false;
            if (btn) btn.classList.remove('active');
            if (statusEl) statusEl.textContent = 'No Structure';
            return;
        }

        if (statusEl) statusEl.textContent = 'Fetching 2Fo-Fc...';
        const myEpoch = densityLoadEpoch;
        isDensityFetching = true;

        try {
            if (!activeDensityVolData2FoFc) {
                showToast(`Fetching 2Fo-Fc map for ${currentPdbId}...`, 'info');
                const buf = await fetchDensityMapBuffer(currentPdbId, '2fofc');
                if (myEpoch !== densityLoadEpoch) return;
                if (!buf) {
                    is2FoFcActive = false;
                    if (btn) btn.classList.remove('active');
                    if (statusEl) statusEl.textContent = t('density_no_sf');
                    experimentalDensityMissingForPdb = true;
                    return;
                }
                activeDensityBuffer2FoFc = buf;
                activeDensityVolData2FoFc = new $3Dmol.VolumeData(buf, 'ccp4');
                alignVolumeDataToProtein(activeDensityVolData2FoFc);
                cachedHist2FoFc = null;
                enrichPairsWithClientDensityRSCC();
                const srcLbl = (cachedBcifMapBundle && cachedBcifMapBundle.sourceLabel) || (densitySource === 'pdb-redo' ? 'PDB-REDO' : 'PDBe (EBI)');
                registerLoadedCcp4Map(1, '2mFo-DFc', buf, activeDensityVolData2FoFc, srcLbl);
            }
            if (myEpoch !== densityLoadEpoch) return;
            renderActiveDensitySurfaces();
            showToast(`Rendered 2Fo-Fc map at ${densityContourSigma.toFixed(1)}σ (${densityScope === 'sphere' ? 'focus' : densityScope})`, 'success');
            updateDensityStatusText();
            if (discoveredPairs && discoveredPairs[activePairIdx]) {
                updateDensityValidationInspector(discoveredPairs[activePairIdx]);
            }
        } catch (err) {
            if (myEpoch !== densityLoadEpoch || (err && err.name === 'AbortError')) return;
            console.error('2Fo-Fc fetch error:', err);
            is2FoFcActive = false;
            if (btn) btn.classList.remove('active');
            if (statusEl) statusEl.textContent = 'No SF / Map unavailable';
            const isRealPdb = /^[0-9][A-Z0-9]{3}$/i.test(String(currentPdbId || '').trim());
            if (isRealPdb && !activeDensityVolData2FoFc) {
                experimentalDensityMissingForPdb = true;
                let changed = false;
                (discoveredPairs || []).forEach(p => {
                    if (typeof p.rsccMin !== 'number') {
                        p.noExperimentalDensity = true;
                        if (!p._backendSynced) {
                            p.verdict = buildClientMurshudovVerdict(p, p.propkaEngine || 'Carbox');
                        }
                        changed = true;
                    }
                });
                if (changed) {
                    renderPairCards();
                    if (activePairIdx >= 0 && discoveredPairs[activePairIdx]) {
                        safeSet('studio-overlay-verdict', discoveredPairs[activePairIdx].verdict);
                        updateDensityValidationInspector(discoveredPairs[activePairIdx]);
                    }
                }
            }
            showToast(`Could not load experimental 2Fo-Fc map for ${currentPdbId}. Structure factors (diffraction reflections) were not deposited in WWPDB for this entry.`, 'warning');
        } finally {
            if (myEpoch === densityLoadEpoch) isDensityFetching = false;
        }
    }

    async function toggleFoFcPosDifferenceMap(forceState = null) {
        isFoFcPosActive = forceState !== null ? forceState : !isFoFcPosActive;
        const btn = document.getElementById('btn-studio-fofc-pos');
        if (btn) btn.classList.toggle('active', isFoFcPosActive);

        if (!isFoFcPosActive) {
            renderActiveDensitySurfaces();
            updateDensityStatusText();
            return;
        }

        if (!currentPdbId && !currentModelData) {
            showToast('Please load a macromolecular structure first to view difference density maps.', 'warning');
            isFoFcPosActive = false;
            if (btn) btn.classList.remove('active');
            return;
        }

        await ensureFoFcMapLoaded();
        if (!activeDensityVolDataFoFc) {
            isFoFcPosActive = false;
            if (btn) btn.classList.remove('active');
            updateDensityStatusText();
            return;
        }

        renderActiveDensitySurfaces();
        showToast(`Rendered +Fo-Fc Positive Difference Map (+${densityPosDiffSigma.toFixed(1)}σ Green Wireframe: Missing Features)`, 'success');
        updateDensityStatusText();
    }

    async function toggleFoFcNegDifferenceMap(forceState = null) {
        isFoFcNegActive = forceState !== null ? forceState : !isFoFcNegActive;
        const btn = document.getElementById('btn-studio-fofc-neg');
        if (btn) btn.classList.toggle('active', isFoFcNegActive);

        if (!isFoFcNegActive) {
            renderActiveDensitySurfaces();
            updateDensityStatusText();
            return;
        }

        if (!currentPdbId && !currentModelData) {
            showToast('Please load a macromolecular structure first to view difference density maps.', 'warning');
            isFoFcNegActive = false;
            if (btn) btn.classList.remove('active');
            return;
        }

        await ensureFoFcMapLoaded();
        if (!activeDensityVolDataFoFc) {
            isFoFcNegActive = false;
            if (btn) btn.classList.remove('active');
            updateDensityStatusText();
            return;
        }

        renderActiveDensitySurfaces();
        showToast(`Rendered -Fo-Fc Negative Difference Map (-${densityNegDiffSigma.toFixed(1)}σ Red Wireframe: Excess Features)`, 'success');
        updateDensityStatusText();
    }

    async function ensureFoFcMapLoaded() {
        if (activeDensityVolDataFoFc) return;
        const statusEl = document.getElementById('studio-density-status-text');
        if (statusEl) statusEl.textContent = 'Fetching Fo-Fc...';

        if (!currentPdbId && !currentModelData) {
            isFoFcPosActive = false;
            isFoFcNegActive = false;
            const btnPos = document.getElementById('btn-studio-fofc-pos');
            const btnNeg = document.getElementById('btn-studio-fofc-neg');
            if (btnPos) btnPos.classList.remove('active');
            if (btnNeg) btnNeg.classList.remove('active');
            if (statusEl) statusEl.textContent = 'No Structure';
            return;
        }

        const myEpoch = densityLoadEpoch;
        isDensityFetching = true;
        try {
            showToast(`Fetching Fo-Fc difference map for ${currentPdbId}...`, 'info');
            const buf = await fetchDensityMapBuffer(currentPdbId, 'fofc');
            if (myEpoch !== densityLoadEpoch) return;
            activeDensityBufferFoFc = buf;
            activeDensityVolDataFoFc = new $3Dmol.VolumeData(buf, 'ccp4');
            alignVolumeDataToProtein(activeDensityVolDataFoFc);
            cachedHistFoFc = null;
            const srcLbl = (cachedBcifMapBundle && cachedBcifMapBundle.sourceLabel) || (densitySource === 'pdb-redo' ? 'PDB-REDO' : 'PDBe (EBI)');
            registerLoadedCcp4Map(2, 'mFo-DFc', buf, activeDensityVolDataFoFc, srcLbl);
            try { scanAndPopulateBlobs(blobNegateMode, false); } catch (_) {}
        } catch (err) {
            if (myEpoch !== densityLoadEpoch || (err && err.name === 'AbortError')) return;
            console.error('Fo-Fc fetch error:', err);
            isFoFcPosActive = false;
            isFoFcNegActive = false;
            const btnPos = document.getElementById('btn-studio-fofc-pos');
            const btnNeg = document.getElementById('btn-studio-fofc-neg');
            if (btnPos) btnPos.classList.remove('active');
            if (btnNeg) btnNeg.classList.remove('active');
            if (statusEl) statusEl.textContent = 'Diff map unavailable';
            showToast(`Could not load difference map for ${currentPdbId}. Fo-Fc difference map is not available in public databases for this entry.`, 'warning');
        } finally {
            if (myEpoch === densityLoadEpoch) isDensityFetching = false;
        }
    }

    function updateDensityStatusText() {
        const statusEl = document.getElementById('studio-density-status-text');
        const btnTri = document.getElementById('btn-studio-trimap');
        const allActive = is2FoFcActive && isFoFcPosActive && isFoFcNegActive;
        if (btnTri) {
            btnTri.classList.toggle('active', allActive);
            const txtAll = document.getElementById('txt-density-all');
            if (txtAll) txtAll.textContent = allActive ? t('density_all_on') : t('density_all_on_off');
        }

        if (!statusEl) return;
        const scopeKey = densityScope === 'sphere' ? 'density_scope_focus' : `density_scope_${densityScope}`;
        const scopeLbl = t(scopeKey) || densityScope;
        if (allActive) {
            statusEl.textContent = t('density_tricolor', { scope: scopeLbl });
            return;
        }
        const parts = [];
        if (is2FoFcActive) parts.push('2Fo-Fc');
        if (isFoFcPosActive) parts.push('+Diff');
        if (isFoFcNegActive) parts.push('-Diff');
        statusEl.textContent = parts.length ? `${parts.join(', ')} (${scopeLbl})` : t('lbl_no_map');
    }

    function applyNmrValidationCardUI() {
        const res1DensityEl = document.getElementById('val-res1-density');
        const res1DiffEl = document.getElementById('val-res1-diff-sub');
        const res2DensityEl = document.getElementById('val-res2-density');
        const res2DiffEl = document.getElementById('val-res2-diff-sub');
        const statusBadge = document.getElementById('studio-val-status-badge');
        const verdictTitle = document.getElementById('val-verdict-title');
        const verdictDesc = document.getElementById('val-verdict-desc');
        const verdictIcon = document.getElementById('val-verdict-icon');
        const verdictCard = document.getElementById('val-model-verdict-card');
        if (res1DensityEl) res1DensityEl.textContent = 'NMR';
        if (res2DensityEl) res2DensityEl.textContent = 'NMR';
        if (res1DiffEl) res1DiffEl.textContent = t('nmr_sub1');
        if (res2DiffEl) res2DiffEl.textContent = t('nmr_sub2', { cur: currentActiveModelId, tot: Math.max(1, currentEnsembleModelIds.length) });
        if (statusBadge) {
            statusBadge.textContent = t('nmr_badge');
            statusBadge.style.background = 'rgba(56, 189, 248, 0.16)';
            statusBadge.style.color = '#38bdf8';
            statusBadge.style.borderColor = 'rgba(56, 189, 248, 0.38)';
        }
        if (verdictCard) verdictCard.style.borderLeftColor = '#38bdf8';
        if (verdictIcon) {
            verdictIcon.className = 'fa-solid fa-wave-square';
            verdictIcon.style.color = '#38bdf8';
        }
        if (verdictTitle) {
            verdictTitle.textContent = t('nmr_title', { n: Math.max(1, currentEnsembleModelIds.length) });
            verdictTitle.style.color = '#38bdf8';
        }
        if (verdictDesc) {
            verdictDesc.textContent = t('nmr_desc', {
                pdb: currentPdbId || 'PDB',
                method: currentExperimentalMethod || 'SOLUTION NMR',
                cur: currentActiveModelId
            });
        }
    }

    function updateDensityValidationInspector(pair) {
        if (currentExperimentalMethod && currentExperimentalMethod.includes('NMR')) {
            applyNmrValidationCardUI();
            return;
        }
        if (!pair) return;
        const res1DensityEl = document.getElementById('val-res1-density');
        const res1DiffEl = document.getElementById('val-res1-diff-sub');
        const res2DensityEl = document.getElementById('val-res2-density');
        const res2DiffEl = document.getElementById('val-res2-diff-sub');
        const statusBadge = document.getElementById('studio-val-status-badge');
        const verdictTitle = document.getElementById('val-verdict-title');
        const verdictDesc = document.getElementById('val-verdict-desc');
        const verdictIcon = document.getElementById('val-verdict-icon');
        const verdictCard = document.getElementById('val-model-verdict-card');

        if (!res1DensityEl) return;

        function applyValidationUI(z1, z2, diff1, diff2) {
            window._reapplyLastDensityValidation = () => applyValidationUI(z1, z2, diff1, diff2);
            const lang = currentLanguage || 'en';
            if (res1DensityEl && z1 !== null) res1DensityEl.textContent = `${z1.toFixed(1)} σ`;
            if (res2DensityEl && z2 !== null) res2DensityEl.textContent = `${z2.toFixed(1)} σ`;
            if (res1DiffEl && diff1 !== null) res1DiffEl.textContent = `Fo-Fc: ${diff1 >= 0 ? '+' : ''}${diff1.toFixed(1)} σ`;
            if (res2DiffEl && diff2 !== null) res2DiffEl.textContent = `Fo-Fc: ${diff2 >= 0 ? '+' : ''}${diff2.toFixed(1)} σ`;

            const lowRscc = (typeof pair.rsccMin === 'number' && pair.rsccMin < 0.70);
            const isModelError = lowRscc || (z1 !== null && z1 < 1.0) || (z2 !== null && z2 < 1.0) || diff1 <= -3.0 || diff2 <= -3.0;
            const isModerate = !isModelError && ((z1 !== null && z1 < 1.5) || (z2 !== null && z2 < 1.5) || (typeof pair.rsccMin === 'number' && pair.rsccMin < 0.80));

            if (isModelError) {
                if (statusBadge) {
                    statusBadge.textContent = lang === 'az' ? 'Potensial Model Xətası' : (lang === 'he' ? 'שגיאת מודל אפשרית' : 'Potential Model Error');
                    statusBadge.style.background = 'rgba(239, 68, 68, 0.15)';
                    statusBadge.style.color = '#ef4444';
                    statusBadge.style.borderColor = 'rgba(239, 68, 68, 0.3)';
                }
                if (verdictCard) verdictCard.style.borderLeftColor = '#ef4444';
                if (verdictIcon) {
                    verdictIcon.className = 'fa-solid fa-triangle-exclamation';
                    verdictIcon.style.color = '#ef4444';
                }
                if (verdictTitle) {
                    verdictTitle.textContent = lang === 'az' ? 'Model Xətası / Artefakt Xəbərdarlığı' : (lang === 'he' ? 'אזהרת שגיאת מודל / ארטיפקט' : 'Model Error / Artifact Warning');
                    verdictTitle.style.color = '#ef4444';
                }
                if (verdictDesc) {
                    verdictDesc.textContent = lang === 'az'
                        ? 'Karboksilat qrupunda aşağı 2Fo-Fc elektron sıxlığı (<1.0σ) və/və ya güclü mənfi Fo-Fc fərq sıxlığı (qırmızı tor) müşahidə olunur. Bu təmas həqiqi LBHB əvəzinə kristalloqrafik model xətası ola bilər.'
                        : (lang === 'he'
                            ? 'לקבוצת הקרבוקסילט צפיפות אלקטרונים 2Fo-Fc נמוכה (<1.0σ) ו/או צפיפות הפרש שלילית Fo-Fc (רשת אדומה). ייתכן שמדובר בשגיאת מודל קריסטלוגרפי ולא בקשר LBHB אמיתי.'
                            : 'Carboxylate group has low 2Fo-Fc electron density (<1.0σ) and/or strong negative Fo-Fc difference density (red mesh). This carboxyl contact is likely a crystallographic model error rather than a genuine low-barrier hydrogen bond.');
                }
            } else if (isModerate) {
                if (statusBadge) {
                    statusBadge.textContent = lang === 'az' ? 'Orta Sıxlıq' : (lang === 'he' ? 'צפיפות בינונית' : 'Moderate Density');
                    statusBadge.style.background = 'rgba(245, 158, 11, 0.15)';
                    statusBadge.style.color = '#f59e0b';
                    statusBadge.style.borderColor = 'rgba(245, 158, 11, 0.3)';
                }
                if (verdictCard) verdictCard.style.borderLeftColor = '#f59e0b';
                if (verdictIcon) {
                    verdictIcon.className = 'fa-solid fa-circle-info';
                    verdictIcon.style.color = '#f59e0b';
                }
                if (verdictTitle) {
                    verdictTitle.textContent = lang === 'az' ? 'Orta Səviyyəli Sıxlıq Dəstəyi' : (lang === 'he' ? 'תמיכת צפיפות בינונית' : 'Moderate Density Support');
                    verdictTitle.style.color = '#f59e0b';
                }
                if (verdictDesc) {
                    verdictDesc.textContent = lang === 'az'
                        ? 'Karboksilat elektron sıxlığı orta səviyyədədir (1.0 – 1.5σ). Alternativ konformasiya və ya lokal elastiklik üçün fərq xəritəsini yoxlayın.'
                        : (lang === 'he'
                            ? 'צפיפות האלקטרונים של הקרבוקסילט בינונית (1.0–1.5σ). בדוק את מפת ההפרש לקונפורמציות חלופיות או גמישות מקומית.'
                            : 'Carboxylate electron density is moderate (1.0 - 1.5σ). Inspect difference map for potential alternate conformations or local flexibility.');
                }
            } else {
                if (statusBadge) {
                    statusBadge.textContent = lang === 'az' ? 'Güclü Təsdiqlənib' : (lang === 'he' ? 'מאומת בחוזקה' : 'Strongly Validated');
                    statusBadge.style.background = 'rgba(74, 222, 128, 0.15)';
                    statusBadge.style.color = '#4ade80';
                    statusBadge.style.borderColor = 'rgba(74, 222, 128, 0.3)';
                }
                if (verdictCard) verdictCard.style.borderLeftColor = '#4ade80';
                if (verdictIcon) {
                    verdictIcon.className = 'fa-solid fa-circle-check';
                    verdictIcon.style.color = '#4ade80';
                }
                if (verdictTitle) {
                    verdictTitle.textContent = lang === 'az' ? 'Eksperimental Sıxlıq Təsdiqlənib' : (lang === 'he' ? 'צפיפות ניסיונית מאומתת' : 'Experimental Density Validated');
                    verdictTitle.style.color = '#4ade80';
                }
                if (verdictDesc) {
                    verdictDesc.textContent = lang === 'az'
                        ? 'Hər iki Asp/Glu karboksilat qrupu mənfi fərq pikləri olmadan güclü 2Fo-Fc elektron sıxlığı (Z > 1.5σ) ilə tam əhatə olunub.'
                        : (lang === 'he'
                            ? 'שתי קבוצות הקרבוקסילט Asp/Glu עטופות בצפיפות אלקטרונים חזקה 2Fo-Fc (Z > 1.5σ) ללא שיאי הפרש שליליים.'
                            : 'Both Asp/Glu carboxylate groups are completely wrapped in strong 2Fo-Fc electron density (Z > 1.5σ) with no negative difference peaks.');
                }
            }
        }

        function applyNoExperimentalDensityUI() {
            if (res1DensityEl) res1DensityEl.textContent = 'N/A';
            if (res2DensityEl) res2DensityEl.textContent = 'N/A';
            if (res1DiffEl) res1DiffEl.textContent = 'Fo-Fc: No SF Map';
            if (res2DiffEl) res2DiffEl.textContent = 'Fo-Fc: No SF Map';
            if (statusBadge) {
                statusBadge.textContent = 'No Experimental SF';
                statusBadge.style.background = 'rgba(239, 68, 68, 0.16)';
                statusBadge.style.color = '#f87171';
                statusBadge.style.borderColor = 'rgba(239, 68, 68, 0.35)';
            }
            if (verdictCard) verdictCard.style.borderLeftColor = '#ef4444';
            if (verdictIcon) {
                verdictIcon.className = 'fa-solid fa-ban';
                verdictIcon.style.color = '#f87171';
            }
            if (verdictTitle) {
                verdictTitle.textContent = 'REJECTED – No Experimental Electron Density';
                verdictTitle.style.color = '#f87171';
            }
            if (verdictDesc) {
                verdictDesc.textContent = `No experimental structure factors (2Fo-Fc / Fo-Fc maps) were deposited in wwPDB for ${currentPdbId || 'this entry'}. Under Prof. Garib Murshudov's Experimental Electron Density Law, protonation cannot be confirmed without experimental reflection data.`;
            }
        }

        function sampleRealVolumeSigma(atom, volData) {
            if (!atom || !volData || !volData.data || typeof volData.getIndex !== 'function') return null;
            const rms = computeMapRMS(volData);
            if (!rms || rms < 1e-7) return null;
            const idx = volData.getIndex(Number(atom.x), Number(atom.y), Number(atom.z));
            if (idx < 0 || idx >= volData.data.length) return null;
            return volData.data[idx] / rms;
        }

        // Try local or explicit REST API when available; on static hosts fall straight through to in-memory VolumeServer map sampling
        const densityStatsReq = hasCarboxApiBackend()
            ? fetch(`${getCarboxApiBase()}/api/density/stats/${encodeURIComponent(currentPdbId)}`, { mode: getCarboxApiBase() ? 'cors' : 'same-origin' })
                .then(res => res.ok ? res.json() : null)
            : Promise.reject(new Error('Static host'));

        densityStatsReq
            .then(stats => {
                if (!stats || !stats.residues) throw new Error('No API stats');
                // Extract unit cell parameters if not yet present
                if (stats.unit_cell && stats.unit_cell.a > 5.0) {
                    unitCellParams = {
                        a: Number(stats.unit_cell.a),
                        b: Number(stats.unit_cell.b),
                        c: Number(stats.unit_cell.c),
                        alpha: Number(stats.unit_cell.alpha || 90.0),
                        beta: Number(stats.unit_cell.beta || 90.0),
                        gamma: Number(stats.unit_cell.gamma || 90.0),
                        spaceGroup: stats.spacegroup || stats.space_group || 'P 1'
                    };
                    safeSet('studio-cell-lengths', `${unitCellParams.a.toFixed(2)}, ${unitCellParams.b.toFixed(2)}, ${unitCellParams.c.toFixed(2)} Å`);
                    safeSet('studio-cell-angles', `${unitCellParams.alpha.toFixed(1)}°, ${unitCellParams.beta.toFixed(1)}°, ${unitCellParams.gamma.toFixed(1)}°`);
                    safeSet('studio-spacegroup-badge', unitCellParams.spaceGroup);
                }
                const r1Stat = stats.residues.find(r => r.chain === pair.chain1 && Number(r.resi) === Number(pair.resi1));
                const r2Stat = stats.residues.find(r => r.chain === pair.chain2 && Number(r.resi) === Number(pair.resi2));

                if (!r1Stat && !r2Stat) {
                    throw new Error('Residue density stats unavailable');
                }
                const z1 = r1Stat ? Number(r1Stat.carboxyl_z_score ?? r1Stat.avg_z_score) : null;
                const z2 = r2Stat ? Number(r2Stat.carboxyl_z_score ?? r2Stat.avg_z_score) : null;
                const diff1 = r1Stat && r1Stat.fofc_diff_z != null ? Number(r1Stat.fofc_diff_z) : 0.0;
                const diff2 = r2Stat && r2Stat.fofc_diff_z != null ? Number(r2Stat.fofc_diff_z) : 0.0;
                applyValidationUI(z1, z2, diff1, diff2);
            })
            .catch(() => {
                // Scientific Integrity Guard: NEVER fabricate 2Fo-Fc σ values from B-factors.
                // Only display σ values if a genuine experimental 2Fo-Fc map is loaded in memory.
                if (activeDensityVolData2FoFc && pair.bestO1 && pair.bestO2) {
                    const z1 = sampleRealVolumeSigma(pair.bestO1, activeDensityVolData2FoFc);
                    const z2 = sampleRealVolumeSigma(pair.bestO2, activeDensityVolData2FoFc);
                    if (z1 !== null && z2 !== null) {
                        const diff1 = activeDensityVolDataFoFc ? (sampleRealVolumeSigma(pair.bestO1, activeDensityVolDataFoFc) ?? 0.0) : 0.0;
                        const diff2 = activeDensityVolDataFoFc ? (sampleRealVolumeSigma(pair.bestO2, activeDensityVolDataFoFc) ?? 0.0) : 0.0;
                        applyValidationUI(z1, z2, diff1, diff2);
                        return;
                    }
                }
                if (!experimentalDensityMissingForPdb && !pair.noExperimentalDensity) {
                    if (res1DensityEl) res1DensityEl.textContent = '...';
                    if (res2DensityEl) res2DensityEl.textContent = '...';
                    if (res1DiffEl) res1DiffEl.textContent = 'Streaming 2Fo-Fc';
                    if (res2DiffEl) res2DiffEl.textContent = 'VolumeServer';
                    if (statusBadge) {
                        statusBadge.textContent = 'Loading Map';
                        statusBadge.style.background = 'rgba(56, 189, 248, 0.14)';
                        statusBadge.style.color = '#38bdf8';
                        statusBadge.style.borderColor = 'rgba(56, 189, 248, 0.35)';
                    }
                    if (verdictCard) verdictCard.style.borderLeftColor = '#38bdf8';
                    if (verdictIcon) {
                        verdictIcon.className = 'fa-solid fa-spinner fa-spin';
                        verdictIcon.style.color = '#38bdf8';
                    }
                    if (verdictTitle) {
                        verdictTitle.textContent = 'Loading Experimental Electron Density...';
                        verdictTitle.style.color = '#38bdf8';
                    }
                    if (verdictDesc) {
                        verdictDesc.textContent = `Streaming experimental 2mFo-DFc / mFo-DFc maps for ${currentPdbId || 'this entry'} from RCSB VolumeServer / PDBe to validate carboxylate density directly in WebGL.`;
                    }
                    return;
                }
                applyNoExperimentalDensityUI();
            });
    }

    async function loadCustomMapArrayBuffer(buffer, filename = 'custom.ccp4') {
        if (!buffer || buffer.byteLength < 50) return;
        ensureViewer();
        hideEmptyState();
        const lowerName = filename.toLowerCase();
        if (lowerName.endsWith('.mtz')) {
            showToast(`MTZ reflection file detected (${filename}). Converting to real-space 2Fo-Fc CCP4 density map...`, 'info');
        }
        try {
            buffer = await decompressGzipIfNeeded(buffer);
            if (!buffer || buffer.byteLength < 1024) {
                showToast(`Map file is too small or invalid: ${filename}`, 'warning');
                return;
            }
            showToast(`Parsing custom map ${filename}...`, 'info');
            const targetAtoms = (viewer && typeof viewer.selectedAtoms === 'function') ? (viewer.selectedAtoms({}) || []) : [];
            if (!targetAtoms.length) {
                densityScope = 'all';
                document.querySelectorAll('.density-scope-btn').forEach(b => b.classList.remove('active'));
                const btnAll = document.getElementById('btn-density-scope-all');
                if (btnAll) btnAll.classList.add('active');
            }
            const mode2 = boxCcp4BufferToProtein(ensureMode2MapBuffer(buffer), 6.0, viewer, currentModelData);
            activeDensityBuffer2FoFc = mode2;
            activeDensityVolData2FoFc = new $3Dmol.VolumeData(mode2, 'ccp4');
            cachedHist2FoFc = null;
            registerLoadedCcp4Map(1, `Custom (${filename})`, mode2, activeDensityVolData2FoFc, 'Local Upload');
            is2FoFcActive = true;
            const btn = document.getElementById('btn-studio-2fofc');
            if (btn) btn.classList.add('active');
            renderActiveDensitySurfaces();
            updateDensityStatusText();
            if (viewer) viewer.render();
            showToast(`Rendered custom electron density map (${filename})`, 'success');
        } catch (e) {
            console.error('Custom map parse error:', e);
            showToast(`Failed to parse map file ${filename}`, 'error');
        }
    }


    // ─── Hydrogen Bond Network Scanner (Polar Interaction Tool) ────
    let hBondShapes = [];

    function clearHBondShapes() {
        if (!viewer) return;
        hBondShapes.forEach(s => {
            try { viewer.removeShape(s); } catch (e) {}
            try { viewer.removeLabel(s); } catch (e) {}
        });
        hBondShapes = [];
    }

    function scanHydrogenBondNetwork(pair, bO1 = null, bO2 = null) {
        clearHBondShapes();
        if (!pair || !viewer) return 0;
        try {
            const o1 = bO1 || pair.bestO1;
            const o2 = bO2 || pair.bestO2;
            if (!o1 || !o2) return 0;

            let hBondCount = 0;

            // 1. Central Carboxyl-Carboxyl Hydrogen Bond (Dyad LBHB)
            const dyadDist = Math.hypot(o1.x - o2.x, o1.y - o2.y, o1.z - o2.z);
            if (dyadDist <= 3.5 && dyadDist >= 1.8) {
                hBondCount++;
                const isLBHB = dyadDist <= 2.55;
                const dyadCyl = viewer.addCylinder({
                    start: { x: o1.x, y: o1.y, z: o1.z },
                    end: { x: o2.x, y: o2.y, z: o2.z },
                    radius: 0.08,
                    color: isLBHB ? '#10b981' : '#34d399',
                    dashed: true
                });
                if (dyadCyl) hBondShapes.push(dyadCyl);

                const dyadLbl = viewer.addLabel(
                    `${dyadDist.toFixed(2)}Å (${isLBHB ? 'LBHB O···O' : 'H-Bond O···O'})`,
                    {
                        position: { x: (o1.x + o2.x) / 2, y: (o1.y + o2.y) / 2 + 0.35, z: (o1.z + o2.z) / 2 },
                        fontSize: 10,
                        font: 'sans-serif',
                        fontColor: '#ffffff',
                        backgroundColor: isLBHB ? '#065f46' : '#047857',
                        backgroundOpacity: 0.95,
                        borderColor: '#10b981',
                        borderThickness: 1.0,
                        inFront: true
                    }
                );
                if (dyadLbl) hBondShapes.push(dyadLbl);
            }

            // 2. Surrounding Polar Heteroatoms (<= 3.5 Å to either o1 or o2)
            const resi1 = parseInt(pair.resi1, 10);
            const resi2 = parseInt(pair.resi2, 10);
            const allAtoms = viewer.selectedAtoms({}) || [];

            const polarAtoms = allAtoms.filter(a => {
                const name = String(a.atom || a.name || '').toUpperCase();
                const elem = String(a.elem || a.element || '').toUpperCase();
                const isOorN = elem === 'O' || elem === 'N' || name.startsWith('O') || name.startsWith('N');
                if (!isOorN) return false;
                const aResi = parseInt(a.resi, 10);
                const aChain = String(a.chain || '');
                // Exclude the carboxyl oxygen atoms of the pair residues themselves
                if (aChain === String(pair.chain1 || '') && aResi === resi1) {
                    if (['OD1', 'OD2', 'OE1', 'OE2'].includes(name)) return false;
                }
                if (aChain === String(pair.chain2 || '') && aResi === resi2) {
                    if (['OD1', 'OD2', 'OE1', 'OE2'].includes(name)) return false;
                }
                return true;
            });

            polarAtoms.forEach(a => {
                const ax = Number(a.x), ay = Number(a.y), az = Number(a.z);
                const d1 = Math.hypot(ax - o1.x, ay - o1.y, az - o1.z);
                const d2 = Math.hypot(ax - o2.x, ay - o2.y, az - o2.z);
                const targetO = d1 < d2 ? o1 : o2;
                const minD = Math.min(d1, d2);

                if (minD <= 3.5 && minD >= 2.0) {
                    hBondCount++;
                    const cyl = viewer.addCylinder({
                        start: { x: targetO.x, y: targetO.y, z: targetO.z },
                        end: { x: ax, y: ay, z: az },
                        radius: 0.06,
                        color: '#10b981',
                        dashed: true
                    });
                    if (cyl) hBondShapes.push(cyl);

                    const resLabel = `${a.resn || ''}${a.resi || ''}${a.chain ? ':' + a.chain : ''}`;
                    const atomLabel = a.atom || a.name || '';
                    const lbl = viewer.addLabel(`${minD.toFixed(2)}Å (${resLabel} ${atomLabel})`, {
                        position: { x: (targetO.x + ax) / 2, y: (targetO.y + ay) / 2 + 0.25, z: (targetO.z + az) / 2 },
                        fontSize: 9,
                        font: 'sans-serif',
                        fontColor: '#ffffff',
                        backgroundColor: '#065f46',
                        backgroundOpacity: 0.90,
                        borderColor: '#34d399',
                        borderThickness: 1.0,
                        inFront: true
                    });
                    if (lbl) hBondShapes.push(lbl);
                }
            });

            return hBondCount;
        } catch (e) {
            console.warn('[H-Bond Scan] Error:', e);
            return 0;
        }
    }

    // ─── Real-Time Crystallographic Density & Diffraction Telemetry Engine (Coot-Grade Stream) ────
    let activeDiffractionTelemetry = null;
    const crystallographicMapMeta = { 1: null, 2: null };
    const telemetryLogEntries = [];
    const TELEMETRY_MAX_ENTRIES = 500;
    let telemetryActiveFilter = 'all';
    let telemetryPaused = false;
    let telemetryMirrorToCli = true;
    const contourSettleTimers = { 1: null, 2: null };

    function formatTeleTimestamp() {
        const d = new Date();
        const hh = String(d.getHours()).padStart(2, '0');
        const mm = String(d.getMinutes()).padStart(2, '0');
        const ss = String(d.getSeconds()).padStart(2, '0');
        const ms = String(d.getMilliseconds()).padStart(3, '0');
        return `${hh}:${mm}:${ss}.${ms}`;
    }


    function updateTelemetryRibbon() {
        const d = activeDiffractionTelemetry;
        const m1 = crystallographicMapMeta[1];
        const m2 = crystallographicMapMeta[2];
        const entryStr = currentPdbId
            ? `${String(currentPdbId).toUpperCase()}${d && d.resHigh != null ? ` · ${d.resHigh.toFixed(2)} Å` : ''}`
            : '--';
        safeSet('tele-kpi-entry', entryStr);

        let rfStr = '--';
        if (d) {
            const parts = [];
            if (d.rWork != null && d.rFree != null) parts.push(`${d.rWork.toFixed(3)} / ${d.rFree.toFixed(3)}`);
            else if (d.rWork != null) parts.push(`Rw ${d.rWork.toFixed(3)}`);
            if (d.wilsonB != null) parts.push(`B=${d.wilsonB.toFixed(1)} Å²`);
            else if (d.meanB != null) parts.push(`⟨B⟩=${d.meanB.toFixed(1)} Å²`);
            if (parts.length) rfStr = parts.join(' · ');
        }
        safeSet('tele-kpi-rfactors', rfStr);

        const rms1 = m1 ? m1.rms : (activeDensityVolData2FoFc ? computeMapRMS(activeDensityVolData2FoFc, activeDensityBuffer2FoFc) : 0.35);
        const mu1 = m1 ? m1.dmean : 0.0;
        const rho1 = mu1 + densityContourSigma * rms1;
        safeSet('tele-kpi-map1', `${rho1.toFixed(4)} e/Å³ (${densityContourSigma.toFixed(2)} σ)`);

        const rms2 = m2 ? m2.rms : (activeDensityVolDataFoFc ? computeMapRMS(activeDensityVolDataFoFc, activeDensityBufferFoFc) : 0.10);
        const mu2 = m2 ? m2.dmean : 0.0;
        const rho2Pos = mu2 + densityPosDiffSigma * rms2;
        safeSet('tele-kpi-map2', `±${Math.abs(rho2Pos).toFixed(4)} e/Å³ (+${densityPosDiffSigma.toFixed(1)}/-${densityNegDiffSigma.toFixed(1)} σ)`);

        const stepIso = 0.10 * rms1;
        const stepDiff = 0.10 * rms2;
        safeSet('tele-kpi-steps', `${stepIso.toFixed(4)} / ${stepDiff.toFixed(4)} e/Å³`);

        const sg = (unitCellParams && unitCellParams.spaceGroup) || (d && d.spaceGroup) || '--';
        const gridStr = m1 ? `${m1.nc}×${m1.nr}×${m1.ns}` : (unitCellParams ? `${unitCellParams.a.toFixed(1)}×${unitCellParams.b.toFixed(1)}×${unitCellParams.c.toFixed(1)}Å` : '--');
        safeSet('tele-kpi-grid', `${sg} · ${gridStr}`);
    }

    function emitCrystallographicTelemetry(category, plainText, htmlText = null) {
        if (telemetryPaused) return;
        const ts = formatTeleTimestamp();
        const entry = { ts, category: category || 'contour', plain: `[${ts}] ${plainText}` };
        telemetryLogEntries.push(entry);
        if (telemetryLogEntries.length > TELEMETRY_MAX_ENTRIES) {
            telemetryLogEntries.shift();
        }

        const badge = document.getElementById('cxl-telemetry-count-badge');
        if (badge) badge.textContent = String(telemetryLogEntries.length);

        const streamEl = document.getElementById('cxl-telemetry-stream');
        if (streamEl) {
            const lineEl = document.createElement('div');
            const isHidden = telemetryActiveFilter !== 'all' && telemetryActiveFilter !== entry.category;
            lineEl.className = `cxl-tele-line tele-cat-${entry.category}${isHidden ? ' tele-hidden' : ''}`;
            lineEl.dataset.teleCat = entry.category;
            lineEl.innerHTML = `<span class="tele-ts">[${ts}]</span> ${htmlText || escapeHtml(plainText)}`;
            const nearBottom = (streamEl.scrollHeight - streamEl.scrollTop - streamEl.clientHeight) < 42;
            streamEl.appendChild(lineEl);
            while (streamEl.children.length > TELEMETRY_MAX_ENTRIES) {
                streamEl.removeChild(streamEl.firstChild);
            }
            if (nearBottom) streamEl.scrollTop = streamEl.scrollHeight;
        }

        if (telemetryMirrorToCli) {
            const termOut = document.getElementById('carbox-term-output');
            if (termOut) {
                const mirrorEl = document.createElement('div');
                mirrorEl.className = `cxl-term-live-info tele-cat-${entry.category}`;
                mirrorEl.innerHTML = `<span class="tele-ts">[${ts}]</span> ${htmlText || escapeHtml(plainText)}`;
                const nearBottom = (termOut.scrollHeight - termOut.scrollTop - termOut.clientHeight) < 48;
                termOut.appendChild(mirrorEl);
                const liveNodes = termOut.querySelectorAll('.cxl-term-live-info');
                if (liveNodes.length > 160) {
                    liveNodes[0].remove();
                }
                if (nearBottom) termOut.scrollTop = termOut.scrollHeight;
            }
        }
    }


    function registerLoadedCcp4Map(mapNumber, mapLabel, buffer, volData, sourceLabel) {
        const meta = inspectCcp4MapHeader(buffer, volData, mapNumber, mapLabel, sourceLabel);
        crystallographicMapMeta[mapNumber] = meta;
        updateTelemetryRibbon();

        const modeName = meta.mode === 2 ? 'Mode 2 float32' : (meta.mode === 0 ? 'Mode 0 int8' : `Mode ${meta.mode}`);
        const voxStr = meta.voxelA ? ` | Voxel: ${meta.voxelA.toFixed(3)} Å (Nyquist ~${meta.nyquistA.toFixed(2)} Å)` : '';
        const plain1 = `INFO:: [MAP #${mapNumber} ${mapLabel}] Source: ${meta.source} | Grid: ${meta.nc}×${meta.nr}×${meta.ns} (${modeName})${voxStr}`;
        const html1 = `<span class="tele-prefix">INFO::</span> <span class="tele-tag">[MAP #${mapNumber} ${escapeHtml(mapLabel)}]</span> Source: <span class="tele-num">${escapeHtml(meta.source)}</span> | Grid: <span class="tele-num">${meta.nc}×${meta.nr}×${meta.ns}</span> <span class="tele-muted">(${modeName})</span>${escapeHtml(voxStr)}`;
        emitCrystallographicTelemetry('map', plain1, html1);

        const minStr = meta.dmin != null ? meta.dmin.toFixed(4) : '--';
        const maxStr = meta.dmax != null ? `+${meta.dmax.toFixed(4)}` : '--';
        const plain2 = `INFO:: [MAP #${mapNumber} ${mapLabel}] ρ_min=${minStr}  ρ_max=${maxStr}  μ=${meta.dmean.toFixed(5)}  RMS=${meta.rms.toFixed(6)} e/Å³`;
        const html2 = `<span class="tele-prefix">INFO::</span> <span class="tele-tag">[MAP #${mapNumber} ${escapeHtml(mapLabel)}]</span> ρ_min=<span class="tele-neg">${minStr}</span>  ρ_max=<span class="tele-pos">${maxStr}</span>  μ=<span class="tele-num">${meta.dmean.toFixed(5)}</span>  RMS=<span class="tele-num">${meta.rms.toFixed(6)} e/Å³</span>`;
        emitCrystallographicTelemetry('map', plain2, html2);

        if (mapNumber === 1) {
            emitContourTelemetry(1, '2mFo-DFc', densityContourSigma, 0, true);
        } else {
            emitContourTelemetry(2, '+mFo-DFc', densityPosDiffSigma, 0, true);
            emitContourTelemetry(2, '-mFo-DFc', -densityNegDiffSigma, 0, true);
        }
    }

    function emitContourTelemetry(mapNumber, mapLabel, sigmaLevel, deltaSigma = 0, immediateSettled = false) {
        const m1 = crystallographicMapMeta[1];
        const m2 = crystallographicMapMeta[2];
        const rms1 = m1 ? m1.rms : (activeDensityVolData2FoFc ? computeMapRMS(activeDensityVolData2FoFc, activeDensityBuffer2FoFc) : 0.35);
        const rms2 = m2 ? m2.rms : (activeDensityVolDataFoFc ? computeMapRMS(activeDensityVolDataFoFc, activeDensityBufferFoFc) : 0.10);
        const activeMeta = crystallographicMapMeta[mapNumber];
        const rms = mapNumber === 1 ? rms1 : rms2;
        const mu = activeMeta ? activeMeta.dmean : 0.0;
        const rho = mu + sigmaLevel * rms;
        const stepIso = 0.10 * rms1;
        const stepDiff = 0.10 * rms2;
        const pendingVal = immediateSettled ? 0 : (deltaSigma > 0 ? 1 : (deltaSigma < 0 ? -1 : 0));
        const scopeLabel = densityScope === 'sphere' ? `focus ${densityMapRadius}Å` : (densityScope === 'pocket' ? 'pocket 4.5Å' : (densityScope === 'residue' ? 'residue 2.0Å' : 'all'));

        const plain = `INFO:: contour level for map ${mapNumber} (${mapLabel}) is ${rho.toFixed(6)} e/Å³ (${sigmaLevel.toFixed(2)} rmsd) step-size iso: ${stepIso.toFixed(6)} diff: ${stepDiff.toFixed(6)} pending ${pendingVal} [${scopeLabel}]`;
        const pendingCls = pendingVal > 0 ? 'tele-pos' : (pendingVal < 0 ? 'tele-neg' : 'tele-muted');
        const html = `<span class="tele-prefix">INFO::</span> contour level for map <span class="tele-num">${mapNumber}</span> <span class="tele-muted">(${escapeHtml(mapLabel)})</span> is <span class="tele-num">${rho.toFixed(6)}</span> e/Å³ <span class="tele-muted">(${sigmaLevel.toFixed(2)} σ)</span> step-size iso: <span class="tele-num">${stepIso.toFixed(6)}</span> diff: <span class="tele-num">${stepDiff.toFixed(6)}</span> pending <span class="${pendingCls}">${pendingVal}</span> <span class="tele-muted">[${escapeHtml(scopeLabel)}]</span>`;

        updateTelemetryRibbon();
        emitCrystallographicTelemetry('contour', plain, html);

        if (!immediateSettled && pendingVal !== 0) {
            if (contourSettleTimers[mapNumber]) clearTimeout(contourSettleTimers[mapNumber]);
            contourSettleTimers[mapNumber] = setTimeout(() => {
                contourSettleTimers[mapNumber] = null;
                const settledSigma = mapNumber === 1 ? densityContourSigma : (sigmaLevel >= 0 ? densityPosDiffSigma : -densityNegDiffSigma);
                emitContourTelemetry(mapNumber, mapLabel, settledSigma, 0, true);
            }, 140);
        }
    }

    function parseDiffractionTelemetryFromText(rawText, pdbId) {
        return parseDiffractionHeaderCore(rawText, pdbId, { currentPdbId, currentExperimentalMethod, unitCellParams, viewer });
    }

    function emitDiffractionTelemetryBlock(d, sourceTag = 'HEADER') {
        if (!d) return;
        updateTelemetryRibbon();
        const resStr = d.resHigh != null
            ? `${d.resHigh.toFixed(2)} Å${d.resLow != null ? ` (d_max: ${d.resLow.toFixed(2)} Å)` : ''}`
            : 'N/A';
        const plain1 = `INFO:: [DIFFRACTION:${sourceTag}] Entry ${d.pdbId || '--'} | Method: ${d.method} | d_min: ${resStr}${d.wavelength ? ` | λ=${d.wavelength.toFixed(4)} Å` : ''}${d.temperature ? ` | T=${d.temperature.toFixed(0)} K` : ''}`;
        const html1 = `<span class="tele-prefix">INFO::</span> <span class="tele-tag">[DIFFRACTION]</span> Entry <span class="tele-num">${escapeHtml(d.pdbId || '--')}</span> | Method: <span class="tele-num">${escapeHtml(d.method)}</span> | d<sub>min</sub>: <span class="tele-num">${escapeHtml(resStr)}</span>${d.wavelength ? ` | λ=<span class="tele-num">${d.wavelength.toFixed(4)} Å</span>` : ''}${d.temperature ? ` | T=<span class="tele-num">${d.temperature.toFixed(0)} K</span>` : ''}`;
        emitCrystallographicTelemetry('diffraction', plain1, html1);

        const statsParts = [];
        if (d.rWork != null) statsParts.push(`R_work: ${d.rWork.toFixed(4)}`);
        if (d.rFree != null) statsParts.push(`R_free: ${d.rFree.toFixed(4)}`);
        if (d.wilsonB != null) statsParts.push(`Wilson B: ${d.wilsonB.toFixed(2)} Å²`);
        else if (d.meanB != null) statsParts.push(`Mean B: ${d.meanB.toFixed(2)} Å²`);
        if (d.reflnsObs != null) statsParts.push(`Reflns: ${Math.round(d.reflnsObs).toLocaleString()}${d.completeness != null ? ` (${d.completeness.toFixed(1)}% complete)` : ''}`);
        if (statsParts.length) {
            const p2 = `INFO:: [DIFFRACTION] ${statsParts.join(' | ')}`;
            emitCrystallographicTelemetry('diffraction', p2, `<span class="tele-prefix">INFO::</span> <span class="tele-tag">[DIFFRACTION]</span> ${escapeHtml(statsParts.join(' | '))}`);
        }

        if (d.cell && d.cell.a > 5) {
            const volStr = d.volumeA3 ? ` | V=${Math.round(d.volumeA3).toLocaleString()} Å³` : '';
            const p3 = `INFO:: [UNIT-CELL] SG: ${d.spaceGroup || d.cell.spaceGroup || 'P 1'} | a=${d.cell.a.toFixed(2)} b=${d.cell.b.toFixed(2)} c=${d.cell.c.toFixed(2)} Å | α=${d.cell.alpha.toFixed(1)}° β=${d.cell.beta.toFixed(1)}° γ=${d.cell.gamma.toFixed(1)}°${volStr}`;
            emitCrystallographicTelemetry('diffraction', p3, `<span class="tele-prefix">INFO::</span> <span class="tele-tag">[UNIT-CELL]</span> SG: <span class="tele-num">${escapeHtml(d.spaceGroup || d.cell.spaceGroup || 'P 1')}</span> | a=${d.cell.a.toFixed(2)} b=${d.cell.b.toFixed(2)} c=${d.cell.c.toFixed(2)} Å | α=${d.cell.alpha.toFixed(1)}° β=${d.cell.beta.toFixed(1)}° γ=${d.cell.gamma.toFixed(1)}°${escapeHtml(volStr)}`);
        }
    }

    async function enrichDiffractionTelemetryFromRcsb(pdbId) {
        const clean = String(pdbId || '').trim().toUpperCase();
        if (!/^[0-9][A-Z0-9]{3}$/.test(clean)) return;
        try {
            const resp = await fetch(`https://data.rcsb.org/rest/v1/core/entry/${clean}`, { mode: 'cors' });
            if (!resp.ok) return;
            const json = await resp.json();
            if (!activeDiffractionTelemetry || activeDiffractionTelemetry.pdbId !== clean) return;
            let updated = false;
            const ref = Array.isArray(json.refine) && json.refine[0] ? json.refine[0] : null;
            const refl = Array.isArray(json.reflns) && json.reflns[0] ? json.reflns[0] : null;
            const em = Array.isArray(json.em_3d_reconstruction) && json.em_3d_reconstruction[0] ? json.em_3d_reconstruction[0] : null;
            const exptl = Array.isArray(json.exptl) && json.exptl[0] ? json.exptl[0] : null;
            const diffrn = Array.isArray(json.diffrn) && json.diffrn[0] ? json.diffrn[0] : null;
            const wav = Array.isArray(json.diffrn_radiation_wavelength) && json.diffrn_radiation_wavelength[0] ? json.diffrn_radiation_wavelength[0] : null;
            const cell = json.cell || null;
            const sym = json.symmetry || null;

            if (exptl && exptl.method && (!activeDiffractionTelemetry.method || activeDiffractionTelemetry.method === 'X-RAY DIFFRACTION')) {
                const mUpper = String(exptl.method).trim().toUpperCase();
                if (mUpper && mUpper !== activeDiffractionTelemetry.method) { activeDiffractionTelemetry.method = mUpper; updated = true; }
            }
            if (em && activeDiffractionTelemetry.resHigh == null && em.resolution != null) {
                activeDiffractionTelemetry.resHigh = Number(em.resolution);
                updated = true;
            }
            if (wav && activeDiffractionTelemetry.wavelength == null && wav.wavelength != null) {
                activeDiffractionTelemetry.wavelength = Number(wav.wavelength);
                updated = true;
            }
            if (diffrn && activeDiffractionTelemetry.temperature == null && diffrn.ambient_temp != null) {
                activeDiffractionTelemetry.temperature = Number(diffrn.ambient_temp);
                updated = true;
            }
            if (ref) {
                if (activeDiffractionTelemetry.resHigh == null && ref.ls_d_res_high != null) { activeDiffractionTelemetry.resHigh = Number(ref.ls_d_res_high); updated = true; }
                if (activeDiffractionTelemetry.resLow == null && ref.ls_d_res_low != null) { activeDiffractionTelemetry.resLow = Number(ref.ls_d_res_low); updated = true; }
                if (activeDiffractionTelemetry.rWork == null && ref.ls_R_factor_R_work != null) { activeDiffractionTelemetry.rWork = Number(ref.ls_R_factor_R_work); updated = true; }
                if (activeDiffractionTelemetry.rFree == null && ref.ls_R_factor_R_free != null) { activeDiffractionTelemetry.rFree = Number(ref.ls_R_factor_R_free); updated = true; }
                if (activeDiffractionTelemetry.reflnsObs == null && ref.ls_number_reflns_obs != null) { activeDiffractionTelemetry.reflnsObs = Number(ref.ls_number_reflns_obs); updated = true; }
                if (activeDiffractionTelemetry.meanB == null && ref.B_iso_mean != null) { activeDiffractionTelemetry.meanB = Number(ref.B_iso_mean); updated = true; }
            }
            if (refl) {
                if (activeDiffractionTelemetry.wilsonB == null && refl.B_iso_Wilson_estimate != null) { activeDiffractionTelemetry.wilsonB = Number(refl.B_iso_Wilson_estimate); updated = true; }
                if (activeDiffractionTelemetry.completeness == null && refl.percent_possible_obs != null) { activeDiffractionTelemetry.completeness = Number(refl.percent_possible_obs); updated = true; }
                if (activeDiffractionTelemetry.reflnsObs == null && refl.number_obs != null) { activeDiffractionTelemetry.reflnsObs = Number(refl.number_obs); updated = true; }
            }
            if (cell && (!activeDiffractionTelemetry.cell || !activeDiffractionTelemetry.cell.a)) {
                activeDiffractionTelemetry.cell = {
                    a: Number(cell.length_a || 0), b: Number(cell.length_b || 0), c: Number(cell.length_c || 0),
                    alpha: Number(cell.angle_alpha || 90), beta: Number(cell.angle_beta || 90), gamma: Number(cell.angle_gamma || 90),
                    spaceGroup: (sym && sym.space_group_name_H_M) || 'P 1'
                };
                activeDiffractionTelemetry.spaceGroup = activeDiffractionTelemetry.cell.spaceGroup;
                activeDiffractionTelemetry.volumeA3 = computeUnitCellVolume(activeDiffractionTelemetry.cell.a, activeDiffractionTelemetry.cell.b, activeDiffractionTelemetry.cell.c, activeDiffractionTelemetry.cell.alpha, activeDiffractionTelemetry.cell.beta, activeDiffractionTelemetry.cell.gamma);
                updated = true;
            }
            if (updated) {
                emitDiffractionTelemetryBlock(activeDiffractionTelemetry, 'RCSB');
            }
        } catch (_) {}
    }

    function parseAndEmitDiffractionTelemetry(rawText, pdbId) {
        crystallographicMapMeta[1] = null;
        crystallographicMapMeta[2] = null;
        activeDiffractionTelemetry = parseDiffractionTelemetryFromText(rawText, pdbId);
        emitDiffractionTelemetryBlock(activeDiffractionTelemetry, 'FILE');
        if (activeDiffractionTelemetry.resHigh == null || activeDiffractionTelemetry.rWork == null || activeDiffractionTelemetry.wilsonB == null || activeDiffractionTelemetry.reflnsObs == null || activeDiffractionTelemetry.wavelength == null) {
            enrichDiffractionTelemetryFromRcsb(pdbId);
        }
    }


    function emitFocusDensityTelemetry(label, atomObj = null, pairObj = null) {
        const m1 = crystallographicMapMeta[1];
        const m2 = crystallographicMapMeta[2];
        const rms1 = m1 ? m1.rms : (activeDensityVolData2FoFc ? computeMapRMS(activeDensityVolData2FoFc, activeDensityBuffer2FoFc) : 0.35);
        const rms2 = m2 ? m2.rms : (activeDensityVolDataFoFc ? computeMapRMS(activeDensityVolDataFoFc, activeDensityBufferFoFc) : 0.10);

        if (pairObj && pairObj.bestO1 && pairObj.bestO2) {
            const p1 = pairObj.bestO1, p2 = pairObj.bestO2;
            const mid = { x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2, z: (p1.z + p2.z) / 2 };
            const r1 = sampleRawVoxelAtPoint(p1, activeDensityVolData2FoFc);
            const r2 = sampleRawVoxelAtPoint(p2, activeDensityVolData2FoFc);
            const rm = sampleRawVoxelAtPoint(mid, activeDensityVolData2FoFc);
            const dm = sampleRawVoxelAtPoint(mid, activeDensityVolDataFoFc);
            if (r1 !== null || r2 !== null) {
                const s1 = r1 !== null ? `${r1.toFixed(3)} e/Å³ (${(r1 / rms1).toFixed(2)}σ)` : '--';
                const s2 = r2 !== null ? `${r2.toFixed(3)} e/Å³ (${(r2 / rms1).toFixed(2)}σ)` : '--';
                const sm = rm !== null ? `${rm.toFixed(3)} e/Å³ (${(rm / rms1).toFixed(2)}σ)` : '--';
                const sd = dm !== null ? ` | mFo-DFc mid: ${dm >= 0 ? '+' : ''}${dm.toFixed(3)} e/Å³ (${(dm / rms2).toFixed(2)}σ)` : '';
                const plain = `INFO:: [FOCUS ρ(r)] ${label} (d=${pairObj.distance.toFixed(3)} Å) | 2mFo-DFc O1=${s1}, O2=${s2}, H+ mid=${sm}${sd}`;
                emitCrystallographicTelemetry('focus', plain, `<span class="tele-prefix">INFO::</span> <span class="tele-tag">[FOCUS ρ(r)]</span> <span class="tele-num">${escapeHtml(label)}</span> <span class="tele-muted">(d=${pairObj.distance.toFixed(3)} Å)</span> | 2mFo-DFc O<sub>1</sub>=<span class="tele-num">${escapeHtml(s1)}</span>, O<sub>2</sub>=<span class="tele-num">${escapeHtml(s2)}</span>, mid=<span class="tele-pos">${escapeHtml(sm)}</span>${escapeHtml(sd)}`);
                return;
            }
        }
        if (atomObj && typeof atomObj.x === 'number') {
            const r2f = sampleRawVoxelAtPoint(atomObj, activeDensityVolData2FoFc);
            const rff = sampleRawVoxelAtPoint(atomObj, activeDensityVolDataFoFc);
            const bStr = typeof atomObj.b === 'number' ? `B=${atomObj.b.toFixed(1)} Å²` : '';
            const dStr = r2f !== null ? ` | 2mFo-DFc=${r2f.toFixed(4)} e/Å³ (${(r2f / rms1).toFixed(2)}σ)` : '';
            const fStr = rff !== null ? ` | mFo-DFc=${rff >= 0 ? '+' : ''}${rff.toFixed(4)} e/Å³ (${(rff / rms2).toFixed(2)}σ)` : '';
            const plain = `INFO:: [FOCUS] ${label} [${atomObj.x.toFixed(2)}, ${atomObj.y.toFixed(2)}, ${atomObj.z.toFixed(2)}] ${bStr}${dStr}${fStr}`;
            emitCrystallographicTelemetry('focus', plain, `<span class="tele-prefix">INFO::</span> <span class="tele-tag">[FOCUS]</span> <span class="tele-num">${escapeHtml(label)}</span> <span class="tele-muted">[${atomObj.x.toFixed(2)}, ${atomObj.y.toFixed(2)}, ${atomObj.z.toFixed(2)}] ${escapeHtml(bStr)}</span>${escapeHtml(dStr)}${escapeHtml(fStr)}`);
        }
    }

    function formatDiffractionCliReport() {
        const d = activeDiffractionTelemetry || parseDiffractionTelemetryFromText(currentModelData, currentPdbId);
        return formatDiffractionCliReportCore(d, currentPdbId);
    }
    function formatMapInfoCliReport() {
        return formatMapInfoCliReportCore({
            currentPdbId, crystallographicMapMeta, activeDensityVolData2FoFc, activeDensityBuffer2FoFc,
            activeDensityVolDataFoFc, activeDensityBufferFoFc, densitySource, densityScope, densityMapRadius,
            is2FoFcActive, isFoFcPosActive, isFoFcNegActive, densityContourSigma, densityPosDiffSigma, densityNegDiffSigma
        });
    }

    // ─── Crystallographic Unit Cell & Symmetry ─────────────────
    function parseCrystallographicUnitCell(modelText, format) {
        if (!modelText) return;
        let a = 0, b = 0, c = 0, alpha = 90.0, beta = 90.0, gamma = 90.0, sg = 'P 1';

        try {
            if (format === 'pdb' || modelText.includes('CRYST1')) {
                const lines = modelText.split('\n');
                const maxLines = Math.min(lines.length, 1500);
                for (let i = 0; i < maxLines; i++) {
                    const line = lines[i];
                    if (line.startsWith('CRYST1')) {
                        a = parseFloat(line.substring(6, 15)) || 0;
                        b = parseFloat(line.substring(15, 24)) || 0;
                        c = parseFloat(line.substring(24, 33)) || 0;
                        alpha = parseFloat(line.substring(33, 40)) || 90.0;
                        beta = parseFloat(line.substring(40, 47)) || 90.0;
                        gamma = parseFloat(line.substring(47, 54)) || 90.0;
                        sg = line.substring(55, 66).trim() || 'P 1';
                        break;
                    }
                    if (line.startsWith('ATOM  ') || line.startsWith('HETATM')) {
                        break; // Stop scanning once coordinates start
                    }
                }
            } else {
                // mmCIF format
                const matchA = modelText.match(/_cell\.length_a\s+([\d\.]+)/);
                const matchB = modelText.match(/_cell\.length_b\s+([\d\.]+)/);
                const matchC = modelText.match(/_cell\.length_c\s+([\d\.]+)/);
                const matchAlpha = modelText.match(/_cell\.angle_alpha\s+([\d\.]+)/);
                const matchBeta = modelText.match(/_cell\.angle_beta\s+([\d\.]+)/);
                const matchGamma = modelText.match(/_cell\.angle_gamma\s+([\d\.]+)/);
                const matchSg = modelText.match(/_symmetry\.space_group_name_H-M\s+['"]?([^'"\n]+)['"]?/);

                if (matchA) a = parseFloat(matchA[1]) || 0;
                if (matchB) b = parseFloat(matchB[1]) || 0;
                if (matchC) c = parseFloat(matchC[1]) || 0;
                if (matchAlpha) alpha = parseFloat(matchAlpha[1]) || 90.0;
                if (matchBeta) beta = parseFloat(matchBeta[1]) || 90.0;
                if (matchGamma) gamma = parseFloat(matchGamma[1]) || 90.0;
                if (matchSg) sg = matchSg[1].trim() || 'P 1';
            }

            if (a > 5.0 && b > 5.0 && c > 5.0) {
                unitCellParams = { a, b, c, alpha, beta, gamma, spaceGroup: sg };
                safeSet('studio-cell-lengths', `${a.toFixed(2)}, ${b.toFixed(2)}, ${c.toFixed(2)} Å`);
                safeSet('studio-cell-angles', `${alpha.toFixed(1)}°, ${beta.toFixed(1)}°, ${gamma.toFixed(1)}°`);
                safeSet('studio-spacegroup-badge', sg);
            } else {
                unitCellParams = null;
                const isNmr = currentExperimentalMethod.includes('NMR');
                const isAf = currentExperimentalMethod.includes('ALPHAFOLD');
                safeSet('studio-cell-lengths', isNmr ? 'N/A (Solution NMR)' : (isAf ? 'N/A (AlphaFold Predicted)' : 'N/A (Cryo-EM / Non-Crystalline)'));
                safeSet('studio-cell-angles', 'N/A');
                safeSet('studio-spacegroup-badge', isNmr ? 'Solution NMR' : (isAf ? 'AlphaFold' : 'Non-Crystal'));
            }
        } catch (e) {
            console.warn('[Unit Cell Parser] Warning:', e);
        }
        try {
            parseAndEmitDiffractionTelemetry(modelText, currentPdbId);
        } catch (_) {}
    }

    function renderUnitCellBox() {
        // Clear previous unit cell shapes and labels
        unitCellShapes.forEach(s => {
            try { viewer.removeShape(s); } catch (e) {}
            try { viewer.removeLabel(s); } catch (e) {}
        });
        unitCellShapes = [];

        if (!showUnitCell || !unitCellParams || !viewer || unitCellParams.a <= 5.0) {
            if (viewer) viewer.render();
            return;
        }

        const { a, b, c, alpha, beta, gamma, spaceGroup } = unitCellParams;
        if (!a || !b || !c) return;

        const toRad = Math.PI / 180.0;
        const ar = alpha * toRad, br = beta * toRad, gr = gamma * toRad;

        // Basis vectors of the unit cell in Cartesian space
        const ax = a, ay = 0, az = 0;
        const bx = b * Math.cos(gr), by = b * Math.sin(gr), bz = 0;
        const cx = c * Math.cos(br);
        const cy = c * (Math.cos(ar) - Math.cos(br) * Math.cos(gr)) / Math.sin(gr);
        const cz = Math.sqrt(Math.max(0, c * c - cx * cx - cy * cy));

        // Find reference point (center of active pair or model center)
        let refX = 0, refY = 0, refZ = 0;
        const currentPair = discoveredPairs[activePairIdx] || null;
        if (currentPair && currentPair.bestO1) {
            refX = currentPair.bestO1.x;
            refY = currentPair.bestO1.y;
            refZ = currentPair.bestO1.z;
        } else {
            try {
                const atoms = viewer.selectedAtoms({});
                if (atoms && atoms.length) {
                    refX = atoms[0].x;
                    refY = atoms[0].y;
                    refZ = atoms[0].z;
                }
            } catch (e) {}
        }

        // Deorthogonalize to fractional coordinates (u, v, w)
        const w = refZ / (cz || 1.0);
        const v = (refY - w * cy) / (by || 1.0);
        const u = (refX - v * bx - w * cx) / (ax || 1.0);

        // Floor to find unit cell origin containing the reference point
        const u0 = Math.floor(u);
        const v0 = Math.floor(v);
        const w0 = Math.floor(w);

        const ox = u0 * ax + v0 * bx + w0 * cx;
        const oy = v0 * by + w0 * cy;
        const oz = w0 * cz;

        // 8 Vertices of the unit cell box enclosing the active site
        const p0 = { x: ox, y: oy, z: oz };
        const p1 = { x: ox + ax, y: oy + ay, z: oz + az };
        const p2 = { x: ox + bx, y: oy + by, z: oz + bz };
        const p3 = { x: ox + ax + bx, y: oy + ay + by, z: oz + az + bz };
        const p4 = { x: ox + cx, y: oy + cy, z: oz + cz };
        const p5 = { x: ox + ax + cx, y: oy + ay + cy, z: oz + az + cz };
        const p6 = { x: ox + bx + cx, y: oy + by + cy, z: oz + bz + cz };
        const p7 = { x: ox + ax + bx + cx, y: oy + ay + by + cy, z: oz + az + bz + cz };

        const edges = [
            { start: p0, end: p1, color: '#ef4444', radius: 0.28 }, // a-axis (Red)
            { start: p0, end: p2, color: '#10b981', radius: 0.28 }, // b-axis (Green)
            { start: p0, end: p4, color: '#3b82f6', radius: 0.28 }, // c-axis (Blue)
            { start: p1, end: p3, color: '#f59e0b', radius: 0.18 },
            { start: p2, end: p3, color: '#f59e0b', radius: 0.18 },
            { start: p4, end: p5, color: '#f59e0b', radius: 0.18 },
            { start: p4, end: p6, color: '#f59e0b', radius: 0.18 },
            { start: p5, end: p7, color: '#f59e0b', radius: 0.18 },
            { start: p6, end: p7, color: '#f59e0b', radius: 0.18 },
            { start: p1, end: p5, color: '#f59e0b', radius: 0.18 },
            { start: p2, end: p6, color: '#f59e0b', radius: 0.18 },
            { start: p3, end: p7, color: '#f59e0b', radius: 0.18 }
        ];

        edges.forEach(e => {
            const cyl = viewer.addCylinder({
                start: e.start,
                end: e.end,
                radius: e.radius,
                color: e.color,
                fromCap: 1,
                toCap: 1
            });
            if (cyl) unitCellShapes.push(cyl);
        });

        [p0, p1, p2, p3, p4, p5, p6, p7].forEach(pt => {
            const sp = viewer.addSphere({
                center: pt,
                radius: 0.40,
                color: '#f59e0b'
            });
            if (sp) unitCellShapes.push(sp);
        });

        // Unit Cell Title & Space Group Label
        const lblOrigin = viewer.addLabel(`Unit Cell: ${spaceGroup || 'P 1'} (a=${a.toFixed(1)}Å, b=${b.toFixed(1)}Å, c=${c.toFixed(1)}Å)`, {
            position: { x: p0.x, y: p0.y + 0.6, z: p0.z },
            fontSize: 11,
            font: 'sans-serif',
            fontColor: '#ffffff',
            backgroundColor: '#0f172a',
            backgroundOpacity: 0.92,
            borderColor: '#f59e0b',
            borderThickness: 1.5,
            inFront: true
        });
        if (lblOrigin) unitCellShapes.push(lblOrigin);

        // Axis Direction Badges (a: Red, b: Green, c: Blue)
        const lblA = viewer.addLabel('a-axis (Red)', {
            position: { x: (p0.x + p1.x) / 2, y: (p0.y + p1.y) / 2 + 0.4, z: (p0.z + p1.z) / 2 },
            fontSize: 10, fontColor: '#ef4444', backgroundColor: '#0f172a', borderColor: '#ef4444', borderThickness: 1.0, inFront: true
        });
        const lblB = viewer.addLabel('b-axis (Green)', {
            position: { x: (p0.x + p2.x) / 2, y: (p0.y + p2.y) / 2 + 0.4, z: (p0.z + p2.z) / 2 },
            fontSize: 10, fontColor: '#10b981', backgroundColor: '#0f172a', borderColor: '#10b981', borderThickness: 1.0, inFront: true
        });
        const lblC = viewer.addLabel('c-axis (Blue)', {
            position: { x: (p0.x + p4.x) / 2, y: (p0.y + p4.y) / 2 + 0.4, z: (p0.z + p4.z) / 2 },
            fontSize: 10, fontColor: '#38bdf8', backgroundColor: '#0f172a', borderColor: '#38bdf8', borderThickness: 1.0, inFront: true
        });
        if (lblA) unitCellShapes.push(lblA);
        if (lblB) unitCellShapes.push(lblB);
        if (lblC) unitCellShapes.push(lblC);

        viewer.render();
    }

    // ─── Interactive Crystallographic Measurements (Distance / Angle / Dihedral)
    // ─── Interactive Crystallographic Measurements (Distance / Angle / Dihedral)
    let pendingPickShapes = [];
    let currentHoverShapes = [];   // Transient — cleared on mouse-out
    let currentHoverLabels = [];   // Transient — cleared on mouse-out
    let currentClickShapes = [];   // Persistent — cleared only on new click
    let currentClickLabels = [];   // Persistent — cleared only on new click
    let isMeasurementModeActive = false;

    // Clears only the transient hover highlight shapes/labels (mouse-out safe)
    function clearHoverHighlights() {
        if (currentHoverShapes && currentHoverShapes.length > 0) {
            for (let i = 0; i < currentHoverShapes.length; i++) {
                try { viewer.removeShape(currentHoverShapes[i]); } catch (e) {}
            }
            currentHoverShapes = [];
        }
        if (currentHoverLabels && currentHoverLabels.length > 0) {
            for (let i = 0; i < currentHoverLabels.length; i++) {
                try { viewer.removeLabel(currentHoverLabels[i]); } catch (e) {}
            }
            currentHoverLabels = [];
        }
    }

    // Clears only the persistent click-spotlight shapes/labels (called before a new click)
    function clearClickSpotlight() {
        if (currentClickShapes && currentClickShapes.length > 0) {
            for (let i = 0; i < currentClickShapes.length; i++) {
                try { viewer.removeShape(currentClickShapes[i]); } catch (e) {}
            }
            currentClickShapes = [];
        }
        if (currentClickLabels && currentClickLabels.length > 0) {
            for (let i = 0; i < currentClickLabels.length; i++) {
                try { viewer.removeLabel(currentClickLabels[i]); } catch (e) {}
            }
            currentClickLabels = [];
        }
    }

    // ── Persistent click spotlight: clean & uncluttered (no obscuring spheres/labels) ──
    function renderClickSpotlight(atom) {
        clearClickSpotlight();
    }

    // ── Transient hover spotlight (cleared on mouse-out) ──────────────────────
    function renderHoverSpotlight(atom) {
        if (!viewer || !atom) return;
        clearHoverHighlights();

        const isHetLig = Boolean(atom.hetflag && !WATER_RESNAMES.includes(String(atom.resn || '').trim().toUpperCase()));
        const elem = String(atom.elem || atom.atom || 'C').trim().toUpperCase().slice(0, 1);

        // Subtle crystallographic pinpoint halo around the hovered atom only (preserves native stick/ligand colors & bonds)
        const haloRad = isHetLig ? 0.44 : 0.21;
        const ringRad = isHetLig ? 0.54 : 0.30;

        const sHalo = viewer.addSphere({
            center: { x: Number(atom.x), y: Number(atom.y), z: Number(atom.z) },
            radius: haloRad,
            color: '#38bdf8',
            opacity: 0.32,
            clickable: false
        });
        if (sHalo) currentHoverShapes.push(sHalo);

        const sRing = viewer.addSphere({
            center: { x: Number(atom.x), y: Number(atom.y), z: Number(atom.z) },
            radius: ringRad,
            color: '#e0f2fe',
            opacity: 0.42,
            wireframe: true,
            clickable: false
        });
        if (sRing) currentHoverShapes.push(sRing);

        // Crisp floating 3D atom identifier badge
        const resnStr = String(atom.resn || 'RES').toUpperCase();
        const resiStr = String(atom.resi || 1);
        const chainStr = String(atom.chain || 'A');
        const anameStr = String(atom.atom || elem || 'CA').toUpperCase();
        const lbl = viewer.addLabel(`${resnStr} ${chainStr}:${resiStr} · ${anameStr}`, {
            position: { x: Number(atom.x), y: Number(atom.y) + (isHetLig ? 0.52 : 0.36), z: Number(atom.z) },
            fontSize: 10,
            font: 'JetBrains Mono, monospace',
            fontColor: '#f8fafc',
            backgroundColor: '#090d16',
            backgroundOpacity: 0.86,
            borderColor: '#38bdf8',
            borderThickness: 0.9,
            inFront: true
        });
        if (lbl) currentHoverLabels.push(lbl);

        viewer.render();
    }

    function handleAtomNavigate(atomCopy, isAutoHover = false) {
        if (!atomCopy || !viewer) return;
        const x = Number(atomCopy.x), y = Number(atomCopy.y), z = Number(atomCopy.z);
        if (isNaN(x) || isNaN(y) || isNaN(z)) return;

        // When clicked directly on 3D canvas, autoZoom is false so the camera stays in place
        // and the whole protein recolors into depth fog around this atom automatically!
        if (!isAutoHover) {
            const desc = `${atomCopy.resn || ''}${atomCopy.resi}:${atomCopy.atom || ''} (${atomCopy.chain || 'A'})`;
            autoSelectAndFocusAtom([atomCopy], desc, atomCopy, false);
            return;
        }
    }

    /**
     * autoSelectAndFocusAtom — Universal Atom Auto-Click & Depth Fog Engine
     * 
     * Call this from ANY navigation point (3D canvas click, Metals, Ligands, Go to Atom,
     * Benchmark zoom, focusOnResidueOrLigand, etc.) to:
     *   1. Lock the rotation pivot to that exact atom/centroid (all 3 axes orbit it)
     *   2. Register the atom as "clicked" in all UI systems (HUD, pivot badge)
     *   3. Automatically enable Depth Fog & White Focus without touching any button
     *   4. Repaint the entire macromolecule so the selected site is crisp white/gold and
     *      distant residues smoothly fade into dark obsidian shadow (exact parity with manual Depth Fog button)
     *   5. Run Carbox audit asynchronously in the background with zero freezing
     * 
     * @param {Array}   atoms       - Array of atom objects at the target site (residue/ligand/metal)
     * @param {string}  label       - Human-readable label for HUD/badge
     * @param {object}  [singleAtom] - Optional: specific atom to treat as click target
     * @param {boolean} [autoZoom]  - Optional: whether to frame camera zoom (false for direct 3D canvas click)
     */
    function autoSelectAndFocusAtom(atoms, label, singleAtom, autoZoom = false, opts = {}) {
        if (!viewer || !atoms || !atoms.length) return;

        // ── 1. Compute centroid of all atoms at this site ──────────────────────
        let cx = 0, cy = 0, cz = 0, validCount = 0;
        atoms.forEach(a => {
            if (typeof a.x === 'number' && !isNaN(a.x)) {
                cx += a.x; cy += a.y; cz += a.z; validCount++;
            }
        });
        if (!validCount) return;
        cx /= validCount; cy /= validCount; cz /= validCount;

        // ── 2. Choose the representative atom for the "click" target ───────────
        let clickAtom = singleAtom || null;
        if (!clickAtom) {
            clickAtom = atoms.find(a => String(a.atom || a.name || '').toUpperCase() === 'CA')
                     || atoms.find(a => !['H','D'].includes(String(a.elem || '').toUpperCase()))
                     || atoms[0];
        }

        // ── 3. Lock pivot & focal target ──────────────────────────────────────
        currentFocusTarget = { type: 'atom', atom: clickAtom };
        const desc = label || `${clickAtom.resn || ''}${clickAtom.resi}:${clickAtom.atom || ''} (${clickAtom.chain || 'A'})`;
        currentRotationPivot = { x: cx, y: cy, z: cz, label: desc };
        currentRotationPivotCoord = { x: cx, y: cy, z: cz };

        // ── 4. Smooth orientation-preserving crystallographic glide & zoom framing ──
        // Never rotates quaternion unexpectedly; preserves current zoom when already at pocket scale
        // and only interpolates zoom smoothly inside the single quadratic rAF glide if zoomed out.
        const camZ = viewer.CAMERA_Z || 150;
        const curRotZ = (viewer.rotationGroup && viewer.rotationGroup.position) ? Number(viewer.rotationGroup.position.z || 0) : 120;
        const curEyeDist = Math.max(1, camZ - curRotZ);
        let targetRotZ = null;
        if (autoZoom && viewer && (curEyeDist > 34 || curEyeDist < 9)) {
            let maxR2 = 0;
            for (let i = 0; i < atoms.length; i++) {
                const a = atoms[i];
                if (typeof a.x !== 'number' || isNaN(a.x)) continue;
                const dx = a.x - cx, dy = a.y - cy, dz = a.z - cz;
                const d2 = dx * dx + dy * dy + dz * dz;
                if (d2 > maxR2) maxR2 = d2;
            }
            if (atoms.length <= 1 || maxR2 < 0.25) {
                targetRotZ = camZ - 23.2; // Exact crystallographic ~17 Å pocket framing
            } else {
                const fovDeg = viewer.fov || 20;
                const tanHalf = Math.tan((Math.PI * fovDeg) / 360) || 0.176327;
                const span = 2 * Math.max(4.8, Math.sqrt(maxR2));
                const idealDist = Math.max(17, Math.min(34, (0.5 * span) / tanHalf));
                targetRotZ = camZ - idealDist;
            }
        }
        const glideDuration = opts && opts.instant ? 0 : (autoZoom ? 520 : 750);
        try { emitFocusDensityTelemetry(desc, clickAtom, null); } catch (_) {}

        // ── 5. Keep Depth Fog active while respecting user's White Focus preference
        depthCueingEnabled = true;
        const btnDepthFog = document.getElementById('btn-studio-depthfog');
        if (btnDepthFog) btnDepthFog.classList.add('active');

        // ── 6. Update bottom HUD "picked" overlay ──────────────────────────────
        const pickedBox = document.getElementById('studio-overlay-picked-box');
        const pickedVal = document.getElementById('studio-overlay-picked-val');
        if (pickedBox && pickedVal) {
            const lang = currentLanguage || 'en';
            const focusLbl = lang === 'az' ? 'Fokus Atom:' : (lang === 'he' ? 'אטום במוקד:' : 'Focus Atom:');
            pickedBox.style.display = 'inline-flex';
            pickedVal.innerHTML = `<span style="color:var(--accent-cyan); font-weight:700;"><i class="fa-solid fa-bullseye"></i> ${focusLbl}</span> ${escapeHtml(desc)} <span style="opacity:0.75;font-size:10px;">[${cx.toFixed(2)}, ${cy.toFixed(2)}, ${cz.toFixed(2)}]</span>`;
        }

        // ── 7. Update rotation pivot HUD & badge ───────────────────────────────
        const hudVal = document.getElementById('studio-rotation-pivot-val');
        if (hudVal) hudVal.textContent = desc;
        const badge = document.getElementById('studio-pivot-floating-badge');
        const badgeText = document.getElementById('studio-pivot-floating-text');
        if (badge && badgeText) {
            const lang = currentLanguage || 'en';
            const pivotPrefix = lang === 'az' ? 'Fırlanma mərkəzi:' : (lang === 'he' ? 'ציר סיבוב:' : 'Rotation Pivot:');
            const axesLabel = lang === 'az' ? '(X, Y, Z oxları)' : (lang === 'he' ? '(צירי X, Y, Z)' : '(X, Y, Z axes)');
            badgeText.innerHTML = `${pivotPrefix} <strong style="color:var(--accent-cyan);">${escapeHtml(desc)}</strong> <span style="opacity:0.8;font-size:10px;">${axesLabel}</span>`;
            badge.style.display = 'flex';
            badge.style.opacity = '1';
            clearTimeout(badge._hideTimer);
            badge._hideTimer = setTimeout(() => { badge.style.opacity = '0'; setTimeout(() => { if (badge) badge.style.display = 'none'; }, 400); }, 3500);
        }

        // ── 8. Orientation tripod & Density UI ─────────────────────────────────
        try { updateOrientationTripod(); } catch(e) {}
        try { updateDensityFocusUI(); } catch(e) {}

        // ── 9. Non-blocking Carbox audit in background ─────────────────────────
        setTimeout(() => {
            try { auditAtomWithCarbox(clickAtom); } catch(e) {}
        }, 60);

        // ── 10. Repaint atom focus styles immediately, then glide smoothly;
        //        re-carve density sphere once motion settles (!is_moving) so 60fps stays silky!
        applyDepthCueingAndContrast();
        try { renderProtonationModel(currentProtonState || 'none'); } catch(e) {}

        const densityActive = Boolean(is2FoFcActive || isFoFcPosActive || isFoFcNegActive);
        const carvedDistMoved = !lastDensityCarveCenter
            ? Infinity
            : Math.hypot(cx - lastDensityCarveCenter.x, cy - lastDensityCarveCenter.y, cz - lastDensityCarveCenter.z);
        const needsDensityRecarve = densityActive && (densityScope !== 'all') && carvedDistMoved >= 2.0;

        centerOnCoordinate(cx, cy, cz, glideDuration, targetRotZ, needsDensityRecarve ? () => {
            if (is2FoFcActive || isFoFcPosActive || isFoFcNegActive) {
                renderActiveDensitySurfaces();
                if (viewer) viewer.render();
            }
        } : null);
    }

    function enableAtomClickInteraction() {
        if (!viewer) return;
        try {
            viewer.setClickable({}, true, function (atom, viewerInstance, event, container) {
                if (atom) {
                    if (isMeasurementModeActive) {
                        handleAtomPick(atom);
                    } else {
                        handleAtomNavigate(atom, false);
                    }
                }
            });

            viewer.setHoverable({}, true, 
                function (atom, viewerInstance, event, container) {
                    if (atom) {
                        renderHoverSpotlight(atom);

                        const desc = `${atom.resn || ''}${atom.resi || ''}:${atom.atom || ''} (${atom.chain || 'A'})`;
                        const pickedBox = document.getElementById('studio-overlay-picked-box');
                        const pickedVal = document.getElementById('studio-overlay-picked-val');
                        if (pickedBox && pickedVal && !pickedAtoms.length && !currentFocusTarget) {
                            pickedBox.style.display = 'inline-flex';
                            pickedVal.innerHTML = `<span style="color:var(--accent-cyan); font-weight:700;"><i class="fa-solid fa-crosshairs"></i> Hover:</span> ${escapeHtml(desc)} <span style="opacity:0.75;font-size:10px;">[${Number(atom.x).toFixed(2)}, ${Number(atom.y).toFixed(2)}, ${Number(atom.z).toFixed(2)}]</span>`;
                        }
                    }
                },
                function (atom, viewerInstance, event, container) {
                    // Only clear HOVER (transient) highlights — focus target persists!
                    clearHoverHighlights();
                    if (viewer) viewer.render();
                    const pickedBox = document.getElementById('studio-overlay-picked-box');
                    if (pickedBox && !pickedAtoms.length && !currentFocusTarget) {
                        pickedBox.style.display = 'none';
                    }
                }
            );
        } catch (e) {
            console.warn('enableAtomClickInteraction error:', e);
        }
    }

    function handleAtomPick(atom) {
        if (!atom || !viewer) return;
        if (!measureMode) measureMode = 'dist';

        // Clone atom coordinates and identifiers
        const atomCopy = {
            x: Number(atom.x),
            y: Number(atom.y),
            z: Number(atom.z),
            atom: atom.atom || atom.name || atom.elem || 'CA',
            resn: atom.resn || 'UNK',
            resi: atom.resi || 1,
            chain: atom.chain || 'A'
        };

        // Guard: Prevent picking the exact same atom coordinate consecutively
        if (pickedAtoms.length > 0) {
            const prev = pickedAtoms[pickedAtoms.length - 1];
            const dist = Math.hypot(prev.x - atomCopy.x, prev.y - atomCopy.y, prev.z - atomCopy.z);
            if (dist < 0.05) {
                showToast(`Already selected ${atomCopy.resn}${atomCopy.resi}:${atomCopy.atom}. Please click a different atom.`, 'warning');
                return;
            }
        }

        pickedAtoms.push(atomCopy);

        // Trigger Carbox Library Atom Quality & Suspicious Geometry Audit
        try {
            auditAtomWithCarbox(atomCopy);
        } catch (err) {
            console.warn('Carbox atom audit error:', err);
        }

        const atomDesc = `${atomCopy.resn}${atomCopy.resi}:${atomCopy.atom} (${atomCopy.chain})`;
        const needed = measureMode === 'dist' ? 2 : (measureMode === 'angle' ? 3 : 4);

        const pickedBox = document.getElementById('studio-overlay-picked-box');
        const pickedVal = document.getElementById('studio-overlay-picked-val');
        if (pickedBox && pickedVal) {
            pickedBox.style.display = 'inline-flex';
            pickedVal.innerHTML = `<span style="color:var(--accent-amber); font-weight:700;">Pick [${pickedAtoms.length}/${needed}]:</span> ${escapeHtml(atomDesc)}`;
        }

        // Subtle translucent pick marker on clicked atom (never obscures atom color or bond geometry)
        const pickColor = measureMode === 'dist' ? '#38bdf8' : (measureMode === 'angle' ? '#c084fc' : '#fb7185');
        const pickSphere = viewer.addSphere({
            center: { x: atomCopy.x, y: atomCopy.y, z: atomCopy.z },
            radius: 0.16,
            color: pickColor,
            opacity: 0.48,
            wireframe: false,
            clickable: false
        });
        if (pickSphere) pendingPickShapes.push(pickSphere);

        // Clean slender connecting preview line between consecutive picked atoms
        if (pickedAtoms.length > 1) {
            const prev = pickedAtoms[pickedAtoms.length - 2];
            const curr = pickedAtoms[pickedAtoms.length - 1];
            const pickCyl = viewer.addCylinder({
                start: { x: prev.x, y: prev.y, z: prev.z },
                end: { x: curr.x, y: curr.y, z: curr.z },
                radius: 0.032,
                color: pickColor,
                fromCap: 1,
                toCap: 1,
                clickable: false
            });
            if (pickCyl) pendingPickShapes.push(pickCyl);
        }

        viewer.render();

        if (pickedAtoms.length === needed) {
            const type = measureMode === 'dist' ? 'Distance' : (measureMode === 'angle' ? 'Angle' : 'Dihedral');
            addMeasurementWithAtoms(type, [...pickedAtoms]);
            
            // If linked with density, update focus on the completed measurement geometry center
            if (linkDensityWithMeasurements && pickedAtoms.length > 0) {
                const midX = pickedAtoms.reduce((s, a) => s + a.x, 0) / pickedAtoms.length;
                const midY = pickedAtoms.reduce((s, a) => s + a.y, 0) / pickedAtoms.length;
                const midZ = pickedAtoms.reduce((s, a) => s + a.z, 0) / pickedAtoms.length;
                setFocusTarget({ type: 'atom', atom: { x: midX, y: midY, z: midZ, atom: 'MID', resn: 'MEAS', resi: 0, chain: '' } }, false);
            }

            // Clear temporary pick spheres and live cylinders
            pendingPickShapes.forEach(s => {
                try { viewer.removeShape(s); } catch (e) {}
            });
            pendingPickShapes = [];
            pickedAtoms = [];
            if (pickedBox) pickedBox.style.display = 'none';
        } else {
            let nextPrompt = '';
            if (measureMode === 'dist') {
                nextPrompt = `Click 2nd atom to complete distance measurement.`;
            } else if (measureMode === 'angle') {
                nextPrompt = pickedAtoms.length === 1 ? `Click 2nd atom (Vertex B).` : `Click 3rd atom (C) to measure angle.`;
            } else if (measureMode === 'dihedral') {
                nextPrompt = pickedAtoms.length === 1 ? `Click 2nd atom (Axis start).` : (pickedAtoms.length === 2 ? `Click 3rd atom (Axis end).` : `Click 4th atom to calculate dihedral.`);
            }
            showToast(`Pick [${pickedAtoms.length}/${needed}]: ${atomDesc}. ${nextPrompt}`, 'info');
        }
    }

    // ─── Carbox Library Suspicious Atom Audit Engine ────────────────────────
    let lastAuditedAtomResult = null;

    async function auditAtomWithCarbox(atom) {
        if (!atom) return;
        const targetEl = document.getElementById('studio-atom-audit-target');
        const subEl = document.getElementById('studio-atom-audit-sub');
        const badgeEl = document.getElementById('studio-atom-audit-badge');
        const btnAudit = document.getElementById('btn-audit-atom-carbox');
        const detailsEl = document.getElementById('studio-atom-audit-details');
        const flagsEl = document.getElementById('studio-atom-audit-flags');
        const recEl = document.getElementById('studio-atom-audit-rec');
        const restraintBox = document.getElementById('studio-atom-audit-restraint-box');
        const restraintText = document.getElementById('studio-atom-audit-restraint-text');
        const cardEl = document.getElementById('studio-atom-audit-card');
        const iconEl = document.getElementById('studio-atom-audit-icon');

        if (targetEl) targetEl.textContent = `${atom.resn}${atom.resi}:${atom.atom} (${atom.chain})`;
        if (subEl) subEl.textContent = t('audit_running');

        // Extract surrounding atoms from viewer (local neighborhood only to prevent UI freezing)
        let allAtoms = [];
        try {
            if (viewer && typeof viewer.selectedAtoms === 'function') {
                const nx = Number(atom.x), ny = Number(atom.y), nz = Number(atom.z);
                let localAtoms = [];
                if (!isNaN(nx) && !isNaN(ny) && !isNaN(nz)) {
                    localAtoms = viewer.selectedAtoms({ within: { distance: 8.0, sel: { x: nx, y: ny, z: nz } } }) || [];
                }
                if (!localAtoms.length && atom.chain) {
                    localAtoms = viewer.selectedAtoms({ chain: atom.chain, resi: atom.resi }) || [];
                }
                const targetList = (localAtoms.length > 0) ? localAtoms : (viewer.selectedAtoms({}) || []).slice(0, 100);
                allAtoms = targetList.slice(0, 150).map(a => ({
                    id: `${a.chain || 'A'}:${a.resn || 'UNK'}${a.resi || 1}:${a.atom || 'CA'}`,
                    name: a.atom || 'CA',
                    element: (a.elem || a.atom || 'C').replace(/[^a-zA-Z]/g, '').slice(0, 1).toUpperCase(),
                    resn: a.resn || 'UNK',
                    resi: a.resi || 1,
                    chain: a.chain || 'A',
                    x: a.x,
                    y: a.y,
                    z: a.z,
                    b_factor: a.b || 20.0
                }));
            }
        } catch (e) {}

        const targetAtom = {
            id: `${atom.chain || 'A'}:${atom.resn || 'UNK'}${atom.resi || 1}:${atom.atom || 'CA'}`,
            name: atom.atom || 'CA',
            element: (atom.elem || atom.atom || 'C').replace(/[^a-zA-Z]/g, '').slice(0, 1).toUpperCase(),
            resn: atom.resn || 'UNK',
            resi: atom.resi || 1,
            chain: atom.chain || 'A',
            x: atom.x,
            y: atom.y,
            z: atom.z,
            b_factor: atom.b || 20.0
        };

        let audit = null;

        // 1. Try Carbox API endpoint when a local or explicit backend is available
        if (hasCarboxApiBackend()) {
            try {
                const apiBase = getCarboxApiBase();
                const resp = await fetch(`${apiBase}/api/audit-atom`, {
                    method: 'POST',
                    mode: apiBase ? 'cors' : 'same-origin',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        target_atom: targetAtom,
                        all_atoms: allAtoms.slice(0, 500),
                        b_factor_z_cutoff: 3.0,
                        clash_tolerance: 0.40
                    })
                });
                if (resp.ok) {
                    const data = await resp.json();
                    if (data.status === 'success' && data.audit) {
                        audit = data.audit;
                    }
                }
            } catch (e) {
                // Local server offline -> Client-side Carbox engine fallback
            }
        }

        // 2. Client-side Carbox engine fallback (exact algorithmic parity)
        if (!audit) {
            audit = clientSideCarboxAudit(targetAtom, allAtoms);
        }

        lastAuditedAtomResult = audit;
        renderAtomAuditUI(audit);
    }

    function renderAtomAuditUI(audit) {
        if (!audit) return;
        const subEl = document.getElementById('studio-atom-audit-sub');
        const badgeEl = document.getElementById('studio-atom-audit-badge');
        const btnAudit = document.getElementById('btn-audit-atom-carbox');
        const detailsEl = document.getElementById('studio-atom-audit-details');
        const flagsEl = document.getElementById('studio-atom-audit-flags');
        const recEl = document.getElementById('studio-atom-audit-rec');
        const restraintBox = document.getElementById('studio-atom-audit-restraint-box');
        const restraintText = document.getElementById('studio-atom-audit-restraint-text');
        const cardEl = document.getElementById('studio-atom-audit-card');
        const iconEl = document.getElementById('studio-atom-audit-icon');

        // Render UI
        if (badgeEl) {
            badgeEl.style.display = 'inline-block';
            if (audit.severity === 'CRITICAL') {
                badgeEl.textContent = `🚨 ${t('audit_crit')}`;
                badgeEl.style.background = 'rgba(239, 68, 68, 0.2)';
                badgeEl.style.color = '#ef4444';
                badgeEl.style.border = '1px solid rgba(239, 68, 68, 0.4)';
                if (cardEl) cardEl.style.borderColor = 'rgba(239, 68, 68, 0.5)';
                if (iconEl) iconEl.style.color = '#ef4444';
            } else if (audit.severity === 'WARNING') {
                badgeEl.textContent = `⚠️ ${t('audit_warn')}`;
                badgeEl.style.background = 'rgba(245, 158, 11, 0.2)';
                badgeEl.style.color = '#f59e0b';
                badgeEl.style.border = '1px solid rgba(245, 158, 11, 0.4)';
                if (cardEl) cardEl.style.borderColor = 'rgba(245, 158, 11, 0.5)';
                if (iconEl) iconEl.style.color = '#f59e0b';
            } else {
                badgeEl.textContent = `✅ ${t('audit_ok')}`;
                badgeEl.style.background = 'rgba(34, 197, 94, 0.15)';
                badgeEl.style.color = '#22c55e';
                badgeEl.style.border = '1px solid rgba(34, 197, 94, 0.3)';
                if (cardEl) cardEl.style.borderColor = 'rgba(56, 189, 248, 0.2)';
                if (iconEl) iconEl.style.color = '#38bdf8';
            }
        }

        if (subEl) {
            subEl.textContent = audit.is_suspicious
                ? t('audit_flagged_sub', { flags: (audit.flags || []).join(', ') })
                : t('audit_valid_sub');
        }

        if (btnAudit) {
            btnAudit.style.display = 'inline-flex';
        }

        if (detailsEl) detailsEl.style.display = 'block';

        if (flagsEl) {
            flagsEl.innerHTML = '';
            (audit.flags || []).forEach(f => {
                const sp = document.createElement('span');
                sp.style.cssText = 'background: rgba(255, 255, 255, 0.08); padding: 2px 6px; border-radius: 4px; font-size: 10px; font-weight: 600; color: #f8fafc;';
                sp.textContent = f;
                flagsEl.appendChild(sp);
            });
        }

        if (recEl) {
            recEl.textContent = audit.is_suspicious
                ? (currentLanguage === 'en' && audit.recommendation ? audit.recommendation : t('audit_rec_warn'))
                : t('audit_rec_ok');
        }

        if (restraintBox && restraintText) {
            if (audit.suggested_restraint) {
                restraintBox.style.display = 'block';
                restraintText.textContent = audit.suggested_restraint;
            } else {
                restraintBox.style.display = 'none';
            }
        }
    }

    function clientSideCarboxAudit(targetAtom, allAtoms) {
        const METALS_SET = new Set(['ZN', 'MG', 'CA', 'FE', 'MN', 'CU', 'CO', 'NI', 'CD', 'HG', 'NA', 'K', 'PT', 'AU']);
        const resolveElem = (a, fallbackName, fallbackResn) => {
            const raw = String((a && (a.element || a.elem)) || '').replace(/[^A-Za-z]/g, '').toUpperCase();
            if (raw) return raw;
            if (METALS_SET.has(fallbackResn)) return fallbackResn;
            if (METALS_SET.has(fallbackName)) return fallbackName;
            return fallbackName.charAt(0) || 'C';
        };
        const name = (targetAtom.name || targetAtom.atom || 'CA').toUpperCase();
        const resn = (targetAtom.resn || 'UNK').toUpperCase();
        const chain = targetAtom.chain || 'A';
        const resi = parseInt(targetAtom.resi, 10) || 1;
        const elem = resolveElem(targetAtom, name, resn);
        const x = Number(targetAtom.x) || 0;
        const y = Number(targetAtom.y) || 0;
        const z = Number(targetAtom.z) || 0;
        const b = Number(targetAtom.b_factor) || 20.0;

        const VDW = { H: 1.20, C: 1.70, N: 1.55, O: 1.52, P: 1.80, S: 1.80, CL: 1.75, CA: 2.00, ZN: 1.39, MG: 1.73 };
        const CARBOXYL_RES = ['ASP', 'GLU'];
        const CARBOXYL_OX = ['OD1', 'OD2', 'OE1', 'OE2'];

        const flags = [];
        let severity = 'OK';
        const recs = [];
        let restraint = null;

        // 1. B-factor statistics
        if (allAtoms && allAtoms.length >= 5) {
            const bVals = allAtoms.map(a => Number(a.b_factor) || 20.0);
            const meanB = bVals.reduce((acc, v) => acc + v, 0) / bVals.length;
            const variance = bVals.reduce((acc, v) => acc + (v - meanB) ** 2, 0) / bVals.length;
            const stdB = Math.sqrt(Math.max(variance, 0.0001));
            const zB = (b - meanB) / stdB;

            if (zB >= 3.0) {
                flags.push(`HIGH_BFACTOR_OUTLIER (Z=${zB.toFixed(1)}σ)`);
                severity = 'WARNING';
                recs.push(`Thermal B-factor (${b.toFixed(1)} Å²) is elevated (Z=${zB.toFixed(1)}σ); verify occupancy and density.`);
            } else if (b < 2.0 && meanB > 10.0) {
                flags.push(`EXTREMELY_LOW_BFACTOR (${b.toFixed(1)} Å²)`);
                severity = 'WARNING';
                recs.push(`B-factor (${b.toFixed(1)} Å²) is suspiciously low; check for artificial over-refinement.`);
            }
        }

        // 2. Inter-atomic contacts
        let minCarboxylDist = Infinity;
        let carboxylPartner = null;
        let minOtherDist = Infinity;
        let clashPartner = null;

        const vdw1 = VDW[elem] || 1.70;

        for (const other of (allAtoms || [])) {
            const otherResi = parseInt(other.resi, 10) || 1;
            const otherChain = other.chain || 'A';
            const otherResn = (other.resn || '').toUpperCase();
            const otherName = (other.name || other.atom || '').toUpperCase();
            const otherElem = resolveElem(other, otherName, otherResn);

            const dx = x - (Number(other.x) || 0);
            const dy = y - (Number(other.y) || 0);
            const dz = z - (Number(other.z) || 0);
            const d = Math.hypot(dx, dy, dz);

            if (chain === otherChain && resi === otherResi) {
                // Skip same-residue covalent bonds & 1-3 geminal angles (e.g. CYS CB–SG 1.80 Å, O–C–O 2.25 Å)
                if (d < 2.65) continue;
            }
            if (chain === otherChain && Math.abs(resi - otherResi) === 1 && d < 2.45) {
                continue; // Skip adjacent peptide backbone bond / angle neighbors (C–N, CA–N, C–CA)
            }
            if ((elem === 'S' && otherElem === 'S' && d <= 2.35)) {
                continue; // Valid covalent disulfide bridge (SSBOND)
            }

            // Carboxyl-carboxyl contact
            if (CARBOXYL_RES.includes(resn) && CARBOXYL_OX.includes(name) &&
                CARBOXYL_RES.includes(otherResn) && CARBOXYL_OX.includes(otherName) &&
                (chain !== otherChain || resi !== otherResi)) {
                if (d < minCarboxylDist) {
                    minCarboxylDist = d;
                    carboxylPartner = other;
                }
            }

            // Severe steric clash (excluding valid H-bonds & bioinorganic metal coordination spheres)
            const isTargetMetal = METALS_SET.has(elem) || METALS_SET.has(resn);
            const isOtherMetal = METALS_SET.has(otherElem) || METALS_SET.has(otherResn);
            const isMetalCoord = (
                (isTargetMetal && ['O', 'N', 'S'].includes(otherElem)) ||
                (isOtherMetal && ['O', 'N', 'S'].includes(elem))
            ) && d >= 1.70 && d <= 2.85;
            const isMetalChelateCarbon = (
                (isTargetMetal && otherElem === 'C') ||
                (isOtherMetal && elem === 'C')
            ) && d >= 2.30 && d <= 3.00;
            if (isMetalCoord || isMetalChelateCarbon) continue;

            const vdw2 = VDW[otherElem] || 1.70;
            const clashDist = vdw1 + vdw2 - 0.40;
            if (d < clashDist && d > 0.05) {
                // Ignore recognized H-bonds & ultra-short LBHB contacts
                const isHBond = (['O', 'N'].includes(elem) && ['O', 'N'].includes(otherElem) && d >= 2.20);
                if (!isHBond && d < minOtherDist) {
                    minOtherDist = d;
                    clashPartner = other;
                }
            }
        }

        if (carboxylPartner && minCarboxylDist < 2.55) {
            flags.push(`LBHB_SHARED_PROTON_CANDIDATE (d=${minCarboxylDist.toFixed(2)} Å)`);
            severity = 'CRITICAL';
            const pResn = (carboxylPartner.resn || '').toUpperCase();
            const pResi = carboxylPartner.resi || 1;
            const pChain = carboxylPartner.chain || 'A';
            const pName = carboxylPartner.name || 'OE2';

            recs.push(`Ultra-short carboxyl-carboxyl contact (${minCarboxylDist.toFixed(2)} Å) indicates a Low-Barrier Hydrogen Bond (LBHB). A single shared proton resides between ${resn}${resi} and ${pResn}${pResi}. Re-refine with ASH/GLH mono-protonated state.`);
            restraint = `exte dist first resi ${resi} chain ${chain} atom ${name} second resi ${pResi} chain ${pChain} atom ${pName} value ${minCarboxylDist.toFixed(2)} sigma 0.02`;
        } else if (carboxylPartner && minCarboxylDist < 2.80) {
            flags.push(`SHORT_CARBOXYL_CONTACT (d=${minCarboxylDist.toFixed(2)} Å)`);
            if (severity !== 'CRITICAL') severity = 'WARNING';
            recs.push(`Carboxyl contact (${minCarboxylDist.toFixed(2)} Å) indicates neutral H-bonding; inspect protonation.`);
        }

        if (clashPartner && minOtherDist < 2.20 && severity !== 'CRITICAL') {
            flags.push(`SEVERE_STERIC_CLASH (d=${minOtherDist.toFixed(2)} Å)`);
            severity = 'WARNING';
            recs.push(`Steric overlap (${minOtherDist.toFixed(2)} Å) with ${clashPartner.resn}${clashPartner.resi}:${clashPartner.name}.`);
        }

        const isSuspicious = flags.length > 0;
        return {
            atom_id: `${chain}:${resn}${resi}:${name}`,
            atom_name: name,
            res_name: resn,
            chain_id: chain,
            resi: resi,
            is_suspicious: isSuspicious,
            severity: severity,
            flags: flags,
            metrics: { b_factor: b, min_carboxyl_dist: minCarboxylDist !== Infinity ? minCarboxylDist : null },
            recommendation: recs.join(' '),
            suggested_restraint: restraint,
            summary: isSuspicious ? `[${severity}] ${flags.join(', ')}` : 'Normal geometry'
        };
    }

    function showCarboxAuditModal(audit) {
        if (!audit) return;
        const msg = [
            `🔬 Carbox Library Atom Audit Engine (v0.4.3)`,
            `──────────────────────────────────────────────`,
            `Target: ${audit.atom_name} (${audit.res_name} ${audit.resi}, Chain ${audit.chain_id})`,
            `Status: ${audit.severity} ${audit.is_suspicious ? '🚨' : '✅'}`,
            `Flags: ${audit.flags && audit.flags.length ? audit.flags.join(', ') : 'None (Conforms to Crystallographic Standards)'}`,
            `\nDiagnosis & Recommendations:\n${audit.recommendation || 'Normal coordinates.'}`,
            audit.suggested_restraint ? `\nCarbox Refinement External Restraint:\n${audit.suggested_restraint}` : ''
        ].filter(Boolean).join('\n');

        alert(msg);
    }

    // ─── Proton Transfer PES Simulation Engine (js/studio/proton-simulation.js) ───
    let _protonSimMod = null;
    function getProtonSimMod() {
        if (!_protonSimMod) _protonSimMod = createProtonSimulationEngine(studioBridge);
        return _protonSimMod;
    }
    const runInteractiveProtonSimulation = (...a) => getProtonSimMod().runInteractiveProtonSimulation(...a);
    const swapProtonTransferDirection = (...a) => getProtonSimMod().swapProtonTransferDirection(...a);

    // ─── Metal Coordination 4-Fold & 6-Fold Geometry Suite (js/studio/metal-coordination.js) ───
    let _metalMod = null;
    function getMetalMod() {
        if (!_metalMod) _metalMod = createMetalCoordinationSuite(studioBridge);
        return _metalMod;
    }
    const clearMetalVisualShapes = (...a) => getMetalMod().clearMetalVisualShapes(...a);
    const detectMetalsFromViewerAtoms = (...a) => getMetalMod().detectMetalsFromViewerAtoms(...a);
    const analyzeAndDisplayMetals = (...a) => getMetalMod().analyzeAndDisplayMetals(...a);
    const toggleMetalGeometryMode = (...a) => getMetalMod().toggleMetalGeometryMode(...a);
    const togglePolyhedronFaces = (...a) => getMetalMod().togglePolyhedronFaces(...a);
    const copyMetalRestraintsToClipboard = (...a) => getMetalMod().copyMetalRestraintsToClipboard(...a);

    function addMeasurementWithAtoms(type, atomsData, customDesc) {
        if (!atomsData || atomsData.length < 2) return;
        const id = measureIdCounter++;

        if (type === 'Distance' && atomsData.length >= 2) {
            const a1 = atomsData[0], a2 = atomsData[1];
            const d = Math.hypot(a1.x - a2.x, a1.y - a2.y, a1.z - a2.z);
            const desc = customDesc || `${a1.resn}${a1.resi}:${a1.atom} ··· ${a2.resn}${a2.resi}:${a2.atom}`;

            activeMeasurements.push({
                id: id,
                type: 'Distance',
                atoms: desc,
                val: `${d.toFixed(3)} Å`,
                rawVal: d,
                atomsData: [a1, a2],
                shapes: []
            });
            showToast(`Measured Distance: ${d.toFixed(3)} Å`, 'success');

        } else if (type === 'Angle' && atomsData.length >= 3) {
            const a1 = atomsData[0], a2 = atomsData[1], a3 = atomsData[2];
            const v1 = { x: a1.x - a2.x, y: a1.y - a2.y, z: a1.z - a2.z };
            const v2 = { x: a3.x - a2.x, y: a3.y - a2.y, z: a3.z - a2.z };
            const dot = v1.x * v2.x + v1.y * v2.y + v1.z * v2.z;
            const mag1 = Math.hypot(v1.x, v1.y, v1.z), mag2 = Math.hypot(v2.x, v2.y, v2.z);
            const cosVal = Math.max(-1, Math.min(1, dot / ((mag1 * mag2) || 1.0)));
            let angle = Math.acos(cosVal) * (180 / Math.PI);
            if (isNaN(angle)) angle = 0.0;

            const desc = customDesc || `${a1.resn}${a1.resi}:${a1.atom} → ${a2.resn}${a2.resi}:${a2.atom} → ${a3.resn}${a3.resi}:${a3.atom}`;

            activeMeasurements.push({
                id: id,
                type: 'Angle',
                atoms: desc,
                val: `${angle.toFixed(1)}°`,
                rawVal: angle,
                atomsData: [a1, a2, a3],
                shapes: []
            });
            showToast(`Measured Angle (θ): ${angle.toFixed(1)}° at ${a2.resn}${a2.resi}:${a2.atom}`, 'success');

        } else if (type === 'Dihedral' && atomsData.length >= 4) {
            const a1 = atomsData[0], a2 = atomsData[1], a3 = atomsData[2], a4 = atomsData[3];
            const b1 = { x: a2.x - a1.x, y: a2.y - a1.y, z: a2.z - a1.z };
            const b2 = { x: a3.x - a2.x, y: a3.y - a2.y, z: a3.z - a2.z };
            const b3 = { x: a4.x - a3.x, y: a4.y - a3.y, z: a4.z - a3.z };

            const n1 = {
                x: b1.y * b2.z - b1.z * b2.y,
                y: b1.z * b2.x - b1.x * b2.z,
                z: b1.x * b2.y - b1.y * b2.x
            };
            const n2 = {
                x: b2.y * b3.z - b2.z * b3.y,
                y: b2.z * b3.x - b2.x * b3.z,
                z: b2.x * b3.y - b2.y * b3.x
            };
            const b2Mag = Math.hypot(b2.x, b2.y, b2.z) || 1.0;
            const b2Norm = { x: b2.x / b2Mag, y: b2.y / b2Mag, z: b2.z / b2Mag };

            const m = {
                x: n1.y * b2Norm.z - n1.z * b2Norm.y,
                y: n1.z * b2Norm.x - n1.x * b2Norm.z,
                z: n1.x * b2Norm.y - n1.y * b2Norm.x
            };
            const x = n1.x * n2.x + n1.y * n2.y + n1.z * n2.z;
            const y = m.x * n2.x + m.y * n2.y + m.z * n2.z;
            let dihedral = Math.atan2(y, x) * (180 / Math.PI);
            if (isNaN(dihedral)) dihedral = 0.0;

            const desc = customDesc || `${a1.resn}${a1.resi}:${a1.atom} · ${a2.resn}${a2.resi}:${a2.atom} · ${a3.resn}${a3.resi}:${a3.atom} · ${a4.resn}${a4.resi}:${a4.atom}`;

            activeMeasurements.push({
                id: id,
                type: 'Dihedral',
                atoms: desc,
                val: `${dihedral.toFixed(1)}°`,
                rawVal: dihedral,
                atomsData: [a1, a2, a3, a4],
                shapes: []
            });
            showToast(`Measured Dihedral Torsion (χ): ${dihedral.toFixed(1)}°`, 'success');
        }

        reRenderActiveMeasurements();
        renderMeasurementsTable();
        viewer.render();
    }

    function populateDefaultMeasurements(pair) {
        if (!viewer || !pair) return;
        try {
            function findAtomsLoc(chain, resi) {
                const resiNum = parseInt(resi, 10);
                const chainStr = String(chain || 'A').trim();
                let atoms = viewer.selectedAtoms({ chain: chainStr, resi: resiNum });
                if (!atoms || !atoms.length) atoms = viewer.selectedAtoms({ resi: resiNum });
                if (!atoms || !atoms.length) atoms = viewer.selectedAtoms({ chain: chainStr, resi: String(resi) });
                return atoms || [];
            }
            function getAtomByNameLoc(list, name) {
                return (list || []).find(a => String(a.atom || '').toUpperCase() === name.toUpperCase());
            }

            const atoms1 = findAtomsLoc(pair.chain1, pair.resi1);
            const atoms2 = findAtomsLoc(pair.chain2, pair.resi2);
            if (!atoms1.length || !atoms2.length) return;

            activeMeasurements = [];

            // 1. Distance: Pair O···O
            const oxy1 = (atoms1 || []).filter(a => ['OD1', 'OD2', 'OE1', 'OE2', 'OXT', 'O'].includes(String(a.atom || '').toUpperCase()));
            const oxy2 = (atoms2 || []).filter(a => ['OD1', 'OD2', 'OE1', 'OE2', 'OXT', 'O'].includes(String(a.atom || '').toUpperCase()));
            let bestO1 = null, bestO2 = null, minD = 999.0;
            for (let o1 of oxy1) {
                for (let o2 of oxy2) {
                    const d = Math.hypot(o1.x - o2.x, o1.y - o2.y, o1.z - o2.z);
                    if (d < minD) {
                        minD = d;
                        bestO1 = o1;
                        bestO2 = o2;
                    }
                }
            }
            const o1 = bestO1 || pair.bestO1 || oxy1[0];
            const o2 = bestO2 || pair.bestO2 || oxy2[0];
            if (o1 && o2) {
                const d = Math.hypot(o1.x - o2.x, o1.y - o2.y, o1.z - o2.z);
                activeMeasurements.push({
                    id: measureIdCounter++,
                    type: 'Distance',
                    atoms: `Pair O···O (${pair.resn1}${pair.resi1}:${o1.atom || 'O'} ··· ${pair.resn2}${pair.resi2}:${o2.atom || 'O'})`,
                    val: `${d.toFixed(3)} Å`,
                    rawVal: d,
                    atomsData: [o1, o2],
                    shapes: []
                });
            }

            // 2. Angle: Carboxyl Angle on Res 1 (OD1-CG-OD2 or OE1-CD-OE2)
            const cg1 = getAtomByNameLoc(atoms1, 'CG') || getAtomByNameLoc(atoms1, 'CD');
            const od1_1 = getAtomByNameLoc(atoms1, 'OD1') || getAtomByNameLoc(atoms1, 'OE1');
            const od2_1 = getAtomByNameLoc(atoms1, 'OD2') || getAtomByNameLoc(atoms1, 'OE2');
            if (cg1 && od1_1 && od2_1) {
                const v1 = { x: od1_1.x - cg1.x, y: od1_1.y - cg1.y, z: od1_1.z - cg1.z };
                const v2 = { x: od2_1.x - cg1.x, y: od2_1.y - cg1.y, z: od2_1.z - cg1.z };
                const dot = v1.x * v2.x + v1.y * v2.y + v1.z * v2.z;
                const mag1 = Math.hypot(v1.x, v1.y, v1.z), mag2 = Math.hypot(v2.x, v2.y, v2.z);
                const cosVal = Math.max(-1, Math.min(1, dot / ((mag1 * mag2) || 1.0)));
                let angle = Math.acos(cosVal) * (180 / Math.PI);
                if (!isNaN(angle)) {
                    activeMeasurements.push({
                        id: measureIdCounter++,
                        type: 'Angle',
                        atoms: `${pair.resn1}${pair.resi1} O-C-O (${od1_1.atom} → ${cg1.atom} → ${od2_1.atom})`,
                        val: `${angle.toFixed(1)}°`,
                        rawVal: angle,
                        atomsData: [od1_1, cg1, od2_1],
                        shapes: []
                    });
                }
            }

            // 3. Dihedral: Chi1 on Res 1 (N - CA - CB - CG)
            const n1 = getAtomByNameLoc(atoms1, 'N'), ca1 = getAtomByNameLoc(atoms1, 'CA'), cb1 = getAtomByNameLoc(atoms1, 'CB');
            if (n1 && ca1 && cb1 && cg1) {
                const b1 = { x: ca1.x - n1.x, y: ca1.y - n1.y, z: ca1.z - n1.z };
                const b2 = { x: cb1.x - ca1.x, y: cb1.y - ca1.y, z: cb1.z - ca1.z };
                const b3 = { x: cg1.x - cb1.x, y: cg1.y - cb1.y, z: cg1.z - cb1.z };
                const cross1 = { x: b1.y * b2.z - b1.z * b2.y, y: b1.z * b2.x - b1.x * b2.z, z: b1.x * b2.y - b1.y * b2.x };
                const cross2 = { x: b2.y * b3.z - b2.z * b3.y, y: b2.z * b3.x - b2.x * b3.z, z: b2.x * b3.y - b2.y * b3.x };
                const b2Mag = Math.hypot(b2.x, b2.y, b2.z) || 1.0;
                const b2Norm = { x: b2.x / b2Mag, y: b2.y / b2Mag, z: b2.z / b2Mag };
                const m = { x: cross1.y * b2Norm.z - cross1.z * b2Norm.y, y: cross1.z * b2Norm.x - cross1.x * b2Norm.z, z: cross1.x * b2Norm.y - cross1.y * b2Norm.x };
                const x = cross1.x * cross2.x + cross1.y * cross2.y + cross1.z * cross2.z;
                const y = m.x * cross2.x + m.y * cross2.y + m.z * cross2.z;
                let dihedral = Math.atan2(y, x) * (180 / Math.PI);
                if (!isNaN(dihedral)) {
                    activeMeasurements.push({
                        id: measureIdCounter++,
                        type: 'Dihedral',
                        atoms: `${pair.resn1}${pair.resi1} χ₁ (N · CA · CB · ${cg1.atom})`,
                        val: `${dihedral.toFixed(1)}°`,
                        rawVal: dihedral,
                        atomsData: [n1, ca1, cb1, cg1],
                        shapes: []
                    });
                }
            }

            reRenderActiveMeasurements();
            renderMeasurementsTable();
        } catch (e) {
            console.warn('populateDefaultMeasurements error:', e);
        }
    }

    // ─── Automated Geometric Signatures Engine ───────────────────────────────

    function calcAngle(a, b, c) {
        if (!a || !b || !c) return 0;
        const v1 = { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z };
        const v2 = { x: c.x - b.x, y: c.y - b.y, z: c.z - b.z };
        const dot = v1.x * v2.x + v1.y * v2.y + v1.z * v2.z;
        const mag1 = Math.hypot(v1.x, v1.y, v1.z), mag2 = Math.hypot(v2.x, v2.y, v2.z);
        const cosVal = Math.max(-1, Math.min(1, dot / ((mag1 * mag2) || 1.0)));
        return Math.acos(cosVal) * (180 / Math.PI);
    }

    function calcDihedral(p1, p2, p3, p4) {
        if (!p1 || !p2 || !p3 || !p4) return 0;
        const b1 = { x: p2.x - p1.x, y: p2.y - p1.y, z: p2.z - p1.z };
        const b2 = { x: p3.x - p2.x, y: p3.y - p2.y, z: p3.z - p2.z };
        const b3 = { x: p4.x - p3.x, y: p4.y - p3.y, z: p4.z - p3.z };
        const cross1 = { x: b1.y * b2.z - b1.z * b2.y, y: b1.z * b2.x - b1.x * b2.z, z: b1.x * b2.y - b1.y * b2.x };
        const cross2 = { x: b2.y * b3.z - b2.z * b3.y, y: b2.z * b3.x - b2.x * b3.z, z: b2.x * b3.y - b2.y * b3.x };
        const b2Mag = Math.hypot(b2.x, b2.y, b2.z) || 1.0;
        const b2Norm = { x: b2.x / b2Mag, y: b2.y / b2Mag, z: b2.z / b2Mag };
        const m = { x: cross1.y * b2Norm.z - cross1.z * b2Norm.y, y: cross1.z * b2Norm.x - cross1.x * b2Norm.z, z: cross1.x * b2Norm.y - cross1.y * b2Norm.x };
        const x = cross1.x * cross2.x + cross1.y * cross2.y + cross1.z * cross2.z;
        const y = m.x * cross2.x + m.y * cross2.y + m.z * cross2.z;
        return Math.atan2(y, x) * (180 / Math.PI);
    }

    function calcPlaneNormal(p1, p2, p3) {
        if (!p1 || !p2 || !p3) return { x: 0, y: 0, z: 1 };
        const u = { x: p2.x - p1.x, y: p2.y - p1.y, z: p2.z - p1.z };
        const v = { x: p3.x - p1.x, y: p3.y - p1.y, z: p3.z - p1.z };
        const n = { x: u.y * v.z - u.z * v.y, y: u.z * v.x - u.x * v.z, z: u.x * v.y - u.y * v.x };
        const mag = Math.hypot(n.x, n.y, n.z) || 1.0;
        return { x: n.x / mag, y: n.y / mag, z: n.z / mag };
    }

    function calcVectorAngle(n1, n2) {
        if (!n1 || !n2) return 0;
        const dot = Math.abs(n1.x * n2.x + n1.y * n2.y + n1.z * n2.z);
        const cosVal = Math.max(-1, Math.min(1, dot));
        return Math.acos(cosVal) * (180 / Math.PI);
    }

    function updateAutomatedGeometricTelemetry(pair) {
        const geomBadge = document.getElementById('studio-geom-badge');
        if (!pair || !viewer) {
            if (geomBadge) {
                geomBadge.textContent = 'Auto Standby';
                geomBadge.style.background = 'rgba(148, 163, 184, 0.12)';
                geomBadge.style.color = '#94a3b8';
            }
            safeSet('geom-val-dist', '-- Å');
            safeSet('geom-val-theta1', '-- °');
            safeSet('geom-val-theta2', '-- °');
            safeSet('geom-val-dihedral', '-- °');
            safeSet('geom-val-chi-res1', 'Res1: --');
            safeSet('geom-val-chi-res2', 'Res2: --');
            return;
        }
        if (geomBadge) {
            const lang = currentLanguage || 'en';
            geomBadge.textContent = lang === 'az' ? 'Canlı Aktiv' : (lang === 'he' ? 'פעיל בזמן אמת' : 'Live Active');
            geomBadge.style.background = 'rgba(16, 185, 129, 0.14)';
            geomBadge.style.color = 'var(--accent-emerald, #10b981)';
        }

        try {
            const atoms1 = findAtomsForResidue(pair.chain1, pair.resi1);
            const atoms2 = findAtomsForResidue(pair.chain2, pair.resi2);

            const getAtom = (atoms, names) => (atoms || []).find(a => names.includes(String(a.atom || '').toUpperCase()));

            // Find key carboxyl atoms
            const cg1 = getAtom(atoms1, ['CG', 'CD', 'C']);
            const od1_1 = getAtom(atoms1, ['OD1', 'OE1', 'O1']);
            const od1_2 = getAtom(atoms1, ['OD2', 'OE2', 'O2']);
            const n1 = getAtom(atoms1, ['N']);
            const ca1 = getAtom(atoms1, ['CA']);
            const cb1 = getAtom(atoms1, ['CB']);

            const cg2 = getAtom(atoms2, ['CG', 'CD', 'C']);
            const od2_1 = getAtom(atoms2, ['OD1', 'OE1', 'O1']);
            const od2_2 = getAtom(atoms2, ['OD2', 'OE2', 'O2']);
            const n2 = getAtom(atoms2, ['N']);
            const ca2 = getAtom(atoms2, ['CA']);
            const cb2 = getAtom(atoms2, ['CB']);

            // 1. Distance d(O···O)
            const dVal = pair.distance ? pair.distance.toFixed(3) : '--';
            safeSet('geom-val-dist', `${dVal} Å`);
            const subDist = document.getElementById('geom-sub-dist');
            if (subDist) {
                if (pair.distance <= 2.55) subDist.textContent = 'Ultra-Short LBHB (Shared H⁺)';
                else if (pair.distance <= 3.20) subDist.textContent = 'Short H-Bond (Neutral R-COOH)';
                else subDist.textContent = 'Anionic Contact (> 3.20 Å)';
            }

            // 2. Angles theta1 and theta2
            let o1 = pair.bestO1 || od1_2 || od1_1;
            let o2 = pair.bestO2 || od2_1 || od2_2;

            if (cg1 && o1 && o2) {
                const theta1 = calcAngle(cg1, o1, o2);
                safeSet('geom-val-theta1', `${theta1.toFixed(1)}°`);
            } else {
                safeSet('geom-val-theta1', '-- °');
            }

            if (o1 && o2 && cg2) {
                const theta2 = calcAngle(o1, o2, cg2);
                safeSet('geom-val-theta2', `${theta2.toFixed(1)}°`);
            } else {
                safeSet('geom-val-theta2', '-- °');
            }

            // 3. Inter-Plane Dihedral / Angle between Carboxyl Planes
            if (cg1 && od1_1 && od1_2 && cg2 && od2_1 && od2_2) {
                const n_vec1 = calcPlaneNormal(cg1, od1_1, od1_2);
                const n_vec2 = calcPlaneNormal(cg2, od2_1, od2_2);
                const planeAngle = calcVectorAngle(n_vec1, n_vec2);
                safeSet('geom-val-dihedral', `${planeAngle.toFixed(1)}°`);
            } else {
                safeSet('geom-val-dihedral', '-- °');
            }

            // 4. Sidechain Torsions (chi1 / chi2)
            if (n1 && ca1 && cb1 && cg1) {
                const chi1_1 = calcDihedral(n1, ca1, cb1, cg1);
                safeSet('geom-val-chi-res1', `${pair.resn1}${pair.resi1} χ₁:${chi1_1.toFixed(0)}°`);
            } else {
                safeSet('geom-val-chi-res1', `${pair.resn1}${pair.resi1} χ₁:--`);
            }

            if (n2 && ca2 && cb2 && cg2) {
                const chi1_2 = calcDihedral(n2, ca2, cb2, cg2);
                safeSet('geom-val-chi-res2', `${pair.resn2}${pair.resi2} χ₁:${chi1_2.toFixed(0)}°`);
            } else {
                safeSet('geom-val-chi-res2', `${pair.resn2}${pair.resi2} χ₁:--`);
            }

        } catch (e) {
            console.warn('[Geometric Telemetry] Calculation error:', e);
        }
    }

    function renderMeasurePresets() {
        const container = document.getElementById('studio-measure-presets');
        if (!container) return;
        container.innerHTML = '';

        if (!viewer || !discoveredPairs.length || !discoveredPairs[activePairIdx]) return;
        const pair = discoveredPairs[activePairIdx];

        const atoms1 = findAtomsForResidue(pair.chain1, pair.resi1);
        const atoms2 = findAtomsForResidue(pair.chain2, pair.resi2);

        function getAtomByName(list, name) {
            return (list || []).find(a => String(a.atom || '').toUpperCase() === name.toUpperCase());
        }

        if (measureMode === 'dist') {
            const btnPairDist = document.createElement('button');
            btnPairDist.className = 'measure-preset-chip';
            btnPairDist.innerHTML = `<i class="fa-solid fa-bolt"></i> ${escapeHtml(t('measure_pair_oo'))} (${escapeHtml(pair.resn1)}${escapeHtml(pair.resi1)} · ${escapeHtml(pair.resn2)}${escapeHtml(pair.resi2)})`;
            btnPairDist.addEventListener('click', () => {
                const livePair = discoveredPairs[activePairIdx];
                if (!livePair) return;
                const at1 = findAtomsForResidue(livePair.chain1, livePair.resi1);
                const at2 = findAtomsForResidue(livePair.chain2, livePair.resi2);
                const oxy1 = (at1 || []).filter(a => ['OD1', 'OD2', 'OE1', 'OE2', 'OXT', 'O'].includes(String(a.atom || '').toUpperCase()));
                const oxy2 = (at2 || []).filter(a => ['OD1', 'OD2', 'OE1', 'OE2', 'OXT', 'O'].includes(String(a.atom || '').toUpperCase()));

                let bestO1 = null, bestO2 = null, minD = 999.0;
                for (let o1 of oxy1) {
                    for (let o2 of oxy2) {
                        const d = Math.hypot(o1.x - o2.x, o1.y - o2.y, o1.z - o2.z);
                        if (d < minD) {
                            minD = d;
                            bestO1 = o1;
                            bestO2 = o2;
                        }
                    }
                }
                const o1 = bestO1 || livePair.bestO1;
                const o2 = bestO2 || livePair.bestO2;
                if (o1 && o2) {
                    addMeasurementWithAtoms('Distance', [o1, o2], `Pair O···O (${livePair.resn1}${livePair.resi1}:${o1.atom || 'O'} ··· ${livePair.resn2}${livePair.resi2}:${o2.atom || 'O'})`);
                }
            });
            container.appendChild(btnPairDist);

            const ca1 = getAtomByName(atoms1, 'CA'), ca2 = getAtomByName(atoms2, 'CA');
            if (ca1 && ca2) {
                const btnCaDist = document.createElement('button');
                btnCaDist.className = 'measure-preset-chip';
                btnCaDist.innerHTML = `<i class="fa-solid fa-ruler"></i> Cα···Cα (${escapeHtml(pair.resn1)}${escapeHtml(pair.resi1)}-CA · ${escapeHtml(pair.resn2)}${escapeHtml(pair.resi2)}-CA)`;
                btnCaDist.addEventListener('click', () => {
                    addMeasurementWithAtoms('Distance', [ca1, ca2]);
                });
                container.appendChild(btnCaDist);
            }

        } else if (measureMode === 'angle') {
            // Preset 1: Carboxyl Angle (OD1-CG-OD2 or OE1-CD-OE2) on Res 1
            const cg1 = getAtomByName(atoms1, 'CG') || getAtomByName(atoms1, 'CD');
            const od1_1 = getAtomByName(atoms1, 'OD1') || getAtomByName(atoms1, 'OE1');
            const od2_1 = getAtomByName(atoms1, 'OD2') || getAtomByName(atoms1, 'OE2');
            if (cg1 && od1_1 && od2_1) {
                const btnAng1 = document.createElement('button');
                btnAng1.className = 'measure-preset-chip';
                btnAng1.innerHTML = `<i class="fa-solid fa-draw-polygon"></i> ${escapeHtml(pair.resn1)}${escapeHtml(pair.resi1)} O-C-O Carboxyl Angle`;
                btnAng1.addEventListener('click', () => {
                    addMeasurementWithAtoms('Angle', [od1_1, cg1, od2_1]);
                });
                container.appendChild(btnAng1);
            }

            // Preset 2: Carboxyl Angle on Res 2
            const cg2 = getAtomByName(atoms2, 'CG') || getAtomByName(atoms2, 'CD');
            const od1_2 = getAtomByName(atoms2, 'OD1') || getAtomByName(atoms2, 'OE1');
            const od2_2 = getAtomByName(atoms2, 'OD2') || getAtomByName(atoms2, 'OE2');
            if (cg2 && od1_2 && od2_2) {
                const btnAng2 = document.createElement('button');
                btnAng2.className = 'measure-preset-chip';
                btnAng2.innerHTML = `<i class="fa-solid fa-draw-polygon"></i> ${escapeHtml(pair.resn2)}${escapeHtml(pair.resi2)} O-C-O Carboxyl Angle`;
                btnAng2.addEventListener('click', () => {
                    addMeasurementWithAtoms('Angle', [od1_2, cg2, od2_2]);
                });
                container.appendChild(btnAng2);
            }

            // Preset 3: N-CA-C Backbone Angle on Res 1
            const n1 = getAtomByName(atoms1, 'N'), ca1 = getAtomByName(atoms1, 'CA'), c1 = getAtomByName(atoms1, 'C');
            if (n1 && ca1 && c1) {
                const btnAng3 = document.createElement('button');
                btnAng3.className = 'measure-preset-chip';
                btnAng3.innerHTML = `<i class="fa-solid fa-angle"></i> ${escapeHtml(pair.resn1)}${escapeHtml(pair.resi1)} N-Cα-C Backbone`;
                btnAng3.addEventListener('click', () => {
                    addMeasurementWithAtoms('Angle', [n1, ca1, c1]);
                });
                container.appendChild(btnAng3);
            }

        } else if (measureMode === 'dihedral') {
            // Preset 1: Chi1 (N - CA - CB - CG) on Res 1
            const n1 = getAtomByName(atoms1, 'N'), ca1 = getAtomByName(atoms1, 'CA'), cb1 = getAtomByName(atoms1, 'CB'), cg1 = getAtomByName(atoms1, 'CG');
            if (n1 && ca1 && cb1 && cg1) {
                const btnChi1 = document.createElement('button');
                btnChi1.className = 'measure-preset-chip';
                btnChi1.innerHTML = `<i class="fa-solid fa-rotate"></i> ${escapeHtml(pair.resn1)}${escapeHtml(pair.resi1)} χ₁ (N-Cα-Cβ-Cγ)`;
                btnChi1.addEventListener('click', () => {
                    addMeasurementWithAtoms('Dihedral', [n1, ca1, cb1, cg1]);
                });
                container.appendChild(btnChi1);
            }

            // Preset 2: Chi2 (CA - CB - CG - OD1/CD) on Res 1
            const od1 = getAtomByName(atoms1, 'OD1') || getAtomByName(atoms1, 'CD') || getAtomByName(atoms1, 'OE1');
            if (ca1 && cb1 && cg1 && od1) {
                const btnChi2 = document.createElement('button');
                btnChi2.className = 'measure-preset-chip';
                btnChi2.innerHTML = `<i class="fa-solid fa-rotate"></i> ${escapeHtml(pair.resn1)}${escapeHtml(pair.resi1)} χ₂ (Cα-Cβ-Cγ-${escapeHtml(od1.atom)})`;
                btnChi2.addEventListener('click', () => {
                    addMeasurementWithAtoms('Dihedral', [ca1, cb1, cg1, od1]);
                });
                container.appendChild(btnChi2);
            }

            // Preset 3: Chi1 on Res 2
            const n2 = getAtomByName(atoms2, 'N'), ca2 = getAtomByName(atoms2, 'CA'), cb2 = getAtomByName(atoms2, 'CB'), cg2 = getAtomByName(atoms2, 'CG');
            if (n2 && ca2 && cb2 && cg2) {
                const btnChi1_2 = document.createElement('button');
                btnChi1_2.className = 'measure-preset-chip';
                btnChi1_2.innerHTML = `<i class="fa-solid fa-rotate"></i> ${escapeHtml(pair.resn2)}${escapeHtml(pair.resi2)} χ₁ (N-Cα-Cβ-Cγ)`;
                btnChi1_2.addEventListener('click', () => {
                    addMeasurementWithAtoms('Dihedral', [n2, ca2, cb2, cg2]);
                });
                container.appendChild(btnChi1_2);
            }
        }
    }

    function drawDashedLine3D(viewerInstance, p1, p2, color = '#38bdf8', radius = 0.06, dashLen = 0.28, gapLen = 0.18) {
        if (!viewerInstance || !p1 || !p2) return [];
        const dx = Number(p2.x) - Number(p1.x);
        const dy = Number(p2.y) - Number(p1.y);
        const dz = Number(p2.z) - Number(p1.z);
        const totalDist = Math.hypot(dx, dy, dz);
        if (totalDist < 0.05) return [];

        const ux = dx / totalDist;
        const uy = dy / totalDist;
        const uz = dz / totalDist;

        const shapes = [];
        const step = dashLen + gapLen;
        const numDashes = Math.max(1, Math.floor(totalDist / step));

        for (let i = 0; i < numDashes; i++) {
            const startDist = i * step;
            const endDist = Math.min(totalDist, startDist + dashLen);
            if (startDist >= totalDist) break;

            const startPt = {
                x: Number(p1.x) + ux * startDist,
                y: Number(p1.y) + uy * startDist,
                z: Number(p1.z) + uz * startDist
            };
            const endPt = {
                x: Number(p1.x) + ux * endDist,
                y: Number(p1.y) + uy * endDist,
                z: Number(p1.z) + uz * endDist
            };

            const cyl = viewerInstance.addCylinder({
                start: startPt,
                end: endPt,
                radius: radius,
                color: color,
                fromCap: 1,
                toCap: 1,
                clickable: false
            });
            if (cyl) shapes.push(cyl);
        }
        return shapes;
    }

    function reRenderActiveMeasurements() {
        if (!viewer || !activeMeasurements.length) return;
        activeMeasurements.forEach(m => {
            if (m.shapes) {
                m.shapes.forEach(s => {
                    try { viewer.removeShape(s); } catch (e) {}
                    try { viewer.removeLabel(s); } catch (e) {}
                });
            }
            m.shapes = [];

            // Preserve native crystallographic atom colors and stick widths (never overwrite with chunky grey CPK sticks!)

            if (m.type === 'Distance' && m.atomsData && m.atomsData.length === 2) {
                const a1 = m.atomsData[0], a2 = m.atomsData[1];
                const d = m.rawVal || Math.hypot(a1.x - a2.x, a1.y - a2.y, a1.z - a2.z);

                // Slender crisp crystallographic dashed measurement line
                const dashes = drawDashedLine3D(viewer, a1, a2, '#38bdf8', 0.032, 0.22, 0.16);
                dashes.forEach(dCyl => m.shapes.push(dCyl));

                // Subtle translucent endpoint halos (mark exact atom centers without covering bonds)
                const sp1 = viewer.addSphere({ center: { x: a1.x, y: a1.y, z: a1.z }, radius: 0.12, color: '#38bdf8', opacity: 0.42, clickable: false });
                const sp2 = viewer.addSphere({ center: { x: a2.x, y: a2.y, z: a2.z }, radius: 0.12, color: '#38bdf8', opacity: 0.42, clickable: false });
                if (sp1) m.shapes.push(sp1);
                if (sp2) m.shapes.push(sp2);

                // Clean offset translucent distance badge
                const mid = { x: (a1.x + a2.x) / 2, y: (a1.y + a2.y) / 2 + 0.34, z: (a1.z + a2.z) / 2 };
                const lbl = viewer.addLabel(`${d.toFixed(3)} Å`, {
                    position: mid,
                    fontSize: 10,
                    font: 'JetBrains Mono, monospace',
                    fontColor: '#e0f2fe',
                    backgroundColor: '#041e30',
                    backgroundOpacity: 0.76,
                    borderColor: '#38bdf8',
                    borderThickness: 0.8,
                    inFront: true
                });
                if (lbl) m.shapes.push(lbl);

            } else if (m.type === 'Angle' && m.atomsData && m.atomsData.length === 3) {
                const a1 = m.atomsData[0], a2 = m.atomsData[1], a3 = m.atomsData[2];
                const angle = m.rawVal || 0.0;

                // Slender dashed lines for both arms (A2 -> A1 and A2 -> A3)
                const dashes1 = drawDashedLine3D(viewer, a2, a1, '#c084fc', 0.032, 0.22, 0.16);
                const dashes2 = drawDashedLine3D(viewer, a2, a3, '#c084fc', 0.032, 0.22, 0.16);
                dashes1.forEach(d => m.shapes.push(d));
                dashes2.forEach(d => m.shapes.push(d));

                // Subtle translucent vertex & endpoint halos
                const spVertex = viewer.addSphere({ center: { x: a2.x, y: a2.y, z: a2.z }, radius: 0.16, color: '#a855f7', opacity: 0.48, clickable: false });
                const sp1 = viewer.addSphere({ center: { x: a1.x, y: a1.y, z: a1.z }, radius: 0.11, color: '#c084fc', opacity: 0.40, clickable: false });
                const sp3 = viewer.addSphere({ center: { x: a3.x, y: a3.y, z: a3.z }, radius: 0.11, color: '#c084fc', opacity: 0.40, clickable: false });

                if (spVertex) m.shapes.push(spVertex);
                if (sp1) m.shapes.push(sp1);
                if (sp3) m.shapes.push(sp3);

                // Floating 3D angle label near apex
                const v1 = { x: a1.x - a2.x, y: a1.y - a2.y, z: a1.z - a2.z };
                const v2 = { x: a3.x - a2.x, y: a3.y - a2.y, z: a3.z - a2.z };
                const m1 = Math.hypot(v1.x, v1.y, v1.z) || 1, m2 = Math.hypot(v2.x, v2.y, v2.z) || 1;
                const bisector = { x: v1.x / m1 + v2.x / m2, y: v1.y / m1 + v2.y / m2, z: v1.z / m1 + v2.z / m2 };
                const bm = Math.hypot(bisector.x, bisector.y, bisector.z) || 1;
                const labelPos = {
                    x: a2.x + (bisector.x / bm) * 0.65,
                    y: a2.y + (bisector.y / bm) * 0.65,
                    z: a2.z + (bisector.z / bm) * 0.65
                };
                const lbl = viewer.addLabel(`θ: ${angle.toFixed(1)}°`, {
                    position: labelPos,
                    fontSize: 10,
                    font: 'JetBrains Mono, monospace',
                    fontColor: '#f3e8ff',
                    backgroundColor: '#2e1065',
                    backgroundOpacity: 0.76,
                    borderColor: '#c084fc',
                    borderThickness: 0.8,
                    inFront: true
                });
                if (lbl) m.shapes.push(lbl);

            } else if (m.type === 'Dihedral' && m.atomsData && m.atomsData.length === 4) {
                const a1 = m.atomsData[0], a2 = m.atomsData[1], a3 = m.atomsData[2], a4 = m.atomsData[3];
                const dihedral = m.rawVal || 0.0;

                // Slender dashed lines for arms A1-A2 and A3-A4
                const dashes1 = drawDashedLine3D(viewer, a1, a2, '#fb7185', 0.032, 0.22, 0.16);
                const dashes2 = drawDashedLine3D(viewer, a3, a4, '#fb7185', 0.032, 0.22, 0.16);
                dashes1.forEach(d => m.shapes.push(d));
                dashes2.forEach(d => m.shapes.push(d));

                // Clean central torsion axis indicator
                const cylAxis = viewer.addCylinder({
                    start: { x: a2.x, y: a2.y, z: a2.z },
                    end: { x: a3.x, y: a3.y, z: a3.z },
                    radius: 0.048,
                    color: '#f43f5e',
                    opacity: 0.72,
                    fromCap: 1,
                    toCap: 1,
                    clickable: false
                });

                const sp1 = viewer.addSphere({ center: { x: a1.x, y: a1.y, z: a1.z }, radius: 0.11, color: '#fb7185', opacity: 0.40, clickable: false });
                const sp2 = viewer.addSphere({ center: { x: a2.x, y: a2.y, z: a2.z }, radius: 0.15, color: '#f43f5e', opacity: 0.48, clickable: false });
                const sp3 = viewer.addSphere({ center: { x: a3.x, y: a3.y, z: a3.z }, radius: 0.15, color: '#f43f5e', opacity: 0.48, clickable: false });
                const sp4 = viewer.addSphere({ center: { x: a4.x, y: a4.y, z: a4.z }, radius: 0.11, color: '#fb7185', opacity: 0.40, clickable: false });

                if (cylAxis) m.shapes.push(cylAxis);
                if (sp1) m.shapes.push(sp1);
                if (sp2) m.shapes.push(sp2);
                if (sp3) m.shapes.push(sp3);
                if (sp4) m.shapes.push(sp4);

                // Floating 3D dihedral label cleanly offset above central axis midpoint
                const axisMid = { x: (a2.x + a3.x) / 2, y: (a2.y + a3.y) / 2 + 0.34, z: (a2.z + a3.z) / 2 };
                const lbl = viewer.addLabel(`χ: ${dihedral.toFixed(1)}°`, {
                    position: axisMid,
                    fontSize: 10,
                    font: 'JetBrains Mono, monospace',
                    fontColor: '#ffe4e6',
                    backgroundColor: '#4c0519',
                    backgroundOpacity: 0.76,
                    borderColor: '#fb7185',
                    borderThickness: 0.8,
                    inFront: true
                });
                if (lbl) m.shapes.push(lbl);
            }
        });
    }

    function deleteMeasurement(id) {
        const idx = activeMeasurements.findIndex(m => m.id === id);
        if (idx !== -1) {
            const m = activeMeasurements[idx];
            if (m.shapes) {
                m.shapes.forEach(s => {
                    try { viewer.removeShape(s); } catch (e) {}
                    try { viewer.removeLabel(s); } catch (e) {}
                });
            }
            activeMeasurements.splice(idx, 1);
            renderProtonationModel(currentProtonState);
            reRenderActiveMeasurements();
            renderMeasurementsTable();
            viewer.render();
            showToast('Deleted measurement.', 'info');
        }
    }

    function clearLastMeasurement() {
        // If in the middle of picking an atom, cancel current pending pick
        if (pickedAtoms.length > 0) {
            pendingPickShapes.forEach(s => {
                try { viewer.removeShape(s); } catch (e) {}
            });
            pendingPickShapes = [];
            pickedAtoms = [];
            const pickedBox = document.getElementById('studio-overlay-picked-box');
            if (pickedBox) pickedBox.style.display = 'none';
            if (viewer) viewer.render();
            showToast('Cancelled active atom pick in progress.', 'info');
            return;
        }

        if (!activeMeasurements.length) {
            showToast('No active measurements to clear.', 'info');
            return;
        }

        const last = activeMeasurements.pop();
        if (last && last.shapes) {
            last.shapes.forEach(s => {
                try { viewer.removeShape(s); } catch (e) {}
                try { viewer.removeLabel(s); } catch (e) {}
            });
        }

        renderProtonationModel(currentProtonState);
        reRenderActiveMeasurements();
        renderMeasurementsTable();
        if (viewer) viewer.render();
        showToast(`Cleared last measurement: ${last.type} (${last.val})`, 'success');
    }

    function clearAllMeasurements() {
        isMeasurementModeActive = false;
        document.querySelectorAll('.measure-tab').forEach(t => t.classList.remove('active'));
        const canvasBox = document.getElementById('studio-3dmol-canvas');
        if (canvasBox) canvasBox.style.cursor = 'default';
        clearHoverHighlights();

        pendingPickShapes.forEach(s => {
            try { viewer.removeShape(s); } catch (e) {}
        });
        pendingPickShapes = [];
        pickedAtoms = [];
        const pickedBox = document.getElementById('studio-overlay-picked-box');
        if (pickedBox) pickedBox.style.display = 'none';

        if (!activeMeasurements.length) {
            showToast('No active measurements to clear.', 'info');
            return;
        }

        activeMeasurements.forEach(m => {
            if (m.shapes) {
                m.shapes.forEach(s => {
                    try { viewer.removeShape(s); } catch (e) {}
                    try { viewer.removeLabel(s); } catch (e) {}
                });
            }
        });
        activeMeasurements = [];

        renderProtonationModel(currentProtonState);
        reRenderActiveMeasurements();
        renderMeasurementsTable();
        if (viewer) viewer.render();
        showToast('Cleared all active 3D measurements.', 'success');
    }

    function exportMeasurementsCsv() {
        if (!activeMeasurements.length) {
            showToast('No active measurements to export.', 'error');
            return;
        }

        let csv = 'ID,Type,Atoms,Value\n';
        activeMeasurements.forEach(m => {
            const cleanAtoms = m.atoms.replace(/&middot;/g, '.').replace(/&rarr;/g, '->');
            csv += `${m.id},"${m.type}","${cleanAtoms}","${m.val}"\n`;
        });

        const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `carboxmol_${currentPdbId.toLowerCase()}_measurements.csv`;
        a.click();
        URL.revokeObjectURL(url);
        showToast(`Exported ${activeMeasurements.length} measurements to CSV!`, 'success');
    }

    function renderMeasurementsTable() {
        const container = document.getElementById('studio-active-measurements-list');
        const dict = I18N[currentLanguage] || I18N.en;

        if (container) {
            container.innerHTML = '';
            if (activeMeasurements.length > 0) {
                activeMeasurements.forEach(m => {
                    const card = document.createElement('div');
                    card.className = 'measure-card-item';
                    card.style.cursor = 'pointer';
                    const badgeClass = m.type === 'Distance' ? 'dist' : (m.type === 'Angle' ? 'angle' : 'dihedral');
                    let typeLabel = m.type;
                    if (m.type === 'Distance') typeLabel = dict.type_dist || 'Dist';
                    else if (m.type === 'Angle') typeLabel = dict.type_angle || 'Angle';
                    else if (m.type === 'Dihedral') typeLabel = dict.type_dihedral || 'Dihedral';

                    card.innerHTML = `
                        <div style="display:flex; align-items:center; gap:6px; min-width:0;">
                            <span class="measure-card-badge ${badgeClass}">${escapeHtml(typeLabel)}</span>
                            <span class="measure-card-atoms" title="${escapeHtml(m.atoms)}">${escapeHtml(m.atoms)}</span>
                        </div>
                        <div style="display:flex; align-items:center; gap:6px;">
                            <span class="measure-card-val">${escapeHtml(m.val)}</span>
                            <button type="button" class="measure-card-del delete-measure-btn" data-id="${Number(m.id)}" title="Remove Measurement"><i class="fa-solid fa-xmark"></i></button>
                        </div>
                    `;
                    card.addEventListener('click', (e) => {
                        if (e.target.closest('.delete-measure-btn')) return;
                        if (m.atomsData && m.atomsData.length) {
                            autoSelectAndFocusAtom(m.atomsData, m.atoms, m.atomsData[0], true);
                        }
                    });
                    container.appendChild(card);
                });

                container.querySelectorAll('.delete-measure-btn').forEach(btn => {
                    btn.addEventListener('click', () => {
                        deleteMeasurement(parseInt(btn.dataset.id, 10));
                    });
                });
            }
        }
    }


    // ─── Bottom Multi-Chain Interactive Sequence Ribbon Navigator ─────────────
    let activeChain = 'A';
    let seqFilter = 'all';

    let singleResidueHighlights = [];

    function buildSequenceRibbon() {}

    function focusResidueIn3D(res, idx) {
        if (!res || !viewer) return;
        activeResidueIndex = (typeof idx === 'number') ? idx : currentChainResidues.findIndex(r => r.resi === res.resi);
        setFocusTarget({ type: 'residue', chain: res.chain, resi: res.resi });
        const atoms = findAtomsForResidue(res.chain, res.resi);
        const caAtom = atoms.find(a => String(a.atom || '').toUpperCase() === 'CA') || atoms[0];
        const label = `${res.resn} ${res.chain}:${res.resi}`;
        autoSelectAndFocusAtom(atoms.length ? atoms : [res], label, caAtom, false);
        showToast(`Centered 3D view on ${res.resn} ${res.chain}:${res.resi}`, 'info');
    }

    function highlightActiveSequence() {}

    let currentChainResidues = [];
    let activeResidueIndex = 0;
    let selectedGotoResidue = null;

    function stepResidue(delta) {
        if (!currentChainResidues.length) return;
        activeResidueIndex += delta;
        if (activeResidueIndex < 0) activeResidueIndex = currentChainResidues.length - 1;
        if (activeResidueIndex >= currentChainResidues.length) activeResidueIndex = 0;

        const res = currentChainResidues[activeResidueIndex];
        if (!res) return;

        focusResidueIn3D(res, activeResidueIndex);
    }

    // ─── Enterprise "Go to Atom" Navigator Engine ───────────────────────────────
    function openGotoAtomModal() {
        const modal = document.getElementById('modal-goto-atom');
        if (!currentModelData) {
            const emptyOverlay = document.getElementById('studio-empty-state');
            const targetInput = (emptyOverlay && emptyOverlay.style.display !== 'none' && document.getElementById('studio-empty-pdb-input')) ? document.getElementById('studio-empty-pdb-input') : document.getElementById('studio-pdb-input');
            if (targetInput) {
                targetInput.focus();
                targetInput.classList.add('input-highlight-warn');
                setTimeout(() => targetInput.classList.remove('input-highlight-warn'), 1500);
            }
            const msg = currentLanguage === 'az' ? 'Zəhmət olmasa, əvvəlcə PDB strukturunu daxil edib yükləyin.'
                      : (currentLanguage === 'he' ? 'נא להזין ולטעון מבנה PDB תחילה.'
                      : 'Please enter and fetch a PDB structure first.');
            showToast(msg, 'warning');
            return;
        }

        try {
            const allAtoms = viewer.selectedAtoms({}) || [];
            const chainSet = new Set();
            allAtoms.forEach(a => {
                const ch = String(a.chain || 'A').trim() || 'A';
                chainSet.add(ch);
            });
            const chains = Array.from(chainSet).sort();

            const chainSelect = document.getElementById('goto-chain-select');
            if (chainSelect) {
                chainSelect.innerHTML = '';
                chains.forEach(ch => {
                    const opt = document.createElement('option');
                    opt.value = ch;
                    opt.textContent = t('goto_chain_fmt', { ch });
                    if (ch === activeChain) opt.selected = true;
                    chainSelect.appendChild(opt);
                });
            }

            populateGotoResidueList(activeChain);
            modal.style.display = 'flex';

            const searchInput = document.getElementById('goto-res-search');
            if (searchInput) {
                searchInput.value = '';
                setTimeout(() => searchInput.focus(), 50);
            }
        } catch (e) {
            console.error('openGotoAtomModal error:', e);
        }
    }

    function closeGotoAtomModal() {
        const modal = document.getElementById('modal-goto-atom');
        if (modal) modal.style.display = 'none';
        selectedGotoResidue = null;
    }

    function populateGotoResidueList(chain, filterQuery = '') {
        const listContainer = document.getElementById('goto-res-list');
        if (!listContainer || !viewer) return;
        listContainer.innerHTML = '';

        try {
            const targetChain = String(chain || 'A').trim();
            const allAtoms = viewer.selectedAtoms({}) || [];
            const query = filterQuery.toLowerCase().trim();

            const resMap = new Map();
            allAtoms.forEach(a => {
                const ch = String(a.chain || 'A').trim() || 'A';
                if (ch !== targetChain) return;

                const resiKey = String(a.resi);
                if (!resMap.has(resiKey)) {
                    resMap.set(resiKey, {
                        resi: a.resi,
                        resn: String(a.resn || 'UNK').trim().toUpperCase(),
                        chain: ch,
                        atom: a,
                        allAtoms: []
                    });
                }
                const rObj = resMap.get(resiKey);
                rObj.allAtoms.push(a);
                if (String(a.atom || '').toUpperCase() === 'CA') {
                    rObj.atom = a;
                }
            });

            const residues = Array.from(resMap.values());
            const filtered = residues.filter(r => {
                if (!query) return true;
                return r.resn.toLowerCase().includes(query) || String(r.resi).includes(query);
            });

            if (!filtered.length) {
                listContainer.innerHTML = '<div style="color: var(--text-muted); font-size:11px; padding:8px; grid-column:1/-1;">No matching residues found in Chain ' + targetChain + '.</div>';
                return;
            }

            filtered.forEach((r, idx) => {
                const item = document.createElement('div');
                item.className = `goto-res-item ${idx === 0 ? 'selected' : ''}`;
                item.innerHTML = `<span><strong>${escapeHtml(r.resn)}</strong> #${escapeHtml(r.resi)}</span> <span style="font-size:9px; opacity:0.6;">${escapeHtml(t('goto_chain_fmt', { ch: r.chain }))}</span>`;
                item.addEventListener('click', () => {
                    document.querySelectorAll('.goto-res-item').forEach(el => el.classList.remove('selected'));
                    item.classList.add('selected');
                    updateGotoPreview(r);

                    // Live auto-zoom and center 3D viewport cleanly just like ASP/GLU selection
                    const atomType = document.getElementById('goto-atom-select') ? document.getElementById('goto-atom-select').value : 'ALL';
                    const atoms = findAtomsForResidue(r.chain, r.resi);
                    let targetAtoms = atoms;
                    let chosenAtom = null;
                    if (atomType !== 'ALL' && atoms.length) {
                        targetAtoms = atoms.filter(a => {
                            const aname = String(a.atom || a.name || '').toUpperCase();
                            if (atomType === 'CA') return aname === 'CA';
                            if (atomType === 'CARBOXYL') return ['OD1', 'OD2', 'OE1', 'OE2'].includes(aname);
                            if (atomType === 'N') return aname === 'N';
                            if (atomType === 'O') return aname === 'O';
                            if (atomType === 'CB') return aname === 'CB';
                            return true;
                        });
                        if (!targetAtoms.length) targetAtoms = atoms;
                        else chosenAtom = targetAtoms[0];
                    }
                    const anameStr = (chosenAtom && (chosenAtom.atom || chosenAtom.name)) ? `:${chosenAtom.atom || chosenAtom.name}` : '';
                    autoSelectAndFocusAtom(targetAtoms.length ? targetAtoms : atoms, `${r.resn} ${r.chain}:${r.resi}${anameStr}`, chosenAtom, true);
                });
                item.addEventListener('dblclick', () => {
                    executeGotoNavigation(false);
                });
                listContainer.appendChild(item);
            });

            if (filtered[0]) {
                updateGotoPreview(filtered[0]);
            }
        } catch (e) {
            console.error('[GoTo Atom] List error:', e);
        }
    }

    function updateGotoPreview(res) {
        if (!res) return;
        selectedGotoResidue = res;
        const targetLabel = document.getElementById('goto-target-label');
        const targetCoords = document.getElementById('goto-target-coords');
        const targetBfactor = document.getElementById('goto-target-bfactor');
        const targetOcc = document.getElementById('goto-target-occ');
        const targetType = document.getElementById('goto-target-type');
        const atomType = document.getElementById('goto-atom-select') ? document.getElementById('goto-atom-select').value : 'ALL';

        let displayAtom = res.atom;
        if (atomType !== 'ALL') {
            const atoms = findAtomsForResidue(res.chain, res.resi);
            const matching = atoms.filter(a => {
                const aname = String(a.atom || a.name || '').toUpperCase();
                if (atomType === 'CA') return aname === 'CA';
                if (atomType === 'CARBOXYL') return ['OD1', 'OD2', 'OE1', 'OE2'].includes(aname);
                if (atomType === 'N') return aname === 'N';
                if (atomType === 'O') return aname === 'O';
                if (atomType === 'CB') return aname === 'CB';
                return true;
            });
            if (matching.length) displayAtom = matching[0];
        }

        const atomDesc = (atomType !== 'ALL' && displayAtom) ? ` (${displayAtom.atom || displayAtom.name})` : '';
        if (targetLabel) targetLabel.textContent = `${res.resn} ${res.chain}:${res.resi}${atomDesc}`;
        if (targetCoords && displayAtom) {
            targetCoords.textContent = `x: ${Number(displayAtom.x).toFixed(2)}, y: ${Number(displayAtom.y).toFixed(2)}, z: ${Number(displayAtom.z).toFixed(2)}`;
        }
        if (targetBfactor && displayAtom) targetBfactor.textContent = `${displayAtom.b ? Number(displayAtom.b).toFixed(2) : '--'} Å²`;
        if (targetOcc && displayAtom) {
            const occ = typeof displayAtom.occupancy === 'number' ? displayAtom.occupancy
                      : typeof displayAtom.occ       === 'number' ? displayAtom.occ
                      : 1.0;
            // Show occupancy value; flag partial occupancy visually
            targetOcc.textContent = occ.toFixed(2);
            targetOcc.style.color = occ < 0.9999 ? '#ef4444' : '#22c55e'; // red if partial, green if full
        }
        if (targetType) {
            const isAspGlu = res.resn.includes('ASP') || res.resn.includes('GLU') || res.resn.includes('ASH') || res.resn.includes('GLH');
            const dict = I18N[currentLanguage] || I18N.en;
            targetType.textContent = isAspGlu ? (dict.type_sidechain || 'Carboxylate Sidechain') : (dict.type_polypeptide || 'Polypeptide Residue');
        }
    }

    function executeGotoNavigation(isolatePocket = false) {
        if (!selectedGotoResidue || !viewer) {
            showToast('Please select a residue to navigate to.', 'error');
            return;
        }

        const res = selectedGotoResidue;
        const atomType = document.getElementById('goto-atom-select') ? document.getElementById('goto-atom-select').value : 'ALL';

        const atoms = findAtomsForResidue(res.chain, res.resi);
        let targetAtoms = atoms;
        let chosenAtom = null;
        if (atomType !== 'ALL' && atoms.length) {
            targetAtoms = atoms.filter(a => {
                const aname = String(a.atom || a.name || '').toUpperCase();
                if (atomType === 'CA') return aname === 'CA';
                if (atomType === 'CARBOXYL') return ['OD1', 'OD2', 'OE1', 'OE2'].includes(aname);
                if (atomType === 'N') return aname === 'N';
                if (atomType === 'O') return aname === 'O';
                if (atomType === 'CB') return aname === 'CB';
                return true;
            });
            if (!targetAtoms.length) targetAtoms = atoms;
            else chosenAtom = targetAtoms[0];
        }

        // Use universal autoSelectAndFocusAtom — auto-clicks the atom, locks pivot, frames zoom cleanly
        const navAtoms = targetAtoms.length ? targetAtoms : atoms;
        const anameStr = (chosenAtom && (chosenAtom.atom || chosenAtom.name)) ? `:${chosenAtom.atom || chosenAtom.name}` : '';
        const label = `${res.resn} ${res.chain}:${res.resi}${anameStr}`;
        autoSelectAndFocusAtom(navAtoms, label, chosenAtom || null, true);

        if (isolatePocket) {
            const serials = atoms.map(a => a.serial).filter(s => s !== undefined);
            const pocketTargetSel = serials.length
                ? { serial: serials }
                : (res.chain ? { chain: res.chain, resi: res.resi } : { resi: res.resi });
            const pRad = 0.11 * stickRadiusScale;
            viewer.addStyle({ within: { distance: 5.0, sel: pocketTargetSel }, hetflag: false, not: { resn: WATER_RESNAMES } }, {
                stick: { colorfunc: getDepthAtomColor, radius: pRad }
            });
            viewer.addStyle({ within: { distance: 5.0, sel: pocketTargetSel }, hetflag: true, not: { resn: WATER_RESNAMES } }, {
                stick: { colorfunc: getDepthAtomColor, radius: 0.19 * stickRadiusScale },
                sphere: { colorfunc: getDepthAtomColor, radius: 0.38 * stickRadiusScale, quality: 6 }
            });
            showToast(`Isolated 5 Å microenvironment around ${res.resn} ${res.chain}:${res.resi}`, 'info');
            viewer.render();
        }

        closeGotoAtomModal();
    }

    // ─── Event Listeners Setup ──────────────────────────────────────────────────
    function setupEventListeners() {
        _closeShortcutsModalFn = (...a) => closeShortcutsModal(...a);
        _adjustDensityContourLevelFn = (...a) => adjustDensityContourLevel(...a);
        // Language Flag Buttons
        document.querySelectorAll('.lang-flag-btn').forEach(btn => {
            btn.addEventListener('click', () => {
                const targetLang = btn.getAttribute('data-lang');
                if (targetLang) setLanguage(targetLang);
            });
        });

        window.addEventListener('storage', (e) => {
            if (e.key === 'carbox_lang' && e.newValue && e.newValue !== currentLanguage) {
                setLanguage(e.newValue);
            }
        });

        const btnLoad = document.getElementById('btn-studio-load');
        const pdbInput = document.getElementById('studio-pdb-input');
        const btnEmptyLoad = document.getElementById('btn-empty-load');
        const emptyPdbInput = document.getElementById('studio-empty-pdb-input');

        function triggerLoad(source = null) {
            let code = '';
            if (source && source.value && source.value.trim()) {
                code = source.value.trim();
            } else if (pdbInput && pdbInput.value && pdbInput.value.trim()) {
                code = pdbInput.value.trim();
            } else if (emptyPdbInput && emptyPdbInput.value && emptyPdbInput.value.trim()) {
                code = emptyPdbInput.value.trim();
            }

            if (!code || code.toUpperCase() === 'READY') {
                const emptyOverlay = document.getElementById('studio-empty-state');
                const targetInput = (emptyOverlay && emptyOverlay.style.display !== 'none' && emptyPdbInput) ? emptyPdbInput : (pdbInput || emptyPdbInput);
                if (targetInput) {
                    targetInput.focus();
                    targetInput.classList.add('input-highlight-warn');
                    setTimeout(() => targetInput.classList.remove('input-highlight-warn'), 1500);
                }
                const msg = currentLanguage === 'az' ? 'Zəhmət olmasa, əvvəlcə PDB ID daxil edin (məs: 5GY6, 3X2M).'
                          : (currentLanguage === 'he' ? 'נא להזין קוד PDB תחילה (לדוגמה: 5GY6, 3X2M).'
                          : 'Please enter a PDB ID first (e.g. 5GY6, 3X2M).');
                showToast(msg, 'warning');
                return;
            }
            loadStructure(code);
        }

        const btnClear = document.getElementById('btn-studio-clear');
        if (btnClear) {
            btnClear.addEventListener('click', (e) => {
                e.preventDefault();
                showEmptyState();
                showToast('Returned to clean workbench. Ready for input.', 'info');
            });
        }

        if (btnLoad) {
            btnLoad.addEventListener('click', (e) => {
                e.preventDefault();
                triggerLoad(pdbInput);
            });
        }
        if (pdbInput) {
            const syncToEmpty = () => {
                if (emptyPdbInput && emptyPdbInput.value !== pdbInput.value) {
                    emptyPdbInput.value = pdbInput.value;
                }
            };
            pdbInput.addEventListener('input', syncToEmpty);
            pdbInput.addEventListener('keyup', syncToEmpty);
            pdbInput.addEventListener('paste', () => setTimeout(syncToEmpty, 0));
            pdbInput.addEventListener('change', syncToEmpty);
            pdbInput.addEventListener('keydown', (e) => {
                if (e.key === 'Enter') {
                    e.preventDefault();
                    triggerLoad(pdbInput);
                }
            });
        }

        if (btnEmptyLoad) {
            btnEmptyLoad.addEventListener('click', (e) => {
                e.preventDefault();
                triggerLoad(emptyPdbInput);
            });
        }
        if (emptyPdbInput) {
            const syncToHeader = () => {
                if (pdbInput && pdbInput.value !== emptyPdbInput.value) {
                    pdbInput.value = emptyPdbInput.value;
                }
            };
            emptyPdbInput.addEventListener('input', syncToHeader);
            emptyPdbInput.addEventListener('keyup', syncToHeader);
            emptyPdbInput.addEventListener('paste', () => setTimeout(syncToHeader, 0));
            emptyPdbInput.addEventListener('change', syncToHeader);
            emptyPdbInput.addEventListener('keydown', (e) => {
                if (e.key === 'Enter') {
                    e.preventDefault();
                    triggerLoad(emptyPdbInput);
                }
            });
        }



        // Two-Way Protonation State Pills
        document.querySelectorAll('.studio-pill[data-state]').forEach(pill => {
            pill.addEventListener('click', () => {
                const targetState = pill.dataset.state;
                if (currentProtonState === targetState) {
                    renderProtonationModel(null);
                    showToast('Protonation model deselected (Clean View).', 'info');
                } else {
                    renderProtonationModel(targetState);
                    if (targetState === 'none') {
                        showToast('Showing raw native crystallographic coordinates (Bare Native).', 'info');
                    }
                }
            });
        });

        // Representation Toggles
        const btnCartoon = document.getElementById('btn-studio-cartoon');
        const btnSidechains = document.getElementById('btn-studio-sidechains');
        const btnAllAtoms = document.getElementById('btn-studio-allatoms');
        const btnLines = document.getElementById('btn-studio-lines');
        const btnSpheres = document.getElementById('btn-studio-spheres');
        const btnPocket = document.getElementById('btn-studio-pocket');
        const btnWaters = document.getElementById('btn-studio-waters');

        if (btnCartoon) {
            btnCartoon.addEventListener('click', () => {
                showCartoon = !showCartoon;
                btnCartoon.classList.toggle('active', showCartoon);
                renderProtonationModel(currentProtonState);
                showToast(showCartoon ? 'Backbone cartoon ribbon enabled.' : 'Backbone cartoon ribbon hidden.', 'info');
            });
        }

        if (btnSidechains) {
            btnSidechains.addEventListener('click', () => {
                showAllSidechains = !showAllSidechains;
                btnSidechains.classList.toggle('active', showAllSidechains);
                renderProtonationModel(currentProtonState);
                showToast(showAllSidechains ? 'All amino acid sidechains rendered in sticks.' : 'All sidechains hidden.', 'info');
            });
        }

        if (btnAllAtoms) {
            btnAllAtoms.addEventListener('click', () => {
                showAllAtoms = !showAllAtoms;
                btnAllAtoms.classList.toggle('active', showAllAtoms);
                renderProtonationModel(currentProtonState);
                const count = viewer ? (viewer.selectedAtoms({}) || []).length : 0;
                showToast(showAllAtoms ? `All macromolecular atoms displayed in sticks (${count} atoms).` : 'All atoms mode disabled.', 'info');
            });
        }

        if (btnLines) {
            btnLines.addEventListener('click', () => {
                showLines = !showLines;
                btnLines.classList.toggle('active', showLines);
                renderProtonationModel(currentProtonState);
                showToast(showLines ? 'Crystallographic wireframe line representation enabled (linewidth 2.5).' : 'Wireframe lines disabled (solid models restored).', 'info');
            });
        }

        if (btnSpheres) {
            btnSpheres.addEventListener('click', () => {
                showSpheres = !showSpheres;
                btnSpheres.classList.toggle('active', showSpheres);
                renderProtonationModel(currentProtonState);
                showToast(showSpheres ? 'Space-filling spheres enabled.' : 'Spheres disabled.', 'info');
            });
        }

        if (btnPocket) {
            btnPocket.addEventListener('click', () => {
                showPocket = !showPocket;
                btnPocket.classList.toggle('active', showPocket);
                renderProtonationModel(currentProtonState);
                showToast(showPocket ? '4.5 Å microenvironment pocket isolated.' : 'Pocket view reset.', 'info');
            });
        }

        if (btnWaters) {
            btnWaters.addEventListener('click', () => {
                showWaters = !showWaters;
                btnWaters.classList.toggle('active', showWaters);
                renderProtonationModel(currentProtonState);
                const count = viewer ? (viewer.selectedAtoms({ resn: WATER_RESNAMES }) || []).length : 0;
                showToast(showWaters ? `Solvent waters displayed (${count} water molecules).` : 'Solvent waters hidden.', 'info');
            });
        }

        // Advanced Representations: H-Bonds, B-Factor Spectrum, Unit Cell Box
        const btnHBonds = document.getElementById('btn-studio-hbonds');
        const btnBFactor = document.getElementById('btn-studio-bfactor');
        const btnUnitCell = document.getElementById('btn-studio-unitcell');
        const slabRange = document.getElementById('studio-slab-range');
        const slabVal = document.getElementById('studio-slab-val');

        if (btnHBonds) {
            btnHBonds.addEventListener('click', () => {
                showHBonds = !showHBonds;
                btnHBonds.classList.toggle('active', showHBonds);
                renderProtonationModel(currentProtonState);
                if (showHBonds) {
                    const pair = discoveredPairs[activePairIdx];
                    let count = 0;
                    if (pair && pair.bestO1 && pair.bestO2) {
                        count = scanHydrogenBondNetwork(pair, pair.bestO1, pair.bestO2);
                        viewer.render();
                    }
                    showToast(count > 0 ? `Polar H-Bond network active: ${count} interaction(s) (≤3.5Å) displayed.` : 'No H-bonds ≤3.5Å detected around active site.', 'info');
                } else {
                    clearHBondShapes();
                    viewer.render();
                    showToast('H-Bond network hidden.', 'info');
                }
            });
        }

        if (btnBFactor) {
            btnBFactor.addEventListener('click', () => {
                showBFactor = !showBFactor;
                btnBFactor.classList.toggle('active', showBFactor);
                renderProtonationModel(currentProtonState);
                showToast(showBFactor ? 'B-Factor (temperature factor) thermal heatmap enabled.' : 'B-Factor heatmap reset.', 'info');
            });
        }

        if (btnUnitCell) {
            btnUnitCell.addEventListener('click', () => {
                showUnitCell = !showUnitCell;
                if (showUnitCell) {
                    if (!unitCellParams || unitCellParams.a <= 5.0) {
                        showToast('Crystallographic unit cell parameters not available (non-crystalline or Cryo-EM structure).', 'warning');
                        showUnitCell = false;
                        btnUnitCell.classList.remove('active');
                        return;
                    }
                    btnUnitCell.classList.add('active');
                    renderUnitCellBox();
                    // Smoothly frame whole crystal lattice
                    viewer.zoomTo({}, 600);
                    showToast(`Unit Cell Box rendered: a=${unitCellParams.a.toFixed(1)}Å, b=${unitCellParams.b.toFixed(1)}Å, c=${unitCellParams.c.toFixed(1)}Å (${unitCellParams.spaceGroup}). Zoom out or hold right-click to view lattice.`, 'success');
                } else {
                    btnUnitCell.classList.remove('active');
                    renderUnitCellBox();
                    // Re-focus camera back to active carboxyl pair
                    if (discoveredPairs[activePairIdx]) {
                        zoomToCarboxylPair(discoveredPairs[activePairIdx], 500);
                    } else {
                        viewer.zoomTo({}, 500);
                    }
                    showToast('Unit Cell box hidden (focused back on active site).', 'info');
                }
            });
        }

        // Stick Color Scheme Buttons (CarboxMol / Rainbow / Residue Type)
        const stickColorVal = document.getElementById('studio-stick-color-val');
        const stickColorBtns = [
            { id: 'btn-stick-color-carboxmol', scheme: 'carboxmol', label: 'CarboxMol (Yellow C)' },
            { id: 'btn-stick-color-spectrum', scheme: 'spectrum', label: 'Rainbow' },
            { id: 'btn-stick-color-type', scheme: 'type', label: 'Residue Type' }
        ];

        // Sync initial active state on panel open (stickColorScheme = 'carboxmol' by default)
        stickColorBtns.forEach(b => {
            const el = document.getElementById(b.id);
            if (el) el.classList.toggle('active', b.scheme === stickColorScheme);
        });
        if (stickColorVal) {
            stickColorVal.textContent = getLocalizedStickLabel(stickColorScheme);
        }

        stickColorBtns.forEach(item => {
            const btn = document.getElementById(item.id);
            if (btn) {
                btn.addEventListener('click', () => {
                    stickColorScheme = item.scheme;
                    stickColorBtns.forEach(b => {
                        const el = document.getElementById(b.id);
                        if (el) el.classList.toggle('active', b.scheme === stickColorScheme);
                    });
                    const locLbl = getLocalizedStickLabel(stickColorScheme);
                    if (stickColorVal) stickColorVal.textContent = locLbl;
                    renderProtonationModel(currentProtonState);
                    if (viewer) viewer.render();
                    showToast(`${t('lbl_stick_color')}: ${locLbl}`, 'info');
                });
            }
        });

        const slabPresetBtns = document.querySelectorAll('.density-slab-preset-btn');
        function setSlabDepthValue(val, emitTelemetry = false) {
            const clamped = Math.max(4, Math.min(100, parseInt(val, 10) || DEFAULT_SLAB_DEPTH_A));
            if (slabRange) slabRange.value = String(clamped);
            if (slabVal) {
                slabVal.textContent = clamped >= 100 ? t('slab_full_depth') : `${clamped} Å`;
            }
            slabPresetBtns.forEach(b => {
                const bv = parseInt(b.getAttribute('data-slab'), 10);
                b.classList.toggle('active', bv === clamped);
            });
            applyDepthCueingAndContrast();
            if (viewer) viewer.render();
            if (emitTelemetry) {
                const nearStr = (clamped >= 100) ? 'Full Depth (Auto)' : `${clamped} Å (near=-${(clamped * 0.25).toFixed(1)}, far=+${(clamped * 0.75).toFixed(1)})`;
                emitCrystallographicTelemetry('contour', `INFO:: [CLIPPING] slab width = ${nearStr}`);
            }
        }

        if (slabRange && slabVal) {
            slabRange.addEventListener('input', (e) => {
                setSlabDepthValue(e.target.value, true);
            });
        }
        slabPresetBtns.forEach(btn => {
            btn.addEventListener('click', () => {
                setSlabDepthValue(btn.getAttribute('data-slab'), true);
            });
        });

        const contrastRange = document.getElementById('studio-contrast-range');
        const contrastVal = document.getElementById('studio-contrast-val');
        const btnDepthFog = document.getElementById('btn-studio-depthfog');
        const btnWhiteFocus = document.getElementById('btn-studio-whitefocus');

        if (contrastRange && contrastVal) {
            contrastRange.addEventListener('input', (e) => {
                const val = parseInt(e.target.value, 10);
                depthContrastLevel = Math.max(0, Math.min(100, val)) / 100;
                contrastVal.textContent = getLocalizedContrastLabel(val);
                applyDepthCueingAndContrast();
                renderProtonationModel(currentProtonState);
                if (viewer) viewer.render();
            });
        }

        if (btnDepthFog) {
            btnDepthFog.addEventListener('click', () => {
                depthCueingEnabled = !depthCueingEnabled;
                btnDepthFog.classList.toggle('active', depthCueingEnabled);
                applyDepthCueingAndContrast();
                renderProtonationModel(currentProtonState);
                if (viewer) viewer.render();
                showToast(depthCueingEnabled 
                    ? 'Depth Fog enabled: Distant residues fade into dark shadow.' 
                    : 'Depth Fog disabled: Full depth visible without fog.', 'info');
            });
        }

        if (btnWhiteFocus) {
            btnWhiteFocus.addEventListener('click', () => {
                whiteFocusEnabled = !whiteFocusEnabled;
                btnWhiteFocus.classList.toggle('active', whiteFocusEnabled);
                renderProtonationModel(currentProtonState);
                if (viewer) viewer.render();
                showToast(whiteFocusEnabled 
                    ? 'White Focus active: Carboxyl pair illuminated with crisp white carbons.' 
                    : 'CarboxMol Standard color scheme active.', 'info');
            });
        }

        const toggleMeasureDensity = document.getElementById('toggle-measure-density');
        if (toggleMeasureDensity) {
            toggleMeasureDensity.checked = linkDensityWithMeasurements;
            toggleMeasureDensity.addEventListener('change', (e) => {
                linkDensityWithMeasurements = e.target.checked;
                showToast(linkDensityWithMeasurements 
                    ? 'Density linking enabled: Measurement clicks will focus local electron density.' 
                    : 'Density linking disabled: Measurements will strictly calculate atomic geometry.', 'info');
            });
        }

        // Measurement Tabs (Distance, Angle, Dihedral)
        document.querySelectorAll('.measure-tab').forEach(tab => {
            tab.addEventListener('click', () => {
                const targetMode = tab.dataset.mode || 'dist';
                const canvasBox = document.getElementById('studio-3dmol-canvas');

                // If user clicks the currently active tab, toggle measurement mode OFF!
                if (isMeasurementModeActive && measureMode === targetMode && tab.classList.contains('active')) {
                    isMeasurementModeActive = false;
                    tab.classList.remove('active');
                    if (canvasBox) canvasBox.style.cursor = 'default';
                    pendingPickShapes.forEach(s => {
                        try { viewer.removeShape(s); } catch (e) {}
                    });
                    pendingPickShapes = [];
                    pickedAtoms = [];
                    const pickedBox = document.getElementById('studio-overlay-picked-box');
                    if (pickedBox) pickedBox.style.display = 'none';
                    if (viewer) viewer.render();
                    showToast(currentLanguage === 'az' ? 'Ölçmə rejimi deaktiv edildi' : 'Measurement mode deactivated', 'info');
                    return;
                }

                isMeasurementModeActive = true;
                // Activate selected mode
                pendingPickShapes.forEach(s => {
                    try { viewer.removeShape(s); } catch (e) {}
                });
                pendingPickShapes = [];
                pickedAtoms = [];
                const pickedBox = document.getElementById('studio-overlay-picked-box');
                if (pickedBox) pickedBox.style.display = 'none';
                if (viewer) viewer.render();

                updateMeasureHint();
                enableAtomClickInteraction();
                const needed = measureMode === 'dist' ? 2 : (measureMode === 'angle' ? 3 : 4);
                const dict = I18N[currentLanguage] || I18N.en;
                let modeName = targetMode === 'dist' ? (dict.tab_dist || 'Distance (Å)') : (targetMode === 'angle' ? (dict.tab_angle || 'Angle (°)') : (dict.tab_dihedral || 'Dihedral (χ°)'));
                showToast(`Activated ${modeName} mode: Click ${needed} atoms in 3D viewport`, 'info');
            });
        });

        const btnMeasureUndo = document.getElementById('btn-measure-undo');
        const btnMeasureClearAll = document.getElementById('btn-measure-clear-all');

        if (btnMeasureUndo) {
            btnMeasureUndo.addEventListener('click', clearLastMeasurement);
        }
        if (btnMeasureClearAll) {
            btnMeasureClearAll.addEventListener('click', clearAllMeasurements);
        }

        // ─── Carbox Library Atom Auditor Action Listeners ─────────────────────
        const btnAuditAtom = document.getElementById('btn-audit-atom-carbox');
        if (btnAuditAtom) {
            btnAuditAtom.addEventListener('click', function() {
                if (lastAuditedAtomResult) {
                    showCarboxAuditModal(lastAuditedAtomResult);
                } else {
                    showToast('Click any atom in the 3D viewport first.', 'info');
                }
            });
        }
        const btnCopyRestraint = document.getElementById('btn-copy-atom-restraint');
        if (btnCopyRestraint) {
            btnCopyRestraint.addEventListener('click', function() {
                if (lastAuditedAtomResult && lastAuditedAtomResult.suggested_restraint) {
                    navigator.clipboard.writeText(lastAuditedAtomResult.suggested_restraint).then(() => {
                        showToast('Carbox restraint copied to clipboard!', 'success');
                    }).catch(() => {
                        showToast('Failed to copy to clipboard', 'warning');
                    });
                }
            });
        }

        // ─── Protonation Simulation & Validation Button Listeners ────────────
        const btnRunProtonSim = document.getElementById('btn-run-proton-sim');
        if (btnRunProtonSim) {
            btnRunProtonSim.addEventListener('click', () => runInteractiveProtonSimulation());
        }
        const btnSwapProtonMouths = document.getElementById('btn-swap-proton-mouths');
        if (btnSwapProtonMouths) {
            btnSwapProtonMouths.addEventListener('click', () => swapProtonTransferDirection());
        }

        const btnAnalyzeMetals = document.getElementById('btn-analyze-metals');
        if (btnAnalyzeMetals) {
            btnAnalyzeMetals.addEventListener('click', () => analyzeAndDisplayMetals());
        }

        const btnColorMetalsGeom = document.getElementById('btn-color-metals-elem');
        if (btnColorMetalsGeom) {
            btnColorMetalsGeom.addEventListener('click', () => toggleMetalGeometryMode());
        }

        const btnZoomMetal = document.getElementById('btn-zoom-metal');
        if (btnZoomMetal) {
            btnZoomMetal.addEventListener('click', () => {
                if (currentFocusTarget && currentFocusTarget.atom) {
                    const a = currentFocusTarget.atom;
                    const label = `[${a.resn || a.elem || 'MET'}] ${a.chain || 'A'}:${a.resi || ''}`;
                    autoSelectAndFocusAtom([a], label, a, true);
                } else {
                    analyzeAndDisplayMetals();
                }
            });
        }

        const btnTogglePolyFaces = document.getElementById('btn-toggle-poly-faces');
        if (btnTogglePolyFaces) {
            btnTogglePolyFaces.addEventListener('click', () => togglePolyhedronFaces());
        }

        const btnCopyMetalRestraints = document.getElementById('btn-copy-metal-restraints');
        if (btnCopyMetalRestraints) {
            btnCopyMetalRestraints.addEventListener('click', () => copyMetalRestraintsToClipboard());
        }

        const metalSitesContainer = document.getElementById('metal-sites-container');
        if (metalSitesContainer) {
            metalSitesContainer.addEventListener('click', (e) => {
                const sampleBtn = e.target.closest('#btn-load-sample-metal');
                if (sampleBtn) {
                    loadStructure('4LGN').then(() => {
                        setTimeout(() => analyzeAndDisplayMetals(), 700);
                    });
                }
            });
        }

        // ─── Viewport Control Toolbar & Interaction Listeners ─────────────
        const btnVpZoomIn = document.getElementById('btn-vp-zoom-in');
        const btnVpZoomOut = document.getElementById('btn-vp-zoom-out');
        const btnVpScrollMode = document.getElementById('btn-vp-scroll-mode');
        const btnVpReset = document.getElementById('btn-vp-reset');
        const btnVpCenterPivot = document.getElementById('btn-vp-center-pivot');
        const btnVpRotX = document.getElementById('btn-vp-rot-x');
        const btnVpRotY = document.getElementById('btn-vp-rot-y');
        const btnVpRotZ = document.getElementById('btn-vp-rot-z');
        const btnVpSnap = document.getElementById('btn-vp-snapshot');
        const btnVpHelp = document.getElementById('btn-vp-help');
        const canvasContainer = document.getElementById('studio-3dmol-canvas');

        function toggleScrollMode(forcedState = null) {
            if (forcedState !== null) {
                isContourScrollMode = Boolean(forcedState);
            } else {
                isContourScrollMode = !isContourScrollMode;
            }
            if (btnVpScrollMode) {
                btnVpScrollMode.classList.toggle('active', isContourScrollMode);
            }
            const modeName = isContourScrollMode ? 'Density Contour (Carbox Precision Mode)' : 'Camera Zoom';
            const modeIcon = isContourScrollMode ? 'fa-solid fa-layer-group' : 'fa-solid fa-magnifying-glass';
            showFloatingContourHUD(modeIcon, `Wheel: <strong style="color: ${isContourScrollMode ? 'var(--accent-cyan)' : '#a78bfa'};">${modeName}</strong>`);
            showToast(`Scroll Wheel Action: ${modeName} (Press 'D' to toggle)`, 'info');
        }

        if (btnVpScrollMode) {
            btnVpScrollMode.addEventListener('click', () => toggleScrollMode());
        }

        function toggleVpHelp() {
            const m = document.getElementById('modal-shortcuts-help');
            if (!m) {
                toggleCootHud();
                return;
            }
            const isHidden = (m.style.display === 'none' || !m.style.display);
            m.style.display = isHidden ? 'flex' : 'none';
            if (btnVpHelp) btnVpHelp.classList.toggle('active', isHidden);
        }

        function doVpZoom(factor) {
            if (!viewer) return;
            cancelActiveCameraGlide();
            viewer.zoom(factor, 0);
            const slabRange = document.getElementById('studio-slab-range');
            const userSlab = slabRange ? parseInt(slabRange.value, 10) : DEFAULT_SLAB_DEPTH_A;
            applyAsymmetricSlab(userSlab);
            viewer.render();
        }

        function doVpReset() {
            if (!viewer) return;
            const all = viewer.selectedAtoms({}) || [];
            if (all.length > 0) {
                let sx = 0, sy = 0, sz = 0, minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity, minZ = Infinity, maxZ = -Infinity;
                for (let i = 0; i < all.length; i++) {
                    const ax = Number(all[i].x || 0), ay = Number(all[i].y || 0), az = Number(all[i].z || 0);
                    sx += ax; sy += ay; sz += az;
                    if (ax < minX) minX = ax; if (ax > maxX) maxX = ax;
                    if (ay < minY) minY = ay; if (ay > maxY) maxY = ay;
                    if (az < minZ) minZ = az; if (az > maxZ) maxZ = az;
                }
                const cx = sx / all.length, cy = sy / all.length, cz = sz / all.length;
                const span = Math.max(20, Math.hypot(maxX - minX, maxY - minY, maxZ - minZ));
                const camZ = viewer.CAMERA_Z || 150;
                const tanHalf = Math.tan((Math.PI * (viewer.fov || 20)) / 360) || 0.176327;
                const targetRotZ = camZ - ((0.5 * span) / tanHalf);
                setRotationPivot(cx, cy, cz, 'Macromolecule Centroid', true, true, targetRotZ);
            } else {
                viewer.zoomTo({}, 450);
                viewer.render();
            }
            showToast('Camera reset smoothly to full macromolecule view.', 'info');
        }

        function doVpSnapshot() {
            if (!viewer) return;
            try {
                const uri = viewer.pngURI();
                const a = document.createElement('a');
                a.href = uri;
                a.download = `carboxmol_${currentPdbId.toLowerCase()}_snapshot.png`;
                a.click();
                showToast(`Saved snapshot: carboxmol_${currentPdbId.toLowerCase()}_snapshot.png`, 'success');
            } catch (e) {
                showToast('Failed to generate snapshot.', 'error');
            }
        }

        if (btnVpZoomIn) btnVpZoomIn.addEventListener('click', () => doVpZoom(1.25));
        if (btnVpZoomOut) btnVpZoomOut.addEventListener('click', () => doVpZoom(0.8));
        if (btnVpReset) btnVpReset.addEventListener('click', doVpReset);
        if (btnVpCenterPivot) btnVpCenterPivot.addEventListener('click', recenterPivotOnActiveTarget);

        if (btnVpRotX) {
            btnVpRotX.addEventListener('click', (e) => {
                if (!viewer || typeof viewer.rotate !== 'function') return;
                const angle = e.shiftKey ? -15 : 15;
                viewer.rotate(angle, 'x');
                viewer.render();
                updateOrientationTripod();
            });
        }
        if (btnVpRotY) {
            btnVpRotY.addEventListener('click', (e) => {
                if (!viewer || typeof viewer.rotate !== 'function') return;
                const angle = e.shiftKey ? -15 : 15;
                viewer.rotate(angle, 'y');
                viewer.render();
                updateOrientationTripod();
            });
        }
        if (btnVpRotZ) {
            btnVpRotZ.addEventListener('click', (e) => {
                if (!viewer || typeof viewer.rotate !== 'function') return;
                const angle = e.shiftKey ? -15 : 15;
                viewer.rotate(angle, 'z');
                viewer.render();
                updateOrientationTripod();
            });
        }

        if (btnVpSnap) btnVpSnap.addEventListener('click', doVpSnapshot);
        if (btnVpHelp) btnVpHelp.addEventListener('click', toggleVpHelp);

        // ─── Floating Contour Level & Gesture HUD (CarboxMol Conventions) ─────
        let contourHudTimer = null;
        let densityRenderRaf = null;

        function showFloatingContourHUD(iconClassOrHtml, text) {
            const hud = document.getElementById('studio-contour-hud');
            const hudIcon = document.getElementById('contour-hud-icon');
            const hudText = document.getElementById('contour-hud-text');
            if (!hud || !hudText) return;

            if (text !== undefined) {
                if (hudIcon && iconClassOrHtml) {
                    hudIcon.className = iconClassOrHtml;
                }
                hudText.innerHTML = text;
            } else {
                const val = String(iconClassOrHtml || '');
                if (val.includes('<i class=')) {
                    const match = val.match(/<i class="([^"]+)"[^>]*><\/i>\s*(.*)/i);
                    if (match && match[1]) {
                        if (hudIcon) hudIcon.className = match[1];
                        hudText.innerHTML = match[2];
                    } else {
                        hudText.innerHTML = val;
                    }
                } else {
                    hudText.innerHTML = val;
                }
            }

            hud.style.display = 'flex';
            hud.style.opacity = '1';
            hud.style.transform = 'translateX(-50%) translateY(0)';

            if (contourHudTimer) clearTimeout(contourHudTimer);
            contourHudTimer = setTimeout(() => {
                hud.style.opacity = '0';
                hud.style.transform = 'translateX(-50%) translateY(-8px)';
                setTimeout(() => {
                    if (hud.style.opacity === '0') hud.style.display = 'none';
                }, 260);
            }, 1200);
        }

        /**
         * Crystallographic Density Contour Level Adjustment Engine.
         * Adjusts 2Fo-Fc or ±Fo-Fc difference sigma with live slider, badge, and floating HUD updates,
         * debouncing isosurface rendering via requestAnimationFrame for silky 60fps interaction.
         */
        function adjustDensityContourLevel(deltaSigma, isDiff = false) {
            const hasDiffOnly = !is2FoFcActive && (isFoFcPosActive || isFoFcNegActive);
            if (isDiff || hasDiffOnly) {
                densityPosDiffSigma = Math.max(1.0, Math.min(6.0, Math.round((densityPosDiffSigma + deltaSigma) * 10) / 10));
                densityNegDiffSigma = Math.max(1.0, Math.min(6.0, Math.round((densityNegDiffSigma + deltaSigma) * 10) / 10));
                densityDiffSigma = densityPosDiffSigma;
                const sliderPos = document.getElementById('studio-density-fofc-pos-range');
                const labelPos = document.getElementById('studio-density-fofc-pos-val');
                const badgePos = document.getElementById('badge-fofc-pos-sigma');
                if (sliderPos) sliderPos.value = densityPosDiffSigma.toString();
                if (labelPos) labelPos.textContent = `+${densityPosDiffSigma.toFixed(1)} σ`;
                if (badgePos) badgePos.textContent = `+${densityPosDiffSigma.toFixed(1)}σ`;

                const sliderNeg = document.getElementById('studio-density-fofc-neg-range');
                const labelNeg = document.getElementById('studio-density-fofc-neg-val');
                const badgeNeg = document.getElementById('badge-fofc-neg-sigma');
                if (sliderNeg) sliderNeg.value = densityNegDiffSigma.toString();
                if (labelNeg) labelNeg.textContent = `-${densityNegDiffSigma.toFixed(1)} σ`;
                if (badgeNeg) badgeNeg.textContent = `-${densityNegDiffSigma.toFixed(1)}σ`;

                document.querySelectorAll('.density-pos-preset-btn').forEach(b => {
                    const bVal = parseFloat(b.getAttribute('data-sigma'));
                    b.classList.toggle('active', Math.abs(bVal - densityPosDiffSigma) < 0.05);
                });
                document.querySelectorAll('.density-neg-preset-btn').forEach(b => {
                    const bVal = parseFloat(b.getAttribute('data-sigma'));
                    b.classList.toggle('active', Math.abs(bVal - densityNegDiffSigma) < 0.05);
                });

                showFloatingContourHUD('fa-solid fa-layer-group', `Diff Contours: <strong style="color: #22c55e;">+${densityPosDiffSigma.toFixed(1)}</strong> / <strong style="color: #ef4444;">-${densityNegDiffSigma.toFixed(1)} &sigma;</strong>`);
                emitContourTelemetry(2, '±mFo-DFc', densityPosDiffSigma, deltaSigma, false);
                if (isFoFcPosActive || isFoFcNegActive) {
                    if (densityRenderRaf) cancelAnimationFrame(densityRenderRaf);
                    densityRenderRaf = requestAnimationFrame(() => {
                        renderActiveDensitySurfaces();
                    });
                }
            } else {
                densityContourSigma = Math.max(0.2, Math.min(4.0, Math.round((densityContourSigma + deltaSigma) * 10) / 10));
                const slider = document.getElementById('studio-density-sigma-range');
                const label = document.getElementById('studio-density-sigma-val');
                const badge = document.getElementById('badge-2fofc-sigma');
                if (slider) slider.value = densityContourSigma.toString();
                if (label) label.textContent = `${densityContourSigma.toFixed(1)} σ`;
                if (badge) badge.textContent = `${densityContourSigma.toFixed(1)}σ`;
                document.querySelectorAll('.density-preset-btn').forEach(b => {
                    const bVal = parseFloat(b.getAttribute('data-sigma'));
                    b.classList.toggle('active', Math.abs(bVal - densityContourSigma) < 0.05);
                });
                showFloatingContourHUD('fa-solid fa-cube', `Contour Level: <strong style="color: var(--accent-cyan);">${densityContourSigma.toFixed(1)} &sigma;</strong>`);
                emitContourTelemetry(1, '2mFo-DFc', densityContourSigma, deltaSigma, false);
                if (is2FoFcActive) {
                    if (densityRenderRaf) cancelAnimationFrame(densityRenderRaf);
                    densityRenderRaf = requestAnimationFrame(() => {
                        renderActiveDensitySurfaces();
                    });
                }
            }
        }

        // ─── Precision Trackpad & Mouse Gesture Engine (CarboxMol Crystallographic Style) ───────
        if (canvasContainer) {
            canvasContainer.addEventListener('wheel', (e) => {
                if (!viewer) return;

                // 1. Shift + Scroll -> Crystallographic Slab Depth Slice (Clip Plane)
                if (e.shiftKey) {
                    e.preventDefault();
                    e.stopPropagation();
                    const slabRange = document.getElementById('studio-slab-range');
                    const slabVal = document.getElementById('studio-slab-val');
                    let currentSlab = slabRange ? parseInt(slabRange.value, 10) : DEFAULT_SLAB_DEPTH_A;
                    if (e.deltaY > 0) {
                        currentSlab = Math.max(4, currentSlab - 4);
                    } else {
                        currentSlab = Math.min(100, currentSlab + 4);
                    }
                    if (slabRange) slabRange.value = currentSlab;
                    document.querySelectorAll('.density-slab-preset-btn').forEach(b => {
                        b.classList.toggle('active', parseInt(b.getAttribute('data-slab'), 10) === currentSlab);
                    });
                    if (slabVal) {
                        if (currentSlab >= 100) {
                            slabVal.textContent = 'Auto (Depth Cueing)';
                            applyDepthCueingAndContrast();
                            showFloatingContourHUD('fa-solid fa-layer-group', 'Slab: Auto (Depth Cueing)');
                        } else {
                            slabVal.textContent = `${currentSlab} Å`;
                            applyAsymmetricSlab(currentSlab);
                            showFloatingContourHUD('fa-solid fa-scissors', `Slab Slice: ${currentSlab} Å`);
                        }
                    }
                    emitCrystallographicTelemetry('contour', `INFO:: [CLIPPING] slab width = ${currentSlab >= 100 ? 'Full Depth (Auto)' : `${currentSlab} Å (near=-${(currentSlab * 0.25).toFixed(1)}, far=+${(currentSlab * 0.75).toFixed(1)})`}`);
                    viewer.render();
                    return;
                }

                // 2. Pinch-to-Zoom on Trackpad (Ctrl/Meta + Wheel where it is a pinch-to-zoom gesture)
                if (e.ctrlKey && !e.altKey && !isContourScrollMode) {
                    e.preventDefault();
                    e.stopPropagation();
                    const factor = e.deltaY < 0 ? 1.08 : 0.92;
                    viewer.zoom(factor, 0);
                    const slabRange = document.getElementById('studio-slab-range');
                    const userSlab = slabRange ? parseInt(slabRange.value, 10) : DEFAULT_SLAB_DEPTH_A;
                    applyAsymmetricSlab(userSlab);
                    viewer.render();
                    return;
                }

                // 3. User is actively pressing trackpad/mouse button (Drag) -> Let 3Dmol handle standard drag/rotation
                if (e.buttons > 0) {
                    return;
                }

                const hasActiveDensity = Boolean(is2FoFcActive || isFoFcPosActive || isFoFcNegActive);

                // 4. Electron Density Contour Level Adjustment:
                // Triggers whenever:
                //   a) Alt or Ctrl key is pressed AND density map is active, OR
                //   b) Carbox Precision Contour Scroll Mode is active AND density map is active!
                const wantsDensityScroll = (e.altKey && hasActiveDensity) ||
                                           (e.ctrlKey && !e.metaKey && hasActiveDensity) ||
                                           (isContourScrollMode && hasActiveDensity);

                if (wantsDensityScroll) {
                    e.preventDefault();
                    e.stopPropagation();

                    // Responsive delta: smooth continuous trackpad gestures vs discrete mouse wheel clicks
                    let deltaSigma = 0;
                    if (Math.abs(e.deltaY) >= 50) {
                        deltaSigma = e.deltaY < 0 ? 0.05 : -0.05;
                    } else {
                        // High-precision smooth trackpad scrolling: swipe up (e.deltaY < 0) increases sigma
                        deltaSigma = -e.deltaY * 0.0035;
                    }

                    if (e.altKey && isContourScrollMode) {
                        deltaSigma *= 0.5; // Fine-tune mode
                    }

                    adjustDensityContourLevel(deltaSigma);
                    return;
                }

                // 5. Default Camera Zoom (when in Zoom mode OR no active density map)
                cancelActiveCameraGlide();
                e.preventDefault();
                e.stopPropagation();
                const factor = e.deltaY < 0 ? 1.08 : 0.92;
                viewer.zoom(factor, 0);
                const slabRange = document.getElementById('studio-slab-range');
                const userSlab = slabRange ? parseInt(slabRange.value, 10) : DEFAULT_SLAB_DEPTH_A;
                applyAsymmetricSlab(userSlab);
                viewer.render();
            }, { capture: true, passive: false });
        }

        // Direct Wheel Scrolling on Density Controls (Slider, Deck, and HUD)
        const densityDeck = document.getElementById('studio-section-density');
        const densityFocusCard = document.getElementById('density-focus-info-card');
        const studioContourHud = document.getElementById('studio-contour-hud');
        const sliderDensitySigmaEl = document.getElementById('studio-density-sigma-range');
        const sliderPosSigmaEl = document.getElementById('studio-density-fofc-pos-range');
        const sliderNegSigmaEl = document.getElementById('studio-density-fofc-neg-range');

        if (sliderDensitySigmaEl) {
            sliderDensitySigmaEl.addEventListener('wheel', (e) => {
                e.preventDefault();
                e.stopPropagation();
                const deltaSigma = Math.abs(e.deltaY) >= 50 ? (e.deltaY < 0 ? 0.1 : -0.1) : (-e.deltaY * 0.005);
                adjustDensityContourLevel(deltaSigma, false);
            }, { passive: false });
        }

        if (sliderPosSigmaEl) {
            sliderPosSigmaEl.addEventListener('wheel', (e) => {
                e.preventDefault();
                e.stopPropagation();
                const deltaSigma = Math.abs(e.deltaY) >= 50 ? (e.deltaY < 0 ? 0.1 : -0.1) : (-e.deltaY * 0.005);
                adjustDensityContourLevel(deltaSigma, 'pos');
            }, { passive: false });
        }

        if (sliderNegSigmaEl) {
            sliderNegSigmaEl.addEventListener('wheel', (e) => {
                e.preventDefault();
                e.stopPropagation();
                const deltaSigma = Math.abs(e.deltaY) >= 50 ? (e.deltaY < 0 ? 0.1 : -0.1) : (-e.deltaY * 0.005);
                adjustDensityContourLevel(deltaSigma, 'neg');
            }, { passive: false });
        }

        [densityDeck, densityFocusCard].forEach(deckEl => {
            if (deckEl) {
                deckEl.addEventListener('wheel', (e) => {
                    if (is2FoFcActive || isFoFcPosActive || isFoFcNegActive) {
                        e.preventDefault();
                        e.stopPropagation();
                        const deltaSigma = Math.abs(e.deltaY) >= 50 ? (e.deltaY < 0 ? 0.05 : -0.05) : (-e.deltaY * 0.0035);
                        adjustDensityContourLevel(deltaSigma);
                    }
                }, { passive: false });
            }
        });

        if (studioContourHud) {
            studioContourHud.style.cursor = 'ns-resize';
            studioContourHud.title = 'Scroll or Drag vertically to adjust density contour level';
            studioContourHud.addEventListener('wheel', (e) => {
                e.preventDefault();
                e.stopPropagation();
                const deltaSigma = Math.abs(e.deltaY) >= 50 ? (e.deltaY < 0 ? 0.05 : -0.05) : (-e.deltaY * 0.0035);
                adjustDensityContourLevel(deltaSigma);
            }, { passive: false });

            let isDraggingHud = false;
            let hudStartY = 0;
            studioContourHud.addEventListener('mousedown', (e) => {
                isDraggingHud = true;
                hudStartY = e.clientY;
                document.body.style.cursor = 'ns-resize';
                e.preventDefault();
            });
            window.addEventListener('mousemove', (e) => {
                if (!isDraggingHud) return;
                const diffY = hudStartY - e.clientY;
                if (Math.abs(diffY) >= 2) {
                    const step = diffY * 0.015;
                    adjustDensityContourLevel(step);
                    hudStartY = e.clientY;
                }
            });
            window.addEventListener('mouseup', () => {
                if (isDraggingHud) {
                    isDraggingHud = false;
                    document.body.style.cursor = 'default';
                }
            });
        }

        // ─── CarboxMol Crystallographic Controls & HUD Engine ─────────────
        const cootHud = document.getElementById('studio-controls-hud');
        const btnToggleCootHud = document.getElementById('btn-toggle-studio-hud');
        const btnCloseCootHud = document.getElementById('btn-close-studio-hud');
        const btnHudOpenShortcuts = document.getElementById('btn-hud-open-shortcuts');
        const btnTopbarZen = document.getElementById('btn-topbar-zen');
        const crystalSelMetals = document.getElementById('crystal-sel-metals');
        const crystalSelLigands = document.getElementById('crystal-sel-ligands');
        const crystalSelNonstd = document.getElementById('crystal-sel-nonstd');
        const crystalSelPairs = document.getElementById('crystal-sel-pairs');
        const crystalSelSites = document.getElementById('crystal-sel-sites');
        const crystalSelLinks = document.getElementById('crystal-sel-links');
        const crystalSelBlobs = document.getElementById('crystal-sel-blobs');

        function toggleCootHud(forceState = null) {
            if (!cootHud) return;
            const isVis = (cootHud.style.display !== 'none' && cootHud.style.display !== '');
            const shouldShow = forceState !== null ? Boolean(forceState) : !isVis;
            cootHud.style.display = shouldShow ? 'flex' : 'none';
            if (btnToggleCootHud) btnToggleCootHud.classList.toggle('active', shouldShow);
        }

        if (btnToggleCootHud) btnToggleCootHud.addEventListener('click', () => toggleCootHud());
        if (btnCloseCootHud) btnCloseCootHud.addEventListener('click', () => toggleCootHud(false));
        if (btnHudOpenShortcuts) {
            btnHudOpenShortcuts.addEventListener('click', () => {
                toggleCootHud(false);
                openShortcutsModal();
            });
        }
        if (btnTopbarZen) {
            btnTopbarZen.addEventListener('click', () => toggleZenFullscreen());
        }

        // Background color cycling: Pure Black -> Deep Obsidian -> Pure White -> Slate Navy
        const BG_COLORS = ['#000000', '#090d16', '#ffffff', '#1e293b'];
        let currentBgIdx = 0;
        function cycleBackgroundColor() {
            if (!viewer) return;
            currentBgIdx = (currentBgIdx + 1) % BG_COLORS.length;
            const col = BG_COLORS[currentBgIdx];
            viewer.setBackgroundColor(col);
            viewer.render();
            showToast(`Viewport Background: ${col}`, 'info');
        }

        // Color scheme cycling (CarboxMol / Rainbow / Residue Type)
        const COLOR_SCHEMES = ['carboxmol', 'spectrum', 'type'];
        let currentColorIdx = 0;
        function cycleColorScheme() {
            currentColorIdx = (currentColorIdx + 1) % COLOR_SCHEMES.length;
            stickColorScheme = COLOR_SCHEMES[currentColorIdx];
            stickColorBtns.forEach(b => {
                const el = document.getElementById(b.id);
                if (el) el.classList.toggle('active', b.scheme === stickColorScheme);
            });
            const active = stickColorBtns.find(b => b.scheme === stickColorScheme);
            if (stickColorVal && active) stickColorVal.textContent = active.label;
            renderProtonationModel(currentProtonState);
            if (viewer) viewer.render();
            showToast(`Color Scheme: ${active ? active.label : stickColorScheme}`, 'info');
        }

        // Rocking animation
        let rockingActive = false;
        let rockingTimer = null;
        let rockAngle = 0;
        let rockDir = 1;
        function toggleRocking() {
            if (rockingActive) {
                rockingActive = false;
                if (rockingTimer) cancelAnimationFrame(rockingTimer);
                showToast('Rocking motion stopped', 'info');
            } else {
                rockingActive = true;
                rockAngle = 0;
                rockDir = 1;
                function stepRock() {
                    if (!rockingActive || !viewer) return;
                    viewer.rotate(0.35 * rockDir, 'y');
                    rockAngle += 0.35 * rockDir;
                    if (Math.abs(rockAngle) >= 15) rockDir = -rockDir;
                    viewer.render();
                    rockingTimer = requestAnimationFrame(stepRock);
                }
                rockingTimer = requestAnimationFrame(stepRock);
                showToast('Rocking motion active (±15° Y-axis)', 'info');
            }
        }

        // Stick thickness adjustments (Home/End & -/+ — preserves all representations)
        function adjustStickRadius(delta) {
            stickRadiusScale = Math.max(0.65, Math.min(1.85, Math.round((stickRadiusScale + delta) * 100) / 100));
            const widthVal = document.getElementById('studio-stick-width-val');
            if (widthVal) widthVal.textContent = `${(0.08 * stickRadiusScale).toFixed(2)} Å`;
            if (viewer) {
                renderProtonationModel(currentProtonState);
                showToast(`Stick Width: ${(0.08 * stickRadiusScale).toFixed(2)} Å (${Math.round(stickRadiusScale * 100)}%)`, 'info');
            }
        }

        // Wire v0.8.9 Crystallographic Graphics Controls: Symmetry Mates, Mesh Style, Stick Width, Focus Mode & Live Histogram
        const btnSymMates = document.getElementById('btn-studio-symmates');
        if (btnSymMates) btnSymMates.addEventListener('click', () => toggleSymmetryMates());

        const btnStickThinner = document.getElementById('btn-stick-thinner');
        const btnStickWider = document.getElementById('btn-stick-wider');
        if (btnStickThinner) btnStickThinner.addEventListener('click', () => adjustStickRadius(-0.15));
        if (btnStickWider) btnStickWider.addEventListener('click', () => adjustStickRadius(0.15));

        const btnStyleCw = document.getElementById('btn-density-style-chickenwire');
        const btnStyleSf = document.getElementById('btn-density-style-surface');
        if (btnStyleCw) btnStyleCw.addEventListener('click', () => setDensityMeshStyle('chicken-wire'));
        if (btnStyleSf) btnStyleSf.addEventListener('click', () => setDensityMeshStyle('surface'));

        const btnFocusMode = document.getElementById('btn-studio-focus-mode');
        if (btnFocusMode) btnFocusMode.addEventListener('click', () => toggleCrystallographerFocusMode());

        const btnFocusTri = document.getElementById('btn-focus-hud-trimap');
        const btnFocusSym = document.getElementById('btn-focus-hud-sym');
        const btnFocusWat = document.getElementById('btn-focus-hud-waters');
        const btnFocusLbl = document.getElementById('btn-focus-hud-labels');
        const btnFocusSty = document.getElementById('btn-focus-hud-style');
        const btnFocusHist = document.getElementById('btn-focus-hud-hist');
        const btnFocusExit = document.getElementById('btn-focus-hud-exit');
        if (btnFocusTri) btnFocusTri.addEventListener('click', () => toggleTriMapMode());
        if (btnFocusSym) btnFocusSym.addEventListener('click', () => toggleSymmetryMates());
        if (btnFocusWat) btnFocusWat.addEventListener('click', () => { if (btnWaters) btnWaters.click(); updateFocusHudBar(); });
        if (btnFocusLbl) btnFocusLbl.addEventListener('click', () => togglePairLabels());
        if (btnFocusSty) btnFocusSty.addEventListener('click', () => setDensityMeshStyle(densityMeshStyle === 'chicken-wire' ? 'surface' : 'chicken-wire'));
        if (btnFocusHist) btnFocusHist.addEventListener('click', () => toggleDensityHistogramPopover());
        if (btnFocusExit) btnFocusExit.addEventListener('click', () => toggleCrystallographerFocusMode(false));

        const btnHistExpand = document.getElementById('btn-studio-density-hist-expand');
        const btnHistClose = document.getElementById('btn-close-hist-popover');
        if (btnHistExpand) btnHistExpand.addEventListener('click', () => toggleDensityHistogramPopover());
        if (btnHistClose) btnHistClose.addEventListener('click', () => toggleDensityHistogramPopover(false));

        // Interactive click/drag contouring directly on both Electron Density Histogram canvases
        function bindHistogramScrub(canvasEl) {
            if (!canvasEl) return;
            let dragging = false;
            const applySigmaFromPointer = (ev) => {
                const rect = canvasEl.getBoundingClientRect();
                if (!rect.width) return;
                const frac = Math.max(0, Math.min(1, (ev.clientX - rect.left) / rect.width));
                const minS = -4.0, maxS = 6.0;
                const rawSig = minS + frac * (maxS - minS);
                const clamped = Math.max(0.5, Math.min(4.0, Math.round(rawSig * 10) / 10));
                if (Math.abs(clamped - densityContourSigma) < 0.05) return;
                const delta = clamped - densityContourSigma;
                adjustDensityContourLevel(delta, false);
            };
            canvasEl.addEventListener('pointerdown', (ev) => {
                dragging = true;
                try { canvasEl.setPointerCapture(ev.pointerId); } catch (_) {}
                applySigmaFromPointer(ev);
            });
            canvasEl.addEventListener('pointermove', (ev) => {
                if (dragging) applySigmaFromPointer(ev);
            });
            const stopDrag = () => { dragging = false; };
            canvasEl.addEventListener('pointerup', stopDrag);
            canvasEl.addEventListener('pointercancel', stopDrag);
        }
        bindHistogramScrub(document.getElementById('studio-density-hist-canvas'));
        bindHistogramScrub(document.getElementById('studio-density-hist-modal-canvas'));

        // Realtime FPS Counter loop for HUD
        let frameCount = 0;
        let lastFpsUpdate = performance.now();
        function updateFpsMonitor() {
            const now = performance.now();
            frameCount++;
            if (now - lastFpsUpdate >= 500) {
                const fps = Math.round((frameCount * 1000) / (now - lastFpsUpdate));
                const fpsEl = document.getElementById('studio-hud-fps-val');
                if (fpsEl) fpsEl.textContent = Math.min(120, Math.max(15, fps)).toFixed(1);
                frameCount = 0;
                lastFpsUpdate = now;
            }
            requestAnimationFrame(updateFpsMonitor);
        }
        requestAnimationFrame(updateFpsMonitor);

        // Click handler for HUD keyboard shortcuts
        document.querySelectorAll('.studio-hud-kbtn, .coot-hud-kbtn').forEach(btn => {
            btn.addEventListener('click', () => {
                const k = btn.getAttribute('data-key');
                handleCootKeyAction(k);
            });
        });

        let isSpinningActive = false;

        /**
         * Crystallographic Spacebar Residue-by-Residue Chain Walk Engine.
         * Smoothly steps forward (+1) or backward (-1) along polymer residues,
         * locks rotation pivot on CA, centers camera, and re-carves the 10.5 Å density sphere live.
         */
        function stepAlongResidueChain(delta = 1) {
            if (!viewer) return;
            const allAtoms = viewer.selectedAtoms({ hetflag: false }) || [];
            if (!allAtoms.length) return;
            const waterSet = new Set(WATER_RESNAMES.map(w => w.toUpperCase()));
            const seen = new Map();
            const residues = [];
            for (let i = 0; i < allAtoms.length; i++) {
                const a = allAtoms[i];
                const resn = String(a.resn || '').trim().toUpperCase();
                if (!resn || waterSet.has(resn)) continue;
                const chain = String(a.chain || 'A').trim();
                const resi = parseInt(a.resi, 10);
                if (isNaN(resi)) continue;
                const key = `${chain}:${resi}`;
                let entry = seen.get(key);
                if (!entry) {
                    entry = { chain, resi, resn, anchor: a };
                    seen.set(key, entry);
                    residues.push(entry);
                } else if (String(a.atom || '').toUpperCase() === 'CA') {
                    entry.anchor = a;
                }
            }
            if (!residues.length) return;

            let curChain = '', curResi = NaN;
            if (currentFocusTarget) {
                if (currentFocusTarget.type === 'residue') {
                    curChain = String(currentFocusTarget.chain || 'A').trim();
                    curResi = parseInt(currentFocusTarget.resi, 10);
                } else if (currentFocusTarget.type === 'atom' && currentFocusTarget.atom) {
                    curChain = String(currentFocusTarget.atom.chain || 'A').trim();
                    curResi = parseInt(currentFocusTarget.atom.resi, 10);
                } else if (currentFocusTarget.type === 'pair' && currentFocusTarget.pair) {
                    curChain = String(currentFocusTarget.pair.chain1 || 'A').trim();
                    curResi = parseInt(currentFocusTarget.pair.resi1, 10);
                }
            }
            let idx = residues.findIndex(r => r.chain === curChain && r.resi === curResi);
            if (idx === -1) idx = 0;
            const nextIdx = (idx + delta + residues.length) % residues.length;
            const target = residues[nextIdx];
            if (!target || !target.anchor) return;

            // Smooth quadratic glide along chain without zoom shock; re-carve density sphere on settle
            currentFocusTarget = { type: 'residue', chain: target.chain, resi: target.resi, resn: target.resn };
            updateDensityFocusUI(`${target.resn}${target.resi} (${target.chain})`);
            highlightActiveSequence(target.resi, target.resi, target.chain);
            applyDepthCueingAndContrast();
            renderProtonationModel(currentProtonState || 'none');

            const densityActive = Boolean(is2FoFcActive || isFoFcPosActive || isFoFcNegActive);
            const carvedDist = !lastDensityCarveCenter
                ? Infinity
                : Math.hypot(target.anchor.x - lastDensityCarveCenter.x, target.anchor.y - lastDensityCarveCenter.y, target.anchor.z - lastDensityCarveCenter.z);
            const needsRecarve = densityActive && (densityScope !== 'all') && carvedDist >= 2.0;

            currentRotationPivot = { x: target.anchor.x, y: target.anchor.y, z: target.anchor.z, label: `[${target.resn}] ${target.resi} (${target.chain})` };
            currentRotationPivotCoord = { x: target.anchor.x, y: target.anchor.y, z: target.anchor.z };
            const hudVal = document.getElementById('studio-rotation-pivot-val');
            if (hudVal) hudVal.textContent = currentRotationPivot.label;

            centerOnCoordinate(target.anchor.x, target.anchor.y, target.anchor.z, 320, null, needsRecarve ? () => {
                if (is2FoFcActive || isFoFcPosActive || isFoFcNegActive) {
                    renderActiveDensitySurfaces();
                    if (viewer) viewer.render();
                }
            } : null);
            showFloatingContourHUD('fa-solid fa-dna', `Residue: <strong>${target.resn} ${target.chain}:${target.resi}</strong> (${nextIdx + 1}/${residues.length})`);
        }

        function handleCootKeyAction(k) {
            switch (k) {
                case 'M': if (btnCartoon) btnCartoon.click(); break;
                case 'S': if (btnSidechains) btnSidechains.click(); break;
                case 'L': {
                    if (viewer) {
                        viewer.setStyle({ hetflag: true, not: { resn: WATER_RESNAMES } }, { sphere: { radius: 0.85 } });
                        viewer.render();
                        showToast('Ligands rendered in spacefill spheres', 'info');
                    }
                    break;
                }
                case 'T': toggleTriMapMode(); break;
                case 'W': {
                    if (btnWaters) btnWaters.click();
                    updateFocusHudBar();
                    break;
                }
                case 'G': {
                    setDensityMeshStyle(densityMeshStyle === 'chicken-wire' ? 'surface' : 'chicken-wire');
                    break;
                }
                case 'C': cycleColorScheme(); break;
                case 'B': cycleBackgroundColor(); break;
                case 'E': {
                    const btnFog = document.getElementById('btn-studio-depthfog');
                    if (btnFog) btnFog.click();
                    break;
                }
                case 'Q': togglePairLabels(); break;
                case '+': doVpZoom(1.25); break;
                case '-': doVpZoom(0.8); break;
                case ']': adjustDensityContourLevel(0.05); break;
                case '[': adjustDensityContourLevel(-0.05); break;
                case 'D': toggleScrollMode(); break;
                case 'F': toggleZenFullscreen(); break;
                case '<':
                case '>': {
                    const slabRange = document.getElementById('studio-slab-range');
                    const slabVal = document.getElementById('studio-slab-val');
                    let curSlab = slabRange ? parseInt(slabRange.value, 10) : DEFAULT_SLAB_DEPTH_A;
                    curSlab = k === '<' ? Math.max(4, curSlab - 4) : Math.min(100, curSlab + 4);
                    if (slabRange) slabRange.value = String(curSlab);
                    document.querySelectorAll('.density-slab-preset-btn').forEach(b => {
                        b.classList.toggle('active', parseInt(b.getAttribute('data-slab'), 10) === curSlab);
                    });
                    if (slabVal) slabVal.textContent = curSlab >= 100 ? '100% (Full Depth)' : `${curSlab} Å`;
                    applyAsymmetricSlab(curSlab);
                    if (viewer) viewer.render();
                    emitCrystallographicTelemetry('contour', `INFO:: [CLIPPING] slab width = ${curSlab >= 100 ? 'Full Depth (Auto)' : `${curSlab} Å (near=-${(curSlab * 0.25).toFixed(1)}, far=+${(curSlab * 0.75).toFixed(1)})`}`);
                    showFloatingContourHUD('fa-solid fa-scissors', curSlab >= 100 ? 'Slab: Full Depth' : `Slab Slice: ${curSlab} Å`);
                    break;
                }
                case 'U': toggleDensityHistogramPopover(); break;
                case '\\':
                case 'I': toggleSymmetryMates(); break;
                case 'Y': if (btnAllAtoms) btnAllAtoms.click(); break;
                case 'V': {
                    if (btnUnitCell) btnUnitCell.click();
                    break;
                }
                case 'R': doVpReset(); break;
                case 'K': toggleRocking(); break;
                case 'Home': adjustStickRadius(0.15); break;
                case 'End': adjustStickRadius(-0.15); break;
                case 'P': {
                    if (discoveredPairs && discoveredPairs.length > 0) {
                        recenterPivotOnActiveTarget();
                    } else {
                        doVpSnapshot();
                    }
                    break;
                }
                case 'CtrlG': {
                    openGotoAtomModal();
                    const gotoInput = document.getElementById('goto-res-search');
                    if (gotoInput) {
                        setTimeout(() => { gotoInput.focus(); gotoInput.select(); }, 50);
                    }
                    break;
                }
                case 'Delete': clearLastMeasurement(); break;
                case 'ShiftP': {
                    if (navigator.clipboard) {
                        navigator.clipboard.writeText(window.location.href);
                        showToast('Permalink copied to clipboard!', 'success');
                    }
                    break;
                }
                case 'Space': stepAlongResidueChain(1); break;
                case 'ShiftSpace': stepAlongResidueChain(-1); break;
                case 'ShiftF':
                case 'Z': toggleCrystallographerFocusMode(); break;
            }
        }

        // Populate Topbar crystallographic selectors from active structure
        window.populateCrystallographicTopbar = function() {
            const pdbBadge = document.getElementById('crystal-topbar-pdb');
            if (pdbBadge) pdbBadge.textContent = currentPdbId || '--';

            const sgBadge = document.getElementById('crystal-topbar-sg');
            let sg = (unitCellParams && unitCellParams.spaceGroup) ? unitCellParams.spaceGroup : '';
            if (!sg) {
                if (currentExperimentalMethod.includes('NMR')) sg = 'Solution NMR';
                else if (currentExperimentalMethod.includes('ELECTRON MICROSCOPY')) sg = 'Cryo-EM';
                else if (currentExperimentalMethod.includes('ALPHAFOLD')) sg = 'AlphaFold';
                else sg = 'Non-Crystal';
            }
            if (sgBadge) sgBadge.textContent = sg;

            const modelSel = document.getElementById('crystal-sel-model');
            if (modelSel && !modelSel.dataset.boundEnsemble) {
                modelSel.dataset.boundEnsemble = '1';
                modelSel.addEventListener('change', (e) => {
                    switchActiveEnsembleModel(e.target.value);
                });
            }

            const ucText = document.getElementById('studio-hud-unitcell-text');
            if (ucText) {
                ucText.textContent = (unitCellParams && unitCellParams.a > 5.0) 
                    ? `(${unitCellParams.a.toFixed(1)}, ${unitCellParams.b.toFixed(1)}, ${unitCellParams.c.toFixed(1)} Å)`
                    : '';
            }

            if (!viewer) return;
            const allAtoms = viewer.selectedAtoms({}) || [];
            if (!allAtoms.length) return;

            const METAL_SYMBOLS = new Set(['ZN','MG','CA','FE','MN','CU','NI','CO','CD','HG','NA','K','PB','AU','PT','SR','BA','AL','TI','V','CR']);
            const STANDARD_AAS = new Set(['ALA','ARG','ASN','ASP','CYS','GLN','GLU','GLY','HIS','ILE','LEU','LYS','MET','PHE','PRO','SER','THR','TRP','TYR','VAL']);
            const NON_STANDARD_AAS = new Set(['MSE','SEP','TPO','PTR','CSO','CME','PCA','HYP','KCX','MLY','LLP','SEC','PYL','CAS','FME']);

            const metalsMap = new Map();
            const ligandsMap = new Map();
            const nonstdMap = new Map();

            allAtoms.forEach(a => {
                const elem = String(a.elem || '').trim().toUpperCase();
                const resn = String(a.resn || '').trim().toUpperCase();
                const chain = String(a.chain || 'A').trim();
                const resi = a.resi;
                const key = `${chain}:${resi}:${resn}`;

                if (WATER_RESNAMES.includes(resn)) return;

                if (METAL_SYMBOLS.has(elem) || METAL_SYMBOLS.has(resn)) {
                    if (!metalsMap.has(key)) metalsMap.set(key, { chain, resi, resn, elem: elem || resn });
                } else if (NON_STANDARD_AAS.has(resn)) {
                    if (!nonstdMap.has(key)) nonstdMap.set(key, { chain, resi, resn });
                } else if (a.hetflag && !STANDARD_AAS.has(resn)) {
                    if (!ligandsMap.has(key)) ligandsMap.set(key, { chain, resi, resn });
                }
            });

            // Populate Metals
            if (crystalSelMetals) {
                crystalSelMetals.innerHTML = `<option value="">${escapeHtml(t('ct_metals'))} (${metalsMap.size})</option>`;
                metalsMap.forEach((m, key) => {
                    const opt = document.createElement('option');
                    opt.value = key;
                    opt.textContent = `[${m.resn}] ${m.chain}:${m.resi}`;
                    crystalSelMetals.appendChild(opt);
                });
            }

            // Populate Ligands
            if (crystalSelLigands) {
                crystalSelLigands.innerHTML = `<option value="">${escapeHtml(t('ct_ligands'))} (${ligandsMap.size})</option>`;
                ligandsMap.forEach((l, key) => {
                    const opt = document.createElement('option');
                    opt.value = key;
                    opt.textContent = `[${l.resn}] ${l.chain}:${l.resi}`;
                    crystalSelLigands.appendChild(opt);
                });
            }

            // Populate Non-standard
            if (crystalSelNonstd) {
                crystalSelNonstd.innerHTML = `<option value="">${escapeHtml(t('ct_nonstd'))} (${nonstdMap.size})</option>`;
                nonstdMap.forEach((n, key) => {
                    const opt = document.createElement('option');
                    opt.value = key;
                    opt.textContent = `[${n.resn}] ${n.chain}:${n.resi}`;
                    crystalSelNonstd.appendChild(opt);
                });
            }

            // Populate Pairs
            if (crystalSelPairs) {
                crystalSelPairs.innerHTML = `<option value="">${escapeHtml(t('ct_pairs'))} (${discoveredPairs.length})</option>`;
                discoveredPairs.forEach((p, idx) => {
                    const opt = document.createElement('option');
                    opt.value = String(idx);
                    const rn1 = p.resn1 || (p.res1 && p.res1.resn) || 'ASP';
                    const ri1 = p.resi1 || (p.res1 && p.res1.resi) || '';
                    const rn2 = p.resn2 || (p.res2 && p.res2.resn) || 'GLU';
                    const ri2 = p.resi2 || (p.res2 && p.res2.resi) || '';
                    const dist = typeof p.distance === 'number' ? p.distance : (typeof p.dist === 'number' ? p.dist : 2.5);
                    opt.textContent = `P${idx+1}: ${rn1}${ri1}–${rn2}${ri2} (${dist.toFixed(2)}Å)`;
                    crystalSelPairs.appendChild(opt);
                });
            }

            // Populate Sites
            if (crystalSelSites) {
                const sitesCount = discoveredPairs.length + metalsMap.size;
                crystalSelSites.innerHTML = `<option value="">${escapeHtml(t('ct_sites'))} (${sitesCount})</option>`;
                discoveredPairs.forEach((p, idx) => {
                    const opt = document.createElement('option');
                    opt.value = `pair:${idx}`;
                    const rn1 = p.resn1 || (p.res1 && p.res1.resn) || 'ASP';
                    const ri1 = p.resi1 || (p.res1 && p.res1.resi) || '';
                    const rn2 = p.resn2 || (p.res2 && p.res2.resn) || 'GLU';
                    const ri2 = p.resi2 || (p.res2 && p.res2.resi) || '';
                    opt.textContent = `${t('ct_lbhb_site')}: ${rn1}${ri1}-${rn2}${ri2}`;
                    crystalSelSites.appendChild(opt);
                });
                metalsMap.forEach((m, key) => {
                    const opt = document.createElement('option');
                    opt.value = `metal:${key}`;
                    opt.textContent = `${t('ct_metal_site')}: ${m.resn} ${m.chain}:${m.resi}`;
                    crystalSelSites.appendChild(opt);
                });
            }

            // Populate LINKs + SSBONDs (mmCIF _struct_conn / PDB SSBOND & LINK)
            discoveredLinks = parseLinksAndDisulfides(currentEnsembleRawText || currentModelData || '', allAtoms, WATER_RESNAMES);
            if (crystalSelLinks) {
                crystalSelLinks.innerHTML = `<option value="">${escapeHtml(t('ct_links'))} (${discoveredLinks.length})</option>`;
                discoveredLinks.forEach((lnk, idx) => {
                    const opt = document.createElement('option');
                    opt.value = String(idx);
                    opt.textContent = lnk.label;
                    crystalSelLinks.appendChild(opt);
                });
            }

            updateBlobsSelectUI();
        };

        // Ensure topbar populates immediately even if structure loaded synchronously from embedded cache before this assignment
        if (currentModelData && typeof window.populateCrystallographicTopbar === 'function') {
            try { window.populateCrystallographicTopbar(); } catch (_) {}
        }

        function clearBlobMarkerShapes() {
            if (!viewer || !blobMarkerShapes.length) {
                blobMarkerShapes = [];
                return;
            }
            for (const s of blobMarkerShapes) {
                try { viewer.removeShape(s); } catch (_) {}
            }
            blobMarkerShapes = [];
        }

        function renderBlobMarkers() {
            clearBlobMarkerShapes();
            if (!viewer || !showBlobMarkers || !discoveredBlobs.length) return;
            const col = blobNegateMode ? '#f0445c' : '#2bd965';
            const r = 0.65;
            for (const b of discoveredBlobs) {
                const { x, y, z } = b.xyz;
                try {
                    const c1 = viewer.addCylinder({ start: { x: x - r, y, z }, end: { x: x + r, y, z }, radius: 0.032, color: col, fromCap: 1, toCap: 1, clickable: false });
                    const c2 = viewer.addCylinder({ start: { x, y: y - r, z }, end: { x, y: y + r, z }, radius: 0.032, color: col, fromCap: 1, toCap: 1, clickable: false });
                    const c3 = viewer.addCylinder({ start: { x, y, z: z - r }, end: { x, y, z: z + r }, radius: 0.032, color: col, fromCap: 1, toCap: 1, clickable: false });
                    if (c1) blobMarkerShapes.push(c1);
                    if (c2) blobMarkerShapes.push(c2);
                    if (c3) blobMarkerShapes.push(c3);
                } catch (_) {}
            }
        }

        function updateBlobsSelectUI() {
            if (!crystalSelBlobs) return;
            crystalSelBlobs.innerHTML = '';
            const hdr = document.createElement('option');
            hdr.value = '';
            hdr.textContent = discoveredBlobs.length
                ? `${t('ct_blobs')} (${discoveredBlobs.length})`
                : (activeDensityVolDataFoFc ? `${t('ct_blobs')} (0)` : t('ct_blobs'));
            crystalSelBlobs.appendChild(hdr);
            crystalSelBlobs.classList.toggle('active-blobs', discoveredBlobs.length > 0 && showBlobMarkers);

            const actFind = document.createElement('option');
            actFind.value = 'scan-pos';
            actFind.textContent = activeDensityVolDataFoFc ? t('ct_scan_pos_peaks') : t('ct_load_fofc_blobs');
            crystalSelBlobs.appendChild(actFind);

            const actNeg = document.createElement('option');
            actNeg.value = 'scan-neg';
            actNeg.textContent = t('ct_scan_neg_peaks');
            crystalSelBlobs.appendChild(actNeg);

            if (discoveredBlobs.length) {
                const actTog = document.createElement('option');
                actTog.value = 'toggle-markers';
                actTog.textContent = showBlobMarkers ? t('ct_hide_crosshairs') : t('ct_show_crosshairs');
                crystalSelBlobs.appendChild(actTog);

                for (let i = 0; i < discoveredBlobs.length; i++) {
                    const b = discoveredBlobs[i];
                    const opt = document.createElement('option');
                    opt.value = `blob:${i}`;
                    opt.textContent = b.label;
                    crystalSelBlobs.appendChild(opt);
                }
            }
        }

        async function scanAndPopulateBlobs(negate = false, showFeedback = true) {
            if (!viewer) return;
            if (!activeDensityVolDataFoFc) {
                if (!showFeedback) {
                    updateBlobsSelectUI();
                    return;
                }
                await ensureFoFcMapLoaded();
                if (!activeDensityVolDataFoFc) return;
            }
            blobNegateMode = Boolean(negate);
            const rmsDiff = computeMapRMS(activeDensityVolDataFoFc, activeDensityBufferFoFc);
            const allAtoms = viewer.selectedAtoms({}) || [];
            discoveredBlobs = findUnmodelledBlobs(activeDensityVolDataFoFc, rmsDiff, allAtoms, {
                negate: blobNegateMode,
                sigmaCutoff: 3.5,
                minAtomClearanceA: 1.45,
                waterResnames: WATER_RESNAMES
            });
            showBlobMarkers = showFeedback ? (discoveredBlobs.length > 0) : showBlobMarkers;
            updateBlobsSelectUI();
            if (showBlobMarkers && discoveredBlobs.length > 0) {
                renderBlobMarkers();
            }
            if (showFeedback) {
                if (!isFoFcPosActive && !blobNegateMode) {
                    toggleFoFcPosDifferenceMap(true);
                } else if (!isFoFcNegActive && blobNegateMode) {
                    toggleFoFcNegDifferenceMap(true);
                } else {
                    viewer.render();
                }
            }
            if (showFeedback) {
                if (discoveredBlobs.length) {
                    const top = discoveredBlobs[0];
                    focusOnBlobHit(0);
                    showToast(`Found ${discoveredBlobs.length} unmodelled ${blobNegateMode ? '-Fo-Fc' : '+Fo-Fc'} blobs (top: ${top.label})`, 'success');
                } else {
                    clearBlobMarkerShapes();
                    viewer.render();
                    showToast(`No unmodelled ${blobNegateMode ? '-Fo-Fc' : '+Fo-Fc'} peaks found above 3.5σ.`, 'info');
                }
            }
        }

        _scanBlobsHookFn = () => {
            try { scanAndPopulateBlobs(blobNegateMode, false); } catch (_) {}
        };

        function focusOnBlobHit(idx) {
            const b = discoveredBlobs[idx];
            if (!b || !viewer) return;
            showBlobMarkers = true;
            updateBlobsSelectUI();
            const { x, y, z } = b.xyz;
            currentFocusTarget = { type: 'atom', atom: { x, y, z, resn: 'BLOB', resi: idx + 1, chain: '', atom: b.label } };
            const camZ = viewer.CAMERA_Z || 150;
            const curRotZ = (viewer.rotationGroup && viewer.rotationGroup.position) ? Number(viewer.rotationGroup.position.z || 0) : 120;
            const curEyeDist = Math.max(1, camZ - curRotZ);
            const targetRotZ = (curEyeDist > 34 || curEyeDist < 9) ? (camZ - 24.0) : null;
            try {
                updateDensityFocusUI(`Blob ${b.label}`);
                applyDepthCueingAndContrast();
                renderBlobMarkers();
                setRotationPivot(x, y, z, `Blob ${b.label}`, true, true, targetRotZ, () => {
                    if (is2FoFcActive || isFoFcPosActive || isFoFcNegActive) {
                        renderActiveDensitySurfaces();
                        renderBlobMarkers();
                        if (viewer) viewer.render();
                    }
                });
            } catch (_) {}
            showToast(`Centered on unmodelled density peak ${b.label}`, 'info');
        }

        // Unified High-Contrast Focus Navigator for Residues, Ligands, and Metal Sites
        // Delegates to autoSelectAndFocusAtom() — single atom is auto-"clicked", pivot locked
        function focusOnResidueOrLigand(chain, resi, resn = '') {
            if (!viewer) return;
            const resiNum = parseInt(resi, 10);
            const chainStr = String(chain || 'A').trim();
            const resnStr = String(resn || '').trim().toUpperCase();

            let atoms = findAtomsForResidue(chainStr, resiNum);
            if (resnStr && atoms.length) {
                const matchResn = atoms.filter(a => String(a.resn || '').trim().toUpperCase() === resnStr);
                if (matchResn.length) atoms = matchResn;
            }

            if (!atoms.length && resnStr) {
                const all = viewer.selectedAtoms({}) || [];
                const matchByResn = all.filter(a => String(a.resn || '').trim().toUpperCase() === resnStr);
                if (matchByResn.length) {
                    atoms = matchByResn;
                    if (chainStr) {
                        const byChain = atoms.filter(a => String(a.chain || '').trim().toUpperCase() === chainStr.toUpperCase());
                        if (byChain.length) atoms = byChain;
                    }
                }
            }

            if (atoms.length) {
                const labelName = resnStr || (atoms[0] && atoms[0].resn) || 'RES';
                const label = `[${labelName}] ${chainStr}:${resiNum || (atoms[0] && atoms[0].resi)}`;
                // For metals / ligands: singleAtom is atoms[0]
                // For standard amino acids: singleAtom is CA
                const isMetalOrLig = (atoms.length <= 1) || (atoms[0] && atoms[0].hetflag);
                const caAtom = atoms.find(a => String(a.atom || '').toUpperCase() === 'CA') || atoms[0];
                const clickAtom = isMetalOrLig ? atoms[0] : caAtom;
                autoSelectAndFocusAtom(atoms, label, clickAtom, true);
            } else {
                viewer.zoomTo({ chain: chainStr, resi: [resiNum, String(resiNum)] }, 0);
                viewer.render();
            }
        }

        // Wire topbar selection events with high-contrast focus
        if (crystalSelMetals) {
            crystalSelMetals.addEventListener('change', (e) => {
                const val = e.target.value;
                if (!val || !viewer || !currentModelData) return;
                const [chain, resi, resn] = val.split(':');
                focusOnResidueOrLigand(chain, resi, resn);
            });
        }
        if (crystalSelLigands) {
            crystalSelLigands.addEventListener('change', (e) => {
                const val = e.target.value;
                if (!val || !viewer || !currentModelData) return;
                const [chain, resi, resn] = val.split(':');
                focusOnResidueOrLigand(chain, resi, resn);
            });
        }
        if (crystalSelNonstd) {
            crystalSelNonstd.addEventListener('change', (e) => {
                const val = e.target.value;
                if (!val || !viewer || !currentModelData) return;
                const [chain, resi, resn] = val.split(':');
                focusOnResidueOrLigand(chain, resi, resn);
            });
        }
        if (crystalSelPairs) {
            crystalSelPairs.addEventListener('change', (e) => {
                if (!currentModelData) return;
                const idx = parseInt(e.target.value, 10);
                if (!isNaN(idx) && discoveredPairs[idx]) {
                    selectPair(idx);
                }
            });
        }
        if (crystalSelSites) {
            crystalSelSites.addEventListener('change', (e) => {
                const val = e.target.value;
                if (!val || !viewer || !currentModelData) return;
                if (val.startsWith('pair:')) {
                    const idx = parseInt(val.split(':')[1], 10);
                    if (!isNaN(idx) && discoveredPairs[idx]) selectPair(idx);
                } else if (val.startsWith('metal:')) {
                    const parts = val.split(':');
                    const chain = parts[1];
                    const resi = parseInt(parts[2], 10);
                    const resn = parts[3] || 'Metal';
                    focusOnResidueOrLigand(chain, resi, resn);
                }
            });
        }
        if (crystalSelLinks) {
            crystalSelLinks.addEventListener('change', (e) => {
                const val = e.target.value;
                if (val === '' || !viewer || !currentModelData) return;
                const idx = parseInt(val, 10);
                const lnk = discoveredLinks[idx];
                if (!lnk || !lnk.anchor) return;
                const anchor = lnk.anchor;
                const mid = lnk.mid || anchor;
                const pseudoAtom = { ...anchor, x: mid.x, y: mid.y, z: mid.z };
                autoSelectAndFocusAtom([pseudoAtom], lnk.label, anchor, true);
                showToast(lnk.label, 'info');
            });
        }
        if (crystalSelBlobs) {
            crystalSelBlobs.addEventListener('change', async (e) => {
                const val = e.target.value;
                if (!val || !viewer || !currentModelData) return;
                if (val === 'scan-pos') {
                    await scanAndPopulateBlobs(false, true);
                } else if (val === 'scan-neg') {
                    await scanAndPopulateBlobs(true, true);
                } else if (val === 'toggle-markers') {
                    showBlobMarkers = !showBlobMarkers;
                    if (showBlobMarkers) renderBlobMarkers();
                    else clearBlobMarkerShapes();
                    updateBlobsSelectUI();
                    viewer.render();
                } else if (val.startsWith('blob:')) {
                    const idx = parseInt(val.split(':')[1], 10);
                    focusOnBlobHit(idx);
                }
            });
        }

        // Global Keyboard Shortcuts unified into the single Master Keyboard Navigation Engine below (zero duplicate firing).

        // ─── Refinement Suite — Single "Launch Suite" Button ─────────────────

        // Consolidated sidebar Launch button → always opens modal at current suite
        const btnOpenRefine = document.getElementById('btn-open-refine-modal');
        const btnDownloadRestraints = document.getElementById('btn-download-restraints');
        const btnCopyRestraints = document.getElementById('btn-copy-restraints');

        if (btnOpenRefine) {
            btnOpenRefine.addEventListener('click', () => openRefineModal(getRestraintsMod().getModalRefineSuite() || 'xray'));
        }
        if (btnDownloadRestraints) {
            btnDownloadRestraints.addEventListener('click', () => downloadRefinementFile(getRestraintsMod().getModalRefineSuite() || 'xray'));
        }
        if (btnCopyRestraints) {
            btnCopyRestraints.addEventListener('click', () => {
                const block = document.getElementById('studio-refinement-block');
                if (block) {
                    navigator.clipboard.writeText(block.textContent);
                    const suiteName = (getRestraintsMod().getModalRefineSuite() === 'xray' ? 'Carbox X-Ray' : (getRestraintsMod().getModalRefineSuite() === 'cryoem' ? 'Carbox Cryo-EM' : 'Carbox Restraints'));
                    showToast(`Copied ${suiteName} script & restraints to clipboard!`, 'success');
                }
            });
        }

        // Helper: sync sidebar badge indicators to active modal suite
        function syncRefineBadges(suite) {
            ['xray', 'cryoem', 'pipeline'].forEach(s => {
                const badge = document.getElementById(`badge-suite-${s}`);
                if (badge) badge.classList.toggle('active', s === suite);
            });
            // Also update the sidebar pre-block to show the correct suite script
            const block = document.getElementById('studio-refinement-block');
            if (block) {
                const p = discoveredPairs[activePairIdx] || null;
                if (suite === 'xray') {
                    block.textContent = generateXrayRestraintContent(p);
                } else if (suite === 'cryoem') {
                    block.textContent = generateCryoemRestraintContent(p);
                } else if (suite === 'pipeline') {
                    block.textContent = generateCcp4Content(p);
                }
            }
        }
        // Initialize badges on load (default = xray)
        syncRefineBadges(getRestraintsMod().getModalRefineSuite() || 'xray');

        // Expose globally so modal tab switching can sync badges
        window._syncRefineBadges = syncRefineBadges;

        // Modal Refinement Suite Controls
        const btnCloseRefine = document.getElementById('btn-close-refine-modal');
        const modalRefine = document.getElementById('modal-refinement-suite');
        const btnModalCopy = document.getElementById('btn-modal-copy-script');
        const btnModalDownload = document.getElementById('btn-modal-download-script');
        const btnModalApply3d = document.getElementById('btn-modal-apply-3d');

        if (btnCloseRefine) btnCloseRefine.addEventListener('click', closeRefineModal);
        if (btnModalApply3d) {
            btnModalApply3d.addEventListener('click', () => {
                closeRefineModal();
                const activeP = discoveredPairs && discoveredPairs[activePairIdx];
                if (activeP) {
                    renderProtonationModel(currentProtonState === 'none' ? 'lbhb' : currentProtonState);
                    zoomToCarboxylPair(activeP, 450);
                    showToast(`Focused 3D Restraint Site: ${activeP.resn1}${activeP.resi1} ··· ${activeP.resn2}${activeP.resi2} (${activeP.distance.toFixed(3)} Å)`, 'success');
                } else if (viewer) {
                    viewer.zoomTo({}, 450);
                    viewer.render();
                    showToast('Focused 3D viewport on active macromolecule.', 'info');
                }
            });
        }
        if (modalRefine) {
            modalRefine.addEventListener('click', (e) => {
                if (e.target === modalRefine) closeRefineModal();
            });
        }

        document.querySelectorAll('#modal-suite-tabs .modal-tab').forEach(tab => {
            tab.addEventListener('click', () => {
                document.querySelectorAll('#modal-suite-tabs .modal-tab').forEach(t => t.classList.remove('active'));
                tab.classList.add('active');
                getRestraintsMod().setModalRefineSuite(tab.dataset.suite);
                updateModalRefinePreview();
                // Sync sidebar badges & preview block
                if (typeof window._syncRefineBadges === 'function') {
                    window._syncRefineBadges(getRestraintsMod().getModalRefineSuite());
                }
            });
        });

        if (btnModalCopy) {
            btnModalCopy.addEventListener('click', () => {
                const code = document.getElementById('modal-refine-code-block');
                if (code) {
                    navigator.clipboard.writeText(code.textContent);
                    showToast(`Copied ${getRestraintsMod().getModalRefineSuite().toUpperCase()} configuration to clipboard!`, 'success');
                }
            });
        }

        if (btnModalDownload) {
            btnModalDownload.addEventListener('click', () => downloadRefinementFile(getRestraintsMod().getModalRefineSuite()));
        }

        ['refine-input-dist', 'refine-input-sigma', 'refine-select-hydr', 'refine-select-monomer'].forEach(id => {
            const el = document.getElementById(id);
            if (el) {
                el.addEventListener('input', updateModalRefinePreview);
                el.addEventListener('change', updateModalRefinePreview);
            }
        });

        // Snapshot PNG
        const btnSnap = document.getElementById('btn-studio-snapshot');
        if (btnSnap) {
            btnSnap.addEventListener('click', () => {
                if (viewer) {
                    const uri = viewer.pngURI();
                    const a = document.createElement('a');
                    a.href = uri;
                    a.download = `carboxmol_${currentPdbId.toLowerCase()}_snapshot.png`;
                    a.click();
                    showToast(`Saved 4K snapshot: carboxmol_${currentPdbId.toLowerCase()}_snapshot.png`, 'success');
                }
            });
        }

        // ─── Enterprise "Go to Atom" Event Handlers ─────────────────────────
        const btnOpenGoto = document.getElementById('btn-studio-goto-atom');
        const btnCloseGoto = document.getElementById('btn-close-goto-atom');
        const gotoChainSelect = document.getElementById('goto-chain-select');
        const gotoResSearch = document.getElementById('goto-res-search');
        const btnGotoExecute = document.getElementById('btn-goto-execute');
        const btnGotoIsolate = document.getElementById('btn-goto-isolate');
        const gotoModalOverlay = document.getElementById('modal-goto-atom');

        if (btnOpenGoto) btnOpenGoto.addEventListener('click', openGotoAtomModal);
        if (btnCloseGoto) btnCloseGoto.addEventListener('click', closeGotoAtomModal);
        if (gotoModalOverlay) {
            gotoModalOverlay.addEventListener('click', (e) => {
                if (e.target === gotoModalOverlay) closeGotoAtomModal();
            });
        }

        if (gotoChainSelect) {
            gotoChainSelect.addEventListener('change', () => {
                populateGotoResidueList(gotoChainSelect.value, gotoResSearch ? gotoResSearch.value : '');
            });
        }

        const gotoAtomSelect = document.getElementById('goto-atom-select');
        if (gotoAtomSelect) {
            gotoAtomSelect.addEventListener('change', () => {
                if (selectedGotoResidue) {
                    updateGotoPreview(selectedGotoResidue);
                    const r = selectedGotoResidue;
                    const atomType = gotoAtomSelect.value;
                    const atoms = findAtomsForResidue(r.chain, r.resi);
                    let targetAtoms = atoms;
                    let chosenAtom = null;
                    if (atomType !== 'ALL' && atoms.length) {
                        targetAtoms = atoms.filter(a => {
                            const aname = String(a.atom || a.name || '').toUpperCase();
                            if (atomType === 'CA') return aname === 'CA';
                            if (atomType === 'CARBOXYL') return ['OD1', 'OD2', 'OE1', 'OE2'].includes(aname);
                            if (atomType === 'N') return aname === 'N';
                            if (atomType === 'O') return aname === 'O';
                            if (atomType === 'CB') return aname === 'CB';
                            return true;
                        });
                        if (!targetAtoms.length) targetAtoms = atoms;
                        else chosenAtom = targetAtoms[0];
                    }
                    const anameStr = (chosenAtom && (chosenAtom.atom || chosenAtom.name)) ? `:${chosenAtom.atom || chosenAtom.name}` : '';
                    autoSelectAndFocusAtom(targetAtoms.length ? targetAtoms : atoms, `${r.resn} ${r.chain}:${r.resi}${anameStr}`, chosenAtom, true);
                }
            });
        }

        if (gotoResSearch) {
            gotoResSearch.addEventListener('input', () => {
                const chain = gotoChainSelect ? gotoChainSelect.value : activeChain;
                populateGotoResidueList(chain, gotoResSearch.value);
            });
            gotoResSearch.addEventListener('keydown', (e) => {
                if (e.key === 'Enter') {
                    executeGotoNavigation(false);
                }
            });
        }

        if (btnGotoExecute) btnGotoExecute.addEventListener('click', () => executeGotoNavigation(false));
        if (btnGotoIsolate) btnGotoIsolate.addEventListener('click', () => executeGotoNavigation(true));

        // ─── Full-Screen Dock Toggles & Keyboard Shortcuts ─────────────────────────

        function updateDockButtonStates() {
            const grid = document.getElementById('studio-main-grid') || document.querySelector('.studio-main');
            const btnLeft = document.getElementById('btn-top-toggle-left');
            const btnRight = document.getElementById('btn-top-toggle-right');
            const btnSplit = document.getElementById('btn-top-toggle-split');
            if (!grid) return;

            const isLeftOpen = !grid.classList.contains('collapsed-left');
            const isRightOpen = !grid.classList.contains('collapsed-right');
            const isBothOpen = isLeftOpen && isRightOpen;

            if (btnLeft) {
                btnLeft.classList.toggle('active', isLeftOpen);
                btnLeft.setAttribute('aria-pressed', isLeftOpen ? 'true' : 'false');
            }
            if (btnRight) {
                btnRight.classList.toggle('active', isRightOpen);
                btnRight.setAttribute('aria-pressed', isRightOpen ? 'true' : 'false');
            }
            if (btnSplit) {
                btnSplit.classList.toggle('active', isBothOpen);
                btnSplit.setAttribute('aria-pressed', isBothOpen ? 'true' : 'false');
                const titleStr = isBothOpen
                    ? (currentLanguage === 'az' ? 'Hər iki paneli bağla (Genişləndirilmiş 3D)' : (currentLanguage === 'he' ? 'סגור את שני הפאנלים' : 'Close Both Panels (Expanded 3D)'))
                    : (currentLanguage === 'az' ? 'Hər iki paneli aç (İkili iş sahəsi)' : (currentLanguage === 'he' ? 'פתח את שני הפאנלים' : 'Open Both Panels (Dual Workstation)'));
                btnSplit.setAttribute('title', titleStr);
            }
        }

        function toggleSplitWorkstation(forceState = null) {
            const grid = document.getElementById('studio-main-grid') || document.querySelector('.studio-main');
            if (!grid) return;

            const isLeftOpen = !grid.classList.contains('collapsed-left');
            const isRightOpen = !grid.classList.contains('collapsed-right');
            const isCurrentlyBothOpen = isLeftOpen && isRightOpen;

            // shouldOpenBoth: if forceState is given, use it; otherwise toggle: if currently both open -> false (close both); else -> true (open both)
            const shouldOpenBoth = forceState !== null ? forceState : !isCurrentlyBothOpen;

            if (document.body.classList.contains('zen-mode')) {
                document.body.classList.remove('zen-mode');
            }

            if (shouldOpenBoth) {
                // Real operation: Open BOTH sidebars
                grid.classList.remove('collapsed-left');
                grid.classList.remove('collapsed-right');
                const iconL = document.getElementById('icon-toggle-left');
                const iconR = document.getElementById('icon-toggle-right');
                if (iconL) iconL.className = 'fa-solid fa-chevron-left';
                if (iconR) iconR.className = 'fa-solid fa-chevron-right';
                const btnF = document.getElementById('btn-studio-fullscreen');
                if (btnF) btnF.classList.remove('active');
            } else {
                // Real operation: Close BOTH sidebars
                grid.classList.add('collapsed-left');
                grid.classList.add('collapsed-right');
                const iconL = document.getElementById('icon-toggle-left');
                const iconR = document.getElementById('icon-toggle-right');
                if (iconL) iconL.className = 'fa-solid fa-chevron-right';
                if (iconR) iconR.className = 'fa-solid fa-chevron-left';
            }

            updateDockButtonStates();

            // Resize the 3D viewport canvas
            setTimeout(() => {
                if (viewer) {
                    viewer.resize();
                    viewer.render();
                }
            }, 320);

            const msg = shouldOpenBoth
                ? (currentLanguage === 'az' ? 'Hər iki panel açıldı (İkili iş sahəsi)' : (currentLanguage === 'he' ? 'שני הפאנלים נפתחו (סביבת עבודה כפולה)' : 'Both panels opened (Dual workstation)'))
                : (currentLanguage === 'az' ? 'Hər iki panel bağlandı (Genişləndirilmiş 3D)' : (currentLanguage === 'he' ? 'שני הפאנלים נסגרו (תצוגת 3D מורחבת)' : 'Both panels closed (Expanded 3D view)'));
            showToast(msg, 'info');
        }

        window.toggleSplitWorkstation = toggleSplitWorkstation;
        window.toggleDualPanels = toggleSplitWorkstation;

        function toggleLeftSidebar(forceState = null) {
            const grid = document.getElementById('studio-main-grid') || document.querySelector('.studio-main');
            if (!grid) return;

            const isCollapsed = forceState !== null ? !forceState : !grid.classList.contains('collapsed-left');
            grid.classList.toggle('collapsed-left', isCollapsed);

            const isMobile = window.innerWidth <= 1024;
            const backdrop = document.getElementById('studio-drawer-backdrop');

            if (!isCollapsed && isMobile) {
                grid.classList.add('collapsed-right');
                if (backdrop) backdrop.classList.add('active');
            } else if (isCollapsed && isMobile) {
                if (grid.classList.contains('collapsed-right') && backdrop) {
                    backdrop.classList.remove('active');
                }
            }

            const icon = document.getElementById('icon-toggle-left');
            if (icon) icon.className = isCollapsed ? 'fa-solid fa-chevron-right' : 'fa-solid fa-chevron-left';
            updateDockButtonStates();
            setTimeout(() => { if (viewer) { viewer.resize(); viewer.render(); } }, 320);
        }

        function toggleRightSidebar(forceState = null) {
            const grid = document.getElementById('studio-main-grid') || document.querySelector('.studio-main');
            if (!grid) return;

            const isCollapsed = forceState !== null ? !forceState : !grid.classList.contains('collapsed-right');
            grid.classList.toggle('collapsed-right', isCollapsed);

            const isMobile = window.innerWidth <= 1024;
            const backdrop = document.getElementById('studio-drawer-backdrop');

            if (!isCollapsed && isMobile) {
                grid.classList.add('collapsed-left');
                if (backdrop) backdrop.classList.add('active');
            } else if (isCollapsed && isMobile) {
                if (grid.classList.contains('collapsed-left') && backdrop) {
                    backdrop.classList.remove('active');
                }
            }

            const icon = document.getElementById('icon-toggle-right');
            if (icon) icon.className = isCollapsed ? 'fa-solid fa-chevron-left' : 'fa-solid fa-chevron-right';
            updateDockButtonStates();
            setTimeout(() => { if (viewer) { viewer.resize(); viewer.render(); } }, 320);
        }

        function toggleSequenceRibbon(forceState = null) {
            const isCollapsed = forceState !== null ? !forceState : !document.body.classList.contains('collapsed-seq');
            document.body.classList.toggle('collapsed-seq', isCollapsed);
            setTimeout(() => { if (viewer) { viewer.resize(); viewer.render(); } }, 320);
        }

        function toggleZenFullscreen(forceState = null) {
            const grid = document.getElementById('studio-main-grid') || document.querySelector('.studio-main');

            // Determine current state: are bars hidden?
            const isCurrentlyHidden = document.body.classList.contains('zen-mode') ||
                (grid && grid.classList.contains('collapsed-left') && grid.classList.contains('collapsed-right'));

            // shouldHide: true = hide all 3 bars (full 3D view), false = show/restore all 3 bars
            const shouldHide = forceState !== null ? forceState : !isCurrentlyHidden;

            const iconL = document.getElementById('icon-toggle-left');
            const iconR = document.getElementById('icon-toggle-right');
            const btnFull = document.getElementById('btn-studio-fullscreen');
            const btnTopZen = document.getElementById('btn-topbar-zen');

            if (shouldHide) {
                // HIDE Left, Right & Top bars
                document.body.classList.add('zen-mode');
                if (grid) {
                    grid.classList.add('collapsed-left');
                    grid.classList.add('collapsed-right');
                }
                if (iconL) iconL.className = 'fa-solid fa-chevron-right';
                if (iconR) iconR.className = 'fa-solid fa-chevron-left';
                if (btnFull) {
                    btnFull.classList.add('active');
                    btnFull.title = 'Panelləri Göstər / Show Bars (F)';
                }
                if (btnTopZen) btnTopZen.classList.add('active');
                const zenOnMsg = currentLanguage === 'az'
                    ? 'Tam 3D Görünüş: Panellər gizlədildi (Bərpa üçün F basın)'
                    : (currentLanguage === 'he' ? 'מצב תלת-ממד מלא: הלוחות הוסתרו (לחץ F לשחזור)' : 'Full 3D Zen Mode: Panels hidden (Press F to restore)');
                showToast(zenOnMsg, 'info');
            } else {
                // RESTORE Left, Right & Top bars
                document.body.classList.remove('zen-mode');
                if (grid) {
                    grid.classList.remove('collapsed-left');
                    grid.classList.remove('collapsed-right');
                }
                if (iconL) iconL.className = 'fa-solid fa-chevron-left';
                if (iconR) iconR.className = 'fa-solid fa-chevron-right';
                if (btnFull) {
                    btnFull.classList.remove('active');
                    btnFull.title = currentLanguage === 'az' ? 'Tam 3D Görünüş (F)' : (currentLanguage === 'he' ? 'תצוגת תלת-ממד מלאה (F)' : 'Toggle Full 3D View (F)');
                }
                if (btnTopZen) btnTopZen.classList.remove('active');
                const zenOffMsg = currentLanguage === 'az'
                    ? 'Normal Görünüş: Panellər bərpa edildi'
                    : (currentLanguage === 'he' ? 'תצוגה רגילה: הלוחות שוחזרו' : 'Normal View: Sidebars restored');
                showToast(zenOffMsg, 'info');
            }

            updateDockButtonStates();

            // Smoothly resize 3D viewer to fit new dimensions
            setTimeout(() => {
                if (viewer) {
                    viewer.resize();
                    viewer.render();
                }
            }, 80);
            setTimeout(() => {
                if (viewer) {
                    viewer.resize();
                    viewer.render();
                }
            }, 320);
        }

        function showFullView() {
            toggleZenFullscreen();
        }

        function openShortcutsModal() {
            const m = document.getElementById('modal-shortcuts-help');
            if (m) m.style.display = 'flex';
        }

        function closeShortcutsModal() {
            const m = document.getElementById('modal-shortcuts-help');
            if (m) m.style.display = 'none';
        }

        // ─── Modular Controllers Initialized via Live Studio Bridge ───────────
        _downloadHubApi = initDownloadHub(studioBridge);
        _ligandSuiteApi = initLigandPocketSuite(studioBridge);
        _terminalApi = initTerminalAndCxl(studioBridge);

        // Dock toggle buttons
        const btnDockLeft = document.getElementById('btn-toggle-left-dock');
        if (btnDockLeft) btnDockLeft.addEventListener('click', () => toggleLeftSidebar());

        const btnDockRight = document.getElementById('btn-toggle-right-dock');
        if (btnDockRight) btnDockRight.addEventListener('click', () => toggleRightSidebar());

        // ─── Workbench Options & Panels Navigation System ─────────────────────
        async function navigateToWorkbenchOption(targetId) {
            if (!targetId) return;

            const grid = document.getElementById('studio-main-grid') || document.querySelector('.studio-main');

            // 1. Handle layout actions
            if (targetId === 'toggle-left') {
                toggleLeftSidebar();
                return;
            }
            if (targetId === 'toggle-right') {
                toggleRightSidebar();
                return;
            }
            if (targetId === 'open-both' || targetId === 'toggle-split' || targetId === 'toggle-split-dock') {
                toggleSplitWorkstation();
                return;
            }
            if (targetId === 'toggle-fullscreen' || targetId === 'toggle-zen' || targetId === 'action-fullscreen') {
                toggleZenFullscreen();
                return;
            }
            if (targetId === 'action-shortcuts' || targetId === 'action-help') {
                openShortcutsModal();
                return;
            }
            if (targetId === 'action-refine') {
                openRefineModal('xray');
                return;
            }
            if (targetId === 'action-goto') {
                openGotoAtomModal();
                return;
            }
            if (targetId === 'action-snapshot') {
                const btnSnap = document.getElementById('btn-studio-snapshot');
                if (btnSnap) btnSnap.click();
                return;
            }
            if (targetId === 'action-benchmarks') {
                const btnBench = document.getElementById('btn-studio-ref-structures');
                if (btnBench) btnBench.click();
                return;
            }
            if (targetId === 'action-console') {
                _terminalApi?.openCxlModal();
                return;
            }
            if (targetId === 'action-ligands') {
                _ligandSuiteApi?.openLigandModal();
                return;
            }
            if (targetId === 'action-docking') {
                _dockingApi?.openModal();
                return;
            }
            if (targetId === 'action-gromacs') {
                _gromacsApi?.openModal();
                return;
            }
            if (targetId === 'action-sequence') {
                _seqAlignApi?.toggleSequenceStrip();
                return;
            }
            if (targetId === 'action-align') {
                _seqAlignApi?.openAlignModal();
                return;
            }
            if (targetId === 'action-crystallography') {
                _crystallographyApi?.openWorkbench('servalcat');
                return;
            }
            if (targetId === 'action-reset-camera') {
                if (viewer) {
                    viewer.zoomTo({}, 600);
                    viewer.render();
                }
                return;
            }
            if (targetId === 'action-toggle-hud') {
                toggleCootHud();
                return;
            }

            // Restore from zen mode so the panels are visible
            if (document.body.classList.contains('zen-mode')) {
                document.body.classList.remove('zen-mode');
                const btnF = document.getElementById('btn-studio-fullscreen');
                if (btnF) btnF.classList.remove('active');
            }

            // Target element scroll & highlight in left/right panel
            const targetEl = document.getElementById(targetId);
            const inLeft = targetEl ? (targetEl.closest('.studio-sidebar-left') !== null) : false;
            const inRight = targetEl ? (targetEl.closest('.studio-sidebar-right') !== null) : false;

            if (inLeft) {
                toggleLeftSidebar(true);
            } else if (inRight) {
                toggleRightSidebar(true);
            }

            if (targetEl) {
                // Expand parent details accordion if collapsed
                const parentDetails = targetEl.closest('details');
                if (parentDetails) parentDetails.open = true;
                if (targetEl.tagName === 'DETAILS') targetEl.open = true;

                setTimeout(() => {
                    targetEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
                    targetEl.classList.remove('section-highlight-pulse');
                    void targetEl.offsetWidth;
                    targetEl.classList.add('section-highlight-pulse');
                }, 120);
            }

            // If no model data is loaded yet, sidebars are open and target is visible; skip model-dependent calculations
            if (!currentModelData) {
                return;
            }

            // Active scientific execution for each option
            if (targetId === 'studio-section-pairs') {
                if (discoveredPairs && discoveredPairs.length > 0) {
                    const idx = activePairIdx >= 0 ? activePairIdx : 0;
                    selectPair(idx, true);
                    zoomToCarboxylPair(discoveredPairs[idx], 450);
                    showToast(currentLanguage === 'az' ? 'Karboksil cütü seçildi və 3D mərkəzə alındı' : (currentLanguage === 'he' ? 'זוג קרבוקסיל נבחר והוגדל' : 'Carboxyl pair selected and focused in 3D'), 'success');
                }
            } else if (targetId === 'studio-section-style') {
                showToast(currentLanguage === 'az' ? 'Vizual stil və təsvir paneli aktivləşdirildi' : (currentLanguage === 'he' ? 'סגנון ותצוגה הופעלו' : 'Representation & visual style active'), 'info');
            } else if (targetId === 'studio-section-density') {
                toggle2FoFcDensityMap(true);
                showToast(currentLanguage === 'az' ? '2Fo-Fc elektron sıxlıq xəritəsi aktivləşdirildi' : (currentLanguage === 'he' ? 'מפת צפיפות אלקטרונים הופעלה' : '2Fo-Fc electron density map activated'), 'info');
            } else if (targetId === 'studio-geom-telemetry') {
                if (discoveredPairs && discoveredPairs.length > 0) {
                    const pair = discoveredPairs[activePairIdx >= 0 ? activePairIdx : 0];
                    if (pair) updateAutomatedGeometricTelemetry(pair);
                    showToast(currentLanguage === 'az' ? 'Canlı həndəsi göstəricilər hesablandı' : (currentLanguage === 'he' ? 'מדדים גיאומטריים חושבו' : 'Live geometric signatures computed'), 'info');
                }
            } else if (targetId === 'studio-density-validation-section') {
                if (discoveredPairs && discoveredPairs.length > 0) {
                    const pair = discoveredPairs[activePairIdx >= 0 ? activePairIdx : 0];
                    if (pair) updateDensityValidationInspector(pair);
                    showToast(currentLanguage === 'az' ? 'Carbox sıxlıq validasiyası və atom auditi icra edildi' : (currentLanguage === 'he' ? 'בדיקת ולידציית צפיפות הופעלה' : 'Carbox density validation & audit executed'), 'info');
                }
            } else if (targetId === 'studio-refine-section') {
                openRefineModal('xray');
            } else if (targetId === 'studio-atom-audit-section') {
                toggleRightSidebar(true);
                const btnAudit = document.getElementById('btn-audit-atom-carbox');
                if (btnAudit) {
                    btnAudit.click();
                } else if (discoveredPairs && discoveredPairs.length > 0) {
                    const pair = discoveredPairs[activePairIdx >= 0 ? activePairIdx : 0];
                    const atoms = findAtomsForResidue(pair.chain1, pair.resi1);
                    const targetAtom = atoms.find(a => ['OD1','OD2','OE1','OE2'].includes(a.atom)) || atoms[0];
                    if (targetAtom) auditAtomWithCarbox(targetAtom);
                }
            } else if (targetId === 'studio-proton-sim-section' || targetId === 'action-sim') {
                toggleRightSidebar(true);
                const btnSim = document.getElementById('btn-run-proton-sim');
                if (btnSim) btnSim.click();
                showToast(currentLanguage === 'az' ? 'Proton ötürülmə PES simulyasiyası başladıldı' : (currentLanguage === 'he' ? 'סימולציית העברת פרוטון הופעלה' : 'Proton transfer PES simulation started'), 'info');
            } else if (targetId === 'studio-metal-coord-section' || targetId === 'action-metals') {
                toggleRightSidebar(true);
                const btnMetals = document.getElementById('btn-analyze-metals');
                if (btnMetals) btnMetals.click();
                const btnColor = document.getElementById('btn-color-metals-elem');
                if (btnColor) setTimeout(() => btnColor.click(), 250);
                showToast(currentLanguage === 'az' ? 'Metal koordinasiya analizi aparıldı' : (currentLanguage === 'he' ? 'ניתוח קואורדינציית מתכת הופעל' : 'Metal coordination analysis executed'), 'info');
            } else if (targetId === 'studio-section-measurements') {
                toggleRightSidebar(true);
                measureMode = 'dist';
                isMeasurementModeActive = true;
                document.querySelectorAll('.measure-tab').forEach(t => {
                    t.classList.toggle('active', t.dataset.mode === 'dist');
                });
                updateMeasureHint();
                showToast(currentLanguage === 'az' ? 'Məsafə ölçmə rejimi aktivdir: 3D modeldə atomları seçin' : (currentLanguage === 'he' ? 'מצב מדידת מרחק פעיל: לחץ על אטומים' : 'Distance measurement mode active: Pick atoms in 3D viewport'), 'info');
            } else if (targetId === 'studio-section-unitcell') {
                toggleRightSidebar(true);
                const btnUnitCell = document.getElementById('btn-studio-unitcell');
                if (btnUnitCell) btnUnitCell.click();
            } else if (targetId === 'studio-section-microenv') {
                toggleRightSidebar(true);
                if (discoveredPairs && discoveredPairs.length > 0) {
                    updateRefinementDisplay(discoveredPairs[activePairIdx >= 0 ? activePairIdx : 0]);
                }
            } else if (targetId === 'studio-db-registry-section') {
                toggleRightSidebar(true);
                if (currentPdbId) {
                    updateDatabaseRegistry(currentPdbId, (discoveredPairs && discoveredPairs[activePairIdx]) ? discoveredPairs[activePairIdx] : null);
                }
            } else if (targetId === 'studio-section-proton') {
                toggleLeftSidebar(true);
                showToast(currentLanguage === 'az' ? 'Protonlaşma vəziyyətləri paneli aktivləşdirildi' : (currentLanguage === 'he' ? 'חלונית מצבי פרוטונציה הופעלה' : 'Protonation states panel active'), 'info');
            } else if (targetId === 'studio-refine-section') {
                openRefineModal('xray');
            }
        }

        // ─── High-Level Workbench Command & Options Hub Implementation ──────────
        function initWorkbenchHub() {
            const btnTrigger = null;
            const hubDropdown = document.getElementById('workbench-hub-dropdown');
            const backdrop = document.getElementById('hub-dropdown-backdrop');
            const btnClose = null;
            const searchInput = document.getElementById('hub-filter-input');
            const btnClearSearch = document.getElementById('btn-hub-clear-search');
            const items = hubDropdown ? Array.from(hubDropdown.querySelectorAll('.hub-item')) : [];

            // Move hubDropdown directly to document.body so it is never trapped or clipped
            if (hubDropdown && hubDropdown.parentElement !== document.body) {
                document.body.appendChild(hubDropdown);
            }

            let selectedIndex = -1;

            function positionHub() {
                if (!hubDropdown || !btnTrigger) return;
                const rect = btnTrigger.getBoundingClientRect();
                const dropdownWidth = Math.min(290, window.innerWidth - 24);
                let leftPos = rect.left + (rect.width / 2) - (dropdownWidth / 2);
                if (leftPos + dropdownWidth > window.innerWidth - 12) {
                    leftPos = window.innerWidth - dropdownWidth - 12;
                }
                if (leftPos < 12) {
                    leftPos = 12;
                }
                hubDropdown.style.position = 'fixed';
                hubDropdown.style.top = `${rect.bottom + 6}px`;
                hubDropdown.style.left = `${leftPos}px`;
                hubDropdown.style.zIndex = '100000';
            }

            function openHub() {
                if (!hubDropdown) return;
                positionHub();
                hubDropdown.style.display = 'block';
                if (btnTrigger) {
                    btnTrigger.setAttribute('aria-expanded', 'true');
                    btnTrigger.classList.add('active');
                }
                if (searchInput) {
                    searchInput.value = '';
                    filterItems('');
                    setTimeout(() => searchInput.focus(), 50);
                }
            }

            function closeHub() {
                if (!hubDropdown) return;
                hubDropdown.style.display = 'none';
                if (btnTrigger) {
                    btnTrigger.setAttribute('aria-expanded', 'false');
                    btnTrigger.classList.remove('active');
                }
                selectedIndex = -1;
                clearItemHighlight();
            }

            function toggleHub() {
                if (!hubDropdown) return;
                if (hubDropdown.style.display === 'none' || !hubDropdown.style.display) {
                    openHub();
                } else {
                    closeHub();
                }
            }

            function clearItemHighlight() {
                items.forEach(it => it.classList.remove('hub-selected'));
            }

            function highlightItem(visibleItems, index) {
                clearItemHighlight();
                if (index >= 0 && index < visibleItems.length) {
                    visibleItems[index].classList.add('hub-selected');
                    visibleItems[index].scrollIntoView({ block: 'nearest' });
                }
            }

            const HUB_KEYWORDS_MAP = {
                'studio-section-pairs': 'pairs contact lbhb aspartate glutamate asp glu distance threshold 2.55 c-c carboxyl cütü cut cutlukler',
                'studio-section-style': 'style visual representation cartoon sticks lines wireframe cpk ribbon sidechain b-factor clipping color stil uslub vizual',
                'studio-section-density': 'density electron sixliq 2fofc fofc map difference sigma mtz ccp4 contour pdb-redo fourier xerite',
                'studio-geom-telemetry': 'geometry signatures distance angle acceptor dihedral planarity torsion hendese hendesi bucaq mesafeler',
                'studio-density-validation-section': 'density validation auditor rscc carbox real-space fit correlation verdict altliq audit yoxlama carbox',
                'studio-refine-section': 'refinement restraints carbox restraints external cif geometric zeriflesdirme tools aletler modal',
                'action-fullscreen': 'toggle fullscreen zen mode hide panels 3d full f tam ekran panelleri gizlet berpa et canvas view',
                'action-shortcuts': 'shortcuts help keyboard gestures hotkeys guide komek qisayollar h klaviatura telemetriya beledci manual'
            };

            function filterItems(query) {
                const q = (query || '').trim().toLowerCase();
                if (btnClearSearch) {
                    btnClearSearch.style.display = q.length > 0 ? 'inline-flex' : 'none';
                }

                items.forEach(it => {
                    const title = (it.querySelector('.hub-item-title')?.textContent || '').toLowerCase();
                    const action = (it.getAttribute('data-action') || '').toLowerCase();
                    const extraKw = HUB_KEYWORDS_MAP[action] || '';
                    const matches = !q || title.includes(q) || action.includes(q) || extraKw.includes(q);
                    it.style.display = matches ? 'flex' : 'none';
                });

                if (hubDropdown) {
                    hubDropdown.querySelectorAll('.hub-menu-label').forEach(lbl => {
                        let next = lbl.nextElementSibling;
                        let hasVisible = false;
                        while (next && !next.classList.contains('hub-menu-label') && !next.classList.contains('hub-menu-divider')) {
                            if (next.classList.contains('hub-item') && next.style.display !== 'none') {
                                hasVisible = true;
                                break;
                            }
                            next = next.nextElementSibling;
                        }
                        lbl.style.display = hasVisible ? 'block' : 'none';
                    });
                }

                selectedIndex = -1;
                clearItemHighlight();
            }

            // Expose globally for key handlers (O, Esc)
            window.openWorkbenchHub = openHub;
            window.closeWorkbenchHub = closeHub;
            window.toggleWorkbenchHub = toggleHub;

            if (btnTrigger) {
                btnTrigger.addEventListener('click', (e) => {
                    e.stopPropagation();
                    toggleHub();
                });
            }

            if (backdrop) {
                backdrop.addEventListener('click', closeHub);
            }

            if (btnClose) {
                btnClose.addEventListener('click', closeHub);
            }

            // Close when clicking outside of dropdown
            document.addEventListener('click', (e) => {
                if (hubDropdown && hubDropdown.style.display !== 'none') {
                    if (!hubDropdown.contains(e.target) && (!btnTrigger || !btnTrigger.contains(e.target))) {
                        closeHub();
                    }
                }
            });

            window.addEventListener('resize', () => {
                if (hubDropdown && hubDropdown.style.display !== 'none') {
                    positionHub();
                }
            });

            if (searchInput) {
                searchInput.addEventListener('input', (e) => {
                    filterItems(e.target.value);
                });

                searchInput.addEventListener('keydown', (e) => {
                    const visibleItems = items.filter(it => it.style.display !== 'none');
                    if (!visibleItems.length) return;

                    if (e.key === 'ArrowDown') {
                        e.preventDefault();
                        selectedIndex = (selectedIndex + 1) % visibleItems.length;
                        highlightItem(visibleItems, selectedIndex);
                    } else if (e.key === 'ArrowUp') {
                        e.preventDefault();
                        selectedIndex = (selectedIndex - 1 + visibleItems.length) % visibleItems.length;
                        highlightItem(visibleItems, selectedIndex);
                    } else if (e.key === 'Enter') {
                        e.preventDefault();
                        const targetItem = selectedIndex >= 0 ? visibleItems[selectedIndex] : visibleItems[0];
                        if (targetItem) {
                            const act = targetItem.getAttribute('data-action');
                            closeHub();
                            if (act) navigateToWorkbenchOption(act);
                        }
                    } else if (e.key === 'Escape') {
                        e.preventDefault();
                        closeHub();
                    }
                });
            }

            if (btnClearSearch) {
                btnClearSearch.addEventListener('click', () => {
                    if (searchInput) {
                        searchInput.value = '';
                        filterItems('');
                        searchInput.focus();
                    }
                });
            }

            items.forEach(item => {
                item.addEventListener('click', () => {
                    const action = item.getAttribute('data-action');
                    closeHub();
                    if (action) {
                        navigateToWorkbenchOption(action);
                    }
                });
            });
        }

        // Topbar quick option buttons
        const btnTopLeft = document.getElementById('btn-top-toggle-left');
        if (btnTopLeft) btnTopLeft.addEventListener('click', () => toggleLeftSidebar());

        const btnTopRight = document.getElementById('btn-top-toggle-right');
        if (btnTopRight) btnTopRight.addEventListener('click', () => toggleRightSidebar());

        const btnTopSplit = document.getElementById('btn-top-toggle-split');
        if (btnTopSplit) {
            btnTopSplit.addEventListener('click', (e) => {
                e.stopPropagation();
                toggleSplitWorkstation();
            });
        }

        document.querySelectorAll('.opt-panel-btn').forEach(btn => {
            btn.addEventListener('click', () => {
                const target = btn.getAttribute('data-target');
                if (target) {
                    navigateToWorkbenchOption(target);
                }
            });
        });

        // Initialize High-Level Workbench Command & Options Hub
        initWorkbenchHub();

        // Responsive Sidebar Workstation Setup:
        // On desktop displays (> 1024px), keep both sidebars open so users immediately experience
        // the full crystallographic workstation. On mobile/tablets (<= 1024px), collapse into slide drawers.
        const gridEl = document.getElementById('studio-main-grid') || document.querySelector('.studio-main');
        if (gridEl) {
            if (window.innerWidth <= 1024) {
                gridEl.classList.add('collapsed-left', 'collapsed-right');
            } else {
                gridEl.classList.remove('collapsed-left', 'collapsed-right');
            }
        }
        updateDockButtonStates();

        // Keep 3D WebGL canvas & responsive drawers cleanly synchronized across rotation / resize
        let _lastMobileLayout = window.innerWidth <= 1024;
        let _resizeTimer = null;
        const handleResponsiveViewportResize = () => {
            const nowMobile = window.innerWidth <= 1024;
            const g = document.getElementById('studio-main-grid') || document.querySelector('.studio-main');
            const bd = document.getElementById('studio-drawer-backdrop');
            if (g && nowMobile !== _lastMobileLayout) {
                _lastMobileLayout = nowMobile;
                if (nowMobile) {
                    g.classList.add('collapsed-left', 'collapsed-right');
                    if (bd) bd.classList.remove('active');
                } else {
                    g.classList.remove('collapsed-left', 'collapsed-right');
                    if (bd) bd.classList.remove('active');
                }
                updateDockButtonStates();
            }
            clearTimeout(_resizeTimer);
            _resizeTimer = setTimeout(() => {
                if (viewer) {
                    try { viewer.resize(); viewer.render(); } catch (_) {}
                }
            }, 140);
        };
        window.addEventListener('resize', handleResponsiveViewportResize, { passive: true });
        window.addEventListener('orientationchange', handleResponsiveViewportResize, { passive: true });

        // Mobile Drawer Close Buttons & Backdrop Dismissal
        const btnCloseLeft = document.getElementById('btn-close-left-drawer');
        if (btnCloseLeft) {
            btnCloseLeft.addEventListener('click', (e) => {
                e.stopPropagation();
                toggleLeftSidebar(false);
            });
        }

        const btnCloseRight = document.getElementById('btn-close-right-drawer');
        if (btnCloseRight) {
            btnCloseRight.addEventListener('click', (e) => {
                e.stopPropagation();
                toggleRightSidebar(false);
            });
        }

        const drawerBackdrop = document.getElementById('studio-drawer-backdrop');
        if (drawerBackdrop) {
            drawerBackdrop.addEventListener('click', () => {
                toggleLeftSidebar(false);
                toggleRightSidebar(false);
                drawerBackdrop.classList.remove('active');
            });
        }

        // Touch Swipe Gestures for Mobile Drawers
        const sidebarLeft = document.querySelector('.studio-sidebar-left');
        const sidebarRight = document.querySelector('.studio-sidebar-right');

        if (sidebarLeft) {
            let touchStartX = 0;
            sidebarLeft.addEventListener('touchstart', (e) => {
                touchStartX = e.changedTouches[0].screenX;
            }, { passive: true });
            sidebarLeft.addEventListener('touchend', (e) => {
                const touchEndX = e.changedTouches[0].screenX;
                if (touchStartX - touchEndX > 45 && window.innerWidth <= 1024) {
                    toggleLeftSidebar(false);
                }
            }, { passive: true });
        }

        if (sidebarRight) {
            let touchStartX = 0;
            sidebarRight.addEventListener('touchstart', (e) => {
                touchStartX = e.changedTouches[0].screenX;
            }, { passive: true });
            sidebarRight.addEventListener('touchend', (e) => {
                const touchEndX = e.changedTouches[0].screenX;
                if (touchEndX - touchStartX > 45 && window.innerWidth <= 1024) {
                    toggleRightSidebar(false);
                }
            }, { passive: true });
        }

        // Shortcuts modal buttons
        const btnShortcuts = document.getElementById('btn-studio-shortcuts');
        if (btnShortcuts) btnShortcuts.addEventListener('click', openShortcutsModal);

        const btnCloseShortcuts = document.getElementById('btn-close-shortcuts-modal');
        if (btnCloseShortcuts) btnCloseShortcuts.addEventListener('click', closeShortcutsModal);

        const modalShortcuts = document.getElementById('modal-shortcuts-help');
        if (modalShortcuts) {
            modalShortcuts.addEventListener('click', (e) => {
                if (e.target === modalShortcuts) closeShortcutsModal();
            });
        }

        // Fullscreen Toggle
        const btnFull = document.getElementById('btn-studio-fullscreen');
        if (btnFull) {
            btnFull.addEventListener('click', () => {
                toggleZenFullscreen();
            });
        }

        // ─── Electron Density Deck Event Handlers ─────────────────────────────
        const btnSrcPdbRedo = document.getElementById('btn-src-pdb-redo');
        const btnSrcPdbe = document.getElementById('btn-src-pdbe');
        const btnDownloadMtz = document.getElementById('btn-download-mtz');

        function setDensitySource(src) {
            densitySource = src;
            if (btnSrcPdbRedo) btnSrcPdbRedo.classList.toggle('active', src === 'pdb-redo');
            if (btnSrcPdbe) btnSrcPdbe.classList.toggle('active', src === 'pdbe');
            
            // Clear cached density buffers AND VolumeServer bundle so a real fresh fetch occurs from the selected provider
            cachedBcifMapBundle = null;
            inFlightBcifPromise = null;
            activeDensityBuffer2FoFc = null;
            activeDensityBufferFoFc = null;
            activeDensityVolData2FoFc = null;
            activeDensityVolDataFoFc = null;
            
            const badge = document.getElementById('studio-density-badge');
            if (badge) badge.textContent = src === 'pdb-redo' ? 'PDB-REDO' : 'PDBe (EBI)';
            
            showToast(
                src === 'pdb-redo' 
                    ? `Data source: PDB-REDO (https://pdb-redo.eu/) - Re-refined crystallographic models & MTZ reflections.`
                    : `Data source: PDBe (EMBL-EBI) - Standard deposited electron density maps.`,
                'info'
            );

            emitCrystallographicTelemetry('map', `INFO:: [DATA-SOURCE] Switched density provider to ${src === 'pdb-redo' ? 'PDB-REDO (re-refined MTZ/maps)' : 'PDBe / EMBL-EBI (deposited maps)'}`);

            // Re-render if maps are currently active
            if (is2FoFcActive || isFoFcPosActive || isFoFcNegActive) {
                if (is2FoFcActive && isFoFcPosActive && isFoFcNegActive) {
                    toggleTriMapMode(true);
                } else if (is2FoFcActive) {
                    toggle2FoFcDensityMap(true);
                } else if (isFoFcPosActive || isFoFcNegActive) {
                    renderActiveDensitySurfaces();
                }
            }
        }

        if (btnSrcPdbRedo) {
            btnSrcPdbRedo.addEventListener('click', () => setDensitySource('pdb-redo'));
        }
        if (btnSrcPdbe) {
            btnSrcPdbe.addEventListener('click', () => setDensitySource('pdbe'));
        }
        if (btnDownloadMtz) {
            btnDownloadMtz.addEventListener('click', () => {
                const raw = String(currentPdbId || '3X2M').trim().replace(/(_GMX|_SOLV|_PROCESSED|_NEWBOX|_ALIGN).*$/i, '');
                const clean = (raw || '3x2m').toLowerCase();
                const apiBase = getCarboxApiBase();
                const mtzUrl = !hasCarboxApiBackend()
                    ? `https://pdb-redo.eu/db/${clean}/${clean}_final.mtz`
                    : `${apiBase}/api/density/mtz/${clean}`;
                showToast(`Opening PDB-REDO MTZ reflection download for ${clean.toUpperCase()} in a new tab...`, 'info');
                // Use window.open with noopener so cross-origin MTZ never navigates away from the active 3D Studio tab
                const win = window.open(mtzUrl, '_blank', 'noopener,noreferrer');
                if (!win) {
                    const a = document.createElement('a');
                    a.href = mtzUrl;
                    a.target = '_blank';
                    a.rel = 'noopener noreferrer';
                    document.body.appendChild(a);
                    a.click();
                    setTimeout(() => document.body.removeChild(a), 500);
                }
            });
        }

        const btnTriMap = document.getElementById('btn-studio-trimap');
        if (btnTriMap) btnTriMap.addEventListener('click', () => toggleTriMapMode());

        const btn2FoFc = document.getElementById('btn-studio-2fofc');
        if (btn2FoFc) btn2FoFc.addEventListener('click', () => toggle2FoFcDensityMap());

        const btnFoFcPos = document.getElementById('btn-studio-fofc-pos');
        if (btnFoFcPos) btnFoFcPos.addEventListener('click', () => toggleFoFcPosDifferenceMap());

        const btnFoFcNeg = document.getElementById('btn-studio-fofc-neg');
        if (btnFoFcNeg) btnFoFcNeg.addEventListener('click', () => toggleFoFcNegDifferenceMap());

        const btnScopeSphere = document.getElementById('btn-density-scope-sphere');
        const btnScopePocket = document.getElementById('btn-density-scope-pocket');
        const btnScopeResidue = document.getElementById('btn-density-scope-residue');
        const btnScopeAll = document.getElementById('btn-density-scope-all');

        function updateScopeUI(scope) {
            const prevScope = densityScope;
            densityScope = scope;
            if (btnScopeSphere) btnScopeSphere.classList.toggle('active', scope === 'sphere');
            if (btnScopePocket) btnScopePocket.classList.toggle('active', scope === 'pocket');
            if (btnScopeResidue) btnScopeResidue.classList.toggle('active', scope === 'residue');
            if (btnScopeAll) btnScopeAll.classList.toggle('active', scope === 'all');
            updateDensityFocusUI();
            if ((prevScope === 'all') !== (scope === 'all')) {
                // Refresh peripheral atom contrast so sticks stay clearly visible under All Atoms density
                renderProtonationModel(currentProtonState);
            } else {
                renderActiveDensitySurfaces();
            }
            updateDensityStatusText();
            emitCrystallographicTelemetry('contour', `INFO:: [CARVE-SCOPE] density carve scope set to ${scope} (2mFo-DFc=${densityContourSigma.toFixed(2)} σ, ±mFo-DFc=+${densityPosDiffSigma.toFixed(1)}/-${densityNegDiffSigma.toFixed(1)} σ)`);
        }

        if (btnScopeSphere) {
            btnScopeSphere.addEventListener('click', () => {
                updateScopeUI('sphere');
                showToast(`Density Scope: Focus Sphere (${densityMapRadius}Å Radius around Active Atom)`, 'info');
            });
        }
        if (btnScopePocket) {
            btnScopePocket.addEventListener('click', () => {
                updateScopeUI('pocket');
                showToast('Density Scope: Active Pair Pocket (4.5Å)', 'info');
            });
        }
        if (btnScopeResidue) {
            btnScopeResidue.addEventListener('click', () => {
                updateScopeUI('residue');
                showToast('Density Scope: Focused Residue (2.0Å Envelope)', 'info');
            });
        }
        if (btnScopeAll) {
            btnScopeAll.addEventListener('click', () => {
                updateScopeUI('all');
                showToast('Density Scope: All Visible Atoms (Carved 2.0Å 2Fo-Fc / 3.0Å ±Fo-Fc)', 'info');
            });
        }

        // Map Block Radius slider & presets (6–22 Å, Shift+[ / Shift+])
        const sliderMapRadius = document.getElementById('studio-density-radius-range');
        const labelMapRadius = document.getElementById('studio-density-radius-val');
        const radiusPresetBtns = document.querySelectorAll('.density-radius-preset-btn');

        function setDensityMapRadius(val, showFeedback = false) {
            densityMapRadius = Math.max(6.0, Math.min(24.0, Math.round((parseFloat(val) || 15.0) * 2) / 2));
            if (sliderMapRadius) sliderMapRadius.value = String(densityMapRadius);
            if (labelMapRadius) labelMapRadius.textContent = `${densityMapRadius.toFixed(1)} Å`;
            radiusPresetBtns.forEach(b => {
                const bv = parseFloat(b.getAttribute('data-radius'));
                b.classList.toggle('active', Math.abs(bv - densityMapRadius) < 0.25);
            });
            updateDensityFocusUI();
            if (is2FoFcActive || isFoFcPosActive || isFoFcNegActive) {
                renderActiveDensitySurfaces();
            }
            if (showFeedback) {
                showToast(`Map Box Radius: ${densityMapRadius.toFixed(1)} Å`, 'info');
            }
        }
        if (sliderMapRadius) {
            sliderMapRadius.addEventListener('input', (e) => setDensityMapRadius(e.target.value, false));
        }
        radiusPresetBtns.forEach(btn => {
            btn.addEventListener('click', () => setDensityMapRadius(btn.getAttribute('data-radius'), true));
        });

        // 2Fo-Fc Sigma Slider & Presets
        const sliderDensitySigma = document.getElementById('studio-density-sigma-range');
        const labelDensitySigma = document.getElementById('studio-density-sigma-val');
        const badge2FoFcSigma = document.getElementById('badge-2fofc-sigma');
        const densityPresetBtns = document.querySelectorAll('.density-preset-btn');

        function setDensity2FoFcSigma(val) {
            const prev = densityContourSigma;
            densityContourSigma = parseFloat(val) || 1.4;
            if (sliderDensitySigma) sliderDensitySigma.value = densityContourSigma.toString();
            if (labelDensitySigma) labelDensitySigma.textContent = `${densityContourSigma.toFixed(1)} σ`;
            if (badge2FoFcSigma) badge2FoFcSigma.textContent = `${densityContourSigma.toFixed(1)}σ`;
            densityPresetBtns.forEach(b => {
                const bVal = parseFloat(b.getAttribute('data-sigma'));
                b.classList.toggle('active', Math.abs(bVal - densityContourSigma) < 0.05);
            });
            if (is2FoFcActive) renderActiveDensitySurfaces();
            emitContourTelemetry(1, '2mFo-DFc', densityContourSigma, densityContourSigma - prev, false);
        }

        if (sliderDensitySigma) {
            sliderDensitySigma.addEventListener('input', (e) => {
                setDensity2FoFcSigma(e.target.value);
            });
        }
        densityPresetBtns.forEach(btn => {
            btn.addEventListener('click', () => {
                const s = parseFloat(btn.getAttribute('data-sigma'));
                if (!isNaN(s)) setDensity2FoFcSigma(s);
            });
        });

        // +Fo-Fc Positive Difference Sigma Slider & Presets
        const sliderPosSigma = document.getElementById('studio-density-fofc-pos-range');
        const labelPosSigma = document.getElementById('studio-density-fofc-pos-val');
        const badgeDiffPosSigma = document.getElementById('badge-fofc-pos-sigma');
        const posPresetBtns = document.querySelectorAll('.density-pos-preset-btn');

        function setDensityPosDifferenceSigma(val) {
            const prev = densityPosDiffSigma;
            densityPosDiffSigma = parseFloat(val) || 3.0;
            densityDiffSigma = densityPosDiffSigma;
            if (sliderPosSigma) sliderPosSigma.value = densityPosDiffSigma.toString();
            if (labelPosSigma) labelPosSigma.textContent = `+${densityPosDiffSigma.toFixed(1)} σ`;
            if (badgeDiffPosSigma) badgeDiffPosSigma.textContent = `+${densityPosDiffSigma.toFixed(1)}σ`;
            posPresetBtns.forEach(b => {
                const bVal = parseFloat(b.getAttribute('data-sigma'));
                b.classList.toggle('active', Math.abs(bVal - densityPosDiffSigma) < 0.05);
            });
            if (isFoFcPosActive) renderActiveDensitySurfaces();
            emitContourTelemetry(2, '+mFo-DFc', densityPosDiffSigma, densityPosDiffSigma - prev, false);
        }

        if (sliderPosSigma) {
            sliderPosSigma.addEventListener('input', (e) => {
                setDensityPosDifferenceSigma(e.target.value);
            });
        }
        posPresetBtns.forEach(btn => {
            btn.addEventListener('click', () => {
                const s = parseFloat(btn.getAttribute('data-sigma'));
                if (!isNaN(s)) setDensityPosDifferenceSigma(s);
            });
        });

        // -Fo-Fc Negative Difference Sigma Slider & Presets
        const sliderNegSigma = document.getElementById('studio-density-fofc-neg-range');
        const labelNegSigma = document.getElementById('studio-density-fofc-neg-val');
        const badgeDiffNegSigma = document.getElementById('badge-fofc-neg-sigma');
        const negPresetBtns = document.querySelectorAll('.density-neg-preset-btn');

        function setDensityNegDifferenceSigma(val) {
            const prev = densityNegDiffSigma;
            densityNegDiffSigma = parseFloat(val) || 3.0;
            if (sliderNegSigma) sliderNegSigma.value = densityNegDiffSigma.toString();
            if (labelNegSigma) labelNegSigma.textContent = `-${densityNegDiffSigma.toFixed(1)} σ`;
            if (badgeDiffNegSigma) badgeDiffNegSigma.textContent = `-${densityNegDiffSigma.toFixed(1)}σ`;
            negPresetBtns.forEach(b => {
                const bVal = parseFloat(b.getAttribute('data-sigma'));
                b.classList.toggle('active', Math.abs(bVal - densityNegDiffSigma) < 0.05);
            });
            if (isFoFcNegActive) renderActiveDensitySurfaces();
            emitContourTelemetry(2, '-mFo-DFc', -densityNegDiffSigma, -(densityNegDiffSigma - prev), false);
        }

        if (sliderNegSigma) {
            sliderNegSigma.addEventListener('input', (e) => {
                setDensityNegDifferenceSigma(e.target.value);
            });
        }
        negPresetBtns.forEach(btn => {
            btn.addEventListener('click', () => {
                const s = parseFloat(btn.getAttribute('data-sigma'));
                if (!isNaN(s)) setDensityNegDifferenceSigma(s);
            });
        });

        const inputCustomMap = document.getElementById('input-custom-map-file');
        if (inputCustomMap) {
            inputCustomMap.addEventListener('change', (e) => {
                if (e.target.files && e.target.files[0]) {
                    const file = e.target.files[0];
                    const reader = new FileReader();
                    reader.onload = (evt) => {
                        loadCustomMapArrayBuffer(evt.target.result, file.name);
                    };
                    reader.readAsArrayBuffer(file);
                }
            });
        }

        // ─── Unified Master Keyboard Navigation Engine (Zero-Collision Crystallographic Router) ───
        window.addEventListener('keydown', (e) => {
            if ((e.ctrlKey || e.metaKey) && e.key === '`') {
                e.preventDefault();
                _terminalApi?.toggleBottomTerminal('shell');
                return;
            }
            const tag = (e.target && e.target.tagName) ? e.target.tagName.toUpperCase() : '';
            if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') {
                if (e.key === 'Escape') {
                    e.target.blur();
                    // Fall through to Escape close handler so modals (Go to Atom, Command Palette, etc.) close immediately
                } else {
                    return;
                }
            }

            // Command / Ctrl combinations
            if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'g') {
                e.preventDefault();
                handleCootKeyAction('CtrlG');
                return;
            }
            if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
                e.preventDefault();
                const btnUndo = document.getElementById('btn-measure-undo');
                if (btnUndo) btnUndo.click();
                else clearLastMeasurement();
                return;
            }
            if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
                e.preventDefault();
                const btnSnap = document.getElementById('btn-studio-snapshot');
                if (btnSnap) btnSnap.click();
                return;
            }
            if (e.ctrlKey || e.metaKey || e.altKey) return;

            // Single-key crystallographic & workbench shortcuts (1:1 conflict-free mapping)
            switch (e.key) {
                case 'ArrowLeft':
                    if (viewer && typeof viewer.rotate === 'function') {
                        e.preventDefault();
                        viewer.rotate(-4, 'y');
                        viewer.render();
                        updateOrientationTripod();
                    }
                    break;
                case 'ArrowRight':
                    if (viewer && typeof viewer.rotate === 'function') {
                        e.preventDefault();
                        viewer.rotate(4, 'y');
                        viewer.render();
                        updateOrientationTripod();
                    }
                    break;
                case 'ArrowUp':
                    if (viewer && typeof viewer.rotate === 'function') {
                        e.preventDefault();
                        viewer.rotate(-4, 'x');
                        viewer.render();
                        updateOrientationTripod();
                    }
                    break;
                case 'ArrowDown':
                    if (viewer && typeof viewer.rotate === 'function') {
                        e.preventDefault();
                        viewer.rotate(4, 'x');
                        viewer.render();
                        updateOrientationTripod();
                    }
                    break;
                case ' ':
                    e.preventDefault();
                    handleCootKeyAction(e.shiftKey ? 'ShiftSpace' : 'Space');
                    break;
                case 'z':
                case 'Z':
                    e.preventDefault();
                    handleCootKeyAction('Z');
                    break;
                case 'f':
                case 'F':
                    e.preventDefault();
                    if (e.shiftKey) handleCootKeyAction('ShiftF');
                    else toggleZenFullscreen();
                    break;
                case 'i':
                case 'I':
                case '\\':
                    e.preventDefault();
                    handleCootKeyAction('I');
                    break;
                case 'w':
                case 'W':
                    e.preventDefault();
                    handleCootKeyAction('W');
                    break;
                case 'g':
                case 'G':
                    e.preventDefault();
                    handleCootKeyAction('G');
                    break;
                case 'u':
                case 'U':
                    e.preventDefault();
                    handleCootKeyAction('U');
                    break;
                case 'q':
                case 'Q':
                    e.preventDefault();
                    handleCootKeyAction('Q');
                    break;
                case 't':
                case 'T':
                    e.preventDefault();
                    handleCootKeyAction('T');
                    break;
                case 'm':
                case 'M':
                    e.preventDefault();
                    handleCootKeyAction('M');
                    break;
                case 's':
                case 'S':
                    e.preventDefault();
                    handleCootKeyAction('S');
                    break;
                case 'y':
                case 'Y':
                    e.preventDefault();
                    handleCootKeyAction('Y');
                    break;
                case 'c':
                case 'C':
                    e.preventDefault();
                    handleCootKeyAction('C');
                    break;
                case 'b':
                case 'B':
                    e.preventDefault();
                    handleCootKeyAction('B');
                    break;
                case 'e':
                case 'E':
                    e.preventDefault();
                    handleCootKeyAction('E');
                    break;
                case 'd':
                case 'D':
                    e.preventDefault();
                    handleCootKeyAction('D');
                    break;
                case 'k':
                case 'K':
                    e.preventDefault();
                    handleCootKeyAction('K');
                    break;
                case 'v':
                case 'V':
                    e.preventDefault();
                    handleCootKeyAction('V');
                    break;
                case '[':
                    e.preventDefault();
                    handleCootKeyAction('[');
                    break;
                case '{':
                    e.preventDefault();
                    setDensityMapRadius(densityMapRadius - 2.0, true);
                    break;
                case ']':
                    e.preventDefault();
                    handleCootKeyAction(']');
                    break;
                case '}':
                    e.preventDefault();
                    setDensityMapRadius(densityMapRadius + 2.0, true);
                    break;
                case '<':
                case '>':
                    e.preventDefault();
                    handleCootKeyAction(e.key);
                    break;
                case '+':
                case '=':
                    e.preventDefault();
                    handleCootKeyAction('+');
                    break;
                case '-':
                case '_':
                    e.preventDefault();
                    handleCootKeyAction('-');
                    break;
                case 'Home':
                    e.preventDefault();
                    handleCootKeyAction('Home');
                    break;
                case 'End':
                    e.preventDefault();
                    handleCootKeyAction('End');
                    break;
                case 'r':
                case 'R':
                    e.preventDefault();
                    handleCootKeyAction('R');
                    break;
                case 'p':
                case 'P':
                    e.preventDefault();
                    if (e.shiftKey) handleCootKeyAction('ShiftP');
                    else handleCootKeyAction('P');
                    break;
                case 'o':
                case 'O':
                    e.preventDefault();
                    if (typeof window.toggleWorkbenchHub === 'function') window.toggleWorkbenchHub();
                    break;
                case 'l':
                case 'L':
                    e.preventDefault();
                    toggleLeftSidebar();
                    break;
                case '|':
                    e.preventDefault();
                    toggleSplitWorkstation();
                    break;
                case '`':
                    e.preventDefault();
                    _terminalApi?.toggleBottomTerminal('shell');
                    break;
                case '0':
                    e.preventDefault();
                    doVpReset();
                    break;
                case '?':
                    e.preventDefault();
                    openShortcutsModal();
                    break;
                case 'h':
                case 'H':
                    e.preventDefault();
                    if (e.shiftKey) openShortcutsModal();
                    else toggleCootHud();
                    break;
                case '1':
                    renderProtonationModel('none');
                    break;
                case '2':
                    renderProtonationModel('anionic');
                    break;
                case '3':
                    renderProtonationModel('ash');
                    break;
                case '4':
                    renderProtonationModel('glh');
                    break;
                case '5':
                    renderProtonationModel('lbhb');
                    break;
                case 'j':
                case 'J':
                    e.preventDefault();
                    if (discoveredPairs.length > 0) {
                        selectPair((activePairIdx - 1 + discoveredPairs.length) % discoveredPairs.length);
                    }
                    break;
                case 'n':
                case 'N':
                    e.preventDefault();
                    if (discoveredPairs.length > 0) {
                        selectPair((activePairIdx + 1) % discoveredPairs.length);
                    }
                    break;
                case 'Escape':
                    _ligandSuiteApi?.closeAllModals();
                    if (typeof closeGotoAtomModal === 'function') closeGotoAtomModal();
                    const hubElEsc = document.getElementById('workbench-hub-dropdown');
                    if (hubElEsc && (hubElEsc.style.display !== 'none' || hubElEsc.classList.contains('open')) && typeof window.closeWorkbenchHub === 'function') {
                        window.closeWorkbenchHub();
                    } else if (hubElEsc) {
                        hubElEsc.style.display = 'none';
                        hubElEsc.classList.remove('open');
                    }
                    if (cootHud && (cootHud.classList.contains('visible') || cootHud.style.display !== 'none')) {
                        toggleCootHud(false);
                    }
                    if (document.body.classList.contains('cxl-focus-mode')) {
                        toggleCrystallographerFocusMode(false);
                    }
                    toggleDensityHistogramPopover(false);
                    if (document.body.classList.contains('zen-mode')) {
                        toggleZenFullscreen(false);
                    }
                    clearHoverHighlights();
                    isMeasurementModeActive = false;
                    pendingPickShapes.forEach(s => {
                        try { viewer.removeShape(s); } catch (err) {}
                    });
                    pendingPickShapes = [];
                    pickedAtoms = [];
                    const pickedBox = document.getElementById('studio-overlay-picked-box');
                    if (pickedBox) pickedBox.style.display = 'none';
                    document.querySelectorAll('.measure-tab').forEach(t => t.classList.remove('active'));
                    const canvasBox = document.getElementById('studio-3dmol-canvas');
                    if (canvasBox) canvasBox.style.cursor = 'default';
                    if (viewer) viewer.render();
                    break;
            }
        });

        // ─── Collapsible Panel Accordion Engine for Laptop & Desktop ────────────
        function initCollapsibleSections() {
            const sections = document.querySelectorAll('.studio-sidebar-left .studio-section, .studio-sidebar-right .studio-section');
            const isLaptopScreen = window.innerHeight < 920 || window.innerWidth < 1400;

            sections.forEach((section) => {
                const header = section.querySelector('.section-header');
                if (!header) return;

                // Add collapse chevron if not already present
                if (!header.querySelector('.section-collapse-chevron')) {
                    const chevron = document.createElement('span');
                    chevron.className = 'section-collapse-chevron';
                    chevron.innerHTML = '<i class="fa-solid fa-chevron-down"></i>';
                    header.appendChild(chevron);
                }

                header.setAttribute('role', 'button');
                header.setAttribute('tabindex', '0');
                header.title = 'Click to fold/unfold panel / Paneli yığ və ya aç';

                // On laptop screens, automatically collapse secondary panels by default to eliminate multiple scrollbars
                const id = section.id || '';
                const isSecondary = id === 'studio-db-registry-section' || 
                                    section.classList.contains('refine-suite-section') ||
                                    section.querySelector('#studio-cell-lengths') !== null ||
                                    section.querySelector('#studio-stat-pka') !== null;
                
                if (isLaptopScreen && isSecondary && !section.classList.contains('collapsed')) {
                    section.classList.add('collapsed');
                }

                // Header click listener
                header.addEventListener('click', (e) => {
                    // Ignore clicks on buttons, inputs, links, chips, action buttons inside the header
                    if (e.target.closest('button, input, select, a, .chip-btn, .btn-measure-action')) {
                        return;
                    }
                    section.classList.toggle('collapsed');
                });

                // Keyboard accessibility (Enter or Space to toggle)
                header.addEventListener('keydown', (e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                        if (e.target === header) {
                            e.preventDefault();
                            section.classList.toggle('collapsed');
                        }
                    }
                });
            });
        }

        initCollapsibleSections();
        _refGalleryApi = initReferenceGallery(studioBridge);
        _densityProfileApi = initDensityProfileInspector(studioBridge);
        _gromacsApi = initGromacsStudioUI(studioBridge);
        _dockingApi = initMolecularDockingUI(studioBridge);
        _seqAlignApi = initSequenceAndAlignmentSuite(studioBridge);
        _crystallographyApi = initCrystallographyWorkbench(studioBridge);
    }

    // ─── Live Reactive Bridge Object for Modular Controllers ──────────────────
    let _downloadHubApi = null;
    let _ligandSuiteApi = null;
    let _terminalApi = null;
    let _refGalleryApi = null;
    let _densityProfileApi = null;
    let _gromacsApi = null;
    let _dockingApi = null;
    let _seqAlignApi = null;
    let _crystallographyApi = null;
    let _closeShortcutsModalFn = () => {};
    let _adjustDensityContourLevelFn = () => {};

    const studioBridge = {
        get viewer() { return viewer; },
        get currentPdbId() { return currentPdbId; },
        set currentPdbId(v) { currentPdbId = v; },
        get currentModelData() { return currentModelData; },
        get currentExperimentalMethod() { return currentExperimentalMethod; },
        get discoveredPairs() { return discoveredPairs; },
        get activePairIdx() { return activePairIdx; },
        set activePairIdx(v) { activePairIdx = v; },
        get currentProtonState() { return currentProtonState; },
        get currentLanguage() { return currentLanguage; },
        t: (key, vars) => t(key, vars),
        onLanguageChange: (fn) => { if (typeof fn === 'function') langChangeListeners.push(fn); },
        get pendingLigandPreset() { return pendingLigandPreset; },
        get unitCellParams() { return unitCellParams; },
        get structureTelemetry() { return activeDiffractionTelemetry ? { resolution: activeDiffractionTelemetry.resHigh } : null; },
        get densityContourSigma() { return densityContourSigma; },
        set densityContourSigma(v) { densityContourSigma = v; },
        get densityPosDiffSigma() { return densityPosDiffSigma; },
        set densityPosDiffSigma(v) { densityPosDiffSigma = v; },
        get densityNegDiffSigma() { return densityNegDiffSigma; },
        set densityNegDiffSigma(v) { densityNegDiffSigma = v; },
        get densityScope() { return densityScope; },
        set densityScope(v) { densityScope = v; },
        get densitySource() { return densitySource; },
        get experimentalDensityMissingForPdb() { return experimentalDensityMissingForPdb; },
        get activeDensityBuffer2FoFc() { return activeDensityBuffer2FoFc; },
        set activeDensityBuffer2FoFc(v) { activeDensityBuffer2FoFc = v; },
        get activeDensityBufferFoFc() { return activeDensityBufferFoFc; },
        set activeDensityBufferFoFc(v) { activeDensityBufferFoFc = v; },
        get activeDensityVolData2FoFc() { return activeDensityVolData2FoFc; },
        set activeDensityVolData2FoFc(v) { activeDensityVolData2FoFc = v; },
        get activeDensityVolDataFoFc() { return activeDensityVolDataFoFc; },
        set activeDensityVolDataFoFc(v) { activeDensityVolDataFoFc = v; },
        get is2FoFcActive() { return is2FoFcActive; },
        set is2FoFcActive(v) { is2FoFcActive = v; },
        get isFoFcPosActive() { return isFoFcPosActive; },
        set isFoFcPosActive(v) { isFoFcPosActive = v; },
        get isFoFcNegActive() { return isFoFcNegActive; },
        set isFoFcNegActive(v) { isFoFcNegActive = v; },
        get showCartoon() { return showCartoon; },
        set showCartoon(v) { showCartoon = v; },
        get showPocket() { return showPocket; },
        set showPocket(v) { showPocket = v; },
        get showWaters() { return showWaters; },
        set showWaters(v) { showWaters = v; },
        get showUnitCell() { return showUnitCell; },
        set showUnitCell(v) { showUnitCell = v; },
        get depthCueingEnabled() { return depthCueingEnabled; },
        set depthCueingEnabled(v) { depthCueingEnabled = v; },
        get activeMeasurements() { return activeMeasurements; },
        set activeMeasurements(v) { activeMeasurements = v; },
        get pickedAtoms() { return pickedAtoms; },
        get measureIdCounter() { return measureIdCounter; },
        set measureIdCounter(v) { measureIdCounter = v; },
        get telemetryActiveFilter() { return telemetryActiveFilter; },
        set telemetryActiveFilter(v) { telemetryActiveFilter = v; },
        get telemetryLogEntries() { return telemetryLogEntries; },
        get telemetryMirrorToCli() { return telemetryMirrorToCli; },
        set telemetryMirrorToCli(v) { telemetryMirrorToCli = v; },
        get telemetryPaused() { return telemetryPaused; },
        set telemetryPaused(v) { telemetryPaused = v; },
        get activeLigandsData() { return _ligandSuiteApi ? _ligandSuiteApi.getActiveLigandsData() : []; },

        loadStructure: (...a) => loadStructure(...a),
        loadPdb: (...a) => loadStructure(...a),
        loadRawStructureData: (...a) => loadRawStructureData(...a),
        loadCustomMapArrayBuffer: (...a) => loadCustomMapArrayBuffer(...a),
        hideEmptyState: (...a) => hideEmptyState(...a),
        showEmptyState: (...a) => showEmptyState(...a),
        selectPair: (...a) => selectPair(...a),
        zoomToCarboxylPair: (...a) => zoomToCarboxylPair(...a),
        autoSelectAndFocusAtom: (...a) => autoSelectAndFocusAtom(...a),
        focusMetalSite: (site, triggerZoom = true) => {
            if (!site || !viewer) return;
            const atoms = viewer.selectedAtoms({ chain: site.chain, resi: site.resi }) || [];
            const targetAtom = atoms.find(a => String(a.elem || a.resn || '').toUpperCase() === String(site.element || '').toUpperCase()) || atoms[0] || {
                x: site.coords[0], y: site.coords[1], z: site.coords[2],
                resn: site.element || 'ZN', resi: site.resi, chain: site.chain, elem: site.element, atom: site.element, hetflag: true
            };
            const label = `[${site.element || targetAtom.resn || 'MET'}] ${site.chain}:${site.resi}`;
            autoSelectAndFocusAtom(atoms.length ? atoms : [targetAtom], label, targetAtom, Boolean(triggerZoom));
        },
        setRotationPivot: (...a) => setRotationPivot(...a),
        safeZoomToAtoms: (...a) => safeZoomToAtoms(...a),
        handleAtomNavigate: (...a) => handleAtomNavigate(...a),
        enableAtomClickInteraction: (...a) => enableAtomClickInteraction(...a),
        getDepthAtomColor: (...a) => getDepthAtomColor(...a),
        renderProtonationModel: (...a) => renderProtonationModel(...a),
        renderActiveDensitySurfaces: (...a) => renderActiveDensitySurfaces(...a),
        renderUnitCellBox: (...a) => renderUnitCellBox(...a),
        fetchDensityMapBuffer: (...a) => fetchDensityMapBuffer(...a),
        registerLoadedCcp4Map: (...a) => registerLoadedCcp4Map(...a),
        emitContourTelemetry: (...a) => emitContourTelemetry(...a),
        formatDiffractionCliReport: (...a) => formatDiffractionCliReport(...a),
        formatMapInfoCliReport: (...a) => formatMapInfoCliReport(...a),
        enrichPairsWithClientDensityRSCC: (...a) => enrichPairsWithClientDensityRSCC(...a),
        enrichPairsWithClientSideCarboxEngine: (...a) => enrichPairsWithClientSideCarboxEngine(...a),
        updateDensityStatusText: (...a) => updateDensityStatusText(...a),
        updateDensityValidationInspector: (...a) => updateDensityValidationInspector(...a),
        updateRefinementDisplay: (...a) => updateRefinementDisplay(...a),
        populateDefaultMeasurements: (...a) => populateDefaultMeasurements(...a),
        reRenderActiveMeasurements: (...a) => reRenderActiveMeasurements(...a),
        renderMeasurementsTable: (...a) => renderMeasurementsTable(...a),
        detectMetalsFromViewerAtoms: (...a) => detectMetalsFromViewerAtoms(...a),
        generateCxlContent: (...a) => generateCxlContent(...a),
        generateXrayRestraintContent: (...a) => generateXrayRestraintContent(...a),
        generateCryoemRestraintContent: (...a) => generateCryoemRestraintContent(...a),
        generateCcp4Content: (...a) => generateCcp4Content(...a),
        closeGotoAtomModal: (...a) => closeGotoAtomModal(...a),
        closeRefineModal: (...a) => closeRefineModal(...a),
        closeShortcutsModal: (...a) => _closeShortcutsModalFn(...a),
        openDockingModal: (...a) => _dockingApi?.openModal(...a),
        openGromacsModal: (...a) => _gromacsApi?.openModal(...a),
        openAlignModal: (...a) => _seqAlignApi?.openAlignModal(...a),
        openCrystallographyWorkbench: (...a) => _crystallographyApi?.openWorkbench(...a),
        switchWorkbenchTab: (...a) => _crystallographyApi?.switchWorkbenchTab(...a),
        invalidateCrystallographyCache: () => _crystallographyApi?.invalidateCache(),
        setModalRefineSuite: (v) => getRestraintsMod().setModalRefineSuite(v),
        updateModalRefinePreview: () => updateModalRefinePreview(),
        executeAlignment: (...a) => _seqAlignApi?.executeAlignment(...a),
        toggleSequenceStrip: (...a) => _seqAlignApi?.toggleSequenceStrip(...a),
        refreshSequenceStrip: (...a) => _seqAlignApi?.refreshSequenceStrip(...a),
        adjustDensityContourLevel: (...a) => _adjustDensityContourLevelFn(...a),
        closeDownloadHubModal: (...a) => _downloadHubApi && _downloadHubApi.closeDownloadHubModal(...a),
        closeRefStructModal: (...a) => _refGalleryApi && _refGalleryApi.closeRefStructModal(...a),
        closeCxlModal: (...a) => _terminalApi && _terminalApi.closeCxlModal(...a),
        openCxlModal: (...a) => _terminalApi && _terminalApi.openCxlModal(...a),
        toggleBottomTerminal: (...a) => _terminalApi && _terminalApi.toggleBottomTerminal(...a),
        extractStructureMetadataForCli: (...a) => _terminalApi ? _terminalApi.extractStructureMetadataForCli(...a) : null,
        closeAllModals: (...a) => _ligandSuiteApi && _ligandSuiteApi.closeAllModals(...a),
        fetchAndDetectLigands: (...a) => _ligandSuiteApi && _ligandSuiteApi.fetchAndDetectLigands(...a),
        openLigandModal: (...a) => _ligandSuiteApi && _ligandSuiteApi.openLigandModal(...a)
    };

    // Unified Public Namespace
    window.CarboxMol = {
        version: APP_VERSION,
        loadStructure: (...a) => loadStructure(...a),
        toggleLabels: (...a) => togglePairLabels(...a),
        setProjection: (mode = 'orthographic') => {
            if (viewer && typeof viewer.setProjection === 'function') {
                viewer.setProjection(mode === 'perspective' ? 'perspective' : 'orthographic');
                applyDepthCueingAndContrast();
                viewer.render();
            }
        },
        stepResidue: (delta = 1) => {
            const ev = new KeyboardEvent('keydown', { key: ' ', shiftKey: delta < 0 });
            window.dispatchEvent(ev);
        },
        getState: () => {
            const camZ = (viewer && viewer.CAMERA_Z) || 150;
            const rotZ = (viewer && viewer.rotationGroup && viewer.rotationGroup.position) ? Number(viewer.rotationGroup.position.z || 0) : null;
            const q = (viewer && viewer.rotationGroup && viewer.rotationGroup.quaternion) ? viewer.rotationGroup.quaternion : null;
            const mp = (viewer && viewer.modelGroup && viewer.modelGroup.position) ? viewer.modelGroup.position : null;
            return {
                pdbId: currentPdbId,
                pairsCount: discoveredPairs.length,
                activePairIdx,
                sigma2FoFc: densityContourSigma,
                slabDefaultA: DEFAULT_SLAB_DEPTH_A,
                densityMapRadius,
                showWaters,
                showPairLabels,
                showSymmetryMates,
                focusTarget: currentFocusTarget ? { type: currentFocusTarget.type, chain: currentFocusTarget.chain || currentFocusTarget.atom?.chain || '', resi: currentFocusTarget.resi || currentFocusTarget.atom?.resi || '' } : null,
                camera: {
                    eyeDist: rotZ !== null ? Number((camZ - rotZ).toFixed(2)) : null,
                    quat: q ? [Number(q.x.toFixed(4)), Number(q.y.toFixed(4)), Number(q.z.toFixed(4)), Number(q.w.toFixed(4))] : null,
                    pivot: mp ? [Number((-mp.x).toFixed(2)), Number((-mp.y).toFixed(2)), Number((-mp.z).toFixed(2))] : null
                }
            };
        },
        diffractionReport: () => formatDiffractionCliReport(),
        mapInfoReport: () => formatMapInfoCliReport()
    };

    // Boot Studio after ALL module-scope declarations and bridge bindings are initialized (zero TDZ!)
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', initApp);
    } else {
        initApp();
    }
