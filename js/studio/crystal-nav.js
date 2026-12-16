/**
 * CarboxMol Crystallographic Connection & Unmodelled Difference Blob Engine
 *
 * 1. Parses covalent LINK & disulfide SSBOND connectivity from mmCIF (_struct_conn)
 *    and PDB (SSBOND / LINK) headers with fast geometric fallback.
 * 2. Scans mFo-DFc difference electron density grids via 3D connected-component
 *    clustering to locate and rank unmodelled positive/negative difference peaks.
 */

function tokenizeCifRow(line) {
    const tokens = [];
    let i = 0;
    const n = line.length;
    while (i < n) {
        while (i < n && (line[i] === ' ' || line[i] === '\t')) i++;
        if (i >= n) break;
        const ch = line[i];
        if (ch === "'" || ch === '"') {
            const q = ch;
            i++;
            const start = i;
            while (i < n && !(line[i] === q && (i + 1 >= n || line[i + 1] === ' ' || line[i + 1] === '\t'))) {
                i++;
            }
            tokens.push(line.slice(start, i));
            if (i < n) i++;
        } else {
            const start = i;
            while (i < n && line[i] !== ' ' && line[i] !== '\t') i++;
            tokens.push(line.slice(start, i));
        }
    }
    return tokens;
}

function findMatchingAtom(allAtoms, chain, seqId, atomName, altloc) {
    const ch = String(chain || '').trim().toUpperCase();
    const resNum = parseInt(seqId, 10);
    const seqStr = String(seqId || '').trim();
    const an = String(atomName || '').trim().toUpperCase();
    const alt = (!altloc || altloc === '.' || altloc === '?') ? '' : String(altloc).trim().toUpperCase();

    let fallback = null;
    for (let i = 0; i < allAtoms.length; i++) {
        const a = allAtoms[i];
        const aCh = String(a.chain || '').trim().toUpperCase();
        if (ch && aCh !== ch) continue;
        const aResi = parseInt(a.resi, 10);
        if (!isNaN(resNum) ? (aResi !== resNum) : (String(a.resi || '').trim() !== seqStr)) continue;
        const aName = String(a.atom || a.name || '').trim().toUpperCase();
        if (an && aName !== an) continue;
        const aAlt = String(a.altloc || '').trim().toUpperCase();
        if (alt && aAlt === alt) return a;
        if (!fallback && (!alt || !aAlt)) fallback = a;
        if (!fallback) fallback = a;
    }
    return fallback;
}

/**
 * Extracts SSBOND & LINK connections from raw mmCIF/PDB text (or geometric fallback).
 */
export function parseLinksAndDisulfides(rawText, allAtoms, waterResnames = ['HOH', 'WAT', 'DOD']) {
    if (!Array.isArray(allAtoms) || !allAtoms.length) return [];
    const items = [];
    const seenKeys = new Set();
    const text = typeof rawText === 'string' ? rawText : '';

    // 1. Parse mmCIF _struct_conn loop
    if (text && text.includes('_struct_conn.')) {
        const lines = text.split(/\r?\n/);
        const cols = [];
        let inLoop = false;
        let readingCols = false;
        let readingRows = false;

        for (let i = 0; i < lines.length; i++) {
            const raw = lines[i];
            const trimmed = raw.trim();
            if (!trimmed) continue;
            if (trimmed === 'loop_') {
                if (readingRows && cols.length) break;
                inLoop = true;
                cols.length = 0;
                readingCols = false;
                readingRows = false;
                continue;
            }
            if (trimmed.startsWith('#') || trimmed.startsWith('data_')) {
                if (readingRows && cols.length) break;
                inLoop = false;
                readingCols = false;
                continue;
            }
            if (inLoop && trimmed.startsWith('_struct_conn.')) {
                readingCols = true;
                cols.push(trimmed.split(/\s+/)[0]);
                continue;
            }
            if (readingCols && trimmed.startsWith('_')) {
                // Different category or mixed loop end
                break;
            }
            if (cols.length && trimmed.startsWith('_struct_conn.')) {
                continue;
            }
            if (cols.length) {
                readingCols = false;
                readingRows = true;
                const row = tokenizeCifRow(trimmed);
                if (row.length < cols.length) continue;

                const getCol = (name) => {
                    const idx = cols.indexOf(name);
                    return idx >= 0 && idx < row.length ? row[idx] : '';
                };

                const connType = getCol('_struct_conn.conn_type_id').toLowerCase();
                if (!connType || connType === 'hydrog' || connType === 'unknown') continue;

                const ch1 = getCol('_struct_conn.ptnr1_auth_asym_id') || getCol('_struct_conn.ptnr1_label_asym_id');
                const rn1 = getCol('_struct_conn.ptnr1_auth_comp_id') || getCol('_struct_conn.ptnr1_label_comp_id');
                const sq1 = getCol('_struct_conn.ptnr1_auth_seq_id') || getCol('_struct_conn.ptnr1_label_seq_id');
                const an1 = getCol('_struct_conn.ptnr1_label_atom_id');
                const al1 = getCol('_struct_conn.pdbx_ptnr1_label_alt_id');
                const sym1 = getCol('_struct_conn.ptnr1_symmetry');

                const ch2 = getCol('_struct_conn.ptnr2_auth_asym_id') || getCol('_struct_conn.ptnr2_label_asym_id');
                const rn2 = getCol('_struct_conn.ptnr2_auth_comp_id') || getCol('_struct_conn.ptnr2_label_comp_id');
                const sq2 = getCol('_struct_conn.ptnr2_auth_seq_id') || getCol('_struct_conn.ptnr2_label_seq_id');
                const an2 = getCol('_struct_conn.ptnr2_label_atom_id');
                const al2 = getCol('_struct_conn.pdbx_ptnr2_label_alt_id');
                const sym2 = getCol('_struct_conn.ptnr2_symmetry');
                const distRaw = parseFloat(getCol('_struct_conn.pdbx_dist_value'));

                const a1 = findMatchingAtom(allAtoms, ch1, sq1, an1, al1);
                const a2 = findMatchingAtom(allAtoms, ch2, sq2, an2, al2);
                const anchor = a1 || a2;
                if (!anchor) continue;

                const isSym = Boolean((sym1 && sym1 !== '.' && sym1 !== '?' && sym1 !== '1_555') ||
                                      (sym2 && sym2 !== '.' && sym2 !== '?' && sym2 !== '1_555'));
                const kind = connType === 'disulf' ? 'SSBOND' : 'LINK';
                const mid = (a1 && a2 && !isSym)
                    ? { x: 0.5 * (Number(a1.x) + Number(a2.x)), y: 0.5 * (Number(a1.y) + Number(a2.y)), z: 0.5 * (Number(a1.z) + Number(a2.z)) }
                    : { x: Number(anchor.x), y: Number(anchor.y), z: Number(anchor.z) };
                const distVal = isFinite(distRaw)
                    ? distRaw
                    : ((a1 && a2 && !isSym) ? Math.hypot(a1.x - a2.x, a1.y - a2.y, a1.z - a2.z) : null);

                const symTag = isSym ? ' [sym]' : '';
                const dTag = distVal !== null ? ` (${distVal.toFixed(2)}Å)` : '';
                const label = `${kind} ${ch1}/${sq1} ${rn1} ${an1} - ${ch2}/${sq2} ${rn2} ${an2}${symTag}${dTag}`;
                const uid = `${kind}:${ch1}:${sq1}:${an1}:${al1}-${ch2}:${sq2}:${an2}:${al2}:${sym2}`;
                if (seenKeys.has(uid)) continue;
                seenKeys.add(uid);

                items.push({ id: uid, kind, label, mid, atom1: a1, atom2: a2, anchor, isSym });
            }
        }
    }

    // 2. Parse PDB SSBOND / LINK records if mmCIF yielded none
    if (!items.length && text) {
        const lines = text.split(/\r?\n/);
        for (let i = 0; i < lines.length; i++) {
            const line = lines[i];
            if (line.startsWith('SSBOND')) {
                const ch1 = line.slice(15, 16).trim();
                const sq1 = line.slice(17, 21).trim();
                const ch2 = line.slice(29, 30).trim();
                const sq2 = line.slice(31, 35).trim();
                const sym1 = line.slice(59, 65).trim();
                const sym2 = line.slice(66, 72).trim();
                const a1 = findMatchingAtom(allAtoms, ch1, sq1, 'SG', '');
                const a2 = findMatchingAtom(allAtoms, ch2, sq2, 'SG', '');
                const anchor = a1 || a2;
                if (!anchor) continue;
                const isSym = Boolean((sym1 && sym1 !== '1555') || (sym2 && sym2 !== '1555'));
                const mid = (a1 && a2 && !isSym)
                    ? { x: 0.5 * (a1.x + a2.x), y: 0.5 * (a1.y + a2.y), z: 0.5 * (a1.z + a2.z) }
                    : { x: Number(anchor.x), y: Number(anchor.y), z: Number(anchor.z) };
                const d = (a1 && a2 && !isSym) ? Math.hypot(a1.x - a2.x, a1.y - a2.y, a1.z - a2.z) : null;
                const label = `SSBOND ${ch1}/${sq1} CYS SG - ${ch2}/${sq2} CYS SG${isSym ? ' [sym]' : ''}${d ? ` (${d.toFixed(2)}Å)` : ''}`;
                items.push({ id: `SSBOND:${ch1}:${sq1}-${ch2}:${sq2}`, kind: 'SSBOND', label, mid, atom1: a1, atom2: a2, anchor, isSym });
            } else if (line.startsWith('LINK  ') || line.startsWith('LINK ')) {
                const an1 = line.slice(12, 16).trim();
                const al1 = line.slice(16, 17).trim();
                const rn1 = line.slice(17, 20).trim();
                const ch1 = line.slice(21, 22).trim();
                const sq1 = line.slice(22, 26).trim();
                const an2 = line.slice(42, 46).trim();
                const al2 = line.slice(46, 47).trim();
                const rn2 = line.slice(47, 50).trim();
                const ch2 = line.slice(51, 52).trim();
                const sq2 = line.slice(52, 56).trim();
                const sym1 = line.slice(59, 65).trim();
                const sym2 = line.slice(66, 72).trim();
                const a1 = findMatchingAtom(allAtoms, ch1, sq1, an1, al1);
                const a2 = findMatchingAtom(allAtoms, ch2, sq2, an2, al2);
                const anchor = a1 || a2;
                if (!anchor) continue;
                const isSym = Boolean((sym1 && sym1 !== '1555') || (sym2 && sym2 !== '1555'));
                const mid = (a1 && a2 && !isSym)
                    ? { x: 0.5 * (a1.x + a2.x), y: 0.5 * (a1.y + a2.y), z: 0.5 * (a1.z + a2.z) }
                    : { x: Number(anchor.x), y: Number(anchor.y), z: Number(anchor.z) };
                const d = (a1 && a2 && !isSym) ? Math.hypot(a1.x - a2.x, a1.y - a2.y, a1.z - a2.z) : null;
                const label = `LINK ${ch1}/${sq1} ${rn1} ${an1} - ${ch2}/${sq2} ${rn2} ${an2}${isSym ? ' [sym]' : ''}${d ? ` (${d.toFixed(2)}Å)` : ''}`;
                items.push({ id: `LINK:${ch1}:${sq1}:${an1}-${ch2}:${sq2}:${an2}`, kind: 'LINK', label, mid, atom1: a1, atom2: a2, anchor, isSym });
            }
        }
    }

    // 3. Geometric fallback if file headers omitted LINK/SSBOND
    if (!items.length) {
        const waterSet = new Set(waterResnames.map(w => w.toUpperCase()));
        const cysSg = [];
        const metals = [];
        const donors = [];
        const METALS = new Set(['ZN', 'MG', 'CA', 'FE', 'MN', 'CU', 'NI', 'CO', 'CD', 'HG', 'PT']);

        for (let i = 0; i < allAtoms.length; i++) {
            const a = allAtoms[i];
            const resn = String(a.resn || '').trim().toUpperCase();
            const elem = String(a.elem || a.atom || '').trim().toUpperCase();
            const an = String(a.atom || '').trim().toUpperCase();
            if (waterSet.has(resn)) continue;
            if (resn === 'CYS' && an === 'SG') cysSg.push(a);
            if (METALS.has(elem) || METALS.has(resn)) metals.push(a);
            else if (['N', 'O', 'S'].includes(elem)) donors.push(a);
        }

        for (let i = 0; i < cysSg.length; i++) {
            for (let j = i + 1; j < cysSg.length; j++) {
                const a1 = cysSg[i], a2 = cysSg[j];
                if (a1.chain === a2.chain && a1.resi === a2.resi) continue;
                const d = Math.hypot(a1.x - a2.x, a1.y - a2.y, a1.z - a2.z);
                if (d >= 1.7 && d <= 2.45) {
                    const mid = { x: 0.5 * (a1.x + a2.x), y: 0.5 * (a1.y + a2.y), z: 0.5 * (a1.z + a2.z) };
                    items.push({
                        id: `SSBOND:${a1.chain}:${a1.resi}-${a2.chain}:${a2.resi}`,
                        kind: 'SSBOND',
                        label: `SSBOND ${a1.chain}/${a1.resi} CYS SG - ${a2.chain}/${a2.resi} CYS SG (${d.toFixed(2)}Å)`,
                        mid, atom1: a1, atom2: a2, anchor: a1, isSym: false
                    });
                }
            }
        }

        for (let i = 0; i < metals.length; i++) {
            const m = metals[i];
            for (let j = 0; j < donors.length; j++) {
                const a2 = donors[j];
                const d = Math.hypot(m.x - a2.x, m.y - a2.y, m.z - a2.z);
                if (d >= 1.5 && d <= 2.75) {
                    const mid = { x: 0.5 * (m.x + a2.x), y: 0.5 * (m.y + a2.y), z: 0.5 * (m.z + a2.z) };
                    items.push({
                        id: `LINK:${a2.chain}:${a2.resi}:${a2.atom}-${m.chain}:${m.resi}:${m.atom}`,
                        kind: 'LINK',
                        label: `LINK ${a2.chain}/${a2.resi} ${a2.resn} ${a2.atom} - ${m.chain}/${m.resi} ${m.resn} ${m.atom} (${d.toFixed(2)}Å)`,
                        mid, atom1: a2, atom2: m, anchor: m, isSym: false
                    });
                }
            }
        }
    }

    return items;
}

/**
 * Connected-component 3D blob peak finder on difference (or 2Fo-Fc) electron density grids.
 * Locates unmodelled peaks >= sigmaCutoff above RMS and ranks them by peak sigma score.
 */
export function findUnmodelledBlobs(volData, rms, allAtoms = [], opts = {}) {
    if (!volData || !volData.data || !volData.size || !rms || rms <= 0) return [];
    const nx = volData.size.x, ny = volData.size.y, nz = volData.size.z;
    const data = volData.data;
    const total = nx * ny * nz;
    if (total < 8 || data.length < total) return [];

    const negate = Boolean(opts.negate);
    const sigmaCutoff = Number(opts.sigmaCutoff || 3.5);
    const minAbsVal = sigmaCutoff * rms;
    const minAtomClearance = Number(opts.minAtomClearanceA || 1.45);
    const minAtomClearSq = minAtomClearance * minAtomClearance;
    const maxBlobs = Number(opts.maxBlobs || 24);
    const waterSet = new Set((opts.waterResnames || ['HOH', 'WAT', 'DOD']).map(w => w.toUpperCase()));

    const m = (volData.matrix && volData.matrix.elements) ? volData.matrix.elements : [
        volData.unit ? Number(volData.unit.x || 1) : 1, 0, 0, 0,
        0, volData.unit ? Number(volData.unit.y || 1) : 1, 0, 0,
        0, 0, volData.unit ? Number(volData.unit.z || 1) : 1, 0,
        volData.origin ? Number(volData.origin.x || 0) : 0,
        volData.origin ? Number(volData.origin.y || 0) : 0,
        volData.origin ? Number(volData.origin.z || 0) : 0,
        1
    ];
    const m0 = m[0], m1 = m[1], m2 = m[2];
    const m4 = m[4], m5 = m[5], m6 = m[6];
    const m8 = m[8], m9 = m[9], m10 = m[10];
    const m12 = m[12], m13 = m[13], m14 = m[14];

    // Exact voxel volume via |det(3x3)|
    const det = m0 * (m5 * m10 - m6 * m9) - m4 * (m1 * m10 - m2 * m9) + m8 * (m1 * m6 - m2 * m5);
    const voxelVol = Math.max(0.01, Math.abs(det));

    // Pre-collect non-water atom coords for unmodelled-peak filtering
    const modelCoords = [];
    for (let i = 0; i < allAtoms.length; i++) {
        const a = allAtoms[i];
        const rn = String(a.resn || '').trim().toUpperCase();
        if (waterSet.has(rn)) continue;
        const ax = Number(a.x), ay = Number(a.y), az = Number(a.z);
        if (isFinite(ax) && isFinite(ay) && isFinite(az)) {
            modelCoords.push(ax, ay, az);
        }
    }

    // Protein bounding box (+10Å pad) so peak scan stays tightly inside the macromolecular asymmetric unit
    let minX = -Infinity, maxX = Infinity, minY = -Infinity, maxY = Infinity, minZ = -Infinity, maxZ = Infinity;
    if (modelCoords.length >= 3) {
        minX = Infinity; maxX = -Infinity; minY = Infinity; maxY = -Infinity; minZ = Infinity; maxZ = -Infinity;
        for (let i = 0; i < modelCoords.length; i += 3) {
            const x = modelCoords[i], y = modelCoords[i + 1], z = modelCoords[i + 2];
            if (x < minX) minX = x; if (x > maxX) maxX = x;
            if (y < minY) minY = y; if (y > maxY) maxY = y;
            if (z < minZ) minZ = z; if (z > maxZ) maxZ = z;
        }
        const pad = 10.0;
        minX -= pad; maxX += pad;
        minY -= pad; maxY += pad;
        minZ -= pad; maxZ += pad;
    }

    const visited = new Uint8Array(total);
    const yStride = nz;
    const xStride = ny * nz;
    const queue = [];
    const rawBlobs = [];

    for (let ix = 0; ix < nx; ix++) {
        const xBase = ix * xStride;
        for (let iy = 0; iy < ny; iy++) {
            const xyBase = xBase + iy * yStride;
            for (let iz = 0; iz < nz; iz++) {
                const idx = xyBase + iz;
                if (visited[idx]) continue;
                const val = data[idx];
                const eff = negate ? -val : val;
                if (eff < minAbsVal) continue;

                // Quick BFS across 6-neighbors
                visited[idx] = 1;
                queue.length = 0;
                queue.push(ix, iy, iz);
                let head = 0;
                let count = 0;
                let maxVal = -Infinity;
                let peakGx = ix, peakGy = iy, peakGz = iz;
                let sumW = 0, sumX = 0, sumY = 0, sumZ = 0;

                while (head < queue.length && count < 4000) {
                    const cx = queue[head++];
                    const cy = queue[head++];
                    const cz = queue[head++];
                    const cIdx = cx * xStride + cy * yStride + cz;
                    const cv = negate ? -data[cIdx] : data[cIdx];

                    const wx = m0 * cx + m4 * cy + m8 * cz + m12;
                    const wy = m1 * cx + m5 * cy + m9 * cz + m13;
                    const wz = m2 * cx + m6 * cy + m10 * cz + m14;

                    count++;
                    sumW += cv;
                    sumX += wx * cv;
                    sumY += wy * cv;
                    sumZ += wz * cv;
                    if (cv > maxVal) {
                        maxVal = cv;
                        peakGx = wx;
                        peakGy = wy;
                        peakGz = wz;
                    }

                    // Push 6-connected neighbors
                    if (cx > 0) {
                        const ni = (cx - 1) * xStride + cy * yStride + cz;
                        if (!visited[ni] && (negate ? -data[ni] : data[ni]) >= minAbsVal) { visited[ni] = 1; queue.push(cx - 1, cy, cz); }
                    }
                    if (cx + 1 < nx) {
                        const ni = (cx + 1) * xStride + cy * yStride + cz;
                        if (!visited[ni] && (negate ? -data[ni] : data[ni]) >= minAbsVal) { visited[ni] = 1; queue.push(cx + 1, cy, cz); }
                    }
                    if (cy > 0) {
                        const ni = cx * xStride + (cy - 1) * yStride + cz;
                        if (!visited[ni] && (negate ? -data[ni] : data[ni]) >= minAbsVal) { visited[ni] = 1; queue.push(cx, cy - 1, cz); }
                    }
                    if (cy + 1 < ny) {
                        const ni = cx * xStride + (cy + 1) * yStride + cz;
                        if (!visited[ni] && (negate ? -data[ni] : data[ni]) >= minAbsVal) { visited[ni] = 1; queue.push(cx, cy + 1, cz); }
                    }
                    if (cz > 0) {
                        const ni = cx * xStride + cy * yStride + (cz - 1);
                        if (!visited[ni] && (negate ? -data[ni] : data[ni]) >= minAbsVal) { visited[ni] = 1; queue.push(cx, cy, cz - 1); }
                    }
                    if (cz + 1 < nz) {
                        const ni = cx * xStride + cy * yStride + (cz + 1);
                        if (!visited[ni] && (negate ? -data[ni] : data[ni]) >= minAbsVal) { visited[ni] = 1; queue.push(cx, cy, cz + 1); }
                    }
                }

                if (count < 2 || sumW <= 0) continue;
                const cxA = sumX / sumW, cyA = sumY / sumW, czA = sumZ / sumW;
                if (cxA < minX || cxA > maxX || cyA < minY || cyA > maxY || czA < minZ || czA > maxZ) continue;

                // Ensure the peak itself is truly unmodelled (>= minAtomClearance from modeled atoms)
                let nearModel = false;
                for (let a = 0; a < modelCoords.length; a += 3) {
                    const dx = peakGx - modelCoords[a];
                    const dy = peakGy - modelCoords[a + 1];
                    const dz = peakGz - modelCoords[a + 2];
                    if (dx * dx + dy * dy + dz * dz < minAtomClearSq) {
                        nearModel = true;
                        break;
                    }
                }
                if (nearModel) continue;

                const peakSigma = maxVal / rms;
                const volumeA3 = count * voxelVol;
                const integrated = sumW * voxelVol;
                rawBlobs.push({
                    xyz: { x: peakGx, y: peakGy, z: peakGz },
                    centroid: { x: cxA, y: cyA, z: czA },
                    peakSigma,
                    score: Math.abs(integrated),
                    volumeA3,
                    voxelCount: count
                });
            }
        }
    }

    rawBlobs.sort((a, b) => (b.peakSigma - a.peakSigma) || (b.volumeA3 - a.volumeA3));

    // De-duplicate peaks closer than 2.4 Å (keep strongest peak per pocket)
    const filtered = [];
    for (let i = 0; i < rawBlobs.length && filtered.length < maxBlobs; i++) {
        const b = rawBlobs[i];
        let dup = false;
        for (let j = 0; j < filtered.length; j++) {
            const f = filtered[j];
            const d = Math.hypot(b.xyz.x - f.xyz.x, b.xyz.y - f.xyz.y, b.xyz.z - f.xyz.z);
            if (d < 2.4) { dup = true; break; }
        }
        if (!dup) {
            const idx = filtered.length + 1;
            const sign = negate ? '-' : '+';
            filtered.push({
                ...b,
                index: idx - 1,
                label: `#${idx} ${sign}${b.peakSigma.toFixed(1)}σ · ${b.volumeA3.toFixed(1)} Å³`
            });
        }
    }
    return filtered;
}
