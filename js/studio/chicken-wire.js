/**
 * CarboxMol Crystallographic Electron Density Wireframe Engine (v0.8.8)
 *
 * Primary Mode ('mc' - default):
 * - Exact 3D Linear-Interpolated Marching Cubes Surface Wireframe rendered
 *   directly into 3Dmol.GLShape.linegeo (pure GPU GL_LINES):
 *   * Continuous floating-point linear interpolation along all 12 cube edges
 *     on raw measured e/A^3 values (zero binary voxel snapping, zero Laplacian blur).
 *   * Exact integer grid-slot vertex welding & O(1) per-vertex edge deduplication
 *     so every surface triangle edge is drawn strictly once on the curved 3D shell
 *     (zero internal XY/YZ/XZ checkerboard grid slicing clutter).
 *
 * Legacy Mode ('ortho'):
 * - 2D Marching Squares orthogonal contour slices (XY, YZ, XZ planes).
 */

const MC_EDGE_TABLE = new Int32Array([0x000, 0x109, 0x203, 0x30a, 0x406, 0x50f, 0x605, 0x70c, 0x80c, 0x905, 0xa0f, 0xb06, 0xc0a, 0xd03, 0xe09, 0xf00, 0x190, 0x099, 0x393, 0x29a, 0x596, 0x49f, 0x795, 0x69c, 0x99c, 0x895, 0xb9f, 0xa96, 0xd9a, 0xc93, 0xf99, 0xe90, 0x230, 0x339, 0x033, 0x13a, 0x636, 0x73f, 0x435, 0x53c, 0xa3c, 0xb35, 0x83f, 0x936, 0xe3a, 0xf33, 0xc39, 0xd30, 0x3a0, 0x2a9, 0x1a3, 0x0aa, 0x7a6, 0x6af, 0x5a5, 0x4ac, 0xbac, 0xaa5, 0x9af, 0x8a6, 0xfaa, 0xea3, 0xda9, 0xca0, 0x460, 0x569, 0x663, 0x76a, 0x066, 0x16f, 0x265, 0x36c, 0xc6c, 0xd65, 0xe6f, 0xf66, 0x86a, 0x963, 0xa69, 0xb60, 0x5f0, 0x4f9, 0x7f3, 0x6fa, 0x1f6, 0x0ff, 0x3f5, 0x2fc, 0xdfc, 0xcf5, 0xfff, 0xef6, 0x9fa, 0x8f3, 0xbf9, 0xaf0, 0x650, 0x759, 0x453, 0x55a, 0x256, 0x35f, 0x055, 0x15c, 0xe5c, 0xf55, 0xc5f, 0xd56, 0xa5a, 0xb53, 0x859, 0x950, 0x7c0, 0x6c9, 0x5c3, 0x4ca, 0x3c6, 0x2cf, 0x1c5, 0x0cc, 0xfcc, 0xec5, 0xdcf, 0xcc6, 0xbca, 0xac3, 0x9c9, 0x8c0, 0x8c0, 0x9c9, 0xac3, 0xbca, 0xcc6, 0xdcf, 0xec5, 0xfcc, 0x0cc, 0x1c5, 0x2cf, 0x3c6, 0x4ca, 0x5c3, 0x6c9, 0x7c0, 0x950, 0x859, 0xb53, 0xa5a, 0xd56, 0xc5f, 0xf55, 0xe5c, 0x15c, 0x055, 0x35f, 0x256, 0x55a, 0x453, 0x759, 0x650, 0xaf0, 0xbf9, 0x8f3, 0x9fa, 0xef6, 0xfff, 0xcf5, 0xdfc, 0x2fc, 0x3f5, 0x0ff, 0x1f6, 0x6fa, 0x7f3, 0x4f9, 0x5f0, 0xb60, 0xa69, 0x963, 0x86a, 0xf66, 0xe6f, 0xd65, 0xc6c, 0x36c, 0x265, 0x16f, 0x066, 0x76a, 0x663, 0x569, 0x460, 0xca0, 0xda9, 0xea3, 0xfaa, 0x8a6, 0x9af, 0xaa5, 0xbac, 0x4ac, 0x5a5, 0x6af, 0x7a6, 0x0aa, 0x1a3, 0x2a9, 0x3a0, 0xd30, 0xc39, 0xf33, 0xe3a, 0x936, 0x83f, 0xb35, 0xa3c, 0x53c, 0x435, 0x73f, 0x636, 0x13a, 0x033, 0x339, 0x230, 0xe90, 0xf99, 0xc93, 0xd9a, 0xa96, 0xb9f, 0x895, 0x99c, 0x69c, 0x795, 0x49f, 0x596, 0x29a, 0x393, 0x099, 0x190, 0xf00, 0xe09, 0xd03, 0xc0a, 0xb06, 0xa0f, 0x905, 0x80c, 0x70c, 0x605, 0x50f, 0x406, 0x30a, 0x203, 0x109, 0x000]);
const MC_TRI_STR = "|083|019|183981|12a|08312a|92a029|2832a8a98|3b2|0b28b0|19023b|1b219b98b|3a1ba3|0a108a8ba|3903b9ba9|98aa8b|478|430734|019847|419471731|12a847|34730412a|92a902847|2a9297273794|8473b2|b47b24204|90184723b|47b94b9b2921|3a13ba784|1ba14b1047b4|47890b9bab03|47b4b99ba|954|954083|054150|854835315|12a954|30812a495|52a542402|2a5325354348|95423b|0b208b495|05401523b|21525828b485|a3ba13954|4950818a18ba|54050b5bab03|54858aa8b|978579|930953573|078017157|153357|978957a12|a12950530573|802825857a52|2a5253357|7957893b2|95797292027b|23b018178157|b21b17715|958857a13a3b|5705097b010aba0|ba0b03a50807570|ba57b5|a65|0835a6|9015a6|1831985a6|165261|165126308|965906026|598582526328|23ba65|b08b20a65|01923b5a6|5a61929b298b|63b653513|08b0b50515b6|3b6036065059|65969bb98|5a6478|43047365a|1905a6847|a65197173794|612651478|125526304347|847905065026|739794329596269|3b2784a65|5a647242027b|01947823b5a6|9219b294b7b45a6|8473b53515b6|51b5b610b7b404b|059065036b63847|65969b4797b9|a4964a|4a649a083|a01a60640|83181686461a|149124264|308129249264|024426|832824426|a49a64b23|08228b49a4a6|3b201606461a|64161a48121b8b1|964936913b63|8b1810b61914641|3b6360064|648b68|7a678a89a|0730a709a67a|a671a7178180|a67a71173|126168189867|269291679093739|780706602|732672|23ba68a89867|20727b09767a9a7|1801781a767a23b|b21b17a61671|896867916b63136|091b67|7807063b0b60|7b6|76b|308b76|019b76|819831b76|a126b7|12a3086b7|2902a96b7|6b72a3a83a98|723627|708760620|276237019|162186198876|a76a17137|a7617a187108|03707a0a96a7|76a7a88a9|684b86|36b306046|86b846901|946963931b36|6846b82a1|12a30b06b046|4b846b0292a9|a93a32943b36463|823842462|042462|190234246438|194142246|8138618466a1|a10a06604|4634386a3039a93|a946a4|49576b|083495b76|50154076b|b76834354315|954a1276b|6b712a083495|76b54a42a402|348354325a52b76|723762549|954086062687|362376150540|628687218485158|954a16176137|16a176107870954|40a4a503a6a737a|76a7a854a48a|6956b9b89|36b063056095|0b805b01556b|6b3635531|12a95b9b8b56|0b306b09656912a|b85b56805a52025|6b36352a3a53|589528562382|956960062|158180568382628|156216|13616a386569896|a10a06950560|03856a|a56|b5a75b|b5ab75830|5b75ab190|a75ab7981831|b12b71751|08312717572b|9759279022b7|75272b592328982|25a235375|820852875a25|9015a35373a2|982921872a25752|135375|087071175|903935537|987597|5845a8ab8|5045b05abb30|01984a8aba45|ab4a45b34941314|2512852b8458|04b0b345b2b151b|0250592b5458b85|9452b3|25a352345384|5a2524420|3a235a385458019|5a2524192942|845853351|045105|845853905035|945|4b749b9ab|0834979b79ab|1ab1b414074b|3143481a474bab4|4b79b492b912|9749b791b2b1083|b74b42240|b74b42834324|29a279237749|9a7974a27870207|37a3a274a1a040a|1a2874|491417713|491417081871|403743|487|9a8ab8|30939bb9a|01a0a88ab|31ab3a|12b1b99b8|30939b1292b9|02b80b|32b|23828aa89|9a2092|23828a0181a8|1a2|138918|091|038|";

let _mcTriArrays = null;
function getMcTriArrays() {
    if (_mcTriArrays) return _mcTriArrays;
    const rows = MC_TRI_STR.split("|");
    _mcTriArrays = new Array(256);
    for (let i = 0; i < 256; i++) {
        const s = rows[i];
        if (!s) {
            _mcTriArrays[i] = null;
        } else {
            const arr = new Uint8Array(s.length);
            for (let k = 0; k < s.length; k++) arr[k] = parseInt(s[k], 16);
            _mcTriArrays[i] = arr;
        }
    }
    return _mcTriArrays;
}

const MC_CUBE_DX = [0, 1, 1, 0, 0, 1, 1, 0];
const MC_CUBE_DY = [0, 0, 1, 1, 0, 0, 1, 1];
const MC_CUBE_DZ = [0, 0, 0, 0, 1, 1, 1, 1];
const MC_EDGE_V0 = [0, 1, 2, 3, 4, 5, 6, 7, 0, 1, 2, 3];
const MC_EDGE_V1 = [1, 2, 3, 0, 5, 6, 7, 4, 4, 5, 6, 7];
// Canonical edge slot offsets (dx, dy, dz, axis: 0=+X, 1=+Y, 2=+Z) for exact vertex welding
const MC_EDGE_SX = [0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 1, 0];
const MC_EDGE_SY = [0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 1];
const MC_EDGE_SZ = [0, 0, 0, 0, 1, 1, 1, 1, 0, 0, 0, 0];
const MC_EDGE_AX = [0, 1, 0, 1, 0, 1, 0, 1, 2, 2, 2, 2];

// Exact 2D Marching Squares lookup table (bit0=v00, bit1=v10, bit2=v11, bit3=v01)
const MS_EDGES = [
    [], [3, 0], [0, 1], [3, 1], [1, 2], null, [0, 2], [3, 2],
    [2, 3], [2, 0], null, [2, 1], [1, 3], [1, 0], [0, 3], []
];

/**
 * Computes tight integer grid bounds [ix0..ix1, iy0..iy1, iz0..iz1] covering
 * either focal coordinates + seldist or the full volume grid.
 */
function computeGridBounds(volData, coords, seldist) {
    const nx = volData.size.x;
    const ny = volData.size.y;
    const nz = volData.size.z;

    if (!coords || !coords.length || !seldist || seldist <= 0) {
        return { ix0: 0, ix1: nx - 1, iy0: 0, iy1: ny - 1, iz0: 0, iz1: nz - 1 };
    }

    if (volData.matrix && !volData.inversematrix && typeof volData.getIndex === 'function') {
        try { volData.getIndex(0, 0, 0); } catch (_) {}
    }

    const inv = (volData.inversematrix && volData.inversematrix.elements) ? volData.inversematrix.elements : null;
    const ox = volData.origin ? Number(volData.origin.x || 0) : 0;
    const oy = volData.origin ? Number(volData.origin.y || 0) : 0;
    const oz = volData.origin ? Number(volData.origin.z || 0) : 0;
    const ux = volData.unit ? Number(volData.unit.x || 1) : 1;
    const uy = volData.unit ? Number(volData.unit.y || 1) : 1;
    const uz = volData.unit ? Number(volData.unit.z || 1) : 1;

    let rx, ry, rz;
    if (inv) {
        rx = Math.ceil(seldist * Math.hypot(inv[0], inv[4], inv[8])) + 1;
        ry = Math.ceil(seldist * Math.hypot(inv[1], inv[5], inv[9])) + 1;
        rz = Math.ceil(seldist * Math.hypot(inv[2], inv[6], inv[10])) + 1;
    } else {
        rx = Math.ceil(seldist / Math.max(Math.abs(ux), 1e-4)) + 1;
        ry = Math.ceil(seldist / Math.max(Math.abs(uy), 1e-4)) + 1;
        rz = Math.ceil(seldist / Math.max(Math.abs(uz), 1e-4)) + 1;
    }

    let ix0 = nx, ix1 = -1, iy0 = ny, iy1 = -1, iz0 = nz, iz1 = -1;
    for (let c = 0; c < coords.length; c++) {
        const p = coords[c];
        const px = Number(p.x), py = Number(p.y), pz = Number(p.z);
        if (!isFinite(px) || !isFinite(py) || !isFinite(pz)) continue;
        let gx, gy, gz;
        if (inv) {
            gx = inv[0] * px + inv[4] * py + inv[8] * pz + inv[12];
            gy = inv[1] * px + inv[5] * py + inv[9] * pz + inv[13];
            gz = inv[2] * px + inv[6] * py + inv[10] * pz + inv[14];
        } else {
            gx = (px - ox) / ux;
            gy = (py - oy) / uy;
            gz = (pz - oz) / uz;
        }
        const a0 = Math.floor(gx - rx), a1 = Math.ceil(gx + rx);
        const b0 = Math.floor(gy - ry), b1 = Math.ceil(gy + ry);
        const c0 = Math.floor(gz - rz), c1 = Math.ceil(gz + rz);
        if (a0 < ix0) ix0 = a0; if (a1 > ix1) ix1 = a1;
        if (b0 < iy0) iy0 = b0; if (b1 > iy1) iy1 = b1;
        if (c0 < iz0) iz0 = c0; if (c1 > iz1) iz1 = c1;
    }

    return {
        ix0: Math.max(0, ix0),
        ix1: Math.min(nx - 1, ix1),
        iy0: Math.max(0, iy0),
        iy1: Math.min(ny - 1, iy1),
        iz0: Math.max(0, iz0),
        iz1: Math.min(nz - 1, iz1)
    };
}

/**
 * Exact separable 3D Catmull-Rom 2x sub-grid interpolation on the local focal box.
 * Midpoint formula: p(0.5) = (-v[-1] + 9*v[0] + 9*v[1] - v[2]) / 16.
 * Original crystallographic grid values are preserved identically at even indices
 * (zero blurring, C1-smooth cubic curves at half-grid spacing).
 */
function buildRefinedSubVolume2x(srcData, srcNx, srcNy, srcNz, bounds, mMat) {
    const { ix0, ix1, iy0, iy1, iz0, iz1 } = bounds;
    const sx = ix1 - ix0 + 1;
    const sy = iy1 - iy0 + 1;
    const sz = iz1 - iz0 + 1;

    const rx = 2 * sx - 1;
    const ry = 2 * sy - 1;
    const rz = 2 * sz - 1;

    const srcYStride = srcNz;
    const srcXStride = srcNy * srcNz;

    // Pass 1: Refine along Z (sx x sy x rz)
    const tmpZ = new Float32Array(sx * sy * rz);
    for (let x = 0; x < sx; x++) {
        const gx = ix0 + x;
        const xBase = gx * srcXStride;
        const dstXBase = x * sy * rz;
        for (let y = 0; y < sy; y++) {
            const gy = iy0 + y;
            const xyBase = xBase + gy * srcYStride;
            const dstXY = dstXBase + y * rz;
            for (let z = 0; z < sz; z++) {
                const gz = iz0 + z;
                const v1 = srcData[xyBase + gz];
                tmpZ[dstXY + 2 * z] = v1;
                if (z < sz - 1) {
                    const v0 = srcData[xyBase + Math.max(0, gz - 1)];
                    const v2 = srcData[xyBase + gz + 1];
                    const v3 = srcData[xyBase + Math.min(srcNz - 1, gz + 2)];
                    tmpZ[dstXY + 2 * z + 1] = (-v0 + 9.0 * (v1 + v2) - v3) * 0.0625;
                }
            }
        }
    }

    // Pass 2: Refine along Y (sx x ry x rz)
    const tmpYZ = new Float32Array(sx * ry * rz);
    for (let x = 0; x < sx; x++) {
        const srcX = x * sy * rz;
        const dstX = x * ry * rz;
        for (let y = 0; y < sy; y++) {
            const srcRow = srcX + y * rz;
            const dstRow = dstX + (2 * y) * rz;
            tmpYZ.set(tmpZ.subarray(srcRow, srcRow + rz), dstRow);
            if (y < sy - 1) {
                const r0 = srcX + Math.max(0, y - 1) * rz;
                const r1 = srcRow;
                const r2 = srcX + (y + 1) * rz;
                const r3 = srcX + Math.min(sy - 1, y + 2) * rz;
                const dstMid = dstX + (2 * y + 1) * rz;
                for (let z = 0; z < rz; z++) {
                    tmpYZ[dstMid + z] = (-tmpZ[r0 + z] + 9.0 * (tmpZ[r1 + z] + tmpZ[r2 + z]) - tmpZ[r3 + z]) * 0.0625;
                }
            }
        }
    }

    // Pass 3: Refine along X (rx x ry x rz)
    const planeSize = ry * rz;
    const out = new Float32Array(rx * planeSize);
    for (let x = 0; x < sx; x++) {
        const s1 = x * planeSize;
        const dEven = (2 * x) * planeSize;
        out.set(tmpYZ.subarray(s1, s1 + planeSize), dEven);
        if (x < sx - 1) {
            const s0 = Math.max(0, x - 1) * planeSize;
            const s2 = (x + 1) * planeSize;
            const s3 = Math.min(sx - 1, x + 2) * planeSize;
            const dMid = (2 * x + 1) * planeSize;
            for (let p = 0; p < planeSize; p++) {
                out[dMid + p] = (-tmpYZ[s0 + p] + 9.0 * (tmpYZ[s1 + p] + tmpYZ[s2 + p]) - tmpYZ[s3 + p]) * 0.0625;
            }
        }
    }

    // Transform matrix for refined local coordinates (lx, ly, lz) -> Cartesian Angstroms:
    // gx = ix0 + 0.5 * lx, gy = iy0 + 0.5 * ly, gz = iz0 + 0.5 * lz
    const refinedMat = [
        mMat[0] * 0.5, mMat[1] * 0.5, mMat[2] * 0.5,
        mMat[4] * 0.5, mMat[5] * 0.5, mMat[6] * 0.5,
        mMat[8] * 0.5, mMat[9] * 0.5, mMat[10] * 0.5,
        mMat[0] * ix0 + mMat[4] * iy0 + mMat[8] * iz0 + mMat[12],
        mMat[1] * ix0 + mMat[5] * iy0 + mMat[9] * iz0 + mMat[13],
        mMat[2] * ix0 + mMat[6] * iy0 + mMat[10] * iz0 + mMat[14]
    ];

    return { data: out, nx: rx, ny: ry, nz: rz, mat: refinedMat };
}

/**
 * Builds a fast boolean voxel spatial mask on the active marching grid
 * (WITHOUT altering density values so zero artificial cutoff caps are ever created).
 */
function buildAtomInclusionMaskOnGrid(nx, ny, nz, mat12, invMat12, atoms, radiusA, bounds) {
    if (!atoms || !atoms.length || !radiusA || radiusA <= 0) return null;

    const total = nx * ny * nz;
    const mask = new Uint8Array(total);
    const yStride = nz;
    const xStride = ny * nz;
    const rSq = radiusA * radiusA;

    const m0 = mat12[0], m1 = mat12[1], m2 = mat12[2];
    const m4 = mat12[3], m5 = mat12[4], m6 = mat12[5];
    const m8 = mat12[6], m9 = mat12[7], m10 = mat12[8];
    const m12 = mat12[9], m13 = mat12[10], m14 = mat12[11];

    const i0 = invMat12[0], i1 = invMat12[1], i2 = invMat12[2];
    const i4 = invMat12[3], i5 = invMat12[4], i6 = invMat12[5];
    const i8 = invMat12[6], i9 = invMat12[7], i10 = invMat12[8];
    const i12 = invMat12[9], i13 = invMat12[10], i14 = invMat12[11];

    const rx = Math.ceil(radiusA * Math.hypot(i0, i4, i8));
    const ry = Math.ceil(radiusA * Math.hypot(i1, i5, i9));
    const rz = Math.ceil(radiusA * Math.hypot(i2, i6, i10));

    const { ix0: bx0, ix1: bx1, iy0: by0, iy1: by1, iz0: bz0, iz1: bz1 } = bounds;

    for (let a = 0; a < atoms.length; a++) {
        const at = atoms[a];
        const ax = Number(at.x), ay = Number(at.y), az = Number(at.z);
        if (!isFinite(ax) || !isFinite(ay) || !isFinite(az)) continue;
        const cgx = i0 * ax + i4 * ay + i8 * az + i12;
        const cgy = i1 * ax + i5 * ay + i9 * az + i13;
        const cgz = i2 * ax + i6 * ay + i10 * az + i14;

        const x0 = Math.max(bx0, Math.floor(cgx - rx));
        const x1 = Math.min(bx1, Math.ceil(cgx + rx));
        const y0 = Math.max(by0, Math.floor(cgy - ry));
        const y1 = Math.min(by1, Math.ceil(cgy + ry));
        const z0 = Math.max(bz0, Math.floor(cgz - rz));
        const z1 = Math.min(bz1, Math.ceil(cgz + rz));
        if (x0 > x1 || y0 > y1 || z0 > z1) continue;

        for (let ix = x0; ix <= x1; ix++) {
            const xOff = ix * xStride;
            const d0x = m0 * ix + m12 - ax;
            const d0y = m1 * ix + m13 - ay;
            const d0z = m2 * ix + m14 - az;
            for (let iy = y0; iy <= y1; iy++) {
                const xyOff = xOff + iy * yStride;
                const d1x = d0x + m4 * iy;
                const d1y = d0y + m5 * iy;
                const d1z = d0z + m6 * iy;
                for (let iz = z0; iz <= z1; iz++) {
                    const idx = xyOff + iz;
                    if (mask[idx]) continue;
                    const dx = d1x + m8 * iz;
                    const dy = d1y + m9 * iz;
                    const dz = d1z + m10 * iz;
                    if (dx * dx + dy * dy + dz * dz <= rSq) mask[idx] = 1;
                }
            }
        }
    }
    return mask;
}

/**
 * Inverts a 3x4 affine matrix stored as 12 column-major values
 * [m0,m1,m2, m4,m5,m6, m8,m9,m10, m12,m13,m14].
 */
function invertAffine12(m) {
    const a00 = m[0], a10 = m[1], a20 = m[2];
    const a01 = m[3], a11 = m[4], a21 = m[5];
    const a02 = m[6], a12 = m[7], a22 = m[8];
    const tx = m[9], ty = m[10], tz = m[11];

    const c00 = a11 * a22 - a12 * a21;
    const c01 = -(a10 * a22 - a12 * a20);
    const c02 = a10 * a21 - a11 * a20;
    const det = a00 * c00 + a01 * c01 + a02 * c02;
    if (Math.abs(det) < 1e-12) return null;
    const invD = 1.0 / det;

    const b00 = c00 * invD;
    const b10 = c01 * invD;
    const b20 = c02 * invD;
    const b01 = -(a01 * a22 - a02 * a21) * invD;
    const b11 = (a00 * a22 - a02 * a20) * invD;
    const b21 = -(a00 * a21 - a01 * a20) * invD;
    const b02 = (a01 * a12 - a02 * a11) * invD;
    const b12 = -(a00 * a12 - a02 * a10) * invD;
    const b22 = (a00 * a11 - a01 * a10) * invD;

    const itx = -(b00 * tx + b01 * ty + b02 * tz);
    const ity = -(b10 * tx + b11 * ty + b12 * tz);
    const itz = -(b20 * tx + b21 * ty + b22 * tz);
    return [b00, b10, b20, b01, b11, b21, b02, b12, b22, itx, ity, itz];
}

/**
 * Generates an orthogonal crystallographic chicken-wire GLShape directly
 * on raw (unblurred, un-zeroed) crystallographic VolumeData, with automatic 2x
 * Catmull-Rom tricubic sub-grid refinement for silky-smooth ~0.20 A contours.
 */
export function addChickenWireIsosurface(viewer, volData, opts = {}) {
    if (!viewer || !volData || !volData.data || !volData.size) {
        return { shape: null, segmentCount: 0 };
    }

    const srcNx = volData.size.x;
    const srcNy = volData.size.y;
    const srcNz = volData.size.z;
    const srcData = volData.data;
    if (srcNx < 2 || srcNy < 2 || srcNz < 2 || srcData.length < srcNx * srcNy * srcNz) {
        return { shape: null, segmentCount: 0 };
    }

    const isoval = Number(opts.isoval || 0);
    const isNegative = isoval < 0;
    const color = opts.color || '#568fff';
    const linewidth = Number(opts.linewidth || 1.25);

    const hexStr = String(color).replace('#', '');
    const hexInt = parseInt(hexStr.length === 3 ? hexStr.split('').map(c => c + c).join('') : hexStr, 16);
    const cr = isFinite(hexInt) ? ((hexInt >> 16) & 255) / 255.0 : 0.34;
    const cg = isFinite(hexInt) ? ((hexInt >> 8) & 255) / 255.0 : 0.56;
    const cb = isFinite(hexInt) ? (hexInt & 255) / 255.0 : 1.0;

    const coords = Array.isArray(opts.coords) && opts.coords.length ? opts.coords : null;
    const seldist = Number(opts.seldist || 0);
    const seldistSq = seldist > 0 ? seldist * seldist : 0;
    // 'box' = axis-aligned crystallographic map block (half-width = seldist), 'sphere' = radial carve
    const focalShape = opts.focalShape === 'box' ? 'box' : 'sphere';
    const maxSegments = Number(opts.maxSegments || 380000);

    const srcBounds = computeGridBounds(volData, coords, seldist);
    if (srcBounds.ix0 >= srcBounds.ix1 || srcBounds.iy0 >= srcBounds.iy1 || srcBounds.iz0 >= srcBounds.iz1) {
        return { shape: null, segmentCount: 0 };
    }

    const m = (volData.matrix && volData.matrix.elements) ? volData.matrix.elements : null;
    const baseMat16 = m ? m : [
        volData.unit ? Number(volData.unit.x || 1) : 1, 0, 0, 0,
        0, volData.unit ? Number(volData.unit.y || 1) : 1, 0, 0,
        0, 0, volData.unit ? Number(volData.unit.z || 1) : 1, 0,
        volData.origin ? Number(volData.origin.x || 0) : 0,
        volData.origin ? Number(volData.origin.y || 0) : 0,
        volData.origin ? Number(volData.origin.z || 0) : 0,
        1
    ];

    const hx = Math.hypot(baseMat16[0], baseMat16[1], baseMat16[2]);
    const hy = Math.hypot(baseMat16[4], baseMat16[5], baseMat16[6]);
    const hz = Math.hypot(baseMat16[8], baseMat16[9], baseMat16[10]);
    const maxStepA = Math.max(hx, hy, hz);
    const srcBoxCells = (srcBounds.ix1 - srcBounds.ix0 + 1) * (srcBounds.iy1 - srcBounds.iy0 + 1) * (srcBounds.iz1 - srcBounds.iz0 + 1);

    // Standard X-ray FFT / VolumeServer grids (~0.45–0.65 A) already match native crystallographic
    // mesh spacing: refine 2x only for coarse maps (>0.72 A, e.g. low-res or Cryo-EM) or explicit opt-in.
    const shouldRefine2x = (opts.refineSubgrid === true) ||
        (opts.refineSubgrid !== false && maxStepA > 0.72 && srcBoxCells <= 260000);

    let data, nx, ny, nz, mat12, bounds;
    if (shouldRefine2x) {
        const ref = buildRefinedSubVolume2x(srcData, srcNx, srcNy, srcNz, srcBounds, baseMat16);
        data = ref.data;
        nx = ref.nx;
        ny = ref.ny;
        nz = ref.nz;
        mat12 = ref.mat;
        bounds = { ix0: 0, ix1: nx - 1, iy0: 0, iy1: ny - 1, iz0: 0, iz1: nz - 1 };
    } else {
        data = srcData;
        nx = srcNx;
        ny = srcNy;
        nz = srcNz;
        mat12 = [
            baseMat16[0], baseMat16[1], baseMat16[2],
            baseMat16[4], baseMat16[5], baseMat16[6],
            baseMat16[8], baseMat16[9], baseMat16[10],
            baseMat16[12], baseMat16[13], baseMat16[14]
        ];
        bounds = srcBounds;
    }

    const invMat12 = (opts.carveAtoms && opts.carveAtoms.length && opts.carveRadius > 0)
        ? invertAffine12(mat12)
        : null;
    const atomMask = (invMat12 && opts.carveAtoms && opts.carveAtoms.length && opts.carveRadius > 0)
        ? buildAtomInclusionMaskOnGrid(nx, ny, nz, mat12, invMat12, opts.carveAtoms, opts.carveRadius, bounds)
        : null;

    const m0 = mat12[0], m1 = mat12[1], m2 = mat12[2];
    const m4 = mat12[3], m5 = mat12[4], m6 = mat12[5];
    const m8 = mat12[6], m9 = mat12[7], m10 = mat12[8];
    const m12 = mat12[9], m13 = mat12[10], m14 = mat12[11];

    const boxCells = (bounds.ix1 - bounds.ix0) * (bounds.iy1 - bounds.iy0) * (bounds.iz1 - bounds.iz0);
    const sliceStep = (!coords && !shouldRefine2x && boxCells > 650000) ? 2 : 1;
    const useMcSurface = opts.wireStyle !== 'ortho';

    const shape = viewer.addShape({
        color,
        linewidth,
        opacity: opts.opacity !== undefined ? opts.opacity : 0.86,
        clickable: false
    });
    const linegeo = shape.linegeo;
    const yStride = nz;
    const xStride = ny * nz;

    let segmentCount = 0;

    let cMinX = Infinity, cMaxX = -Infinity, cMinY = Infinity, cMaxY = -Infinity, cMinZ = Infinity, cMaxZ = -Infinity;
    const nCoords = coords ? coords.length : 0;
    const cxArr = nCoords ? new Float64Array(nCoords) : null;
    const cyArr = nCoords ? new Float64Array(nCoords) : null;
    const czArr = nCoords ? new Float64Array(nCoords) : null;
    if (nCoords) {
        for (let i = 0; i < nCoords; i++) {
            const x = Number(coords[i].x), y = Number(coords[i].y), z = Number(coords[i].z);
            cxArr[i] = x; cyArr[i] = y; czArr[i] = z;
            if (x < cMinX) cMinX = x; if (x > cMaxX) cMaxX = x;
            if (y < cMinY) cMinY = y; if (y > cMaxY) cMaxY = y;
            if (z < cMinZ) cMinZ = z; if (z > cMaxZ) cMaxZ = z;
        }
        cMinX -= seldist; cMaxX += seldist;
        cMinY -= seldist; cMaxY += seldist;
        cMinZ -= seldist; cMaxZ += seldist;
    }

    function insideFocalRegion(x, y, z) {
        if (!nCoords) return true;
        if (x < cMinX || x > cMaxX || y < cMinY || y > cMaxY || z < cMinZ || z > cMaxZ) return false;
        if (focalShape === 'box') {
            for (let i = 0; i < nCoords; i++) {
                if (Math.abs(x - cxArr[i]) <= seldist && Math.abs(y - cyArr[i]) <= seldist && Math.abs(z - czArr[i]) <= seldist) return true;
            }
            return false;
        }
        for (let i = 0; i < nCoords; i++) {
            const dx = x - cxArr[i], dy = y - cyArr[i], dz = z - czArr[i];
            if (dx * dx + dy * dy + dz * dz <= seldistSq) return true;
        }
        return false;
    }

    function pushWorldSegment(x1, y1, z1, x2, y2, z2) {
        if (segmentCount >= maxSegments) return;
        if (nCoords) {
            const mx = 0.5 * (x1 + x2), my = 0.5 * (y1 + y2), mz = 0.5 * (z1 + z2);
            if (!insideFocalRegion(mx, my, mz)) return;
        }
        const grp = linegeo.updateGeoGroup(2);
        const off = grp.vertices * 3;
        const va = grp.vertexArray;
        const ca = grp.colorArray;
        va[off] = x1; va[off + 1] = y1; va[off + 2] = z1;
        va[off + 3] = x2; va[off + 4] = y2; va[off + 5] = z2;
        if (ca) {
            ca[off] = cr; ca[off + 1] = cg; ca[off + 2] = cb;
            ca[off + 3] = cr; ca[off + 4] = cg; ca[off + 5] = cb;
        }
        grp.vertices += 2;
        segmentCount++;
    }

    function pushSegment(gx1, gy1, gz1, gx2, gy2, gz2) {
        const x1 = m0 * gx1 + m4 * gy1 + m8 * gz1 + m12;
        const y1 = m1 * gx1 + m5 * gy1 + m9 * gz1 + m13;
        const z1 = m2 * gx1 + m6 * gy1 + m10 * gz1 + m14;
        const x2 = m0 * gx2 + m4 * gy2 + m8 * gz2 + m12;
        const y2 = m1 * gx2 + m5 * gy2 + m9 * gz2 + m13;
        const z2 = m2 * gx2 + m6 * gy2 + m10 * gz2 + m14;
        pushWorldSegment(x1, y1, z1, x2, y2, z2);
    }

    function interp(va, vb) {
        const d = vb - va;
        if (Math.abs(d) < 1e-9) return 0.5;
        const t = (isoval - va) / d;
        return t < 0 ? 0 : (t > 1 ? 1 : t);
    }

    const { ix0, ix1, iy0, iy1, iz0, iz1 } = bounds;

    if (useMcSurface) {
        const mcTris = getMcTriArrays();
        const sx = ix1 - ix0 + 1;
        const sy = iy1 - iy0 + 1;
        const sz = iz1 - iz0 + 1;
        const totalSlotBytes = sx * sy * sz * 3;
        const step = sliceStep;

        // Flat integer grid-slot vertex index table (use Map fallback only if huge whole-cell grid)
        const useFlatSlots = step === 1 && totalSlotBytes <= 4500000;
        const slotTable = useFlatSlots ? new Int32Array(totalSlotBytes) : null;
        if (slotTable) slotTable.fill(-1);
        const slotMap = useFlatSlots ? null : new Map();

        let vCap = 4096;
        let vLen = 0;
        let vx = new Float32Array(vCap);
        let vy = new Float32Array(vCap);
        let vz = new Float32Array(vCap);
        let edgeHead = new Int32Array(vCap);
        edgeHead.fill(-1);

        let eCap = 8192;
        let eLen = 0;
        let edHi = new Int32Array(eCap);
        let edNext = new Int32Array(eCap);

        const growVerts = () => {
            const nc = vCap * 2;
            const nxA = new Float32Array(nc); nxA.set(vx); vx = nxA;
            const nyA = new Float32Array(nc); nyA.set(vy); vy = nyA;
            const nzA = new Float32Array(nc); nzA.set(vz); vz = nzA;
            const nh = new Int32Array(nc); nh.fill(-1); nh.set(edgeHead); edgeHead = nh;
            vCap = nc;
        };
        const growEdges = () => {
            const nc = eCap * 2;
            const nhi = new Int32Array(nc); nhi.set(edHi); edHi = nhi;
            const nnx = new Int32Array(nc); nnx.set(edNext); edNext = nnx;
            eCap = nc;
        };

        const emitUniqueEdge = (u, v) => {
            if (u === v || segmentCount >= maxSegments) return;
            const lo = u < v ? u : v;
            const hi = u < v ? v : u;
            for (let e = edgeHead[lo]; e !== -1; e = edNext[e]) {
                if (edHi[e] === hi) return;
            }
            if (eLen >= eCap) growEdges();
            const eid = eLen++;
            edHi[eid] = hi;
            edNext[eid] = edgeHead[lo];
            edgeHead[lo] = eid;
            pushWorldSegment(vx[lo], vy[lo], vz[lo], vx[hi], vy[hi], vz[hi]);
        };

        const cv = new Float64Array(8);
        const ev = new Int32Array(12);
        const cOffs = [
            0,
            step * xStride,
            step * (xStride + yStride),
            step * yStride,
            step,
            step * xStride + step,
            step * (xStride + yStride) + step,
            step * yStride + step
        ];

        for (let ix = ix0; ix + step <= ix1; ix += step) {
            const lx = ix - ix0;
            const xBase = ix * xStride;
            for (let iy = iy0; iy + step <= iy1; iy += step) {
                const ly = iy - iy0;
                const xyBase = xBase + iy * yStride;
                for (let iz = iz0; iz + step <= iz1; iz += step) {
                    const i0 = xyBase + iz;
                    if (atomMask && !(
                        atomMask[i0] || atomMask[i0 + cOffs[1]] || atomMask[i0 + cOffs[2]] || atomMask[i0 + cOffs[3]] ||
                        atomMask[i0 + cOffs[4]] || atomMask[i0 + cOffs[5]] || atomMask[i0 + cOffs[6]] || atomMask[i0 + cOffs[7]]
                    )) continue;

                    cv[0] = data[i0];
                    cv[1] = data[i0 + cOffs[1]];
                    cv[2] = data[i0 + cOffs[2]];
                    cv[3] = data[i0 + cOffs[3]];
                    cv[4] = data[i0 + cOffs[4]];
                    cv[5] = data[i0 + cOffs[5]];
                    cv[6] = data[i0 + cOffs[6]];
                    cv[7] = data[i0 + cOffs[7]];

                    let ci = 0;
                    if (isNegative) {
                        if (cv[0] <= isoval) ci |= 1;
                        if (cv[1] <= isoval) ci |= 2;
                        if (cv[2] <= isoval) ci |= 4;
                        if (cv[3] <= isoval) ci |= 8;
                        if (cv[4] <= isoval) ci |= 16;
                        if (cv[5] <= isoval) ci |= 32;
                        if (cv[6] <= isoval) ci |= 64;
                        if (cv[7] <= isoval) ci |= 128;
                    } else {
                        if (cv[0] >= isoval) ci |= 1;
                        if (cv[1] >= isoval) ci |= 2;
                        if (cv[2] >= isoval) ci |= 4;
                        if (cv[3] >= isoval) ci |= 8;
                        if (cv[4] >= isoval) ci |= 16;
                        if (cv[5] >= isoval) ci |= 32;
                        if (cv[6] >= isoval) ci |= 64;
                        if (cv[7] >= isoval) ci |= 128;
                    }

                    const tris = mcTris[ci];
                    if (!tris) continue;

                    if (nCoords) {
                        const gxC = ix + 0.5 * step, gyC = iy + 0.5 * step, gzC = iz + 0.5 * step;
                        const cx = m0 * gxC + m4 * gyC + m8 * gzC + m12;
                        const cy = m1 * gxC + m5 * gyC + m9 * gzC + m13;
                        const cz = m2 * gxC + m6 * gyC + m10 * gzC + m14;
                        const pad = 1.8 * step;
                        if (cx < cMinX - pad || cx > cMaxX + pad || cy < cMinY - pad || cy > cMaxY + pad || cz < cMinZ - pad || cz > cMaxZ + pad) continue;
                    }

                    const lz = iz - iz0;
                    const em = MC_EDGE_TABLE[ci];
                    for (let e = 0; e < 12; e++) {
                        if ((em & (1 << e)) === 0) continue;
                        const slot = (((lx + MC_EDGE_SX[e] * step) * sy + (ly + MC_EDGE_SY[e] * step)) * sz + (lz + MC_EDGE_SZ[e] * step)) * 3 + MC_EDGE_AX[e];
                        let vid = slotTable ? slotTable[slot] : slotMap.get(slot);
                        if (vid === undefined || vid === -1) {
                            const v0 = MC_EDGE_V0[e];
                            const v1 = MC_EDGE_V1[e];
                            const t = interp(cv[v0], cv[v1]);
                            const gx = ix + (MC_CUBE_DX[v0] + t * (MC_CUBE_DX[v1] - MC_CUBE_DX[v0])) * step;
                            const gy = iy + (MC_CUBE_DY[v0] + t * (MC_CUBE_DY[v1] - MC_CUBE_DY[v0])) * step;
                            const gz = iz + (MC_CUBE_DZ[v0] + t * (MC_CUBE_DZ[v1] - MC_CUBE_DZ[v0])) * step;
                            if (vLen >= vCap) growVerts();
                            vid = vLen++;
                            vx[vid] = m0 * gx + m4 * gy + m8 * gz + m12;
                            vy[vid] = m1 * gx + m5 * gy + m9 * gz + m13;
                            vz[vid] = m2 * gx + m6 * gy + m10 * gz + m14;
                            if (slotTable) slotTable[slot] = vid;
                            else slotMap.set(slot, vid);
                        }
                        ev[e] = vid;
                    }

                    for (let i = 0; i < tris.length; i += 3) {
                        const a = ev[tris[i]];
                        const b = ev[tris[i + 1]];
                        const c = ev[tris[i + 2]];
                        emitUniqueEdge(a, b);
                        emitUniqueEdge(b, c);
                        emitUniqueEdge(c, a);
                    }
                }
            }
        }
    } else {
        const ex = new Float64Array(4);
        const ey = new Float64Array(4);
        const ez = new Float64Array(4);

        function emitCell(v00, v10, v11, v01) {
            let code = 0;
            if (isNegative) {
                if (v00 <= isoval) code |= 1;
                if (v10 <= isoval) code |= 2;
                if (v11 <= isoval) code |= 4;
                if (v01 <= isoval) code |= 8;
            } else {
                if (v00 >= isoval) code |= 1;
                if (v10 >= isoval) code |= 2;
                if (v11 >= isoval) code |= 4;
                if (v01 >= isoval) code |= 8;
            }
            if (code === 0 || code === 15) return null;
            if (code === 5 || code === 10) {
                const center = 0.25 * (v00 + v10 + v11 + v01);
                const centerIn = isNegative ? (center <= isoval) : (center >= isoval);
                if (code === 5) return centerIn ? [3, 2, 0, 1] : [3, 0, 1, 2];
                return centerIn ? [0, 3, 2, 1] : [0, 1, 2, 3];
            }
            return MS_EDGES[code];
        }

        // Pass 1: XY slices (fixed iz)
        for (let iz = iz0; iz <= iz1; iz += sliceStep) {
            for (let ix = ix0; ix < ix1; ix++) {
                const xOff0 = ix * xStride + iz;
                const xOff1 = (ix + 1) * xStride + iz;
                for (let iy = iy0; iy < iy1; iy++) {
                    const i00 = xOff0 + iy * yStride;
                    const i10 = xOff1 + iy * yStride;
                    const i11 = xOff1 + (iy + 1) * yStride;
                    const i01 = xOff0 + (iy + 1) * yStride;
                    if (atomMask && !(atomMask[i00] || atomMask[i10] || atomMask[i11] || atomMask[i01])) continue;
                    const v00 = data[i00], v10 = data[i10], v11 = data[i11], v01 = data[i01];
                    const edges = emitCell(v00, v10, v11, v01);
                    if (!edges) continue;

                    ex[0] = ix + interp(v00, v10); ey[0] = iy;     ez[0] = iz;
                    ex[1] = ix + 1;                ey[1] = iy + interp(v10, v11); ez[1] = iz;
                    ex[2] = ix + interp(v01, v11); ey[2] = iy + 1; ez[2] = iz;
                    ex[3] = ix;                    ey[3] = iy + interp(v00, v01); ez[3] = iz;

                    for (let k = 0; k < edges.length; k += 2) {
                        const e1 = edges[k], e2 = edges[k + 1];
                        pushSegment(ex[e1], ey[e1], ez[e1], ex[e2], ey[e2], ez[e2]);
                    }
                }
            }
        }

        // Pass 2: YZ slices (fixed ix)
        for (let ix = ix0; ix <= ix1; ix += sliceStep) {
            const xOff = ix * xStride;
            for (let iy = iy0; iy < iy1; iy++) {
                const yOff0 = xOff + iy * yStride;
                const yOff1 = xOff + (iy + 1) * yStride;
                for (let iz = iz0; iz < iz1; iz++) {
                    const i00 = yOff0 + iz;
                    const i10 = yOff1 + iz;
                    const i11 = yOff1 + iz + 1;
                    const i01 = yOff0 + iz + 1;
                    if (atomMask && !(atomMask[i00] || atomMask[i10] || atomMask[i11] || atomMask[i01])) continue;
                    const v00 = data[i00], v10 = data[i10], v11 = data[i11], v01 = data[i01];
                    const edges = emitCell(v00, v10, v11, v01);
                    if (!edges) continue;

                    ex[0] = ix; ey[0] = iy + interp(v00, v10); ez[0] = iz;
                    ex[1] = ix; ey[1] = iy + 1;                ez[1] = iz + interp(v10, v11);
                    ex[2] = ix; ey[2] = iy + interp(v01, v11); ez[2] = iz + 1;
                    ex[3] = ix; ey[3] = iy;                    ez[3] = iz + interp(v00, v01);

                    for (let k = 0; k < edges.length; k += 2) {
                        const e1 = edges[k], e2 = edges[k + 1];
                        pushSegment(ex[e1], ey[e1], ez[e1], ex[e2], ey[e2], ez[e2]);
                    }
                }
            }
        }

        // Pass 3: XZ slices (fixed iy)
        for (let iy = iy0; iy <= iy1; iy += sliceStep) {
            const yOff = iy * yStride;
            for (let ix = ix0; ix < ix1; ix++) {
                const xyOff0 = ix * xStride + yOff;
                const xyOff1 = (ix + 1) * xStride + yOff;
                for (let iz = iz0; iz < iz1; iz++) {
                    const i00 = xyOff0 + iz;
                    const i10 = xyOff1 + iz;
                    const i11 = xyOff1 + iz + 1;
                    const i01 = xyOff0 + iz + 1;
                    if (atomMask && !(atomMask[i00] || atomMask[i10] || atomMask[i11] || atomMask[i01])) continue;
                    const v00 = data[i00], v10 = data[i10], v11 = data[i11], v01 = data[i01];
                    const edges = emitCell(v00, v10, v11, v01);
                    if (!edges) continue;

                    ex[0] = ix + interp(v00, v10); ey[0] = iy; ez[0] = iz;
                    ex[1] = ix + 1;                ey[1] = iy; ez[1] = iz + interp(v10, v11);
                    ex[2] = ix + interp(v01, v11); ey[2] = iy; ez[2] = iz + 1;
                    ex[3] = ix;                    ey[3] = iy; ez[3] = iz + interp(v00, v01);

                    for (let k = 0; k < edges.length; k += 2) {
                        const e1 = edges[k], e2 = edges[k + 1];
                        pushSegment(ex[e1], ey[e1], ez[e1], ex[e2], ey[e2], ez[e2]);
                    }
                }
            }
        }
    }

    if (segmentCount === 0) {
        try { viewer.removeShape(shape); } catch (_) {}
        return { shape: null, segmentCount: 0 };
    }

    linegeo.initTypedArrays();
    return { shape, segmentCount, refined2x: shouldRefine2x };
}
