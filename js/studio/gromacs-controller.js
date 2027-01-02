/**
 * GROMACS Enterprise Molecular Dynamics Studio Controller
 * Dual-Runtime Architecture:
 *   1. Native Host GROMACS (`gmx`) when local server.py + gmx binary are active
 *   2. Browser-Native Pure-JS MM/MD Engine (`md-engine.js`) on static web/PWA
 *      hosts (https://carboxmol.github.io) or hosts without gmx installed.
 */
import { WATER_RESNAMES, getCarboxApiBase, hasCarboxApiBackend } from '../core/config.js';
import { escapeHtml, showToast } from '../core/dom.js';
import { convertGroToPdb } from './gro-transpiler.js';
import {
    extractPolymerAtomsFromViewer,
    parsePolymerAtomsFromPdb,
    runBrowserMdSimulation
} from './md-engine.js';

export function initGromacsStudioUI(studio) {
    const btnOpenModal = document.getElementById('btn-studio-gromacs-md');
    const modal = document.getElementById('modal-gromacs-md');
    const btnClose = document.getElementById('btn-close-gromacs-modal');
    const badgeRuntime = document.getElementById('gmx-runtime-badge');

    const inputTarget = document.getElementById('gmx-input-target');
    const selectFf = document.getElementById('gmx-select-forcefield');
    const selectWater = document.getElementById('gmx-select-water');
    const inputDist = document.getElementById('gmx-input-box-dist');
    const inputSalt = document.getElementById('gmx-input-salt');
    const selectDuration = document.getElementById('gmx-select-duration');
    const chkEm = document.getElementById('gmx-chk-em');
    const chkNvt = document.getElementById('gmx-chk-nvt');

    const btnStart = document.getElementById('btn-gmx-start-run');
    const btnSolvate = document.getElementById('btn-gmx-solvate-only');
    const btnExportScript = document.getElementById('btn-gmx-export-script');
    const btnDownloadGro = document.getElementById('btn-gmx-download-gro');
    const btnAbort = document.getElementById('btn-gmx-abort');
    const btnLoadResult = document.getElementById('btn-gmx-load-result');

    const progressContainer = document.getElementById('gmx-progress-container');
    const progressFill = document.getElementById('gmx-progress-bar-fill');
    const progressText = document.getElementById('gmx-current-stage-text');
    const progressPercent = document.getElementById('gmx-progress-percent');
    const consoleOutput = document.getElementById('gmx-console-output');
    const consoleStatus = document.getElementById('gmx-console-status');

    const trajBar = document.getElementById('gmx-trajectory-bar');
    const btnTrajPlay = document.getElementById('btn-gmx-traj-play');
    const sliderTrajFrame = document.getElementById('gmx-traj-slider');
    const lblTrajFrame = document.getElementById('gmx-traj-frame-label');

    const telemetryPanel = document.getElementById('gmx-telemetry-panel');
    const canvasEnergy = document.getElementById('gmx-chart-energy');
    const canvasRmsd = document.getElementById('gmx-chart-rmsd');
    const kpiEpot = document.getElementById('gmx-kpi-epot');
    const kpiDelta = document.getElementById('gmx-kpi-delta');
    const kpiFmax = document.getElementById('gmx-kpi-fmax');
    const kpiRmsd = document.getElementById('gmx-kpi-rmsd');
    const kpiVol = document.getElementById('gmx-kpi-vol');
    const btnExportCsv = document.getElementById('btn-gmx-export-csv');

    let activeJobId = null;
    let pollTimer = null;
    let lastResultFiles = null;
    let lastBrowserResult = null;
    let nativeGmxAvailable = false;
    let abortBrowserRun = false;
    let trajAnimPlaying = false;
    let trajAnimTimer = null;
    let currentTrajFrame = 0;

    function openModal() {
        try { studio.closeModuleInspectorModal?.(true); } catch (_) {}
        if (!modal) return;
        modal.style.display = 'flex';
        if (inputTarget && studio.currentPdbId) {
            const cleanId = studio.currentPdbId.replace(/(_SOLV|_PROCESSED|_NEWBOX|_GMX).*$/i, '').trim().toUpperCase();
            inputTarget.value = cleanId || studio.currentPdbId;
        }
        fetchRuntimeInfo();
    }

    function closeModal() {
        if (!modal) return;
        modal.style.display = 'none';
    }

    if (btnOpenModal) btnOpenModal.addEventListener('click', openModal);
    if (btnClose) btnClose.addEventListener('click', closeModal);
    if (inputTarget && btnStart) {
        inputTarget.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') {
                e.preventDefault();
                inputTarget.blur();
                btnStart.click();
            }
        });
    }
    if (modal) {
        modal.addEventListener('click', (e) => {
            if (e.target === modal) closeModal();
        });
    }
    window.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && modal && modal.style.display !== 'none') {
            closeModal();
        }
    });

    function buildClientGromacsScript(target, ff, water, dist, salt, dur) {
        const lower = target.toLowerCase();
        const nsteps = Math.max(50000, Math.round((dur || 1.0) * 500000));
        return [
            '#!/usr/bin/env bash',
            '# ==========================================================================',
            `# CarboxMol GROMACS Molecular Dynamics Pipeline — PDB ${target}`,
            `# Force Field: ${ff} | Water Model: ${water} | Box: ${dist} nm (Cubic) | NaCl: ${salt} M | Prod: ${dur} ns`,
            '# Generated by CarboxMol Web Studio (https://carboxmol.github.io/studio.html)',
            '# ==========================================================================',
            'set -euo pipefail',
            '',
            'if ! command -v gmx &> /dev/null; then',
            '  [ -f /usr/local/gromacs/bin/GMXRC ] && source /usr/local/gromacs/bin/GMXRC',
            'fi',
            'command -v gmx >/dev/null 2>&1 || { echo "ERROR: gmx not found in PATH."; exit 1; }',
            '',
            `PDB_ID="${lower}"`,
            'if [ ! -f "${PDB_ID}.pdb" ]; then',
            `  curl -fsSL "https://files.rcsb.org/download/${target}.pdb" -o "\${PDB_ID}.pdb"`,
            'fi',
            'grep "^ATOM  " "${PDB_ID}.pdb" > "${PDB_ID}_clean.pdb"',
            '',
            `gmx pdb2gmx -f "\${PDB_ID}_clean.pdb" -o processed.gro -p topol.top -water ${water} -ff ${ff} -ignh`,
            `gmx editconf -f processed.gro -o newbox.gro -c -d ${dist} -bt cubic`,
            'gmx solvate -cp newbox.gro -cs spc216.gro -o solv.gro -p topol.top',
            '',
            'cat > ions.mdp <<EOF',
            'integrator  = steep',
            'emtol       = 1000.0',
            'nsteps      = 5000',
            'cutoff-scheme = Verlet',
            'coulombtype = cutoff',
            'rcoulomb    = 1.0',
            'rvdw        = 1.0',
            'pbc         = xyz',
            'EOF',
            'gmx grompp -f ions.mdp -c solv.gro -p topol.top -o ions.tpr -maxwarn 2',
            `echo "SOL" | gmx genion -s ions.tpr -o solv_ions.gro -p topol.top -pname NA -nname CL -neutral -conc ${salt}`,
            '',
            'cat > minim.mdp <<EOF',
            'integrator  = steep',
            'emtol       = 1000.0',
            'emstep      = 0.01',
            'nsteps      = 50000',
            'cutoff-scheme = Verlet',
            'coulombtype = PME',
            'rcoulomb    = 1.0',
            'rvdw        = 1.0',
            'pbc         = xyz',
            'EOF',
            'gmx grompp -f minim.mdp -c solv_ions.gro -p topol.top -o em.tpr -maxwarn 1',
            'gmx mdrun -v -deffnm em',
            '',
            'cat > nvt.mdp <<EOF',
            'define      = -DPOSRES',
            'integrator  = md',
            'dt          = 0.002',
            'nsteps      = 50000',
            'continuation = no',
            'constraints = h-bonds',
            'cutoff-scheme = Verlet',
            'coulombtype = PME',
            'rcoulomb    = 1.0',
            'rvdw        = 1.0',
            'tcoupl      = V-rescale',
            'tc-grps     = Protein Non-Protein',
            'tau_t       = 0.1 0.1',
            'ref_t       = 300 300',
            'gen_vel     = yes',
            'gen_temp    = 300',
            'pbc         = xyz',
            'EOF',
            'gmx grompp -f nvt.mdp -c em.gro -r em.gro -p topol.top -o nvt.tpr -maxwarn 1',
            'gmx mdrun -v -deffnm nvt',
            '',
            'cat > md.mdp <<EOF',
            'integrator  = md',
            'dt          = 0.002',
            `nsteps      = ${nsteps}`,
            'continuation = yes',
            'constraints = h-bonds',
            'cutoff-scheme = Verlet',
            'coulombtype = PME',
            'rcoulomb    = 1.0',
            'rvdw        = 1.0',
            'tcoupl      = V-rescale',
            'tc-grps     = Protein Non-Protein',
            'tau_t       = 0.1 0.1',
            'ref_t       = 300 300',
            'pcoupl      = C-rescale',
            'tau_p       = 2.0',
            'ref_p       = 1.0',
            'compressibility = 4.5e-5',
            'pbc         = xyz',
            'EOF',
            'gmx grompp -f md.mdp -c nvt.gro -t nvt.cpt -p topol.top -o md.tpr -maxwarn 1',
            'gmx mdrun -v -deffnm md',
            'echo "[CarboxMol] GROMACS MD pipeline complete for ' + target + '."'
        ].join('\n');
    }

    async function fetchRuntimeInfo() {
        nativeGmxAvailable = false;
        if (hasCarboxApiBackend()) {
            try {
                const apiBase = getCarboxApiBase();
                const res = await fetch(`${apiBase}/api/gromacs/info`, { mode: apiBase ? 'cors' : 'same-origin' });
                if (res.ok) {
                    const data = await res.json();
                    if (data.is_available) {
                        nativeGmxAvailable = true;
                        if (badgeRuntime) {
                            badgeRuntime.innerHTML = `<i class="fa-solid fa-circle-check"></i> GROMACS ${escapeHtml(data.version)} (${escapeHtml(data.simd_instructions || 'Native')})`;
                            badgeRuntime.style.background = 'rgba(16, 185, 129, 0.15)';
                            badgeRuntime.style.color = '#34d399';
                            badgeRuntime.style.borderColor = 'rgba(16, 185, 129, 0.35)';
                        }
                        return;
                    }
                }
            } catch (_) {}
        }
        const tr = (k, v) => (typeof studio.t === 'function' ? studio.t(k, v) : k);
        if (badgeRuntime) {
            badgeRuntime.innerHTML = `<i class="fa-solid fa-bolt"></i> ${tr('gmx_runtime_browser')}`;
            badgeRuntime.style.background = 'rgba(16, 185, 129, 0.14)';
            badgeRuntime.style.color = '#34d399';
            badgeRuntime.style.borderColor = 'rgba(16, 185, 129, 0.35)';
        }
    }

    function stopTrajectoryPlayback() {
        const tr = (k, v) => (typeof studio.t === 'function' ? studio.t(k, v) : k);
        trajAnimPlaying = false;
        if (trajAnimTimer) {
            clearInterval(trajAnimTimer);
            trajAnimTimer = null;
        }
        if (btnTrajPlay) {
            btnTrajPlay.innerHTML = `<i class="fa-solid fa-play"></i> ${tr('gmx_btn_play')}`;
        }
    }

    function renderMdResultInViewport(pdbText, targetCode, frameCount = 1, boxEdgeA = null) {
        if (!studio.viewer) return;
        stopTrajectoryPlayback();
        const isMultiFrame = frameCount > 1 && pdbText.includes('MODEL');

        studio.loadRawStructureData(`${targetCode}_GMX`, pdbText, 'pdb');
        studio.viewer.clear();

        if (isMultiFrame && typeof studio.viewer.addModelsAsFrames === 'function') {
            studio.viewer.addModelsAsFrames(pdbText, 'pdb');
        } else {
            studio.viewer.addModel(pdbText, 'pdb');
        }

        // Disable heavy depth fog so the full simulation cell & protein render crisply
        studio.depthCueingEnabled = false;
        const btnFog = document.getElementById('btn-studio-depthfog');
        if (btnFog) btnFog.classList.remove('active');
        const sliderFog = document.getElementById('studio-contrast-range');
        if (sliderFog) sliderFog.value = 0;
        const fogVal = document.getElementById('studio-contrast-val');
        if (fogVal) fogVal.textContent = typeof studio.t === 'function' ? studio.t('contrast_off') : 'Off (0%)';

        // 1. Protein Macromolecule: Secondary Structure Cartoon + Sticks
        studio.viewer.setStyle({ hetflag: false }, {
            cartoon: { color: 'spectrum', opacity: 0.96, thickness: 0.35 },
            stick: { radius: 0.12, colorscheme: 'Jmol', opacity: 0.72 }
        });

        // 2. Explicit Solvent Box (SOL/HOH/OW): Subtle translucent aqueous cloud
        const solventSel = { resn: ['SOL', 'HOH', 'WAT', 'TIP3', 'TIP4', 'SPC'] };
        studio.viewer.setStyle(solventSel, {
            sphere: { radius: 0.36, color: '#38bdf8', opacity: 0.24 }
        });

        // 3. Physiological Na+ / Cl- Ions
        studio.viewer.setStyle({ resn: ['NA', 'SOD', 'Na', 'NA+'] }, {
            sphere: { radius: 1.05, color: '#a855f7', opacity: 0.95 }
        });
        studio.viewer.setStyle({ resn: ['CL', 'CLA', 'Cl', 'CL-'] }, {
            sphere: { radius: 1.25, color: '#22c55e', opacity: 0.95 }
        });

        // 4. Draw exact Periodic Cubic Box Wireframe
        if (typeof studio.viewer.addUnitCell === 'function') {
            try { studio.viewer.addUnitCell(studio.viewer.getModel(0), { box: { color: '#38bdf8', linewidth: 1.4, opacity: 0.65 } }); } catch (_) {}
        }
        if (boxEdgeA && boxEdgeA > 5) {
            const L = boxEdgeA;
            const corners = [
                [0, 0, 0], [L, 0, 0], [L, L, 0], [0, L, 0],
                [0, 0, L], [L, 0, L], [L, L, L], [0, L, L]
            ];
            const edges = [
                [0, 1], [1, 2], [2, 3], [3, 0],
                [4, 5], [5, 6], [6, 7], [7, 4],
                [0, 4], [1, 5], [2, 6], [3, 7]
            ];
            edges.forEach(([i, j]) => {
                studio.viewer.addCylinder({
                    start: { x: corners[i][0], y: corners[i][1], z: corners[i][2] },
                    end: { x: corners[j][0], y: corners[j][1], z: corners[j][2] },
                    radius: 0.14,
                    color: '#38bdf8',
                    opacity: 0.55
                });
            });
        }

        studio.viewer.zoomTo({ hetflag: false }, 600);
        studio.viewer.render();

        if (trajBar && sliderTrajFrame && lblTrajFrame) {
            const tr = (k, v) => (typeof studio.t === 'function' ? studio.t(k, v) : k);
            if (isMultiFrame) {
                trajBar.style.display = 'flex';
                sliderTrajFrame.min = '0';
                sliderTrajFrame.max = String(frameCount - 1);
                sliderTrajFrame.value = '0';
                currentTrajFrame = 0;
                lblTrajFrame.textContent = tr('gmx_frame_fmt', { cur: 1, tot: frameCount });
            } else {
                trajBar.style.display = 'none';
            }
        }
    }

    if (sliderTrajFrame) {
        sliderTrajFrame.addEventListener('input', () => {
            const tr = (k, v) => (typeof studio.t === 'function' ? studio.t(k, v) : k);
            const idx = parseInt(sliderTrajFrame.value, 10) || 0;
            currentTrajFrame = idx;
            const total = (parseInt(sliderTrajFrame.max, 10) || 0) + 1;
            if (lblTrajFrame) lblTrajFrame.textContent = tr('gmx_frame_fmt', { cur: idx + 1, tot: total });
            if (studio.viewer && typeof studio.viewer.setFrame === 'function') {
                studio.viewer.setFrame(idx);
                studio.viewer.render();
            }
        });
    }

    if (btnTrajPlay) {
        btnTrajPlay.addEventListener('click', () => {
            const tr = (k, v) => (typeof studio.t === 'function' ? studio.t(k, v) : k);
            if (!studio.viewer || !sliderTrajFrame) return;
            const total = (parseInt(sliderTrajFrame.max, 10) || 0) + 1;
            if (total <= 1) return;
            if (trajAnimPlaying) {
                stopTrajectoryPlayback();
                return;
            }
            trajAnimPlaying = true;
            btnTrajPlay.innerHTML = `<i class="fa-solid fa-pause"></i> ${tr('gmx_btn_pause')}`;
            trajAnimTimer = setInterval(() => {
                currentTrajFrame = (currentTrajFrame + 1) % total;
                sliderTrajFrame.value = String(currentTrajFrame);
                if (lblTrajFrame) lblTrajFrame.textContent = tr('gmx_frame_fmt', { cur: currentTrajFrame + 1, tot: total });
                if (studio.viewer && typeof studio.viewer.setFrame === 'function') {
                    studio.viewer.setFrame(currentTrajFrame);
                    studio.viewer.render();
                }
            }, 220);
        });
    }

    function drawSeriesPlot(canvas, { title, xLabel, yLabel, series, ySuffix = '', refLine = null }) {
        if (!canvas || !canvas.getContext) return;
        const dpr = Math.min(2, window.devicePixelRatio || 1);
        const cssW = Math.max(260, canvas.clientWidth || 400);
        const cssH = 148;
        canvas.width = Math.round(cssW * dpr);
        canvas.height = Math.round(cssH * dpr);
        const ctx = canvas.getContext('2d');
        ctx.scale(dpr, dpr);

        ctx.fillStyle = '#040914';
        ctx.fillRect(0, 0, cssW, cssH);

        const padL = 52, padR = 14, padT = 24, padB = 24;
        const w = cssW - padL - padR;
        const h = cssH - padT - padB;

        // Title
        ctx.fillStyle = '#cbd5e1';
        ctx.font = '700 10.5px Inter, system-ui, sans-serif';
        ctx.textAlign = 'left';
        ctx.fillText(title, padL, 14);

        const allPts = series.flatMap(s => s.points || []);
        if (allPts.length < 2) {
            ctx.fillStyle = '#64748b';
            ctx.font = '11px JetBrains Mono, monospace';
            ctx.textAlign = 'center';
            ctx.fillText('Awaiting simulation samples...', padL + w * 0.5, padT + h * 0.52);
            return;
        }

        let xMin = Infinity, xMax = -Infinity, yMin = Infinity, yMax = -Infinity;
        for (const p of allPts) {
            if (p.x < xMin) xMin = p.x;
            if (p.x > xMax) xMax = p.x;
            if (p.y < yMin) yMin = p.y;
            if (p.y > yMax) yMax = p.y;
        }
        if (refLine !== null && Number.isFinite(refLine)) {
            if (refLine < yMin) yMin = refLine;
            if (refLine > yMax) yMax = refLine;
        }
        if (xMax === xMin) xMax = xMin + 1;
        if (Math.abs(yMax - yMin) < 1e-6) { yMin -= 1; yMax += 1; }
        const yPad = (yMax - yMin) * 0.12;
        yMin -= yPad; yMax += yPad;

        const mapX = (x) => padL + ((x - xMin) / (xMax - xMin)) * w;
        const mapY = (y) => padT + h - ((y - yMin) / (yMax - yMin)) * h;

        // Gridlines & Y labels
        ctx.strokeStyle = 'rgba(148, 163, 184, 0.13)';
        ctx.lineWidth = 1;
        ctx.fillStyle = '#64748b';
        ctx.font = '9.5px JetBrains Mono, monospace';
        ctx.textAlign = 'right';
        for (let t = 0; t <= 3; t++) {
            const frac = t / 3;
            const yVal = yMin + (1 - frac) * (yMax - yMin);
            const py = padT + frac * h;
            ctx.beginPath();
            ctx.moveTo(padL, py);
            ctx.lineTo(padL + w, py);
            ctx.stroke();
            const lbl = Math.abs(yVal) >= 1000 ? `${(yVal / 1000).toFixed(1)}k` : (Math.abs(yVal) >= 10 ? yVal.toFixed(0) : yVal.toFixed(2));
            ctx.fillText(lbl + ySuffix, padL - 5, py + 3);
        }

        // Axes border
        ctx.strokeStyle = 'rgba(148, 163, 184, 0.25)';
        ctx.beginPath();
        ctx.moveTo(padL, padT);
        ctx.lineTo(padL, padT + h);
        ctx.lineTo(padL + w, padT + h);
        ctx.stroke();

        // X axis labels
        ctx.textAlign = 'left';
        ctx.fillText(`${xMin.toFixed(0)} ${xLabel}`, padL, cssH - 6);
        ctx.textAlign = 'right';
        ctx.fillText(`${xMax.toFixed(0)} ${xLabel}`, padL + w, cssH - 6);
        ctx.textAlign = 'center';
        ctx.fillStyle = '#94a3b8';
        ctx.fillText(yLabel, padL + w * 0.5, cssH - 6);

        // Optional dashed reference line
        if (refLine !== null && Number.isFinite(refLine)) {
            const ry = mapY(refLine);
            ctx.save();
            ctx.setLineDash([4, 4]);
            ctx.strokeStyle = 'rgba(245, 158, 11, 0.55)';
            ctx.beginPath();
            ctx.moveTo(padL, ry);
            ctx.lineTo(padL + w, ry);
            ctx.stroke();
            ctx.restore();
        }

        // Draw series curves
        series.forEach((s) => {
            const pts = s.points || [];
            if (pts.length < 2) return;
            if (s.fill) {
                const grad = ctx.createLinearGradient(0, padT, 0, padT + h);
                grad.addColorStop(0, s.fill);
                grad.addColorStop(1, 'rgba(0,0,0,0)');
                ctx.beginPath();
                ctx.moveTo(mapX(pts[0].x), padT + h);
                pts.forEach(p => ctx.lineTo(mapX(p.x), mapY(p.y)));
                ctx.lineTo(mapX(pts[pts.length - 1].x), padT + h);
                ctx.closePath();
                ctx.fillStyle = grad;
                ctx.fill();
            }
            ctx.beginPath();
            pts.forEach((p, idx) => {
                const px = mapX(p.x), py = mapY(p.y);
                if (idx === 0) ctx.moveTo(px, py);
                else ctx.lineTo(px, py);
            });
            ctx.strokeStyle = s.color;
            ctx.lineWidth = s.width || 2;
            ctx.stroke();
        });

        // Legend in top-right
        let lx = padL + w;
        ctx.font = '600 9.5px Inter, system-ui, sans-serif';
        for (let i = series.length - 1; i >= 0; i--) {
            const s = series[i];
            const tw = ctx.measureText(s.label).width;
            lx -= tw;
            ctx.fillStyle = s.color;
            ctx.textAlign = 'left';
            ctx.fillText(s.label, lx, 14);
            lx -= 12;
        }
    }

    function updateTelemetryCharts(energyHistory = [], nvtHistory = [], boxVolNm3 = null) {
        if (!telemetryPanel) return;
        if (!energyHistory.length && !nvtHistory.length) return;
        telemetryPanel.style.display = 'flex';

        if (energyHistory.length) {
            const first = energyHistory[0];
            const last = energyHistory[energyHistory.length - 1];
            const delta = last.epot - first.epot;
            if (kpiEpot) kpiEpot.textContent = `${last.epot.toFixed(0)} kJ/mol`;
            if (kpiDelta) {
                kpiDelta.textContent = `${delta >= 0 ? '+' : ''}${delta.toFixed(0)} kJ/mol`;
                kpiDelta.style.color = delta <= 0 ? '#34d399' : '#fbbf24';
            }
            if (kpiFmax) kpiFmax.textContent = `${last.fmax.toFixed(0)} kJ/mol/nm`;
        }
        const latestRmsd = nvtHistory.length
            ? nvtHistory[nvtHistory.length - 1]
            : (energyHistory.length ? energyHistory[energyHistory.length - 1] : null);
        if (kpiRmsd && latestRmsd) {
            const ca = Number.isFinite(latestRmsd.caRmsd) ? latestRmsd.caRmsd : latestRmsd.rmsd;
            kpiRmsd.textContent = `${latestRmsd.rmsd.toFixed(3)} Å (Cα ${ca.toFixed(3)} Å)`;
        }
        if (kpiVol && Number.isFinite(boxVolNm3)) {
            kpiVol.textContent = `${boxVolNm3.toFixed(1)} nm³`;
        }

        const tr = (k, v) => (typeof studio.t === 'function' ? studio.t(k, v) : k);
        drawSeriesPlot(canvasEnergy, {
            title: tr('gmx_chart_epot'),
            xLabel: 'step',
            yLabel: 'E_pot (kJ/mol)',
            series: [{
                label: 'E_pot',
                color: '#38bdf8',
                fill: 'rgba(56, 189, 248, 0.22)',
                points: energyHistory.map(p => ({ x: p.step, y: p.epot }))
            }]
        });

        const rmsdSource = nvtHistory.length >= 2
            ? nvtHistory.map(p => ({ x: p.timePs, heavy: p.rmsd, ca: Number.isFinite(p.caRmsd) ? p.caRmsd : p.rmsd }))
            : energyHistory.map(p => ({ x: p.step, heavy: p.rmsd, ca: Number.isFinite(p.caRmsd) ? p.caRmsd : p.rmsd }));

        drawSeriesPlot(canvasRmsd, {
            title: nvtHistory.length >= 2 ? tr('gmx_chart_nvt') : tr('gmx_chart_em_rmsd'),
            xLabel: nvtHistory.length >= 2 ? 'ps' : 'step',
            yLabel: 'RMSD (Å)',
            ySuffix: ' Å',
            series: [
                {
                    label: 'Heavy',
                    color: '#10b981',
                    fill: 'rgba(16, 185, 129, 0.18)',
                    points: rmsdSource.map(p => ({ x: p.x, y: p.heavy }))
                },
                {
                    label: 'Cα',
                    color: '#a855f7',
                    width: 1.7,
                    points: rmsdSource.map(p => ({ x: p.x, y: p.ca }))
                }
            ]
        });
    }

    if (btnExportCsv) {
        btnExportCsv.addEventListener('click', () => {
            if (!lastBrowserResult) {
                showToast('Run a simulation first to export telemetry CSV.', 'warning');
                return;
            }
            const lines = ['stage,index,time_ps,epot_kj_mol,fmax_kj_mol_nm,temp_k,rmsd_angstrom,ca_rmsd_angstrom'];
            (lastBrowserResult.energyHistory || []).forEach(p => {
                lines.push(`EM,${p.step},0,${p.epot.toFixed(2)},${p.fmax.toFixed(2)},,${p.rmsd.toFixed(4)},${(p.caRmsd ?? p.rmsd).toFixed(4)}`);
            });
            (lastBrowserResult.nvtHistory || []).forEach(p => {
                lines.push(`NVT,${p.frame},${p.timePs.toFixed(2)},${p.epot.toFixed(2)},,${p.tempK.toFixed(2)},${p.rmsd.toFixed(4)},${(p.caRmsd ?? p.rmsd).toFixed(4)}`);
            });
            const blob = new Blob([lines.join('\n') + '\n'], { type: 'text/csv;charset=utf-8' });
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = `${lastBrowserResult.pdbId.toLowerCase()}_md_telemetry.csv`;
            a.click();
            URL.revokeObjectURL(url);
            showToast(`Exported MD telemetry: ${a.download}`, 'success');
        });
    }

    if (btnDownloadGro) {
        btnDownloadGro.addEventListener('click', () => {
            if (!lastBrowserResult || !lastBrowserResult.groText) {
                showToast('Run a simulation first to generate a .gro coordinate file.', 'warning');
                return;
            }
            const blob = new Blob([lastBrowserResult.groText], { type: 'text/plain;charset=utf-8' });
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = `${lastBrowserResult.pdbId.toLowerCase()}_carboxmol_md.gro`;
            a.click();
            URL.revokeObjectURL(url);
            showToast(`Downloaded ${a.download}`, 'success');
        });
    }

    if (btnExportScript) {
        btnExportScript.addEventListener('click', async () => {
            const target = (inputTarget.value || studio.currentPdbId || '1AKI').trim().toUpperCase();
            const ff = selectFf ? selectFf.value : 'amber99sb-ildn';
            const water = selectWater ? selectWater.value : 'spce';
            const dist = parseFloat(inputDist ? inputDist.value : 1.0) || 1.0;
            const salt = parseFloat(inputSalt ? inputSalt.value : 0.15) || 0.15;
            const dur = parseFloat(selectDuration ? selectDuration.value : 1.0) || 1.0;

            try {
                btnExportScript.disabled = true;
                btnExportScript.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Generating...';
                let scriptText = '';
                let scriptFilename = `carboxmol_gmx_${target.toLowerCase()}.sh`;
                if (hasCarboxApiBackend() && nativeGmxAvailable) {
                    try {
                        const apiBase = getCarboxApiBase();
                        const res = await fetch(`${apiBase}/api/gromacs/script`, {
                            method: 'POST',
                            mode: apiBase ? 'cors' : 'same-origin',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({
                                pdb_id: target,
                                forcefield: ff,
                                water_model: water,
                                box_clearance_nm: dist,
                                salt_conc: salt,
                                duration_ns: dur
                            })
                        });
                        if (res.ok) {
                            const data = await res.json();
                            scriptText = data.script || '';
                            if (data.filename) scriptFilename = data.filename;
                        }
                    } catch (_) {}
                }
                if (!scriptText) {
                    scriptText = buildClientGromacsScript(target, ff, water, dist, salt, dur);
                }
                const blob = new Blob([scriptText], { type: 'text/x-sh;charset=utf-8' });
                const url = URL.createObjectURL(blob);
                const a = document.createElement('a');
                a.href = url;
                a.download = scriptFilename;
                a.click();
                URL.revokeObjectURL(url);
                showToast(`Exported GROMACS script: ${a.download}`, 'success');
            } catch (err) {
                showToast(`Failed generating script: ${err.message}`, 'error');
            } finally {
                btnExportScript.disabled = false;
                btnExportScript.innerHTML = '<i class="fa-solid fa-download"></i> Export Script (.sh)';
            }
        });
    }

    function startPolling(jobId) {
        activeJobId = jobId;
        if (pollTimer) clearInterval(pollTimer);
        if (progressContainer) progressContainer.style.display = 'flex';
        if (btnAbort) btnAbort.style.display = 'inline-flex';
        if (btnStart) btnStart.disabled = true;
        if (btnSolvate) btnSolvate.disabled = true;
        if (consoleStatus) consoleStatus.textContent = 'Running...';

        pollTimer = setInterval(async () => {
            try {
                const apiBase = getCarboxApiBase();
                const res = await fetch(`${apiBase}/api/gromacs/status/${jobId}`, { mode: apiBase ? 'cors' : 'same-origin' });
                if (!res.ok) return;
                const data = await res.json();

                if (progressFill) progressFill.style.width = `${data.progress_percent || 0}%`;
                if (progressPercent) progressPercent.textContent = `${data.progress_percent || 0}%`;
                if (progressText) progressText.textContent = data.current_stage || 'Simulating...';

                if (consoleOutput && data.logs && data.logs.length) {
                    consoleOutput.textContent = data.logs.join('\n');
                    consoleOutput.scrollTop = consoleOutput.scrollHeight;
                }

                if (data.status === 'SUCCESS') {
                    clearInterval(pollTimer);
                    pollTimer = null;
                    lastResultFiles = data.result_files || {};
                    if (consoleStatus) {
                        consoleStatus.textContent = `Completed in ${data.elapsed_seconds}s`;
                        consoleStatus.style.color = '#34d399';
                    }
                    if (btnAbort) btnAbort.style.display = 'none';
                    if (btnLoadResult) btnLoadResult.style.display = 'inline-flex';
                    if (btnStart) btnStart.disabled = false;
                    if (btnSolvate) btnSolvate.disabled = false;
                    showToast('GROMACS Simulation Completed Successfully!', 'success');
                } else if (data.status === 'FAILED' || data.status === 'ABORTED') {
                    clearInterval(pollTimer);
                    pollTimer = null;
                    if (consoleStatus) {
                        consoleStatus.textContent = data.status === 'ABORTED' ? 'Cancelled' : 'Failed';
                        consoleStatus.style.color = '#f87171';
                    }
                    if (btnAbort) btnAbort.style.display = 'none';
                    if (btnStart) btnStart.disabled = false;
                    if (btnSolvate) btnSolvate.disabled = false;
                    showToast(`Simulation ended: ${data.error || 'Aborted by user'}`, 'warning');
                }
            } catch (e) {
                console.error('Poll error:', e);
            }
        }, 1000);
    }

    async function runInBrowserPipeline(target, ff, water, dist, salt, stages) {
        abortBrowserRun = false;
        lastBrowserResult = null;
        lastResultFiles = null;
        if (progressContainer) progressContainer.style.display = 'flex';
        if (progressFill) progressFill.style.width = '5%';
        if (progressPercent) progressPercent.textContent = '5%';
        if (progressText) progressText.textContent = 'Preparing structure coordinates...';
        if (btnAbort) btnAbort.style.display = 'inline-flex';
        if (btnLoadResult) btnLoadResult.style.display = 'none';
        if (btnDownloadGro) btnDownloadGro.style.display = 'none';
        if (btnExportCsv) btnExportCsv.style.display = 'none';
        if (telemetryPanel) telemetryPanel.style.display = 'none';
        if (btnStart) btnStart.disabled = true;
        if (btnSolvate) btnSolvate.disabled = true;
        if (consoleStatus) {
            consoleStatus.textContent = 'Running (Browser MM/MD)...';
            consoleStatus.style.color = '#38bdf8';
        }
        if (consoleOutput) consoleOutput.textContent = '';

        const appendLog = (line) => {
            if (!consoleOutput) return;
            consoleOutput.textContent += (consoleOutput.textContent ? '\n' : '') + line;
            consoleOutput.scrollTop = consoleOutput.scrollHeight;
        };

        try {
            const loadedClean = String(studio.currentPdbId || '').replace(/(_SOLV|_PROCESSED|_NEWBOX|_GMX).*$/i, '').trim().toUpperCase();
            let atoms = [];

            if (loadedClean === target && studio.viewer) {
                atoms = extractPolymerAtomsFromViewer(studio.viewer);
            }
            if (atoms.length < 3 && loadedClean === target && studio.currentModelData) {
                atoms = parsePolymerAtomsFromPdb(studio.currentModelData);
            }
            if (atoms.length < 3 && /^[A-Z0-9]{4}$/.test(target)) {
                appendLog(`[CarboxMol MM/MD] Fetching structure ${target} from RCSB PDB...`);
                const resp = await fetch(`https://files.rcsb.org/download/${target}.pdb`, { mode: 'cors' });
                if (!resp.ok) throw new Error(`Could not fetch ${target}.pdb from RCSB (HTTP ${resp.status})`);
                const pdbRaw = await resp.text();
                atoms = parsePolymerAtomsFromPdb(pdbRaw);
            }
            if (atoms.length < 3 && studio.viewer) {
                atoms = extractPolymerAtomsFromViewer(studio.viewer);
            }
            if (atoms.length < 3) {
                throw new Error(`No polymer protein coordinates available for ${target}. Load a PDB structure first.`);
            }

            const result = await runBrowserMdSimulation({
                pdbId: target,
                atoms,
                forcefield: ff,
                waterModel: water,
                boxMarginNm: dist,
                saltConcM: salt,
                runEm: stages.includes('em'),
                runNvt: stages.includes('nvt'),
                onProgress: (pct, label) => {
                    if (progressFill) progressFill.style.width = `${pct}%`;
                    if (progressPercent) progressPercent.textContent = `${pct}%`;
                    if (progressText) progressText.textContent = label;
                },
                onLog: appendLog,
                onTelemetry: ({ energyHistory, nvtHistory, boxVolNm3 }) => {
                    updateTelemetryCharts(energyHistory, nvtHistory, boxVolNm3);
                },
                shouldAbort: () => abortBrowserRun
            });

            lastBrowserResult = result;
            updateTelemetryCharts(result.energyHistory, result.nvtHistory, result.boxVolNm3);
            if (consoleStatus) {
                consoleStatus.textContent = `Completed in ${result.elapsedSec}s (RMSD ${result.finalRmsd.toFixed(3)} Å)`;
                consoleStatus.style.color = '#34d399';
            }
            if (btnLoadResult) btnLoadResult.style.display = 'inline-flex';
            if (btnDownloadGro) btnDownloadGro.style.display = 'inline-flex';
            if (btnExportCsv) btnExportCsv.style.display = 'inline-flex';
            showToast(`GROMACS MM/MD complete for ${target} (${result.frameCount} frame${result.frameCount > 1 ? 's' : ''}) — click "Load 3D Simulation Result"`, 'success');
        } catch (err) {
            const aborted = String(err.message || '').toLowerCase().includes('abort');
            appendLog(`[${aborted ? 'ABORTED' : 'ERROR'}] ${err.message}`);
            if (consoleStatus) {
                consoleStatus.textContent = aborted ? 'Cancelled' : 'Error';
                consoleStatus.style.color = '#f87171';
            }
            showToast(aborted ? 'Simulation aborted by user' : `Simulation error: ${err.message}`, aborted ? 'warning' : 'error');
        } finally {
            if (btnAbort) btnAbort.style.display = 'none';
            if (btnStart) btnStart.disabled = false;
            if (btnSolvate) btnSolvate.disabled = false;
        }
    }

    async function launchGromacsJob(stages) {
        let target = (inputTarget.value || studio.currentPdbId || '1AKI').trim().toUpperCase();
        target = target.replace(/(_SOLV|_PROCESSED|_NEWBOX|_GMX).*$/i, '');
        if (!target) target = '1AKI';
        const ff = selectFf ? selectFf.value : 'amber99sb-ildn';
        const water = selectWater ? selectWater.value : 'spce';
        const dist = parseFloat(inputDist ? inputDist.value : 1.0) || 1.0;
        const salt = parseFloat(inputSalt ? inputSalt.value : 0.15) || 0.15;
        const dur = parseFloat(selectDuration ? selectDuration.value : 1.0) || 1.0;

        // If native host GROMACS is not present (e.g. static web/PWA or host without gmx), run Browser MM/MD directly
        if (!hasCarboxApiBackend() || !nativeGmxAvailable) {
            await runInBrowserPipeline(target, ff, water, dist, salt, stages);
            return;
        }

        const isProcessedModel = studio.currentPdbId && /(_SOLV|_PROCESSED|_NEWBOX|_GMX)/i.test(studio.currentPdbId);
        const isGromacsText = studio.currentModelData && (studio.currentModelData.includes('Converted from GROMACS') || studio.currentModelData.includes(' SOL ') || studio.currentModelData.includes(' OW '));
        const modelPayload = (isProcessedModel || isGromacsText) ? '' : (studio.currentModelData || '');

        if (consoleOutput) consoleOutput.textContent = `[CarboxMol GROMACS] Launching native GROMACS MD pipeline for ${target}...\n`;
        if (btnLoadResult) btnLoadResult.style.display = 'none';

        try {
            const apiBase = getCarboxApiBase();
            const res = await fetch(`${apiBase}/api/gromacs/run`, {
                method: 'POST',
                mode: apiBase ? 'cors' : 'same-origin',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    pdb_id: target,
                    pdb_text: modelPayload,
                    forcefield: ff,
                    water_model: water,
                    box_clearance_nm: dist,
                    salt_conc: salt,
                    duration_ns: dur,
                    stages
                })
            });
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
            const data = await res.json();
            startPolling(data.job_id);
        } catch (err) {
            // Automatic failover to Browser MM/MD Engine if local daemon disconnects
            await runInBrowserPipeline(target, ff, water, dist, salt, stages);
        }
    }

    if (btnStart) {
        btnStart.addEventListener('click', () => {
            const stages = [];
            if (!chkEm || chkEm.checked) stages.push('em');
            if (chkNvt && chkNvt.checked) stages.push('nvt');
            launchGromacsJob(stages);
        });
    }

    if (btnSolvate) {
        btnSolvate.addEventListener('click', () => {
            launchGromacsJob([]);
        });
    }

    if (btnAbort) {
        btnAbort.addEventListener('click', async () => {
            abortBrowserRun = true;
            if (!activeJobId) return;
            try {
                const apiBase = getCarboxApiBase();
                await fetch(`${apiBase}/api/gromacs/cancel`, {
                    method: 'POST',
                    mode: apiBase ? 'cors' : 'same-origin',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ job_id: activeJobId })
                });
                showToast('Sent abort signal to GROMACS runner', 'info');
            } catch (_) {
                showToast('Aborted simulation run', 'info');
            }
        });
    }

    if (btnLoadResult) {
        btnLoadResult.addEventListener('click', async () => {
            // 1. Browser MM/MD result path (instant zero-latency WebGL load)
            if (lastBrowserResult && lastBrowserResult.pdbText) {
                renderMdResultInViewport(
                    lastBrowserResult.pdbText,
                    lastBrowserResult.pdbId,
                    lastBrowserResult.frameCount,
                    lastBrowserResult.boxEdgeA
                );
                closeModal();
                showToast(
                    `Loaded ${lastBrowserResult.pdbId} MD Box (${lastBrowserResult.boxEdgeNm.toFixed(2)} nm · ${lastBrowserResult.waterCount} waters · ${lastBrowserResult.naCount} Na⁺ / ${lastBrowserResult.clCount} Cl⁻)`,
                    'success'
                );
                return;
            }

            // 2. Native backend GROMACS result path
            if (!activeJobId || !lastResultFiles) return;
            const fileToLoad = lastResultFiles.trajectory_pdb || lastResultFiles.nvt_gro || lastResultFiles.em_gro || lastResultFiles.solv_gro || lastResultFiles.box_gro;
            if (!fileToLoad) {
                showToast('No coordinate output found to load', 'warning');
                return;
            }
            try {
                btnLoadResult.disabled = true;
                btnLoadResult.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Loading...';
                const apiBase = getCarboxApiBase();
                const res = await fetch(`${apiBase}/api/gromacs/file/${activeJobId}/${fileToLoad}`, { mode: apiBase ? 'cors' : 'same-origin' });
                if (!res.ok) throw new Error(`HTTP ${res.status}`);
                const rawData = await res.text();
                const targetCode = (inputTarget.value || studio.currentPdbId || 'GMX').replace(/(_SOLV|_PROCESSED|_NEWBOX|_GMX).*$/i, '').toUpperCase();
                const displayData = fileToLoad.toLowerCase().endsWith('.gro') ? convertGroToPdb(rawData) : rawData;
                const frameCount = (displayData.match(/^MODEL\s+/gm) || []).length || 1;
                renderMdResultInViewport(displayData, targetCode, frameCount, null);
                closeModal();
                showToast(`Loaded GROMACS simulation: ${fileToLoad} (Protein centered & Solvation Cell active)`, 'success');
            } catch (err) {
                showToast(`Error loading simulation into 3D: ${err.message}`, 'error');
            } finally {
                btnLoadResult.disabled = false;
                btnLoadResult.innerHTML = '<i class="fa-solid fa-cube"></i> Load 3D Simulation Result';
            }
        });
    }

    if (typeof studio.onLanguageChange === 'function') {
        studio.onLanguageChange(() => {
            const tr = (k, v) => (typeof studio.t === 'function' ? studio.t(k, v) : k);
            if (badgeRuntime && !nativeGmxAvailable) {
                badgeRuntime.innerHTML = `<i class="fa-solid fa-bolt"></i> ${tr('gmx_runtime_browser')}`;
            }
            if (btnTrajPlay) {
                btnTrajPlay.innerHTML = trajAnimPlaying
                    ? `<i class="fa-solid fa-pause"></i> ${tr('gmx_btn_pause')}`
                    : `<i class="fa-solid fa-play"></i> ${tr('gmx_btn_play')}`;
            }
            if (lblTrajFrame && sliderTrajFrame) {
                const total = (parseInt(sliderTrajFrame.max, 10) || 0) + 1;
                lblTrajFrame.textContent = tr('gmx_frame_fmt', { cur: currentTrajFrame + 1, tot: total });
            }
            if (lastBrowserResult && (lastBrowserResult.energyHistory?.length || lastBrowserResult.nvtHistory?.length)) {
                updateTelemetryCharts(lastBrowserResult.energyHistory || [], lastBrowserResult.nvtHistory || [], lastBrowserResult.boxVolumeNm3);
            }
        });
    }

    return { openModal, closeModal };
}
