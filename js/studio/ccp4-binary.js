/**
 * Pure Binary CCP4 / MRC2014 Electron Density & Crystallographic Math Engine
 */

export async function decompressGzipIfNeeded(buf) {
    if (!buf || buf.byteLength < 18) return buf;
    const u8 = new Uint8Array(buf, 0, 2);
    if (u8[0] === 0x1f && u8[1] === 0x8b) {
        if (typeof DecompressionStream !== 'undefined') {
            try {
                const ds = new DecompressionStream('gzip');
                const decompressedStream = new Response(buf).body.pipeThrough(ds);
                return await new Response(decompressedStream).arrayBuffer();
            } catch (e) {
                console.warn('[Density Engine] DecompressionStream error:', e);
            }
        }
    }
    return buf;
}

export function ensureMode2MapBuffer(buffer, onCellExtracted = null) {
    if (!buffer || buffer.byteLength < 1024) return buffer;
    try {
        const iview = new Int32Array(buffer, 0, 256);
        const fview = new Float32Array(buffer, 0, 256);

        // Extract unit cell params from standard CCP4 header (floats 10-15) if callback provided
        if (typeof onCellExtracted === 'function' && fview[10] > 5.0 && fview[11] > 5.0 && fview[12] > 5.0) {
            onCellExtracted({
                a: Number(fview[10]),
                b: Number(fview[11]),
                c: Number(fview[12]),
                alpha: Number(fview[13] || 90.0),
                beta: Number(fview[14] || 90.0),
                gamma: Number(fview[15] || 90.0),
                spaceGroup: iview[22] ? `SG #${iview[22]}` : 'P 1'
            });
        }

        // Sanitize origin coordinates (floats 49, 50, 51) so 3Dmol never computes NaN matrices
        if (isNaN(fview[49]) || Math.abs(fview[49]) > 1e7) fview[49] = 0.0;
        if (isNaN(fview[50]) || Math.abs(fview[50]) > 1e7) fview[50] = 0.0;
        if (isNaN(fview[51]) || Math.abs(fview[51]) > 1e7) fview[51] = 0.0;

        const mode = iview[3];
        const nsymbt = iview[23];
        const rawHeaderSize = 1024 + nsymbt;
        const alignedHeaderSize = Math.ceil(rawHeaderSize / 4) * 4;

        if (mode === 2) {
            const nc = iview[0], nr = iview[1], ns = iview[2];
            const expectedVoxels = (nc > 0 && nr > 0 && ns > 0) ? (nc * nr * ns) : 0;
            const exactByteLen = expectedVoxels > 0
                ? alignedHeaderSize + expectedVoxels * 4
                : Math.floor(buffer.byteLength / 4) * 4;
            if (alignedHeaderSize === rawHeaderSize && (buffer.byteLength - rawHeaderSize) % 4 === 0 && (expectedVoxels === 0 || buffer.byteLength >= exactByteLen)) {
                return buffer;
            }
            const copyBytes = Math.min(buffer.byteLength - rawHeaderSize, Math.max(0, exactByteLen - alignedHeaderSize));
            const outByteLen = alignedHeaderSize + Math.floor(copyBytes / 4) * 4;
            const newBuffer = new ArrayBuffer(outByteLen);
            new Uint8Array(newBuffer, 0, rawHeaderSize).set(new Uint8Array(buffer, 0, rawHeaderSize));
            new Uint8Array(newBuffer, alignedHeaderSize, outByteLen - alignedHeaderSize).set(
                new Uint8Array(buffer, rawHeaderSize, outByteLen - alignedHeaderSize)
            );
            const newIview = new Int32Array(newBuffer, 0, 64);
            newIview[23] = alignedHeaderSize - 1024;
            return newBuffer;
        }
        if (mode === 0 || mode === 1) {
            const nc = iview[0];
            const nr = iview[1];
            const ns = iview[2];
            const totalVoxels = nc * nr * ns;

            const bytesPerVoxel = mode === 0 ? 1 : 2;
            if (buffer.byteLength < rawHeaderSize + totalVoxels * bytesPerVoxel) {
                console.warn(`[Density Engine] Buffer too small for Mode ${mode} voxels`);
                return buffer;
            }

            const dmin = fview[19];
            const dmax = fview[20];
            const scale = (dmax - dmin) / (mode === 0 ? 255.0 : 65535.0);

            const newByteLength = alignedHeaderSize + totalVoxels * 4;
            const newBuffer = new ArrayBuffer(newByteLength);

            // Copy original header bytes
            new Uint8Array(newBuffer, 0, 1024).set(new Uint8Array(buffer, 0, 1024));
            if (nsymbt > 0) {
                new Uint8Array(newBuffer, 1024, nsymbt).set(new Uint8Array(buffer, 1024, nsymbt));
            }

            // Update MODE in new header to 2 (float32) and update nsymbt for 4-byte Float32 offset
            const newIview = new Int32Array(newBuffer, 0, 64);
            newIview[3] = 2;
            newIview[23] = alignedHeaderSize - 1024;

            // Expand into float32 array at aligned 4-byte boundary with exact linear crystallographic scaling
            const newFloatData = new Float32Array(newBuffer, alignedHeaderSize, totalVoxels);
            if (mode === 0) {
                const rawBytes = new Int8Array(buffer, rawHeaderSize, totalVoxels);
                for (let i = 0; i < totalVoxels; i++) {
                    newFloatData[i] = dmin + (rawBytes[i] + 128.0) * scale;
                }
            } else {
                const rawShorts = new Int16Array(buffer, rawHeaderSize, totalVoxels);
                for (let i = 0; i < totalVoxels; i++) {
                    newFloatData[i] = dmin + (rawShorts[i] + 32768.0) * scale;
                }
            }

            return newBuffer;
        }
        return buffer;
    } catch (e) {
        console.warn('[Density Engine] Error converting map buffer to Mode 2:', e);
        return buffer;
    }
}

export function boxCcp4BufferToProtein(rawBuf, padA = 6.0, viewer = null, currentModelData = null) {
    if (!rawBuf || rawBuf.byteLength < 1024) return rawBuf;

    try {
        let targetAtoms = viewer ? (viewer.selectedAtoms({}) || []) : [];
        if ((!targetAtoms || !targetAtoms.length) && typeof currentModelData === 'string') {
            const parsed = [];
            const lines = currentModelData.split('\n');
            const isCif = currentModelData.includes('data_') || currentModelData.includes('_atom_site');
            for (let i = 0; i < lines.length; i++) {
                const line = lines[i];
                if (line.startsWith('ATOM') || line.startsWith('HETATM')) {
                    if (isCif) {
                        const parts = line.trim().split(/\s+/);
                        for (let c = 8; c < Math.min(parts.length - 2, 16); c++) {
                            const px = parseFloat(parts[c]);
                            const py = parseFloat(parts[c + 1]);
                            const pz = parseFloat(parts[c + 2]);
                            if (!isNaN(px) && !isNaN(py) && !isNaN(pz) && Math.abs(px) < 1000 && Math.abs(py) < 1000 && Math.abs(pz) < 1000) {
                                parsed.push({ x: px, y: py, z: pz });
                                break;
                            }
                        }
                    } else {
                        const x = parseFloat(line.substring(30, 38));
                        const y = parseFloat(line.substring(38, 46));
                        const z = parseFloat(line.substring(46, 54));
                        if (!isNaN(x) && !isNaN(y) && !isNaN(z)) {
                            parsed.push({ x, y, z });
                        }
                    }
                }
            }
            if (parsed.length > 0) targetAtoms = parsed;
        }

        if (!targetAtoms || !targetAtoms.length) return rawBuf;

        const ints = new Int32Array(rawBuf, 0, 56);
        const floats = new Float32Array(rawBuf, 0, 56);

        const origNC = ints[0], origNR = ints[1], origNS = ints[2];
        const origStartC = ints[4], origStartR = ints[5], origStartS = ints[6];
        const MX = ints[7], MY = ints[8], MZ = ints[9];
        const a = floats[10], b = floats[11], c = floats[12];
        const alpha = floats[13] || 90.0, beta = floats[14] || 90.0, gamma = floats[15] || 90.0;
        const mapC = ints[16] || 1, mapR = ints[17] || 2, mapS = ints[18] || 3;

        // Preserve Cryo-EM / MRC2014 volumes that use explicit Cartesian origin offsets
        if (Math.abs(floats[49]) > 1e-3 || Math.abs(floats[50]) > 1e-3 || Math.abs(floats[51]) > 1e-3) {
            return rawBuf;
        }

        if (origNC <= 0 || origNR <= 0 || origNS <= 0 || a <= 1.0 || b <= 1.0 || c <= 1.0) {
            return rawBuf;
        }

        // Map CCP4 (Columns, Rows, Sections) axes to crystallographic (a=1, b=2, c=3) axes
        const axesCRS = [mapC, mapR, mapS];
        const idxU = axesCRS.indexOf(1);
        const idxV = axesCRS.indexOf(2);
        const idxW = axesCRS.indexOf(3);
        if (idxU < 0 || idxV < 0 || idxW < 0) {
            return rawBuf;
        }

        const dimsCRS = [origNC, origNR, origNS];
        const startsCRS = [origStartC, origStartR, origStartS];
        const stridesCRS = [1, origNC, origNC * origNR];

        const sizeU = dimsCRS[idxU], sizeV = dimsCRS[idxV], sizeW = dimsCRS[idxW];
        const origStartU = startsCRS[idxU], origStartV = startsCRS[idxV], origStartW = startsCRS[idxW];
        const strideU = stridesCRS[idxU], strideV = stridesCRS[idxV], strideW = stridesCRS[idxW];

        const gridMX = (MX > 0) ? MX : sizeU;
        const gridMY = (MY > 0) ? MY : sizeV;
        const gridMZ = (MZ > 0) ? MZ : sizeW;

        const isPeriodicU = (gridMX > 0 && sizeU >= gridMX);
        const isPeriodicV = (gridMY > 0 && sizeV >= gridMY);
        const isPeriodicW = (gridMZ > 0 && sizeW >= gridMZ);

        const toRad = Math.PI / 180.0;
        const ar = alpha * toRad, br = beta * toRad, gr = gamma * toRad;
        const ax = a;
        const bx = b * Math.cos(gr), by = b * Math.sin(gr);
        const cx = c * Math.cos(br);
        const cy = c * (Math.cos(ar) - Math.cos(br) * Math.cos(gr)) / Math.sin(gr);
        const cz = Math.sqrt(Math.max(1e-4, c * c - cx * cx - cy * cy));

        function deortho(x, y, z) {
            const w = z / (cz || 1.0);
            const v = (y - w * cy) / (by || 1.0);
            const u = (x - v * bx - w * cx) / (ax || 1.0);
            return { u, v, w };
        }

        let minU = Infinity, maxU = -Infinity;
        let minV = Infinity, maxV = -Infinity;
        let minW = Infinity, maxW = -Infinity;

        const step = targetAtoms.length > 2500 ? Math.ceil(targetAtoms.length / 2500) : 1;
        for (let i = 0; i < targetAtoms.length; i += step) {
            const at = targetAtoms[i];
            if (typeof at.x === 'number' && !isNaN(at.x)) {
                const frac = deortho(at.x, at.y, at.z);
                if (frac.u < minU) minU = frac.u;
                if (frac.u > maxU) maxU = frac.u;
                if (frac.v < minV) minV = frac.v;
                if (frac.v > maxV) maxV = frac.v;
                if (frac.w < minW) minW = frac.w;
                if (frac.w > maxW) maxW = frac.w;
            }
        }

        if (!isFinite(minU)) return rawBuf;

        const curMinU = origStartU / (gridMX || 1);
        const curMaxU = (origStartU + sizeU) / (gridMX || 1);
        const curMinV = origStartV / (gridMY || 1);
        const curMaxV = (origStartV + sizeV) / (gridMY || 1);
        const curMinW = origStartW / (gridMZ || 1);
        const curMaxW = (origStartW + sizeW) / (gridMZ || 1);

        const isAlreadyInside = (
            minU >= curMinU + 0.01 && maxU <= curMaxU - 0.01 &&
            minV >= curMinV + 0.01 && maxV <= curMaxV - 0.01 &&
            minW >= curMinW + 0.01 && maxW <= curMaxW - 0.01
        );

        // If already strictly inside a non-periodic or canonical map, preserve native buffer directly
        if (isAlreadyInside || (!isPeriodicU && !isPeriodicV && !isPeriodicW)) {
            return rawBuf;
        }

        const padU = padA / a;
        const padV = padA / b;
        const padW = padA / c;

        minU -= padU; maxU += padU;
        minV -= padV; maxV += padV;
        minW -= padW; maxW += padW;

        const startU = Math.floor(minU * gridMX);
        const endU = Math.ceil(maxU * gridMX);
        const newNX = endU - startU;

        const startV = Math.floor(minV * gridMY);
        const endV = Math.ceil(maxV * gridMY);
        const newNY = endV - startV;

        const startW = Math.floor(minW * gridMZ);
        const endW = Math.ceil(maxW * gridMZ);
        const newNZ = endW - startW;

        const totalVoxels = newNX * newNY * newNZ;
        if (totalVoxels <= 0 || totalVoxels > 16000000) {
            console.warn('[Density Engine] Target boxed map dimensions out of range:', newNX, newNY, newNZ);
            return rawBuf;
        }

        const newByteLength = 1024 + totalVoxels * 4;
        const newBuf = new ArrayBuffer(newByteLength);

        // Copy original header bytes
        new Uint8Array(newBuf, 0, 1024).set(new Uint8Array(rawBuf, 0, 1024));

        const newInts = new Int32Array(newBuf, 0, 56);
        const newFloats = new Float32Array(newBuf, 0, 56);

        newInts[0] = newNX;
        newInts[1] = newNY;
        newInts[2] = newNZ;
        newInts[3] = 2; // Mode 2 (Float32)
        newInts[4] = startU;
        newInts[5] = startV;
        newInts[6] = startW;
        newInts[7] = gridMX;
        newInts[8] = gridMY;
        newInts[9] = gridMZ;
        newInts[16] = 1; // Canonical MAPC = X (a)
        newInts[17] = 2; // Canonical MAPR = Y (b)
        newInts[18] = 3; // Canonical MAPS = Z (c)
        newInts[23] = 0; // NSYMBT = 0: rawMode2 voxel data starts immediately at byte offset 1024
        newFloats[49] = 0.0;
        newFloats[50] = 0.0;
        newFloats[51] = 0.0;

        const nsymbt = ints[23] || 0;
        const srcData = new Float32Array(rawBuf, 1024 + nsymbt, origNC * origNR * origNS);
        const dstData = new Float32Array(newBuf, 1024, totalVoxels);

        function pmod(val, mod) {
            return ((val % mod) + mod) % mod;
        }

        for (let w = 0; w < newNZ; w++) {
            const relW = startW + w - origStartW;
            const origW = isPeriodicW ? pmod(relW, gridMZ) : relW;
            if (!isPeriodicW && (origW < 0 || origW >= sizeW)) continue;
            const wOffNew = w * newNY;
            const wOffSrc = origW * strideW;
            for (let v = 0; v < newNY; v++) {
                const relV = startV + v - origStartV;
                const origV = isPeriodicV ? pmod(relV, gridMY) : relV;
                if (!isPeriodicV && (origV < 0 || origV >= sizeV)) continue;
                const dstRow = (wOffNew + v) * newNX;
                const wvOffSrc = wOffSrc + origV * strideV;
                for (let u = 0; u < newNX; u++) {
                    const relU = startU + u - origStartU;
                    const origU = isPeriodicU ? pmod(relU, gridMX) : relU;
                    if (!isPeriodicU && (origU < 0 || origU >= sizeU)) continue;
                    dstData[dstRow + u] = srcData[wvOffSrc + origU * strideU];
                }
            }
        }

        console.log(`[Density Engine] Successfully boxed CCP4 map to protein coordinate bounds: grid (${newNX}x${newNY}x${newNZ}), start (${startU}, ${startV}, ${startW})`);
        return newBuf;
    } catch (e) {
        console.warn('[Density Engine] Error in boxCcp4BufferToProtein:', e);
        return rawBuf;
    }
}

export function filterVolumeNoise(volData, passes = 1) {
    if (!volData || !volData.data || !volData.size) return;
    const nx = volData.size.x;
    const ny = volData.size.y;
    const nz = volData.size.z;
    const total = nx * ny * nz;
    if (volData.data.length < total || total <= 0 || total > 3500000) return;

    for (let p = 0; p < passes; p++) {
        const src = volData.data;
        const dst = new Float32Array(total);
        const yStride = nz;
        const xStride = ny * nz;

        for (let x = 0; x < nx; x++) {
            const xPrev = (x > 0) ? x - 1 : x;
            const xNext = (x < nx - 1) ? x + 1 : x;
            const xOff = x * xStride;
            const xPrevOff = xPrev * xStride;
            const xNextOff = xNext * xStride;

            for (let y = 0; y < ny; y++) {
                const yPrev = (y > 0) ? y - 1 : y;
                const yNext = (y < ny - 1) ? y + 1 : y;
                const xyOff = xOff + y * yStride;
                const xyPrevOff = xOff + yPrev * yStride;
                const xyNextOff = xOff + yNext * yStride;

                for (let z = 0; z < nz; z++) {
                    const zPrev = (z > 0) ? z - 1 : z;
                    const zNext = (z < nz - 1) ? z + 1 : z;
                    const idx = xyOff + z;
                    const c = src[idx];

                    // 6 nearest neighbor voxels along primary grid axes
                    const nX1 = src[xPrevOff + y * yStride + z];
                    const nX2 = src[xNextOff + y * yStride + z];
                    const nY1 = src[xyPrevOff + z];
                    const nY2 = src[xyNextOff + z];
                    const nZ1 = src[xyOff + zPrev];
                    const nZ2 = src[xyOff + zNext];

                    const neighborSum = nX1 + nX2 + nY1 + nY2 + nZ1 + nZ2;
                    // Center weight 0.52, distributed neighbor weight 0.48 / 6 = 0.08
                    dst[idx] = 0.52 * c + 0.08 * neighborSum;
                }
            }
        }
        volData.data = dst;
    }
}

export function computeMapRMS(volData, buffer = null) {
    if (!volData) return 1.0;
    if (typeof volData._cachedRMS === 'number' && !isNaN(volData._cachedRMS) && volData._cachedRMS > 1e-5) {
        return volData._cachedRMS;
    }

    // Priority 1: Official crystallographic RMS deviation from CCP4 header (Word 55 / Float Index 54)
    const rawBuf = buffer || null;
    if (rawBuf && rawBuf.byteLength >= 220) {
        try {
            const fview = new Float32Array(rawBuf, 0, 64);
            const headerRms = fview[54];
            if (!isNaN(headerRms) && headerRms > 1e-5 && headerRms < 1000.0) {
                volData._cachedRMS = headerRms;
                return headerRms;
            }
        } catch (e) {}
    }

    // Priority 2: Robust standard deviation calculated over non-zero voxels (avoids zero-padding skew)
    if (!volData.data || !volData.data.length) return 1.0;
    const data = volData.data;
    let sum = 0, sumSq = 0, count = 0;
    const step = Math.max(1, Math.floor(data.length / 50000));
    for (let i = 0; i < data.length; i += step) {
        const val = data[i];
        if (val !== 0.0) {
            sum += val;
            sumSq += val * val;
            count++;
        }
    }
    if (count < 100) {
        for (let i = 0; i < data.length; i += step) {
            const val = data[i];
            sum += val;
            sumSq += val * val;
            count++;
        }
    }
    const mean = sum / Math.max(count, 1);
    const variance = (sumSq / Math.max(count, 1)) - (mean * mean);
    const rms = Math.sqrt(Math.max(variance, 1e-6));
    volData._cachedRMS = rms;
    return rms;
}

export function computeUnitCellVolume(a, b, c, alpha = 90, beta = 90, gamma = 90) {
    if (!a || !b || !c) return null;
    const deg = Math.PI / 180.0;
    const ca = Math.cos(alpha * deg), cb = Math.cos(beta * deg), cg = Math.cos(gamma * deg);
    const term = 1 - ca * ca - cb * cb - cg * cg + 2 * ca * cb * cg;
    return term > 0 ? a * b * c * Math.sqrt(term) : a * b * c;
}

export function inspectCcp4MapHeader(buffer, volData, mapNumber, mapLabel, sourceLabel) {
    let nc = 0, nr = 0, ns = 0, mode = 2, nx = 0, ny = 0, nz = 0;
    let a = 0, b = 0, c = 0, alpha = 90, beta = 90, gamma = 90, ispg = 1;
    let dmin = null, dmax = null, dmean = 0.0, rms = null;

    if (buffer && buffer.byteLength >= 256) {
        try {
            const dv = new DataView(buffer);
            const modeLE = dv.getInt32(12, true);
            const le = (modeLE >= 0 && modeLE <= 6);
            nc = dv.getInt32(0, le); nr = dv.getInt32(4, le); ns = dv.getInt32(8, le);
            mode = dv.getInt32(12, le);
            nx = dv.getInt32(28, le) || nc; ny = dv.getInt32(32, le) || nr; nz = dv.getInt32(36, le) || ns;
            a = dv.getFloat32(40, le); b = dv.getFloat32(44, le); c = dv.getFloat32(48, le);
            alpha = dv.getFloat32(52, le) || 90; beta = dv.getFloat32(56, le) || 90; gamma = dv.getFloat32(60, le) || 90;
            const hMin = dv.getFloat32(76, le);
            const hMax = dv.getFloat32(80, le);
            const hMean = dv.getFloat32(84, le);
            if (isFinite(hMin) && Math.abs(hMin) < 1e4) dmin = hMin;
            if (isFinite(hMax) && Math.abs(hMax) < 1e4) dmax = hMax;
            if (isFinite(hMean) && Math.abs(hMean) < 1e4) dmean = hMean;
            ispg = dv.getInt32(88, le) || 1;
            const hRms = dv.getFloat32(216, le);
            if (isFinite(hRms) && hRms > 1e-5 && hRms < 1000) rms = hRms;
        } catch (_) {}
    }

    if ((!rms || rms <= 1e-5) && volData) {
        rms = computeMapRMS(volData, buffer);
    }
    if (!rms || isNaN(rms)) rms = mapNumber === 1 ? 0.35 : 0.10;

    if ((dmin === null || dmax === null || (dmin === 0 && dmax === 0)) && volData && volData.data && volData.data.length) {
        let lo = Infinity, hi = -Infinity, sum = 0, cnt = 0;
        const step = Math.max(1, Math.floor(volData.data.length / 40000));
        for (let i = 0; i < volData.data.length; i += step) {
            const v = volData.data[i];
            if (!isNaN(v)) {
                if (v < lo) lo = v;
                if (v > hi) hi = v;
                sum += v;
                cnt++;
            }
        }
        if (isFinite(lo)) dmin = lo;
        if (isFinite(hi)) dmax = hi;
        if (cnt > 0 && dmean === 0.0) dmean = sum / cnt;
    }

    const dx = (a > 1 && nx > 0) ? (a / nx) : null;
    const dy = (b > 1 && ny > 0) ? (b / ny) : null;
    const dz = (c > 1 && nz > 0) ? (c / nz) : null;
    const voxelA = (dx && dy && dz) ? ((dx + dy + dz) / 3.0) : null;
    const nyquistA = (dx && dy && dz) ? (2.0 * Math.max(dx, dy, dz)) : null;

    return {
        mapNumber,
        mapLabel,
        source: sourceLabel || 'PDB-REDO',
        nc, nr, ns, mode, nx, ny, nz,
        a, b, c, alpha, beta, gamma, ispg,
        dmin, dmax, dmean, rms,
        voxelA, nyquistA,
        byteLength: buffer ? buffer.byteLength : 0
    };
}

export function sampleRawVoxelAtPoint(pt, volData) {
    if (!pt || !volData || !volData.data || typeof volData.getIndex !== 'function') return null;
    try {
        const idx = volData.getIndex(pt.x, pt.y, pt.z);
        if (idx >= 0 && idx < volData.data.length) {
            const v = volData.data[idx];
            return isFinite(v) ? v : null;
        }
    } catch (_) {}
    return null;
}

// ─── BinaryCIF (VolumeServer / DensityServer) Zero-Dependency Decoder ───────
// Decodes RCSB VolumeServer (maps.rcsb.org) and PDBe DensityServer BinaryCIF
// responses directly into authentic CCP4 Mode-2 (Float32) ArrayBuffers so
// both 2mFo-DFc and mFo-DFc load in ~1-4s across Safari, iOS, Chrome, and Firefox.

const _utf8Decoder = (typeof TextDecoder !== 'undefined') ? new TextDecoder('utf-8') : null;

function _decodeUtf8(u8, start, len) {
    if (_utf8Decoder) {
        return _utf8Decoder.decode(u8.subarray(start, start + len));
    }
    let out = '';
    for (let i = 0; i < len; i++) out += String.fromCharCode(u8[start + i]);
    return out;
}

function _decodeMsgPack(buffer) {
    const u8 = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
    const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
    let pos = 0;

    function read() {
        const b = u8[pos++];
        if (b <= 0x7f) return b;
        if (b >= 0xe0) return b - 256;
        if ((b & 0xe0) === 0xa0) {
            const len = b & 0x1f;
            const s = _decodeUtf8(u8, pos, len);
            pos += len;
            return s;
        }
        if ((b & 0xf0) === 0x90) {
            const len = b & 0x0f;
            const arr = new Array(len);
            for (let i = 0; i < len; i++) arr[i] = read();
            return arr;
        }
        if ((b & 0xf0) === 0x80) {
            const len = b & 0x0f;
            const obj = {};
            for (let i = 0; i < len; i++) {
                const k = read();
                obj[k] = read();
            }
            return obj;
        }
        switch (b) {
            case 0xc0: return null;
            case 0xc2: return false;
            case 0xc3: return true;
            case 0xc4: { const l = u8[pos++]; const d = u8.subarray(pos, pos + l); pos += l; return d; }
            case 0xc5: { const l = dv.getUint16(pos, false); pos += 2; const d = u8.subarray(pos, pos + l); pos += l; return d; }
            case 0xc6: { const l = dv.getUint32(pos, false); pos += 4; const d = u8.subarray(pos, pos + l); pos += l; return d; }
            case 0xc7: { const l = u8[pos++]; pos += 1 + l; return null; }
            case 0xc8: { const l = dv.getUint16(pos, false); pos += 2 + 1 + l; return null; }
            case 0xc9: { const l = dv.getUint32(pos, false); pos += 4 + 1 + l; return null; }
            case 0xca: { const v = dv.getFloat32(pos, false); pos += 4; return v; }
            case 0xcb: { const v = dv.getFloat64(pos, false); pos += 8; return v; }
            case 0xcc: return u8[pos++];
            case 0xcd: { const v = dv.getUint16(pos, false); pos += 2; return v; }
            case 0xce: { const v = dv.getUint32(pos, false); pos += 4; return v; }
            case 0xcf: { const hi = dv.getUint32(pos, false); const lo = dv.getUint32(pos + 4, false); pos += 8; return hi * 4294967296 + lo; }
            case 0xd0: { const v = dv.getInt8(pos); pos += 1; return v; }
            case 0xd1: { const v = dv.getInt16(pos, false); pos += 2; return v; }
            case 0xd2: { const v = dv.getInt32(pos, false); pos += 4; return v; }
            case 0xd3: { const hi = dv.getInt32(pos, false); const lo = dv.getUint32(pos + 4, false); pos += 8; return hi * 4294967296 + lo; }
            case 0xd4: pos += 2; return null;
            case 0xd5: pos += 3; return null;
            case 0xd6: pos += 5; return null;
            case 0xd7: pos += 9; return null;
            case 0xd8: pos += 17; return null;
            case 0xd9: { const l = u8[pos++]; const s = _decodeUtf8(u8, pos, l); pos += l; return s; }
            case 0xda: { const l = dv.getUint16(pos, false); pos += 2; const s = _decodeUtf8(u8, pos, l); pos += l; return s; }
            case 0xdb: { const l = dv.getUint32(pos, false); pos += 4; const s = _decodeUtf8(u8, pos, l); pos += l; return s; }
            case 0xdc: { const l = dv.getUint16(pos, false); pos += 2; const a = new Array(l); for (let i = 0; i < l; i++) a[i] = read(); return a; }
            case 0xdd: { const l = dv.getUint32(pos, false); pos += 4; const a = new Array(l); for (let i = 0; i < l; i++) a[i] = read(); return a; }
            case 0xde: { const l = dv.getUint16(pos, false); pos += 2; const o = {}; for (let i = 0; i < l; i++) { const k = read(); o[k] = read(); } return o; }
            case 0xdf: { const l = dv.getUint32(pos, false); pos += 4; const o = {}; for (let i = 0; i < l; i++) { const k = read(); o[k] = read(); } return o; }
            default:
                throw new Error(`Unsupported MessagePack tag 0x${b.toString(16)} at offset ${pos - 1}`);
        }
    }

    return read();
}

function _decodeBcifTypedBytes(u8, typeCode) {
    // Ensure Safari-safe byte alignment before constructing multi-byte TypedArrays
    const elemSizes = { 1: 1, 2: 2, 3: 4, 4: 1, 5: 2, 6: 4, 32: 4, 33: 8 };
    const elemSize = elemSizes[typeCode] || 1;
    const count = Math.floor(u8.byteLength / elemSize);
    let buf = u8.buffer;
    let off = u8.byteOffset;
    if (elemSize > 1 && (off % elemSize) !== 0) {
        const copy = new Uint8Array(count * elemSize);
        copy.set(u8.subarray(0, count * elemSize));
        buf = copy.buffer;
        off = 0;
    }
    switch (typeCode) {
        case 1: return new Int8Array(buf, off, count);
        case 2: return new Int16Array(buf, off, count);
        case 3: return new Int32Array(buf, off, count);
        case 4: return new Uint8Array(buf, off, count);
        case 5: return new Uint16Array(buf, off, count);
        case 6: return new Uint32Array(buf, off, count);
        case 32: return new Float32Array(buf, off, count);
        case 33: return new Float64Array(buf, off, count);
        default: return new Uint8Array(buf, off, count);
    }
}

function _decodeBcifData(rawData, encodings) {
    let arr = rawData;
    if (!Array.isArray(encodings) || !encodings.length) return arr;

    for (let eIdx = encodings.length - 1; eIdx >= 0; eIdx--) {
        const enc = encodings[eIdx];
        const kind = enc && enc.kind;
        if (kind === 'ByteArray') {
            const bytes = arr instanceof Uint8Array ? arr : new Uint8Array(arr);
            arr = _decodeBcifTypedBytes(bytes, enc.type);
        } else if (kind === 'IntervalQuantization') {
            const mn = Number(enc.min);
            const mx = Number(enc.max);
            const steps = Math.max(2, Number(enc.numSteps || 255));
            const delta = (mx - mn) / (steps - 1);
            const n = arr.length;
            const out = new Float32Array(n);
            for (let i = 0; i < n; i++) out[i] = mn + delta * arr[i];
            arr = out;
        } else if (kind === 'FixedPoint') {
            const invFactor = 1.0 / Number(enc.factor || 1);
            const n = arr.length;
            const out = new Float32Array(n);
            for (let i = 0; i < n; i++) out[i] = arr[i] * invFactor;
            arr = out;
        } else if (kind === 'Delta') {
            const origin = Number(enc.origin || 0);
            const n = arr.length;
            const out = new Int32Array(n);
            if (n > 0) {
                out[0] = arr[0] + origin;
                for (let i = 1; i < n; i++) out[i] = out[i - 1] + arr[i];
            }
            arr = out;
        } else if (kind === 'IntegerPacking') {
            const isUnsigned = Boolean(enc.isUnsigned);
            const bc = Number(enc.byteCount || 1);
            const upperLimit = isUnsigned ? ((1 << (8 * bc)) - 1) : ((1 << (8 * bc - 1)) - 1);
            const lowerLimit = isUnsigned ? 0 : -(1 << (8 * bc - 1));
            const srcSize = Number(enc.srcSize || arr.length);
            const out = new Int32Array(srcSize);
            let i = 0, j = 0;
            const n = arr.length;
            while (i < n && j < srcSize) {
                let value = 0;
                let t = arr[i];
                while ((t === upperLimit || (!isUnsigned && t === lowerLimit)) && i + 1 < n) {
                    value += t;
                    i++;
                    t = arr[i];
                }
                value += t;
                out[j++] = value;
                i++;
            }
            arr = (j === srcSize) ? out : out.subarray(0, j);
        } else if (kind === 'RunLength') {
            const srcSize = Number(enc.srcSize || 0);
            let total = srcSize;
            if (!total) {
                for (let i = 1; i < arr.length; i += 2) total += arr[i];
            }
            const out = new Int32Array(total);
            let k = 0;
            for (let i = 0; i + 1 < arr.length; i += 2) {
                const v = arr[i];
                const cnt = arr[i + 1];
                for (let c = 0; c < cnt && k < total; c++) out[k++] = v;
            }
            arr = out;
        } else if (kind === 'StringArray') {
            const sdata = String(enc.stringData || '');
            const offsets = _decodeBcifData(enc.offsets, enc.offsetEncoding);
            const strCount = Math.max(0, offsets.length - 1);
            const strs = new Array(strCount);
            for (let i = 0; i < strCount; i++) {
                strs[i] = sdata.slice(offsets[i], offsets[i + 1]);
            }
            const out = new Array(arr.length);
            for (let i = 0; i < arr.length; i++) {
                const idx = arr[i];
                out[i] = (idx >= 0 && idx < strCount) ? strs[idx] : '';
            }
            arr = out;
        }
    }
    return arr;
}

function _buildCcp4FromBcifBlock(block) {
    if (!block || !Array.isArray(block.categories)) return null;
    const infoCat = block.categories.find(c => c.name === '_volume_data_3d_info');
    const valCat = block.categories.find(c => c.name === '_volume_data_3d');
    if (!infoCat || !valCat || !Array.isArray(infoCat.columns) || !Array.isArray(valCat.columns)) return null;

    const info = {};
    for (const col of infoCat.columns) {
        if (!col || !col.data) continue;
        const decoded = _decodeBcifData(col.data.data, col.data.encoding);
        info[col.name] = (decoded && decoded.length) ? decoded[0] : null;
    }

    const valCol = valCat.columns.find(c => c.name === 'values') || valCat.columns[0];
    if (!valCol || !valCol.data) return null;
    const rawVals = _decodeBcifData(valCol.data.data, valCol.data.encoding);
    const values = rawVals instanceof Float32Array ? rawVals : Float32Array.from(rawVals);

    const ao0 = Number(info['axis_order[0]'] ?? 0);
    const ao1 = Number(info['axis_order[1]'] ?? 1);
    const ao2 = Number(info['axis_order[2]'] ?? 2);
    const nc = Number(info['sample_count[0]'] || 0);
    const nr = Number(info['sample_count[1]'] || 0);
    const ns = Number(info['sample_count[2]'] || 0);
    const totalVoxels = nc * nr * ns;
    if (totalVoxels <= 0 || values.length < totalVoxels) return null;

    const org = [
        Number(info['origin[0]'] || 0),
        Number(info['origin[1]'] || 0),
        Number(info['origin[2]'] || 0)
    ];
    const dim = [
        Number(info['dimensions[0]'] || 1),
        Number(info['dimensions[1]'] || 1),
        Number(info['dimensions[2]'] || 1)
    ];
    const a = Number(info['spacegroup_cell_size[0]'] || 0);
    const b = Number(info['spacegroup_cell_size[1]'] || 0);
    const c = Number(info['spacegroup_cell_size[2]'] || 0);
    const alpha = Number(info['spacegroup_cell_angles[0]'] || 90.0);
    const beta = Number(info['spacegroup_cell_angles[1]'] || 90.0);
    const gamma = Number(info['spacegroup_cell_angles[2]'] || 90.0);
    const ispg = Number(info['spacegroup_number'] || 1);

    const ao = [ao0, ao1, ao2];
    const sc = [nc, nr, ns];
    const gridM = [nc, nr, ns];
    const nstart = [0, 0, 0];
    for (let k = 0; k < 3; k++) {
        const ax = ao[k];
        const d = Math.abs(dim[k]) > 1e-6 ? dim[k] : 1.0;
        const mAx = Math.max(1, Math.round(sc[k] / d));
        if (ax >= 0 && ax <= 2) gridM[ax] = mAx;
        nstart[k] = Math.round(org[k] * mAx);
    }

    const dmin = Number(info['min_sampled'] ?? info['min_source'] ?? 0);
    const dmax = Number(info['max_sampled'] ?? info['max_source'] ?? 0);
    const dmean = Number(info['mean_sampled'] ?? info['mean_source'] ?? 0);
    const rms = Number(info['sigma_sampled'] ?? info['sigma_source'] ?? 0);

    const buf = new ArrayBuffer(1024 + totalVoxels * 4);
    const iv = new Int32Array(buf, 0, 256);
    const fv = new Float32Array(buf, 0, 256);
    const u8 = new Uint8Array(buf, 0, 1024);

    iv[0] = nc;
    iv[1] = nr;
    iv[2] = ns;
    iv[3] = 2; // Mode 2 (Float32)
    iv[4] = nstart[0];
    iv[5] = nstart[1];
    iv[6] = nstart[2];
    iv[7] = gridM[0];
    iv[8] = gridM[1];
    iv[9] = gridM[2];
    fv[10] = a;
    fv[11] = b;
    fv[12] = c;
    fv[13] = alpha;
    fv[14] = beta;
    fv[15] = gamma;
    iv[16] = ao0 + 1; // MAPC (1=a, 2=b, 3=c)
    iv[17] = ao1 + 1; // MAPR
    iv[18] = ao2 + 1; // MAPS
    fv[19] = isFinite(dmin) ? dmin : 0;
    fv[20] = isFinite(dmax) ? dmax : 0;
    fv[21] = isFinite(dmean) ? dmean : 0;
    iv[22] = ispg;
    iv[23] = 0; // NSYMBT = 0
    fv[49] = 0.0;
    fv[50] = 0.0;
    fv[51] = 0.0;
    // CCP4 magic 'MAP ' at bytes 208-211 and IEEE little-endian MACHST at 212-215
    u8[208] = 0x4d; u8[209] = 0x41; u8[210] = 0x50; u8[211] = 0x20;
    u8[212] = 0x44; u8[213] = 0x41; u8[214] = 0x00; u8[215] = 0x00;
    fv[54] = (isFinite(rms) && rms > 1e-6) ? rms : 0;

    new Float32Array(buf, 1024, totalVoxels).set(values.subarray(0, totalVoxels));
    return buf;
}

export function decodeVolumeServerBcifToCcp4(arrayBuffer) {
    if (!arrayBuffer || arrayBuffer.byteLength < 64) return null;
    try {
        const doc = _decodeMsgPack(arrayBuffer);
        if (!doc || !Array.isArray(doc.dataBlocks)) return null;
        let buf2FoFc = null;
        let bufFoFc = null;
        let bufEm = null;
        for (const blk of doc.dataBlocks) {
            const hdr = String((blk && blk.header) || '').toUpperCase();
            if (!hdr || hdr === 'SERVER') continue;
            const ccp4Buf = _buildCcp4FromBcifBlock(blk);
            if (!ccp4Buf) continue;
            if (hdr === '2FO-FC' || hdr === '2MFO-DFC') {
                buf2FoFc = ccp4Buf;
            } else if (hdr === 'FO-FC' || hdr === 'MFO-DFC') {
                bufFoFc = ccp4Buf;
            } else if (hdr === 'EM' || !buf2FoFc) {
                bufEm = ccp4Buf;
            }
        }
        if (!buf2FoFc && bufEm) buf2FoFc = bufEm;
        return (buf2FoFc || bufFoFc) ? { buf2FoFc, bufFoFc, bufEm } : null;
    } catch (e) {
        console.warn('[Density Engine] BinaryCIF decode error:', e);
        return null;
    }
}
