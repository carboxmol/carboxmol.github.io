/**
 * CarboxMol Real-Time Crystallographic Symmetry Mates Engine (v0.8.1)
 *
 * Generates exact crystallographic symmetry-related copies around the active
 * focal site for all 65 chiral macromolecular (Sohncke) space groups plus
 * explicit PDB REMARK 290 SMTRY matrices, rendered directly via GPU GL_LINES
 * (Coot / GemmiMol `I = toggle symmetry` parity).
 */

import { WATER_RESNAMES } from '../core/config.js';

// Compact generator definitions for all 65 chiral protein space groups (ITA standard settings)
// Format: { num, hm, cent (P|C|I|F|H), gens: ['x,y,z' triplets] }
const CHIRAL_SPACE_GROUPS = [
    // Triclinic
    { num: 1, hm: 'P 1', cent: 'P', gens: [] },
    // Monoclinic (unique axis b)
    { num: 3, hm: 'P 1 2 1', cent: 'P', gens: ['-x,y,-z'] },
    { num: 4, hm: 'P 1 21 1', cent: 'P', gens: ['-x,y+1/2,-z'] },
    { num: 5, hm: 'C 1 2 1', cent: 'C', gens: ['-x,y,-z'] },
    // Orthorhombic
    { num: 16, hm: 'P 2 2 2', cent: 'P', gens: ['-x,-y,z', '-x,y,-z'] },
    { num: 17, hm: 'P 2 2 21', cent: 'P', gens: ['-x,-y,z+1/2', '-x,y,-z+1/2'] },
    { num: 18, hm: 'P 21 21 2', cent: 'P', gens: ['-x,-y,z', '-x+1/2,y+1/2,-z'] },
    { num: 19, hm: 'P 21 21 21', cent: 'P', gens: ['-x+1/2,-y,z+1/2', '-x,y+1/2,-z+1/2'] },
    { num: 20, hm: 'C 2 2 21', cent: 'C', gens: ['-x,-y,z+1/2', '-x,y,-z+1/2'] },
    { num: 21, hm: 'C 2 2 2', cent: 'C', gens: ['-x,-y,z', '-x,y,-z'] },
    { num: 22, hm: 'F 2 2 2', cent: 'F', gens: ['-x,-y,z', '-x,y,-z'] },
    { num: 23, hm: 'I 2 2 2', cent: 'I', gens: ['-x,-y,z', '-x,y,-z'] },
    { num: 24, hm: 'I 21 21 21', cent: 'I', gens: ['-x+1/2,-y,z+1/2', '-x,y+1/2,-z+1/2'] },
    // Tetragonal
    { num: 75, hm: 'P 4', cent: 'P', gens: ['-y,x,z'] },
    { num: 76, hm: 'P 41', cent: 'P', gens: ['-y,x,z+1/4'] },
    { num: 77, hm: 'P 42', cent: 'P', gens: ['-y,x,z+1/2'] },
    { num: 78, hm: 'P 43', cent: 'P', gens: ['-y,x,z+3/4'] },
    { num: 79, hm: 'I 4', cent: 'I', gens: ['-y,x,z'] },
    { num: 80, hm: 'I 41', cent: 'I', gens: ['-y+1/2,x,z+1/4'] },
    { num: 89, hm: 'P 4 2 2', cent: 'P', gens: ['-y,x,z', '-x,y,-z'] },
    { num: 90, hm: 'P 4 21 2', cent: 'P', gens: ['-y,x,z', '-x+1/2,y+1/2,-z'] },
    { num: 91, hm: 'P 41 2 2', cent: 'P', gens: ['-y,x,z+1/4', '-x,y,-z'] },
    { num: 92, hm: 'P 41 21 2', cent: 'P', gens: ['-y+1/2,x+1/2,z+1/4', '-x+1/2,y+1/2,-z+1/4'] },
    { num: 93, hm: 'P 42 2 2', cent: 'P', gens: ['-y,x,z+1/2', '-x,y,-z'] },
    { num: 94, hm: 'P 42 21 2', cent: 'P', gens: ['-y+1/2,x+1/2,z+1/2', '-x+1/2,y+1/2,-z+1/2'] },
    { num: 95, hm: 'P 43 2 2', cent: 'P', gens: ['-y,x,z+3/4', '-x,y,-z'] },
    { num: 96, hm: 'P 43 21 2', cent: 'P', gens: ['-y+1/2,x+1/2,z+3/4', '-x+1/2,y+1/2,-z+3/4'] },
    { num: 97, hm: 'I 4 2 2', cent: 'I', gens: ['-y,x,z', '-x,y,-z'] },
    { num: 98, hm: 'I 41 2 2', cent: 'I', gens: ['-y+1/2,x,z+1/4', '-x,y+1/2,-z+1/4'] },
    // Trigonal / Rhombohedral (hexagonal axes)
    { num: 143, hm: 'P 3', cent: 'P', gens: ['-y,x-y,z'] },
    { num: 144, hm: 'P 31', cent: 'P', gens: ['-y,x-y,z+1/3'] },
    { num: 145, hm: 'P 32', cent: 'P', gens: ['-y,x-y,z+2/3'] },
    { num: 146, hm: 'H 3', cent: 'H', gens: ['-y,x-y,z'] },
    { num: 149, hm: 'P 3 1 2', cent: 'P', gens: ['-y,x-y,z', '-y,-x,-z'] },
    { num: 150, hm: 'P 3 2 1', cent: 'P', gens: ['-y,x-y,z', 'y,x,-z'] },
    { num: 151, hm: 'P 31 1 2', cent: 'P', gens: ['-y,x-y,z+1/3', '-y,-x,-z+2/3'] },
    { num: 152, hm: 'P 31 2 1', cent: 'P', gens: ['-y,x-y,z+1/3', 'y,x,-z'] },
    { num: 153, hm: 'P 32 1 2', cent: 'P', gens: ['-y,x-y,z+2/3', '-y,-x,-z+1/3'] },
    { num: 154, hm: 'P 32 2 1', cent: 'P', gens: ['-y,x-y,z+2/3', 'y,x,-z'] },
    { num: 155, hm: 'H 3 2', cent: 'H', gens: ['-y,x-y,z', 'y,x,-z'] },
    // Hexagonal
    { num: 168, hm: 'P 6', cent: 'P', gens: ['x-y,x,z'] },
    { num: 169, hm: 'P 61', cent: 'P', gens: ['x-y,x,z+1/6'] },
    { num: 170, hm: 'P 65', cent: 'P', gens: ['x-y,x,z+5/6'] },
    { num: 171, hm: 'P 62', cent: 'P', gens: ['x-y,x,z+1/3'] },
    { num: 172, hm: 'P 64', cent: 'P', gens: ['x-y,x,z+2/3'] },
    { num: 173, hm: 'P 63', cent: 'P', gens: ['x-y,x,z+1/2'] },
    { num: 177, hm: 'P 6 2 2', cent: 'P', gens: ['x-y,x,z', 'y,x,-z'] },
    { num: 178, hm: 'P 61 2 2', cent: 'P', gens: ['x-y,x,z+1/6', 'y,x,-z+1/3'] },
    { num: 179, hm: 'P 65 2 2', cent: 'P', gens: ['x-y,x,z+5/6', 'y,x,-z+2/3'] },
    { num: 180, hm: 'P 62 2 2', cent: 'P', gens: ['x-y,x,z+1/3', 'y,x,-z+2/3'] },
    { num: 181, hm: 'P 64 2 2', cent: 'P', gens: ['x-y,x,z+2/3', 'y,x,-z+1/3'] },
    { num: 182, hm: 'P 63 2 2', cent: 'P', gens: ['x-y,x,z+1/2', 'y,x,-z'] },
    // Cubic
    { num: 195, hm: 'P 2 3', cent: 'P', gens: ['-x,-y,z', 'z,x,y'] },
    { num: 196, hm: 'F 2 3', cent: 'F', gens: ['-x,-y,z', 'z,x,y'] },
    { num: 197, hm: 'I 2 3', cent: 'I', gens: ['-x,-y,z', 'z,x,y'] },
    { num: 198, hm: 'P 21 3', cent: 'P', gens: ['-x+1/2,-y,z+1/2', 'z,x,y'] },
    { num: 199, hm: 'I 21 3', cent: 'I', gens: ['-x+1/2,-y,z+1/2', 'z,x,y'] },
    { num: 207, hm: 'P 4 3 2', cent: 'P', gens: ['-y,x,z', 'z,x,y'] },
    { num: 208, hm: 'P 42 3 2', cent: 'P', gens: ['-y+1/2,x+1/2,z+1/2', 'z,x,y'] },
    { num: 209, hm: 'F 4 3 2', cent: 'F', gens: ['-y,x,z', 'z,x,y'] },
    { num: 210, hm: 'F 41 3 2', cent: 'F', gens: ['-y+3/4,x+1/4,z+1/4', 'z,x,y'] },
    { num: 211, hm: 'I 4 3 2', cent: 'I', gens: ['-y,x,z', 'z,x,y'] },
    { num: 212, hm: 'P 43 3 2', cent: 'P', gens: ['-y+1/4,x+3/4,z+3/4', 'z,x,y'] },
    { num: 213, hm: 'P 41 3 2', cent: 'P', gens: ['-y+3/4,x+1/4,z+1/4', 'z,x,y'] },
    { num: 214, hm: 'I 41 3 2', cent: 'I', gens: ['-y+3/4,x+1/4,z+1/4', 'z,x,y'] }
];

const CENTERING_SHIFTS = {
    P: [[0, 0, 0]],
    C: [[0, 0, 0], [0.5, 0.5, 0]],
    A: [[0, 0, 0], [0, 0.5, 0.5]],
    B: [[0, 0, 0], [0.5, 0, 0.5]],
    I: [[0, 0, 0], [0.5, 0.5, 0.5]],
    F: [[0, 0, 0], [0, 0.5, 0.5], [0.5, 0, 0.5], [0.5, 0.5, 0]],
    H: [[0, 0, 0], [2 / 3, 1 / 3, 1 / 3], [1 / 3, 2 / 3, 2 / 3]]
};

const _opCache = new Map();

function normalizeSgKey(s) {
    return String(s || '')
        .toUpperCase()
        .replace(/^R\s*3/, 'H 3')
        .replace(/\s+/g, '')
        .replace(/^P21$/, 'P1211')
        .replace(/^P2$/, 'P121')
        .replace(/^C2$/, 'C121');
}

function parseAxisExpr(expr) {
    const row = [0, 0, 0];
    let trans = 0;
    const cleaned = expr.replace(/\s+/g, '').toLowerCase();
    const tokens = cleaned.match(/[+-]?[^+-]+/g) || [];
    for (const tok of tokens) {
        if (tok === 'x' || tok === '+x') row[0] += 1;
        else if (tok === '-x') row[0] -= 1;
        else if (tok === 'y' || tok === '+y') row[1] += 1;
        else if (tok === '-y') row[1] -= 1;
        else if (tok === 'z' || tok === '+z') row[2] += 1;
        else if (tok === '-z') row[2] -= 1;
        else if (tok.includes('/')) {
            const [num, den] = tok.split('/').map(Number);
            if (isFinite(num) && isFinite(den) && den !== 0) trans += num / den;
        } else {
            const v = parseFloat(tok);
            if (isFinite(v)) trans += v;
        }
    }
    return { row, trans: ((trans % 1) + 1) % 1 };
}

function parseTriplet(str) {
    const parts = str.split(',');
    const a = parseAxisExpr(parts[0] || 'x');
    const b = parseAxisExpr(parts[1] || 'y');
    const c = parseAxisExpr(parts[2] || 'z');
    return {
        R: [a.row[0], a.row[1], a.row[2], b.row[0], b.row[1], b.row[2], c.row[0], c.row[1], c.row[2]],
        t: [a.trans, b.trans, c.trans]
    };
}

function composeOp(opA, opB) {
    const A = opA.R, B = opB.R, ta = opA.t, tb = opB.t;
    const R = [
        A[0]*B[0] + A[1]*B[3] + A[2]*B[6], A[0]*B[1] + A[1]*B[4] + A[2]*B[7], A[0]*B[2] + A[1]*B[5] + A[2]*B[8],
        A[3]*B[0] + A[4]*B[3] + A[5]*B[6], A[3]*B[1] + A[4]*B[4] + A[5]*B[7], A[3]*B[2] + A[4]*B[5] + A[5]*B[8],
        A[6]*B[0] + A[7]*B[3] + A[8]*B[6], A[6]*B[1] + A[7]*B[4] + A[8]*B[7], A[6]*B[2] + A[7]*B[5] + A[8]*B[8]
    ];
    const mod1 = v => {
        const m = ((v % 1) + 1) % 1;
        return Math.abs(m - 1) < 1e-4 || m < 1e-4 ? 0 : Math.round(m * 12) / 12;
    };
    const t = [
        mod1(A[0]*tb[0] + A[1]*tb[1] + A[2]*tb[2] + ta[0]),
        mod1(A[3]*tb[0] + A[4]*tb[1] + A[5]*tb[2] + ta[1]),
        mod1(A[6]*tb[0] + A[7]*tb[1] + A[8]*tb[2] + ta[2])
    ];
    return { R, t };
}

function opKey(op) {
    return `${op.R.join(',')}|${op.t.map(v => Math.round(v * 24)).join(',')}`;
}

export function getSpaceGroupFractionalOps(spaceGroupNameOrNum) {
    const rawKey = String(spaceGroupNameOrNum || 'P 1').trim();
    if (_opCache.has(rawKey)) return _opCache.get(rawKey);

    let sgEntry = null;
    const numMatch = rawKey.match(/(?:SG\s*#?|#)(\d+)/i) || (/^\d+$/.test(rawKey) ? [null, rawKey] : null);
    if (numMatch) {
        const n = parseInt(numMatch[1], 10);
        sgEntry = CHIRAL_SPACE_GROUPS.find(e => e.num === n) || null;
    }
    if (!sgEntry) {
        const norm = normalizeSgKey(rawKey);
        sgEntry = CHIRAL_SPACE_GROUPS.find(e => normalizeSgKey(e.hm) === norm) || null;
    }

    const identity = { R: [1, 0, 0, 0, 1, 0, 0, 0, 1], t: [0, 0, 0] };
    if (!sgEntry) {
        return [identity];
    }

    const gens = sgEntry.gens.map(parseTriplet);
    const shifts = CENTERING_SHIFTS[sgEntry.cent] || CENTERING_SHIFTS.P;
    for (let i = 1; i < shifts.length; i++) {
        gens.push({ R: [1, 0, 0, 0, 1, 0, 0, 0, 1], t: shifts[i] });
    }

    const seen = new Map();
    seen.set(opKey(identity), identity);
    const queue = [identity];
    while (queue.length && seen.size < 192) {
        const cur = queue.shift();
        for (const g of gens) {
            const nxt = composeOp(cur, g);
            const k = opKey(nxt);
            if (!seen.has(k)) {
                seen.set(k, nxt);
                queue.push(nxt);
            }
        }
    }

    const ops = Array.from(seen.values());
    _opCache.set(rawKey, ops);
    return ops;
}

/**
 * Parses explicit REMARK 290 SMTRY1/2/3 Cartesian symmetry operators from PDB text when present.
 */
export function parseRemark290CartesianOps(modelText) {
    if (typeof modelText !== 'string' || !modelText.includes('SMTRY')) return null;
    const byIdx = new Map();
    const lines = modelText.split('\n');
    for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        if (!line.startsWith('REMARK 290')) continue;
        const m = line.match(/SMTRY([123])\s+(\d+)\s+([+-]?\d+\.\d+)\s+([+-]?\d+\.\d+)\s+([+-]?\d+\.\d+)\s+([+-]?\d+\.\d+)/);
        if (!m) continue;
        const row = parseInt(m[1], 10) - 1;
        const id = parseInt(m[2], 10);
        if (!byIdx.has(id)) byIdx.set(id, [[0,0,0,0],[0,0,0,0],[0,0,0,0]]);
        byIdx.get(id)[row] = [parseFloat(m[3]), parseFloat(m[4]), parseFloat(m[5]), parseFloat(m[6])];
    }
    if (byIdx.size < 2) return null;
    const ops = [];
    for (const rows of byIdx.values()) {
        ops.push({
            M: [rows[0][0], rows[0][1], rows[0][2], rows[1][0], rows[1][1], rows[1][2], rows[2][0], rows[2][1], rows[2][2]],
            T: [rows[0][3], rows[1][3], rows[2][3]]
        });
    }
    return ops;
}

function buildCellMatrices(cell) {
    const a = Number(cell.a), b = Number(cell.b), c = Number(cell.c);
    const toRad = Math.PI / 180.0;
    const al = Number(cell.alpha || 90) * toRad;
    const be = Number(cell.beta || 90) * toRad;
    const ga = Number(cell.gamma || 90) * toRad;

    const ax = a;
    const bx = b * Math.cos(ga), by = b * Math.sin(ga);
    const cx = c * Math.cos(be);
    const cy = c * (Math.cos(al) - Math.cos(be) * Math.cos(ga)) / Math.sin(ga);
    const cz = Math.sqrt(Math.max(1e-6, c * c - cx * cx - cy * cy));

    return {
        ortho: (u, v, w) => [u * ax + v * bx + w * cx, v * by + w * cy, w * cz],
        deortho: (x, y, z) => {
            const w = z / cz;
            const v = (y - w * cy) / by;
            const u = (x - v * bx - w * cx) / ax;
            return [u, v, w];
        }
    };
}

/**
 * Extracts covalent bonds (d <= 1.88 A) on non-water atoms using an O(N) spatial hash grid.
 */
function buildAsymBondPairs(atoms) {
    const waterSet = new Set(WATER_RESNAMES.map(w => w.toUpperCase()));
    const cellSize = 2.0;
    const grid = new Map();
    const heavyIdx = [];
    const waterIdx = [];

    for (let i = 0; i < atoms.length; i++) {
        const a = atoms[i];
        const x = Number(a.x), y = Number(a.y), z = Number(a.z);
        if (!isFinite(x) || !isFinite(y) || !isFinite(z)) continue;
        const resn = String(a.resn || '').trim().toUpperCase();
        if (waterSet.has(resn)) {
            waterIdx.push(i);
            continue;
        }
        const elem = String(a.elem || '').trim().toUpperCase();
        if (elem === 'H' || elem === 'D') continue;
        heavyIdx.push(i);
        const gx = Math.floor(x / cellSize), gy = Math.floor(y / cellSize), gz = Math.floor(z / cellSize);
        const key = `${gx},${gy},${gz}`;
        let bucket = grid.get(key);
        if (!bucket) { bucket = []; grid.set(key, bucket); }
        bucket.push(i);
    }

    const bonds = [];
    const maxBondSq = 1.88 * 1.88;
    for (let h = 0; h < heavyIdx.length; h++) {
        const i = heavyIdx[h];
        const a = atoms[i];
        const ax = Number(a.x), ay = Number(a.y), az = Number(a.z);
        const gx = Math.floor(ax / cellSize), gy = Math.floor(ay / cellSize), gz = Math.floor(az / cellSize);
        for (let dx = -1; dx <= 1; dx++) {
            for (let dy = -1; dy <= 1; dy++) {
                for (let dz = -1; dz <= 1; dz++) {
                    const bucket = grid.get(`${gx + dx},${gy + dy},${gz + dz}`);
                    if (!bucket) continue;
                    for (let b = 0; b < bucket.length; b++) {
                        const j = bucket[b];
                        if (j <= i) continue;
                        const o = atoms[j];
                        const ddx = ax - Number(o.x), ddy = ay - Number(o.y), ddz = az - Number(o.z);
                        const d2 = ddx * ddx + ddy * ddy + ddz * ddz;
                        if (d2 > 0.25 && d2 <= maxBondSq) {
                            bonds.push(i, j);
                        }
                    }
                }
            }
        }
    }

    return { bonds, waterIdx };
}

/**
 * Renders real-time crystallographic symmetry mates within `radiusA` of `focalCenter`
 * directly into 3Dmol GPU GL_LINES (lavender wireframe bonds + soft-pink water crosses).
 */
export function renderSymmetryMatesInViewer(viewer, unitCellParams, focalCenter, modelText = '', opts = {}) {
    if (!viewer || !unitCellParams || unitCellParams.a <= 5.0 || unitCellParams.b <= 5.0 || unitCellParams.c <= 5.0) {
        return { shapes: [], mateAtomCount: 0, mateBondCount: 0, operatorCount: 0, spaceGroup: 'P 1' };
    }

    const atoms = viewer.selectedAtoms({}) || [];
    if (!atoms.length) {
        return { shapes: [], mateAtomCount: 0, mateBondCount: 0, operatorCount: 0, spaceGroup: unitCellParams.spaceGroup || 'P 1' };
    }

    const radiusA = Number(opts.radiusA || 15.0);
    const radiusSq = radiusA * radiusA;
    const fx = Number((focalCenter && focalCenter.x) || 0);
    const fy = Number((focalCenter && focalCenter.y) || 0);
    const fz = Number((focalCenter && focalCenter.z) || 0);
    const showSymWaters = opts.showWaters !== false;

    const { ortho, deortho } = buildCellMatrices(unitCellParams);
    const { bonds, waterIdx } = buildAsymBondPairs(atoms);

    // Precompute fractional coords for all atoms once
    const n = atoms.length;
    const fu = new Float64Array(n);
    const fv = new Float64Array(n);
    const fw = new Float64Array(n);
    let cenU = 0, cenV = 0, cenW = 0, validCnt = 0;
    for (let i = 0; i < n; i++) {
        const [u, v, w] = deortho(Number(atoms[i].x || 0), Number(atoms[i].y || 0), Number(atoms[i].z || 0));
        fu[i] = u; fv[i] = v; fw[i] = w;
        if (isFinite(u)) { cenU += u; cenV += v; cenW += w; validCnt++; }
    }
    if (validCnt > 0) { cenU /= validCnt; cenV /= validCnt; cenW /= validCnt; }
    const [fU, fV, fW] = deortho(fx, fy, fz);

    // Prefer explicit PDB REMARK 290 Cartesian ops (converted to fractional), fallback to Space Group generator table
    const cartOps = parseRemark290CartesianOps(modelText);
    const fracOps = getSpaceGroupFractionalOps(unitCellParams.spaceGroup || 'P 1');

    const bondColorHex = opts.bondColor || '#94a3b8';
    const waterColorHex = opts.waterColor || '#c084fc';
    const parseRgb = (hex, fallback) => {
        const h = String(hex || '').replace('#', '');
        const n = parseInt(h.length === 3 ? h.split('').map(c => c + c).join('') : h, 16);
        return isFinite(n) ? [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255] : fallback;
    };
    const bRgb = parseRgb(bondColorHex, [0.51, 0.55, 0.97]);
    const wRgb = parseRgb(waterColorHex, [0.75, 0.52, 0.99]);

    const bondShape = viewer.addShape({
        color: bondColorHex,
        linewidth: 1.25,
        opacity: 0.72,
        clickable: false
    });
    const waterShape = showSymWaters ? viewer.addShape({
        color: waterColorHex,
        linewidth: 1.4,
        opacity: 0.80,
        clickable: false
    }) : null;

    const bondGeo = bondShape.linegeo;
    const waterGeo = waterShape ? waterShape.linegeo : null;

    let mateBondCount = 0;
    let mateWaterCount = 0;
    const maxSymBonds = 28000;

    function pushLine(geo, rgb, x1, y1, z1, x2, y2, z2) {
        const grp = geo.updateGeoGroup(2);
        const off = grp.vertices * 3;
        const va = grp.vertexArray;
        const ca = grp.colorArray;
        va[off] = x1; va[off + 1] = y1; va[off + 2] = z1;
        va[off + 3] = x2; va[off + 4] = y2; va[off + 5] = z2;
        if (ca) {
            ca[off] = rgb[0]; ca[off + 1] = rgb[1]; ca[off + 2] = rgb[2];
            ca[off + 3] = rgb[0]; ca[off + 4] = rgb[1]; ca[off + 5] = rgb[2];
        }
        grp.vertices += 2;
    }

    // Reusable transformed Cartesian coordinate scratch arrays per operator
    const tx = new Float32Array(n);
    const ty = new Float32Array(n);
    const tz = new Float32Array(n);
    const inRange = new Uint8Array(n);

    const opsToUse = cartOps
        ? cartOps.map(op => ({ type: 'cart', M: op.M, T: op.T }))
        : fracOps.map(op => ({ type: 'frac', R: op.R, t: op.t }));

    const isIdentityOp = (op) => {
        if (op.type === 'cart') {
            const M = op.M, T = op.T;
            return Math.abs(M[0] - 1) < 1e-3 && Math.abs(M[4] - 1) < 1e-3 && Math.abs(M[8] - 1) < 1e-3 &&
                Math.abs(M[1]) < 1e-3 && Math.abs(M[2]) < 1e-3 && Math.abs(M[3]) < 1e-3 &&
                Math.abs(M[5]) < 1e-3 && Math.abs(M[6]) < 1e-3 && Math.abs(M[7]) < 1e-3 &&
                Math.abs(T[0]) < 1e-2 && Math.abs(T[1]) < 1e-2 && Math.abs(T[2]) < 1e-2;
        }
        const R = op.R, t = op.t;
        return R[0] === 1 && R[4] === 1 && R[8] === 1 &&
            R[1] === 0 && R[2] === 0 && R[3] === 0 && R[5] === 0 && R[6] === 0 && R[7] === 0 &&
            Math.abs(t[0]) < 1e-4 && Math.abs(t[1]) < 1e-4 && Math.abs(t[2]) < 1e-4;
    };

    for (let oIdx = 0; oIdx < opsToUse.length; oIdx++) {
        if (mateBondCount >= maxSymBonds) break;
        const op = opsToUse[oIdx];
        const opIsId = isIdentityOp(op);

        // Compute base shift so transformed centroid sits closest to focalCenter's unit cell
        let baseU, baseV, baseW;
        if (op.type === 'cart') {
            const [cx0, cy0, cz0] = ortho(cenU, cenV, cenW);
            const sx0 = op.M[0] * cx0 + op.M[1] * cy0 + op.M[2] * cz0 + op.T[0];
            const sy0 = op.M[3] * cx0 + op.M[4] * cy0 + op.M[5] * cz0 + op.T[1];
            const sz0 = op.M[6] * cx0 + op.M[7] * cy0 + op.M[8] * cz0 + op.T[2];
            const [su, sv, sw] = deortho(sx0, sy0, sz0);
            baseU = Math.round(fU - su);
            baseV = Math.round(fV - sv);
            baseW = Math.round(fW - sw);
        } else {
            const su = op.R[0] * cenU + op.R[1] * cenV + op.R[2] * cenW + op.t[0];
            const sv = op.R[3] * cenU + op.R[4] * cenV + op.R[5] * cenW + op.t[1];
            const sw = op.R[6] * cenU + op.R[7] * cenV + op.R[8] * cenW + op.t[2];
            baseU = Math.round(fU - su);
            baseV = Math.round(fV - sv);
            baseW = Math.round(fW - sw);
        }

        for (let du = baseU - 1; du <= baseU + 1; du++) {
            for (let dv = baseV - 1; dv <= baseV + 1; dv++) {
                for (let dw = baseW - 1; dw <= baseW + 1; dw++) {
                    if (opIsId && du === 0 && dv === 0 && dw === 0) continue;
                    const [shiftX, shiftY, shiftZ] = ortho(du, dv, dw);

                    let hits = 0;
                    for (let i = 0; i < n; i++) {
                        let px, py, pz;
                        if (op.type === 'cart') {
                            const ax = Number(atoms[i].x || 0), ay = Number(atoms[i].y || 0), az = Number(atoms[i].z || 0);
                            px = op.M[0] * ax + op.M[1] * ay + op.M[2] * az + op.T[0] + shiftX;
                            py = op.M[3] * ax + op.M[4] * ay + op.M[5] * az + op.T[1] + shiftY;
                            pz = op.M[6] * ax + op.M[7] * ay + op.M[8] * az + op.T[2] + shiftZ;
                        } else {
                            const u = op.R[0] * fu[i] + op.R[1] * fv[i] + op.R[2] * fw[i] + op.t[0] + du;
                            const v = op.R[3] * fu[i] + op.R[4] * fv[i] + op.R[5] * fw[i] + op.t[1] + dv;
                            const w = op.R[6] * fu[i] + op.R[7] * fv[i] + op.R[8] * fw[i] + op.t[2] + dw;
                            [px, py, pz] = ortho(u, v, w);
                        }
                        tx[i] = px; ty[i] = py; tz[i] = pz;
                        const dx = px - fx, dy = py - fy, dz = pz - fz;
                        if (dx * dx + dy * dy + dz * dz <= radiusSq) {
                            inRange[i] = 1;
                            hits++;
                        } else {
                            inRange[i] = 0;
                        }
                    }

                    if (hits === 0) continue;

                    for (let b = 0; b < bonds.length && mateBondCount < maxSymBonds; b += 2) {
                        const i = bonds[b], j = bonds[b + 1];
                        if (inRange[i] || inRange[j]) {
                            pushLine(bondGeo, bRgb, tx[i], ty[i], tz[i], tx[j], ty[j], tz[j]);
                            mateBondCount++;
                        }
                    }

                    if (waterGeo) {
                        const r = 0.24;
                        for (let w = 0; w < waterIdx.length; w++) {
                            const idx = waterIdx[w];
                            if (!inRange[idx]) continue;
                            const wx = tx[idx], wy = ty[idx], wz = tz[idx];
                            pushLine(waterGeo, wRgb, wx - r, wy, wz, wx + r, wy, wz);
                            pushLine(waterGeo, wRgb, wx, wy - r, wz, wx, wy + r, wz);
                            pushLine(waterGeo, wRgb, wx, wy, wz - r, wx, wy, wz + r);
                            mateWaterCount++;
                        }
                    }
                }
            }
        }
    }

    const shapes = [];
    if (mateBondCount > 0) {
        bondGeo.initTypedArrays();
        shapes.push(bondShape);
    } else {
        try { viewer.removeShape(bondShape); } catch (_) {}
    }

    if (waterShape) {
        if (mateWaterCount > 0) {
            waterGeo.initTypedArrays();
            shapes.push(waterShape);
        } else {
            try { viewer.removeShape(waterShape); } catch (_) {}
        }
    }

    return {
        shapes,
        mateAtomCount: mateBondCount + mateWaterCount,
        mateBondCount,
        mateWaterCount,
        operatorCount: opsToUse.length,
        spaceGroup: unitCellParams.spaceGroup || 'P 1'
    };
}
