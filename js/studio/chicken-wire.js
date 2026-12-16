/**
 * CarboxMol Crystallographic Orthogonal "Chicken-Wire" Iso-Line Engine (v0.8.0)
 *
 * Renders authentic Coot / UglyMol / GemmiMol-style 2D Marching Squares contour
 * slices along the 3 crystallographic grid planes (XY, YZ, XZ) directly into
 * 3Dmol.GLShape.linegeo (pure GPU GL_LINES — zero diagonal triangulation clutter,
 * zero artificial smoothing blur, zero hard zero-padding cap artifacts).
 */

// Exact 2D Marching Squares lookup table (bit0=v00, bit1=v10, bit2=v11, bit3=v01)
// Edges: 0 = (00)-(10), 1 = (10)-(11), 2 = (11)-(01), 3 = (01)-(00)
const MS_EDGES = [
    [],           // 0: 0000
    [3, 0],       // 1: 0001
    [0, 1],       // 2: 0010
    [3, 1],       // 3: 0011
    [1, 2],       // 4: 0100
    null,         // 5: 0101 (saddle — resolved via bilinear center)
    [0, 2],       // 6: 0110
    [3, 2],       // 7: 0111
    [2, 3],       // 8: 1000
    [2, 0],       // 9: 1001
    null,         // 10: 1010 (saddle — resolved via bilinear center)
    [2, 1],       // 11: 1011
    [1, 3],       // 12: 1100
    [1, 0],       // 13: 1101
    [0, 3],       // 14: 1110
    []            // 15: 1111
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

    // Ensure 3Dmol's inverse matrix is initialized for oblique lattices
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
 * Builds a fast boolean voxel spatial mask (strictly WITHOUT altering voxel density values!)
 * so contours terminate cleanly at the atom-carve / focal boundary with zero artificial cap walls.
 */
function buildAtomInclusionMask(volData, atoms, radiusA, bounds) {
    if (!atoms || !atoms.length || !radiusA || radiusA <= 0) return null;

    const nx = volData.size.x, ny = volData.size.y, nz = volData.size.z;
    const total = nx * ny * nz;
    const mask = new Uint8Array(total);
    const yStride = nz;
    const xStride = ny * nz;

    if (volData.matrix && !volData.inversematrix && typeof volData.getIndex === 'function') {
        try { volData.getIndex(0, 0, 0); } catch (_) {}
    }

    const m = (volData.matrix && volData.matrix.elements) ? volData.matrix.elements : null;
    const inv = (volData.inversematrix && volData.inversematrix.elements) ? volData.inversematrix.elements : null;
    const ox = volData.origin ? Number(volData.origin.x || 0) : 0;
    const oy = volData.origin ? Number(volData.origin.y || 0) : 0;
    const oz = volData.origin ? Number(volData.origin.z || 0) : 0;
    const ux = volData.unit ? Number(volData.unit.x || 1) : 1;
    const uy = volData.unit ? Number(volData.unit.y || 1) : 1;
    const uz = volData.unit ? Number(volData.unit.z || 1) : 1;

    const rSq = radiusA * radiusA;
    let rx, ry, rz;
    if (inv) {
        rx = Math.ceil(radiusA * Math.hypot(inv[0], inv[4], inv[8]));
        ry = Math.ceil(radiusA * Math.hypot(inv[1], inv[5], inv[9]));
        rz = Math.ceil(radiusA * Math.hypot(inv[2], inv[6], inv[10]));
    } else {
        rx = Math.ceil(radiusA / Math.max(Math.abs(ux), 1e-4));
        ry = Math.ceil(radiusA / Math.max(Math.abs(uy), 1e-4));
        rz = Math.ceil(radiusA / Math.max(Math.abs(uz), 1e-4));
    }

    const { ix0: bx0, ix1: bx1, iy0: by0, iy1: by1, iz0: bz0, iz1: bz1 } = bounds;

    if (m && inv) {
        const m0 = m[0], m1 = m[1], m2 = m[2];
        const m4 = m[4], m5 = m[5], m6 = m[6];
        const m8 = m[8], m9 = m[9], m10 = m[10];
        const m12 = m[12], m13 = m[13], m14 = m[14];
        const i0 = inv[0], i1 = inv[1], i2 = inv[2];
        const i4 = inv[4], i5 = inv[5], i6 = inv[6];
        const i8 = inv[8], i9 = inv[9], i10 = inv[10];
        const i12 = inv[12], i13 = inv[13], i14 = inv[14];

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
    } else {
        for (let a = 0; a < atoms.length; a++) {
            const at = atoms[a];
            const ax = Number(at.x), ay = Number(at.y), az = Number(at.z);
            if (!isFinite(ax) || !isFinite(ay) || !isFinite(az)) continue;
            const cgx = (ax - ox) / ux;
            const cgy = (ay - oy) / uy;
            const cgz = (az - oz) / uz;
            const x0 = Math.max(bx0, Math.floor(cgx - rx));
            const x1 = Math.min(bx1, Math.ceil(cgx + rx));
            const y0 = Math.max(by0, Math.floor(cgy - ry));
            const y1 = Math.min(by1, Math.ceil(cgy + ry));
            const z0 = Math.max(bz0, Math.floor(cgz - rz));
            const z1 = Math.min(bz1, Math.ceil(cgz + rz));
            if (x0 > x1 || y0 > y1 || z0 > z1) continue;

            for (let ix = x0; ix <= x1; ix++) {
                const dx = ox + ix * ux - ax;
                const dx2 = dx * dx;
                if (dx2 > rSq) continue;
                const xOff = ix * xStride;
                for (let iy = y0; iy <= y1; iy++) {
                    const dy = oy + iy * uy - ay;
                    const dxy2 = dx2 + dy * dy;
                    if (dxy2 > rSq) continue;
                    const xyOff = xOff + iy * yStride;
                    for (let iz = z0; iz <= z1; iz++) {
                        const idx = xyOff + iz;
                        if (mask[idx]) continue;
                        const dz = oz + iz * uz - az;
                        if (dxy2 + dz * dz <= rSq) mask[idx] = 1;
                    }
                }
            }
        }
    }
    return mask;
}

/**
 * Generates an authentic Coot / GemmiMol orthogonal chicken-wire GLShape directly
 * on raw (unblurred, un-zeroed) crystallographic VolumeData.
 *
 * @param {object} viewer - $3Dmol.GLViewer instance
 * @param {object} volData - $3Dmol.VolumeData instance
 * @param {object} opts - { isoval, color, linewidth, opacity, coords, seldist, carveAtoms, carveRadius, maxSegments }
 * @returns {{ shape: object|null, segmentCount: number }}
 */
export function addChickenWireIsosurface(viewer, volData, opts = {}) {
    if (!viewer || !volData || !volData.data || !volData.size) {
        return { shape: null, segmentCount: 0 };
    }

    const nx = volData.size.x;
    const ny = volData.size.y;
    const nz = volData.size.z;
    const data = volData.data;
    if (nx < 2 || ny < 2 || nz < 2 || data.length < nx * ny * nz) {
        return { shape: null, segmentCount: 0 };
    }

    const isoval = Number(opts.isoval || 0);
    const isNegative = isoval < 0;
    const color = opts.color || '#4f83ff';
    const linewidth = Number(opts.linewidth || 1.35);
    // Parse hex color (#rrggbb) into normalized [0..1] RGB for 3Dmol basic line shader colorArray
    const hexStr = String(color).replace('#', '');
    const hexInt = parseInt(hexStr.length === 3 ? hexStr.split('').map(c => c + c).join('') : hexStr, 16);
    const cr = isFinite(hexInt) ? ((hexInt >> 16) & 255) / 255.0 : 0.31;
    const cg = isFinite(hexInt) ? ((hexInt >> 8) & 255) / 255.0 : 0.51;
    const cb = isFinite(hexInt) ? (hexInt & 255) / 255.0 : 1.0;
    const coords = Array.isArray(opts.coords) && opts.coords.length ? opts.coords : null;
    const seldist = Number(opts.seldist || 0);
    const seldistSq = seldist > 0 ? seldist * seldist : 0;
    const maxSegments = Number(opts.maxSegments || 160000);

    const bounds = computeGridBounds(volData, coords, seldist);
    if (bounds.ix0 >= bounds.ix1 || bounds.iy0 >= bounds.iy1 || bounds.iz0 >= bounds.iz1) {
        return { shape: null, segmentCount: 0 };
    }

    const atomMask = (opts.carveAtoms && opts.carveAtoms.length && opts.carveRadius > 0)
        ? buildAtomInclusionMask(volData, opts.carveAtoms, opts.carveRadius, bounds)
        : null;

    // Matrix mapping fractional/grid (gx, gy, gz) -> Cartesian Angstroms (x, y, z)
    const m = (volData.matrix && volData.matrix.elements) ? volData.matrix.elements : null;
    const m0 = m ? m[0] : (volData.unit ? Number(volData.unit.x || 1) : 1);
    const m1 = m ? m[1] : 0;
    const m2 = m ? m[2] : 0;
    const m4 = m ? m[4] : 0;
    const m5 = m ? m[5] : (volData.unit ? Number(volData.unit.y || 1) : 1);
    const m6 = m ? m[6] : 0;
    const m8 = m ? m[8] : 0;
    const m9 = m ? m[9] : 0;
    const m10 = m ? m[10] : (volData.unit ? Number(volData.unit.z || 1) : 1);
    const m12 = m ? m[12] : (volData.origin ? Number(volData.origin.x || 0) : 0);
    const m13 = m ? m[13] : (volData.origin ? Number(volData.origin.y || 0) : 0);
    const m14 = m ? m[14] : (volData.origin ? Number(volData.origin.z || 0) : 0);

    // Optional stride if full-protein grid is very dense (keeps 60 FPS on giant complexes)
    const boxCells = (bounds.ix1 - bounds.ix0) * (bounds.iy1 - bounds.iy0) * (bounds.iz1 - bounds.iz0);
    const sliceStep = (!coords && boxCells > 650000) ? 2 : 1;

    const shape = viewer.addShape({
        color,
        linewidth,
        opacity: opts.opacity !== undefined ? opts.opacity : 0.92,
        clickable: false
    });
    const linegeo = shape.linegeo;
    const yStride = nz;
    const xStride = ny * nz;

    let segmentCount = 0;

    // Reusable 4-edge endpoint coordinates (grid space)
    const ex = new Float64Array(4);
    const ey = new Float64Array(4);
    const ez = new Float64Array(4);

    // Fast bounding-box pre-check for focal sphere inclusion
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
        for (let i = 0; i < nCoords; i++) {
            const dx = x - cxArr[i], dy = y - cyArr[i], dz = z - czArr[i];
            if (dx * dx + dy * dy + dz * dz <= seldistSq) return true;
        }
        return false;
    }

    function pushSegment(gx1, gy1, gz1, gx2, gy2, gz2) {
        if (segmentCount >= maxSegments) return;
        const x1 = m0 * gx1 + m4 * gy1 + m8 * gz1 + m12;
        const y1 = m1 * gx1 + m5 * gy1 + m9 * gz1 + m13;
        const z1 = m2 * gx1 + m6 * gy1 + m10 * gz1 + m14;
        const x2 = m0 * gx2 + m4 * gy2 + m8 * gz2 + m12;
        const y2 = m1 * gx2 + m5 * gy2 + m9 * gz2 + m13;
        const z2 = m2 * gx2 + m6 * gy2 + m10 * gz2 + m14;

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

    function interp(va, vb) {
        const d = vb - va;
        if (Math.abs(d) < 1e-9) return 0.5;
        const t = (isoval - va) / d;
        return t < 0 ? 0 : (t > 1 ? 1 : t);
    }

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

    const { ix0, ix1, iy0, iy1, iz0, iz1 } = bounds;

    // ─── Pass 1: XY slices (fixed iz) ───────────────────────────────────────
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

    // ─── Pass 2: YZ slices (fixed ix) ───────────────────────────────────────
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

    // ─── Pass 3: XZ slices (fixed iy) ───────────────────────────────────────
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

    if (segmentCount === 0) {
        try { viewer.removeShape(shape); } catch (_) {}
        return { shape: null, segmentCount: 0 };
    }

    // Finalize GPU buffers for GL_LINES drawArrays
    linegeo.initTypedArrays();
    return { shape, segmentCount };
}
