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
            if (alignedHeaderSize === rawHeaderSize) {
                return buffer;
            }
            const newBuffer = new ArrayBuffer(buffer.byteLength + (alignedHeaderSize - rawHeaderSize));
            new Uint8Array(newBuffer, 0, rawHeaderSize).set(new Uint8Array(buffer, 0, rawHeaderSize));
            new Uint8Array(newBuffer, alignedHeaderSize).set(new Uint8Array(buffer, rawHeaderSize));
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
