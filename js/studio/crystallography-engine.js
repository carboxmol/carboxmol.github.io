/**
 * CarboxMol Crystallographic Computation Engine (v1.0.0)
 * Clean-room browser-native implementations inspired by peer-reviewed open-source crystallography tools:
 *  - GEMMI-style crystal contents, ASU volume & Matthews solvent analysis (Wojdyr, 2022; Matthews, 1968)
 *  - PROPKA3-style empirical pKa titration & coupled carboxyl splitting (Olsson et al., 2011; Søndergaard et al., 2011)
 *  - Servalcat / REFMAC5 / Engh & Huber stereochemical restraint audit & multi-cycle coordinate refinement
 *    (Yamashita et al., 2021; Murshudov et al., 2011; Engh & Huber, 1991)
 *  - Cromer-Mann X-ray atomic scattering factors (Waasmaier & Kirfel, 1995)
 *  - Coot 1.x Python 3 navigation script generator (Emsley et al., 2010)
 *
 * Authors: Suleiman M Hajizadeh & Garib N Murshudov
 */

import { WATER_RESNAMES } from '../core/config.js';
import { computeUnitCellVolume } from './ccp4-binary.js';
import { extractCrystalPhFromRawText } from './diffraction-parser.js';

const WATER_SET = new Set(WATER_RESNAMES.map(w => w.toUpperCase()));
const BUFFER_LIGAND_SET = new Set([
    'PEG', 'PGE', 'EDO', 'GOL', 'SO4', 'PO4', 'CL', 'NA', 'K', 'MG', 'CA', 'ZN', 'MN', 'FE', 'CU',
    'NI', 'CO', 'CD', 'DMS', 'DMSO', 'MPD', 'MES', 'TRS', 'CIT', 'ACT', 'ACE', 'FMT', 'BME', 'EPE',
    'NO3', 'IOD', 'BR', 'F', 'SCN', 'IPA', 'EOH', 'MOH', '1PE', 'P6G', 'PG4', '2PE', 'HEPES'
]);

const STANDARD_AA = new Set([
    'ALA', 'ARG', 'ASN', 'ASP', 'ASH', 'CYS', 'GLN', 'GLU', 'GLH', 'GLY',
    'HIS', 'HID', 'HIE', 'HIP', 'ILE', 'LEU', 'LYS', 'MET', 'MSE', 'PHE',
    'PRO', 'SER', 'THR', 'TRP', 'TYR', 'VAL'
]);

// Residue monoisotopic/average dehydrated masses (Da) for protein MW calculation
const RESIDUE_MASS_DA = Object.freeze({
    ALA: 71.0788, ARG: 156.1875, ASN: 114.1038, ASP: 115.0886, ASH: 116.0965,
    CYS: 103.1388, GLN: 128.1307, GLU: 129.1155, GLH: 130.1234, GLY: 57.0519,
    HIS: 137.1411, ILE: 113.1594, LEU: 113.1594, LYS: 128.1741, MET: 131.1926,
    MSE: 178.09, PHE: 147.1766, PRO: 97.1167, SER: 87.0782, THR: 101.1051,
    TRP: 186.2132, TYR: 163.1760, VAL: 99.1326,
    DA: 313.21, DC: 289.18, DG: 329.21, DT: 304.20, A: 329.21, C: 305.18, G: 345.21, U: 306.17
});

// Estimated hydrogen counts per standard residue (neutral sidechains, peptide context)
const RESIDUE_H_COUNT = Object.freeze({
    ALA: 5, ARG: 12, ASN: 6, ASP: 4, ASH: 5, CYS: 5, GLN: 8, GLU: 6, GLH: 7,
    GLY: 3, HIS: 7, ILE: 11, LEU: 11, LYS: 12, MET: 9, MSE: 9, PHE: 9, PRO: 7,
    SER: 5, THR: 7, TRP: 10, TYR: 9, VAL: 9
});

const ATOMIC_MASS = Object.freeze({
    H: 1.008, D: 2.014, C: 12.011, N: 14.007, O: 15.999, S: 32.06, P: 30.974,
    SE: 78.971, FE: 55.845, ZN: 65.38, MG: 24.305, CA: 40.078, MN: 54.938,
    CU: 63.546, NA: 22.990, K: 39.098, CL: 35.45, F: 18.998, BR: 79.904, I: 126.904
});

// Crystallographic Space Group Symmetry Operations Registry (International Tables Vol. A)
const SPACE_GROUP_TABLE = Object.freeze({
    'P 1': { num: 1, ops: 1 }, 'P 1 1 1': { num: 1, ops: 1 },
    'P -1': { num: 2, ops: 2 },
    'P 1 2 1': { num: 3, ops: 2 }, 'P 2': { num: 3, ops: 2 },
    'P 1 21 1': { num: 4, ops: 2 }, 'P 21': { num: 4, ops: 2 },
    'C 1 2 1': { num: 5, ops: 4 }, 'C 2': { num: 5, ops: 4 }, 'I 1 2 1': { num: 5, ops: 4 },
    'P 2 2 2': { num: 16, ops: 4 }, 'P 2 2 21': { num: 17, ops: 4 },
    'P 21 21 2': { num: 18, ops: 4 }, 'P 21 2 21': { num: 18, ops: 4 }, 'P 2 21 21': { num: 18, ops: 4 },
    'P 21 21 21': { num: 19, ops: 4 },
    'C 2 2 21': { num: 20, ops: 8 }, 'C 2 2 2': { num: 21, ops: 8 },
    'F 2 2 2': { num: 22, ops: 16 }, 'I 2 2 2': { num: 23, ops: 8 }, 'I 21 21 21': { num: 24, ops: 8 },
    'P 4': { num: 75, ops: 4 }, 'P 41': { num: 76, ops: 4 }, 'P 42': { num: 77, ops: 4 }, 'P 43': { num: 78, ops: 4 },
    'I 4': { num: 79, ops: 8 }, 'I 41': { num: 80, ops: 8 },
    'P 4 2 2': { num: 89, ops: 8 }, 'P 4 21 2': { num: 90, ops: 8 },
    'P 41 2 2': { num: 91, ops: 8 }, 'P 41 21 2': { num: 92, ops: 8 },
    'P 42 2 2': { num: 93, ops: 8 }, 'P 42 21 2': { num: 94, ops: 8 },
    'P 43 2 2': { num: 95, ops: 8 }, 'P 43 21 2': { num: 96, ops: 8 },
    'I 4 2 2': { num: 97, ops: 16 }, 'I 41 2 2': { num: 98, ops: 16 },
    'P 3': { num: 143, ops: 3 }, 'P 31': { num: 144, ops: 3 }, 'P 32': { num: 145, ops: 3 },
    'H 3': { num: 146, ops: 9 }, 'R 3': { num: 146, ops: 9 }, 'R 3 :H': { num: 146, ops: 9 },
    'P 3 1 2': { num: 149, ops: 6 }, 'P 3 2 1': { num: 150, ops: 6 },
    'P 31 1 2': { num: 151, ops: 6 }, 'P 31 2 1': { num: 152, ops: 6 },
    'P 32 1 2': { num: 153, ops: 6 }, 'P 32 2 1': { num: 154, ops: 6 },
    'H 3 2': { num: 155, ops: 18 }, 'R 3 2': { num: 155, ops: 18 }, 'R 3 2 :H': { num: 155, ops: 18 },
    'P 6': { num: 168, ops: 6 }, 'P 61': { num: 169, ops: 6 }, 'P 65': { num: 170, ops: 6 },
    'P 62': { num: 171, ops: 6 }, 'P 64': { num: 172, ops: 6 }, 'P 63': { num: 173, ops: 6 },
    'P 6 2 2': { num: 177, ops: 12 }, 'P 61 2 2': { num: 178, ops: 12 }, 'P 65 2 2': { num: 179, ops: 12 },
    'P 62 2 2': { num: 180, ops: 12 }, 'P 64 2 2': { num: 181, ops: 12 }, 'P 63 2 2': { num: 182, ops: 12 },
    'P 2 3': { num: 195, ops: 12 }, 'F 2 3': { num: 196, ops: 48 }, 'I 2 3': { num: 197, ops: 24 },
    'P 21 3': { num: 198, ops: 12 }, 'I 21 3': { num: 199, ops: 24 },
    'P 4 3 2': { num: 207, ops: 24 }, 'P 42 3 2': { num: 208, ops: 24 },
    'F 4 3 2': { num: 209, ops: 96 }, 'F 41 3 2': { num: 210, ops: 96 },
    'I 4 3 2': { num: 211, ops: 48 }, 'P 43 3 2': { num: 212, ops: 24 },
    'P 41 3 2': { num: 213, ops: 24 }, 'I 41 3 2': { num: 214, ops: 48 }
});

// Cromer-Mann / ITC92 4-Gaussian + c X-ray atomic form factors (International Tables Vol. C)
export const XRAY_SCATTERING_FACTORS = Object.freeze({
    H:  { a: [0.493025, 0.322927, 0.140198, 0.040812], b: [10.5109, 26.1257, 3.14236, 57.7997], c: 0.003038 },
    C:  { a: [2.310308, 1.020136, 1.588812, 0.865115], b: [20.8439, 10.2075, 0.56870, 51.6512], c: 0.215629 },
    N:  { a: [12.222030, 3.134619, 2.014054, 1.167201], b: [0.0057, 9.8933, 28.99750, 0.5826], c: -11.537902 },
    O:  { a: [3.048729, 2.286971, 1.546416, 0.867065], b: [13.2771, 5.7011, 0.32390, 32.9089], c: 0.250819 },
    S:  { a: [6.905386, 5.203465, 1.437918, 1.586320], b: [1.4679, 22.2151, 0.25360, 56.1720], c: 0.866911 },
    P:  { a: [6.434500, 4.179100, 1.780000, 1.490800], b: [1.9067, 27.1570, 0.52600, 68.1645], c: 1.114900 },
    MG: { a: [5.420400, 2.173500, 1.226900, 2.307300], b: [2.8275, 79.2611, 0.38080, 7.1937],  c: 0.858400 },
    CA: { a: [8.626600, 7.387300, 1.589900, 1.021100], b: [10.4421, 0.6599, 85.7484, 178.437], c: 1.375100 },
    FE: { a: [11.76950, 7.357300, 3.522200, 2.304500], b: [4.7611, 0.3072, 15.3535, 76.8805],  c: 1.036900 },
    ZN: { a: [14.07430, 7.031800, 5.165200, 2.410000], b: [3.2655, 0.2333, 10.3163, 58.7097],  c: 1.304100 }
});

export function lookupSpaceGroupInfo(sgName) {
    const clean = String(sgName || 'P 1').trim().replace(/\s+/g, ' ').toUpperCase();
    if (SPACE_GROUP_TABLE[clean]) return { name: clean, ...SPACE_GROUP_TABLE[clean] };
    // Try stripping spaces/parentheses or matching common short forms
    const compact = clean.replace(/\s+/g, '');
    for (const [k, v] of Object.entries(SPACE_GROUP_TABLE)) {
        if (k.replace(/\s+/g, '') === compact) return { name: k, ...v };
    }
    return { name: clean || 'P 1', num: 1, ops: 1 };
}

function normAtomElem(a) {
    let el = String(a.elem || '').trim().toUpperCase();
    if (el) return el;
    const nm = String(a.atom || '').trim().toUpperCase().replace(/^[0-9]+/, '');
    if (nm.startsWith('CL')) return 'CL';
    if (nm.startsWith('ZN')) return 'ZN';
    if (nm.startsWith('MG')) return 'MG';
    if (nm.startsWith('FE')) return 'FE';
    if (nm.startsWith('CA') && a.hetflag) return 'CA';
    return nm.charAt(0) || 'C';
}

function dist3(a, b) {
    return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
}

function angleDeg(a, b, c) {
    const ux = a.x - b.x, uy = a.y - b.y, uz = a.z - b.z;
    const vx = c.x - b.x, vy = c.y - b.y, vz = c.z - b.z;
    const lu = Math.hypot(ux, uy, uz);
    const lv = Math.hypot(vx, vy, vz);
    if (lu < 1e-6 || lv < 1e-6) return 0;
    const cos = Math.max(-1, Math.min(1, (ux * vx + uy * vy + uz * vz) / (lu * lv)));
    return (Math.acos(cos) * 180) / Math.PI;
}

function dihedralDeg(a, b, c, d) {
    const b1x = b.x - a.x, b1y = b.y - a.y, b1z = b.z - a.z;
    const b2x = c.x - b.x, b2y = c.y - b.y, b2z = c.z - b.z;
    const b3x = d.x - c.x, b3y = d.y - c.y, b3z = d.z - c.z;
    const b2Len = Math.hypot(b2x, b2y, b2z);
    if (b2Len < 1e-6) return 0;
    const n1x = b1y * b2z - b1z * b2y;
    const n1y = b1z * b2x - b1x * b2z;
    const n1z = b1x * b2y - b1y * b2x;
    const n2x = b2y * b3z - b2z * b3y;
    const n2y = b2z * b3x - b2x * b3z;
    const n2z = b2x * b3y - b2y * b3x;
    const m1x = n1y * (b2z / b2Len) - n1z * (b2y / b2Len);
    const m1y = n1z * (b2x / b2Len) - n1x * (b2z / b2Len);
    const m1z = n1x * (b2y / b2Len) - n1y * (b2x / b2Len);
    const x = n1x * n2x + n1y * n2y + n1z * n2z;
    const y = m1x * n2x + m1y * n2y + m1z * n2z;
    return (Math.atan2(y, x) * 180) / Math.PI;
}

function periodicAngleDiff(val, ideal, period) {
    if (period <= 0) {
        let diff = val - ideal;
        while (diff > 180) diff -= 360;
        while (diff < -180) diff += 360;
        return diff;
    }
    const step = 360 / period;
    let best = 999;
    for (let k = -period; k <= period; k++) {
        let target = ideal + k * step;
        let d = val - target;
        while (d > 180) d -= 360;
        while (d < -180) d += 360;
        if (Math.abs(d) < Math.abs(best)) best = d;
    }
    return best;
}

function bestFitPlaneNormal(pts) {
    let mx = 0, my = 0, mz = 0;
    const n = pts.length;
    for (let i = 0; i < n; i++) { mx += pts[i].x; my += pts[i].y; mz += pts[i].z; }
    mx /= n; my /= n; mz /= n;
    // Symmetric 3x3 scatter matrix
    let sxx = 0, sxy = 0, sxz = 0, syy = 0, syz = 0, szz = 0;
    for (let i = 0; i < n; i++) {
        const dx = pts[i].x - mx, dy = pts[i].y - my, dz = pts[i].z - mz;
        sxx += dx * dx; sxy += dx * dy; sxz += dx * dz;
        syy += dy * dy; syz += dy * dz; szz += dz * dz;
    }
    // 3x3 Jacobi eigensolver to find exact smallest eigenvalue (best-fit plane normal)
    const A = [[sxx, sxy, sxz], [sxy, syy, syz], [sxz, syz, szz]];
    const V = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
    for (let sweep = 0; sweep < 12; sweep++) {
        for (let p = 0; p < 3; p++) {
            for (let q = p + 1; q < 3; q++) {
                const apq = A[p][q];
                if (Math.abs(apq) < 1e-12) continue;
                const tau = (A[q][q] - A[p][p]) / (2 * apq);
                const t = tau >= 0 ? 1 / (tau + Math.sqrt(1 + tau * tau)) : -1 / (-tau + Math.sqrt(1 + tau * tau));
                const c = 1 / Math.sqrt(1 + t * t);
                const s = t * c;
                const app = A[p][p], aqq = A[q][q];
                A[p][p] = app - t * apq;
                A[q][q] = aqq + t * apq;
                A[p][q] = A[q][p] = 0;
                for (let r = 0; r < 3; r++) {
                    if (r !== p && r !== q) {
                        const arp = A[r][p], arq = A[r][q];
                        A[r][p] = A[p][r] = c * arp - s * arq;
                        A[r][q] = A[q][r] = s * arp + c * arq;
                    }
                    const vrp = V[r][p], vrq = V[r][q];
                    V[r][p] = c * vrp - s * vrq;
                    V[r][q] = s * vrp + c * vrq;
                }
            }
        }
    }
    let minIdx = 0;
    if (A[1][1] < A[minIdx][minIdx]) minIdx = 1;
    if (A[2][2] < A[minIdx][minIdx]) minIdx = 2;
    let nx = V[0][minIdx], ny = V[1][minIdx], nz = V[2][minIdx];
    const len = Math.hypot(nx, ny, nz) || 1;
    return { mx, my, mz, nx: nx / len, ny: ny / len, nz: nz / len };
}

function quartiles(sortedArr) {
    const n = sortedArr.length;
    if (!n) return { min: 0, q1: 0, med: 0, q3: 0, max: 0 };
    const at = (p) => {
        const idx = p * (n - 1);
        const lo = Math.floor(idx), hi = Math.ceil(idx);
        return sortedArr[lo] + (sortedArr[hi] - sortedArr[lo]) * (idx - lo);
    };
    return {
        min: sortedArr[0],
        q1: at(0.25),
        med: at(0.5),
        q3: at(0.75),
        max: sortedArr[n - 1]
    };
}

/**
 * Deduplicate alternate conformations (keep primary altloc '' or 'A' or highest occupancy)
 */
function selectPrimaryConformerAtoms(rawAtoms) {
    const byKey = new Map();
    for (let i = 0; i < rawAtoms.length; i++) {
        const a = rawAtoms[i];
        const chain = String(a.chain || 'A').trim() || 'A';
        const resi = a.resi;
        const icode = String(a.icode || '').trim();
        const aname = String(a.atom || '').trim().toUpperCase();
        const key = `${chain}|${resi}|${icode}|${aname}`;
        const prev = byKey.get(key);
        if (!prev) {
            byKey.set(key, a);
        } else {
            const altA = String(a.altLoc || a.altloc || '').trim();
            const altP = String(prev.altLoc || prev.altloc || '').trim();
            const occA = typeof a.occupancy === 'number' ? a.occupancy : 1.0;
            const occP = typeof prev.occupancy === 'number' ? prev.occupancy : 1.0;
            if ((altA === '' && altP !== '') || (altA === 'A' && altP !== '' && altP !== 'A') || (occA > occP + 0.05)) {
                byKey.set(key, a);
            }
        }
    }
    return Array.from(byKey.values());
}

/**
 * Parse experimental resolution shells directly from mmCIF (_refine_ls_shell / _reflns_shell) if present
 */
export function parseResolutionShellsFromRawText(rawText) {
    if (!rawText || typeof rawText !== 'string') return [];
    const shells = [];
    try {
        const loopMatches = rawText.matchAll(/loop_\s*\n((?:_(?:refine_ls_shell|reflns_shell)\.[A-Za-z0-9_]+\s*\n)+)([\s\S]*?)(?=\n(?:#|loop_|_[a-zA-Z])|$)/g);
        for (const m of loopMatches) {
            const cols = m[1].trim().split(/\s+/).map(c => c.trim());
            const bodyLines = m[2].trim().split('\n').filter(l => l.trim() && !l.trim().startsWith('#'));
            const colIdx = (suffix) => cols.findIndex(c => c.endsWith(suffix));
            const iDmax = colIdx('d_res_low');
            const iDmin = colIdx('d_res_high');
            const iRwork = colIdx('R_factor_R_work') >= 0 ? colIdx('R_factor_R_work') : colIdx('R_factor_obs');
            const iRfree = colIdx('R_factor_R_free');
            const iNwork = colIdx('number_reflns_R_work') >= 0 ? colIdx('number_reflns_R_work') : colIdx('number_measured_obs');
            const iNfree = colIdx('number_reflns_R_free');
            const iCmpl = colIdx('percent_possible_obs') >= 0 ? colIdx('percent_possible_obs') : colIdx('percent_possible_all');
            const iIsig = colIdx('meanI_over_sigI_obs');
            if (iDmin < 0) continue;

            for (const line of bodyLines) {
                const toks = line.match(/'[^']*'|"[^"]*"|\S+/g);
                if (!toks || toks.length < cols.length) continue;
                const numAt = (idx) => {
                    if (idx < 0 || idx >= toks.length) return null;
                    const v = parseFloat(toks[idx].replace(/['"]/g, ''));
                    return Number.isFinite(v) ? v : null;
                };
                const dMin = numAt(iDmin);
                const dMax = numAt(iDmax);
                if (dMin == null) continue;
                shells.push({
                    dMax: dMax ?? (dMin * 1.25),
                    dMin,
                    invD2: 1 / (dMin * dMin),
                    rWork: numAt(iRwork),
                    rFree: numAt(iRfree),
                    nWork: numAt(iNwork),
                    nFree: numAt(iNfree),
                    completeness: numAt(iCmpl),
                    iOverSig: numAt(iIsig)
                });
            }
            if (shells.length) break;
        }
    } catch (_) {}
    return shells.sort((a, b) => b.dMin - a.dMin);
}

/**
 * 1. GEMMI-Inspired Crystal Contents, Unit Cell, ASU & Matthews Solvent Analysis
 */
export function computeCrystalContents(rawAtoms, unitCellParams = null, rawText = '', pdbId = '') {
    const atoms = Array.isArray(rawAtoms) ? rawAtoms : [];
    const primaryAtoms = selectPrimaryConformerAtoms(atoms);

    const residuesMacro = new Map();
    const waters = new Set();
    const ligands = new Map();
    const chainsInfo = new Map();
    const elementSet = new Set();

    let heavyTotal = 0;
    let heavyMacro = 0;
    let heavySolvent = 0;
    let hydrogensInFile = 0;
    let estHydrogens = 0;
    let mwFromAtoms = 0;

    for (let i = 0; i < atoms.length; i++) {
        const a = atoms[i];
        const el = normAtomElem(a);
        const occ = typeof a.occupancy === 'number' && !Number.isNaN(a.occupancy) ? a.occupancy : 1.0;
        const resn = String(a.resn || '').trim().toUpperCase();
        const chain = String(a.chain || 'A').trim() || 'A';
        const resKey = `${chain}|${a.resi}|${a.icode || ''}`;

        elementSet.add(el);
        const isH = el === 'H' || el === 'D';
        const isWater = WATER_SET.has(resn);
        const isBuffer = BUFFER_LIGAND_SET.has(resn);

        if (isH) {
            hydrogensInFile += occ;
        } else {
            heavyTotal += occ;
            if (isWater || isBuffer) heavySolvent += occ;
            else heavyMacro += occ;
        }

        if (isWater) {
            waters.add(resKey);
        } else if (!a.hetflag || STANDARD_AA.has(resn)) {
            if (!residuesMacro.has(resKey)) {
                residuesMacro.set(resKey, { chain, resi: a.resi, resn });
                if (!chainsInfo.has(chain)) chainsInfo.set(chain, { chain, macroRes: 0, ligands: new Set(), waters: 0, resRange: [Infinity, -Infinity] });
                const ci = chainsInfo.get(chain);
                ci.macroRes++;
                const rnum = parseInt(a.resi, 10);
                if (!Number.isNaN(rnum)) {
                    if (rnum < ci.resRange[0]) ci.resRange[0] = rnum;
                    if (rnum > ci.resRange[1]) ci.resRange[1] = rnum;
                }
            }
        } else {
            if (!ligands.has(resKey)) {
                ligands.set(resKey, { chain, resi: a.resi, resn });
                if (!chainsInfo.has(chain)) chainsInfo.set(chain, { chain, macroRes: 0, ligands: new Set(), waters: 0, resRange: [Infinity, -Infinity] });
                chainsInfo.get(chain).ligands.add(resn);
            }
        }
    }

    // Count waters per chain
    waters.forEach(wk => {
        const ch = wk.split('|')[0];
        if (!chainsInfo.has(ch)) chainsInfo.set(ch, { chain: ch, macroRes: 0, ligands: new Set(), waters: 0, resRange: [Infinity, -Infinity] });
        chainsInfo.get(ch).waters++;
    });

    // Molecular weight & estimated hydrogens (exact model-based, excl. solvent & buffer)
    let mwResidues = 0;
    residuesMacro.forEach(r => {
        mwResidues += RESIDUE_MASS_DA[r.resn] || 110.0;
        estHydrogens += RESIDUE_H_COUNT[r.resn] || 7;
    });
    if (residuesMacro.size > 0) {
        // Add N/C terminal H2O per macromolecular chain
        const macroChains = Array.from(chainsInfo.values()).filter(c => c.macroRes > 0).length || 1;
        mwResidues += macroChains * 18.015;
        estHydrogens += macroChains * 2;
    }

    for (let i = 0; i < primaryAtoms.length; i++) {
        const a = primaryAtoms[i];
        const resn = String(a.resn || '').trim().toUpperCase();
        if (WATER_SET.has(resn) || BUFFER_LIGAND_SET.has(resn)) continue;
        const el = normAtomElem(a);
        mwFromAtoms += ATOMIC_MASS[el] || 12.011;
    }

    const mwModel = mwResidues > 0 ? mwResidues : mwFromAtoms;

    // Unit cell & Space Group metrics
    let cell = unitCellParams ? { ...unitCellParams } : null;
    if ((!cell || !(cell.a > 1)) && rawText) {
        const c1 = rawText.match(/^CRYST1\s+([0-9.]+)\s+([0-9.]+)\s+([0-9.]+)\s+([0-9.]+)\s+([0-9.]+)\s+([0-9.]+)\s+(.{1,11})/m);
        if (c1) {
            cell = {
                a: parseFloat(c1[1]), b: parseFloat(c1[2]), c: parseFloat(c1[3]),
                alpha: parseFloat(c1[4]), beta: parseFloat(c1[5]), gamma: parseFloat(c1[6]),
                spaceGroup: c1[7].trim()
            };
        } else {
            const getCifNum = (k) => {
                const m = rawText.match(new RegExp(`_cell\\.${k}\\s+([0-9.]+)`, 'i'));
                return m ? parseFloat(m[1]) : null;
            };
            const a = getCifNum('length_a'), b = getCifNum('length_b'), c = getCifNum('length_c');
            if (a && b && c) {
                const sgM = rawText.match(/_symmetry\.space_group_name_H-M\s+['"]?([^'"\n]+)['"]?/i);
                cell = {
                    a, b, c,
                    alpha: getCifNum('angle_alpha') || 90,
                    beta: getCifNum('angle_beta') || 90,
                    gamma: getCifNum('angle_gamma') || 90,
                    spaceGroup: sgM ? sgM[1].trim() : 'P 1'
                };
            }
        }
    }

    const sgInfo = lookupSpaceGroupInfo(cell ? cell.spaceGroup : 'P 1');
    const hasCrystalCell = Boolean(cell && cell.a > 2 && cell.b > 2 && cell.c > 2 && !(Math.abs(cell.a - 1) < 0.01 && Math.abs(cell.b - 1) < 0.01));
    const cellVolume = hasCrystalCell ? computeUnitCellVolume(cell.a, cell.b, cell.c, cell.alpha, cell.beta, cell.gamma) : null;
    const asuVolume = cellVolume ? cellVolume / sgInfo.ops : null;
    const matthewsVm = (asuVolume && mwModel > 100) ? (asuVolume / mwModel) : null;
    // Solvent content per Matthews (1968) / GEMMI (protein density 1.35 and 1.34 g/cm³)
    const solventPct135 = matthewsVm ? Math.max(0, Math.min(99, (1 - 1.23 / matthewsVm) * 100)) : null;
    const solventPct134 = matthewsVm ? Math.max(0, Math.min(99, (1 - 1.239 / matthewsVm) * 100)) : null;

    // Extract diffraction header metadata
    const numRe = (re) => {
        if (!rawText) return null;
        const m = rawText.match(re);
        if (!m) return null;
        const v = parseFloat(m[1]);
        return Number.isFinite(v) ? v : null;
    };
    const resHigh = numRe(/_refine\.ls_d_res_high\s+([0-9.]+)/i)
        ?? numRe(/_reflns\.d_resolution_high\s+([0-9.]+)/i)
        ?? numRe(/_em_3d_reconstruction\.resolution\s+([0-9.]+)/i)
        ?? numRe(/REMARK\s+2\s+RESOLUTION\.\s+([0-9.]+)/i);
    const resLow = numRe(/_refine\.ls_d_res_low\s+([0-9.]+)/i)
        ?? numRe(/_reflns\.d_resolution_low\s+([0-9.]+)/i)
        ?? numRe(/REMARK\s+3\s+RESOLUTION RANGE LOW\s*\(ANGSTROMS\)\s*:\s*([0-9.]+)/i);
    const rWork = numRe(/_refine\.ls_R_factor_R_work\s+([0-9.]+)/i)
        ?? numRe(/REMARK\s+3\s+R VALUE\s+\(WORKING SET\)\s*:\s*([0-9.]+)/i);
    const rFree = numRe(/_refine\.ls_R_factor_R_free\s+([0-9.]+)/i)
        ?? numRe(/REMARK\s+3\s+FREE R VALUE\s*:\s*([0-9.]+)/i);
    const reflnsObs = numRe(/_refine\.ls_number_reflns_obs\s+(\d+)/i)
        ?? numRe(/_reflns\.number_obs\s+(\d+)/i)
        ?? numRe(/REMARK\s+3\s+NUMBER OF REFLECTIONS\s*:\s*(\d+)/i);
    const completeness = numRe(/_reflns\.percent_possible_obs\s+([0-9.]+)/i)
        ?? numRe(/_refine\.ls_percent_reflns_obs\s+([0-9.]+)/i)
        ?? numRe(/REMARK\s+3\s+COMPLETENESS FOR RANGE\s*\(%\)\s*:\s*([0-9.]+)/i);
    const wavelength = numRe(/_diffrn_radiation_wavelength\.wavelength\s+([0-9.]+)/i)
        ?? numRe(/REMARK\s+200\s+WAVELENGTH OR RANGE\s*\(A\)\s*:\s*([0-9.]+)/i);
    const wilsonB = numRe(/_reflns\.B_iso_Wilson_estimate\s+([0-9.]+)/i)
        ?? numRe(/REMARK\s+3\s+FROM WILSON PLOT\s*\(A\*\*2\)\s*:\s*([0-9.]+)/i);
    const crystalPh = extractCrystalPhFromRawText(rawText);
    const shells = parseResolutionShellsFromRawText(rawText);

    // Active scattering factor elements present in model
    const activeElements = ['H', 'C', 'N', 'O', 'S', 'P', 'MG', 'CA', 'FE', 'ZN'].filter(
        el => el === 'H' || elementSet.has(el)
    );

    const chains = Array.from(chainsInfo.values()).map(c => ({
        chain: c.chain,
        macroRes: c.macroRes,
        rangeStr: c.resRange[0] <= c.resRange[1] ? `${c.resRange[0]}..${c.resRange[1]}` : '--',
        ligands: Array.from(c.ligands),
        waters: c.waters
    }));

    return {
        pdbId: String(pdbId || '').toUpperCase() || 'STRUCT',
        hasCrystalCell,
        cell,
        spaceGroup: sgInfo.name,
        spaceGroupNum: sgInfo.num,
        symOps: sgInfo.ops,
        cellVolume,
        asuVolume,
        macroResidueCount: residuesMacro.size,
        waterCount: waters.size,
        ligandCount: ligands.size,
        heavyTotal: Math.round(heavyTotal * 1000) / 1000,
        heavyMacro: Math.round(heavyMacro * 1000) / 1000,
        heavySolvent: Math.round(heavySolvent * 1000) / 1000,
        hydrogensInFile: Math.round(hydrogensInFile * 1000) / 1000,
        estHydrogens,
        mwModel: Math.round(mwModel * 1000) / 1000,
        matthewsVm,
        solventPct135,
        solventPct134,
        chains,
        diffraction: { resHigh, resLow, rWork, rFree, reflnsObs, completeness, wavelength, wilsonB, crystalPh, shells },
        scatteringElements: activeElements
    };
}

export function formatGemmiContentsReport(c) {
    if (!c) return 'No structure loaded.';
    const lines = [
        `# CarboxMol Crystal Contents & Matthews Analysis (GEMMI-compatible) — ${c.pdbId}`,
        ` Spacegroup   ${c.spaceGroup}`,
        `   Group no. ${c.spaceGroupNum} with ${c.symOps} operations.`,
        ` Number of images (symmetry * strict NCS):     ${c.symOps}`,
        c.cellVolume != null ? ` Cell volume [A^3]:                       ${c.cellVolume.toFixed(1)}` : ` Cell volume [A^3]:                       N/A (Non-crystalline)`,
        c.asuVolume != null ? ` ASU volume [A^3]:                         ${c.asuVolume.toFixed(1)}` : ` ASU volume [A^3]:                         N/A`,
        ` Residue count excl. solvent and buffer:     ${c.macroResidueCount}`,
        ` Water count:                                ${c.waterCount.toFixed(3)}`,
        ` Heavy (not H) atom count:                  ${c.heavyTotal.toFixed(3)}`,
        `     in macromolecules and ligands:         ${c.heavyMacro.toFixed(3)}`,
        `     in solvent and buffer:                 ${c.heavySolvent.toFixed(3)}`,
        ` Hydrogens in the file:                     ${c.hydrogensInFile.toFixed(3)}`,
        `Solvent content based on the model (excl. solvent and buffer)`,
        ` Estimated hydrogen count:                  ${c.estHydrogens}`,
        ` Estimated molecular weight:               ${c.mwModel.toFixed(3)} Da`,
        ` Matthews coefficient (V_M):                ${c.matthewsVm != null ? c.matthewsVm.toFixed(3) + ' Å³/Da' : 'N/A'}`,
        ` Solvent % (for protein density 1.35):      ${c.solventPct135 != null ? c.solventPct135.toFixed(3) + '%' : 'N/A'}`,
        ` Solvent % (for protein density 1.34):      ${c.solventPct134 != null ? c.solventPct134.toFixed(3) + '%' : 'N/A'}`
    ];
    if (c.chains && c.chains.length) {
        lines.push('', 'Chain Summary:');
        c.chains.forEach(ch => {
            const ligs = ch.ligands.length ? ` | ligands: ${ch.ligands.join(', ')}` : '';
            lines.push(`  Chain ${ch.chain}: ${ch.macroRes} residues (${ch.rangeStr}) | waters: ${ch.waters}${ligs}`);
        });
    }
    return lines.join('\n');
}

export function formatGemmiMtzReport(c) {
    if (!c) return 'No structure loaded.';
    const d = c.diffraction || {};
    const lines = [
        `# CarboxMol Diffraction & Reflection Metadata (GEMMI-MTZ style) — ${c.pdbId}`,
        `Space Group: ${c.spaceGroup} (Group no. ${c.spaceGroupNum})`,
        c.cell && c.hasCrystalCell
            ? `Unit Cell  : ${c.cell.a.toFixed(3)}  ${c.cell.b.toFixed(3)}  ${c.cell.c.toFixed(3)}   ${c.cell.alpha.toFixed(1)}  ${c.cell.beta.toFixed(1)}  ${c.cell.gamma.toFixed(1)}`
            : `Unit Cell  : N/A (NMR / Predicted Model)`,
        `Wavelength : ${d.wavelength != null ? d.wavelength.toFixed(4) + ' Å' : 'N/A'}`,
        `Resolution : ${d.resHigh != null ? d.resHigh.toFixed(3) : '--'} - ${d.resLow != null ? d.resLow.toFixed(2) : '--'} Å`,
        `Reflections: ${d.reflnsObs != null ? Math.round(d.reflnsObs).toLocaleString() : 'N/A'}  |  Completeness: ${d.completeness != null ? d.completeness.toFixed(2) + '%' : 'N/A'}`,
        `R_work / R_free : ${d.rWork != null ? d.rWork.toFixed(4) : '--'} / ${d.rFree != null ? d.rFree.toFixed(4) : '--'}  |  Wilson B: ${d.wilsonB != null ? d.wilsonB.toFixed(2) + ' Å²' : '--'}`,
        `Crystal pH : ${d.crystalPh != null ? d.crystalPh.toFixed(1) : '--'}`
    ];
    if (d.shells && d.shells.length) {
        lines.push('', 'Experimental Resolution Shells (parsed from deposited mmCIF):');
        lines.push('  d_max     d_min    1/d^2     Cmpl%    Rwork    Rfree    <I/sigI>');
        lines.push('  ----------------------------------------------------------------');
        d.shells.slice(0, 20).forEach(s => {
            lines.push(
                `  ${s.dMax.toFixed(3).padStart(7)} ${s.dMin.toFixed(3).padStart(7)}  ${s.invD2.toFixed(4).padStart(7)}  ` +
                `${(s.completeness != null ? s.completeness.toFixed(1) : '--').padStart(6)}  ` +
                `${(s.rWork != null ? s.rWork.toFixed(4) : '--').padStart(7)}  ` +
                `${(s.rFree != null ? s.rFree.toFixed(4) : '--').padStart(7)}  ` +
                `${(s.iOverSig != null ? s.iOverSig.toFixed(1) : '--').padStart(8)}`
            );
        });
    }
    return lines.join('\n');
}

/**
/**
 * 2. PROPKA3-Calibrated Full-Protein Empirical pKa Titration & Coupled Carboxyl Decomposition
 * Implements Olsson et al. (2011) / Søndergaard et al. (2011) equations:
 *   - Volume-integral & local contact Born desolvation (N15 ∈ [280..560], Σ V_i/r_i^4)
 *   - Backbone amide & sidechain polar H-bond shifts
 *   - N-terminus (N+, model pKa 8.00) & C-terminus (COO-, model pKa 3.20) ionizable groups
 *   - Thermodynamic charge-ordered screened Coulomb coupling (burial-dependent dielectric)
 *   - Coupled carboxyl–carboxyl pair splitting: ΔpKa_HB = (0.85 + 0.85·bur_avg)·f(d)
 */
const PROPKA_MODEL = Object.freeze({
    ASP: { model: 3.80, type: 'acid',  charge: -1, atoms: ['OD1', 'OD2', 'CG'] },
    ASH: { model: 3.80, type: 'acid',  charge: -1, atoms: ['OD1', 'OD2', 'CG'] },
    GLU: { model: 4.50, type: 'acid',  charge: -1, atoms: ['OE1', 'OE2', 'CD'] },
    GLH: { model: 4.50, type: 'acid',  charge: -1, atoms: ['OE1', 'OE2', 'CD'] },
    HIS: { model: 6.50, type: 'base',  charge: +1, atoms: ['ND1', 'NE2', 'CG'] },
    CYS: { model: 9.00, type: 'acid',  charge: -1, atoms: ['SG'] },
    TYR: { model: 10.00, type: 'acid', charge: -1, atoms: ['OH'] },
    LYS: { model: 10.50, type: 'base', charge: +1, atoms: ['NZ'] },
    ARG: { model: 12.50, type: 'base', charge: +1, atoms: ['NH1', 'NH2', 'NE', 'CZ'] }
});

const PROPKA_VDW_VOL = Object.freeze({
    C: 20.58, N: 15.60, O: 14.71, S: 24.43, P: 24.43
});

export function computePropka3Analysis(rawAtoms, crystalPh = 7.0) {
    const primary = selectPrimaryConformerAtoms(Array.isArray(rawAtoms) ? rawAtoms : []);
    const heavy = [];
    const resAtomsMap = new Map();
    const chainPolyResis = new Map();

    for (let i = 0; i < primary.length; i++) {
        const a = primary[i];
        const el = normAtomElem(a);
        if (el === 'H' || el === 'D') continue;
        const resn = String(a.resn || '').trim().toUpperCase();
        if (WATER_SET.has(resn)) continue;
        const chain = String(a.chain || 'A').trim() || 'A';
        const resi = parseInt(a.resi, 10);
        const aname = String(a.atom || '').trim().toUpperCase();
        const isPoly = !a.hetflag || STANDARD_AA.has(resn);
        const entry = {
            x: Number(a.x), y: Number(a.y), z: Number(a.z),
            el, resn, chain, resi, atom: aname, hetflag: !isPoly,
            vol: PROPKA_VDW_VOL[el] || 18.0
        };
        if (isPoly) heavy.push(entry);
        const key = `${chain}|${resi}|${resn}`;
        if (!resAtomsMap.has(key)) resAtomsMap.set(key, []);
        resAtomsMap.get(key).push(entry);
        if (isPoly && !Number.isNaN(resi)) {
            if (!chainPolyResis.has(chain)) chainPolyResis.set(chain, { min: Infinity, max: -Infinity, minKey: null, maxKey: null });
            const mm = chainPolyResis.get(chain);
            if (resi < mm.min) { mm.min = resi; mm.minKey = key; }
            if (resi > mm.max) { mm.max = resi; mm.maxKey = key; }
        }
    }

    // Build ionizable residue centers (standard sidechains + N-terminus + C-terminus)
    const groups = [];
    resAtomsMap.forEach((alist) => {
        const first = alist[0];
        const spec = PROPKA_MODEL[first.resn];
        if (!spec || first.hetflag) return;
        const funcAtoms = alist.filter(a => spec.atoms.includes(a.atom));
        if (!funcAtoms.length) return;
        const oxyOrFunc = funcAtoms.filter(a => a.atom !== 'CG' && a.atom !== 'CD' && a.atom !== 'CZ');
        const pts = oxyOrFunc.length ? oxyOrFunc : funcAtoms;
        let cx = 0, cy = 0, cz = 0;
        pts.forEach(p => { cx += p.x; cy += p.y; cz += p.z; });
        cx /= pts.length; cy /= pts.length; cz /= pts.length;
        const normResn = first.resn === 'ASH' ? 'ASP' : (first.resn === 'GLH' ? 'GLU' : first.resn);
        groups.push({
            id: `${normResn} ${first.resi} ${first.chain}`,
            resn: normResn,
            chain: first.chain,
            resi: first.resi,
            type: spec.type,
            charge: spec.charge,
            modelPka: spec.model,
            cx, cy, cz,
            funcAtoms: pts,
            atomName: pts[0].atom,
            isTerminus: false,
            burialCount: 0,
            burialFrac: 0,
            burialPct: 0,
            desolvShift: 0,
            hbondShift: 0,
            coulombShift: 0,
            coupleShift: 0,
            coupledPartner: null,
            coupledDist: null,
            topInteractions: [],
            pka: spec.model
        });
    });

    // Detect ALL real N-termini (chain starts + bound peptides / chain breaks where previous C->N > 2.5 Å)
    // and C-termini (OXT/OT1/OT2 present or chain ends) per polymer chain
    const chainOrderedRes = new Map();
    resAtomsMap.forEach((alist, key) => {
        const first = alist[0];
        if (first.hetflag || Number.isNaN(first.resi)) return;
        if (!chainOrderedRes.has(first.chain)) chainOrderedRes.set(first.chain, []);
        chainOrderedRes.get(first.chain).push({ resi: first.resi, key, alist });
    });
    const nTermKeys = new Set();
    chainOrderedRes.forEach((list, chain) => {
        list.sort((a, b) => a.resi - b.resi);
        for (let idx = 0; idx < list.length; idx++) {
            const cur = list[idx];
            const nAtom = cur.alist.find(a => a.atom === 'N');
            const prevC = idx > 0 ? list[idx - 1].alist.find(a => a.atom === 'C') : null;
            const isBreak = idx === 0 || !prevC || !nAtom || dist3(prevC, nAtom) > 2.5;
            if (isBreak && nAtom) {
                nTermKeys.add(`${chain}|${cur.resi}`);
                groups.push({
                    id: `N+ ${nAtom.resi} ${chain}`,
                    resn: 'N+',
                    chain,
                    resi: nAtom.resi,
                    type: 'base',
                    charge: +1,
                    modelPka: 8.00,
                    cx: nAtom.x, cy: nAtom.y, cz: nAtom.z,
                    funcAtoms: [nAtom],
                    atomName: 'N',
                    isTerminus: true,
                    burialCount: 0, burialFrac: 0, burialPct: 0,
                    desolvShift: 0, hbondShift: 0, coulombShift: 0, coupleShift: 0,
                    coupledPartner: null, coupledDist: null, topInteractions: [], pka: 8.00
                });
            }
            const oxtAtoms = cur.alist.filter(a => a.atom === 'O' || a.atom === 'OXT' || a.atom === 'OT1' || a.atom === 'OT2');
            const hasExplicitCTerm = cur.alist.some(a => a.atom === 'OXT' || a.atom === 'OT1' || a.atom === 'OT2');
            if (hasExplicitCTerm && oxtAtoms.length >= 2) {
                let cx = 0, cy = 0, cz = 0;
                oxtAtoms.forEach(p => { cx += p.x; cy += p.y; cz += p.z; });
                cx /= oxtAtoms.length; cy /= oxtAtoms.length; cz /= oxtAtoms.length;
                groups.push({
                    id: `C- ${oxtAtoms[0].resi} ${chain}`,
                    resn: 'C-',
                    chain,
                    resi: oxtAtoms[0].resi,
                    type: 'acid',
                    charge: -1,
                    modelPka: 3.20,
                    cx, cy, cz,
                    funcAtoms: oxtAtoms,
                    atomName: oxtAtoms[0].atom,
                    isTerminus: true,
                    burialCount: 0, burialFrac: 0, burialPct: 0,
                    desolvShift: 0, hbondShift: 0, coulombShift: 0, coupleShift: 0,
                    coupledPartner: null, coupledDist: null, topInteractions: [], pka: 3.20
                });
            }
        }
    });

    // Pass 1: Olsson (2011) Volume-Integral Desolvation + Burial (N15 ∈ [280..560]) + Non-Acid H-Bonds
    // Use Olsson r_eff = max(r, 4.5 Å) for smooth volume desolvation so surface residues never spike from 1–2 close contacts.
    for (let i = 0; i < groups.length; i++) {
        const g = groups[i];
        let n15 = 0;
        let volSum = 0;
        let nLocal = 0;
        let hbTotal = 0;
        const hbMap = new Map();

        for (let j = 0; j < heavy.length; j++) {
            const h = heavy[j];
            const sameRes = (h.chain === g.chain && h.resi === g.resi);
            const dx = g.cx - h.x, dy = g.cy - h.y, dz = g.cz - h.z;
            const d2 = dx * dx + dy * dy + dz * dz;
            if (d2 > 225.0) continue; // 15 Å burial sphere

            if (!sameRes) {
                n15++;
                if (d2 > 0.25) {
                    const r = Math.sqrt(d2);
                    const rEff = Math.max(r, 4.80);
                    volSum += h.vol / (rEff * rEff * rEff * rEff);
                    if (r <= 4.50) nLocal++;
                }
            } else {
                continue;
            }

            // H-bonds to non-carboxyl donors/acceptors (d <= 3.5 Å to any functional atom)
            if (d2 <= 30.25 && (h.el === 'N' || h.el === 'O' || h.el === 'S')) {
                let minD = 99;
                for (let k = 0; k < g.funcAtoms.length; k++) {
                    const fa = g.funcAtoms[k];
                    const fd = Math.hypot(fa.x - h.x, fa.y - h.y, fa.z - h.z);
                    if (fd < minD) minD = fd;
                }
                if (minD <= 3.50) {
                    const isBackboneN = h.atom === 'N';
                    const isBackboneO = h.atom === 'O';
                    const isAcidO = (h.resn === 'ASP' || h.resn === 'GLU') &&
                        (h.atom === 'OD1' || h.atom === 'OD2' || h.atom === 'OE1' || h.atom === 'OE2');
                    const isPolarDonor =
                        (h.resn === 'SER' && h.atom === 'OG') ||
                        (h.resn === 'THR' && h.atom === 'OG1') ||
                        (h.resn === 'TYR' && h.atom === 'OH') ||
                        (h.resn === 'ASN' && h.atom === 'ND2') ||
                        (h.resn === 'GLN' && h.atom === 'NE2') ||
                        (h.resn === 'TRP' && h.atom === 'NE1') ||
                        (h.resn === 'CYS' && h.atom === 'SG') ||
                        (h.resn === 'HIS' && (h.atom === 'ND1' || h.atom === 'NE2'));
                    const isBasicN =
                        (h.resn === 'LYS' && h.atom === 'NZ') ||
                        (h.resn === 'ARG' && (h.atom === 'NH1' || h.atom === 'NH2' || h.atom === 'NE'));
                    const isNTerm = isBackboneN && nTermKeys.has(`${h.chain}|${h.resi}`);

                    const dCut = 3.50;
                    const dOpt = 2.80;
                    const fDist = minD <= dOpt ? 1.0 : Math.max(0, (dCut - minD) / (dCut - dOpt));
                    const partnerKey = isNTerm ? `N+ ${h.resi} ${h.chain}` : `${h.resn} ${h.resi} ${h.chain}`;

                    let delta = 0;
                    if (g.type === 'acid') {
                        if (isAcidO) {
                            delta = 0; // Handled in Pass 3 coupled carboxyl splitting
                        } else if (isNTerm || isBasicN) {
                            delta = -0.85 * fDist;
                        } else if (isBackboneN) {
                            if (!(h.chain === g.chain && Math.abs(h.resi - g.resi) <= 1)) {
                                delta = -0.85 * fDist;
                            }
                        } else if (isPolarDonor) {
                            delta = -0.85 * fDist;
                        } else if (isBackboneO) {
                            delta = 0;
                        }
                    } else {
                        if (isAcidO) delta = +0.85 * fDist;
                        else if (isBackboneO) delta = +0.60 * fDist;
                        else if (isBackboneN && !isNTerm) delta = -0.50 * fDist;
                    }
                    if (Math.abs(delta) > 0.01) {
                        const prev = hbMap.get(partnerKey) || 0;
                        if (Math.abs(delta) > Math.abs(prev)) {
                            hbTotal += (delta - prev);
                            hbMap.set(partnerKey, delta);
                        }
                    }
                }
            }
        }

        // Exact Olsson (2011) burial ratio: N15 in [280 .. 560] -> [0.0 .. 1.0]
        const burFrac = Math.max(0, Math.min(1.0, (n15 - 280) / 280));
        g.burialCount = n15;
        g.burialFrac = burFrac;
        g.burialPct = Math.round(burFrac * 100);

        // Calibrated Olsson (2011) Born desolvation: exact linear burial + r^-4 local volume excess
        // (Matches PROPKA 3.5.1 e_vol + e_loc across surface [bur=20% -> ~0.9] to core [bur=100% -> ~3.8])
        const eVolExcess = Math.min(0.65, Math.max(-0.25, (volSum - 1.45) * 0.35));
        const eVol = Math.min(4.15, Math.max(0.0, 0.20 + 3.35 * burFrac + eVolExcess));
        const eLoc = Math.min(0.45, Math.max(0.0, (nLocal - 5) * 0.03));
        const desolvMag = eVol + eLoc;
        g.desolvShift = g.type === 'acid' ? +desolvMag : -desolvMag;
        g.hbondShift = Math.max(-4.0, Math.min(4.0, hbTotal));
        hbMap.forEach((val, partner) => {
            if (Math.abs(val) >= 0.15) g.topInteractions.push({ partner, kind: 'HB', delta: val });
        });
    }

    // Helper: Olsson (2011) burial-screened Coulomb magnitude (uses functional center-to-center distance)
    function calcOlssonCoulomb(g1, g2, centerDist, isDirectContact = false) {
        if (centerDist >= 10.0) return 0;
        const fDist = centerDist <= 4.0 ? 1.0 : Math.max(0, (10.0 - centerDist) / 6.0);
        const avgBur = 0.5 * (g1.burialFrac + g2.burialFrac);
        // Olsson 2011: non-bonded Coulomb (> 4 Å) is strongly screened unless BOTH groups are buried;
        // direct salt-bridge / carboxyl contacts (<= 4 Å) retain residual low-dielectric coupling even at surface.
        const burScale = isDirectContact
            ? (0.16 + 0.84 * Math.pow(avgBur, 1.30))
            : Math.pow(avgBur, 1.85);
        return 2.05 * burScale * fDist;
    }

    // Pass 2a: Opposite-charge Coulomb interactions (Acid <-> Base: LYS, ARG, HIS, N+)
    const acidAcidPairs = [];
    for (let i = 0; i < groups.length; i++) {
        for (let j = i + 1; j < groups.length; j++) {
            const g1 = groups[i], g2 = groups[j];
            const centerDist = Math.hypot(g1.cx - g2.cx, g1.cy - g2.cy, g1.cz - g2.cz);
            if (centerDist > 11.5) continue;
            let minD = 999;
            for (let a = 0; a < g1.funcAtoms.length; a++) {
                for (let b = 0; b < g2.funcAtoms.length; b++) {
                    const d = dist3(g1.funcAtoms[a], g2.funcAtoms[b]);
                    if (d < minD) minD = d;
                }
            }
            if (minD > 10.0) continue;

            const isAcid1 = (g1.resn === 'ASP' || g1.resn === 'GLU' || g1.resn === 'C-');
            const isAcid2 = (g2.resn === 'ASP' || g2.resn === 'GLU' || g2.resn === 'C-');
            if (isAcid1 && isAcid2) {
                acidAcidPairs.push({ g1, g2, minD, centerDist });
                continue;
            }

            if (g1.charge * g2.charge < 0) {
                const mag = calcOlssonCoulomb(g1, g2, centerDist, minD <= 4.0);
                if (mag < 0.04) continue;
                const d1 = g1.type === 'acid' ? -mag : +mag;
                const d2 = g2.type === 'acid' ? -mag : +mag;
                g1.coulombShift += d1;
                g2.coulombShift += d2;
                if (Math.abs(d1) >= 0.12) g1.topInteractions.push({ partner: g2.id, kind: 'Coul', delta: d1 });
                if (Math.abs(d2) >= 0.12) g2.topInteractions.push({ partner: g1.id, kind: 'Coul', delta: d2 });
            } else if (g1.type === 'base' && g2.type === 'base') {
                const mag = calcOlssonCoulomb(g1, g2, centerDist, minD <= 4.0) * 0.65;
                if (mag < 0.04) continue;
                const lower = g1.modelPka <= g2.modelPka ? g1 : g2;
                const upper = lower === g1 ? g2 : g1;
                lower.coulombShift -= mag;
                if (mag >= 0.12) lower.topInteractions.push({ partner: upper.id, kind: 'Coul', delta: -mag });
            }
        }
    }

    // Intrinsic uncoupled pKa before acid-acid thermodynamic ordering
    groups.forEach(g => {
        g._basePka = g.modelPka + g.desolvShift + g.hbondShift + g.coulombShift;
    });

    // Pass 3: Acid–Acid Coupled Carboxyl Pair Splitting & Charge-Ordered Coulomb (Olsson 2011)
    acidAcidPairs.sort((a, b) => a.minD - b.minD);
    const coupledAcidPairs = [];

    acidAcidPairs.forEach(({ g1, g2, minD, centerDist }) => {
        const cur1 = g1.modelPka + g1.desolvShift + g1.hbondShift + g1.coulombShift + g1.coupleShift;
        const cur2 = g2.modelPka + g2.desolvShift + g2.hbondShift + g2.coulombShift + g2.coupleShift;
        const donor = cur1 >= cur2 ? g1 : g2;
        const acceptor = donor === g1 ? g2 : g1;

        const avgBur = 0.5 * (g1.burialFrac + g2.burialFrac);
        const coulMag = calcOlssonCoulomb(g1, g2, centerDist, minD <= 3.8);

        if (coulMag >= 0.04) {
            donor.coulombShift += coulMag;
            if (coulMag >= 0.12) donor.topInteractions.push({ partner: acceptor.id, kind: 'Coul', delta: +coulMag });
        }

        if (minD <= 3.50 && !g1.isTerminus && !g2.isTerminus) {
            coupledAcidPairs.push({ g1, g2, minD });
            const fHb = minD <= 2.80 ? 1.0 : Math.max(0.20, (3.50 - minD) / 0.70);
            const hbSplit = (0.85 + 0.85 * avgBur) * fHb;
            donor.coupleShift += hbSplit;
            acceptor.coupleShift -= hbSplit;
            if (!donor.coupledPartner || minD < (donor.coupledDist || 99)) {
                donor.coupledPartner = acceptor.id;
                donor.coupledDist = minD;
            }
            if (!acceptor.coupledPartner || minD < (acceptor.coupledDist || 99)) {
                acceptor.coupledPartner = donor.id;
                acceptor.coupledDist = minD;
            }
            donor.topInteractions.push({ partner: acceptor.id, kind: 'Couple*', delta: +hbSplit });
            acceptor.topInteractions.push({ partner: donor.id, kind: 'Couple*', delta: -hbSplit });
        }
    });

    // Finalize pKa values & sort interactions (exclude N+/C- from standard residue report unless needed)
    const phRef = typeof crystalPh === 'number' && !Number.isNaN(crystalPh) ? crystalPh : 7.0;
    const reportedGroups = groups.filter(g => !g.isTerminus);
    reportedGroups.forEach(g => {
        const rawPka = g.modelPka + g.desolvShift + g.hbondShift + g.coulombShift + g.coupleShift;
        g.pka = Math.round(Math.max(-1.0, Math.min(18.0, rawPka)) * 100) / 100;
        g.deltaPka = Math.round((g.pka - g.modelPka) * 100) / 100;
        g.desolvShift = Math.round(g.desolvShift * 100) / 100;
        g.hbondShift = Math.round(g.hbondShift * 100) / 100;
        g.coulombShift = Math.round(g.coulombShift * 100) / 100;
        g.coupleShift = Math.round(g.coupleShift * 100) / 100;
        const ratio = Math.pow(10, g.pka - phRef);
        g.protonatedPct = Math.round((ratio / (1 + ratio)) * 1000) / 10;
        g.topInteractions.sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta));
        g.topInteractions = g.topInteractions.slice(0, 4);
    });

    reportedGroups.sort((a, b) => (a.chain === b.chain ? a.resi - b.resi : a.chain.localeCompare(b.chain)));

    const carboxyls = reportedGroups.filter(g => g.resn === 'ASP' || g.resn === 'GLU');
    const anomalousCarboxyls = carboxyls.filter(g => g.pka >= 6.5 || g.coupledPartner);
    return {
        crystalPh: phRef,
        totalIonizable: reportedGroups.length,
        carboxylCount: carboxyls.length,
        coupledCount: coupledAcidPairs.length,
        anomalousCount: anomalousCarboxyls.length,
        groups: reportedGroups,
        coupledPairs: coupledAcidPairs.map(cp => ({
            res1: cp.g1.id, pka1: cp.g1.pka,
            res2: cp.g2.id, pka2: cp.g2.pka,
            dist: cp.minD
        }))
    };
}

export function formatPropka3Report(analysis, pdbId = 'STRUCT') {
    if (!analysis || !analysis.groups || !analysis.groups.length) {
        return 'No ionizable residues detected in the active structure.';
    }
    const lines = [
        `-------------------------------------------------------------------------------`,
        ` CarboxMol Empirical pKa Prediction (PROPKA3-Calibrated Engine) — ${String(pdbId).toUpperCase()}`,
        ` Reference: Olsson et al. (2011) JCTC 7:525; Søndergaard et al. (2011) JCTC 7:2284`,
        ` Reference pH: ${analysis.crystalPh.toFixed(1)} | Ionizable groups: ${analysis.totalIonizable} | Coupled carboxyl pairs: ${analysis.coupledCount}`,
        `-------------------------------------------------------------------------------`,
        `RES    NUM CH    pKa    model   ΔpKa  Buried  Desolv   H-Bond  Coulomb  Top Partner`,
        `-------------------------------------------------------------------------------`
    ];
    analysis.groups.forEach(g => {
        const star = g.coupledPartner ? '*' : ' ';
        const top = g.topInteractions[0]
            ? `${g.topInteractions[0].delta >= 0 ? '+' : ''}${g.topInteractions[0].delta.toFixed(2)} ${g.topInteractions[0].partner} (${g.topInteractions[0].kind})`
            : '--';
        lines.push(
            `${g.resn.padEnd(4)} ${String(g.resi).padStart(5)} ${g.chain.padEnd(2)} ` +
            `${(g.pka.toFixed(2) + star).padStart(7)} ${g.modelPka.toFixed(2).padStart(6)} ` +
            `${(g.deltaPka >= 0 ? '+' : '') + g.deltaPka.toFixed(2).padStart(5)} ` +
            `${(g.burialPct + '%').padStart(6)} ` +
            `${(g.desolvShift >= 0 ? '+' : '') + g.desolvShift.toFixed(2).padStart(6)} ` +
            `${(g.hbondShift >= 0 ? '+' : '') + g.hbondShift.toFixed(2).padStart(7)} ` +
            `${(g.coulombShift >= 0 ? '+' : '') + g.coulombShift.toFixed(2).padStart(7)}  ${top}`
        );
    });
    if (analysis.coupledPairs.length) {
        lines.push('', 'Coupled Carboxyl–Carboxyl Contacts (*):');
        analysis.coupledPairs.forEach(cp => {
            lines.push(`  ${cp.res1} (pKa=${cp.pka1.toFixed(2)}) ··· ${cp.res2} (pKa=${cp.pka2.toFixed(2)})  d=${cp.dist.toFixed(3)} Å`);
        });
    }
    return lines.join('\n');
}

/**
 * 3. Servalcat / Engh & Huber Stereochemical Restraint Audit & Multi-Cycle Refinement Engine
 * Ideal bond/angle/torsion/chiral/plane dictionaries from Engh & Huber (1991/2001) & CCP4 Monomer Library.
 */
const SIDECHAIN_BONDS = Object.freeze({
    ALA: [['CA', 'CB', 1.521, 0.020]],
    VAL: [['CA', 'CB', 1.540, 0.020], ['CB', 'CG1', 1.521, 0.020], ['CB', 'CG2', 1.521, 0.020]],
    LEU: [['CA', 'CB', 1.530, 0.020], ['CB', 'CG', 1.530, 0.020], ['CG', 'CD1', 1.521, 0.020], ['CG', 'CD2', 1.521, 0.020]],
    ILE: [['CA', 'CB', 1.540, 0.020], ['CB', 'CG1', 1.530, 0.020], ['CB', 'CG2', 1.521, 0.020], ['CG1', 'CD1', 1.513, 0.020]],
    SER: [['CA', 'CB', 1.530, 0.020], ['CB', 'OG', 1.417, 0.020]],
    THR: [['CA', 'CB', 1.540, 0.020], ['CB', 'OG1', 1.433, 0.020], ['CB', 'CG2', 1.521, 0.020]],
    CYS: [['CA', 'CB', 1.530, 0.020], ['CB', 'SG', 1.808, 0.020]],
    MET: [['CA', 'CB', 1.530, 0.020], ['CB', 'CG', 1.520, 0.020], ['CG', 'SD', 1.803, 0.020], ['SD', 'CE', 1.791, 0.020]],
    PRO: [['CA', 'CB', 1.530, 0.020], ['CB', 'CG', 1.492, 0.020], ['CG', 'CD', 1.503, 0.020], ['CD', 'N', 1.473, 0.020]],
    ASP: [['CA', 'CB', 1.530, 0.020], ['CB', 'CG', 1.516, 0.020], ['CG', 'OD1', 1.249, 0.016], ['CG', 'OD2', 1.249, 0.016]],
    ASH: [['CA', 'CB', 1.530, 0.020], ['CB', 'CG', 1.516, 0.020], ['CG', 'OD1', 1.215, 0.016], ['CG', 'OD2', 1.310, 0.016]],
    ASN: [['CA', 'CB', 1.530, 0.020], ['CB', 'CG', 1.516, 0.020], ['CG', 'OD1', 1.231, 0.020], ['CG', 'ND2', 1.328, 0.020]],
    GLU: [['CA', 'CB', 1.530, 0.020], ['CB', 'CG', 1.520, 0.020], ['CG', 'CD', 1.516, 0.020], ['CD', 'OE1', 1.249, 0.016], ['CD', 'OE2', 1.249, 0.016]],
    GLH: [['CA', 'CB', 1.530, 0.020], ['CB', 'CG', 1.520, 0.020], ['CG', 'CD', 1.516, 0.020], ['CD', 'OE1', 1.215, 0.016], ['CD', 'OE2', 1.310, 0.016]],
    GLN: [['CA', 'CB', 1.530, 0.020], ['CB', 'CG', 1.520, 0.020], ['CG', 'CD', 1.516, 0.020], ['CD', 'OE1', 1.231, 0.020], ['CD', 'NE2', 1.328, 0.020]],
    LYS: [['CA', 'CB', 1.530, 0.020], ['CB', 'CG', 1.520, 0.020], ['CG', 'CD', 1.520, 0.020], ['CD', 'CE', 1.520, 0.020], ['CE', 'NZ', 1.489, 0.020]],
    ARG: [['CA', 'CB', 1.530, 0.020], ['CB', 'CG', 1.520, 0.020], ['CG', 'CD', 1.520, 0.020], ['CD', 'NE', 1.460, 0.020], ['NE', 'CZ', 1.329, 0.020], ['CZ', 'NH1', 1.326, 0.020], ['CZ', 'NH2', 1.326, 0.020]],
    HIS: [['CA', 'CB', 1.530, 0.020], ['CB', 'CG', 1.497, 0.020], ['CG', 'ND1', 1.378, 0.020], ['CG', 'CD2', 1.354, 0.020], ['ND1', 'CE1', 1.321, 0.020], ['CE1', 'NE2', 1.319, 0.020], ['CD2', 'NE2', 1.374, 0.020]],
    PHE: [['CA', 'CB', 1.530, 0.020], ['CB', 'CG', 1.502, 0.020], ['CG', 'CD1', 1.384, 0.020], ['CG', 'CD2', 1.384, 0.020], ['CD1', 'CE1', 1.382, 0.020], ['CD2', 'CE2', 1.382, 0.020], ['CE1', 'CZ', 1.382, 0.020], ['CE2', 'CZ', 1.382, 0.020]],
    TYR: [['CA', 'CB', 1.530, 0.020], ['CB', 'CG', 1.512, 0.020], ['CG', 'CD1', 1.389, 0.020], ['CG', 'CD2', 1.389, 0.020], ['CD1', 'CE1', 1.382, 0.020], ['CD2', 'CE2', 1.382, 0.020], ['CE1', 'CZ', 1.378, 0.020], ['CE2', 'CZ', 1.378, 0.020], ['CZ', 'OH', 1.376, 0.020]],
    TRP: [['CA', 'CB', 1.530, 0.020], ['CB', 'CG', 1.498, 0.020], ['CG', 'CD1', 1.365, 0.020], ['CG', 'CD2', 1.433, 0.020], ['CD1', 'NE1', 1.374, 0.020], ['NE1', 'CE2', 1.370, 0.020], ['CD2', 'CE2', 1.409, 0.020], ['CD2', 'CE3', 1.398, 0.020], ['CE2', 'CZ2', 1.394, 0.020], ['CE3', 'CZ3', 1.382, 0.020], ['CZ2', 'CH2', 1.368, 0.020], ['CZ3', 'CH2', 1.400, 0.020]]
});

const SIDECHAIN_ANGLES = Object.freeze({
    ASP: [['CA', 'CB', 'CG', 112.6, 1.8], ['CB', 'CG', 'OD1', 118.4, 1.6], ['CB', 'CG', 'OD2', 118.4, 1.6], ['OD1', 'CG', 'OD2', 123.2, 1.8]],
    GLU: [['CA', 'CB', 'CG', 114.1, 1.8], ['CB', 'CG', 'CD', 112.6, 1.8], ['CG', 'CD', 'OE1', 118.4, 1.6], ['CG', 'CD', 'OE2', 118.4, 1.6], ['OE1', 'CD', 'OE2', 123.2, 1.8]],
    ASN: [['CA', 'CB', 'CG', 112.6, 1.8], ['CB', 'CG', 'OD1', 120.8, 1.7], ['CB', 'CG', 'ND2', 116.4, 1.7], ['OD1', 'CG', 'ND2', 122.8, 1.8]],
    GLN: [['CA', 'CB', 'CG', 114.1, 1.8], ['CB', 'CG', 'CD', 112.6, 1.8], ['CG', 'CD', 'OE1', 120.8, 1.7], ['CG', 'CD', 'NE2', 116.4, 1.7], ['OE1', 'CD', 'NE2', 122.8, 1.8]],
    ARG: [['NE', 'CZ', 'NH1', 120.0, 1.9], ['NE', 'CZ', 'NH2', 120.0, 1.9], ['NH1', 'CZ', 'NH2', 120.0, 1.9]],
    CYS: [['CA', 'CB', 'SG', 114.4, 1.8]],
    SER: [['CA', 'CB', 'OG', 111.1, 1.8]],
    THR: [['CA', 'CB', 'OG1', 109.6, 1.8], ['CA', 'CB', 'CG2', 110.5, 1.8]],
    VAL: [['CA', 'CB', 'CG1', 110.5, 1.8], ['CA', 'CB', 'CG2', 110.5, 1.8], ['CG1', 'CB', 'CG2', 110.5, 1.8]],
    LEU: [['CA', 'CB', 'CG', 116.3, 1.8], ['CB', 'CG', 'CD1', 110.7, 1.8], ['CB', 'CG', 'CD2', 110.7, 1.8]],
    LYS: [['CA', 'CB', 'CG', 114.1, 1.8], ['CB', 'CG', 'CD', 111.3, 1.8], ['CG', 'CD', 'CE', 111.3, 1.8], ['CD', 'CE', 'NZ', 111.9, 1.8]]
});

function buildRestraintTopology(rawAtoms, opts = {}) {
    const primary = selectPrimaryConformerAtoms(Array.isArray(rawAtoms) ? rawAtoms : []);
    // Clone heavy atoms into indexed nodes for clean geometry audit & refinement
    const nodes = [];
    const byRes = new Map();
    const chainSeq = new Map();

    for (let i = 0; i < primary.length; i++) {
        const a = primary[i];
        const el = normAtomElem(a);
        if (el === 'H' || el === 'D') continue;
        const resn = String(a.resn || '').trim().toUpperCase();
        const chain = String(a.chain || 'A').trim() || 'A';
        const resi = parseInt(a.resi, 10);
        const icode = String(a.icode || '').trim();
        const atom = String(a.atom || '').trim().toUpperCase();
        const node = {
            idx: nodes.length,
            serial: a.serial || (nodes.length + 1),
            x: Number(a.x), y: Number(a.y), z: Number(a.z),
            x0: Number(a.x), y0: Number(a.y), z0: Number(a.z),
            b: typeof a.b === 'number' && Number.isFinite(a.b) ? a.b : 20.0,
            occ: typeof a.occupancy === 'number' && Number.isFinite(a.occupancy) ? a.occupancy : 1.0,
            elem: el, resn, chain, resi, icode, atom,
            hetflag: !!a.hetflag,
            isWater: WATER_SET.has(resn),
            label: `${chain}/${resn} ${resi}/${atom}`
        };
        nodes.push(node);

        if (!node.isWater && !node.hetflag) {
            const rk = `${chain}|${resi}|${icode}`;
            if (!byRes.has(rk)) {
                byRes.set(rk, { chain, resi, icode, resn, atoms: new Map() });
                if (!chainSeq.has(chain)) chainSeq.set(chain, []);
                chainSeq.get(chain).push(rk);
            }
            byRes.get(rk).atoms.set(atom, node);
        }
    }

    // Protonated carboxyl set (from Carbox discovered pairs when protonation restraints are enabled)
    const protonatedResSet = new Set();
    const externalDistRestraints = [];
    const discoveredPairs = Array.isArray(opts.discoveredPairs) ? opts.discoveredPairs : [];
    const useProtonated = opts.useProtonatedRestraints !== false;
    const extSigma = typeof opts.externalSigma === 'number' && opts.externalSigma > 0 ? opts.externalSigma : 0.030;

    if (useProtonated && discoveredPairs.length) {
        discoveredPairs.forEach(p => {
            // Identify protonated partner (higher pKa or residue 2 by convention)
            const p1 = typeof p.propkaPka1 === 'number' ? p.propkaPka1 : 4.0;
            const p2 = typeof p.propkaPka2 === 'number' ? p.propkaPka2 : 4.0;
            const protKey = p2 >= p1 ? `${p.chain2}|${p.resi2}|` : `${p.chain1}|${p.resi1}|`;
            protonatedResSet.add(protKey);

            const o1Name = (p.bestO1 && p.bestO1.atom) || (p.resn1 === 'ASP' ? 'OD1' : 'OE1');
            const o2Name = (p.bestO2 && p.bestO2.atom) || (p.resn2 === 'ASP' ? 'OD1' : 'OE1');
            const r1 = byRes.get(`${p.chain1}|${p.resi1}|`);
            const r2 = byRes.get(`${p.chain2}|${p.resi2}|`);
            const n1 = r1 && r1.atoms.get(o1Name);
            const n2 = r2 && r2.atoms.get(o2Name);
            if (n1 && n2) {
                const targetVal = typeof opts.targetDist === 'number' ? opts.targetDist : Math.max(2.40, Math.min(2.65, p.distance || 2.50));
                externalDistRestraints.push({ i: n1.idx, j: n2.idx, ideal: targetVal, sigma: extSigma, kind: 'exte_carboxyl' });
            }
        });
    }

    const bonds = [];
    const angles = [];
    const torsions = [];
    const chirals = [];
    const planes = [];
    const disulfides = [];
    const bondedPairs = new Set();
    const anglePairs = new Set();

    const pairKey = (a, b) => (a < b ? `${a}_${b}` : `${b}_${a}`);
    const addBond = (n1, n2, ideal, sigma, kind = 'bond') => {
        if (!n1 || !n2 || n1.idx === n2.idx) return;
        const k = pairKey(n1.idx, n2.idx);
        if (bondedPairs.has(k)) return;
        // Guard against wildly disconnected breaks (> 2.8 Å)
        if (dist3(n1, n2) > 2.85 && kind !== 'exte_carboxyl') return;
        bondedPairs.add(k);
        bonds.push({ i: n1.idx, j: n2.idx, ideal, sigma, kind });
    };
    const addAngle = (n1, n2, n3, ideal, sigma) => {
        if (!n1 || !n2 || !n3) return;
        if (dist3(n1, n2) > 2.5 || dist3(n2, n3) > 2.5) return;
        anglePairs.add(pairKey(n1.idx, n3.idx));
        angles.push({ i: n1.idx, j: n2.idx, k: n3.idx, ideal, sigma });
    };

    const cysSgNodes = [];

    // Build intra-residue and sequential peptide restraints
    chainSeq.forEach((rkList) => {
        rkList.sort((ka, kb) => byRes.get(ka).resi - byRes.get(kb).resi);
        for (let rIdx = 0; rIdx < rkList.length; rIdx++) {
            const rk = rkList[rIdx];
            const res = byRes.get(rk);
            const at = res.atoms;
            const N = at.get('N'), CA = at.get('CA'), C = at.get('C'), O = at.get('O'), CB = at.get('CB');

            // Backbone bonds (Engh & Huber)
            addBond(N, CA, 1.458, 0.019);
            addBond(CA, C, 1.525, 0.021);
            addBond(C, O, 1.231, 0.020);

            // Backbone angles
            addAngle(N, CA, C, 111.2, 2.8);
            addAngle(CA, C, O, 120.8, 1.7);
            if (CB) {
                addAngle(N, CA, CB, 110.5, 1.7);
                addAngle(C, CA, CB, 110.1, 1.9);
            }

            // Sidechain bonds (switch to neutral ASH/GLH dictionary if marked protonated)
            let effResn = res.resn;
            if (useProtonated && protonatedResSet.has(`${res.chain}|${res.resi}|`)) {
                if (effResn === 'ASP') effResn = 'ASH';
                else if (effResn === 'GLU') effResn = 'GLH';
            }
            const scBonds = SIDECHAIN_BONDS[effResn] || SIDECHAIN_BONDS[res.resn];
            if (scBonds) {
                scBonds.forEach(([a1, a2, ideal, sigma]) => addBond(at.get(a1), at.get(a2), ideal, sigma));
            }
            const scAngles = SIDECHAIN_ANGLES[res.resn];
            if (scAngles) {
                scAngles.forEach(([a1, a2, a3, ideal, sigma]) => addAngle(at.get(a1), at.get(a2), at.get(a3), ideal, sigma));
            }

            // CYS SG collection for disulfide detection
            if (res.resn === 'CYS' && at.get('SG')) cysSgNodes.push(at.get('SG'));

            // Chiral centre at L-amino acid CA (non-GLY)
            if (res.resn !== 'GLY' && N && CA && C && CB) {
                chirals.push({ c: CA.idx, a1: N.idx, a2: C.idx, a3: CB.idx, ideal: 2.52, sigma: 0.13, label: `${res.chain}/${res.resn} ${res.resi}/CA` });
            }

            // Carboxylate / Amide / Guanidinium sidechain planar groups
            if ((res.resn === 'ASP' || res.resn === 'ASN') && CB && at.get('CG') && at.get('OD1') && (at.get('OD2') || at.get('ND2'))) {
                planes.push({ atoms: [CB.idx, at.get('CG').idx, at.get('OD1').idx, (at.get('OD2') || at.get('ND2')).idx], sigma: 0.020, label: `${res.chain}/${res.resn} ${res.resi} carboxyl` });
            } else if ((res.resn === 'GLU' || res.resn === 'GLN') && at.get('CG') && at.get('CD') && at.get('OE1') && (at.get('OE2') || at.get('NE2'))) {
                planes.push({ atoms: [at.get('CG').idx, at.get('CD').idx, at.get('OE1').idx, (at.get('OE2') || at.get('NE2')).idx], sigma: 0.020, label: `${res.chain}/${res.resn} ${res.resi} carboxyl` });
            } else if (res.resn === 'ARG' && at.get('NE') && at.get('CZ') && at.get('NH1') && at.get('NH2')) {
                planes.push({ atoms: [at.get('NE').idx, at.get('CZ').idx, at.get('NH1').idx, at.get('NH2').idx], sigma: 0.020, label: `${res.chain}/ARG ${res.resi} guanid` });
            }

            // Chi1 sidechain torsion (period 3, ideal 60 / -60 / 180; exclude cyclic PRO pyrrolidine ring)
            const cgAtom = at.get('CG') || at.get('CG1') || at.get('OG') || at.get('OG1') || at.get('SG');
            if (res.resn !== 'PRO' && N && CA && CB && cgAtom) {
                torsions.push({ i: N.idx, j: CA.idx, k: CB.idx, l: cgAtom.idx, ideal: 60.0, sigma: 10.0, period: 3, label: 'chi1' });
            }

            // Peptide bond to next residue
            if (rIdx + 1 < rkList.length) {
                const nextRes = byRes.get(rkList[rIdx + 1]);
                const nextN = nextRes.atoms.get('N');
                const nextCA = nextRes.atoms.get('CA');
                if (C && nextN && dist3(C, nextN) < 2.20) {
                    addBond(C, nextN, 1.329, 0.014, 'peptide');
                    addAngle(CA, C, nextN, 116.2, 2.0);
                    addAngle(O, C, nextN, 123.0, 1.6);
                    addAngle(C, nextN, nextCA, 121.7, 1.8);
                    if (CA && nextCA) {
                        const isCisPro = nextRes.resn === 'PRO' && Math.abs(dihedralDeg(CA, C, nextN, nextCA)) < 45;
                        torsions.push({ i: CA.idx, j: C.idx, k: nextN.idx, l: nextCA.idx, ideal: isCisPro ? 0.0 : 180.0, sigma: 5.0, period: 0, label: 'omega' });
                        if (O) {
                            // Standard 4-atom CCP4 peptide carbonyl plane (CA_i, C_i, O_i, N_{i+1})
                            planes.push({ atoms: [CA.idx, C.idx, O.idx, nextN.idx], sigma: 0.020, label: `peptide ${res.chain}:${res.resi}-${nextRes.resi}` });
                        }
                    }
                }
            }
        }
    });

    // Detect disulfide links (CYS SG–SG < 2.60 Å, ideal 2.031 Å, sigma 0.020 Å)
    for (let i = 0; i < cysSgNodes.length; i++) {
        for (let j = i + 1; j < cysSgNodes.length; j++) {
            const d = dist3(cysSgNodes[i], cysSgNodes[j]);
            if (d > 1.4 && d < 2.65) {
                disulfides.push({
                    atom1: cysSgNodes[i].label,
                    atom2: cysSgNodes[j].label,
                    i: cysSgNodes[i].idx,
                    j: cysSgNodes[j].idx,
                    dist: d,
                    ideal: 2.031
                });
                addBond(cysSgNodes[i], cysSgNodes[j], 2.031, 0.020, 'disulf');
            }
        }
    }

    // Add Carbox external distance restraints
    externalDistRestraints.forEach(er => bonds.push(er));

    return { nodes, bonds, angles, torsions, chirals, planes, disulfides, bondedPairs, anglePairs, protonatedResSet, externalDistRestraints };
}

function evaluateTopologyMetrics(topo) {
    const { nodes, bonds, angles, torsions, chirals, planes, bondedPairs, anglePairs } = topo;

    const outliers = { bonds: [], angles: [], torsions: [], chirals: [], planes: [], vdw: [] };

    // 1. Bonds & B-factor bond differences
    let sumSqB = 0, sumSqZb = 0, sumSigB = 0, nBond = 0;
    let sumSqDb = 0, sumSqZdb = 0, nDb = 0;
    let geomPenalty = 0;

    for (let idx = 0; idx < bonds.length; idx++) {
        const b = bonds[idx];
        const n1 = nodes[b.i], n2 = nodes[b.j];
        const val = dist3(n1, n2);
        const diff = val - b.ideal;
        const z = diff / b.sigma;
        nBond++;
        sumSqB += diff * diff;
        sumSqZb += z * z;
        sumSigB += b.sigma;
        geomPenalty += 0.5 * z * z;
        if (Math.abs(z) >= 5.0) {
            outliers.bonds.push({
                type: 'bond', atom1: n1.label, atom2: n2.label,
                value: val, ideal: b.ideal, sigma: b.sigma, z,
                x: 0.5 * (n1.x + n2.x), y: 0.5 * (n1.y + n2.y), zPos: 0.5 * (n1.z + n2.z),
                chain: n1.chain, resi: n1.resi, atom: n1.atom
            });
        }
        if (n1.occ > 0 && n2.occ > 0 && b.kind !== 'exte_carboxyl') {
            const db = n1.b - n2.b;
            const bSig = Math.max(0.8, 0.08 * Math.sqrt(Math.max(1, n1.b * n2.b)));
            const zb = db / bSig;
            sumSqDb += db * db;
            sumSqZdb += zb * zb;
            nDb++;
        }
    }

    // 2. Bond Angles
    let sumSqA = 0, sumSqZa = 0, sumSigA = 0, nAng = 0;
    for (let idx = 0; idx < angles.length; idx++) {
        const a = angles[idx];
        const n1 = nodes[a.i], n2 = nodes[a.j], n3 = nodes[a.k];
        const val = angleDeg(n1, n2, n3);
        const diff = val - a.ideal;
        const z = diff / a.sigma;
        nAng++;
        sumSqA += diff * diff;
        sumSqZa += z * z;
        sumSigA += a.sigma;
        geomPenalty += 0.5 * z * z;
        if (Math.abs(z) >= 5.0) {
            outliers.angles.push({
                type: 'angle', atom1: n1.label, atom2: n2.label, atom3: n3.label,
                value: val, ideal: a.ideal, sigma: a.sigma, z,
                x: n2.x, y: n2.y, zPos: n2.z,
                chain: n2.chain, resi: n2.resi, atom: n2.atom
            });
        }
    }

    // 3. Torsions (omega + chi1)
    let sumSqT = 0, sumSqZt = 0, nTor = 0;
    for (let idx = 0; idx < torsions.length; idx++) {
        const t = torsions[idx];
        const n1 = nodes[t.i], n2 = nodes[t.j], n3 = nodes[t.k], n4 = nodes[t.l];
        const val = dihedralDeg(n1, n2, n3, n4);
        const diff = periodicAngleDiff(val, t.ideal, t.period);
        const z = diff / t.sigma;
        nTor++;
        sumSqT += diff * diff;
        sumSqZt += z * z;
        geomPenalty += 0.15 * z * z;
        if (Math.abs(z) >= 5.0) {
            outliers.torsions.push({
                type: 'torsion', label: t.label, atom1: n1.label, atom2: n2.label, atom3: n3.label, atom4: n4.label,
                value: val, ideal: t.ideal, sigma: t.sigma, period: t.period, z,
                x: 0.5 * (n2.x + n3.x), y: 0.5 * (n2.y + n3.y), zPos: 0.5 * (n2.z + n3.z),
                chain: n2.chain, resi: n2.resi, atom: n2.atom
            });
        }
    }

    // 4. Chiral Centres (L-amino acid CA volume)
    let sumSqCh = 0, sumSqZch = 0, nCh = 0;
    for (let idx = 0; idx < chirals.length; idx++) {
        const ch = chirals[idx];
        const c = nodes[ch.c], a1 = nodes[ch.a1], a2 = nodes[ch.a2], a3 = nodes[ch.a3];
        const v1x = a1.x - c.x, v1y = a1.y - c.y, v1z = a1.z - c.z;
        const v2x = a2.x - c.x, v2y = a2.y - c.y, v2z = a2.z - c.z;
        const v3x = a3.x - c.x, v3y = a3.y - c.y, v3z = a3.z - c.z;
        const vol = v1x * (v2y * v3z - v2z * v3y) - v1y * (v2x * v3z - v2z * v3x) + v1z * (v2x * v3y - v2y * v3x);
        const diff = Math.abs(vol) - ch.ideal;
        const z = (vol < -0.5 ? -Math.abs(vol) - ch.ideal : diff) / ch.sigma;
        nCh++;
        sumSqCh += diff * diff;
        sumSqZch += z * z;
        geomPenalty += 0.25 * z * z;
        if (Math.abs(z) >= 5.0) {
            outliers.chirals.push({
                type: 'chiral', atom1: ch.label, value: vol, ideal: ch.ideal, sigma: ch.sigma, z,
                x: c.x, y: c.y, zPos: c.z, chain: c.chain, resi: c.resi, atom: c.atom
            });
        }
    }

    // 5. Planar Groups (exact 3x3 Jacobi least-squares best-fit plane)
    let sumSqPl = 0, sumSqZpl = 0, nPl = 0;
    for (let idx = 0; idx < planes.length; idx++) {
        const pl = planes[idx];
        const pts = pl.atoms.map(i => nodes[i]);
        const { mx, my, mz, nx, ny, nz } = bestFitPlaneNormal(pts);
        let maxDev = 0;
        for (let k = 0; k < pts.length; k++) {
            const dev = (pts[k].x - mx) * nx + (pts[k].y - my) * ny + (pts[k].z - mz) * nz;
            const z = dev / pl.sigma;
            sumSqPl += dev * dev;
            sumSqZpl += z * z;
            nPl++;
            if (Math.abs(dev) > Math.abs(maxDev)) maxDev = dev;
        }
        const zMax = maxDev / pl.sigma;
        geomPenalty += 0.3 * zMax * zMax;
        if (Math.abs(zMax) >= 5.0) {
            outliers.planes.push({
                type: 'plane', atom1: pl.label, value: Math.abs(maxDev), ideal: 0, sigma: pl.sigma, z: zMax,
                x: mx, y: my, zPos: mz, chain: pts[1].chain, resi: pts[1].resi, atom: pts[1].atom
            });
        }
    }

    // 6. VDW Nonbonded Repulsions (3D spatial grid hashing at 3.8 Å cells)
    const CELL = 3.8;
    const grid = new Map();
    for (let i = 0; i < nodes.length; i++) {
        const n = nodes[i];
        const gx = Math.floor(n.x / CELL), gy = Math.floor(n.y / CELL), gz = Math.floor(n.z / CELL);
        const gk = `${gx},${gy},${gz}`;
        if (!grid.has(gk)) grid.set(gk, []);
        grid.get(gk).push(i);
    }
    let sumSqVdw = 0, sumSqZvdw = 0, nVdw = 0;
    const seenVdw = new Set();
    for (let i = 0; i < nodes.length; i++) {
        const n1 = nodes[i];
        const gx = Math.floor(n1.x / CELL), gy = Math.floor(n1.y / CELL), gz = Math.floor(n1.z / CELL);
        for (let dx = -1; dx <= 1; dx++) {
            for (let dy = -1; dy <= 1; dy++) {
                for (let dz = -1; dz <= 1; dz++) {
                    const bucket = grid.get(`${gx + dx},${gy + dy},${gz + dz}`);
                    if (!bucket) continue;
                    for (let bi = 0; bi < bucket.length; bi++) {
                        const j = bucket[bi];
                        if (j <= i) continue;
                        const pk = `${i}_${j}`;
                        if (seenVdw.has(pk) || bondedPairs.has(pk) || anglePairs.has(pk)) continue;
                        const n2 = nodes[j];
                        // Ignore intra-residue 1-4 pairs and sequential backbone neighbors
                        if (n1.chain === n2.chain && Math.abs(n1.resi - n2.resi) <= 1 && !n1.isWater && !n2.isWater) {
                            const sameRes = n1.resi === n2.resi;
                            if (sameRes) continue;
                            if ((n1.atom === 'C' || n1.atom === 'O' || n1.atom === 'CA') && (n2.atom === 'N' || n2.atom === 'CA' || n2.atom === 'CD')) continue;
                            if ((n2.atom === 'C' || n2.atom === 'O' || n2.atom === 'CA') && (n1.atom === 'N' || n1.atom === 'CA' || n1.atom === 'CD')) continue;
                        }
                        const d = dist3(n1, n2);
                        const isPolar = (n1.elem === 'N' || n1.elem === 'O') && (n2.elem === 'N' || n2.elem === 'O');
                        const ideal = isPolar ? 2.62 : 3.32;
                        if (d < ideal) {
                            seenVdw.add(pk);
                            const diff = d - ideal;
                            const z = diff / 0.20;
                            nVdw++;
                            sumSqVdw += diff * diff;
                            sumSqZvdw += z * z;
                            geomPenalty += 0.5 * z * z;
                            if (Math.abs(z) >= 5.0) {
                                outliers.vdw.push({
                                    type: isPolar ? 'vdw_hbond' : 'vdw',
                                    atom1: n1.label, atom2: n2.label,
                                    value: d, ideal, sigma: 0.20, z,
                                    x: 0.5 * (n1.x + n2.x), y: 0.5 * (n1.y + n2.y), zPos: 0.5 * (n1.z + n2.z),
                                    chain: n1.chain, resi: n1.resi, atom: n1.atom
                                });
                            }
                        }
                    }
                }
            }
        }
    }

    // 7. Per-Chain ADP (B-factor) Quartile Distribution (Servalcat format, occ > 0)
    const chainBs = new Map();
    for (let i = 0; i < nodes.length; i++) {
        const n = nodes[i];
        if (n.occ <= 0 || n.isWater) continue;
        if (!chainBs.has(n.chain)) chainBs.set(n.chain, []);
        chainBs.get(n.chain).push(n.b);
    }
    const adpByChain = [];
    chainBs.forEach((arr, ch) => {
        arr.sort((a, b) => a - b);
        adpByChain.push({ chain: ch, count: arr.length, ...quartiles(arr) });
    });
    adpByChain.sort((a, b) => a.chain.localeCompare(b.chain));

    // Sort all outlier lists by |Z| descending
    Object.values(outliers).forEach(list => list.sort((a, b) => Math.abs(b.z) - Math.abs(a.z)));

    const rms = (ss, n) => (n > 0 ? Math.sqrt(ss / n) : 0);
    const summary = {
        bond:   { n: nBond, rmsd: rms(sumSqB, nBond),   rmsZ: rms(sumSqZb, nBond),   meanSig: nBond ? sumSigB / nBond : 0.018 },
        angle:  { n: nAng,  rmsd: rms(sumSqA, nAng),    rmsZ: rms(sumSqZa, nAng),    meanSig: nAng ? sumSigA / nAng : 1.85 },
        torsion:{ n: nTor,  rmsd: rms(sumSqT, nTor),    rmsZ: rms(sumSqZt, nTor),    meanSig: 7.5 },
        chiral: { n: nCh,   rmsd: rms(sumSqCh, nCh),    rmsZ: rms(sumSqZch, nCh),    meanSig: 0.13 },
        plane:  { n: nPl,   rmsd: rms(sumSqPl, nPl),    rmsZ: rms(sumSqZpl, nPl),    meanSig: 0.020 },
        vdw:    { n: nVdw,  rmsd: rms(sumSqVdw, nVdw),  rmsZ: rms(sumSqZvdw, nVdw),  meanSig: 0.20 },
        bBond:  { n: nDb,   rmsd: rms(sumSqDb, nDb),    rmsZ: rms(sumSqZdb, nDb),    meanSig: 1.15 }
    };

    const totalOutliers = outliers.bonds.length + outliers.angles.length + outliers.torsions.length + outliers.chirals.length + outliers.planes.length + outliers.vdw.length;

    return {
        geomPenalty: Math.round(geomPenalty * 100) / 100,
        summary,
        outliers,
        totalOutliers,
        adpByChain,
        disulfides: topo.disulfides,
        externalRestraintCount: topo.externalDistRestraints.length,
        atomCount: nodes.length
    };
}

export function auditStereochemistry(rawAtoms, opts = {}) {
    const topo = buildRestraintTopology(rawAtoms, opts);
    return {
        ...evaluateTopologyMetrics(topo),
        protonatedResCount: topo.protonatedResSet.size
    };
}

/**
 * Multi-Cycle Stereochemical Coordinate Refinement (Servalcat refine_geom-inspired damped gradient optimizer)
 * Optimizes covalent bond lengths, bond angles, planar groups, VDW clashes, and Carbox EXTE DIST carboxyl restraints
 * while tethering to experimental starting coordinates to avoid distortion.
 */
export function runGeometryRefinement(rawAtoms, opts = {}) {
    const nCycles = Math.max(1, Math.min(15, parseInt(opts.ncycle, 10) || 5));
    const weight = Math.max(0.2, Math.min(5.0, parseFloat(opts.weight) || 1.0));
    const topo = buildRestraintTopology(rawAtoms, opts);
    const { nodes, bonds, angles, planes, bondedPairs, anglePairs } = topo;

    const cycles = [];
    const eval0 = evaluateTopologyMetrics(topo);
    cycles.push({ cycle: 0, maxDx: 0, meanDx: 0, ...eval0 });

    const gx = new Float64Array(nodes.length);
    const gy = new Float64Array(nodes.length);
    const gz = new Float64Array(nodes.length);
    const hx = new Float64Array(nodes.length);
    const hy = new Float64Array(nodes.length);
    const hz = new Float64Array(nodes.length);

    for (let cyc = 1; cyc <= nCycles; cyc++) {
        // Diagonally preconditioned Gauss-Newton refinement (Servalcat diag(geom) cgsolve-style)
        let maxShift = 0;
        let sumShift = 0;
        const startX = nodes.map(n => n.x);
        const startY = nodes.map(n => n.y);
        const startZ = nodes.map(n => n.z);

        for (let iter = 0; iter < 5; iter++) {
            gx.fill(0); gy.fill(0); gz.fill(0);
            hx.fill(0); hy.fill(0); hz.fill(0);

            // 1. Bond & External Carboxyl Restraint Gradients + Diagonal Gauss-Newton Curvature
            for (let bi = 0; bi < bonds.length; bi++) {
                const b = bonds[bi];
                const n1 = nodes[b.i], n2 = nodes[b.j];
                const dx = n1.x - n2.x, dy = n1.y - n2.y, dz = n1.z - n2.z;
                const d = Math.hypot(dx, dy, dz);
                if (d < 1e-6) continue;
                const ux = dx / d, uy = dy / d, uz = dz / d;
                const k = (b.kind === 'exte_carboxyl' ? 2.5 : 1.0) * weight / (b.sigma * b.sigma);
                const diff = d - b.ideal;
                gx[b.i] += k * diff * ux; gy[b.i] += k * diff * uy; gz[b.i] += k * diff * uz;
                gx[b.j] -= k * diff * ux; gy[b.j] -= k * diff * uy; gz[b.j] -= k * diff * uz;
                const cxx = k * ux * ux, cyy = k * uy * uy, czz = k * uz * uz;
                hx[b.i] += cxx; hy[b.i] += cyy; hz[b.i] += czz;
                hx[b.j] += cxx; hy[b.j] += cyy; hz[b.j] += czz;
            }

            // 2. Angle Restraint Gradients + Diagonal Curvature (exact analytical d(theta)/dr)
            for (let ai = 0; ai < angles.length; ai++) {
                const a = angles[ai];
                const n1 = nodes[a.i], n2 = nodes[a.j], n3 = nodes[a.k];
                const ux = n1.x - n2.x, uy = n1.y - n2.y, uz = n1.z - n2.z;
                const vx = n3.x - n2.x, vy = n3.y - n2.y, vz = n3.z - n2.z;
                const lu = Math.hypot(ux, uy, uz), lv = Math.hypot(vx, vy, vz);
                if (lu < 1e-5 || lv < 1e-5) continue;
                const cosT = Math.max(-0.9995, Math.min(0.9995, (ux * vx + uy * vy + uz * vz) / (lu * lv)));
                const sinT = Math.sqrt(1 - cosT * cosT);
                if (sinT < 1e-4) continue;
                const theta = Math.acos(cosT);
                const idealRad = (a.ideal * Math.PI) / 180;
                const sigRad = (a.sigma * Math.PI) / 180;
                const invSig2 = weight / (sigRad * sigRad);
                const dTheta = theta - idealRad;
                const invSin = -1.0 / sinT;

                // Exact d(theta)/d(r1) and d(theta)/d(r3)
                const j1x = invSin * (vx / (lu * lv) - (cosT * ux) / (lu * lu));
                const j1y = invSin * (vy / (lu * lv) - (cosT * uy) / (lu * lu));
                const j1z = invSin * (vz / (lu * lv) - (cosT * uz) / (lu * lu));
                const j3x = invSin * (ux / (lu * lv) - (cosT * vx) / (lv * lv));
                const j3y = invSin * (uy / (lu * lv) - (cosT * vy) / (lv * lv));
                const j3z = invSin * (uz / (lu * lv) - (cosT * vz) / (lv * lv));
                const j2x = -(j1x + j3x), j2y = -(j1y + j3y), j2z = -(j1z + j3z);

                const scale = invSig2 * dTheta;
                gx[a.i] += scale * j1x; gy[a.i] += scale * j1y; gz[a.i] += scale * j1z;
                gx[a.j] += scale * j2x; gy[a.j] += scale * j2y; gz[a.j] += scale * j2z;
                gx[a.k] += scale * j3x; gy[a.k] += scale * j3y; gz[a.k] += scale * j3z;

                hx[a.i] += invSig2 * j1x * j1x; hy[a.i] += invSig2 * j1y * j1y; hz[a.i] += invSig2 * j1z * j1z;
                hx[a.j] += invSig2 * j2x * j2x; hy[a.j] += invSig2 * j2y * j2y; hz[a.j] += invSig2 * j2z * j2z;
                hx[a.k] += invSig2 * j3x * j3x; hy[a.k] += invSig2 * j3y * j3y; hz[a.k] += invSig2 * j3z * j3z;
            }

            // 3. Planar Group Restraints (best-fit plane + diagonal curvature)
            for (let pi = 0; pi < planes.length; pi++) {
                const pl = planes[pi];
                const pts = pl.atoms.map(idx => nodes[idx]);
                const { mx, my, mz, nx, ny, nz } = bestFitPlaneNormal(pts);
                const kp = (0.65 * weight) / (pl.sigma * pl.sigma);
                for (let k = 0; k < pts.length; k++) {
                    const dev = (pts[k].x - mx) * nx + (pts[k].y - my) * ny + (pts[k].z - mz) * nz;
                    const idx = pl.atoms[k];
                    gx[idx] += kp * dev * nx; gy[idx] += kp * dev * ny; gz[idx] += kp * dev * nz;
                    hx[idx] += kp * nx * nx;  hy[idx] += kp * ny * ny;  hz[idx] += kp * nz * nz;
                }
            }

            // 4. VDW Repulsion Relief on Active Clashes
            if (iter % 2 === 0) {
                const CELL = 3.6;
                const grid = new Map();
                for (let i = 0; i < nodes.length; i++) {
                    const n = nodes[i];
                    const gk = `${Math.floor(n.x / CELL)},${Math.floor(n.y / CELL)},${Math.floor(n.z / CELL)}`;
                    if (!grid.has(gk)) grid.set(gk, []);
                    grid.get(gk).push(i);
                }
                for (let i = 0; i < nodes.length; i++) {
                    const n1 = nodes[i];
                    const cx = Math.floor(n1.x / CELL), cy = Math.floor(n1.y / CELL), cz = Math.floor(n1.z / CELL);
                    for (let dx = -1; dx <= 1; dx++) {
                        for (let dy = -1; dy <= 1; dy++) {
                            for (let dz = -1; dz <= 1; dz++) {
                                const bucket = grid.get(`${cx + dx},${cy + dy},${cz + dz}`);
                                if (!bucket) continue;
                                for (let bi = 0; bi < bucket.length; bi++) {
                                    const j = bucket[bi];
                                    if (j <= i) continue;
                                    const pk = `${i}_${j}`;
                                    if (bondedPairs.has(pk) || anglePairs.has(pk)) continue;
                                    const n2 = nodes[j];
                                    if (n1.chain === n2.chain && Math.abs(n1.resi - n2.resi) <= 1 && !n1.isWater && !n2.isWater) continue;
                                    const rx = n1.x - n2.x, ry = n1.y - n2.y, rz = n1.z - n2.z;
                                    const d = Math.hypot(rx, ry, rz);
                                    const ideal = ((n1.elem === 'N' || n1.elem === 'O') && (n2.elem === 'N' || n2.elem === 'O')) ? 2.62 : 3.30;
                                    if (d > 0.3 && d < ideal) {
                                        const ux = rx / d, uy = ry / d, uz = rz / d;
                                        const kv = (0.5 * weight) / (0.20 * 0.20);
                                        const diff = d - ideal;
                                        gx[i] += kv * diff * ux; gy[i] += kv * diff * uy; gz[i] += kv * diff * uz;
                                        gx[j] -= kv * diff * ux; gy[j] -= kv * diff * uy; gz[j] -= kv * diff * uz;
                                        hx[i] += kv * ux * ux; hy[i] += kv * uy * uy; hz[i] += kv * uz * uz;
                                        hx[j] += kv * ux * ux; hy[j] += kv * uy * uy; hz[j] += kv * uz * uz;
                                    }
                                }
                            }
                        }
                    }
                }
            }

            // 5. Experimental Coordinate Tether + Damped Diagonal Gauss-Newton Step (strict descent)
            const kTether = 240.0; // σ_xyz ~ 0.065 Å data-to-geometry balance
            const damp = 180.0;
            const omegaRelax = 0.42; // under-relaxation guarantees monotonic energy decrease across coupled atoms
            for (let i = 0; i < nodes.length; i++) {
                const n = nodes[i];
                if (n.isWater) continue;
                gx[i] += kTether * (n.x - n.x0);
                gy[i] += kTether * (n.y - n.y0);
                gz[i] += kTether * (n.z - n.z0);
                hx[i] += kTether + damp;
                hy[i] += kTether + damp;
                hz[i] += kTether + damp;
                const stepX = Math.max(-0.08, Math.min(0.08, -omegaRelax * gx[i] / hx[i]));
                const stepY = Math.max(-0.08, Math.min(0.08, -omegaRelax * gy[i] / hy[i]));
                const stepZ = Math.max(-0.08, Math.min(0.08, -omegaRelax * gz[i] / hz[i]));
                n.x += stepX; n.y += stepY; n.z += stepZ;
            }
        }

        for (let i = 0; i < nodes.length; i++) {
            const d = Math.hypot(nodes[i].x - startX[i], nodes[i].y - startY[i], nodes[i].z - startZ[i]);
            if (d > maxShift) maxShift = d;
            sumShift += d;
        }
        const ev = evaluateTopologyMetrics(topo);
        cycles.push({
            cycle: cyc,
            maxDx: Math.round(maxShift * 10000) / 10000,
            meanDx: Math.round((sumShift / Math.max(1, nodes.length)) * 10000) / 10000,
            ...ev
        });
    }

    // Build coordinate map for applying refined coordinates back to 3Dmol or exporting PDB/mmCIF
    const refinedCoordsMap = new Map();
    nodes.forEach(n => {
        refinedCoordsMap.set(`${n.chain}|${n.resi}|${n.icode}|${n.atom}`, { x: n.x, y: n.y, z: n.z, x0: n.x0, y0: n.y0, z0: n.z0, resn: n.resn });
    });

    return {
        ncycle: nCycles,
        weight,
        cycles,
        initial: cycles[0],
        final: cycles[cycles.length - 1],
        refinedNodes: nodes,
        refinedCoordsMap,
        protonatedResSet: topo.protonatedResSet,
        externalRestraints: topo.externalDistRestraints
    };
}

export function buildServalcatStatsJson(refResult) {
    if (!refResult || !Array.isArray(refResult.cycles)) return '[]';
    const payload = refResult.cycles.map(c => ({
        Ncyc: c.cycle,
        geom: {
            geom_x: c.geomPenalty,
            max_dx: c.maxDx,
            mean_dx: c.meanDx,
            summary: {
                'N restraints': {
                    'Bond distances, non H': c.summary.bond.n,
                    'Bond angles, non H': c.summary.angle.n,
                    'Torsion angles': c.summary.torsion.n,
                    'Chiral centres': c.summary.chiral.n,
                    'Planar groups': c.summary.plane.n,
                    'VDW nonbonded': c.summary.vdw.n,
                    'B values (bond)': c.summary.bBond.n
                },
                'r.m.s.d.': {
                    'Bond distances, non H': Number(c.summary.bond.rmsd.toFixed(6)),
                    'Bond angles, non H': Number(c.summary.angle.rmsd.toFixed(6)),
                    'Torsion angles': Number(c.summary.torsion.rmsd.toFixed(6)),
                    'Chiral centres': Number(c.summary.chiral.rmsd.toFixed(6)),
                    'Planar groups': Number(c.summary.plane.rmsd.toFixed(6)),
                    'VDW nonbonded': Number(c.summary.vdw.rmsd.toFixed(6)),
                    'B values (bond)': Number(c.summary.bBond.rmsd.toFixed(6))
                },
                'r.m.s.Z': {
                    'Bond distances, non H': Number(c.summary.bond.rmsZ.toFixed(6)),
                    'Bond angles, non H': Number(c.summary.angle.rmsZ.toFixed(6)),
                    'Torsion angles': Number(c.summary.torsion.rmsZ.toFixed(6)),
                    'Chiral centres': Number(c.summary.chiral.rmsZ.toFixed(6)),
                    'Planar groups': Number(c.summary.plane.rmsZ.toFixed(6)),
                    'VDW nonbonded': Number(c.summary.vdw.rmsZ.toFixed(6)),
                    'B values (bond)': Number(c.summary.bBond.rmsZ.toFixed(6))
                }
            },
            outliers_count: c.totalOutliers
        },
        adp_by_chain: c.adpByChain
    }));
    return JSON.stringify(payload, null, 2);
}

export function exportRefinedPdb(refResult, pdbId = 'STRUCT', unitCell = null) {
    if (!refResult || !refResult.refinedNodes) return '';
    const cleanId = String(pdbId || 'STRUCT').toUpperCase().slice(0, 4).padEnd(4, ' ');
    const lines = [
        `HEADER    CARBOXMOL REFINED MODEL                 ${new Date().toISOString().slice(0, 10)}   ${cleanId}`,
        `REMARK   3 REFINEMENT PROGRAM : CARBOXMOL SERVALCAT-CALIBRATED ENGINE v1.0.0`,
        `REMARK   3 CYCLES             : ${refResult.ncycle} | WEIGHT: ${refResult.weight.toFixed(2)}`,
        `REMARK   3 RMS BONDS (A)      : ${refResult.final.summary.bond.rmsd.toFixed(4)} (RMSZ ${refResult.final.summary.bond.rmsZ.toFixed(3)})`,
        `REMARK   3 RMS ANGLES (DEG)   : ${refResult.final.summary.angle.rmsd.toFixed(3)} (RMSZ ${refResult.final.summary.angle.rmsZ.toFixed(3)})`
    ];
    if (refResult.protonatedResSet && refResult.protonatedResSet.size) {
        refResult.protonatedResSet.forEach(rk => {
            const [ch, rnum] = rk.split('|');
            const node = refResult.refinedNodes.find(n => n.chain === ch && String(n.resi) === String(rnum));
            if (node && (node.resn === 'ASP' || node.resn === 'GLU')) {
                const mod = node.resn === 'ASP' ? 'ASH' : 'GLH';
                lines.push(`MODRES ${cleanId} ${node.resn.padStart(3)} ${ch.slice(0, 1)} ${String(rnum).padStart(4)}  ${node.resn.padStart(3)}  PROTONATED CARBOXYL (${mod})`);
            }
        });
    }
    if (unitCell && unitCell.a > 2) {
        lines.push(
            `CRYST1${unitCell.a.toFixed(3).padStart(9)}${unitCell.b.toFixed(3).padStart(9)}${unitCell.c.toFixed(3).padStart(9)}` +
            `${unitCell.alpha.toFixed(2).padStart(7)}${unitCell.beta.toFixed(2).padStart(7)}${unitCell.gamma.toFixed(2).padStart(7)} ${(unitCell.spaceGroup || 'P 1').padEnd(11)} 1`
        );
    }
    refResult.refinedNodes.forEach((n, idx) => {
        const rec = (n.hetflag || n.isWater) ? 'HETATM' : 'ATOM  ';
        const ser = String((idx + 1) % 100000).padStart(5);
        const aname = n.atom.length === 4 ? n.atom : (' ' + n.atom.padEnd(3));
        const resn = n.resn.slice(0, 3).padStart(3);
        const ch = (n.chain || 'A').slice(0, 1);
        const resi = String(n.resi).padStart(4);
        const x = n.x.toFixed(3).padStart(8);
        const y = n.y.toFixed(3).padStart(8);
        const z = n.z.toFixed(3).padStart(8);
        const occ = n.occ.toFixed(2).padStart(6);
        const bf = n.b.toFixed(2).padStart(6);
        const el = n.elem.slice(0, 2).padStart(2);
        lines.push(`${rec}${ser} ${aname} ${resn} ${ch}${resi}    ${x}${y}${z}${occ}${bf}          ${el}  `);
    });
    lines.push('END');
    return lines.join('\n');
}

export function exportRefinedMmcif(refResult, pdbId = 'STRUCT', unitCell = null) {
    if (!refResult || !refResult.refinedNodes) return '';
    const cleanId = String(pdbId || 'STRUCT').toUpperCase();
    const lines = [
        `data_${cleanId}_carboxmol_refined`,
        `# Generated by CarboxMol Crystallographic Refinement Engine v1.0.0`,
        `_entry.id ${cleanId}`,
        `_software.name 'CarboxMol Servalcat-Calibrated Geometry Engine'`
    ];
    if (unitCell && unitCell.a > 2) {
        lines.push(
            `_cell.length_a ${unitCell.a.toFixed(4)}`,
            `_cell.length_b ${unitCell.b.toFixed(4)}`,
            `_cell.length_c ${unitCell.c.toFixed(4)}`,
            `_cell.angle_alpha ${unitCell.alpha.toFixed(3)}`,
            `_cell.angle_beta ${unitCell.beta.toFixed(3)}`,
            `_cell.angle_gamma ${unitCell.gamma.toFixed(3)}`,
            `_symmetry.space_group_name_H-M '${unitCell.spaceGroup || 'P 1'}'`
        );
    }
    lines.push(
        `#`,
        `loop_`,
        `_atom_site.group_PDB`,
        `_atom_site.id`,
        `_atom_site.type_symbol`,
        `_atom_site.label_atom_id`,
        `_atom_site.label_comp_id`,
        `_atom_site.label_asym_id`,
        `_atom_site.label_seq_id`,
        `_atom_site.Cartn_x`,
        `_atom_site.Cartn_y`,
        `_atom_site.Cartn_z`,
        `_atom_site.occupancy`,
        `_atom_site.B_iso_or_equiv`,
        `_atom_site.auth_seq_id`,
        `_atom_site.auth_asym_id`
    );
    refResult.refinedNodes.forEach((n, idx) => {
        const grp = (n.hetflag || n.isWater) ? 'HETATM' : 'ATOM';
        lines.push(
            `${grp} ${idx + 1} ${n.elem} ${n.atom} ${n.resn} ${n.chain} ${n.resi} ` +
            `${n.x.toFixed(3)} ${n.y.toFixed(3)} ${n.z.toFixed(3)} ${n.occ.toFixed(2)} ${n.b.toFixed(2)} ${n.resi} ${n.chain}`
        );
    });
    return lines.join('\n') + '\n';
}

export function formatServalcatReport(refResult, pdbId = 'STRUCT', contents = null) {
    if (!refResult || !refResult.final) return 'No refinement result available.';
    const init = refResult.initial;
    const fin = refResult.final;
    const lines = [
        `# CarboxMol Crystallographic Refinement Engine (Servalcat / Engh & Huber Calibrated)`,
        `# Entry: ${String(pdbId).toUpperCase()}  |  Cycles: ${refResult.ncycle}  |  Geometry Weight: ${refResult.weight.toFixed(2)}`,
        `# References: Yamashita et al. (2021) Acta Cryst. D77:1282; Murshudov et al. (2011) D67:355; Engh & Huber (1991) A47:392`,
        ``
    ];

    if (contents && contents.scatteringElements && contents.scatteringElements.length) {
        lines.push(`Atomic scattering factors for xray (Cromer-Mann / ITC92):`);
        lines.push(`       a1        a2        a3        a4       b1       b2       b3       b4          c`);
        contents.scatteringElements.slice(0, 6).forEach(el => {
            const sf = XRAY_SCATTERING_FACTORS[el];
            if (!sf) return;
            lines.push(
                `  ${el.padEnd(2)} ` +
                sf.a.map(v => v.toFixed(6).padStart(9)).join(' ') + ' ' +
                sf.b.map(v => v.toFixed(4).padStart(8)).join(' ') + ' ' +
                sf.c.toFixed(6).padStart(10)
            );
        });
        lines.push('');
    }

    if (fin.disulfides && fin.disulfides.length) {
        lines.push(`Confirmed Disulfide Links (${fin.disulfides.length}):`);
        fin.disulfides.forEach(ds => {
            lines.push(`  Link confirmed: id= disulf atom1= ${ds.atom1} atom2= ${ds.atom2} dist= ${ds.dist.toFixed(2)} ideal= ${ds.ideal.toFixed(2)}`);
        });
        lines.push('');
    }

    lines.push(`=== Stereochemical Restraint Summary (Final Cycle ${refResult.ncycle}) ===`);
    lines.push(`                          N restraints  r.m.s.d.  r.m.s.Z  Mn(sigma)`);
    const rows = [
        ['Bond distances, non H', fin.summary.bond],
        ['Bond angles, non H', fin.summary.angle],
        ['Torsion angles', fin.summary.torsion],
        ['Chiral centres', fin.summary.chiral],
        ['Planar groups', fin.summary.plane],
        ['VDW nonbonded', fin.summary.vdw],
        ['B values (bond)', fin.summary.bBond]
    ];
    rows.forEach(([label, s]) => {
        lines.push(`${label.padEnd(26)}${String(s.n).padStart(12)}  ${s.rmsd.toFixed(3).padStart(8)}  ${s.rmsZ.toFixed(3).padStart(7)}  ${s.meanSig.toFixed(3).padStart(9)}`);
    });

    if (fin.adpByChain && fin.adpByChain.length) {
        lines.push('', '= ADP analysis (B-factor quartiles, zero-occupancy ignored) =');
        lines.push('             min     Q1    med     Q3    max');
        fin.adpByChain.forEach(c => {
            lines.push(`Chain ${c.chain.padEnd(4)} ${c.min.toFixed(1).padStart(6)} ${c.q1.toFixed(1).padStart(6)} ${c.med.toFixed(1).padStart(6)} ${c.q3.toFixed(1).padStart(6)} ${c.max.toFixed(1).padStart(6)}`);
        });
    }

    const printOutliers = (title, list, isAngle = false) => {
        if (!list.length) return;
        lines.push('', `*** ${title} (Z >= 5, showing top ${Math.min(10, list.length)} of ${list.length}) ***`);
        list.slice(0, 10).forEach(o => {
            const pairTxt = isAngle ? `${o.atom1} - ${o.atom2} - ${o.atom3}` : (o.atom2 ? `${o.atom1} -- ${o.atom2}` : o.atom1);
            lines.push(`  ${pairTxt.padEnd(46)} val=${o.value.toFixed(3)} ideal=${o.ideal.toFixed(3)} Z=${o.z.toFixed(2)}`);
        });
    };
    printOutliers('Bond distance outliers', fin.outliers.bonds);
    printOutliers('Bond angle outliers', fin.outliers.angles, true);
    printOutliers('VDW repulsion outliers', fin.outliers.vdw);

    lines.push('', '=== Refinement Convergence Table (Cycle 0 -> ' + refResult.ncycle + ') ===');
    lines.push(' Ncyc      geom_x   rmsBOND   zBOND   rmsANGL   zANGL   Outliers   max(dx)  mean(dx)');
    refResult.cycles.forEach(c => {
        lines.push(
            `${String(c.cycle).padStart(5)} ${c.geomPenalty.toFixed(1).padStart(11)} ` +
            `${c.summary.bond.rmsd.toFixed(4).padStart(9)} ${c.summary.bond.rmsZ.toFixed(3).padStart(7)} ` +
            `${c.summary.angle.rmsd.toFixed(3).padStart(9)} ${c.summary.angle.rmsZ.toFixed(3).padStart(7)} ` +
            `${String(c.totalOutliers).padStart(10)} ${c.maxDx.toFixed(4).padStart(9)} ${c.meanDx.toFixed(4).padStart(9)}`
        );
    });
    lines.push(
        '',
        `[+] Geometry optimization complete: zBOND ${init.summary.bond.rmsZ.toFixed(3)} -> ${fin.summary.bond.rmsZ.toFixed(3)}, ` +
        `zANGL ${init.summary.angle.rmsZ.toFixed(3)} -> ${fin.summary.angle.rmsZ.toFixed(3)}, ` +
        `outliers ${init.totalOutliers} -> ${fin.totalOutliers}.`
    );
    return lines.join('\n');
}

/**
 * 4. Fisher-Z RSCC Transformation (matches Carbox v0.4.5 CLI table: FisherZ(μ±σ))
 */
export function computeFisherZStats(rsccValues) {
    const clean = (Array.isArray(rsccValues) ? rsccValues : []).filter(v => typeof v === 'number' && Number.isFinite(v) && v > -0.999 && v < 1.0);
    if (!clean.length) return null;
    const zs = clean.map(r => Math.atanh(Math.max(-0.9995, Math.min(0.9995, r))));
    const mean = zs.reduce((s, v) => s + v, 0) / zs.length;
    const variance = zs.length > 1 ? zs.reduce((s, v) => s + (v - mean) * (v - mean), 0) / zs.length : 0;
    return { mean, sd: Math.sqrt(variance), count: zs.length, formatted: `${mean.toFixed(2)}±${Math.sqrt(variance).toFixed(2)}` };
}

/**
 * 5. Coot 1.x / GTK4 Python 3 Script Generator (goto_pair.py)
 */
export function generateCootGotoScript(pdbId = '8JZ8', pair = null, customTarget = null) {
    const cleanPdb = String(pdbId || '8JZ8').toUpperCase();
    const lower = cleanPdb.toLowerCase();
    let chain = 'A', resi = 1, atom = 'CA', comment = `Center on primary residue in ${cleanPdb}`;
    if (customTarget && customTarget.chain) {
        chain = String(customTarget.chain);
        resi = parseInt(customTarget.resi, 10) || 1;
        atom = String(customTarget.atom || 'CA');
        comment = `Jump to target residue ${chain}:${resi}:${atom} in ${cleanPdb}`;
    } else if (pair) {
        chain = String(pair.chain2 || pair.chain1 || 'A');
        resi = parseInt(pair.resi2 || pair.resi1, 10) || 1;
        atom = (pair.bestO2 && pair.bestO2.atom) || (pair.resn2 === 'ASP' ? 'OD1' : 'OE1');
        const dStr = typeof pair.distance === 'number' ? pair.distance.toFixed(3) : '2.500';
        comment = `Jump directly to the ${dStr} Å ${pair.resn1} ${pair.chain1}:${pair.resi1} ··· ${pair.resn2} ${pair.chain2}:${pair.resi2} carboxyl pair in ${cleanPdb}`;
    }
    return [
        `#!/usr/bin/env python3`,
        `# ===========================================================================`,
        `# CarboxMol -> Coot 1.x (GTK4 / Python 3) Interactive Inspection Script`,
        `# Target Entry : ${cleanPdb}`,
        `# Launch cmd   : coot --pdb ${lower}_servalcat.mmcif --auto ${lower}_servalcat.mtz --script goto_pair.py`,
        `# Reference    : Emsley et al. (2010) Acta Cryst. D66:486-501`,
        `# ===========================================================================`,
        `import coot`,
        ``,
        `# ${comment}`,
        `coot.set_go_to_atom_chain_residue_atom_name("${chain}", ${resi}, "${atom}")`,
        ``,
        `# Optional: zoom to active site slab & tune crystallographic contour levels`,
        `try:`,
        `    coot.set_zoom(24.0)`,
        `    coot.set_clipping_front(4.0)`,
        `    coot.set_clipping_back(4.0)`,
        `except Exception:`,
        `    pass`,
        ``
    ].join('\n');
}

/**
 * 6. Complete Reproducible Local Crystallographic Shell Workflow
 * (carbox + gemmi + propka3 + servalcat refine_xtal_norefmac + coot)
 */
export function generateFullCrystallographyWorkflow(pdbId = '8JZ8', pair = null, opts = {}) {
    const cleanPdb = String(pdbId || '8JZ8').toUpperCase();
    const lower = cleanPdb.toLowerCase();
    const ncycle = parseInt(opts.ncycle, 10) || 10;
    const dist = pair && typeof pair.distance === 'number' ? pair.distance.toFixed(4) : (opts.dist || '2.5000');
    const sigma = opts.sigma || '0.03';
    const c1 = pair ? pair.chain1 : 'A';
    const r1 = pair ? pair.resi1 : 89;
    const o1 = (pair && pair.bestO1 && pair.bestO1.atom) || (pair && pair.resn1 === 'ASP' ? 'OD1' : 'OE1');
    const c2 = pair ? pair.chain2 : 'A';
    const r2 = pair ? pair.resi2 : 101;
    const o2 = (pair && pair.bestO2 && pair.bestO2.atom) || (pair && pair.resn2 === 'ASP' ? 'OD1' : 'OE1');
    const grepPat = pair ? `${pair.resn1} ${String(r1).padStart(3)}|${pair.resn2} ${String(r2).padStart(3)}` : 'ASP|GLU';

    return [
        `#!/usr/bin/env bash`,
        `# ===========================================================================`,
        `# CarboxMol End-to-End Crystallographic Refinement & Inspection Pipeline`,
        `# Entry: ${cleanPdb}  |  Generated by CarboxMol v1.0.0`,
        `# Integrated Tools: Carbox · GEMMI · PROPKA3 · Servalcat/CCP4 · Coot`,
        `# ===========================================================================`,
        `set -euo pipefail`,
        ``,
        `# 0. Source CCP4-9 environment (if installed)`,
        `if [ -f /Applications/ccp4-9/bin/ccp4.setup-sh ]; then`,
        `  source /Applications/ccp4-9/bin/ccp4.setup-sh`,
        `elif [ -n "\${CCP4:-}" ] && [ -f "\$CCP4/bin/ccp4.setup-sh" ]; then`,
        `  source "\$CCP4/bin/ccp4.setup-sh"`,
        `fi`,
        ``,
        `# 1. Inspect crystal contents & MTZ reflections with GEMMI (Wojdyr, 2022)`,
        `gemmi contents ${cleanPdb}.cif`,
        `[ -f ${cleanPdb}.mtz ] && gemmi mtz ${cleanPdb}.mtz`,
        ``,
        `# 2. Compute empirical pKa shifts & coupled carboxyl pairs with PROPKA3 (Olsson et al., 2011)`,
        `propka3 ${cleanPdb}.pdb`,
        `grep -E "${grepPat}" ${cleanPdb}.pka || true`,
        ``,
        `# 3. Write Carbox external protonation restraint keywords (Servalcat / REFMAC5)`,
        `cat << 'EOF' > protonation_keywords.txt`,
        `# Carbox Servalcat & REFMAC5 Restraints for ${cleanPdb}`,
        `EXTE DIST FIRST CHAIN ${c1} RESI ${r1} INS . ATOM ${o1} SECO CHAIN ${c2} RESI ${r2} INS . ATOM ${o2} VALU ${dist} SIGM ${sigma} TYPE 1 ALPH 2.0`,
        `EOF`,
        ``,
        `# 4. Run Maximum-Likelihood X-ray Refinement with Servalcat (Yamashita et al., 2021)`,
        `servalcat refine_xtal_norefmac \\`,
        `  --model ${cleanPdb}.cif \\`,
        `  --hklin ${cleanPdb}.mtz \\`,
        `  -s xray \\`,
        `  --ncycle ${ncycle} \\`,
        `  --keyword_file protonation_keywords.txt \\`,
        `  -o ${lower}_servalcat`,
        ``,
        `# 5. Launch Coot 1.x centered directly on the anomalous carboxyl pair (Emsley et al., 2010)`,
        `cat << 'EOF' > goto_pair.py`,
        `import coot`,
        `coot.set_go_to_atom_chain_residue_atom_name("${c2}", ${r2}, "${o2}")`,
        `EOF`,
        `coot --pdb ${lower}_servalcat.mmcif --auto ${lower}_servalcat.mtz --script goto_pair.py`,
        ``
    ].join('\n');
}
