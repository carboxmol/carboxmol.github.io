/**
 * CarboxMol Interactive Crystallographic Electron Density Histogram (v0.8.9)
 *
 * Computes real-time sigma-normalized voxel distributions for 2mFo-DFc and mFo-DFc
 * maps (`U` shortcut) with interactive click/drag
 * contour level adjustment.
 */

export function computeDensityHistogram(volData, rms, bins = 72, minSig = -4.0, maxSig = 6.0) {
    if (!volData || !volData.data || !volData.data.length) return null;
    const data = volData.data;
    const n = data.length;
    const safeRms = (rms && isFinite(rms) && rms > 1e-6) ? rms : 1.0;

    // Sample up to 200,000 voxels uniformly so histogram updates in < 2 ms
    const step = Math.max(1, Math.floor(n / 200000));
    let sum = 0, sumSq = 0, count = 0;
    let minVal = Infinity, maxVal = -Infinity;
    for (let i = 0; i < n; i += step) {
        const v = data[i];
        if (!isFinite(v)) continue;
        sum += v;
        sumSq += v * v;
        if (v < minVal) minVal = v;
        if (v > maxVal) maxVal = v;
        count++;
    }
    if (!count) return null;
    const mean = sum / count;
    const std = Math.sqrt(Math.max(1e-10, (sumSq / count) - mean * mean));

    const counts = new Uint32Array(bins);
    const invSpan = bins / (maxSig - minSig);
    let maxBin = 1;

    for (let i = 0; i < n; i += step) {
        const v = data[i];
        if (!isFinite(v)) continue;
        const sig = (v - mean) / safeRms;
        const b = Math.floor((sig - minSig) * invSpan);
        if (b >= 0 && b < bins) {
            const c = ++counts[b];
            if (c > maxBin) maxBin = c;
        }
    }

    return {
        bins,
        counts,
        maxBin,
        minSig,
        maxSig,
        mean,
        std,
        rms: safeRms,
        minVal,
        maxVal,
        minSigma: (minVal - mean) / safeRms,
        maxSigma: (maxVal - mean) / safeRms,
        sampledCount: count
    };
}

export function drawDensityHistogramCanvas(canvas, hist2FoFc, histFoFc, opts = {}) {
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const cssW = canvas.clientWidth || canvas.width || 240;
    const cssH = canvas.clientHeight || canvas.height || 88;
    if (canvas.width !== Math.round(cssW * dpr) || canvas.height !== Math.round(cssH * dpr)) {
        canvas.width = Math.round(cssW * dpr);
        canvas.height = Math.round(cssH * dpr);
    }

    ctx.save();
    ctx.scale(dpr, dpr);

    // Background
    ctx.fillStyle = '#070b14';
    ctx.fillRect(0, 0, cssW, cssH);

    const padL = 6, padR = 6, padT = 14, padB = 16;
    const plotW = Math.max(10, cssW - padL - padR);
    const plotH = Math.max(10, cssH - padT - padB);

    const refHist = hist2FoFc || histFoFc;
    if (!refHist) {
        ctx.fillStyle = '#64748b';
        ctx.font = '9.5px ui-monospace, SFMono-Regular, Menlo, monospace';
        ctx.textAlign = 'center';
        const docLang = (typeof document !== 'undefined' && document.documentElement && document.documentElement.lang) || 'en';
        const emptyLbl = opts.emptyText || (docLang === 'az'
            ? 'X-Ray / Cryo-EM xəritəsi yükləyin'
            : (docLang === 'he' ? 'טען מפת X-Ray / Cryo-EM' : 'Load X-ray / Cryo-EM map'));
        ctx.fillText(emptyLbl, cssW * 0.5, cssH * 0.52);
        ctx.restore();
        return;
    }

    const minSig = refHist.minSig;
    const maxSig = refHist.maxSig;
    const sigToX = (s) => padL + ((s - minSig) / (maxSig - minSig)) * plotW;

    // Subtle vertical sigma gridlines (-3, 0, +1.5, +3, +5)
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.14)';
    ctx.lineWidth = 1;
    const ticks = [-3, 0, 1.5, 3, 5];
    ctx.font = '8.5px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillStyle = '#64748b';
    ctx.textAlign = 'center';
    for (const tk of ticks) {
        if (tk < minSig || tk > maxSig) continue;
        const x = Math.round(sigToX(tk)) + 0.5;
        ctx.beginPath();
        ctx.moveTo(x, padT);
        ctx.lineTo(x, padT + plotH);
        ctx.stroke();
        ctx.fillText(`${tk > 0 ? '+' : ''}${tk}σ`, x, cssH - 4);
    }

    // Draw 2mFo-DFc log-scaled bar distribution (cobalt blue)
    if (hist2FoFc) {
        const logMax = Math.log10(hist2FoFc.maxBin + 1);
        const bw = plotW / hist2FoFc.bins;
        for (let i = 0; i < hist2FoFc.bins; i++) {
            const c = hist2FoFc.counts[i];
            if (!c) continue;
            const h = (Math.log10(c + 1) / logMax) * plotH;
            const binSig = minSig + ((i + 0.5) / hist2FoFc.bins) * (maxSig - minSig);
            const active2f = opts.sigma2FoFc !== undefined && binSig >= opts.sigma2FoFc;
            ctx.fillStyle = active2f ? 'rgba(79, 131, 255, 0.85)' : 'rgba(79, 131, 255, 0.28)';
            ctx.fillRect(padL + i * bw, padT + plotH - h, Math.max(1, bw - 0.5), h);
        }
    }

    // Overlay mFo-DFc tails (+green / -red) as a crisp polyline
    if (histFoFc && (opts.showFoFcPos || opts.showFoFcNeg)) {
        const logMax = Math.log10(histFoFc.maxBin + 1);
        const bw = plotW / histFoFc.bins;
        ctx.beginPath();
        ctx.strokeStyle = 'rgba(34, 197, 94, 0.72)';
        ctx.lineWidth = 1.2;
        for (let i = 0; i < histFoFc.bins; i++) {
            const x = padL + (i + 0.5) * bw;
            const h = (Math.log10(histFoFc.counts[i] + 1) / logMax) * plotH;
            const y = padT + plotH - h;
            if (i === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
        }
        ctx.stroke();
    }

    // Vertical threshold marker: 2Fo-Fc sigma
    if (typeof opts.sigma2FoFc === 'number') {
        const x = sigToX(Math.max(minSig, Math.min(maxSig, opts.sigma2FoFc)));
        ctx.strokeStyle = '#60a5fa';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(x, padT - 2);
        ctx.lineTo(x, padT + plotH);
        ctx.stroke();
        ctx.fillStyle = '#93c5fd';
        ctx.font = 'bold 8.5px ui-monospace, SFMono-Regular, Menlo, monospace';
        ctx.textAlign = 'left';
        ctx.fillText(`2F ${opts.sigma2FoFc.toFixed(1)}σ`, Math.min(cssW - 46, x + 3), padT + 7);
    }

    // Vertical threshold markers: +Fo-Fc / -Fo-Fc
    if (opts.showFoFcPos && typeof opts.sigmaPos === 'number') {
        const x = sigToX(Math.max(minSig, Math.min(maxSig, opts.sigmaPos)));
        ctx.strokeStyle = '#22c55e';
        ctx.lineWidth = 1.25;
        ctx.setLineDash([2, 2]);
        ctx.beginPath();
        ctx.moveTo(x, padT);
        ctx.lineTo(x, padT + plotH);
        ctx.stroke();
        ctx.setLineDash([]);
    }
    if (opts.showFoFcNeg && typeof opts.sigmaNeg === 'number') {
        const x = sigToX(Math.max(minSig, Math.min(maxSig, -Math.abs(opts.sigmaNeg))));
        ctx.strokeStyle = '#f43f5e';
        ctx.lineWidth = 1.25;
        ctx.setLineDash([2, 2]);
        ctx.beginPath();
        ctx.moveTo(x, padT);
        ctx.lineTo(x, padT + plotH);
        ctx.stroke();
        ctx.setLineDash([]);
    }

    // Top-left RMSD telemetry label
    ctx.fillStyle = '#94a3b8';
    ctx.font = '8.5px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.textAlign = 'left';
    ctx.fillText(`σ=${refHist.rms.toFixed(3)} e/Å³  [${refHist.minSigma.toFixed(1)}..+${refHist.maxSigma.toFixed(1)}σ]`, padL + 2, 10);

    ctx.restore();
}
