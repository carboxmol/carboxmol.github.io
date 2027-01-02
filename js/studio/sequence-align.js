/**
 * CarboxMol Interactive Sequence Strip & Kabsch 3D Structure Alignment Engine
 * ============================================================================
 * Provides PyMOL / ChimeraX-class sequence navigation and exact rigid-body
 * structural superposition directly inside WebGL:
 *   1. Interactive 1-letter polymer & heterogen Sequence Strip with click-to-focus
 *      in 3D, ASP/GLU carboxyl highlighting, and active pair markers.
 *   2. Needleman-Wunsch global sequence alignment with BLOSUM-inspired scoring
 *      and automatic best-chain matching across PDB & mmCIF structures.
 *   3. Exact Horn (1987) Unit-Quaternion Kabsch optimal rigid-body superposition
 *      (guaranteed proper right-handed rotation det(R) = +1 via 4x4 Jacobi
 *      eigensolver to machine precision) with C-alpha RMSD, sequence identity,
 *      per-residue deviation profile, 3D dual overlay, and aligned .PDB export.
 */
import { AA_MAP } from '../core/config.js';
import { escapeHtml, showToast } from '../core/dom.js';

export const AA3_TO_1 = Object.freeze({
    ...Object.fromEntries(
        Object.entries(AA_MAP)
            .filter(([k]) => k.length === 3)
            .map(([k, v]) => [k, typeof v === 'string' ? v : v.code])
    ),
    ASH: 'D', GLH: 'E', HID: 'H', HIE: 'H', HIP: 'H',
    CYX: 'C', CYM: 'C', LYN: 'K', MSE: 'M',
    SEP: 'S', TPO: 'T', PTR: 'Y', SEC: 'U', PYL: 'O'
});

const WATER_SET = new Set(['HOH', 'WAT', 'DOD', 'H2O', 'SOL', 'TIP', 'TIP3', 'OH2']);
const ACID_SET = new Set(['D', 'E']);
const BASIC_SET = new Set(['K', 'R', 'H']);
const AROM_SET = new Set(['F', 'W', 'Y']);
const HYDRO_SET = new Set(['A', 'V', 'I', 'L', 'M', 'P']);
const POLAR_SET = new Set(['S', 'T', 'N', 'Q', 'C', 'G']);

function residueGroup(c) {
    if (ACID_SET.has(c)) return 1;
    if (BASIC_SET.has(c)) return 2;
    if (AROM_SET.has(c)) return 3;
    if (HYDRO_SET.has(c)) return 4;
    if (POLAR_SET.has(c)) return 5;
    return 0;
}

function subScore(a, b) {
    if (a === b) return 5;
    const ga = residueGroup(a);
    if (ga !== 0 && ga === residueGroup(b)) return 2;
    return -2;
}

/**
 * Parses PDB or mmCIF text to extract C-alpha polymer chains and full atom records.
 */
export function parseStructureForAlignment(rawText, fmt = 'pdb') {
    const text = String(rawText || '');
    const isCif = fmt === 'cif' || text.includes('_atom_site.');
    const chainMap = new Map();
    const seenCa = new Set();
    const allAtoms = [];

    if (!isCif) {
        const lines = text.split(/\r?\n/);
        for (const line of lines) {
            if (line.startsWith('ENDMDL') && allAtoms.length > 0) break;
            if (!line.startsWith('ATOM  ') && !line.startsWith('HETATM')) continue;
            const isHet = line.startsWith('HETATM');
            const altLoc = line.substring(16, 17).trim();
            if (altLoc && altLoc !== 'A' && altLoc !== '1') continue;
            const atom = line.substring(12, 16).trim();
            const resn = line.substring(17, 20).trim().toUpperCase();
            if (WATER_SET.has(resn)) continue;
            const chain = line.substring(21, 22).trim() || 'A';
            const resi = parseInt(line.substring(22, 26).trim(), 10);
            const x = parseFloat(line.substring(30, 38));
            const y = parseFloat(line.substring(38, 46));
            const z = parseFloat(line.substring(46, 54));
            const occ = parseFloat(line.substring(54, 60));
            const b = parseFloat(line.substring(60, 66));
            const elem = (line.substring(76, 78).trim() || atom.replace(/[0-9]/g, '').slice(0, 1)).toUpperCase();
            if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) continue;

            allAtoms.push({
                het: isHet, atom, resn, chain,
                resi: Number.isFinite(resi) ? resi : 1,
                x, y, z,
                occ: Number.isFinite(occ) ? occ : 1.0,
                b: Number.isFinite(b) ? b : 20.0,
                elem: elem || 'C'
            });

            const code1 = AA3_TO_1[resn];
            if (!isHet && atom === 'CA' && code1) {
                const k = `${chain}:${resi}`;
                if (!seenCa.has(k)) {
                    seenCa.add(k);
                    if (!chainMap.has(chain)) chainMap.set(chain, []);
                    chainMap.get(chain).push({ chain, resi, resn, code1, ca: [x, y, z] });
                }
            }
        }
    } else {
        // mmCIF _atom_site loop parser
        const lines = text.split(/\r?\n/);
        let inLoop = false;
        let cols = [];
        let firstModel = null;
        for (let idx = 0; idx < lines.length; idx++) {
            const trimmed = lines[idx].trim();
            if (trimmed === 'loop_') {
                inLoop = true;
                cols = [];
                continue;
            }
            if (inLoop && trimmed.startsWith('_atom_site.')) {
                cols.push(trimmed.split(/\s+/)[0]);
                continue;
            }
            if (inLoop && cols.length > 0) {
                if (!trimmed || trimmed.startsWith('#') || trimmed.startsWith('_') || trimmed === 'loop_') {
                    if (allAtoms.length > 0) break;
                    inLoop = false;
                    cols = [];
                    continue;
                }
                const toks = trimmed.match(/(?:[^\s"']+|"[^"]*"|'[^']*')+/g);
                if (!toks || toks.length < cols.length) continue;
                const get = (colName) => {
                    const ci = cols.indexOf(colName);
                    return ci >= 0 ? toks[ci].replace(/^['"]|['"]$/g, '') : '';
                };
                const modelNum = get('_atom_site.pdbx_PDB_model_num') || '1';
                if (firstModel === null) firstModel = modelNum;
                if (modelNum !== firstModel) continue;

                const group = get('_atom_site.group_PDB').toUpperCase();
                if (group !== 'ATOM' && group !== 'HETATM') continue;
                const isHet = group === 'HETATM';
                const alt = get('_atom_site.label_alt_id');
                if (alt && alt !== '.' && alt !== '?' && alt !== 'A' && alt !== '1') continue;
                const resn = (get('_atom_site.auth_comp_id') || get('_atom_site.label_comp_id')).toUpperCase();
                if (WATER_SET.has(resn)) continue;
                const atom = get('_atom_site.auth_atom_id') || get('_atom_site.label_atom_id');
                const chain = get('_atom_site.auth_asym_id') || get('_atom_site.label_asym_id') || 'A';
                const resi = parseInt(get('_atom_site.auth_seq_id') || get('_atom_site.label_seq_id'), 10);
                const x = parseFloat(get('_atom_site.Cartn_x'));
                const y = parseFloat(get('_atom_site.Cartn_y'));
                const z = parseFloat(get('_atom_site.Cartn_z'));
                const occ = parseFloat(get('_atom_site.occupancy'));
                const b = parseFloat(get('_atom_site.B_iso_or_equiv'));
                const elem = (get('_atom_site.type_symbol') || atom.replace(/[0-9]/g, '').slice(0, 1)).toUpperCase();
                if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) continue;

                allAtoms.push({
                    het: isHet, atom, resn, chain,
                    resi: Number.isFinite(resi) ? resi : 1,
                    x, y, z,
                    occ: Number.isFinite(occ) ? occ : 1.0,
                    b: Number.isFinite(b) ? b : 20.0,
                    elem: elem || 'C'
                });

                const code1 = AA3_TO_1[resn];
                if (!isHet && atom === 'CA' && code1) {
                    const k = `${chain}:${resi}`;
                    if (!seenCa.has(k)) {
                        seenCa.add(k);
                        if (!chainMap.has(chain)) chainMap.set(chain, []);
                        chainMap.get(chain).push({ chain, resi, resn, code1, ca: [x, y, z] });
                    }
                }
            }
        }
    }

    return { chains: chainMap, allAtoms };
}

/**
 * Extracts C-alpha chains from active 3Dmol viewer (Model 0 only, excluding overlays).
 */
export function extractViewerCaChains(viewer) {
    const chainMap = new Map();
    if (!viewer || typeof viewer.selectedAtoms !== 'function') return chainMap;
    const raw = viewer.selectedAtoms({ model: 0, hetflag: false, atom: 'CA' }) || viewer.selectedAtoms({ hetflag: false, atom: 'CA' }) || [];
    const seen = new Set();
    for (const a of raw) {
        const resn = String(a.resn || '').toUpperCase();
        const code1 = AA3_TO_1[resn];
        if (!code1) continue;
        const alt = String(a.altLoc || '').trim();
        if (alt && alt !== 'A' && alt !== '1') continue;
        const chain = String(a.chain || 'A');
        const resi = Number(a.resi);
        const k = `${chain}:${resi}`;
        if (seen.has(k)) continue;
        seen.add(k);
        if (!chainMap.has(chain)) chainMap.set(chain, []);
        chainMap.get(chain).push({
            chain, resi, resn, code1,
            ca: [Number(a.x), Number(a.y), Number(a.z)]
        });
    }
    return chainMap;
}

/**
 * Global Needleman-Wunsch sequence alignment for two residue arrays (with `.code1`).
 */
export function needlemanWunschAlign(resA, resB, gapPenalty = -4) {
    const m = resA.length;
    const n = resB.length;
    if (m === 0 || n === 0) {
        return { pairs: [], identityPct: 0, alignedA: '', alignedB: '', midline: '', score: -Infinity };
    }
    const stride = n + 1;
    const dp = new Int32Array((m + 1) * stride);
    const trace = new Uint8Array((m + 1) * stride); // 1=diag, 2=up, 3=left

    for (let i = 1; i <= m; i++) {
        dp[i * stride] = i * gapPenalty;
        trace[i * stride] = 2;
    }
    for (let j = 1; j <= n; j++) {
        dp[j] = j * gapPenalty;
        trace[j] = 3;
    }

    for (let i = 1; i <= m; i++) {
        const cA = resA[i - 1].code1;
        const rowOff = i * stride;
        const prevOff = (i - 1) * stride;
        for (let j = 1; j <= n; j++) {
            const diag = dp[prevOff + (j - 1)] + subScore(cA, resB[j - 1].code1);
            const up = dp[prevOff + j] + gapPenalty;
            const left = dp[rowOff + (j - 1)] + gapPenalty;
            if (diag >= up && diag >= left) {
                dp[rowOff + j] = diag;
                trace[rowOff + j] = 1;
            } else if (up >= left) {
                dp[rowOff + j] = up;
                trace[rowOff + j] = 2;
            } else {
                dp[rowOff + j] = left;
                trace[rowOff + j] = 3;
            }
        }
    }

    const pairs = [];
    const outA = [];
    const outB = [];
    const mid = [];
    let i = m, j = n;
    let identical = 0;
    while (i > 0 || j > 0) {
        const t = trace[i * stride + j];
        if (i > 0 && j > 0 && t === 1) {
            const a = resA[i - 1].code1;
            const b = resB[j - 1].code1;
            pairs.push([i - 1, j - 1]);
            outA.push(a);
            outB.push(b);
            if (a === b) { identical++; mid.push('|'); }
            else if (subScore(a, b) > 0) mid.push(':');
            else mid.push('.');
            i--; j--;
        } else if (i > 0 && (j === 0 || t === 2)) {
            outA.push(resA[i - 1].code1);
            outB.push('-');
            mid.push(' ');
            i--;
        } else {
            outA.push('-');
            outB.push(resB[j - 1].code1);
            mid.push(' ');
            j--;
        }
    }
    pairs.reverse();
    outA.reverse();
    outB.reverse();
    mid.reverse();

    const identityPct = pairs.length > 0 ? (identical / pairs.length) * 100.0 : 0;
    return {
        pairs,
        identityPct,
        alignedA: outA.join(''),
        alignedB: outB.join(''),
        midline: mid.join(''),
        score: dp[m * stride + n]
    };
}

/**
 * Exact 4x4 Symmetric Jacobi Eigenvalue Solver.
 * Returns { values: Float64Array(4), vectors: 4x4 column-major matrix }.
 */
function jacobiEigen4x4(symMat) {
    const A = [
        [symMat[0][0], symMat[0][1], symMat[0][2], symMat[0][3]],
        [symMat[1][0], symMat[1][1], symMat[1][2], symMat[1][3]],
        [symMat[2][0], symMat[2][1], symMat[2][2], symMat[2][3]],
        [symMat[3][0], symMat[3][1], symMat[3][2], symMat[3][3]]
    ];
    const V = [
        [1, 0, 0, 0],
        [0, 1, 0, 0],
        [0, 0, 1, 0],
        [0, 0, 0, 1]
    ];

    for (let sweep = 0; sweep < 32; sweep++) {
        let maxOff = 0;
        let p = 0, q = 1;
        for (let i = 0; i < 4; i++) {
            for (let j = i + 1; j < 4; j++) {
                const v = Math.abs(A[i][j]);
                if (v > maxOff) { maxOff = v; p = i; q = j; }
            }
        }
        if (maxOff < 1e-14) break;

        const app = A[p][p], aqq = A[q][q], apq = A[p][q];
        const tau = (aqq - app) / (2 * apq);
        const t = tau >= 0 ? 1 / (tau + Math.sqrt(1 + tau * tau)) : -1 / (-tau + Math.sqrt(1 + tau * tau));
        const c = 1 / Math.sqrt(1 + t * t);
        const s = t * c;

        A[p][p] = app - t * apq;
        A[q][q] = aqq + t * apq;
        A[p][q] = 0;
        A[q][p] = 0;

        for (let r = 0; r < 4; r++) {
            if (r !== p && r !== q) {
                const arp = A[r][p], arq = A[r][q];
                A[r][p] = c * arp - s * arq;
                A[p][r] = A[r][p];
                A[r][q] = s * arp + c * arq;
                A[q][r] = A[r][q];
            }
            const vrp = V[r][p], vrq = V[r][q];
            V[r][p] = c * vrp - s * vrq;
            V[r][q] = s * vrp + c * vrq;
        }
    }

    return {
        values: [A[0][0], A[1][1], A[2][2], A[3][3]],
        vectors: V
    };
}

/**
 * Exact Horn (1987) Unit-Quaternion Kabsch Rigid-Body Superposition.
 * Finds proper rotation R (det R = +1) and translation t minimizing
 * sum_i || R * mobilePts[i] + t - refPts[i] ||^2.
 */
export function kabschSuperpose(mobilePts, refPts) {
    const n = Math.min(mobilePts.length, refPts.length);
    if (n < 3) {
        throw new Error('At least 3 aligned C-alpha atom pairs are required for 3D Kabsch superposition.');
    }

    // 1. Centroids
    let pmx = 0, pmy = 0, pmz = 0;
    let qrx = 0, qry = 0, qrz = 0;
    for (let i = 0; i < n; i++) {
        pmx += mobilePts[i][0]; pmy += mobilePts[i][1]; pmz += mobilePts[i][2];
        qrx += refPts[i][0]; qry += refPts[i][1]; qrz += refPts[i][2];
    }
    pmx /= n; pmy /= n; pmz /= n;
    qrx /= n; qry /= n; qrz /= n;

    // 2. Cross-covariance S = sum_i (p_i - p_bar) (q_i - q_bar)^T
    let Sxx = 0, Sxy = 0, Sxz = 0;
    let Syx = 0, Syy = 0, Syz = 0;
    let Szx = 0, Szy = 0, Szz = 0;
    for (let i = 0; i < n; i++) {
        const px = mobilePts[i][0] - pmx;
        const py = mobilePts[i][1] - pmy;
        const pz = mobilePts[i][2] - pmz;
        const qx = refPts[i][0] - qrx;
        const qy = refPts[i][1] - qry;
        const qz = refPts[i][2] - qrz;
        Sxx += px * qx; Sxy += px * qy; Sxz += px * qz;
        Syx += py * qx; Syy += py * qy; Syz += py * qz;
        Szx += pz * qx; Szy += pz * qy; Szz += pz * qz;
    }

    // 3. Horn (1987) symmetric 4x4 quaternion matrix N
    const N = [
        [Sxx + Syy + Szz, Syz - Szy,       Szx - Sxz,       Sxy - Syx],
        [Syz - Szy,       Sxx - Syy - Szz, Sxy + Syx,       Szx + Sxz],
        [Szx - Sxz,       Sxy + Syx,      -Sxx + Syy - Szz, Syz + Szy],
        [Sxy - Syx,       Szx + Sxz,       Syz + Szy,      -Sxx - Syy + Szz]
    ];

    const eig = jacobiEigen4x4(N);
    let bestCol = 0;
    for (let c = 1; c < 4; c++) {
        if (eig.values[c] > eig.values[bestCol]) bestCol = c;
    }
    const qw = eig.vectors[0][bestCol];
    const qx = eig.vectors[1][bestCol];
    const qy = eig.vectors[2][bestCol];
    const qz = eig.vectors[3][bestCol];
    const norm = Math.hypot(qw, qx, qy, qz) || 1;
    const w = qw / norm, x = qx / norm, y = qy / norm, z = qz / norm;

    // 4. Proper right-handed rotation matrix R (det = +1)
    const R = [
        [1 - 2 * (y * y + z * z), 2 * (x * y - w * z),     2 * (x * z + w * y)],
        [2 * (x * y + w * z),     1 - 2 * (x * x + z * z), 2 * (y * z - w * x)],
        [2 * (x * z - w * y),     2 * (y * z + w * x),     1 - 2 * (x * x + y * y)]
    ];

    // 5. Optimal translation t = q_bar - R * p_bar
    const t = [
        qrx - (R[0][0] * pmx + R[0][1] * pmy + R[0][2] * pmz),
        qry - (R[1][0] * pmx + R[1][1] * pmy + R[1][2] * pmz),
        qrz - (R[2][0] * pmx + R[2][1] * pmy + R[2][2] * pmz)
    ];

    // 6. Exact RMSD & per-residue Ca deviations
    let sumSq = 0;
    let maxDev = 0;
    const perResidueDist = new Float64Array(n);
    for (let i = 0; i < n; i++) {
        const p = mobilePts[i];
        const q = refPts[i];
        const rx = R[0][0] * p[0] + R[0][1] * p[1] + R[0][2] * p[2] + t[0];
        const ry = R[1][0] * p[0] + R[1][1] * p[1] + R[1][2] * p[2] + t[1];
        const rz = R[2][0] * p[0] + R[2][1] * p[1] + R[2][2] * p[2] + t[2];
        const d2 = (rx - q[0]) ** 2 + (ry - q[1]) ** 2 + (rz - q[2]) ** 2;
        const d = Math.sqrt(d2);
        perResidueDist[i] = d;
        if (d > maxDev) maxDev = d;
        sumSq += d2;
    }

    return {
        R,
        t,
        rmsd: Math.sqrt(sumSq / n),
        maxDev,
        alignedCount: n,
        perResidueDist
    };
}

/**
 * Applies rigid-body (R, t) to parsed atoms and emits a standard PDB string.
 */
export function serializeTransformedPdb(allAtoms, R, t, headerLabel = 'ALIGNED') {
    const lines = [
        `TITLE     CARBOXMOL KABSCH 3D SUPERPOSITION (${headerLabel})`,
        `REMARK    Superposed onto reference structure via Horn-Kabsch exact rigid-body SVD`
    ];
    let serial = 1;
    for (let i = 0; i < allAtoms.length; i++) {
        const a = allAtoms[i];
        const nx = R[0][0] * a.x + R[0][1] * a.y + R[0][2] * a.z + t[0];
        const ny = R[1][0] * a.x + R[1][1] * a.y + R[1][2] * a.z + t[1];
        const nz = R[2][0] * a.x + R[2][1] * a.y + R[2][2] * a.z + t[2];
        const rec = a.het ? 'HETATM' : 'ATOM  ';
        const ser = String(serial++ % 100000).padStart(5, ' ');
        const an = a.atom.length >= 4 ? a.atom.substring(0, 4) : (' ' + a.atom.padEnd(3, ' '));
        const rn = a.resn.padEnd(3, ' ').substring(0, 3);
        const ch = String(a.chain || 'A').substring(0, 1);
        const rs = String(a.resi % 10000).padStart(4, ' ');
        const sx = nx.toFixed(3).padStart(8, ' ');
        const sy = ny.toFixed(3).padStart(8, ' ');
        const sz = nz.toFixed(3).padStart(8, ' ');
        const oc = (a.occ || 1.0).toFixed(2).padStart(6, ' ');
        const bf = (a.b || 20.0).toFixed(2).padStart(6, ' ');
        const el = String(a.elem || 'C').padStart(2, ' ').substring(0, 2);
        lines.push(`${rec}${ser} ${an} ${rn} ${ch}${rs}    ${sx}${sy}${sz}${oc}${bf}          ${el}`);
    }
    lines.push('END');
    return lines.join('\n') + '\n';
}

/**
 * Fetches PDB/mmCIF coordinate text from RCSB/PDBe or AlphaFold DB (UniProt) via CORS.
 */
async function fetchRemoteStructure(pdbId) {
    const clean = String(pdbId || '').trim().toUpperCase();
    const cleanUniprot = clean.replace(/^AF-/i, '').split('-')[0];
    const isPdb = /^[A-Z0-9]{4}$/.test(clean);
    const isAlphaFold = /^AF-/i.test(clean) || (cleanUniprot.length >= 6 && /^[A-Z0-9]{6,10}$/.test(cleanUniprot));
    if (!isPdb && !isAlphaFold) {
        throw new Error(`Invalid PDB ID or UniProt accession: "${clean}"`);
    }
    const candidates = isAlphaFold ? [
        { url: `https://alphafold.ebi.ac.uk/files/AF-${cleanUniprot}-F1-model_v6.cif`, fmt: 'cif' },
        { url: `https://alphafold.ebi.ac.uk/files/AF-${cleanUniprot}-F1-model_v4.cif`, fmt: 'cif' },
        { url: `https://alphafold.ebi.ac.uk/files/AF-${cleanUniprot}-F1-model_v4.pdb`, fmt: 'pdb' }
    ] : [
        { url: `https://files.rcsb.org/download/${clean}.pdb`, fmt: 'pdb' },
        { url: `https://www.ebi.ac.uk/pdbe/entry-files/download/pdb${clean.toLowerCase()}.ent`, fmt: 'pdb' },
        { url: `https://files.rcsb.org/download/${clean}.cif`, fmt: 'cif' }
    ];
    let lastErr = null;
    for (const c of candidates) {
        try {
            const resp = await fetch(c.url, { mode: 'cors' });
            if (resp.ok) {
                const text = await resp.text();
                if (text && text.length > 200) return { text, fmt: c.fmt, pdbId: isAlphaFold ? cleanUniprot : clean };
            }
        } catch (e) {
            lastErr = e;
        }
    }
    throw new Error(`Could not download structure ${clean} from RCSB / PDBe / AlphaFold DB${lastErr ? ` (${lastErr.message})` : ''}.`);
}

/**
 * Initializes both the Interactive Sequence Strip and the 3D Kabsch Alignment Studio UI.
 */
export function initSequenceAndAlignmentSuite(studio) {
    // ─── Sequence Strip Elements ──────────────────────────────────────────────
    const btnToggleSeq = document.getElementById('btn-studio-sequence');
    const seqStrip = document.getElementById('studio-sequence-strip');
    const seqChainSelect = document.getElementById('seq-chain-select');
    const seqTrack = document.getElementById('seq-residues-track');
    const seqSummary = document.getElementById('seq-strip-summary');
    const btnCloseSeq = document.getElementById('btn-close-sequence-strip');
    const chkSeqAcidicOnly = document.getElementById('seq-chk-acidic');

    // ─── 3D Alignment Modal Elements ──────────────────────────────────────────
    const btnOpenAlign = document.getElementById('btn-studio-align');
    const modalAlign = document.getElementById('modal-structure-align');
    const btnCloseAlign = document.getElementById('btn-close-align-modal');
    const lblRefPdb = document.getElementById('align-ref-pdb-label');
    const selectRefChain = document.getElementById('align-ref-chain');
    const inputMobilePdb = document.getElementById('align-mobile-pdb-input');
    const inputMobileFile = document.getElementById('align-mobile-file');
    const selectStyle = document.getElementById('align-overlay-style');
    const btnRunAlign = document.getElementById('btn-align-run');
    const btnToggleOverlay = document.getElementById('btn-align-toggle-overlay');
    const btnClearOverlay = document.getElementById('btn-align-clear-overlay');
    const btnDownloadAligned = document.getElementById('btn-align-download-pdb');
    const alignMetricsBox = document.getElementById('align-results-panel');
    const alignSeqPre = document.getElementById('align-sequence-view');
    const alignStatusLbl = document.getElementById('align-status-text');

    let seqVisible = false;
    let cachedSeqChains = new Map();
    let activeSeqChain = 'ALL';
    let alignedModelRef = null;
    let alignedOverlayVisible = true;
    let lastAlignedResult = null;
    let uploadedMobileData = null;

    // ─── Sequence Strip Logic ─────────────────────────────────────────────────
    function buildActivePairKeySet() {
        const set = new Set();
        const pair = studio.discoveredPairs && studio.discoveredPairs[studio.activePairIdx];
        if (!pair) return set;
        if (pair.bestO1) set.add(`${pair.bestO1.chain}:${pair.bestO1.resi}`);
        if (pair.bestO2) set.add(`${pair.bestO2.chain}:${pair.bestO2.resi}`);
        return set;
    }

    function refreshSequenceStrip() {
        cachedSeqChains = extractViewerCaChains(studio.viewer);
        if (seqChainSelect) {
            const prev = seqChainSelect.value;
            seqChainSelect.innerHTML = '';
            const chains = Array.from(cachedSeqChains.keys());
            const tr = (k, v) => (typeof studio.t === 'function' ? studio.t(k, v) : k);
            if (chains.length > 1) {
                const allOpt = document.createElement('option');
                allOpt.value = 'ALL';
                allOpt.textContent = tr('seq_all_chains', { n: chains.length });
                seqChainSelect.appendChild(allOpt);
            }
            chains.forEach(ch => {
                const opt = document.createElement('option');
                opt.value = ch;
                opt.textContent = tr('seq_chain_opt', { ch, n: cachedSeqChains.get(ch).length });
                seqChainSelect.appendChild(opt);
            });
            if (chains.length === 0) {
                seqChainSelect.innerHTML = `<option value="">${tr('seq_no_polymer')}</option>`;
            } else if (prev && (prev === 'ALL' || cachedSeqChains.has(prev))) {
                seqChainSelect.value = prev;
            } else {
                seqChainSelect.value = chains[0];
            }
            activeSeqChain = seqChainSelect.value;
        }
        renderSequenceTrack();
    }

    function renderSequenceTrack() {
        const tr = (k, v) => (typeof studio.t === 'function' ? studio.t(k, v) : k);
        if (!seqTrack) return;
        const chains = activeSeqChain === 'ALL'
            ? Array.from(cachedSeqChains.entries())
            : (cachedSeqChains.has(activeSeqChain) ? [[activeSeqChain, cachedSeqChains.get(activeSeqChain)]] : []);

        if (!chains.length) {
            seqTrack.innerHTML = `<span style="color:#64748b;font-size:11px;padding:2px 6px;">${tr('seq_empty_hint')}</span>`;
            if (seqSummary) seqSummary.textContent = '0 aa';
            return;
        }

        const pairKeys = buildActivePairKeySet();
        const acidicOnly = Boolean(chkSeqAcidicOnly && chkSeqAcidicOnly.checked);
        let totalAa = 0;
        let acidicCount = 0;
        const frag = document.createDocumentFragment();

        for (const [ch, residues] of chains) {
            totalAa += residues.length;
            const chainTag = document.createElement('span');
            chainTag.className = 'seq-chain-badge';
            chainTag.textContent = `${ch}:`;
            frag.appendChild(chainTag);

            for (let i = 0; i < residues.length; i++) {
                const r = residues[i];
                const isAcid = r.code1 === 'D' || r.code1 === 'E';
                if (isAcid) acidicCount++;
                const isPair = pairKeys.has(`${r.chain}:${r.resi}`);
                if (acidicOnly && !isAcid && !isPair) continue;

                const btn = document.createElement('button');
                btn.type = 'button';
                btn.className = 'seq-res-cell'
                    + (r.code1 === 'D' ? ' seq-asp' : (r.code1 === 'E' ? ' seq-glu' : ''))
                    + (isPair ? ' seq-active-pair' : '');
                btn.dataset.chain = r.chain;
                btn.dataset.resi = String(r.resi);
                btn.dataset.resn = r.resn;
                btn.title = tr('seq_click_tip', { resn: r.resn, chain: r.chain, resi: r.resi, code: r.code1 });

                const showTick = (r.resi % 10 === 0) || i === 0;
                btn.innerHTML = `<span class="seq-res-num">${showTick ? r.resi : ''}</span><span class="seq-res-code">${r.code1}</span>`;
                frag.appendChild(btn);
            }
        }

        seqTrack.innerHTML = '';
        seqTrack.appendChild(frag);
        if (seqSummary) {
            seqSummary.textContent = `${totalAa} aa · ${acidicCount} D/E`;
        }
    }

    if (seqTrack) {
        seqTrack.addEventListener('click', (e) => {
            const cell = e.target.closest('.seq-res-cell');
            if (!cell || !studio.viewer) return;
            const chain = cell.dataset.chain;
            const resi = parseInt(cell.dataset.resi, 10);
            const resn = cell.dataset.resn;
            const atoms = studio.viewer.selectedAtoms({ model: 0, chain, resi }) || studio.viewer.selectedAtoms({ chain, resi }) || [];
            if (!atoms.length) return;
            const ca = atoms.find(a => a.atom === 'CA') || atoms[0];
            seqTrack.querySelectorAll('.seq-res-cell.seq-selected').forEach(c => c.classList.remove('seq-selected'));
            cell.classList.add('seq-selected');
            studio.autoSelectAndFocusAtom(atoms, `${resn} ${chain}:${resi}`, ca, true);
        });
    }

    function setSequenceStripVisible(visible) {
        seqVisible = Boolean(visible);
        if (seqStrip) seqStrip.style.display = seqVisible ? 'flex' : 'none';
        if (btnToggleSeq) btnToggleSeq.classList.toggle('active', seqVisible);
        if (seqVisible) refreshSequenceStrip();
    }

    if (btnToggleSeq) btnToggleSeq.addEventListener('click', () => setSequenceStripVisible(!seqVisible));
    if (btnCloseSeq) btnCloseSeq.addEventListener('click', () => setSequenceStripVisible(false));
    if (seqChainSelect) {
        seqChainSelect.addEventListener('change', () => {
            activeSeqChain = seqChainSelect.value;
            renderSequenceTrack();
        });
    }
    if (chkSeqAcidicOnly) chkSeqAcidicOnly.addEventListener('change', renderSequenceTrack);

    // ─── 3D Structure Alignment Logic ─────────────────────────────────────────
    function clearAlignedOverlay() {
        if (alignedModelRef && studio.viewer && typeof studio.viewer.removeModel === 'function') {
            try { studio.viewer.removeModel(alignedModelRef); } catch (_) {}
            alignedModelRef = null;
            studio.viewer.render();
        }
        alignedOverlayVisible = false;
        const btnV3 = document.getElementById('btn-align-view-3d');
        if (btnV3) btnV3.style.display = 'none';
        if (btnToggleOverlay) btnToggleOverlay.style.display = 'none';
        if (btnClearOverlay) btnClearOverlay.style.display = 'none';
    }

    function applyAlignedOverlayStyle() {
        if (!alignedModelRef || !studio.viewer) return;
        const mode = selectStyle ? selectStyle.value : 'cartoon';
        if (!alignedOverlayVisible) {
            studio.viewer.setStyle({ model: alignedModelRef }, {});
            studio.viewer.render();
            return;
        }
        if (mode === 'sticks') {
            studio.viewer.setStyle({ model: alignedModelRef, hetflag: false }, {
                cartoon: { color: '#ec4899', opacity: 0.78, thickness: 0.28 },
                stick: { colorscheme: 'magentaCarbon', radius: 0.13, opacity: 0.85 }
            });
        } else if (mode === 'trace') {
            studio.viewer.setStyle({ model: alignedModelRef, hetflag: false }, {
                cartoon: { style: 'trace', color: '#ec4899', radius: 0.26, opacity: 0.92 }
            });
        } else {
            studio.viewer.setStyle({ model: alignedModelRef, hetflag: false }, {
                cartoon: { color: '#ec4899', opacity: 0.88, thickness: 0.34 }
            });
        }
        studio.viewer.setStyle({ model: alignedModelRef, hetflag: true }, {
            stick: { colorscheme: 'magentaCarbon', radius: 0.18 },
            sphere: { color: '#f472b6', radius: 0.42 }
        });
        studio.viewer.render();
    }

    function populateRefChainSelect() {
        const tr = (k, v) => (typeof studio.t === 'function' ? studio.t(k, v) : k);
        if (!selectRefChain) return;
        const refChains = extractViewerCaChains(studio.viewer);
        selectRefChain.innerHTML = `<option value="AUTO">${tr('align_auto_chain')}</option>`;
        for (const [ch, res] of refChains.entries()) {
            const opt = document.createElement('option');
            opt.value = ch;
            opt.textContent = tr('align_chain_opt', { ch, n: res.length });
            selectRefChain.appendChild(opt);
        }
    }

    function openAlignModal(prefillMobileId = null) {
        try { studio.closeModuleInspectorModal?.(true); } catch (_) {}
        const tr = (k, v) => (typeof studio.t === 'function' ? studio.t(k, v) : k);
        if (!studio.currentModelData || !studio.viewer) {
            showToast(tr('align_toast_need_pdb'), 'warning');
            return;
        }
        if (!modalAlign) return;
        modalAlign.style.display = 'flex';
        if (lblRefPdb) lblRefPdb.textContent = (studio.currentPdbId || 'PDB').toUpperCase();
        populateRefChainSelect();
        if (prefillMobileId && inputMobilePdb) {
            inputMobilePdb.value = String(prefillMobileId).trim().toUpperCase();
            uploadedMobileData = null;
        }
    }

    function closeAlignModal() {
        if (modalAlign) modalAlign.style.display = 'none';
    }

    async function executeAlignment(mobileSpec = null) {
        if (!studio.viewer || !studio.currentModelData) {
            throw new Error('Load a reference PDB structure first.');
        }
        const refChains = extractViewerCaChains(studio.viewer);
        if (refChains.size === 0) {
            throw new Error('Reference structure contains no polymer C-alpha atoms.');
        }

        let mobileParsed = null;
        let mobileLabel = '';
        if (mobileSpec && typeof mobileSpec === 'object' && mobileSpec.text) {
            mobileParsed = parseStructureForAlignment(mobileSpec.text, mobileSpec.fmt || 'pdb');
            mobileLabel = mobileSpec.pdbId || 'MOBILE';
        } else {
            const queryId = String(mobileSpec || (inputMobilePdb ? inputMobilePdb.value : '') || '').trim().toUpperCase();
            if (uploadedMobileData && (!queryId || queryId === uploadedMobileData.pdbId)) {
                mobileParsed = parseStructureForAlignment(uploadedMobileData.text, uploadedMobileData.fmt);
                mobileLabel = uploadedMobileData.pdbId;
            } else {
                if (!queryId) throw new Error('Enter a 4-character PDB ID (e.g. 1LYZ) or upload a local .PDB/.CIF file.');
                if (alignStatusLbl) alignStatusLbl.textContent = `Fetching ${queryId} from RCSB / PDBe...`;
                const fetched = await fetchRemoteStructure(queryId);
                mobileParsed = parseStructureForAlignment(fetched.text, fetched.fmt);
                mobileLabel = fetched.pdbId;
            }
        }

        if (!mobileParsed || mobileParsed.chains.size === 0) {
            throw new Error(`Structure "${mobileLabel}" contains no polymer C-alpha chains to align.`);
        }

        const chosenRefChain = selectRefChain ? selectRefChain.value : 'AUTO';
        const refEntries = chosenRefChain !== 'AUTO' && refChains.has(chosenRefChain)
            ? [[chosenRefChain, refChains.get(chosenRefChain)]]
            : Array.from(refChains.entries());
        const mobEntries = Array.from(mobileParsed.chains.entries());

        // Select best-scoring chain pair via Needleman-Wunsch
        let bestCombo = null;
        for (const [rCh, rRes] of refEntries) {
            for (const [mCh, mRes] of mobEntries) {
                const nw = needlemanWunschAlign(rRes, mRes);
                if (nw.pairs.length < 3) continue;
                const rankScore = nw.score + nw.pairs.length * 0.1;
                if (!bestCombo || rankScore > bestCombo.rankScore) {
                    bestCombo = { rCh, rRes, mCh, mRes, nw, rankScore };
                }
            }
        }

        if (!bestCombo) {
            throw new Error('Could not find at least 3 aligned C-alpha residue pairs between structures.');
        }

        const refPts = bestCombo.nw.pairs.map(([ia]) => bestCombo.rRes[ia].ca);
        const mobPts = bestCombo.nw.pairs.map(([, ib]) => bestCombo.mRes[ib].ca);
        const sup = kabschSuperpose(mobPts, refPts);

        const alignedPdb = serializeTransformedPdb(
            mobileParsed.allAtoms,
            sup.R,
            sup.t,
            `${mobileLabel}_ONTO_${(studio.currentPdbId || 'REF').toUpperCase()}`
        );

        // Render Kabsch-superposed mobile structure directly onto active 3Dmol viewer
        clearAlignedOverlay();
        alignedModelRef = studio.viewer.addModel(alignedPdb, 'pdb');
        alignedOverlayVisible = true;
        applyAlignedOverlayStyle();
        // Ensure reference backbone is also visible so superposition is immediately legible
        studio.viewer.setStyle({ model: 0, hetflag: false }, {
            cartoon: { color: '#38bdf8', opacity: 0.92, thickness: 0.34 }
        });
        studio.viewer.zoomTo({}, 550);
        studio.viewer.render();

        lastAlignedResult = {
            refPdb: (studio.currentPdbId || 'REF').toUpperCase(),
            mobilePdb: mobileLabel,
            refChain: bestCombo.rCh,
            mobileChain: bestCombo.mCh,
            rmsd: sup.rmsd,
            maxDev: sup.maxDev,
            alignedCount: sup.alignedCount,
            identityPct: bestCombo.nw.identityPct,
            alignedA: bestCombo.nw.alignedA,
            alignedB: bestCombo.nw.alignedB,
            midline: bestCombo.nw.midline,
            alignedPdb
        };

        // Update UI metrics & alignment display
        if (alignMetricsBox) alignMetricsBox.style.display = 'flex';
        const setVal = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = v; };
        setVal('align-kpi-rmsd', `${sup.rmsd.toFixed(3)} Å`);
        setVal('align-kpi-pairs', `${sup.alignedCount} Cα`);
        setVal('align-kpi-identity', `${bestCombo.nw.identityPct.toFixed(1)}%`);
        setVal('align-kpi-chains', `${lastAlignedResult.refPdb}:${bestCombo.rCh} ↔ ${mobileLabel}:${bestCombo.mCh}`);
        setVal('align-kpi-maxdev', `${sup.maxDev.toFixed(2)} Å`);

        if (alignSeqPre) {
            const width = 60;
            const blocks = [];
            for (let pos = 0; pos < bestCombo.nw.alignedA.length; pos += width) {
                blocks.push(
                    `REF (${bestCombo.rCh}) ${String(pos + 1).padStart(4, ' ')}  ${bestCombo.nw.alignedA.slice(pos, pos + width)}\n` +
                    `              ${bestCombo.nw.midline.slice(pos, pos + width)}\n` +
                    `MOB (${bestCombo.mCh}) ${String(pos + 1).padStart(4, ' ')}  ${bestCombo.nw.alignedB.slice(pos, pos + width)}`
                );
            }
            alignSeqPre.textContent = blocks.join('\n\n');
        }
        const tr = (k, v) => (typeof studio.t === 'function' ? studio.t(k, v) : k);
        if (alignStatusLbl) {
            alignStatusLbl.textContent = tr('align_done_status', {
                mob: mobileLabel,
                ref: lastAlignedResult.refPdb,
                rmsd: sup.rmsd.toFixed(3),
                n: sup.alignedCount,
                id: bestCombo.nw.identityPct.toFixed(1)
            });
            alignStatusLbl.style.color = '#34d399';
        }
        if (btnToggleOverlay) {
            btnToggleOverlay.style.display = 'inline-flex';
            btnToggleOverlay.innerHTML = `<i class="fa-solid fa-eye-slash"></i> ${tr('align_btn_hide')}`;
        }
        const btnView3dAlign = document.getElementById('btn-align-view-3d');
        if (btnView3dAlign) btnView3dAlign.style.display = 'inline-flex';
        if (btnClearOverlay) btnClearOverlay.style.display = 'inline-flex';
        if (btnDownloadAligned) btnDownloadAligned.style.display = 'inline-flex';

        showToast(
            `3D Kabsch Alignment: ${mobileLabel}:${bestCombo.mCh} → ${lastAlignedResult.refPdb}:${bestCombo.rCh} | Cα RMSD = ${sup.rmsd.toFixed(3)} Å (${bestCombo.nw.identityPct.toFixed(1)}% id)`,
            'success'
        );
        return lastAlignedResult;
    }

    // Event bindings
    if (btnOpenAlign) btnOpenAlign.addEventListener('click', () => openAlignModal());
    if (btnCloseAlign) btnCloseAlign.addEventListener('click', closeAlignModal);
    if (modalAlign) {
        modalAlign.addEventListener('click', (e) => {
            if (e.target === modalAlign) closeAlignModal();
        });
    }
    window.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && modalAlign && modalAlign.style.display !== 'none') {
            closeAlignModal();
        }
    });

    if (inputMobileFile) {
        inputMobileFile.addEventListener('change', async (e) => {
            const file = e.target.files && e.target.files[0];
            if (!file) return;
            const text = await file.text();
            const fmt = file.name.toLowerCase().endsWith('.cif') ? 'cif' : 'pdb';
            const label = file.name.replace(/\.[^.]+$/, '').toUpperCase().slice(0, 12);
            uploadedMobileData = { text, fmt, pdbId: label };
            if (inputMobilePdb) inputMobilePdb.value = label;
            if (alignStatusLbl) {
                alignStatusLbl.textContent = `Loaded local mobile file: ${file.name}`;
                alignStatusLbl.style.color = '#38bdf8';
            }
        });
    }

    if (selectStyle) selectStyle.addEventListener('change', applyAlignedOverlayStyle);

    document.querySelectorAll('.align-preset-chip').forEach(btn => {
        btn.addEventListener('click', () => {
            const pdb = btn.dataset.pdb;
            if (pdb && inputMobilePdb) {
                inputMobilePdb.value = pdb;
                uploadedMobileData = null;
            }
        });
    });

    if (inputMobilePdb && btnRunAlign) {
        inputMobilePdb.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') {
                e.preventDefault();
                inputMobilePdb.blur();
                btnRunAlign.click();
            }
        });
    }

    if (btnRunAlign) {
        btnRunAlign.addEventListener('click', async () => {
            const tr = (k, v) => (typeof studio.t === 'function' ? studio.t(k, v) : k);
            try {
                btnRunAlign.disabled = true;
                btnRunAlign.innerHTML = `<i class="fa-solid fa-spinner fa-spin"></i> ${tr('align_btn_running')}`;
                await executeAlignment();
            } catch (err) {
                if (alignStatusLbl) {
                    alignStatusLbl.textContent = err.message;
                    alignStatusLbl.style.color = '#f87171';
                }
                showToast(err.message, 'error');
            } finally {
                btnRunAlign.disabled = false;
                btnRunAlign.innerHTML = `<i class="fa-solid fa-object-group"></i> <span data-i18n="align_btn_run">${tr('align_btn_run')}</span>`;
            }
        });
    }

    if (btnToggleOverlay) {
        btnToggleOverlay.addEventListener('click', () => {
            const tr = (k, v) => (typeof studio.t === 'function' ? studio.t(k, v) : k);
            alignedOverlayVisible = !alignedOverlayVisible;
            applyAlignedOverlayStyle();
            btnToggleOverlay.innerHTML = alignedOverlayVisible
                ? `<i class="fa-solid fa-eye-slash"></i> ${tr('align_btn_hide')}`
                : `<i class="fa-solid fa-eye"></i> ${tr('align_btn_show')}`;
        });
    }

    const btnView3dAlign = document.getElementById('btn-align-view-3d');
    if (btnView3dAlign) {
        btnView3dAlign.addEventListener('click', () => {
            closeAlignModal();
            if (studio.viewer) {
                studio.viewer.zoomTo({}, 450);
                studio.viewer.render();
            }
        });
    }

    if (btnClearOverlay) {
        btnClearOverlay.addEventListener('click', () => {
            clearAlignedOverlay();
            if (btnView3dAlign) btnView3dAlign.style.display = 'none';
            studio.renderProtonationModel(studio.currentProtonState || 'none');
            showToast('Cleared superimposed alignment structure.', 'info');
        });
    }

    if (btnDownloadAligned) {
        btnDownloadAligned.addEventListener('click', () => {
            if (!lastAlignedResult || !lastAlignedResult.alignedPdb) return;
            const blob = new Blob([lastAlignedResult.alignedPdb], { type: 'text/plain;charset=utf-8' });
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = `${lastAlignedResult.mobilePdb.toLowerCase()}_aligned_to_${lastAlignedResult.refPdb.toLowerCase()}.pdb`;
            a.click();
            URL.revokeObjectURL(url);
            showToast(`Downloaded ${a.download}`, 'success');
        });
    }

    if (typeof studio.onLanguageChange === 'function') {
        studio.onLanguageChange(() => {
            const tr = (k, v) => (typeof studio.t === 'function' ? studio.t(k, v) : k);
            refreshSequenceStrip();
            populateRefChainSelect();
            if (btnToggleOverlay && btnToggleOverlay.style.display !== 'none') {
                btnToggleOverlay.innerHTML = alignedOverlayVisible
                    ? `<i class="fa-solid fa-eye-slash"></i> ${tr('align_btn_hide')}`
                    : `<i class="fa-solid fa-eye"></i> ${tr('align_btn_show')}`;
            }
            if (lastAlignedResult && alignStatusLbl) {
                alignStatusLbl.textContent = tr('align_done_status', {
                    mob: lastAlignedResult.mobilePdb,
                    ref: lastAlignedResult.refPdb,
                    rmsd: lastAlignedResult.rmsd.toFixed(3),
                    n: lastAlignedResult.alignedCount,
                    id: lastAlignedResult.identityPct.toFixed(1)
                });
            }
        });
    }

    return {
        refreshSequenceStrip,
        setSequenceStripVisible,
        toggleSequenceStrip: () => setSequenceStripVisible(!seqVisible),
        openAlignModal,
        closeAlignModal,
        executeAlignment,
        clearAlignedOverlay
    };
}
