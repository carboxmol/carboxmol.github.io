/**
 * Crystallographic Diffraction Header Parser & CLI Report Formatters
 */
import { computeUnitCellVolume, computeMapRMS } from './ccp4-binary.js';

export function extractCrystalPhFromRawText(rawText) {
    if (!rawText || typeof rawText !== 'string') return null;
    try {
        // mmCIF: _exptl_crystal_grow.pH 6.5
        const cifMatch = rawText.match(/_exptl_crystal_grow\.pH\s+([0-9]+(?:\.[0-9]+)?)/i);
        if (cifMatch) {
            const ph = parseFloat(cifMatch[1]);
            if (!isNaN(ph) && ph >= 0 && ph <= 14) return ph;
        }
        // PDB: REMARK 280 ... PH 6.5 or REMARK 200 ... PH : 6.5
        const pdbMatch = rawText.match(/REMARK\s+(?:200|280)[^\n]*\bPH\s*[:=]?\s*([0-9]+(?:\.[0-9]+)?)/i);
        if (pdbMatch) {
            const ph = parseFloat(pdbMatch[1]);
            if (!isNaN(ph) && ph >= 0 && ph <= 14) return ph;
        }
    } catch (_) {}
    return null;
}

export function parseDiffractionTelemetryFromText(rawText, pdbId, opts = {}) {
    const cleanId = String(pdbId || opts.currentPdbId || '').toUpperCase();
    let detectedMethod = opts.currentExperimentalMethod || '';
    if (!detectedMethod && rawText && typeof rawText === 'string') {
        const mCif = rawText.match(/_exptl\.method\s+['"]?([^'"\n]+)['"]?/i);
        const mPdb = rawText.match(/^EXPDTA\s+(.+)$/m);
        if (mCif) detectedMethod = mCif[1].trim().toUpperCase();
        else if (mPdb) detectedMethod = mPdb[1].trim().toUpperCase();
        else if (cleanId.startsWith('AF-') || /ALPHAFOLD/i.test(rawText.slice(0, 2000))) detectedMethod = 'ALPHAFOLD PREDICTED';
    }
    const info = {
        pdbId: cleanId,
        method: detectedMethod || 'X-RAY DIFFRACTION',
        resHigh: null,
        resLow: null,
        rWork: null,
        rFree: null,
        wilsonB: null,
        meanB: null,
        reflnsObs: null,
        completeness: null,
        wavelength: null,
        temperature: null,
        crystalPh: null,
        spaceGroup: (opts.unitCellParams && opts.unitCellParams.spaceGroup) || null,
        cell: opts.unitCellParams ? { ...opts.unitCellParams } : null,
        volumeA3: opts.unitCellParams ? computeUnitCellVolume(opts.unitCellParams.a, opts.unitCellParams.b, opts.unitCellParams.c, opts.unitCellParams.alpha, opts.unitCellParams.beta, opts.unitCellParams.gamma) : null
    };
    if (!rawText || typeof rawText !== 'string') return info;

    const num = (re) => {
        const m = rawText.match(re);
        if (!m) return null;
        const v = parseFloat(m[1]);
        return isNaN(v) ? null : v;
    };

    info.crystalPh = extractCrystalPhFromRawText(rawText);
    info.resHigh = num(/_refine\.ls_d_res_high\s+([0-9.]+)/i)
        ?? num(/_reflns\.d_resolution_high\s+([0-9.]+)/i)
        ?? num(/_em_3d_reconstruction\.resolution\s+([0-9.]+)/i)
        ?? num(/REMARK\s+2\s+RESOLUTION\.\s+([0-9.]+)\s+ANGSTROM/i);
    info.resLow = num(/_refine\.ls_d_res_low\s+([0-9.]+)/i)
        ?? num(/_reflns\.d_resolution_low\s+([0-9.]+)/i)
        ?? num(/REMARK\s+3\s+RESOLUTION RANGE LOW\s*\(ANGSTROMS\)\s*:\s*([0-9.]+)/i);
    info.rWork = num(/_refine\.ls_R_factor_R_work\s+([0-9.]+)/i)
        ?? num(/REMARK\s+3\s+R VALUE\s+\(WORKING SET\)\s*:\s*([0-9.]+)/i);
    info.rFree = num(/_refine\.ls_R_factor_R_free\s+([0-9.]+)/i)
        ?? num(/REMARK\s+3\s+FREE R VALUE\s*:\s*([0-9.]+)/i);
    info.wilsonB = num(/_reflns\.B_iso_Wilson_estimate\s+([0-9.]+)/i)
        ?? num(/REMARK\s+3\s+FROM WILSON PLOT\s*\(A\*\*2\)\s*:\s*([0-9.]+)/i);
    info.meanB = num(/_refine\.B_iso_mean\s+([0-9.]+)/i)
        ?? num(/REMARK\s+3\s+MEAN B VALUE\s*\(OVERALL,\s*A\*\*2\)\s*:\s*([0-9.]+)/i);
    info.reflnsObs = num(/_refine\.ls_number_reflns_obs\s+(\d+)/i)
        ?? num(/_reflns\.number_obs\s+(\d+)/i)
        ?? num(/REMARK\s+3\s+NUMBER OF REFLECTIONS\s*:\s*(\d+)/i);
    info.completeness = num(/_reflns\.percent_possible_obs\s+([0-9.]+)/i)
        ?? num(/_refine\.ls_percent_reflns_obs\s+([0-9.]+)/i)
        ?? num(/REMARK\s+3\s+COMPLETENESS FOR RANGE\s*\(%\)\s*:\s*([0-9.]+)/i);
    info.wavelength = num(/_diffrn_radiation_wavelength\.wavelength\s+([0-9.]+)/i)
        ?? num(/REMARK\s+200\s+WAVELENGTH OR RANGE\s*\(A\)\s*:\s*([0-9.]+)/i);
    info.temperature = num(/_diffrn\.ambient_temp\s+([0-9.]+)/i)
        ?? num(/REMARK\s+200\s+TEMPERATURE\s*\(KELVIN\)\s*:\s*([0-9.]+)/i);

    if (info.meanB === null && opts.viewer) {
        try {
            const ats = opts.viewer.selectedAtoms({ hetflag: false }) || [];
            let sum = 0, cnt = 0;
            for (let i = 0; i < ats.length; i++) {
                if (typeof ats[i].b === 'number' && !isNaN(ats[i].b) && ats[i].b > 0) { sum += ats[i].b; cnt++; }
            }
            if (cnt > 0) info.meanB = sum / cnt;
        } catch (_) {}
    }

    const sgM = rawText.match(/_symmetry\.space_group_name_H-M\s+['"]?([^'"\n]+)['"]?/i);
    if (sgM && !info.spaceGroup) info.spaceGroup = sgM[1].trim();
    return info;
}

export function formatDiffractionCliReport(d, currentPdbId) {
    if (!d || !currentPdbId) {
        return 'No protein structure is currently loaded. Fetch a PDB ID (e.g. `load 3X2M`) first.';
    }
    const lines = [
        '======================================================================',
        `  CarboxMol Crystallographic Diffraction & Unit Cell Report — ${d.pdbId}`,
        '======================================================================',
        `  Experimental Method : ${d.method || 'N/A'}`,
        `  Resolution (d_min)  : ${d.resHigh != null ? `${d.resHigh.toFixed(2)} Å` : 'N/A'}${d.resLow != null ? `  (d_max: ${d.resLow.toFixed(2)} Å)` : ''}`,
        `  R_work / R_free     : ${d.rWork != null ? d.rWork.toFixed(4) : '--'} / ${d.rFree != null ? d.rFree.toFixed(4) : '--'}`,
        `  Wilson B / Mean B   : ${d.wilsonB != null ? `${d.wilsonB.toFixed(2)} Å²` : '--'} / ${d.meanB != null ? `${d.meanB.toFixed(2)} Å²` : '--'}`,
        `  Observed Reflections: ${d.reflnsObs != null ? Math.round(d.reflnsObs).toLocaleString() : '--'}${d.completeness != null ? `  (${d.completeness.toFixed(1)}% complete)` : ''}`,
        `  Radiation / Temp    : λ=${d.wavelength != null ? `${d.wavelength.toFixed(4)} Å` : '--'}  |  T=${d.temperature != null ? `${d.temperature.toFixed(0)} K` : '--'}  |  Crystal pH=${d.crystalPh != null ? d.crystalPh.toFixed(1) : '--'}`,
        `  Space Group         : ${d.spaceGroup || (d.cell && d.cell.spaceGroup) || 'N/A'}`,
        d.cell && d.cell.a > 5
            ? `  Unit Cell           : a=${d.cell.a.toFixed(2)}  b=${d.cell.b.toFixed(2)}  c=${d.cell.c.toFixed(2)} Å  |  α=${d.cell.alpha.toFixed(1)}°  β=${d.cell.beta.toFixed(1)}°  γ=${d.cell.gamma.toFixed(1)}°`
            : '  Unit Cell           : N/A (Solution NMR / Theoretical Model)',
        d.volumeA3 ? `  Unit Cell Volume    : ${Math.round(d.volumeA3).toLocaleString()} Å³` : ''
    ].filter(Boolean);
    return lines.join('\n');
}

export function formatMapInfoCliReport(state) {
    const m1 = state.crystallographicMapMeta[1];
    const m2 = state.crystallographicMapMeta[2];
    const rms1 = m1 ? m1.rms : (state.activeDensityVolData2FoFc ? computeMapRMS(state.activeDensityVolData2FoFc, state.activeDensityBuffer2FoFc) : null);
    const rms2 = m2 ? m2.rms : (state.activeDensityVolDataFoFc ? computeMapRMS(state.activeDensityVolDataFoFc, state.activeDensityBufferFoFc) : null);
    const lines = [
        '======================================================================',
        `  CarboxMol Electron Density Map Statistics — ${state.currentPdbId || 'None'}`,
        '======================================================================',
        `  Data Source / Scope : ${state.densitySource === 'pdb-redo' ? 'PDB-REDO' : 'PDBe (EBI)'}  |  Carve Scope: ${state.densityScope} (r=${state.densityMapRadius} Å)`,
        ''
    ];
    if (m1 || rms1) {
        const rho1 = (m1 ? m1.dmean : 0) + state.densityContourSigma * (rms1 || 0.35);
        lines.push(`  [Map #1 · 2mFo-DFc]  Active: ${state.is2FoFcActive ? 'ON' : 'OFF'}`);
        lines.push(`    Contour Level     : ${rho1.toFixed(6)} e/Å³  (${state.densityContourSigma.toFixed(2)} σ / rmsd)`);
        lines.push(`    Step-Size (iso)   : ${(0.10 * (rms1 || 0.35)).toFixed(6)} e/Å³  (0.10 σ)`);
        if (m1) {
            lines.push(`    Binary CCP4 Grid  : ${m1.nc}×${m1.nr}×${m1.ns} (Mode ${m1.mode})  |  Voxel: ${m1.voxelA ? `${m1.voxelA.toFixed(3)} Å` : '--'}`);
            lines.push(`    Density Stats     : min=${m1.dmin != null ? m1.dmin.toFixed(4) : '--'}  max=${m1.dmax != null ? m1.dmax.toFixed(4) : '--'}  μ=${m1.dmean.toFixed(5)}  RMS=${m1.rms.toFixed(6)} e/Å³`);
        }
    } else {
        lines.push('  [Map #1 · 2mFo-DFc]  Not loaded yet (click 2Fo-Fc or run `density_map 2fofc`).');
    }
    lines.push('');
    if (m2 || rms2) {
        const rPos = (m2 ? m2.dmean : 0) + state.densityPosDiffSigma * (rms2 || 0.10);
        const rNeg = (m2 ? m2.dmean : 0) - state.densityNegDiffSigma * (rms2 || 0.10);
        lines.push(`  [Map #2 · mFo-DFc]   Active: +Diff=${state.isFoFcPosActive ? 'ON' : 'OFF'}, -Diff=${state.isFoFcNegActive ? 'ON' : 'OFF'}`);
        lines.push(`    Contour Levels    : +${rPos.toFixed(6)} e/Å³ (+${state.densityPosDiffSigma.toFixed(2)} σ)  /  ${rNeg.toFixed(6)} e/Å³ (-${state.densityNegDiffSigma.toFixed(2)} σ)`);
        lines.push(`    Step-Size (diff)  : ${(0.10 * (rms2 || 0.10)).toFixed(6)} e/Å³  (0.10 σ)`);
        if (m2) {
            lines.push(`    Binary CCP4 Grid  : ${m2.nc}×${m2.nr}×${m2.ns} (Mode ${m2.mode})  |  RMS=${m2.rms.toFixed(6)} e/Å³`);
        }
    } else {
        lines.push('  [Map #2 · mFo-DFc]   Not loaded yet (click ±Fo-Fc or run `density_map trimap`).');
    }
    return lines.join('\n');
}
