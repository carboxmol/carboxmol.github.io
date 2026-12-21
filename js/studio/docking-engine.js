/**
 * CarboxMol Browser-Native AutoDock Vina-Calibrated Molecular Docking Engine
 * ==========================================================================
 * Implements:
 *   1. SDF/MOL, PDB, and PDBQT 3D ligand parsers + automatic rotatable-bond graph detection
 *   2. Built-in 3D reference ligand presets + CORS PubChem 3D SDF lookup (Name / CID / SMILES)
 *   3. Binding-site auto-detection (Co-crystallized ligand, Active Carboxyl/Metal site, Surface Cavity)
 *   4. AutoDock Vina Empirical Scoring Function (Trott & Olson 2010, J. Comput. Chem. 31:455-461):
 *        gauss1 (-0.035579), gauss2 (-0.005156), repulsion (+0.840245),
 *        hydrophobic (-0.035069), hbond (-0.587439), metal coordination bonus,
 *        and rotatable-bond entropy denominator (1 + 0.05846 * N_rot)
 *   5. Multi-start Monte Carlo + torsion/quaternion coordinate-descent pose optimization
 *      and RMSD pose clustering (Modes 1..9) + PDB / PDBQT / Vina CLI script export.
 */

const VDW_RADII = {
    C: 1.90, N: 1.80, O: 1.70, S: 2.00, P: 2.10,
    F: 1.50, CL: 1.80, BR: 2.00, I: 2.20,
    ZN: 1.20, MG: 1.10, CA: 1.35, FE: 1.20, MN: 1.20, CU: 1.20, CO: 1.20, NI: 1.20, NA: 1.30, K: 1.50
};

const METAL_ELEMENTS = new Set(['ZN', 'MG', 'CA', 'FE', 'MN', 'CU', 'CO', 'NI', 'CD', 'HG', 'PT', 'AU']);
const HALOGEN_ELEMENTS = new Set(['F', 'CL', 'BR', 'I']);
const WATER_NAMES = new Set(['HOH', 'WAT', 'DOD', 'H2O', 'SOL', 'TIP', 'TIP3', 'OH2']);
const PROSTHETIC_COFACTORS = new Set(['HEM', 'HEC', 'FAD', 'FMN', 'NAD', 'NAP', 'NDP', 'PLP', 'TPP', 'SAM', 'SAH', 'ATP', 'ADP', 'GTP', 'GDP', 'COA']);

// 24 proper rotational symmetries of the cube (exact SO(3) octahedral group quaternions)
const OCTAHEDRAL_QUATS = (() => {
    const s = Math.SQRT1_2;
    const h = 0.5;
    return [
        [1, 0, 0, 0], [0, 1, 0, 0], [0, 0, 1, 0], [0, 0, 0, 1],
        [s, s, 0, 0], [s, -s, 0, 0], [s, 0, s, 0], [s, 0, -s, 0], [s, 0, 0, s], [s, 0, 0, -s],
        [0, s, s, 0], [0, s, -s, 0], [0, s, 0, s], [0, s, 0, -s], [0, 0, s, s], [0, 0, s, -s],
        [h, h, h, h], [h, h, h, -h], [h, h, -h, h], [h, -h, h, h],
        [h, -h, -h, h], [h, -h, h, -h], [h, h, -h, -h], [h, -h, -h, -h]
    ];
})();

// Standard built-in 3D conformers (offline-ready, physically accurate bond lengths)
export const PRESET_LIGANDS = Object.freeze({
    aspirin: {
        name: 'Aspirin (Acetylsalicylic acid)',
        resn: 'AIN',
        smiles: 'CC(=O)Oc1ccccc1C(=O)O',
        pdb: [
            'HETATM    1  C1  AIN L   1       0.920  -0.460   0.020  1.00 15.00           C',
            'HETATM    2  C2  AIN L   1       0.950   0.940  -0.010  1.00 15.00           C',
            'HETATM    3  C3  AIN L   1       2.170   1.620  -0.050  1.00 15.00           C',
            'HETATM    4  C4  AIN L   1       3.360   0.900  -0.060  1.00 15.00           C',
            'HETATM    5  C5  AIN L   1       3.330  -0.490  -0.030  1.00 15.00           C',
            'HETATM    6  C6  AIN L   1       2.120  -1.170   0.010  1.00 15.00           C',
            'HETATM    7  C7  AIN L   1      -0.380  -1.200   0.070  1.00 15.00           C',
            'HETATM    8  O1  AIN L   1      -0.430  -2.420   0.090  1.00 15.00           O',
            'HETATM    9  O2  AIN L   1      -1.500  -0.450   0.100  1.00 15.00           O',
            'HETATM   10  O3  AIN L   1      -0.250   1.650   0.020  1.00 15.00           O',
            'HETATM   11  C8  AIN L   1      -1.260   1.550  -0.880  1.00 15.00           C',
            'HETATM   12  O4  AIN L   1      -1.150   0.850  -1.870  1.00 15.00           O',
            'HETATM   13  C9  AIN L   1      -2.480   2.360  -0.550  1.00 15.00           C',
            'CONECT    1    2    6    7',
            'CONECT    2    1    3   10',
            'CONECT    3    2    4',
            'CONECT    4    3    5',
            'CONECT    5    4    6',
            'CONECT    6    5    1',
            'CONECT    7    1    8    9',
            'CONECT   10    2   11',
            'CONECT   11   10   12   13',
            'END'
        ].join('\n')
    },
    benzamidine: {
        name: 'Benzamidine (Serine Protease Inhibitor)',
        resn: 'BEN',
        smiles: 'NC(=N)c1ccccc1',
        pdb: [
            'HETATM    1  C1  BEN L   1       0.000   0.000   0.000  1.00 15.00           C',
            'HETATM    2  C2  BEN L   1       1.390   0.000   0.000  1.00 15.00           C',
            'HETATM    3  C3  BEN L   1       2.085   1.204   0.000  1.00 15.00           C',
            'HETATM    4  C4  BEN L   1       1.390   2.408   0.000  1.00 15.00           C',
            'HETATM    5  C5  BEN L   1       0.000   2.408   0.000  1.00 15.00           C',
            'HETATM    6  C6  BEN L   1      -0.695   1.204   0.000  1.00 15.00           C',
            'HETATM    7  C7  BEN L   1      -0.735  -1.273   0.000  1.00 15.00           C',
            'HETATM    8  N1  BEN L   1      -2.060  -1.290   0.050  1.00 15.00           N',
            'HETATM    9  N2  BEN L   1      -0.080  -2.430  -0.050  1.00 15.00           N',
            'CONECT    1    2    6    7',
            'CONECT    2    1    3',
            'CONECT    3    2    4',
            'CONECT    4    3    5',
            'CONECT    5    4    6',
            'CONECT    6    5    1',
            'CONECT    7    1    8    9',
            'END'
        ].join('\n')
    },
    salicylate: {
        name: 'Salicylate (Carboxyl LBHB Probe)',
        resn: 'SAL',
        smiles: 'O=C(O)c1ccccc1O',
        pdb: [
            'HETATM    1  C1  SAL L   1       0.000   0.000   0.000  1.00 15.00           C',
            'HETATM    2  C2  SAL L   1       1.395   0.000   0.000  1.00 15.00           C',
            'HETATM    3  C3  SAL L   1       2.090   1.208   0.000  1.00 15.00           C',
            'HETATM    4  C4  SAL L   1       1.395   2.416   0.000  1.00 15.00           C',
            'HETATM    5  C5  SAL L   1       0.000   2.416   0.000  1.00 15.00           C',
            'HETATM    6  C6  SAL L   1      -0.695   1.208   0.000  1.00 15.00           C',
            'HETATM    7  C7  SAL L   1      -0.740  -1.280   0.000  1.00 15.00           C',
            'HETATM    8  O1  SAL L   1      -1.990  -1.280   0.000  1.00 15.00           O',
            'HETATM    9  O2  SAL L   1      -0.110  -2.370   0.000  1.00 15.00           O',
            'HETATM   10  O3  SAL L   1       2.080  -1.180   0.000  1.00 15.00           O',
            'CONECT    1    2    6    7',
            'CONECT    2    1    3   10',
            'CONECT    3    2    4',
            'CONECT    4    3    5',
            'CONECT    5    4    6',
            'CONECT    6    5    1',
            'CONECT    7    1    8    9',
            'END'
        ].join('\n')
    },
    ibuprofen: {
        name: 'Ibuprofen (NSAID Carboxylic Acid)',
        resn: 'IBP',
        smiles: 'CC(C)Cc1ccc(C(C)C(=O)O)cc1',
        pdb: [
            'HETATM    1  C1  IBP L   1       0.000   0.000   0.000  1.00 15.00           C',
            'HETATM    2  C2  IBP L   1       1.390   0.000   0.000  1.00 15.00           C',
            'HETATM    3  C3  IBP L   1       2.085   1.204   0.000  1.00 15.00           C',
            'HETATM    4  C4  IBP L   1       1.390   2.408   0.000  1.00 15.00           C',
            'HETATM    5  C5  IBP L   1       0.000   2.408   0.000  1.00 15.00           C',
            'HETATM    6  C6  IBP L   1      -0.695   1.204   0.000  1.00 15.00           C',
            'HETATM    7  C7  IBP L   1      -0.750  -1.310   0.050  1.00 15.00           C',
            'HETATM    8  C8  IBP L   1      -0.120  -2.340   0.980  1.00 15.00           C',
            'HETATM    9  C9  IBP L   1      -2.210  -1.100   0.420  1.00 15.00           C',
            'HETATM   10  O1  IBP L   1      -2.640  -0.020   0.850  1.00 15.00           O',
            'HETATM   11  O2  IBP L   1      -3.040  -2.120   0.260  1.00 15.00           O',
            'HETATM   12  C10 IBP L   1       2.140   3.710  -0.040  1.00 15.00           C',
            'HETATM   13  C11 IBP L   1       3.300   3.820   0.950  1.00 15.00           C',
            'HETATM   14  C12 IBP L   1       4.020   5.150   0.780  1.00 15.00           C',
            'HETATM   15  C13 IBP L   1       2.840   3.680   2.400  1.00 15.00           C',
            'CONECT    1    2    6    7',
            'CONECT    2    1    3',
            'CONECT    3    2    4',
            'CONECT    4    3    5   12',
            'CONECT    5    4    6',
            'CONECT    6    5    1',
            'CONECT    7    1    8    9',
            'CONECT    9    7   10   11',
            'CONECT   12    4   13',
            'CONECT   13   12   14   15',
            'END'
        ].join('\n')
    },
    imidazole: {
        name: 'Imidazole (Zn/Metal Chelator Probe)',
        resn: 'IMD',
        smiles: 'c1c[nH]cn1',
        pdb: [
            'HETATM    1  N1  IMD L   1       0.000   0.000   0.000  1.00 15.00           N',
            'HETATM    2  C2  IMD L   1       1.330   0.000   0.000  1.00 15.00           C',
            'HETATM    3  N3  IMD L   1       1.760   1.260   0.000  1.00 15.00           N',
            'HETATM    4  C4  IMD L   1       0.680   2.080   0.000  1.00 15.00           C',
            'HETATM    5  C5  IMD L   1      -0.420   1.300   0.000  1.00 15.00           C',
            'CONECT    1    2    5',
            'CONECT    2    1    3',
            'CONECT    3    2    4',
            'CONECT    4    3    5',
            'CONECT    5    4    1',
            'END'
        ].join('\n')
    }
});

function yieldFrame() {
    return new Promise(resolve => setTimeout(resolve, 0));
}

function deterministicRng(seed) {
    let s = seed >>> 0;
    return () => {
        s = (1664525 * s + 1013904223) >>> 0;
        return s / 4294967296;
    };
}

function normalizeElement(rawElem, atomName) {
    const clean = String(rawElem || '').replace(/[^A-Za-z]/g, '').toUpperCase();
    if (clean && VDW_RADII[clean]) return clean;
    if (clean.length >= 2 && VDW_RADII[clean.substring(0, 2)]) return clean.substring(0, 2);
    if (clean.length >= 1) return clean[0];
    const fromName = String(atomName || 'C').replace(/[^A-Za-z]/g, '').toUpperCase();
    if (fromName.length >= 2 && VDW_RADII[fromName.substring(0, 2)]) return fromName.substring(0, 2);
    return fromName[0] || 'C';
}

function classifyAtom(elem, adjElements, resn = '', atomName = '') {
    const isMetal = METAL_ELEMENTS.has(elem);
    const isHalogen = HALOGEN_ELEMENTS.has(elem);
    const isPolar = elem === 'O' || elem === 'N' || elem === 'S';
    const isHydrophobic = (elem === 'C' && !adjElements.some(e => e === 'O' || e === 'N' || e === 'F' || e === 'S')) ||
        (elem === 'C' && adjElements.length === 0 && !['C', 'CA', 'CG', 'CD'].includes(atomName));
    const isHbond = isPolar;
    const vdw = VDW_RADII[elem] || 1.80;
    let chargeSign = 0;
    const rn = String(resn || '').toUpperCase();
    const an = String(atomName || '').toUpperCase();
    if ((rn === 'ASP' && (an === 'OD1' || an === 'OD2')) || (rn === 'GLU' && (an === 'OE1' || an === 'OE2'))) {
        chargeSign = -1;
    } else if ((rn === 'LYS' && an === 'NZ') || (rn === 'ARG' && (an === 'NH1' || an === 'NH2' || an === 'NE'))) {
        chargeSign = +1;
    } else if (isMetal) {
        chargeSign = +2;
    } else if (elem === 'O' && adjElements.length === 1 && adjElements[0] === 'C') {
        chargeSign = -0.5;
    } else if (elem === 'N' && adjElements.length >= 1 && adjElements.every(e => e === 'C')) {
        chargeSign = +0.5;
    }
    return { isMetal, isHalogen, isPolar, isHydrophobic, isHbond, vdw, chargeSign };
}

/**
 * Parses SDF/MOL (V2000) text into heavy-atom ligand structure { name, resn, atoms, bonds }.
 */
export function parseSdfLigand(sdfText, fallbackName = 'LIG') {
    const lines = String(sdfText || '').split(/\r?\n/);
    if (lines.length < 4) return null;
    const title = lines[0].trim() || fallbackName;
    const countsLine = lines[3];
    const nAtoms = parseInt(countsLine.substring(0, 3).trim(), 10);
    const nBonds = parseInt(countsLine.substring(3, 6).trim(), 10);
    if (!Number.isFinite(nAtoms) || nAtoms <= 0 || lines.length < 4 + nAtoms) return null;

    const rawAtoms = [];
    const oldToNew = new Map();
    const elemCounts = {};
    for (let i = 0; i < nAtoms; i++) {
        const ln = lines[4 + i];
        const x = parseFloat(ln.substring(0, 10));
        const y = parseFloat(ln.substring(10, 20));
        const z = parseFloat(ln.substring(20, 30));
        const elem = normalizeElement(ln.substring(31, 34).trim(), '');
        if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) continue;
        if (elem === 'H') continue;
        elemCounts[elem] = (elemCounts[elem] || 0) + 1;
        oldToNew.set(i + 1, rawAtoms.length);
        rawAtoms.push({
            atom: `${elem}${elemCounts[elem]}`,
            elem,
            x, y, z,
            resn: fallbackName.replace(/[^A-Z0-9]/gi, '').toUpperCase().substring(0, 3) || 'LIG'
        });
    }

    const bonds = [];
    if (Number.isFinite(nBonds) && nBonds > 0) {
        for (let b = 0; b < nBonds && (4 + nAtoms + b) < lines.length; b++) {
            const bl = lines[4 + nAtoms + b];
            const a1 = parseInt(bl.substring(0, 3).trim(), 10);
            const a2 = parseInt(bl.substring(3, 6).trim(), 10);
            const order = parseInt(bl.substring(6, 9).trim(), 10) || 1;
            if (oldToNew.has(a1) && oldToNew.has(a2)) {
                bonds.push([oldToNew.get(a1), oldToNew.get(a2), order]);
            }
        }
    }

    return finalizeLigandObject(title, rawAtoms, bonds);
}

/**
 * Parses PDB or PDBQT text into a heavy-atom ligand object.
 */
export function parsePdbLigand(pdbText, fallbackName = 'LIG') {
    const lines = String(pdbText || '').split(/\r?\n/);
    const rawAtoms = [];
    const serialToIdx = new Map();
    const bonds = [];
    const bondSeen = new Set();

    for (const line of lines) {
        if (line.startsWith('ATOM  ') || line.startsWith('HETATM')) {
            const serial = parseInt(line.substring(6, 11).trim(), 10);
            const atomName = line.substring(12, 16).trim();
            const resn = (line.substring(17, 20).trim() || fallbackName).toUpperCase().substring(0, 3);
            const x = parseFloat(line.substring(30, 38));
            const y = parseFloat(line.substring(38, 46));
            const z = parseFloat(line.substring(46, 54));
            const elemCol = line.length >= 78 ? line.substring(76, 78).trim() : '';
            const elem = normalizeElement(elemCol, atomName);
            if (elem === 'H' || atomName.startsWith('H')) continue;
            if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) continue;
            serialToIdx.set(serial, rawAtoms.length);
            rawAtoms.push({ atom: atomName || elem, elem, resn, x, y, z });
        } else if (line.startsWith('CONECT')) {
            const parts = line.substring(6).trim().split(/\s+/).map(v => parseInt(v, 10)).filter(Number.isFinite);
            if (parts.length >= 2 && serialToIdx.has(parts[0])) {
                const i = serialToIdx.get(parts[0]);
                for (let k = 1; k < parts.length; k++) {
                    if (!serialToIdx.has(parts[k])) continue;
                    const j = serialToIdx.get(parts[k]);
                    if (i === j) continue;
                    const key = i < j ? `${i}_${j}` : `${j}_${i}`;
                    if (!bondSeen.has(key)) {
                        bondSeen.add(key);
                        bonds.push([i, j, 1]);
                    }
                }
            }
        } else if (line.startsWith('ENDMDL')) {
            if (rawAtoms.length > 0) break;
        }
    }

    return finalizeLigandObject(fallbackName, rawAtoms, bonds);
}

/**
 * Extracts a ligand directly from 3Dmol viewer atoms (for native redocking).
 */
export function buildLigandFromViewerAtoms(viewerAtoms, name = 'LIG') {
    const rawAtoms = [];
    for (const a of viewerAtoms || []) {
        const elem = normalizeElement(a.elem, a.atom);
        if (elem === 'H') continue;
        if (!Number.isFinite(a.x) || !Number.isFinite(a.y) || !Number.isFinite(a.z)) continue;
        rawAtoms.push({
            atom: String(a.atom || elem),
            elem,
            resn: String(a.resn || name).toUpperCase().substring(0, 3),
            x: Number(a.x),
            y: Number(a.y),
            z: Number(a.z)
        });
    }
    return finalizeLigandObject(name, rawAtoms, []);
}

/**
 * Auto-infers bonds (if absent), detects rings & rotatable bonds, classifies atom types,
 * and computes centered local coordinates + native centroid.
 */
function finalizeLigandObject(name, rawAtoms, explicitBonds) {
    if (!rawAtoms || rawAtoms.length === 0) return null;
    const n = rawAtoms.length;

    // Infer bonds by covalent distance when CONECT records are missing
    const bonds = explicitBonds && explicitBonds.length ? explicitBonds.slice() : [];
    if (bonds.length === 0 && n > 1) {
        for (let i = 0; i < n; i++) {
            for (let j = i + 1; j < n; j++) {
                const d = Math.hypot(
                    rawAtoms[i].x - rawAtoms[j].x,
                    rawAtoms[i].y - rawAtoms[j].y,
                    rawAtoms[i].z - rawAtoms[j].z
                );
                const maxBond = (rawAtoms[i].elem === 'S' || rawAtoms[j].elem === 'S' ||
                    rawAtoms[i].elem === 'P' || rawAtoms[j].elem === 'P' ||
                    rawAtoms[i].elem === 'CL' || rawAtoms[j].elem === 'CL' ||
                    rawAtoms[i].elem === 'BR' || rawAtoms[j].elem === 'BR') ? 2.15 : 1.78;
                if (d >= 0.85 && d <= maxBond) bonds.push([i, j, 1]);
            }
        }
    }

    const adj = Array.from({ length: n }, () => []);
    for (const [i, j, order] of bonds) {
        adj[i].push({ to: j, order: order || 1 });
        adj[j].push({ to: i, order: order || 1 });
    }

    // Center coordinates at heavy-atom centroid
    let cx = 0, cy = 0, cz = 0;
    for (const a of rawAtoms) { cx += a.x; cy += a.y; cz += a.z; }
    cx /= n; cy /= n; cz /= n;

    const atoms = rawAtoms.map((a, idx) => {
        const adjElems = adj[idx].map(e => rawAtoms[e.to].elem);
        const props = classifyAtom(a.elem, adjElems, a.resn, a.atom);
        return {
            ...a,
            ...props,
            lx: a.x - cx,
            ly: a.y - cy,
            lz: a.z - cz
        };
    });

    // Detect rotatable bonds (single non-ring, non-terminal bonds) and their rotating branch
    const rotatableBonds = [];
    for (const [u, v, order] of bonds) {
        if ((order || 1) > 1) continue;
        if (adj[u].length <= 1 || adj[v].length <= 1) continue;
        // Skip amide C-N bonds
        const isAmide = (atoms[u].elem === 'C' && atoms[v].elem === 'N' && adj[u].some(e => atoms[e.to].elem === 'O')) ||
                        (atoms[v].elem === 'C' && atoms[u].elem === 'N' && adj[v].some(e => atoms[e.to].elem === 'O'));
        if (isAmide) continue;

        // BFS from v without edge (u, v): if u is reachable, edge is in a ring
        const visited = new Set([v]);
        const queue = [v];
        let inRing = false;
        while (queue.length > 0) {
            const cur = queue.shift();
            for (const edge of adj[cur]) {
                if ((cur === v && edge.to === u) || (cur === u && edge.to === v)) continue;
                if (edge.to === u) { inRing = true; break; }
                if (!visited.has(edge.to)) {
                    visited.add(edge.to);
                    queue.push(edge.to);
                }
            }
            if (inRing) break;
        }
        if (!inRing) {
            const branch = Array.from(visited).filter(idx => idx !== v);
            if (branch.length > 0 && branch.length < n - 1) {
                rotatableBonds.push({ a: u, b: v, branch });
            }
        }
    }

    // Precompute non-bonded intramolecular pairs (topological distance >= 4; excludes 1-2, 1-3, 1-4 ring/angle neighbors)
    const nonBondedIntraPairs = [];
    if (rotatableBonds.length > 0) {
        for (let i = 0; i < n; i++) {
            const dist = new Int8Array(n).fill(-1);
            dist[i] = 0;
            const q = [i];
            while (q.length > 0) {
                const cur = q.shift();
                if (dist[cur] >= 3) continue;
                for (const edge of adj[cur]) {
                    if (dist[edge.to] === -1) {
                        dist[edge.to] = dist[cur] + 1;
                        q.push(edge.to);
                    }
                }
            }
            for (let j = i + 1; j < n; j++) {
                if (dist[j] === -1 || dist[j] >= 4) {
                    nonBondedIntraPairs.push([i, j]);
                }
            }
        }
    }

    return {
        name,
        resn: atoms[0].resn || 'LIG',
        atoms,
        bonds,
        rotatableBonds: rotatableBonds.slice(0, 8), // cap to 8 active torsions for smooth interactive convergence
        nonBondedIntraPairs,
        nRot: rotatableBonds.length,
        nativeCenter: [cx, cy, cz],
        nativeCoords: atoms.map(a => [a.x, a.y, a.z])
    };
}

/**
 * Fetches a 3D SDF conformer from PubChem PUG-REST by compound name, CID, or SMILES.
 */
export async function fetchLigandFromPubChem(query) {
    const q = String(query || '').trim();
    if (!q) throw new Error('Enter a compound name, PubChem CID, or SMILES string.');

    const encoded = encodeURIComponent(q);
    let urls = [];
    if (/^\d+$/.test(q)) {
        urls = [
            `https://pubchem.ncbi.nlm.nih.gov/rest/pug/compound/cid/${encoded}/SDF?record_type=3d`,
            `https://pubchem.ncbi.nlm.nih.gov/rest/pug/compound/cid/${encoded}/SDF`
        ];
    } else if (/[=#()[\]\/\\@]/.test(q) && !/\s/.test(q)) {
        urls = [
            `https://pubchem.ncbi.nlm.nih.gov/rest/pug/compound/smiles/${encoded}/SDF?record_type=3d`,
            `https://pubchem.ncbi.nlm.nih.gov/rest/pug/compound/smiles/${encoded}/SDF`
        ];
    } else {
        urls = [
            `https://pubchem.ncbi.nlm.nih.gov/rest/pug/compound/name/${encoded}/SDF?record_type=3d`,
            `https://pubchem.ncbi.nlm.nih.gov/rest/pug/compound/name/${encoded}/SDF`
        ];
    }

    let lastErr = null;
    for (const url of urls) {
        try {
            const resp = await fetch(url, { mode: 'cors' });
            if (resp.ok) {
                const sdf = await resp.text();
                const parsed = parseSdfLigand(sdf, q.toUpperCase().substring(0, 3) || 'LIG');
                if (parsed && parsed.atoms.length > 0) {
                    parsed.name = `${q} (PubChem 3D)`;
                    parsed.rawSdf = sdf;
                    return parsed;
                }
            }
        } catch (err) {
            lastErr = err;
        }
    }
    throw new Error(`Could not retrieve 3D conformer from PubChem for "${q}"${lastErr ? ` (${lastErr.message})` : ''}. Try a built-in preset or upload an .SDF/.PDB file.`);
}

/**
 * Auto-detects the most relevant binding box for the loaded receptor:
 * priority: (1) specified co-crystallized ligand, (2) active carboxyl pair,
 * (3) catalytic metal center, (4) largest protein cavity near centroid.
 */
export function detectBindingSiteBox(viewer, { ligandAtoms = null, activePair = null } = {}) {
    if (ligandAtoms && ligandAtoms.length > 0) {
        let minX = Infinity, minY = Infinity, minZ = Infinity;
        let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
        for (const a of ligandAtoms) {
            if (a.x < minX) minX = a.x; if (a.x > maxX) maxX = a.x;
            if (a.y < minY) minY = a.y; if (a.y > maxY) maxY = a.y;
            if (a.z < minZ) minZ = a.z; if (a.z > maxZ) maxZ = a.z;
        }
        return {
            source: 'Co-crystallized Ligand Site',
            center: [(minX + maxX) * 0.5, (minY + maxY) * 0.5, (minZ + maxZ) * 0.5],
            size: [
                Math.max(16, Math.min(30, (maxX - minX) + 12)),
                Math.max(16, Math.min(30, (maxY - minY) + 12)),
                Math.max(16, Math.min(30, (maxZ - minZ) + 12))
            ]
        };
    }

    if (activePair && activePair.bestO1 && activePair.bestO2) {
        return {
            source: `Active Carboxyl Dyad (${activePair.res1 || 'ASP'}–${activePair.res2 || 'GLU'})`,
            center: [
                (activePair.bestO1.x + activePair.bestO2.x) * 0.5,
                (activePair.bestO1.y + activePair.bestO2.y) * 0.5,
                (activePair.bestO1.z + activePair.bestO2.z) * 0.5
            ],
            size: [20, 20, 20]
        };
    }

    if (!viewer) {
        return { source: 'Default Origin Box', center: [0, 0, 0], size: [20, 20, 20] };
    }

    const all = viewer.selectedAtoms({}) || [];
    // Check for catalytic metal site
    const metalAtom = all.find(a => a.hetflag && METAL_ELEMENTS.has(normalizeElement(a.elem, a.atom)));
    if (metalAtom) {
        return {
            source: `Metal Active Site (${metalAtom.resn} ${metalAtom.chain}:${metalAtom.resi})`,
            center: [metalAtom.x, metalAtom.y, metalAtom.z],
            size: [20, 20, 20]
        };
    }

    // Geometric pocket scan on polymer atoms: find buried void point with maximum surrounding protein atoms within 4–10 Å
    const prot = all.filter(a => !a.hetflag && normalizeElement(a.elem, a.atom) !== 'H');
    if (!prot.length) return { source: 'Default Origin Box', center: [0, 0, 0], size: [20, 20, 20] };

    let cx = 0, cy = 0, cz = 0;
    for (const a of prot) { cx += a.x; cy += a.y; cz += a.z; }
    cx /= prot.length; cy /= prot.length; cz /= prot.length;

    let bestPt = [cx, cy, cz];
    let bestScore = -1;
    const step = 3.0;
    for (let dx = -12; dx <= 12; dx += step) {
        for (let dy = -12; dy <= 12; dy += step) {
            for (let dz = -12; dz <= 12; dz += step) {
                const px = cx + dx, py = cy + dy, pz = cz + dz;
                let clash = false;
                let shellCount = 0;
                for (let i = 0; i < prot.length; i += 2) {
                    const rx = prot[i].x - px, ry = prot[i].y - py, rz = prot[i].z - pz;
                    const d2 = rx * rx + ry * ry + rz * rz;
                    if (d2 < 9.0) { clash = true; break; } // < 3.0 Å occupied
                    if (d2 <= 81.0) shellCount++; // 3–9 Å pocket enclosure
                }
                if (!clash && shellCount > bestScore) {
                    bestScore = shellCount;
                    bestPt = [px, py, pz];
                }
            }
        }
    }

    return {
        source: bestScore > 0 ? 'Auto-Detected Surface Cavity' : 'Receptor Centroid',
        center: bestPt,
        size: [20, 20, 20]
    };
}

/**
 * Rotates point (x, y, z) by unit quaternion (qw, qx, qy, qz).
 */
function rotateByQuat(x, y, z, qw, qx, qy, qz) {
    const tx = 2 * (qy * z - qz * y);
    const ty = 2 * (qz * x - qx * z);
    const tz = 2 * (qx * y - qy * x);
    return [
        x + qw * tx + (qy * tz - qz * ty),
        y + qw * ty + (qz * tx - qx * tz),
        z + qw * tz + (qx * ty - qy * tx)
    ];
}

/**
 * Rotates a point p around axis (a -> b) by angle theta (Rodrigues formula).
 */
function rotateAroundAxis(px, py, pz, ax, ay, az, ux, uy, uz, cosT, sinT) {
    const vx = px - ax, vy = py - ay, vz = pz - az;
    const dot = vx * ux + vy * uy + vz * uz;
    const cx = uy * vz - uz * vy;
    const cy = uz * vx - ux * vz;
    const cz = ux * vy - uy * vx;
    return [
        ax + vx * cosT + cx * sinT + ux * dot * (1 - cosT),
        ay + vy * cosT + cy * sinT + uy * dot * (1 - cosT),
        az + vz * cosT + cz * sinT + uz * dot * (1 - cosT)
    ];
}

/**
 * Generates transformed 3D world coordinates for a ligand pose state { tx, ty, tz, q, torsions }.
 */
function materializePoseCoords(ligand, state) {
    const n = ligand.atoms.length;
    const work = new Float64Array(n * 3);
    for (let i = 0; i < n; i++) {
        work[3 * i] = ligand.atoms[i].lx;
        work[3 * i + 1] = ligand.atoms[i].ly;
        work[3 * i + 2] = ligand.atoms[i].lz;
    }

    // Apply internal rotatable-bond dihedrals in local frame
    const rotBonds = ligand.rotatableBonds;
    for (let b = 0; b < rotBonds.length; b++) {
        const theta = state.torsions[b] || 0;
        if (Math.abs(theta) < 1e-4) continue;
        const rb = rotBonds[b];
        const ax = work[3 * rb.a], ay = work[3 * rb.a + 1], az = work[3 * rb.a + 2];
        const bx = work[3 * rb.b], by = work[3 * rb.b + 1], bz = work[3 * rb.b + 2];
        const dx = bx - ax, dy = by - ay, dz = bz - az;
        const len = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1;
        const ux = dx / len, uy = dy / len, uz = dz / len;
        const cosT = Math.cos(theta), sinT = Math.sin(theta);
        for (let k = 0; k < rb.branch.length; k++) {
            const idx = rb.branch[k];
            const [rx, ry, rz] = rotateAroundAxis(
                work[3 * idx], work[3 * idx + 1], work[3 * idx + 2],
                ax, ay, az, ux, uy, uz, cosT, sinT
            );
            work[3 * idx] = rx; work[3 * idx + 1] = ry; work[3 * idx + 2] = rz;
        }
    }

    // Apply rigid-body quaternion rotation + box translation
    const [qw, qx, qy, qz] = state.q;
    const { tx, ty, tz } = state;
    for (let i = 0; i < n; i++) {
        const [rx, ry, rz] = rotateByQuat(work[3 * i], work[3 * i + 1], work[3 * i + 2], qw, qx, qy, qz);
        work[3 * i] = rx + tx;
        work[3 * i + 1] = ry + ty;
        work[3 * i + 2] = rz + tz;
    }
    return work;
}

function computePoseRmsd(coordsA, coordsB, n) {
    let s = 0;
    for (let i = 0; i < n; i++) {
        const dx = coordsA[3 * i] - coordsB[3 * i];
        const dy = coordsA[3 * i + 1] - coordsB[3 * i + 1];
        const dz = coordsA[3 * i + 2] - coordsB[3 * i + 2];
        s += dx * dx + dy * dy + dz * dz;
    }
    return Math.sqrt(s / n);
}

/**
 * Formats a docked ligand pose into standard PDB and PDBQT strings.
 */
export function exportPoseFormats(ligand, coords, modeIdx, affinity, rmsdLb) {
    const pdbLines = [
        `REMARK VINA RESULT:   ${affinity.toFixed(2).padStart(7, ' ')}   ${rmsdLb.toFixed(3).padStart(7, ' ')}   ${rmsdLb.toFixed(3).padStart(7, ' ')}`,
        `REMARK CarboxMol Vina-Calibrated Docking Mode ${modeIdx} (${ligand.name})`,
        `MODEL     ${String(modeIdx).padStart(4, ' ')}`
    ];
    const pdbqtLines = [...pdbLines];
    const resn = (ligand.resn || 'LIG').padEnd(3, ' ').substring(0, 3);
    for (let i = 0; i < ligand.atoms.length; i++) {
        const a = ligand.atoms[i];
        const ser = String(i + 1).padStart(5, ' ');
        const an = a.atom.length >= 4 ? a.atom.substring(0, 4) : (' ' + a.atom.padEnd(3, ' '));
        const x = coords[3 * i].toFixed(3).padStart(8, ' ');
        const y = coords[3 * i + 1].toFixed(3).padStart(8, ' ');
        const z = coords[3 * i + 2].toFixed(3).padStart(8, ' ');
        const el = a.elem.padStart(2, ' ');
        pdbLines.push(`HETATM${ser} ${an} ${resn} L   1    ${x}${y}${z}  1.00  0.00          ${el}`);
        const adType = a.elem === 'O' ? 'OA' : (a.elem === 'N' ? 'NA' : (a.elem === 'C' ? 'C ' : el));
        pdbqtLines.push(`HETATM${ser} ${an} ${resn} L   1    ${x}${y}${z}  1.00  0.00     0.000 ${adType.padEnd(2, ' ')}`);
    }
    for (const [u, v] of ligand.bonds) {
        pdbLines.push(`CONECT${String(u + 1).padStart(5, ' ')}${String(v + 1).padStart(5, ' ')}`);
    }
    pdbLines.push('ENDMDL');
    pdbqtLines.push('ENDMDL');
    return { pdb: pdbLines.join('\n') + '\n', pdbqt: pdbqtLines.join('\n') + '\n' };
}

/**
 * Generates an HPC-ready AutoDock Vina bash script + box config file.
 */
export function buildVinaCliScript({ pdbId, ligandName, boxCenter, boxSize, exhaustiveness = 8, numModes = 9 }) {
    const cleanPdb = String(pdbId || '3X2M').trim().toUpperCase();
    const safeLig = String(ligandName || 'ligand').replace(/[^a-zA-Z0-9_-]/g, '_').toLowerCase();
    return [
        '#!/usr/bin/env bash',
        '# ==========================================================================',
        `# CarboxMol AutoDock Vina Molecular Docking Pipeline — ${cleanPdb} + ${ligandName}`,
        '# Generated by CarboxMol Studio (https://carboxmol.github.io/studio.html)',
        '# Requirements: AutoDock Vina (vina), OpenBabel (obabel) or Meeko',
        '# ==========================================================================',
        'set -euo pipefail',
        '',
        `PDB_ID="${cleanPdb}"`,
        `LIG_NAME="${safeLig}"`,
        '',
        'if [ ! -f "${PDB_ID}.pdb" ]; then',
        '  curl -fsSL "https://files.rcsb.org/download/${PDB_ID}.pdb" -o "${PDB_ID}.pdb"',
        'fi',
        '',
        '# 1. Clean receptor (strip waters & co-crystallized heterogens) and convert to PDBQT',
        'grep "^ATOM  " "${PDB_ID}.pdb" > "${PDB_ID}_receptor.pdb"',
        'obabel "${PDB_ID}_receptor.pdb" -O receptor.pdbqt -xr -p 7.4',
        '',
        '# 2. Prepare ligand PDBQT (provide ${LIG_NAME}.sdf or ${LIG_NAME}.pdb in current folder)',
        'if [ -f "${LIG_NAME}.sdf" ]; then',
        '  obabel "${LIG_NAME}.sdf" -O ligand.pdbqt --gen3d -p 7.4',
        'elif [ -f "${LIG_NAME}.pdb" ]; then',
        '  obabel "${LIG_NAME}.pdb" -O ligand.pdbqt -p 7.4',
        'fi',
        '',
        '# 3. Write Vina Search Box Configuration',
        'cat > vina_box.txt <<EOF',
        `center_x = ${boxCenter[0].toFixed(3)}`,
        `center_y = ${boxCenter[1].toFixed(3)}`,
        `center_z = ${boxCenter[2].toFixed(3)}`,
        `size_x = ${boxSize[0].toFixed(2)}`,
        `size_y = ${boxSize[1].toFixed(2)}`,
        `size_z = ${boxSize[2].toFixed(2)}`,
        `exhaustiveness = ${exhaustiveness}`,
        `num_modes = ${numModes}`,
        'EOF',
        '',
        '# 4. Execute AutoDock Vina',
        'vina --receptor receptor.pdbqt --ligand ligand.pdbqt --config vina_box.txt --out "${PDB_ID}_${LIG_NAME}_docked.pdbqt"',
        'echo "[CarboxMol] Docking complete -> ${PDB_ID}_${LIG_NAME}_docked.pdbqt"'
    ].join('\n');
}

/**
 * Executes multi-start AutoDock Vina-calibrated docking in the browser.
 */
export async function runBrowserDocking({
    viewer,
    pdbId,
    ligand,
    boxCenter,
    boxSize,
    exhaustiveness = 8,
    numModes = 9,
    excludeLigandSel = null,
    onProgress = () => {},
    onLog = () => {},
    shouldAbort = () => false
}) {
    const t0 = performance.now();
    if (!viewer) throw new Error('No 3D structure viewer active.');
    if (!ligand || !ligand.atoms || !ligand.atoms.length) throw new Error('No valid 3D ligand loaded.');

    const [cx, cy, cz] = boxCenter.map(Number);
    const [sx, sy, sz] = boxSize.map(v => Math.max(8, Math.min(40, Number(v) || 20)));
    const hx = sx * 0.5, hy = sy * 0.5, hz = sz * 0.5;
    const padCut = 8.0; // Vina interaction cutoff

    onProgress(5, 'Preparing receptor pocket atoms & spatial hash grid...');
    onLog(`[CarboxMol Vina-JS] Receptor: ${pdbId} | Ligand: ${ligand.name} (${ligand.atoms.length} heavy atoms, ${ligand.nRot} rotatable bonds)`);
    onLog(`[CarboxMol Vina-JS] Grid Box Center: (${cx.toFixed(2)}, ${cy.toFixed(2)}, ${cz.toFixed(2)}) Å | Size: ${sx.toFixed(1)} × ${sy.toFixed(1)} × ${sz.toFixed(1)} Å`);

    // Extract receptor atoms within (box + 8 Å cutoff), preserving catalytic metals while excluding waters & redocked ligand
    const allAtoms = viewer.selectedAtoms({}) || [];
    const recAtoms = [];
    for (const a of allAtoms) {
        const resn = String(a.resn || '').toUpperCase();
        if (WATER_NAMES.has(resn)) continue;
        const elem = normalizeElement(a.elem, a.atom);
        if (elem === 'H') continue;
        if (a.hetflag) {
            // Exclude redocked target ligand; preserve catalytic metals & prosthetic cofactors
            if (excludeLigandSel && a.chain === excludeLigandSel.chain && Number(a.resi) === Number(excludeLigandSel.resi) && resn === String(excludeLigandSel.resn || '').toUpperCase()) {
                continue;
            }
            if (!METAL_ELEMENTS.has(elem) && !PROSTHETIC_COFACTORS.has(resn)) continue;
        }
        if (Math.abs(a.x - cx) > hx + padCut || Math.abs(a.y - cy) > hy + padCut || Math.abs(a.z - cz) > hz + padCut) continue;
        const props = classifyAtom(elem, [], resn, String(a.atom || ''));
        // Standard protein polar C/N/O classification
        const isProtHydrophobic = elem === 'C' && !['C', 'CD', 'CG', 'CZ'].includes(String(a.atom || ''));
        recAtoms.push({
            x: Number(a.x), y: Number(a.y), z: Number(a.z),
            elem,
            atom: String(a.atom || elem),
            resn,
            chain: String(a.chain || 'A'),
            resi: Number(a.resi) || 1,
            vdw: props.vdw,
            isMetal: props.isMetal,
            isHbond: props.isHbond,
            isHydrophobic: isProtHydrophobic,
            chargeSign: props.chargeSign
        });
    }

    if (recAtoms.length < 5) {
        throw new Error('Binding box contains fewer than 5 receptor atoms. Recenter the Grid Box onto the protein pocket.');
    }

    onLog(`[CarboxMol Vina-JS] Receptor pocket atoms inside active search volume: ${recAtoms.length}`);
    await yieldFrame();

    // Spatial hash (cell size 4.0 Å -> 2-cell neighbor radius covers 8.0 Å Vina cutoff)
    const cellSize = 4.0;
    const invCell = 1.0 / cellSize;
    const recGrid = new Map();
    for (let i = 0; i < recAtoms.length; i++) {
        const a = recAtoms[i];
        const key = `${Math.floor(a.x * invCell)},${Math.floor(a.y * invCell)},${Math.floor(a.z * invCell)}`;
        let b = recGrid.get(key);
        if (!b) { b = []; recGrid.set(key, b); }
        b.push(i);
    }

    const nLig = ligand.atoms.length;
    const rotDenom = 1.0 + 0.05846 * ligand.nRot; // Official AutoDock Vina entropy factor

    /**
     * Evaluates AutoDock Vina empirical scoring function (kcal/mol) + box boundary wall.
     */
    function scoreCoords(coords) {
        let eInter = 0;
        let boxPenalty = 0;

        for (let i = 0; i < nLig; i++) {
            const lx = coords[3 * i], ly = coords[3 * i + 1], lz = coords[3 * i + 2];
            const ox = Math.max(0, Math.abs(lx - cx) - hx);
            const oy = Math.max(0, Math.abs(ly - cy) - hy);
            const oz = Math.max(0, Math.abs(lz - cz) - hz);
            if (ox > 0 || oy > 0 || oz > 0) {
                boxPenalty += 25.0 * (ox * ox + oy * oy + oz * oz);
            }

            const la = ligand.atoms[i];
            const ix = Math.floor(lx * invCell);
            const iy = Math.floor(ly * invCell);
            const iz = Math.floor(lz * invCell);

            for (let gx = -2; gx <= 2; gx++) {
                for (let gy = -2; gy <= 2; gy++) {
                    for (let gz = -2; gz <= 2; gz++) {
                        const bucket = recGrid.get(`${ix + gx},${iy + gy},${iz + gz}`);
                        if (!bucket) continue;
                        for (let k = 0; k < bucket.length; k++) {
                            const ra = recAtoms[bucket[k]];
                            const dx = lx - ra.x, dy = ly - ra.y, dz = lz - ra.z;
                            const r2 = dx * dx + dy * dy + dz * dz;
                            if (r2 >= 64.0) continue; // > 8.0 Å cutoff
                            const r = Math.sqrt(r2);
                            const d = r - (la.vdw + ra.vdw); // Surface distance

                            // Official Vina pair terms (Trott & Olson 2010)
                            const g1 = Math.exp(-(d * 2.0) * (d * 2.0));
                            const d2 = (d - 3.0) * 0.5;
                            const g2 = Math.exp(-(d2 * d2));
                            const rep = d < 0 ? d * d : 0;

                            let pairE = -0.035579 * g1 - 0.005156 * g2 + 0.840245 * rep;

                            if (la.isHydrophobic && ra.isHydrophobic) {
                                const hp = d < 0.5 ? 1.0 : (d < 1.5 ? (1.5 - d) : 0.0);
                                pairE -= 0.035069 * hp;
                            }
                            if (la.isHbond && ra.isHbond) {
                                const hb = d < -0.7 ? 1.0 : (d < 0.0 ? (-d / 0.7) : 0.0);
                                pairE -= 0.587439 * hb;
                            }
                            if (la.chargeSign && ra.chargeSign && r >= 2.35 && r <= 4.0) {
                                const prod = la.chargeSign * ra.chargeSign;
                                if (prod < 0) {
                                    // Electrostatic salt-bridge / polar complementarity bonus
                                    pairE -= 0.32 * Math.exp(-0.5 * Math.pow((r - 2.95) / 0.65, 2));
                                } else if (prod > 0 && r < 3.2) {
                                    // Like-charge repulsion penalty
                                    pairE += 0.22 * (3.2 - r);
                                }
                            }
                            if ((ra.isMetal && la.isHbond) || (la.isMetal && ra.isHbond)) {
                                if (r >= 1.8 && r <= 2.75) pairE -= 1.35 * (1.0 - Math.abs(r - 2.15) / 0.7);
                            }
                            eInter += pairE;
                        }
                    }
                }
            }
        }

        // Internal steric clash check ONLY for topological 1-4+ non-bonded atom pairs (never penalizes covalent rings/angles!)
        const intraPairs = ligand.nonBondedIntraPairs || [];
        for (let p = 0; p < intraPairs.length; p++) {
            const i = intraPairs[p][0], j = intraPairs[p][1];
            const dx = coords[3 * i] - coords[3 * j];
            const dy = coords[3 * i + 1] - coords[3 * j + 1];
            const dz = coords[3 * i + 2] - coords[3 * j + 2];
            const d2 = dx * dx + dy * dy + dz * dz;
            if (d2 < 3.61) { // < 1.9 Å non-bonded intramolecular overlap
                const pen = 1.9 - Math.sqrt(d2);
                boxPenalty += 4.0 * pen * pen;
            }
        }

        return (eInter / rotDenom) + boxPenalty;
    }

    // Collect pocket interaction summary for a finalized pose
    function analyzePoseContacts(coords) {
        const contacts = [];
        const seen = new Set();
        for (let i = 0; i < nLig; i++) {
            const la = ligand.atoms[i];
            const lx = coords[3 * i], ly = coords[3 * i + 1], lz = coords[3 * i + 2];
            for (const ra of recAtoms) {
                const d = Math.hypot(lx - ra.x, ly - ra.y, lz - ra.z);
                if (d > 4.0) continue;
                let type = null, color = '#10b981';
                if (ra.isMetal && la.isHbond && d <= 2.85) { type = 'Metal Coordination'; color = '#ec4899'; }
                else if (la.isHbond && ra.isHbond && d <= 3.50) { type = 'Hydrogen Bond'; color = '#10b981'; }
                else if (la.isHalogen && ra.isHbond && d <= 3.65) { type = 'Halogen Bond'; color = '#14b8a6'; }
                else if (la.isHydrophobic && ra.isHydrophobic && d <= 3.90) { type = 'Hydrophobic'; color = '#06b6d4'; }
                if (type) {
                    const k = `${type}_${ra.chain}_${ra.resi}_${ra.atom}_${la.atom}`;
                    if (!seen.has(k)) {
                        seen.add(k);
                        contacts.push({
                            type, color,
                            ligand_atom: la.atom,
                            prot_res: ra.resn,
                            prot_chain: ra.chain,
                            prot_seq: ra.resi,
                            prot_atom: ra.atom,
                            distance: Number(d.toFixed(2)),
                            p1: [lx, ly, lz],
                            p2: [ra.x, ra.y, ra.z]
                        });
                    }
                }
            }
        }
        contacts.sort((a, b) => a.distance - b.distance);
        return contacts.slice(0, 28);
    }

    const rng = deterministicRng(20261220 ^ nLig * 7919 ^ recAtoms.length * 104729);

    function randomUnitQuat() {
        const u1 = rng(), u2 = rng() * 2 * Math.PI, u3 = rng() * 2 * Math.PI;
        const s1 = Math.sqrt(1 - u1), s2 = Math.sqrt(u1);
        return [s1 * Math.sin(u2), s1 * Math.cos(u2), s2 * Math.sin(u3), s2 * Math.cos(u3)];
    }

    function perturbQuat(q, angleRad) {
        const ax = rng() * 2 - 1, ay = rng() * 2 - 1, az = rng() * 2 - 1;
        const nrm = Math.hypot(ax, ay, az) || 1;
        const half = angleRad * 0.5;
        const s = Math.sin(half) / nrm;
        const dw = Math.cos(half), dx = ax * s, dy = ay * s, dz = az * s;
        const [qw, qx, qy, qz] = q;
        const nw = dw * qw - dx * qx - dy * qy - dz * qz;
        const nx = dw * qx + dx * qw + dy * qz - dz * qy;
        const ny = dw * qy - dx * qz + dy * qw + dz * qx;
        const nz = dw * qz + dx * qy - dy * qx + dz * qw;
        const m = Math.hypot(nw, nx, ny, nz) || 1;
        return [nw / m, nx / m, ny / m, nz / m];
    }

    function rotateQuatAxis(q, axisIdx, angleRad) {
        const half = angleRad * 0.5;
        const dw = Math.cos(half);
        const s = Math.sin(half);
        const dx = axisIdx === 0 ? s : 0;
        const dy = axisIdx === 1 ? s : 0;
        const dz = axisIdx === 2 ? s : 0;
        const [qw, qx, qy, qz] = q;
        const nw = dw * qw - dx * qx - dy * qy - dz * qz;
        const nx = dw * qx + dx * qw + dy * qz - dz * qy;
        const ny = dw * qy - dx * qz + dy * qw + dz * qx;
        const nz = dw * qz + dx * qy - dy * qx + dz * qw;
        const m = Math.hypot(nw, nx, ny, nz) || 1;
        return [nw / m, nx / m, ny / m, nz / m];
    }

    /**
     * Deterministic Powell / Coordinate-Descent Local Minimizer over all DOFs:
     * (tx, ty, tz, rx, ry, rz, torsion_0..k) with adaptive step contraction.
     */
    function localMinimizePose(startState, scales, maxSweeps = 2) {
        let curState = {
            tx: startState.tx,
            ty: startState.ty,
            tz: startState.tz,
            q: [...startState.q],
            torsions: [...startState.torsions]
        };
        let curCoords = materializePoseCoords(ligand, curState);
        let curScore = scoreCoords(curCoords);

        const nTor = curState.torsions.length;
        for (const sc of scales) {
            const rotSc = sc * 0.55;
            const torSc = sc * 0.75;
            for (let sweep = 0; sweep < maxSweeps; sweep++) {
                let improved = false;
                // 3 translational axes (tx, ty, tz)
                for (let axis = 0; axis < 3; axis++) {
                    for (const dir of [1, -1]) {
                        const trial = {
                            tx: curState.tx + (axis === 0 ? dir * sc : 0),
                            ty: curState.ty + (axis === 1 ? dir * sc : 0),
                            tz: curState.tz + (axis === 2 ? dir * sc : 0),
                            q: curState.q,
                            torsions: curState.torsions
                        };
                        const tc = materializePoseCoords(ligand, trial);
                        const ts = scoreCoords(tc);
                        if (ts < curScore - 1e-4) {
                            curScore = ts;
                            curState = trial;
                            curCoords = tc;
                            improved = true;
                            break;
                        }
                    }
                }
                // 3 rotational axes (rx, ry, rz)
                for (let axis = 0; axis < 3; axis++) {
                    for (const dir of [1, -1]) {
                        const trial = {
                            tx: curState.tx,
                            ty: curState.ty,
                            tz: curState.tz,
                            q: rotateQuatAxis(curState.q, axis, dir * rotSc),
                            torsions: curState.torsions
                        };
                        const tc = materializePoseCoords(ligand, trial);
                        const ts = scoreCoords(tc);
                        if (ts < curScore - 1e-4) {
                            curScore = ts;
                            curState = trial;
                            curCoords = tc;
                            improved = true;
                            break;
                        }
                    }
                }
                // Internal rotatable bond torsions
                for (let t = 0; t < nTor; t++) {
                    for (const dir of [1, -1]) {
                        const nextTor = curState.torsions.slice();
                        nextTor[t] += dir * torSc;
                        const trial = {
                            tx: curState.tx,
                            ty: curState.ty,
                            tz: curState.tz,
                            q: curState.q,
                            torsions: nextTor
                        };
                        const tc = materializePoseCoords(ligand, trial);
                        const ts = scoreCoords(tc);
                        if (ts < curScore - 1e-4) {
                            curScore = ts;
                            curState = trial;
                            curCoords = tc;
                            improved = true;
                            break;
                        }
                    }
                }
                if (!improved) break;
            }
        }
        return { state: curState, coords: curCoords, score: curScore };
    }

    // Scan binding grid box for clash-free pocket cavity seed points (min receptor dist 2.3–6.0 Å)
    const cavitySeeds = [];
    const scanStep = Math.max(1.8, Math.min(sx, sy, sz) / 10.0);
    for (let px = cx - hx + 1.5; px <= cx + hx - 1.5; px += scanStep) {
        for (let py = cy - hy + 1.5; py <= cy + hy - 1.5; py += scanStep) {
            for (let pz = cz - hz + 1.5; pz <= cz + hz - 1.5; pz += scanStep) {
                let minD2 = Infinity;
                let contactShell = 0;
                const ix = Math.floor(px * invCell);
                const iy = Math.floor(py * invCell);
                const iz = Math.floor(pz * invCell);
                for (let gx = -2; gx <= 2; gx++) {
                    for (let gy = -2; gy <= 2; gy++) {
                        for (let gz = -2; gz <= 2; gz++) {
                            const bucket = recGrid.get(`${ix + gx},${iy + gy},${iz + gz}`);
                            if (!bucket) continue;
                            for (let k = 0; k < bucket.length; k++) {
                                const ra = recAtoms[bucket[k]];
                                const dx = px - ra.x, dy = py - ra.y, dz = pz - ra.z;
                                const d2 = dx * dx + dy * dy + dz * dz;
                                if (d2 < minD2) minD2 = d2;
                                if (d2 <= 42.25) contactShell++; // <= 6.5 Å
                            }
                        }
                    }
                }
                if (minD2 >= 5.0 && minD2 <= 36.0 && contactShell >= 4) {
                    const centerBias = 1.0 / (1.0 + 0.08 * Math.hypot(px - cx, py - cy, pz - cz));
                    cavitySeeds.push({ x: px, y: py, z: pz, score: contactShell * (0.65 + 0.35 * centerBias) });
                }
            }
        }
    }
    cavitySeeds.sort((a, b) => b.score - a.score);
    const topSeeds = cavitySeeds.slice(0, 36);

    // Stage A: Deterministic 24-Orientation SO(3) Octahedral Pre-Screen across box center & top cavity seeds
    const zeroTorsions = ligand.rotatableBonds.map(() => 0);
    const screenCenters = [{ x: cx, y: cy, z: cz }, ...topSeeds.slice(0, 11)];
    const screenedBasins = [];
    for (const pt of screenCenters) {
        let bestQ = OCTAHEDRAL_QUATS[0];
        let bestS = Infinity;
        for (let qi = 0; qi < OCTAHEDRAL_QUATS.length; qi++) {
            const q = OCTAHEDRAL_QUATS[qi];
            const st = { tx: pt.x, ty: pt.y, tz: pt.z, q, torsions: zeroTorsions };
            const s = scoreCoords(materializePoseCoords(ligand, st));
            if (s < bestS) { bestS = s; bestQ = q; }
        }
        screenedBasins.push({ tx: pt.x, ty: pt.y, tz: pt.z, q: bestQ, torsions: [...zeroTorsions], score: bestS });
    }
    screenedBasins.sort((a, b) => a.score - b.score);
    onLog(`[CarboxMol Vina-JS] Cavity scan: ${cavitySeeds.length} pocket voids | 24-orientation SO(3) pre-screen best = ${screenedBasins[0].score.toFixed(2)} kcal/mol`);
    await yieldFrame();

    const nRuns = Math.max(4, Math.min(32, Number(exhaustiveness) || 8));
    const basinHops = 14;
    const candidates = [];

    // Stage B: Iterated Local Search (Vina-style Basin-Hopping) + High-Precision Coordinate-Descent Polish
    for (let run = 0; run < nRuns; run++) {
        if (shouldAbort()) throw new Error('Aborted by user');

        let initState;
        if (run < Math.min(4, screenedBasins.length)) {
            const b = screenedBasins[run];
            initState = {
                tx: b.tx + (run === 0 ? 0 : (rng() - 0.5) * 0.9),
                ty: b.ty + (run === 0 ? 0 : (rng() - 0.5) * 0.9),
                tz: b.tz + (run === 0 ? 0 : (rng() - 0.5) * 0.9),
                q: run === 0 ? [...b.q] : perturbQuat(b.q, 0.28),
                torsions: ligand.rotatableBonds.map(() => (run === 0 ? 0 : (rng() - 0.5) * 0.5))
            };
        } else if (topSeeds.length > 0) {
            const seed = topSeeds[run % topSeeds.length];
            initState = {
                tx: seed.x + (rng() - 0.5) * 1.4,
                ty: seed.y + (rng() - 0.5) * 1.4,
                tz: seed.z + (rng() - 0.5) * 1.4,
                q: randomUnitQuat(),
                torsions: ligand.rotatableBonds.map(() => (rng() - 0.5) * 2 * Math.PI)
            };
        } else {
            initState = {
                tx: cx + (rng() - 0.5) * sx * 0.6,
                ty: cy + (rng() - 0.5) * sy * 0.6,
                tz: cz + (rng() - 0.5) * sz * 0.6,
                q: randomUnitQuat(),
                torsions: ligand.rotatableBonds.map(() => (rng() - 0.5) * 2 * Math.PI)
            };
        }

        // Immediately relax initial basin
        let cur = localMinimizePose(initState, [0.55, 0.22], 2);
        let best = cur;

        // Basin-Hopping (mutate -> local minimize -> Metropolis acceptance)
        for (let hop = 0; hop < basinHops; hop++) {
            const progress = hop / basinHops;
            const temp = 1.25 * Math.pow(0.12, progress);
            const tAmp = (run === 0 ? 1.1 : 2.0) * (1.0 - 0.55 * progress);
            const rAmp = (run === 0 ? 0.55 : 0.95) * (1.0 - 0.50 * progress);
            const torAmp = 0.95 * (1.0 - 0.50 * progress);

            const mutated = {
                tx: cur.state.tx + (rng() - 0.5) * 2 * tAmp,
                ty: cur.state.ty + (rng() - 0.5) * 2 * tAmp,
                tz: cur.state.tz + (rng() - 0.5) * 2 * tAmp,
                q: perturbQuat(cur.state.q, rAmp),
                torsions: cur.state.torsions.map(t => t + (rng() - 0.5) * 2 * torAmp)
            };
            const relaxed = localMinimizePose(mutated, [0.45, 0.16], 1);
            const dE = relaxed.score - cur.score;
            if (dE < 0 || rng() < Math.exp(-dE / Math.max(0.08, temp))) {
                cur = relaxed;
                if (cur.score < best.score) best = cur;
            }
        }

        // High-precision multi-scale local minimization polish (down to 0.025 Å / 0.014 rad)
        const polished = localMinimizePose(best.state, [0.30, 0.12, 0.05, 0.025], 2);
        candidates.push({ score: polished.score, coords: polished.coords, state: polished.state });

        const pct = 12 + Math.round(((run + 1) / nRuns) * 80);
        onProgress(pct, `Basin-Hopping Thread ${run + 1}/${nRuns} (Best ΔG: ${Math.min(...candidates.map(c => c.score)).toFixed(2)} kcal/mol)`);
        onLog(`  Search ${String(run + 1).padStart(2, ' ')}/${nRuns}: converged ΔG = ${polished.score.toFixed(2)} kcal/mol`);
        await yieldFrame();
    }

    // Sort all converged candidates by best (most negative) binding affinity and cluster by RMSD >= 1.5 Å
    candidates.sort((a, b) => a.score - b.score);
    const clustered = [];
    for (const c of candidates) {
        if (clustered.length >= numModes) break;
        const distinct = clustered.every(kept => computePoseRmsd(c.coords, kept.coords, nLig) >= 1.45);
        if (distinct) clustered.push(c);
    }
    // Fill remaining slots with lower RMSD separation if fewer distinct clusters were found
    if (clustered.length < Math.min(numModes, candidates.length)) {
        for (const c of candidates) {
            if (clustered.length >= numModes) break;
            if (!clustered.includes(c)) clustered.push(c);
        }
    }

    const bestCoords0 = clustered[0].coords;
    const nativeFlat = excludeLigandSel && ligand.nativeCoords
        ? Float64Array.from(ligand.nativeCoords.flat())
        : null;

    const RT = 0.001987204 * 298.15; // kcal/mol at 298.15 K
    const modes = clustered.map((c, idx) => {
        const mode = idx + 1;
        const affinity = Number(c.score.toFixed(2));
        const rmsdBest = idx === 0 ? 0.0 : Number(computePoseRmsd(c.coords, bestCoords0, nLig).toFixed(3));
        const crystalRmsd = nativeFlat ? Number(computePoseRmsd(c.coords, nativeFlat, nLig).toFixed(3)) : null;
        const kiMolar = Math.exp(affinity / RT);
        const kiLabel = kiMolar < 1e-9
            ? `${(kiMolar * 1e12).toFixed(1)} pM`
            : (kiMolar < 1e-6
                ? `${(kiMolar * 1e9).toFixed(1)} nM`
                : (kiMolar < 1e-3 ? `${(kiMolar * 1e6).toFixed(2)} µM` : `${(kiMolar * 1e3).toFixed(2)} mM`));
        const contacts = analyzePoseContacts(c.coords);
        const hbonds = contacts.filter(x => x.type === 'Hydrogen Bond').length;
        const hydrophobic = contacts.filter(x => x.type === 'Hydrophobic').length;
        const metals = contacts.filter(x => x.type === 'Metal Coordination').length;
        const formats = exportPoseFormats(ligand, c.coords, mode, affinity, rmsdBest);
        return {
            mode,
            affinity,
            kiLabel,
            rmsdBest,
            crystalRmsd,
            hbonds,
            hydrophobic,
            metals,
            contacts,
            coords: c.coords,
            pdb: formats.pdb,
            pdbqt: formats.pdbqt
        };
    });

    const elapsedSec = ((performance.now() - t0) / 1000).toFixed(2);
    const xtalNote = modes[0].crystalRmsd !== null ? `, Xtal RMSD = ${modes[0].crystalRmsd.toFixed(2)} Å` : '';
    onProgress(100, `Docking Complete · Top Mode ΔG = ${modes[0].affinity.toFixed(2)} kcal/mol (${modes[0].kiLabel})`);
    onLog(`[CarboxMol Vina-JS] Completed in ${elapsedSec}s | Ranked ${modes.length} modes | Mode 1: ${modes[0].affinity.toFixed(2)} kcal/mol (Ki ≈ ${modes[0].kiLabel}, ${modes[0].hbonds} H-bonds${xtalNote})`);

    return {
        pdbId,
        ligandName: ligand.name,
        ligandResn: ligand.resn,
        boxCenter: [cx, cy, cz],
        boxSize: [sx, sy, sz],
        modes,
        elapsedSec
    };
}
