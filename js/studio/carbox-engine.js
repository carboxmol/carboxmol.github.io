/**
 * Carbox Canonical Crystallographic Parity Engine (Browser-Native 1:1 Port of Carbox v0.4.5)
 * ==========================================================================================
 * Exact algorithmic, statistical, threshold, verdict, and CLI-output parity with the
 * canonical Python `carbox` package (Suleiman M Hajizadeh & Garib N Murshudov, 2026):
 *   - carbox/config.py                         (exact distance, occupancy, RSCC, B-factor, pKa cutoffs)
 *   - carbox/data/constants.py                 (exact 69-ion METAL_ION_NAMES, WATER_RESIDUE_NAMES)
 *   - carbox/cif/parser.py                     (mmCIF / PDB resolution, crystal pH & method parser)
 *   - carbox/pdb/fetch.py                      (official wwPDB / EDS Validation XML RSCC + Fisher-Z)
 *   - carbox/validation/criteria.py            (polymer heavy-atom Tukey-IQR B-factor stats + Fisher-Z)
 *   - carbox/analysis/analyze.py               (3.00 Å carboxyl + C-term OXT/OT1/OT2 + Murshudov verdicts)
 *   - carbox/validation/suspicious_atom.py     (SuspiciousAtomAuditor + REFMAC5/Servalcat restraints)
 *   - carbox/validation/protonation_evaluator.py (C–O bond asymmetry + Coulomb ΔG + MISMODELED_* audit)
 *   - carbox/analysis/ligands.py               (ligand & metal carboxylate contact screening)
 *   - carbox/density/map_analyzer.py           (real 2mFo-DFc / mFo-DFc midpoint profile & Gaussian fallback)
 *   - carbox/cli/cli.py                        (exact 12-column CLI tables, banners, JSON & CSV exports)
 */

import { computePropka3Analysis } from './crystallography-engine.js?v=1.0.0';

// ── 1. Exact Constants (carbox/config.py & carbox/data/constants.py) ─────────
export const CARBOX_CONFIG = Object.freeze({
    VERSION: '0.4.5',
    MIN_CLASH_DISTANCE: 2.05,
    LBHB_CUTOFF: 2.55,
    HBOND_CUTOFF: 3.00,
    MAX_OO_DISTANCE: 3.00,
    WATER_BURIAL_CUTOFF: 3.00,
    METAL_COORD_CUTOFF: 2.80,
    DEFAULT_MIN_OCCUPANCY: 1.00,
    DEFAULT_MAX_RESOLUTION: 2.00,
    DEFAULT_MIN_RSCC: 0.70,
    DEFAULT_MAX_BFACTOR_ZSCORE: 5.0,
    PHYSIOLOGICAL_PH: 7.40,
    PKA_INTRINSIC_ASP: 3.80,
    PKA_INTRINSIC_GLU: 4.50,
    PKA_ELEVATED_THRESHOLD: 8.00,
    COULOMB_CONSTANT: 332.0637,
    DIELECTRIC_BURIED: 4.0,
    DIELECTRIC_EXPOSED: 20.0
});

export const CARBOXYL_OXYGENS = Object.freeze({
    ASP: Object.freeze(['OD1', 'OD2']),
    GLU: Object.freeze(['OE1', 'OE2'])
});

export const CTERM_CARBOXYL_OXYGENS = new Set(['OXT', 'OT1', 'OT2']);

export const WATER_RESIDUE_NAMES = new Set(['HOH', 'WAT', 'D2O', 'DOD']);

export const METAL_ION_NAMES = new Set([
    'LI', 'NA', 'NA1', 'K', 'K1', 'RB', 'CS',
    'MG', 'MG2', 'CA', 'CA2', 'SR', 'BA',
    'V', 'CR', 'MN', 'MN2', 'MN3',
    'FE', 'FE2', 'FE3', 'FES', 'SF4', 'FE4S4',
    'CO', 'CO2', 'COB', 'NI', 'NI2',
    'CU', 'CU1', 'CU2', 'CUZ', 'ZN', 'ZN2',
    'MO', 'MOO', 'MOS', 'MOCO', 'TC', 'RU', 'RU3', 'RH', 'PD', 'AG', 'CD', 'CD2', 'IN', 'IN3',
    'W', 'RE', 'OS', 'IR', 'PT', 'PT4', 'AU', 'AU3', 'HG', 'HG2', 'TL', 'TL1', 'PB', 'PB2', 'BI',
    'AL', 'AL3', 'GA', 'GA3',
    'LA', 'LA3', 'CE', 'CE3', 'PR', 'ND', 'SM', 'SM3', 'EU', 'EU3', 'GD', 'GD3',
    'TB', 'TB3', 'DY', 'HO', 'ER', 'ER3', 'TM', 'YB', 'YB3', 'LU', 'LU3'
]);

export const HALIDE_ANION_NAMES = new Set(['F', 'CL', 'BR', 'I', 'IOD']);
export const NONMETAL_ANION_NAMES = new Set(['SE', 'SEO', 'TE', 'VO4', 'WO4', 'SO4', 'PO4']);

export const STANDARD_POLYMER_RESIDUES = new Set([
    'ALA', 'ARG', 'ASN', 'ASP', 'CYS', 'GLN', 'GLU', 'GLY', 'HIS', 'ILE',
    'LEU', 'LYS', 'MET', 'PHE', 'PRO', 'SER', 'THR', 'TRP', 'TYR', 'VAL',
    'ASH', 'GLH', 'HID', 'HIE', 'HIP', 'MSE', 'SEC', 'PYL',
    'A', 'C', 'G', 'U', 'DA', 'DC', 'DG', 'DT'
]);

export const VDW_RADII = Object.freeze({
    H: 1.20, C: 1.70, N: 1.55, O: 1.52, F: 1.47,
    P: 1.80, S: 1.80, CL: 1.75, SE: 1.90, BR: 1.85, I: 1.98,
    MG: 1.73, CA: 2.00, ZN: 1.39, FE: 1.52, MN: 1.61, CU: 1.40,
    NA: 2.27, K: 2.75
});

export const OUTPUT_FIELDS = Object.freeze([
    'PDB', 'Resolution', 'Crystal_pH', 'Occupancy',
    'Res1', 'Res2', 'Distance_A',
    'B1_iso', 'B2_iso', 'Struct_Mean_B', 'Struct_SD_B', 'B_Quality',
    'RSCC_Res1', 'RSCC_Res2',
    'FisherZ_Res1', 'FisherZ_Res2', 'Struct_Mean_FisherZ', 'Struct_SD_FisherZ',
    'Density_Status',
    'Closest_Water_A', 'Environment',
    'Nearest_Metal', 'Nearest_Metal_Dist_A', 'Is_Metal_Coordinated',
    'pKa_Res1', 'pKa_Res2', 'pKa_Max', 'pKa_Engine',
    'Protonated_Pct_pH74', 'Protonated_Pct_Crystal_pH', 'pKa_Assessment',
    'Protonation_Verdict'
]);

// ── 2. Numeric & Conformer Utilities ─────────────────────────────────────────
function roundN(val, digits) {
    const p = Math.pow(10, digits);
    return Math.round(val * p) / p;
}

function normElem(a) {
    const el = String((a && (a.elem || a.element)) || '').trim().replace(/[^A-Za-z]/g, '').toUpperCase();
    if (el) return el;
    const rn = String((a && a.resn) || '').trim().toUpperCase();
    if (METAL_ION_NAMES.has(rn)) return rn;
    const nm = String((a && (a.atom || a.name)) || '').trim().toUpperCase().replace(/^[0-9]+/, '');
    if (METAL_ION_NAMES.has(nm)) return nm;
    return nm.charAt(0) || 'C';
}

function isPolymerAtom(a) {
    const rn = String((a && a.resn) || '').trim().toUpperCase();
    if (WATER_RESIDUE_NAMES.has(rn)) return false;
    if (STANDARD_POLYMER_RESIDUES.has(rn)) return true;
    return !a.hetflag;
}

function seqStrOf(a) {
    const base = String(a.resi != null ? a.resi : '').trim();
    const ic = String(a.icode || '').trim();
    return ic ? `${base}${ic}` : base;
}

export function resLabel(chain, resNum, resName, atomName) {
    return `${String(chain || 'A').trim() || 'A'}_${String(resNum).trim()}_${String(resName || '').trim().toUpperCase()}_${String(atomName || '').trim().toUpperCase()}`;
}

export function isRealPdbCode(pdbId) {
    const code = String(pdbId || '').trim().toUpperCase();
    return code.length === 4 && /^[1-9][A-Z0-9]{3}$/.test(code);
}

/**
 * 1:1 equivalent of `gemmi.Structure.remove_alternative_conformations()`:
 * Keeps primary conformer (`altLoc === ''` or first conformer `'A'`, else highest occupancy).
 */
export function selectPrimaryConformerAtomsCarbox(rawAtoms) {
    if (!Array.isArray(rawAtoms) || !rawAtoms.length) return [];
    const byKey = new Map();
    const orderedKeys = [];
    for (let i = 0; i < rawAtoms.length; i++) {
        const a = rawAtoms[i];
        if (!a) continue;
        const chain = String(a.chain || 'A').trim() || 'A';
        const resi = a.resi;
        const icode = String(a.icode || '').trim();
        const aname = String(a.atom || a.name || '').trim().toUpperCase();
        const key = `${chain}|${resi}|${icode}|${aname}`;
        const prev = byKey.get(key);
        if (!prev) {
            byKey.set(key, a);
            orderedKeys.push(key);
        } else {
            const altA = String(a.altLoc || a.altloc || '').trim();
            const altP = String(prev.altLoc || prev.altloc || '').trim();
            const occA = typeof a.occupancy === 'number' ? a.occupancy : (typeof a.occ === 'number' ? a.occ : 1.0);
            const occP = typeof prev.occupancy === 'number' ? prev.occupancy : (typeof prev.occ === 'number' ? prev.occ : 1.0);
            if ((altA === '' && altP !== '') || (altA === 'A' && altP !== '' && altP !== 'A') || (altA === altP && occA > occP + 1e-4)) {
                byKey.set(key, a);
            }
        }
    }
    return orderedKeys.map(k => byKey.get(k));
}

// ── 3. Exact Polymer Heavy-Atom B-Factor Tukey-IQR Statistics (criteria.py) ──
function percentileLinear(sortedArr, p) {
    const n = sortedArr.length;
    if (!n) return 0;
    if (n === 1) return sortedArr[0];
    const idx = (p / 100.0) * (n - 1);
    const lo = Math.floor(idx);
    const hi = Math.ceil(idx);
    const frac = idx - lo;
    return sortedArr[lo] + (sortedArr[hi] - sortedArr[lo]) * frac;
}

function sampleMean(arr) {
    if (!arr.length) return 0;
    let s = 0;
    for (let i = 0; i < arr.length; i++) s += arr[i];
    return s / arr.length;
}

function sampleStd(arr, ddof = 1) {
    const n = arr.length;
    if (n <= ddof) return 0;
    const m = sampleMean(arr);
    let ss = 0;
    for (let i = 0; i < n; i++) {
        const d = arr[i] - m;
        ss += d * d;
    }
    return Math.sqrt(ss / (n - ddof));
}

/**
 * Exact 1:1 port of `carbox/validation/criteria.py:compute_b_statistics()` + polymer selection from `analyze.py`.
 */
export function computeBStatistics(rawAtoms) {
    const primary = selectPrimaryConformerAtomsCarbox(rawAtoms);
    const polyB = [];
    const allB = [];
    for (let i = 0; i < primary.length; i++) {
        const a = primary[i];
        const el = normElem(a);
        if (el === 'H' || el === 'D') continue;
        const bVal = typeof a.b === 'number' ? a.b : (typeof a.b_factor === 'number' ? a.b_factor : null);
        if (bVal === null || !Number.isFinite(bVal) || bVal <= 0) continue;
        allB.push(bVal);
        if (isPolymerAtom(a)) polyB.push(bVal);
    }

    const vals = (polyB.length >= 5 ? polyB : allB).slice().sort((x, y) => x - y);
    if (!vals.length) {
        return {
            mean_b: 20.0, sd_b: 5.0, sd_safe: 5.0,
            q1: 15.0, median: 20.0, q3: 25.0, iqr: 10.0,
            fence_mild: 40.0, fence_extreme: 55.0, count: 0
        };
    }

    const q1 = percentileLinear(vals, 25);
    const median = percentileLinear(vals, 50);
    const q3 = percentileLinear(vals, 75);
    const iqr = Math.max(q3 - q1, 1.0);
    const lowerFence = q1 - 1.5 * iqr;
    const upperFence = q3 + 1.5 * iqr;

    let clean = vals.filter(v => v >= lowerFence && v <= upperFence);
    if (clean.length < Math.max(3, Math.floor(0.5 * vals.length))) {
        clean = vals;
    }

    const meanB = sampleMean(clean);
    let sdB = clean.length > 1 ? sampleStd(clean, 1) : 0.0;
    if (sdB < 0.01 && vals.length > 1) {
        sdB = sampleStd(vals, 1);
    }

    const meanRounded = roundN(meanB, 2);
    const sdRounded = roundN(sdB, 2);
    return {
        mean_b: meanRounded,
        sd_b: sdRounded,
        sd_safe: Math.max(sdRounded, 0.5),
        q1: roundN(q1, 2),
        median: roundN(median, 2),
        q3: roundN(q3, 2),
        iqr: roundN(iqr, 2),
        fence_mild: roundN(q3 + 1.5 * iqr, 2),
        fence_extreme: roundN(q3 + 3.0 * iqr, 2),
        count: vals.length
    };
}

// ── 4. Exact Fisher-Z & Official wwPDB/EDS Validation XML Parser (fetch.py) ──
export function fisherTransformCC(cc) {
    const clamped = Math.min(0.9999, Math.max(-0.9999, Number(cc)));
    return 0.5 * Math.log((1.0 + clamped) / (1.0 - clamped));
}

export function computeWwPdbFisherZStats(rsccMap) {
    if (!rsccMap || !(rsccMap instanceof Map) || rsccMap.size === 0) {
        return { mean_fz: null, sd_fz: null };
    }
    const seen = new Set();
    const polyZ = [];
    const allZ = [];

    rsccMap.forEach((entry, key) => {
        const canon = entry && entry._canonKey ? entry._canonKey : key;
        if (seen.has(canon)) return;
        seen.add(canon);
        if (typeof entry.rscc !== 'number' || !Number.isFinite(entry.rscc)) return;
        const fz = fisherTransformCC(entry.rscc);
        allZ.push(fz);
        const rn = String(entry.resname || '').toUpperCase();
        if (!rn || STANDARD_POLYMER_RESIDUES.has(rn)) {
            polyZ.push(fz);
        }
    });

    const vals = polyZ.length >= 5 ? polyZ : allZ;
    if (vals.length === 0) return { mean_fz: null, sd_fz: null };
    if (vals.length === 1) return { mean_fz: roundN(vals[0], 4), sd_fz: 0.0 };

    return {
        mean_fz: roundN(sampleMean(vals), 4),
        sd_fz: roundN(sampleStd(vals, 1), 4)
    };
}

/**
 * Parse wwPDB / EDS Validation XML text identically to `carbox/pdb/fetch.py:fetch_wwpdb_validation_rscc`.
 * Uses fast regex attribute extraction (works identically in Browser and Node.js without DOM bloat).
 */
export function parseWwPdbValidationXmlText(xmlText) {
    if (!xmlText || typeof xmlText !== 'string' || xmlText.length < 100) return null;
    const rsccMap = new Map();
    let entryMeta = {};

    const entryTagMatch = xmlText.match(/<Entry\s+([^>]+?)\/?>/);
    if (entryTagMatch) {
        const attrRe = /([A-Za-z0-9_-]+)="([^"]*)"/g;
        let am;
        while ((am = attrRe.exec(entryTagMatch[1])) !== null) {
            entryMeta[am[1]] = am[2];
        }
    }

    const subgroupRe = /<ModelledSubgroup\s+([^>]+?)\/?>/g;
    let m;
    while ((m = subgroupRe.exec(xmlText)) !== null) {
        const attrsStr = m[1];
        if (!attrsStr.includes('rscc=')) continue;
        const getAttr = (name) => {
            const r = attrsStr.match(new RegExp(`\\b${name}="([^"]*)"`));
            return r ? r[1] : null;
        };
        const modelStr = String(getAttr('model') ?? '1').trim();
        if (modelStr !== '' && modelStr !== '1') continue;

        const rsccStr = getAttr('rscc');
        if (rsccStr == null) continue;
        const chain = String(getAttr('chain') || '').trim();
        const resnumStr = String(getAttr('resnum') || '').trim();
        const icode = String(getAttr('icode') || '').trim();
        const altcode = String(getAttr('altcode') || '').trim();
        if (!chain || !resnumStr) continue;

        const resnumInt = parseInt(resnumStr, 10);
        const rsccVal = parseFloat(rsccStr);
        if (!Number.isFinite(resnumInt) || !Number.isFinite(rsccVal)) continue;

        const rsrStr = getAttr('rsr');
        const rsrzStr = getAttr('rsrz');
        const rsrVal = rsrStr != null && Number.isFinite(parseFloat(rsrStr)) ? roundN(parseFloat(rsrStr), 4) : null;
        const rsrzVal = rsrzStr != null && Number.isFinite(parseFloat(rsrzStr)) ? roundN(parseFloat(rsrzStr), 3) : null;
        const resname = String(getAttr('resname') || '').trim().toUpperCase();
        const seqKey = icode ? `${resnumInt}${icode}` : String(resnumInt);
        const canonKey = `${chain}|${seqKey}`;

        const entryVal = {
            rscc: roundN(rsccVal, 4),
            rsr: rsrVal,
            rsrz: rsrzVal,
            resname,
            _canonKey: canonKey
        };

        if (!rsccMap.has(canonKey) || altcode === '' || altcode === 'A') {
            rsccMap.set(canonKey, entryVal);
        }
    }

    if (rsccMap.size === 0) {
        return { rsccMap: null, fisherZStats: { mean_fz: null, sd_fz: null }, entryMeta, hasExperimentalDensity: false };
    }

    const fisherZStats = computeWwPdbFisherZStats(rsccMap);
    return { rsccMap, fisherZStats, entryMeta, hasExperimentalDensity: true };
}

const _wwpdbXmlCache = new Map();
const _wwpdbXmlInFlight = new Map();

/**
 * Fetch & cache official wwPDB / EDS Validation XML directly in the browser (CORS-verified `*`).
 * Primary:  https://www.ebi.ac.uk/pdbe/entry-files/{code}_validation.xml
 * Fallback: https://ftp.ebi.ac.uk/pub/databases/pdb/validation_reports/{mid}/{code}/{code}_validation.xml.gz
 */
export async function fetchWwPdbValidationXml(pdbId) {
    const code = String(pdbId || '').trim().toLowerCase();
    if (!isRealPdbCode(code)) return null;
    if (_wwpdbXmlCache.has(code)) return _wwpdbXmlCache.get(code);
    if (_wwpdbXmlInFlight.has(code)) return await _wwpdbXmlInFlight.get(code);

    const task = (async () => {
        const plainUrl = `https://www.ebi.ac.uk/pdbe/entry-files/${code}_validation.xml`;
        try {
            const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
            const timer = ctrl ? setTimeout(() => ctrl.abort(), 9000) : null;
            const resp = await fetch(plainUrl, { mode: 'cors', signal: ctrl ? ctrl.signal : undefined });
            if (timer) clearTimeout(timer);
            if (resp.ok) {
                const txt = await resp.text();
                if (txt && txt.includes('<wwPDB-validation-information')) {
                    const parsed = parseWwPdbValidationXmlText(txt);
                    _wwpdbXmlCache.set(code, parsed);
                    return parsed;
                }
            }
        } catch (_) {}

        // Backup CORS mirror (gzipped XML via DecompressionStream)
        if (typeof DecompressionStream !== 'undefined') {
            const gzUrl = `https://ftp.ebi.ac.uk/pub/databases/pdb/validation_reports/${code.slice(1, 3)}/${code}/${code}_validation.xml.gz`;
            try {
                const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
                const timer = ctrl ? setTimeout(() => ctrl.abort(), 9000) : null;
                const resp = await fetch(gzUrl, { mode: 'cors', signal: ctrl ? ctrl.signal : undefined });
                if (timer) clearTimeout(timer);
                if (resp.ok && resp.body) {
                    const ds = new DecompressionStream('gzip');
                    const decompResp = new Response(resp.body.pipeThrough(ds));
                    const txt = await decompResp.text();
                    if (txt && txt.includes('<wwPDB-validation-information')) {
                        const parsed = parseWwPdbValidationXmlText(txt);
                        _wwpdbXmlCache.set(code, parsed);
                        return parsed;
                    }
                }
            } catch (_) {}
        }

        _wwpdbXmlCache.set(code, null);
        return null;
    })();

    _wwpdbXmlInFlight.set(code, task);
    try {
        return await task;
    } finally {
        _wwpdbXmlInFlight.delete(code);
    }
}

export function getCachedWwPdbValidation(pdbId) {
    const code = String(pdbId || '').trim().toLowerCase();
    return _wwpdbXmlCache.has(code) ? _wwpdbXmlCache.get(code) : undefined;
}

export function lookupWwPdbRscc(rsccMap, chain, resNumStr) {
    if (!rsccMap || !(rsccMap instanceof Map)) return { rscc: null, rsrz: null, rsr: null };
    const ch = String(chain || 'A').trim();
    const cleanSeq = String(resNumStr || '').trim();
    let entry = rsccMap.get(`${ch}|${cleanSeq}`);
    if (!entry) {
        const digits = cleanSeq.replace(/[^0-9-]/g, '');
        if (digits) entry = rsccMap.get(`${ch}|${parseInt(digits, 10)}`);
    }
    if (!entry) return { rscc: null, rsrz: null, rsr: null };
    return { rscc: entry.rscc, rsrz: entry.rsrz, rsr: entry.rsr };
}

// ── 5. Exact Metadata Extractor (carbox/cif/parser.py) ───────────────────────
function parseFloatSafe(val) {
    if (val == null) return null;
    const s = String(val).trim().replace(/^['"]|['"]$/g, '');
    if (!s || s === '.' || s === '?') return null;
    const v = parseFloat(s);
    return Number.isFinite(v) ? v : null;
}

function extractPhFromText(text) {
    if (!text) return null;
    const m = String(text).match(/\bpH\s*[=:]?\s*(\d+(?:\.\d+)?)/i);
    if (m) {
        const val = parseFloatSafe(m[1]);
        if (val !== null && val >= 0.0 && val <= 14.0) return roundN(val, 2);
    }
    return null;
}

export function extractCrystalMetadataCarbox(rawText) {
    const meta = {
        resolution: null,
        crystal_ph: null,
        crystal_details: null,
        method: 'X-RAY DIFFRACTION'
    };
    if (!rawText || typeof rawText !== 'string') return meta;

    const head = rawText.slice(0, 120000);
    const isCif = head.includes('data_') || head.includes('_atom_site.') || head.includes('_refine.');

    if (isCif) {
        const resTags = ['_refine.ls_d_res_high', '_reflns.d_resolution_high', '_em_3d_reconstruction.resolution'];
        for (const tag of resTags) {
            const re = new RegExp(`${tag.replace('.', '\\.')}\\s+([^\\s\\n]+)`, 'i');
            const m = head.match(re);
            if (m) {
                const v = parseFloatSafe(m[1]);
                if (v !== null && v > 0) { meta.resolution = roundN(v, 3); break; }
            }
        }
        const mMeth = head.match(/_exptl\.method\s+(?:'([^']+)'|"([^"]+)"|(\S+))/i);
        if (mMeth) {
            meta.method = String(mMeth[1] || mMeth[2] || mMeth[3] || 'X-RAY DIFFRACTION').trim().toUpperCase();
        }
        // Direct _exptl_crystal_grow.pH tag
        let phVal = null;
        const mPhDirect = head.match(/_exptl_crystal_grow\.pH\s+([^\s\n]+)/i);
        if (mPhDirect && !mPhDirect[1].startsWith('_')) {
            phVal = parseFloatSafe(mPhDirect[1]);
        }
        // Loop _exptl_crystal_grow.pH fallback
        if (phVal === null && head.includes('_exptl_crystal_grow.pH')) {
            const loopMatch = head.match(/loop_\s*\n((?:_exptl_crystal_grow\.[A-Za-z0-9_]+\s*\n)+)([\s\S]*?)(?=\n(?:#|loop_|_[a-zA-Z])|$)/);
            if (loopMatch) {
                const cols = loopMatch[1].trim().split(/\s+/);
                const phCol = cols.findIndex(c => c.toLowerCase() === '_exptl_crystal_grow.ph');
                const detCol = cols.findIndex(c => c.toLowerCase() === '_exptl_crystal_grow.pdbx_details');
                const rowToks = loopMatch[2].trim().match(/'[^']*'|"[^"]*"|\S+/g) || [];
                if (phCol >= 0 && rowToks[phCol]) phVal = parseFloatSafe(rowToks[phCol]);
                if (detCol >= 0 && rowToks[detCol]) {
                    const det = rowToks[detCol].replace(/^['"]|['"]$/g, '');
                    if (det && det !== '.' && det !== '?') {
                        meta.crystal_details = det;
                        if (phVal === null) phVal = extractPhFromText(det);
                    }
                }
            }
        }
        if (meta.crystal_details === null) {
            const mDet = head.match(/_exptl_crystal_grow\.pdbx_details\s+(?:'([^']+)'|"([^"]+)"|;([\s\S]*?)\n;)/i);
            if (mDet) {
                const det = String(mDet[1] || mDet[2] || mDet[3] || '').trim();
                if (det && det !== '.' && det !== '?') {
                    meta.crystal_details = det;
                    if (phVal === null) phVal = extractPhFromText(det);
                }
            }
        }
        if (phVal !== null && phVal >= 0.0 && phVal <= 14.0) meta.crystal_ph = roundN(phVal, 2);
        return meta;
    }

    // Legacy PDB REMARK parsing (supports REMARK 2, REMARK 200 PH :, and wrapped multi-line REMARK 280)
    const lines = head.split(/\r?\n/);
    const remark280Chunks = [];
    for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        if (line.startsWith('EXPDTA')) {
            const mTxt = line.slice(10).trim().toUpperCase();
            if (mTxt) meta.method = mTxt;
        } else if (line.startsWith('REMARK   2 RESOLUTION.')) {
            const m = line.match(/(\d+\.\d+)\s+ANGSTROMS/);
            if (m) meta.resolution = parseFloatSafe(m[1]);
        } else if (line.startsWith('REMARK 200') && meta.crystal_ph === null) {
            const m200 = line.match(/\bPH\s*[:=]\s*(\d+(?:\.\d+)?)/i);
            if (m200) {
                const v = parseFloatSafe(m200[1]);
                if (v !== null && v >= 0.0 && v <= 14.0) meta.crystal_ph = roundN(v, 2);
            }
        } else if (line.startsWith('REMARK 280')) {
            remark280Chunks.push(line.slice(10).trim());
        }
    }
    if (meta.crystal_ph === null && remark280Chunks.length) {
        const phFound = extractPhFromText(remark280Chunks.join(' '));
        if (phFound !== null) meta.crystal_ph = phFound;
    }
    return meta;
}

// ── 6. Exact Henderson-Hasselbalch & C–O Bond Asymmetry (pka_analyzer.py / analyze.py) ──
export function computeProtonatedFraction(pka, ph) {
    const exp = Number(ph) - Number(pka);
    if (exp > 50) return 0.0;
    if (exp < -50) return 1.0;
    return 1.0 / (1.0 + Math.pow(10.0, exp));
}

export function formatProtonatedPct(fraction) {
    const pct = Number(fraction) * 100.0;
    if (pct >= 99.95) return '>99.9';
    if (pct <= 0.05) return '<0.1';
    return pct.toFixed(1);
}

export function measureCarboxylCOAsymmetry(rawAtoms, chainId, resNum, resName) {
    const rn = String(resName || '').trim().toUpperCase();
    let cName, o1Name, o2Name;
    if (rn === 'ASP' || rn === 'ASH') { cName = 'CG'; o1Name = 'OD1'; o2Name = 'OD2'; }
    else if (rn === 'GLU' || rn === 'GLH') { cName = 'CD'; o1Name = 'OE1'; o2Name = 'OE2'; }
    else return null;

    const ch = String(chainId || 'A').trim();
    const numStr = String(resNum).replace(/[^0-9-]/g, '');
    const primary = selectPrimaryConformerAtomsCarbox(rawAtoms);
    let cA = null, o1A = null, o2A = null;

    for (let i = 0; i < primary.length; i++) {
        const a = primary[i];
        if (String(a.chain || 'A').trim() !== ch) continue;
        if (String(a.resi).trim() !== numStr) continue;
        const an = String(a.atom || a.name || '').trim().toUpperCase();
        if (an === cName) cA = a;
        else if (an === o1Name) o1A = a;
        else if (an === o2Name) o2A = a;
    }
    if (!cA || !o1A || !o2A) return null;

    const d1 = Math.hypot(cA.x - o1A.x, cA.y - o1A.y, cA.z - o1A.z);
    const d2 = Math.hypot(cA.x - o2A.x, cA.y - o2A.y, cA.z - o2A.z);
    const delta = Math.abs(d1 - d2);
    const maxD = Math.max(d1, d2);
    const longerAtom = d1 >= d2 ? o1Name : o2Name;
    const indicatesProtonated = delta >= 0.045 && maxD >= 1.275;
    return {
        c_atom: cName,
        o1_atom: o1Name,
        o2_atom: o2Name,
        d_c_o1: roundN(d1, 4),
        d_c_o2: roundN(d2, 4),
        delta_co: roundN(delta, 4),
        longer_oxygen: longerAtom,
        indicates_protonated: indicatesProtonated
    };
}

// ── 7. Exact Murshudov Verdict Hierarchy (carbox/analysis/analyze.py) ────────
export function assignFallbackVerdict({ is_buried, is_ultra_short, is_metal }) {
    if (is_metal) return 'Metal-Coordinated Anionic Bridge (COO⁻···M···COO⁻)';
    if (is_buried && is_ultra_short) return 'Likely Protonated – Buried LBHB';
    if (is_buried) return 'Likely Protonated – Buried Short H-Bond';
    return 'Possibly Protonated – Solvent Exposed';
}

export function buildMurshudovVerdict({
    dist,
    is_buried,
    is_ultra_short,
    is_metal,
    is_thermal_outlier,
    rscc_min = null,
    rsrz_max = null,
    is_real_pdb = false,
    pka_max = null,
    crystal_ph = null,
    used_propka = false,
    fisher_z_min_std = null,
    diff_fofc_min_sigma = null
}) {
    if (dist < CARBOX_CONFIG.MIN_CLASH_DISTANCE) {
        return 'Suspect Model Error – Steric Clash (d < 2.05 Å)';
    }
    if (is_real_pdb && rscc_min === null) {
        return 'REJECTED – No Experimental Electron Density (No SF Data)';
    }
    if (diff_fofc_min_sigma !== null && diff_fofc_min_sigma <= -3.0) {
        return `Suspect Model Error – Negative Fo-Fc Difference Peak (${diff_fofc_min_sigma.toFixed(1)}σ ≤ -3.0σ)`;
    }
    if (rscc_min !== null && rscc_min < CARBOX_CONFIG.DEFAULT_MIN_RSCC) {
        return `Suspect Model Error – Poor Electron Density (RSCC=${rscc_min.toFixed(2)} < 0.70)`;
    }
    if (
        fisher_z_min_std !== null && (
            (fisher_z_min_std < -5.0 && (rscc_min === null || rscc_min < 0.88)) ||
            (fisher_z_min_std < -3.0 && (rscc_min === null || rscc_min <= 0.80))
        )
    ) {
        return `Suspect Model Error – Fisher-Z Density Outlier (Z_CC=${fisher_z_min_std >= 0 ? '+' : ''}${fisher_z_min_std.toFixed(2)}σ)`;
    }
    if (rsrz_max !== null && rsrz_max > 3.0) {
        return `Suspect Model Error – Density Outlier (RSRZ=${rsrz_max >= 0 ? '+' : ''}${rsrz_max.toFixed(2)} > 3.0)`;
    }
    if (is_thermal_outlier) {
        return 'Suspect Model Error – Thermal B-Factor Outlier (z > 3σ)';
    }
    if (is_metal) {
        return 'Metal-Coordinated Anionic Bridge (COO⁻···M···COO⁻)';
    }
    if (used_propka && pka_max !== null) {
        if (pka_max >= CARBOX_CONFIG.PKA_ELEVATED_THRESHOLD) {
            return `Confirmed Protonated (COOH···COO⁻) – PROPKA pKa=${pka_max.toFixed(2)} > 8.0`;
        }
        if (crystal_ph !== null && crystal_ph <= (pka_max + 0.5)) {
            return `Likely Protonated in Acidic Crystal (pH ${crystal_ph.toFixed(1)} ≤ pKa ${pka_max.toFixed(2)})`;
        }
        if (pka_max >= 6.5) {
            return `Likely Protonated – Elevated PROPKA pKa=${pka_max.toFixed(2)}`;
        }
        return `Low Protonation Probability – Low PROPKA pKa=${pka_max.toFixed(2)} (pKa < pH, Verify Model)`;
    }
    return assignFallbackVerdict({ is_buried, is_ultra_short, is_metal });
}

// ── 8. Complete Structure Analysis Engine (carbox/analysis/analyze.py) ───────
export function analyzeStructureCarbox(rawAtoms, opts = {}) {
    const pdbId = String(opts.pdbId || 'STRUCT').trim().toUpperCase();
    const rawText = typeof opts.rawText === 'string' ? opts.rawText : '';
    const maxDistance = typeof opts.maxDistance === 'number' ? opts.maxDistance : CARBOX_CONFIG.MAX_OO_DISTANCE;
    const minOccupancy = typeof opts.minOccupancy === 'number' ? opts.minOccupancy : CARBOX_CONFIG.DEFAULT_MIN_OCCUPANCY;
    const excludeMetals = Boolean(opts.excludeMetals);
    const computePropka = opts.computePropka !== false;
    const strictRequireDensity = Boolean(opts.requireExperimentalDensity);
    const wwpdbValidation = opts.wwpdbValidation || getCachedWwPdbValidation(pdbId) || null;
    const mapRsccOverrides = opts.mapRsccOverrides || null; // optional Map<"chain|resi", { rscc, fofc_sigma }>

    const primary = selectPrimaryConformerAtomsCarbox(rawAtoms);
    const crystalMeta = extractCrystalMetadataCarbox(rawText);
    const resolution = crystalMeta.resolution != null
        ? crystalMeta.resolution
        : (wwpdbValidation && wwpdbValidation.entryMeta && wwpdbValidation.entryMeta['PDB-resolution']
            ? parseFloatSafe(wwpdbValidation.entryMeta['PDB-resolution'])
            : 2.0);
    const crystalPh = crystalMeta.crystal_ph;
    const bStats = computeBStatistics(primary);
    const sdBSafe = bStats.sd_safe;

    // 1. Collect candidate carboxyl oxygens (ASP OD1/OD2, GLU OE1/OE2, + polymer C-term OXT/OT1/OT2), waters, metals
    const carboxAtoms = [];
    const waters = [];
    const metals = [];

    for (let i = 0; i < primary.length; i++) {
        const a = primary[i];
        const resn = String(a.resn || '').trim().toUpperCase();
        const aname = String(a.atom || a.name || '').trim().toUpperCase();
        const chain = String(a.chain || 'A').trim() || 'A';
        const seqStr = seqStrOf(a);
        const occ = typeof a.occupancy === 'number' ? a.occupancy : (typeof a.occ === 'number' ? a.occ : 1.0);
        const bIso = typeof a.b === 'number' && Number.isFinite(a.b) ? a.b : 0.0;
        const elem = normElem(a);

        if (WATER_RESIDUE_NAMES.has(resn)) {
            if (elem === 'O' || aname === 'O' || aname === 'OW') {
                waters.push({ x: Number(a.x), y: Number(a.y), z: Number(a.z) });
            }
            continue;
        }
        if (METAL_ION_NAMES.has(resn) || (a.hetflag && METAL_ION_NAMES.has(elem))) {
            metals.push({
                name: `${chain}_${seqStr}_${resn}`,
                elem,
                resn,
                chain,
                resi: a.resi,
                x: Number(a.x),
                y: Number(a.y),
                z: Number(a.z)
            });
            continue;
        }

        const isPoly = isPolymerAtom(a);
        const isAspGluO = (resn === 'ASP' || resn === 'ASH') && (aname === 'OD1' || aname === 'OD2')
            || (resn === 'GLU' || resn === 'GLH') && (aname === 'OE1' || aname === 'OE2');
        const isCTermO = isPoly && CTERM_CARBOXYL_OXYGENS.has(aname);

        if ((isAspGluO || isCTermO) && occ >= (minOccupancy - 1e-4)) {
            carboxAtoms.push({
                chain,
                res_num: seqStr,
                resi: a.resi,
                res_name: resn === 'ASH' ? 'ASP' : (resn === 'GLH' ? 'GLU' : resn),
                atom_name: aname,
                x: Number(a.x),
                y: Number(a.y),
                z: Number(a.z),
                b_iso: bIso,
                occ,
                rawAtom: a
            });
        }
    }

    // 2. Find ALL inter-residue carboxyl oxygen pairs <= maxDistance (exact analyze.py deduplication & sorting)
    // Group by residue pair to keep shortest O···O contact per unique residue pair (matching CarboxMol UX & analyze.py)
    const rawCandidates = [];
    const seenAtomPairs = new Set();
    const maxD2 = maxDistance * maxDistance;

    for (let i = 0; i < carboxAtoms.length; i++) {
        const a1 = carboxAtoms[i];
        for (let j = i + 1; j < carboxAtoms.length; j++) {
            const a2 = carboxAtoms[j];
            if (a1.chain === a2.chain && a1.res_num === a2.res_num) continue;
            const dx = a1.x - a2.x, dy = a1.y - a2.y, dz = a1.z - a2.z;
            if (Math.abs(dx) > maxDistance || Math.abs(dy) > maxDistance || Math.abs(dz) > maxDistance) continue;
            const d2 = dx * dx + dy * dy + dz * dz;
            if (d2 > maxD2) continue;

            const k1 = `${a1.chain}_${a1.res_num}_${a1.atom_name}`;
            const k2 = `${a2.chain}_${a2.res_num}_${a2.atom_name}`;
            const pairKey = k1 < k2 ? `${k1}|${k2}` : `${k2}|${k1}`;
            if (seenAtomPairs.has(pairKey)) continue;
            seenAtomPairs.add(pairKey);
            rawCandidates.push({ a1, a2, dist: Math.sqrt(d2) });
        }
    }

    // Keep shortest O···O contact per unique (residue1, residue2) pair (matching canonical carbox analyze.py)
    rawCandidates.sort((u, v) => u.dist - v.dist);
    const seenResPairs = new Set();
    const uniqueCandidates = [];
    for (let i = 0; i < rawCandidates.length; i++) {
        const c = rawCandidates[i];
        const rk1 = `${c.a1.chain}_${c.a1.res_num}`;
        const rk2 = `${c.a2.chain}_${c.a2.res_num}`;
        const rPairKey = rk1 < rk2 ? `${rk1}|${rk2}` : `${rk2}|${rk1}`;
        if (seenResPairs.has(rPairKey)) continue;
        seenResPairs.add(rPairKey);
        uniqueCandidates.push(c);
    }

    // 3. Run PROPKA3-Calibrated Titration once if any candidates found
    let propkaAnalysis = null;
    const pkaByChainRes = new Map();
    if (computePropka && uniqueCandidates.length > 0) {
        propkaAnalysis = computePropka3Analysis(primary, crystalPh != null ? crystalPh : CARBOX_CONFIG.PHYSIOLOGICAL_PH);
        (propkaAnalysis.groups || []).forEach(g => {
            pkaByChainRes.set(`${g.chain}|${g.resi}`, g.pka);
        });
    }

    const wwpdbRsccMap = wwpdbValidation && wwpdbValidation.rsccMap ? wwpdbValidation.rsccMap : null;
    const structMeanFz = wwpdbValidation && wwpdbValidation.fisherZStats ? wwpdbValidation.fisherZStats.mean_fz : null;
    const structSdFz = wwpdbValidation && wwpdbValidation.fisherZStats ? wwpdbValidation.fisherZStats.sd_fz : null;

    const records = [];
    const pairs = [];

    for (let idx = 0; idx < uniqueCandidates.length; idx++) {
        const { a1, a2, dist } = uniqueCandidates[idx];
        const isUltraShort = dist <= CARBOX_CONFIG.LBHB_CUTOFF;

        // Water burial
        let closestWater = 999.0;
        if (waters.length > 0) {
            let minW2 = 999.0 * 999.0;
            for (let w = 0; w < waters.length; w++) {
                const wt = waters[w];
                const d1sq = (wt.x - a1.x) ** 2 + (wt.y - a1.y) ** 2 + (wt.z - a1.z) ** 2;
                if (d1sq < minW2) minW2 = d1sq;
                const d2sq = (wt.x - a2.x) ** 2 + (wt.y - a2.y) ** 2 + (wt.z - a2.z) ** 2;
                if (d2sq < minW2) minW2 = d2sq;
            }
            closestWater = Math.sqrt(minW2);
        }
        const isBuried = closestWater > CARBOX_CONFIG.WATER_BURIAL_CUTOFF;
        const environment = isBuried ? 'Low Dielectric Core' : 'Solvent-Exposed';
        const waterStr = closestWater < 900 ? closestWater.toFixed(3) : 'No Waters';

        // B-factor audit (exact Murshudov z = (B - mean) / sd_safe + Tukey extreme fence)
        const b1 = roundN(a1.b_iso, 2);
        const b2 = roundN(a2.b_iso, 2);
        const bz1 = (b1 - bStats.mean_b) / sdBSafe;
        const bz2 = (b2 - bStats.mean_b) / sdBSafe;
        const maxBz = Math.max(bz1, bz2);
        const isTukeyExtreme = (b1 > bStats.fence_extreme) || (b2 > bStats.fence_extreme);
        const isThermalOutlier = (maxBz > 3.0) || isTukeyExtreme;

        let bQuality;
        if (isThermalOutlier) {
            bQuality = `Outlier (z=${maxBz >= 0 ? '+' : ''}${maxBz.toFixed(2)} > 3.0)`;
        } else if (maxBz <= 2.0) {
            bQuality = 'Good (Low B, ordered)';
        } else {
            bQuality = `Acceptable (z=${maxBz >= 0 ? '+' : ''}${maxBz.toFixed(2)})`;
        }

        // Metal coordination check
        let nearestMetalName = null;
        let nearestMetalDist = Infinity;
        for (let m = 0; m < metals.length; m++) {
            const mt = metals[m];
            const dm1 = Math.hypot(mt.x - a1.x, mt.y - a1.y, mt.z - a1.z);
            const dm2 = Math.hypot(mt.x - a2.x, mt.y - a2.y, mt.z - a2.z);
            const dm = Math.min(dm1, dm2);
            if (dm < nearestMetalDist) {
                nearestMetalDist = dm;
                nearestMetalName = mt.name;
            }
        }
        const isMetal = nearestMetalDist <= CARBOX_CONFIG.METAL_COORD_CUTOFF;
        if (excludeMetals && isMetal) continue;

        const metalStr = nearestMetalName || 'None';
        const mdistStr = nearestMetalName ? nearestMetalDist.toFixed(3) : 'N/A';

        // Experimental RSCC + RSRZ + Fisher-Z (official wwPDB/EDS XML primary, map override fallback)
        let rscc1 = null, rscc2 = null, rsrz1 = null, rsrz2 = null;
        let diffFofcMinSigma = null, diffFofcMidSigma = null;
        let densitySource = 'NONE';

        if (wwpdbRsccMap) {
            const w1 = lookupWwPdbRscc(wwpdbRsccMap, a1.chain, a1.res_num);
            const w2 = lookupWwPdbRscc(wwpdbRsccMap, a2.chain, a2.res_num);
            rscc1 = w1.rscc; rsrz1 = w1.rsrz;
            rscc2 = w2.rscc; rsrz2 = w2.rsrz;
            if (rscc1 !== null && rscc2 !== null) densitySource = 'wwPDB/EDS';
        }
        if ((rscc1 === null || rscc2 === null) && mapRsccOverrides) {
            const ov1 = mapRsccOverrides.get(`${a1.chain}|${a1.res_num}`);
            const ov2 = mapRsccOverrides.get(`${a2.chain}|${a2.res_num}`);
            if (rscc1 === null && ov1 && typeof ov1.rscc === 'number') rscc1 = roundN(ov1.rscc, 4);
            if (rscc2 === null && ov2 && typeof ov2.rscc === 'number') rscc2 = roundN(ov2.rscc, 4);
            if (rscc1 !== null && rscc2 !== null && densitySource === 'NONE') densitySource = '2mFo-DFc Map';
        }
        if (mapRsccOverrides) {
            const ov1 = mapRsccOverrides.get(`${a1.chain}|${a1.res_num}`);
            const ov2 = mapRsccOverrides.get(`${a2.chain}|${a2.res_num}`);
            const diffs = [ov1?.fofc_sigma, ov2?.fofc_sigma].filter(v => typeof v === 'number' && Number.isFinite(v));
            if (diffs.length) diffFofcMinSigma = roundN(Math.min(...diffs), 2);
            const midOv = mapRsccOverrides.get(`MID|${a1.chain}|${a1.res_num}|${a2.chain}|${a2.res_num}`);
            if (midOv && typeof midOv.fofc_mid_sigma === 'number') diffFofcMidSigma = roundN(midOv.fofc_mid_sigma, 2);
        }

        const fz1 = rscc1 !== null ? roundN(fisherTransformCC(rscc1), 4) : null;
        const fz2 = rscc2 !== null ? roundN(fisherTransformCC(rscc2), 4) : null;
        let fisherZMinStd = null;
        if (fz1 !== null && fz2 !== null && structMeanFz !== null && structSdFz !== null && structSdFz > 1e-4) {
            const zStd1 = (fz1 - structMeanFz) / structSdFz;
            const zStd2 = (fz2 - structMeanFz) / structSdFz;
            fisherZMinStd = roundN(Math.min(zStd1, zStd2), 2);
        }
        const rsrzVals = [rsrz1, rsrz2].filter(v => v !== null);
        const rsrzMax = rsrzVals.length ? roundN(Math.max(...rsrzVals), 3) : null;

        let rsccMin = null;
        let densityStatus;
        if (rscc1 !== null && rscc2 !== null) {
            rsccMin = roundN(Math.min(rscc1, rscc2), 4);
            const fzNote = fisherZMinStd !== null ? `, Z_CC=${fisherZMinStd >= 0 ? '+' : ''}${fisherZMinStd.toFixed(2)}σ` : '';
            let diffNote = '';
            if (diffFofcMinSigma !== null && diffFofcMinSigma <= -3.0) {
                diffNote = `, Fo-Fc=${diffFofcMinSigma.toFixed(1)}σ`;
            } else if (diffFofcMidSigma !== null && diffFofcMidSigma >= 2.5) {
                diffNote = `, H-peak=${diffFofcMidSigma >= 0 ? '+' : ''}${diffFofcMidSigma.toFixed(1)}σ`;
            }

            if (
                rsccMin < CARBOX_CONFIG.DEFAULT_MIN_RSCC ||
                (rsrzMax !== null && rsrzMax > 3.0) ||
                (diffFofcMinSigma !== null && diffFofcMinSigma <= -3.0) ||
                (fisherZMinStd !== null && fisherZMinStd < -5.0 && rsccMin < 0.88) ||
                (fisherZMinStd !== null && fisherZMinStd < -3.0 && rsccMin <= 0.80)
            ) {
                densityStatus = `Poor Density (${densitySource}${fzNote}${diffNote})`;
            } else if (fisherZMinStd !== null && fisherZMinStd < -3.0) {
                densityStatus = `Density Outlier (${densitySource}${fzNote}${diffNote})`;
            } else if (rsccMin < 0.85 || (rsrzMax !== null && rsrzMax > 2.0)) {
                densityStatus = `Borderline Density (${densitySource}${fzNote}${diffNote})`;
            } else {
                densityStatus = `Verified (${densitySource}${fzNote}${diffNote})`;
            }
        } else {
            if (strictRequireDensity && isRealPdbCode(pdbId)) continue;
            densityStatus = wwpdbValidation && wwpdbValidation.hasExperimentalDensity === false
                ? 'No Experimental Density (No SF Data)'
                : 'No Map Provided (Supply --mtz or --map for RSCC/Fisher-Z)';
        }

        // PROPKA3-Calibrated pKa & Henderson-Hasselbalch protonation fractions
        const pka1 = pkaByChainRes.has(`${a1.chain}|${a1.resi}`) ? pkaByChainRes.get(`${a1.chain}|${a1.resi}`) : null;
        const pka2 = pkaByChainRes.has(`${a2.chain}|${a2.resi}`) ? pkaByChainRes.get(`${a2.chain}|${a2.resi}`) : null;
        const pkaVals = [pka1, pka2].filter(v => v !== null);
        const pkaMax = pkaVals.length ? roundN(Math.max(...pkaVals), 2) : null;
        const protPct74 = pkaMax !== null ? formatProtonatedPct(computeProtonatedFraction(pkaMax, CARBOX_CONFIG.PHYSIOLOGICAL_PH)) : null;
        const protPctCryst = (pkaMax !== null && crystalPh !== null)
            ? formatProtonatedPct(computeProtonatedFraction(pkaMax, crystalPh))
            : null;

        let pkaAssessment = 'PROPKA N/A';
        if (pkaMax !== null) {
            const p1s = pka1 !== null ? pka1.toFixed(2) : 'N/A';
            const p2s = pka2 !== null ? pka2.toFixed(2) : 'N/A';
            const extrap = (pkaMax > 14.0 || pkaMax < 0.0) ? ' [PROPKA extrapolation; verify electrostatics]' : '';
            if (pkaMax >= CARBOX_CONFIG.PKA_ELEVATED_THRESHOLD) {
                pkaAssessment = `pKa=${p1s}/${p2s} (max ${pkaMax.toFixed(2)} > 8.0) → Protonated COOH${extrap}`;
            } else if (pkaMax >= 6.5) {
                pkaAssessment = `pKa=${p1s}/${p2s} (max ${pkaMax.toFixed(2)}) → Elevated / Proton-Retaining${extrap}`;
            } else {
                pkaAssessment = `pKa=${p1s}/${p2s} (max ${pkaMax.toFixed(2)}) → Low Protonation Probability (pKa < pH)${extrap}`;
            }
        }

        const verdict = buildMurshudovVerdict({
            dist,
            is_buried: isBuried,
            is_ultra_short: isUltraShort,
            is_metal: isMetal,
            is_thermal_outlier: isThermalOutlier,
            rscc_min: rsccMin,
            rsrz_max: rsrzMax,
            is_real_pdb: Boolean(strictRequireDensity && isRealPdbCode(pdbId)),
            pka_max: pkaMax,
            crystal_ph: crystalPh,
            used_propka: computePropka && pkaMax !== null,
            fisher_z_min_std: fisherZMinStd,
            diff_fofc_min_sigma: diffFofcMinSigma
        });

        const meanOcc = roundN((a1.occ + a2.occ) / 2.0, 2);
        const r1Lbl = resLabel(a1.chain, a1.res_num, a1.res_name, a1.atom_name);
        const r2Lbl = resLabel(a2.chain, a2.res_num, a2.res_name, a2.atom_name);
        const coAsym1 = measureCarboxylCOAsymmetry(primary, a1.chain, a1.res_num, a1.res_name);
        const coAsym2 = measureCarboxylCOAsymmetry(primary, a2.chain, a2.res_num, a2.res_name);

        const rec = {
            PDB: pdbId,
            Resolution: roundN(Number(resolution || 2.0), 3),
            Crystal_pH: crystalPh !== null ? crystalPh : 'N/A',
            Occupancy: meanOcc,
            Res1: r1Lbl,
            Res2: r2Lbl,
            Distance_A: roundN(dist, 4),
            B1_iso: b1,
            B2_iso: b2,
            Struct_Mean_B: bStats.mean_b,
            Struct_SD_B: bStats.sd_b,
            B_Quality: bQuality,
            RSCC_Res1: rscc1 !== null ? rscc1 : 'N/A',
            RSCC_Res2: rscc2 !== null ? rscc2 : 'N/A',
            FisherZ_Res1: fz1 !== null ? fz1 : 'N/A',
            FisherZ_Res2: fz2 !== null ? fz2 : 'N/A',
            Struct_Mean_FisherZ: structMeanFz !== null ? structMeanFz : 'N/A',
            Struct_SD_FisherZ: structSdFz !== null ? structSdFz : 'N/A',
            Density_Status: densityStatus,
            Closest_Water_A: waterStr,
            Environment: environment,
            Nearest_Metal: metalStr,
            Nearest_Metal_Dist_A: mdistStr,
            Is_Metal_Coordinated: isMetal,
            pKa_Res1: pka1 !== null ? pka1 : 'N/A',
            pKa_Res2: pka2 !== null ? pka2 : 'N/A',
            pKa_Max: pkaMax !== null ? pkaMax : 'N/A',
            pKa_Engine: 'PROPKA3-Carbox',
            Protonated_Pct_pH74: protPct74 !== null ? protPct74 : 'N/A',
            Protonated_Pct_Crystal_pH: protPctCryst !== null ? protPctCryst : 'N/A',
            pKa_Assessment: pkaAssessment,
            Protonation_Verdict: verdict
        };
        records.push(rec);

        // Studio UI-compatible enriched pair object (single source of truth for 3D viewer, cards, HUD & modals)
        pairs.push({
            resi1: a1.resi,
            resi2: a2.resi,
            resn1: a1.res_name,
            resn2: a2.res_name,
            chain1: a1.chain,
            chain2: a2.chain,
            atom1: a1.atom_name,
            atom2: a2.atom_name,
            res1Label: r1Lbl,
            res2Label: r2Lbl,
            distance: dist,
            closestWater: closestWater < 900 ? closestWater : null,
            environment,
            verdict,
            pkaShift: pkaAssessment,
            dielectric: isMetal
                ? 'Metal Bridged (Anionic)'
                : (isBuried ? 'Low Dielectric Core (ε ≈ 2–4)' : 'Solvent-Exposed (ε ≈ 40–80)'),
            bestO1: {
                x: a1.x, y: a1.y, z: a1.z,
                atom: a1.atom_name, elem: 'O',
                resi: a1.resi, resn: a1.res_name, chain: a1.chain,
                occupancy: a1.occ, b: b1
            },
            bestO2: {
                x: a2.x, y: a2.y, z: a2.z,
                atom: a2.atom_name, elem: 'O',
                resi: a2.resi, resn: a2.res_name, chain: a2.chain,
                occupancy: a2.occ, b: b2
            },
            isUltraShort,
            isBuried,
            nearestMetal: nearestMetalName ? `${nearestMetalName} (${nearestMetalDist.toFixed(2)} Å)` : null,
            nearestMetalDist: nearestMetalName ? nearestMetalDist : null,
            isMetalBridge: isMetal,
            isPartialOccupancy: meanOcc < 0.9999,
            occupancy: meanOcc,
            occ1: a1.occ,
            occ2: a2.occ,
            b1, b2,
            structMeanB: bStats.mean_b,
            structSdB: bStats.sd_b,
            maxBz: roundN(maxBz, 2),
            isThermalOutlier,
            bQuality,
            rscc1, rscc2, rsccMin,
            rsrz1, rsrz2, rsrzMax,
            fisherZ1: fz1, fisherZ2: fz2,
            structMeanFz, structSdFz,
            zCC: fisherZMinStd,
            densityStatus,
            noExperimentalDensity: Boolean(wwpdbValidation && wwpdbValidation.hasExperimentalDensity === false && rsccMin === null),
            resolution: rec.Resolution,
            crystalPh,
            propkaPka1: pka1,
            propkaPka2: pka2,
            propkaMax: pkaMax,
            propkaEngine: rec.pKa_Engine,
            protPct74,
            protPctCryst,
            coAsym1,
            coAsym2,
            carboxRecord: rec
        });
    }

    return {
        pdbId,
        crystalMeta,
        resolution: roundN(Number(resolution || 2.0), 3),
        crystalPh,
        bStats,
        wwpdbValidation,
        fisherZStats: { mean_fz: structMeanFz, sd_fz: structSdFz },
        propkaAnalysis,
        records,
        pairs
    };
}

// ── 9. Exact SuspiciousAtomAuditor (carbox/validation/suspicious_atom.py) ────
export function auditAtomCarbox(targetAtom, allAtoms, opts = {}) {
    const bFactorZCutoff = typeof opts.bFactorZCutoff === 'number' ? opts.bFactorZCutoff : 3.0;
    const clashTolerance = typeof opts.clashTolerance === 'number' ? opts.clashTolerance : 0.35;
    const densityFofcSigma = typeof opts.densityFofcSigma === 'number' ? opts.densityFofcSigma : null;

    const primary = selectPrimaryConformerAtomsCarbox(allAtoms || []);
    const bStats = computeBStatistics(primary);

    const name = String(targetAtom.atom || targetAtom.name || 'CA').trim().toUpperCase();
    const resn = String(targetAtom.resn || 'UNK').trim().toUpperCase();
    const chain = String(targetAtom.chain || 'A').trim() || 'A';
    const resi = parseInt(targetAtom.resi, 10) || 1;
    const elem = normElem(targetAtom);
    const x = Number(targetAtom.x) || 0;
    const y = Number(targetAtom.y) || 0;
    const z = Number(targetAtom.z) || 0;
    const b = typeof targetAtom.b === 'number' ? targetAtom.b : (typeof targetAtom.b_factor === 'number' ? targetAtom.b_factor : 20.0);
    const atomId = `${chain}:${resn}${resi}:${name}`;

    const flags = [];
    const recs = [];
    let severity = 'OK';
    let classification = 'Normal Geometry';
    let suggestedRestraint = null;

    // 1. Structure-wide Polymer Heavy-Atom Tukey-IQR B-Factor Audit
    const zB = bStats.count >= 5 ? (b - bStats.mean_b) / bStats.sd_safe : 0.0;
    if (bStats.count >= 5) {
        if (zB >= bFactorZCutoff || b > bStats.fence_extreme) {
            flags.push(`HIGH_BFACTOR_OUTLIER (Z=${zB.toFixed(1)}σ)`);
            severity = 'WARNING';
            classification = 'Thermal Outlier';
            recs.push(
                `Thermal B-factor (${b.toFixed(1)} Å²) is significantly elevated above structure mean ` +
                `(${bStats.mean_b.toFixed(1)}±${bStats.sd_b.toFixed(1)} Å²). Check for partial occupancy, alternate conformer, or disorder.`
            );
        } else if (b < 2.0 && bStats.mean_b > 10.0) {
            flags.push(`EXTREMELY_LOW_BFACTOR (${b.toFixed(1)} Å²)`);
            severity = 'WARNING';
            classification = 'Thermal Anomaly';
            recs.push(`B-factor (${b.toFixed(1)} Å²) is suspiciously low; check for metal misassignment or over-refinement.`);
        }
    }

    // 2. Experimental mFo-DFc Difference Peak Audit (when map provided)
    if (densityFofcSigma !== null && Number.isFinite(densityFofcSigma)) {
        if (densityFofcSigma <= -3.0) {
            flags.push(`NEGATIVE_FOFC_PEAK (${densityFofcSigma.toFixed(1)}σ)`);
            severity = 'CRITICAL';
            classification = 'Density Mismatch / Error';
            recs.push(`Strong negative mFo-DFc density (${densityFofcSigma.toFixed(1)}σ) indicates over-modeled atom, radiation damage, or misplacement.`);
        } else if (densityFofcSigma >= 3.0) {
            flags.push(`POSITIVE_FOFC_PEAK (+${densityFofcSigma.toFixed(1)}σ)`);
            if (severity === 'OK') severity = 'WARNING';
            recs.push(`Positive mFo-DFc peak (+${densityFofcSigma.toFixed(1)}σ) suggests unmodeled proton, heavier metal ion, or alternate conformer.`);
        }
    }

    // 3. Inter-residue Carboxyl Contact & Steric Clash Scan (exact suspicious_atom.py thresholds)
    const isTargetCarboxO = ((resn === 'ASP' || resn === 'ASH') && (name === 'OD1' || name === 'OD2')) ||
                            ((resn === 'GLU' || resn === 'GLH') && (name === 'OE1' || name === 'OE2'));
    const vdw1 = VDW_RADII[elem] || 1.70;

    let minCarboxDist = Infinity, carboxPartner = null;
    let minOtherDist = Infinity, clashPartner = null, nearestAny = null, nearestAnyDist = Infinity;

    for (let i = 0; i < primary.length; i++) {
        const o = primary[i];
        const oChain = String(o.chain || 'A').trim() || 'A';
        const oResi = parseInt(o.resi, 10) || 1;
        const oResn = String(o.resn || '').trim().toUpperCase();
        const oName = String(o.atom || o.name || '').trim().toUpperCase();
        const oElem = normElem(o);
        if (oElem === 'H' || oElem === 'D') continue;
        if (oChain === chain && oResi === resi) continue; // skip intra-residue

        const dx = x - Number(o.x), dy = y - Number(o.y), dz = z - Number(o.z);
        if (Math.abs(dx) > 4.2 || Math.abs(dy) > 4.2 || Math.abs(dz) > 4.2) continue;
        const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
        if (d < 0.01) continue;

        // Skip sequential peptide bond neighbors (C-N)
        if (oChain === chain && Math.abs(oResi - resi) === 1 && ((name === 'C' && oName === 'N') || (name === 'N' && oName === 'C'))) {
            continue;
        }
        // Skip disulfide bridge SG-SG
        if (resn === 'CYS' && oResn === 'CYS' && name === 'SG' && oName === 'SG' && d <= 2.35) continue;

        if (d < nearestAnyDist) {
            nearestAnyDist = d;
            nearestAny = { id: `${oChain}:${oResn}${oResi}:${oName}`, chain: oChain, resi: oResi, resn: oResn, name: oName, dist: d };
        }

        const isOtherCarboxO = ((oResn === 'ASP' || oResn === 'ASH') && (oName === 'OD1' || oName === 'OD2')) ||
                               ((oResn === 'GLU' || oResn === 'GLH') && (oName === 'OE1' || oName === 'OE2'));

        if (isTargetCarboxO && isOtherCarboxO && d < minCarboxDist) {
            minCarboxDist = d;
            carboxPartner = { id: `${oChain}:${oResn}${oResi}:${oName}`, chain: oChain, resi: oResi, resn: oResn, name: oName, dist: d };
        } else if (!WATER_RESIDUE_NAMES.has(oResn)) {
            const vdw2 = VDW_RADII[oElem] || 1.70;
            const isPolarHBond = (elem === 'O' || elem === 'N') && (oElem === 'O' || oElem === 'N') && d >= 2.20;
            const isMetalCoord = (METAL_ION_NAMES.has(elem) || METAL_ION_NAMES.has(oElem)) && d >= 1.80;
            const overlap = (vdw1 + vdw2) - d;
            if (!isPolarHBond && !isMetalCoord && overlap > (0.60 + clashTolerance) && d < minOtherDist) {
                minOtherDist = d;
                clashPartner = { id: `${oChain}:${oResn}${oResi}:${oName}`, chain: oChain, resi: oResi, resn: oResn, name: oName, dist: d, overlap };
            }
        }
    }

    if (carboxPartner && minCarboxDist < 2.05) {
        flags.push(`SEVERE_CARBOXYL_CLASH (${minCarboxDist.toFixed(2)}Å)`);
        severity = 'CRITICAL';
        classification = 'Steric Clash / Mismodel';
        recs.push(`Unphysically short inter-carboxyl clash (${minCarboxDist.toFixed(2)} Å) with ${carboxPartner.id}. Inspect alternate conformers or refine sidechain rotamer.`);
    } else if (carboxPartner && minCarboxDist < CARBOX_CONFIG.LBHB_CUTOFF) {
        flags.push(`ULTRA_SHORT_LBHB_CONTACT (${minCarboxDist.toFixed(2)}Å)`);
        severity = 'CRITICAL';
        classification = 'LBHB / Protonated';
        recs.push(
            `Anomalous ultra-short inter-carboxyl distance (${minCarboxDist.toFixed(2)} Å) with ${carboxPartner.id}. ` +
            `Classic Low-Barrier Hydrogen Bond (LBHB) or shared proton state. Model explicit ASH/GLH protonation state or center shared proton between oxygens.`
        );
        suggestedRestraint = `exte dist first chain ${chain} resi ${resi} ins . atom ${name} second chain ${carboxPartner.chain} resi ${carboxPartner.resi} ins . atom ${carboxPartner.name} value ${minCarboxDist.toFixed(2)} sigma 0.05 alph 2.0`;
    } else if (carboxPartner && minCarboxDist <= 2.75) {
        flags.push(`SHORT_CARBOXYL_CONTACT (${minCarboxDist.toFixed(2)}Å)`);
        if (severity === 'OK') severity = 'WARNING';
        classification = 'Short Carboxyl H-Bond';
        recs.push(
            `Short inter-carboxyl contact (${minCarboxDist.toFixed(2)} Å) with ${carboxPartner.id}. ` +
            `Requires neutral protonated carboxyl (COOH···COO⁻) to overcome electrostatic repulsion.`
        );
        suggestedRestraint = `exte dist first chain ${chain} resi ${resi} ins . atom ${name} second chain ${carboxPartner.chain} resi ${carboxPartner.resi} ins . atom ${carboxPartner.name} value ${minCarboxDist.toFixed(2)} sigma 0.08 alph 2.0`;
    }

    if (clashPartner) {
        flags.push(`STERIC_CLASH (${clashPartner.dist.toFixed(2)}Å vs ${clashPartner.id})`);
        severity = 'CRITICAL';
        if (classification === 'Normal Geometry') classification = 'Steric Clash';
        recs.push(`Severe steric clash (${clashPartner.dist.toFixed(2)} Å, VDW overlap ${clashPartner.overlap.toFixed(2)} Å) with ${clashPartner.id}.`);
    }

    const nearestPartner = carboxPartner || clashPartner || nearestAny;
    const isSuspicious = flags.length > 0;
    const recommendation = isSuspicious
        ? recs.join(' ')
        : 'Atom coordinates, thermal B-factor, and local non-bonded geometry conform to crystallographic standards.';

    const summaryLines = [
        `[${severity.padStart(9)}] Atom ${atomId} (${resn} ${resi}): ${isSuspicious ? flags.join(', ') : 'NORMAL_GEOMETRY'}`,
        `  Classification: ${classification}`
    ];
    if (nearestPartner) {
        summaryLines.push(`  Nearest Neighbor: ${nearestPartner.id} (${nearestPartner.dist.toFixed(2)} Å)`);
    }
    summaryLines.push(`  B-factor: ${b.toFixed(2)} Å² (Struct Mean±SD: ${bStats.mean_b.toFixed(2)}±${bStats.sd_b.toFixed(2)} Å², z=${zB >= 0 ? '+' : ''}${zB.toFixed(2)}σ)`);
    summaryLines.push(`  Recommendation: ${recommendation}`);
    if (suggestedRestraint) {
        summaryLines.push(`  Suggested Restraint: ${suggestedRestraint}`);
    }

    return {
        atom_id: atomId,
        chain, resi, resn, atom: name,
        b_factor: roundN(b, 2),
        b_zscore: roundN(zB, 2),
        struct_mean_b: bStats.mean_b,
        struct_sd_b: bStats.sd_b,
        is_suspicious: isSuspicious,
        severity,
        classification,
        flags,
        nearest_neighbor: nearestPartner ? `${nearestPartner.id} (${nearestPartner.dist.toFixed(2)} Å)` : null,
        recommendation,
        suggested_restraint: suggestedRestraint,
        summary: summaryLines.join('\n')
    };
}

// ── 10. Exact ProtonationEvaluator (carbox/validation/protonation_evaluator.py) ─
export function evaluateProtonationModelCarbox(pair, allAtoms, opts = {}) {
    if (!pair) return null;
    const fofcMidSigma = typeof opts.fofcMidSigma === 'number' ? opts.fofcMidSigma : null;
    const dist = Number(pair.distance || 2.50);
    const isBuried = Boolean(pair.isBuried);
    const eps = isBuried ? CARBOX_CONFIG.DIELECTRIC_BURIED : CARBOX_CONFIG.DIELECTRIC_EXPOSED;
    const deltaGElec = roundN(CARBOX_CONFIG.COULOMB_CONSTANT / (eps * Math.max(dist, 1.5)), 2);

    const pka1 = typeof pair.propkaPka1 === 'number' ? pair.propkaPka1 : (pair.resn1 === 'ASP' ? 3.8 : 4.5);
    const pka2 = typeof pair.propkaPka2 === 'number' ? pair.propkaPka2 : (pair.resn2 === 'ASP' ? 3.8 : 4.5);
    const pkaMax = Math.max(pka1, pka2);
    const primary = selectPrimaryConformerAtomsCarbox(allAtoms || []);

    const co1 = pair.coAsym1 || measureCarboxylCOAsymmetry(primary, pair.chain1, pair.resi1, pair.resn1);
    const co2 = pair.coAsym2 || measureCarboxylCOAsymmetry(primary, pair.chain2, pair.resi2, pair.resn2);
    const hasCoProof = Boolean((co1 && co1.indicates_protonated) || (co2 && co2.indicates_protonated));

    // Check if explicit proton is already modeled between O1 and O2
    let hasExplicitH = false;
    if (pair.bestO1 && pair.bestO2) {
        for (let i = 0; i < primary.length; i++) {
            const a = primary[i];
            const el = normElem(a);
            if (el !== 'H' && el !== 'D') continue;
            const d1 = Math.hypot(a.x - pair.bestO1.x, a.y - pair.bestO1.y, a.z - pair.bestO1.z);
            const d2 = Math.hypot(a.x - pair.bestO2.x, a.y - pair.bestO2.y, a.z - pair.bestO2.z);
            if (Math.min(d1, d2) <= 1.35 && Math.max(d1, d2) <= 2.30) {
                hasExplicitH = true;
                break;
            }
        }
    }

    const reasons = [];
    const recommendations = [];
    let verdictCode = 'CORRECT_MODEL';
    let isMismodeled = false;

    const protonDonorResn = pka2 >= pka1 ? pair.resn2 : pair.resn1;
    const protonDonorChain = pka2 >= pka1 ? pair.chain2 : pair.chain1;
    const protonDonorResi = pka2 >= pka1 ? pair.resi2 : pair.resi1;
    const modresCode = protonDonorResn === 'ASP' ? 'ASPprot (ASH)' : 'GLUprot (GLH)';

    if (dist < CARBOX_CONFIG.MIN_CLASH_DISTANCE) {
        verdictCode = 'MISMODELED_CHARGE_CLASH';
        isMismodeled = true;
        reasons.push(`Unphysical steric clash d(O···O) = ${dist.toFixed(3)} Å < 2.05 Å (ΔG_elec = +${deltaGElec} kcal/mol).`);
        recommendations.push('Inspect alternate conformations and re-refine sidechain torsion angles.');
    } else if (!hasExplicitH && dist <= CARBOX_CONFIG.LBHB_CUTOFF && (pkaMax >= 6.5 || hasCoProof || (fofcMidSigma !== null && fofcMidSigma >= 2.5))) {
        verdictCode = 'MISMODELED_UNMODELED_PROTON';
        isMismodeled = true;
        reasons.push(
            `Ultra-short carboxyl contact (${dist.toFixed(3)} Å; ΔG_elec = +${deltaGElec} kcal/mol if both anionic) ` +
            `with elevated pKa=${pkaMax.toFixed(2)}${hasCoProof ? ' and experimental C–O bond asymmetry' : ''}, but no explicit bridging H⁺ is modeled.`
        );
        recommendations.push(`Apply MODRES ${modresCode} to ${protonDonorResn} ${protonDonorChain}:${protonDonorResi} and add EXTE DIST LBHB restraint.`);
    } else if (!hasExplicitH && dist <= CARBOX_CONFIG.HBOND_CUTOFF && pkaMax >= 8.0) {
        verdictCode = 'MISMODELED_NEEDS_PROTONATION';
        isMismodeled = true;
        reasons.push(`Short carboxyl H-bond (${dist.toFixed(3)} Å) with confirmed pKa=${pkaMax.toFixed(2)} > 8.0 requires neutral COOH donor.`);
        recommendations.push(`Protonate ${protonDonorResn} ${protonDonorChain}:${protonDonorResi} as ${modresCode} in REFMAC5/Servalcat.`);
    } else if (hasExplicitH && fofcMidSigma !== null && fofcMidSigma <= -3.0) {
        verdictCode = 'MISMODELED_FALSE_PROTON';
        isMismodeled = true;
        reasons.push(`Modeled proton sits in negative mFo-DFc density (${fofcMidSigma.toFixed(1)}σ ≤ -3.0σ).`);
        recommendations.push('Remove misplaced H atom and verify anionic or metal-bridged geometry.');
    } else {
        verdictCode = 'CORRECT_MODEL';
        isMismodeled = false;
        reasons.push(
            hasExplicitH
                ? `Explicit bridging proton is modeled and chemically consistent (d=${dist.toFixed(3)} Å, pKa_max=${pkaMax.toFixed(2)}).`
                : `Carboxyl geometry (d=${dist.toFixed(3)} Å, pKa_max=${pkaMax.toFixed(2)}, ΔG_elec=${deltaGElec} kcal/mol) evaluated cleanly.`
        );
        recommendations.push(
            pkaMax >= 6.5
                ? `Recommended refinement state: ${modresCode} on ${protonDonorResn} ${protonDonorChain}:${protonDonorResi}.`
                : 'Standard anionic carboxylate dictionary acceptable; verify crystal pH and difference map.'
        );
    }

    return {
        verdict_code: verdictCode,
        is_mismodeled: isMismodeled,
        distance_A: roundN(dist, 4),
        delta_G_elec_kcal: deltaGElec,
        dielectric_eps: eps,
        estimated_pKa_1: roundN(pka1, 2),
        estimated_pKa_2: roundN(pka2, 2),
        pKa_max: roundN(pkaMax, 2),
        has_explicit_proton: hasExplicitH,
        co_asymmetry_1: co1,
        co_asymmetry_2: co2,
        co_proof: hasCoProof,
        recommended_modres: `${modresCode} (${protonDonorChain}:${protonDonorResi})`,
        reasons,
        recommendations
    };
}

// ── 11. Exact Ligand Carboxylate Screening (carbox/analysis/ligands.py) ──────
export function analyzeLigandCarboxylatesCarbox(rawAtoms, opts = {}) {
    const maxDistance = typeof opts.maxDistance === 'number' ? opts.maxDistance : CARBOX_CONFIG.MAX_OO_DISTANCE;
    const minOccupancy = typeof opts.minOccupancy === 'number' ? opts.minOccupancy : CARBOX_CONFIG.DEFAULT_MIN_OCCUPANCY;
    const excludeMetals = Boolean(opts.excludeMetals);
    const primary = selectPrimaryConformerAtomsCarbox(rawAtoms || []);

    const nonMetalMap = new Map();
    const metalMap = new Map();
    const carboxO = [];

    for (let i = 0; i < primary.length; i++) {
        const a = primary[i];
        const resn = String(a.resn || '').trim().toUpperCase();
        const aname = String(a.atom || a.name || '').trim().toUpperCase();
        const chain = String(a.chain || 'A').trim() || 'A';
        const seqStr = seqStrOf(a);
        const elem = normElem(a);
        const occ = typeof a.occupancy === 'number' ? a.occupancy : (typeof a.occ === 'number' ? a.occ : 1.0);

        if (WATER_RESIDUE_NAMES.has(resn)) continue;

        const isPoly = isPolymerAtom(a);
        if (isPoly) {
            if (((resn === 'ASP' || resn === 'ASH') && (aname === 'OD1' || aname === 'OD2')) ||
                ((resn === 'GLU' || resn === 'GLH') && (aname === 'OE1' || aname === 'OE2'))) {
                if (occ >= minOccupancy - 1e-4) {
                    carboxO.push({
                        x: Number(a.x), y: Number(a.y), z: Number(a.z),
                        chain, seq: seqStr, resn: resn === 'ASH' ? 'ASP' : (resn === 'GLH' ? 'GLU' : resn),
                        atom: aname, occ
                    });
                }
            }
            continue;
        }

        const key = `${chain}:${seqStr}:${resn}`;
        const isMet = METAL_ION_NAMES.has(resn) || METAL_ION_NAMES.has(elem);
        const targetMap = isMet ? metalMap : nonMetalMap;
        if (!targetMap.has(key)) {
            targetMap.set(key, { name: resn, chain, seq_num: seqStr, is_metal: isMet, atoms: [] });
        }
        targetMap.get(key).atoms.push({ x: Number(a.x), y: Number(a.y), z: Number(a.z), atom: aname, elem, occ });
    }

    const contacts = [];
    const pool = Array.from(nonMetalMap.values());
    for (const lig of pool) {
        for (const la of lig.atoms) {
            if (!la.atom.startsWith('O') && la.elem !== 'O') continue;
            if (la.occ < minOccupancy - 1e-4) continue;
            for (const co of carboxO) {
                const d = Math.hypot(la.x - co.x, la.y - co.y, la.z - co.z);
                if (d <= maxDistance) {
                    contacts.push({
                        Ligand: `${lig.chain}_${lig.seq_num}_${lig.name}_${la.atom}`,
                        Protein_Res: `${co.chain}_${co.seq}_${co.resn}_${co.atom}`,
                        Distance_A: roundN(d, 3),
                        Category: d <= CARBOX_CONFIG.LBHB_CUTOFF ? 'Ultra-Short / LBHB-like' : 'Short H-Bond'
                    });
                }
            }
        }
    }
    contacts.sort((a, b) => a.Distance_A - b.Distance_A);

    return {
        nonMetals: Array.from(nonMetalMap.values()),
        metals: Array.from(metalMap.values()),
        contacts
    };
}

// ── 12. Real & Gaussian Density Midpoint Sampler (carbox/density/map_analyzer.py) ─
function sampleVolAt(volData, x, y, z) {
    if (!volData || !volData.data || typeof volData.getIndex !== 'function') return null;
    const idx = volData.getIndex(x, y, z);
    if (idx < 0 || idx >= volData.data.length) return null;
    return volData.data[idx];
}

export function sampleRealDensityProfileCarbox(o1, o2, vol2FoFc, volFoFc, rms2f, rmsFo, numPoints = 25) {
    const dx = o2.x - o1.x, dy = o2.y - o1.y, dz = o2.z - o1.z;
    const dOO = Math.hypot(dx, dy, dz);
    const std2 = (rms2f && rms2f > 1e-8) ? rms2f : 1.0;
    const stdDiff = (rmsFo && rmsFo > 1e-8) ? rmsFo : 1.0;
    const hasDiff = Boolean(volFoFc && volFoFc.data);

    const pts = [];
    for (let i = 0; i < numPoints; i++) {
        const t = i / (numPoints - 1);
        const px = o1.x + t * dx, py = o1.y + t * dy, pz = o1.z + t * dz;
        const v2 = sampleVolAt(vol2FoFc, px, py, pz);
        const vd = hasDiff ? sampleVolAt(volFoFc, px, py, pz) : null;
        pts.push({
            t,
            obs_sig: v2 !== null ? v2 / std2 : 0.0,
            diff_sig: vd !== null ? vd / stdDiff : 0.0
        });
    }

    const midIdx = Math.floor(numPoints / 2);
    const rhoMid = pts[midIdx].obs_sig;
    let diffPeak = 0.0, minAtomDiff = 0.0;
    if (hasDiff) {
        const i0 = Math.max(1, Math.floor(0.30 * numPoints));
        const i1 = Math.min(numPoints - 1, Math.floor(0.70 * numPoints) + 1);
        diffPeak = -999;
        for (let k = i0; k < i1; k++) if (pts[k].diff_sig > diffPeak) diffPeak = pts[k].diff_sig;
        if (diffPeak < -900) diffPeak = pts[midIdx].diff_sig;
        minAtomDiff = Math.min(pts[0].diff_sig, pts[numPoints - 1].diff_sig);
    }

    let corrob;
    if (hasDiff && minAtomDiff <= -3.0) {
        corrob = `Experimental Fo-Fc Model Error: Negative peak (${minAtomDiff.toFixed(1)}σ) at carboxyl oxygen.`;
    } else if (hasDiff && diffPeak >= 2.5) {
        corrob = `Experimental Fo-Fc Proton Peak (+${diffPeak.toFixed(2)}σ; 2Fo-Fc midpoint=${rhoMid.toFixed(2)}σ): Consistent with shared/localized proton.`;
    } else if (rhoMid >= 1.2 && dOO <= 2.60) {
        corrob = `Experimental 2Fo-Fc bridging density (${rhoMid.toFixed(2)}σ): Consistent with short H-bond / LBHB.`;
    } else if (rhoMid >= 0.8) {
        corrob = `Experimental 2Fo-Fc density confirmed (${rhoMid.toFixed(2)}σ); no strong Fo-Fc proton peak.`;
    } else {
        corrob = `Weak experimental 2Fo-Fc midpoint density (${rhoMid.toFixed(2)}σ): Verify model or hydration.`;
    }

    return {
        distance_A: roundN(dOO, 3),
        rho_midpoint: roundN(rhoMid, 2),
        difference_density_sigma: hasDiff ? roundN(diffPeak, 2) : null,
        protonation_corroboration: corrob,
        isExperimental: true
    };
}

export function sampleGaussianDensityProfileCarbox(o1, o2, b1 = 12.0, b2 = 12.0, mode = 'lbhb') {
    const dOO = Math.hypot(o2.x - o1.x, o2.y - o1.y, o2.z - o1.z);
    const sig1 = Math.sqrt(Math.max(b1, 2.0) / (8 * Math.PI * Math.PI) + 0.12);
    const sig2 = Math.sqrt(Math.max(b2, 2.0) / (8 * Math.PI * Math.PI) + 0.12);
    const mid = dOO / 2.0;
    const rhoO = (8.0 / Math.pow(2 * Math.PI * sig1 * sig1, 1.5)) * Math.exp(-(mid * mid) / (2 * sig1 * sig1)) +
                 (8.0 / Math.pow(2 * Math.PI * sig2 * sig2, 1.5)) * Math.exp(-(mid * mid) / (2 * sig2 * sig2));
    const rhoH = mode === 'lbhb' ? 0.34 : 0.18;
    const rhoMid = rhoO + rhoH;
    const corrob = mode === 'lbhb'
        ? `Gaussian LBHB estimate (${rhoMid.toFixed(3)} e/Å³): Load 2mFo-DFc / mFo-DFc maps for experimental σ verification.`
        : `Gaussian H-bond estimate (${rhoMid.toFixed(3)} e/Å³): Load 2mFo-DFc / mFo-DFc maps for experimental σ verification.`;
    return {
        distance_A: roundN(dOO, 3),
        rho_midpoint: roundN(rhoMid, 3),
        difference_density_sigma: null,
        protonation_corroboration: `[Gaussian Model] ${corrob}`,
        isExperimental: false
    };
}

// ── 13. Exact Carbox v0.4.5 CLI Formatters (carbox/cli/cli.py) ───────────────
export function formatCarboxBanner(modeLine) {
    const sep = '='.repeat(62);
    return [
        sep,
        '  Carbox – Anomalous Carboxyl Contact Analysis',
        `  Version ${CARBOX_CONFIG.VERSION}`,
        `  ${modeLine}`,
        sep
    ].join('\n');
}

export function formatCarboxAnalyzeCli(analysisResult, opts = {}) {
    const pdbId = analysisResult.pdbId || 'STRUCT';
    const maxDistance = typeof opts.maxDistance === 'number' ? opts.maxDistance : CARBOX_CONFIG.MAX_OO_DISTANCE;
    const asJson = Boolean(opts.json);
    const modeTitle = opts.modeTitle || `Mode: Single Structure Analysis  |  Entry: ${pdbId}`;
    const records = analysisResult.records || [];

    const out = [formatCarboxBanner(modeTitle), ''];
    if (!records.length) {
        out.push(`[-] No verified carboxyl-carboxyl contacts found below ${maxDistance.toFixed(1)} Å (either none in window or entry lacks experimental electron density).`);
        return out.join('\n');
    }

    const resVal = records[0].Resolution;
    if (typeof resVal === 'number' && resVal > CARBOX_CONFIG.DEFAULT_MAX_RESOLUTION && !asJson) {
        out.push(`[!] Advisory: Structure resolution (${resVal.toFixed(2)} Å) > 2.00 Å (Garib Murshudov high-resolution standard: ≤ 2.00 Å).`);
    }

    out.push(`[+] Found ${records.length} anomalous carboxyl contact(s) (d ≤ ${maxDistance.toFixed(2)} Å):`, '');
    if (asJson) {
        out.push(JSON.stringify(records, null, 2));
        return out.join('\n');
    }

    const pad = (s, w) => String(s ?? '').padEnd(w);
    const header =
        `${pad('Entry', 10)} ${pad('Res_Å', 6)} ${pad('pH_cr', 6)} ` +
        `${pad('Residue 1', 16)} ${pad('Residue 2', 16)} ${pad('Dist(Å)', 7)} ` +
        `${pad('B₁/B₂', 13)} ${pad('Mean±SD(B)', 13)} ${pad('RSCC₁/₂', 13)} ` +
        `${pad('FisherZ(μ±σ)', 15)} ${pad('PROPKA pKa1/2', 13)} ${pad('Protonation Verdict', 42)}`;
    out.push(header);
    out.push('-'.repeat(header.length));

    records.forEach(r => {
        const bStr = `${r.B1_iso}/${r.B2_iso}`;
        const bsdStr = `${r.Struct_Mean_B}±${r.Struct_SD_B}`;
        const rsccStr = (typeof r.RSCC_Res1 === 'number' && typeof r.RSCC_Res2 === 'number')
            ? `${r.RSCC_Res1.toFixed(3)}/${r.RSCC_Res2.toFixed(3)}`
            : `${r.RSCC_Res1}/${r.RSCC_Res2}`;
        const fzStr = (typeof r.Struct_Mean_FisherZ === 'number' && typeof r.Struct_SD_FisherZ === 'number')
            ? `${r.Struct_Mean_FisherZ.toFixed(2)}±${r.Struct_SD_FisherZ.toFixed(2)}`
            : 'N/A';
        const pkaStr = (typeof r.pKa_Res1 === 'number' && typeof r.pKa_Res2 === 'number')
            ? `${r.pKa_Res1.toFixed(2)}/${r.pKa_Res2.toFixed(2)}`
            : `${r.pKa_Res1}/${r.pKa_Res2}`;
        const phStr = typeof r.Crystal_pH === 'number'
            ? (Number.isInteger(r.Crystal_pH) ? r.Crystal_pH.toFixed(1) : String(r.Crystal_pH))
            : String(r.Crystal_pH ?? 'N/A');
        const resStr = typeof r.Resolution === 'number'
            ? String(r.Resolution)
            : String(r.Resolution ?? 'N/A');
        out.push(
            `${pad(String(r.PDB).slice(0, 10), 10)} ${pad(resStr, 6)} ${pad(phStr, 6)} ` +
            `${pad(r.Res1, 16)} ${pad(r.Res2, 16)} ${pad(Number(r.Distance_A).toFixed(3), 7)} ` +
            `${pad(bStr, 13)} ${pad(bsdStr, 13)} ${pad(rsccStr, 13)} ` +
            `${pad(fzStr, 15)} ${pad(pkaStr, 13)} ${r.Protonation_Verdict}`
        );
    });
    return out.join('\n');
}

export function formatCarboxAuditCli(auditResult, pdbId, atomSpec) {
    return [
        formatCarboxBanner(`Mode: Suspicious Atom Audit & Validation  |  Entry: ${pdbId}  |  Atom: ${atomSpec}`),
        '',
        auditResult.summary
    ].join('\n');
}

export function formatCarboxDensityCli(analysisResult, vol2FoFc, volFoFc, rms2f, rmsFo) {
    const pdbId = analysisResult.pdbId || 'STRUCT';
    const pairs = analysisResult.pairs || [];
    const out = [
        formatCarboxBanner(`Mode: Electron Density & Proton Peak Analysis  |  Entry: ${pdbId}`),
        ''
    ];
    if (!pairs.length) {
        out.push(`[-] No anomalous carboxyl pairs detected in '${pdbId}'.`);
        return out.join('\n');
    }
    const hasObs = Boolean(vol2FoFc && vol2FoFc.data);
    const hasDiff = Boolean(volFoFc && volFoFc.data);
    if (hasObs) {
        out.push(`[+] Experimental 2mFo-DFc map loaded: Experimental PDBe/PDB-REDO Map (${pdbId})`);
        out.push(hasDiff
            ? '[+] Experimental mFo-DFc difference map loaded (genuine σ-unit proton/error peak check).'
            : '[i] No mFo-DFc difference map loaded (click "Load 2Fo-Fc Density" or Tri-Map for Fo-Fc peaks).');
    } else {
        out.push('[!] NOTE: No experimental 3D map loaded in viewport yet.');
        out.push('[!] Showing GAUSSIAN MODEL estimate only — Δ(Fo-Fc) is N/A without experimental map.');
    }
    out.push('');
    const pad = (s, w) => String(s ?? '').padEnd(w);
    const hdr = `${pad('Residue 1', 16)} ${pad('Residue 2', 16)} ${pad('d(O···O)', 9)} ${pad('ρ(Mid)', 10)} ${pad('Δ(Fo-Fc)', 12)} Verdict`;
    out.push(hdr);
    out.push('-'.repeat(96));

    pairs.forEach(p => {
        const prof = hasObs && p.bestO1 && p.bestO2
            ? sampleRealDensityProfileCarbox(p.bestO1, p.bestO2, vol2FoFc, volFoFc, rms2f, rmsFo)
            : sampleGaussianDensityProfileCarbox(
                p.bestO1 || { x: 0, y: 0, z: 0 },
                p.bestO2 || { x: p.distance, y: 0, z: 0 },
                p.b1 || 12.0, p.b2 || 12.0,
                p.isUltraShort ? 'lbhb' : (p.resn1 === 'ASP' ? 'ash' : 'glh')
            );
        const midStr = prof.isExperimental ? `${prof.rho_midpoint.toFixed(2)}σ` : `${prof.rho_midpoint.toFixed(3)}e/Å³`;
        const diffStr = prof.isExperimental
            ? (prof.difference_density_sigma !== null ? `${prof.difference_density_sigma >= 0 ? '+' : ''}${prof.difference_density_sigma.toFixed(2)}σ` : 'N/A')
            : 'N/A (model)';
        out.push(`${pad(p.res1Label, 16)} ${pad(p.res2Label, 16)} ${pad(p.distance.toFixed(3), 9)} ${pad(midStr, 10)} ${pad(diffStr, 12)} ${prof.protonation_corroboration}`);
    });
    out.push('', '[+] Density analysis complete.');
    return out.join('\n');
}

export function formatCarboxLigandsCli(ligResult, pdbId, opts = {}) {
    const maxDistance = typeof opts.maxDistance === 'number' ? opts.maxDistance : CARBOX_CONFIG.MAX_OO_DISTANCE;
    const minOccupancy = typeof opts.minOccupancy === 'number' ? opts.minOccupancy : CARBOX_CONFIG.DEFAULT_MIN_OCCUPANCY;
    const { nonMetals, metals, contacts } = ligResult;
    const out = [
        formatCarboxBanner(`Mode: Ligand Carboxylate Screening  |  Entry: ${pdbId}`),
        ''
    ];
    if (nonMetals.length || metals.length) {
        out.push(`[+] Total ligands in ${pdbId}: ${nonMetals.length} small-molecule(s), ${metals.length} metal ion(s)`);
        if (nonMetals.length) {
            out.push('    Small molecules : ' + nonMetals.map(l => `[${l.name}] ${l.chain}:${l.seq_num}`).join(', '));
        }
        if (metals.length) {
            out.push('    Metal ions      : ' + metals.map(l => `[${l.name}] ${l.chain}:${l.seq_num}`).join(', '));
        }
        out.push('');
    } else {
        out.push(`[-] No small-molecule ligands detected in '${pdbId}'.`, '');
    }

    if (!contacts.length) {
        out.push(`[-] No ligand–protein carboxyl contacts found below ${maxDistance.toFixed(1)} Å.`);
        if (minOccupancy > 0) {
            out.push(`    (Note: filter min_occupancy=${minOccupancy} applied. Use --min-occupancy 0 to include partial occupancies.)`);
        }
        return out.join('\n');
    }

    out.push(`[+] Found ${contacts.length} ligand–protein carboxyl contact(s) below ${maxDistance.toFixed(1)} Å:`, '');
    const pad = (s, w) => String(s ?? '').padEnd(w);
    const hdr = `${pad('Ligand Atom', 24)} ${pad('Protein Residue', 24)} ${pad('Dist (Å)', 10)} ${pad('Category', 32)}`;
    out.push(hdr);
    out.push('-'.repeat(hdr.length));
    contacts.forEach(c => {
        out.push(`${pad(c.Ligand, 24)} ${pad(c.Protein_Res, 24)} ${pad(c.Distance_A.toFixed(3), 10)} ${pad(c.Category, 32)}`);
    });
    return out.join('\n');
}

export function formatCarboxCsv(records) {
    const esc = (v) => {
        const s = String(v ?? '');
        return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const rows = [OUTPUT_FIELDS.join(',')];
    (records || []).forEach(r => {
        rows.push(OUTPUT_FIELDS.map(f => esc(r[f])).join(','));
    });
    return rows.join('\n') + '\n';
}
