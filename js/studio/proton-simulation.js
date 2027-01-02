/**
 * Interactive Proton Transfer PES Simulation & Validation Engine
 */
import { getCarboxApiBase, hasCarboxApiBackend } from '../core/config.js';
import { escapeHtml, safeSet, showToast } from '../core/dom.js';
import { evaluateProtonationModelCarbox } from './carbox-engine.js?v=1.0.0';

export function createProtonSimulationEngine(studio) {
    // ─── Carbox & CarboxMol Interactive Proton Transfer Simulation ─────────
    let currentProtonSimData = null;
    let protonSimAnimationId = null;
    let protonSimStopTimer = null;
    let simProton3dShape = null;
    let currentProtonTransferDirection = 'forward';

    async function runInteractiveProtonSimulation(overrideDirection) {
        if (overrideDirection && typeof overrideDirection === 'string') {
            currentProtonTransferDirection = overrideDirection;
        }
        let o1 = null, o2 = null, lbl1 = 'O1', lbl2 = 'O2';
        let resn1 = 'ASP', resi1 = 1, chain1 = 'A';
        let resn2 = 'GLU', resi2 = 2, chain2 = 'A';

        // 1. If user picked two atoms
        if (studio.pickedAtoms && studio.pickedAtoms.length >= 2) {
            const a1 = studio.pickedAtoms[0], a2 = studio.pickedAtoms[1];
            o1 = [Number(a1.x), Number(a1.y), Number(a1.z)];
            o2 = [Number(a2.x), Number(a2.y), Number(a2.z)];
            lbl1 = `${a1.resn}${a1.resi}:${a1.atom}`;
            lbl2 = `${a2.resn}${a2.resi}:${a2.atom}`;
            resn1 = a1.resn || 'ASP'; resi1 = a1.resi || 1; chain1 = a1.chain || 'A';
            resn2 = a2.resn || 'GLU'; resi2 = a2.resi || 2; chain2 = a2.chain || 'A';
        } else if (studio.discoveredPairs && studio.discoveredPairs.length && studio.discoveredPairs[studio.activePairIdx]) {
            const p = studio.discoveredPairs[studio.activePairIdx];
            if (p.bestO1 && p.bestO2) {
                o1 = [Number(p.bestO1.x), Number(p.bestO1.y), Number(p.bestO1.z)];
                o2 = [Number(p.bestO2.x), Number(p.bestO2.y), Number(p.bestO2.z)];
            } else {
                o1 = [0.0, 0.0, 0.0];
                o2 = [Number(p.distance || 2.45), 0.0, 0.0];
            }
            const o1Atom = (p.bestO1 && p.bestO1.atom) || p.atom1 || 'OD2';
            const o2Atom = (p.bestO2 && p.bestO2.atom) || p.atom2 || 'OE2';
            lbl1 = `${p.resn1 || 'ASP'}${p.resi1}:${o1Atom}`;
            lbl2 = `${p.resn2 || 'GLU'}${p.resi2}:${o2Atom}`;
            resn1 = p.resn1 || 'ASP'; resi1 = p.resi1 || 1; chain1 = p.chain1 || 'A';
            resn2 = p.resn2 || 'GLU'; resi2 = p.resi2 || 2; chain2 = p.chain2 || 'A';
        } else {
            o1 = [0.0, 0.0, 0.0];
            o2 = [2.45, 0.0, 0.0];
            lbl1 = 'ASP25:OD2';
            lbl2 = 'GLU102:OE2';
        }

        // If reverse direction, swap donor and acceptor mouths
        if (currentProtonTransferDirection === 'reverse') {
            const tmpO = o1; o1 = o2; o2 = tmpO;
            const tmpLbl = lbl1; lbl1 = lbl2; lbl2 = tmpLbl;
            const tmpResn = resn1; resn1 = resn2; resn2 = tmpResn;
            const tmpResi = resi1; resi1 = resi2; resi2 = tmpResi;
            const tmpChain = chain1; chain1 = chain2; chain2 = tmpChain;
        }

        const dist = Math.hypot(o2[0] - o1[0], o2[1] - o1[1], o2[2] - o1[2]);
        const arrow = currentProtonTransferDirection === 'reverse' ? '←' : '→';
        const donorTag = studio.currentLanguage === 'az' ? 'Verən' : (studio.currentLanguage === 'he' ? 'תורם' : 'Donor');
        const accTag = studio.currentLanguage === 'az' ? 'Alan' : (studio.currentLanguage === 'he' ? 'קולט' : 'Acceptor');
        showToast(`Proton PES [${currentProtonTransferDirection.toUpperCase()}]: ${lbl1} (${donorTag}) ${arrow} ${lbl2} (${accTag}), d = ${dist.toFixed(2)} Å`, 'info');

        let simData = null;
        let evalData = null;

        if (hasCarboxApiBackend()) {
            try {
                const apiBase = getCarboxApiBase();
                const simResp = await fetch(`${apiBase}/api/protonation/simulate`, {
                    method: 'POST',
                    mode: apiBase ? 'cors' : 'same-origin',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        coord_o1: o1,
                        coord_o2: o2,
                        donor_label: lbl1,
                        acceptor_label: lbl2,
                        direction: currentProtonTransferDirection,
                        num_steps: 40
                    })
                });
                if (simResp.ok) {
                    const sjson = await simResp.json();
                    if (sjson.status === 'success') simData = sjson.simulation;
                }

                const evalResp = await fetch(`${apiBase}/api/protonation/evaluate`, {
                    method: 'POST',
                    mode: apiBase ? 'cors' : 'same-origin',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        res1: { name: resn1, chain: chain1, resi: resi1, atoms: { [lbl1.split(':')[1] || 'OD2']: o1 } },
                        res2: { name: resn2, chain: chain2, resi: resi2, atoms: { [lbl2.split(':')[1] || 'OE2']: o2 } }
                    })
                });
                if (evalResp.ok) {
                    const ejson = await evalResp.json();
                    if (ejson.status === 'success') evalData = ejson.evaluation;
                }
            } catch (err) {
                // Client-side fallback
            }
        }

        if (!simData) {
            simData = clientSideProtonSim(o1, o2, lbl1, lbl2);
        }

        if (!evalData && studio.discoveredPairs && studio.discoveredPairs.length) {
            const activePair = studio.discoveredPairs[studio.activePairIdx] || studio.discoveredPairs[0];
            const allAtoms = (studio.viewer && typeof studio.viewer.selectedAtoms === 'function')
                ? (studio.viewer.selectedAtoms({}) || [])
                : [];
            evalData = evaluateProtonationModelCarbox(activePair, allAtoms);
        }

        renderProtonSimUI(simData, evalData, dist, lbl1, lbl2);
    }

    function clientSideProtonSim(o1, o2, lbl1, lbl2) {
        const dx = o2[0] - o1[0], dy = o2[1] - o1[1], dz = o2[2] - o1[2];
        const R = Math.hypot(dx, dy, dz) || 2.45;
        const numSteps = 40;
        const traj = [];
        const D0 = 105.0, a = 2.25, r0 = 0.97;
        const rStart = Math.min(0.75, R * 0.30);
        const rEnd = Math.max(rStart + 0.2, R - rStart);
        const energies = [];

        for (let i = 0; i < numSteps; i++) {
            const t = i / (numSteps - 1);
            const r1 = rStart + t * (rEnd - rStart);
            const r2 = R - r1;
            const v1 = D0 * Math.pow(1.0 - Math.exp(-a * (r1 - r0)), 2);
            const v2 = D0 * Math.pow(1.0 - Math.exp(-a * (r2 - r0)), 2);
            const vRep = 2500.0 * Math.exp(-3.2 * R);
            const v = v1 + v2 + vRep;
            const hx = o1[0] + (r1 / R) * dx;
            const hy = o1[1] + (r1 / R) * dy;
            const hz = o1[2] + (r1 / R) * dz;
            traj.push({ step: i, progress: t, x: hx, y: hy, z: hz, d_O1_H: r1, d_O2_H: r2, xi: r1 - r2, energy: v });
            energies.push(v);
        }

        const minE = Math.min(...energies);
        traj.forEach(p => p.energy -= minE);

        const half = Math.floor(numSteps / 2);
        const barrier = Math.max(...traj.map(p => p.energy).slice(Math.floor(half * 0.7), Math.ceil(half * 1.3)));
        const zpe = R < 2.55 ? 3.60 : 4.20;
        const regime = (R <= 2.50 || barrier <= zpe) ? 'SINGLE_WELL_LBHB' : (R < 2.65 ? 'LOW_BARRIER_HOPPING' : 'ASYMMETRIC_LOCALIZED');

        return {
            donor_atom: lbl1,
            acceptor_atom: lbl2,
            distance_O_O: R,
            barrier_height_kcal: barrier,
            zero_point_energy_kcal: zpe,
            is_barrierless_or_single_well: regime === 'SINGLE_WELL_LBHB',
            hbond_regime: regime,
            tunneling_probability: regime === 'SINGLE_WELL_LBHB' ? 1.0 : 0.05,
            trajectory: traj
        };
    }

    let lastSimRenderArgs = null;
    const tr = (k, v) => (typeof studio.t === 'function' ? studio.t(k, v) : k);

    function renderProtonSimUI(sim, evalData, dist, lbl1, lbl2, skipAnim = false) {
        currentProtonSimData = sim;
        lastSimRenderArgs = { sim, evalData, dist, lbl1, lbl2 };
        const badge = document.getElementById('studio-proton-regime-badge');
        const bEl = document.getElementById('val-sim-barrier');
        const zEl = document.getElementById('val-sim-zpe');
        const vEl = document.getElementById('val-sim-verdict');
        const pEl = document.getElementById('val-sim-pka');
        const dText = document.getElementById('sim-diagnostic-text');

        const regimeLbl = sim.hbond_regime === 'SINGLE_WELL_LBHB' ? tr('pes_single_well') :
            (sim.hbond_regime === 'LOW_BARRIER_HOPPING' ? tr('pes_low_barrier') : tr('pes_asymmetric'));
        if (badge) {
            badge.textContent = sim.hbond_regime === 'SINGLE_WELL_LBHB' ? `⚡ ${regimeLbl}` :
                               (sim.hbond_regime === 'LOW_BARRIER_HOPPING' ? `↔ ${regimeLbl}` : `🔒 ${regimeLbl}`);
            badge.style.background = sim.hbond_regime === 'SINGLE_WELL_LBHB' ? 'rgba(168, 85, 247, 0.25)' : 'rgba(56, 189, 248, 0.2)';
            badge.style.color = sim.hbond_regime === 'SINGLE_WELL_LBHB' ? '#c084fc' : '#38bdf8';
        }

        if (bEl) bEl.textContent = `${sim.barrier_height_kcal.toFixed(2)} kcal/mol`;
        if (zEl) zEl.textContent = `ZPE: ${sim.zero_point_energy_kcal.toFixed(2)} kcal/mol`;

        if (vEl) {
            if (evalData) {
                const code = evalData.verdict_code || (evalData.is_mismodeled ? 'MISMODELED' : 'CORRECT_MODEL');
                vEl.textContent = evalData.is_mismodeled ? `${tr('pes_verdict_mismodeled')} (${code.replace('MISMODELED_', '')})` : tr('pes_verdict_valid');
                vEl.style.color = evalData.is_mismodeled ? '#ef4444' : '#4ade80';
            } else {
                vEl.textContent = sim.hbond_regime === 'SINGLE_WELL_LBHB' ? tr('pes_verdict_lbhb') : tr('pes_verdict_valid');
                vEl.style.color = '#4ade80';
            }
        }

        if (pEl) {
            if (evalData) {
                const p1 = typeof evalData.estimated_pKa_1 === 'number' ? evalData.estimated_pKa_1.toFixed(2) : '--';
                const p2 = typeof evalData.estimated_pKa_2 === 'number' ? evalData.estimated_pKa_2.toFixed(2) : '--';
                const dg = typeof evalData.delta_G_elec_kcal === 'number' ? ` · ΔG_elec=${evalData.delta_G_elec_kcal.toFixed(1)}` : '';
                pEl.textContent = `pKa ${p1}/${p2}${dg}`;
            } else {
                pEl.textContent = tr('pes_dist_lbl', { d: dist.toFixed(2) });
            }
        }

        if (dText) {
            if (evalData && evalData.is_mismodeled) {
                dText.innerHTML = `<strong style="color:#ef4444;">[${escapeHtml(evalData.verdict_code || tr('pes_verdict_mismodeled'))}]</strong> ${escapeHtml(evalData.reasons[0] || '')} <span style="color:#38bdf8;">${escapeHtml(evalData.recommendations[0] || '')}</span>`;
            } else if (evalData && evalData.reasons && evalData.reasons.length) {
                dText.innerHTML = `<strong style="color:#a855f7;">${escapeHtml(regimeLbl)}:</strong> ${escapeHtml(evalData.reasons[0])} <span style="color:#38bdf8;">${escapeHtml(evalData.recommendations[0] || '')}</span>`;
            } else {
                dText.innerHTML = `<strong style="color:#a855f7;">${escapeHtml(regimeLbl)}:</strong> ` +
                    escapeHtml(sim.is_barrierless_or_single_well
                        ? tr('pes_desc_single', { d: dist.toFixed(2), zpe: sim.zero_point_energy_kcal.toFixed(1), bar: sim.barrier_height_kcal.toFixed(1) })
                        : tr('pes_desc_std', { bar: sim.barrier_height_kcal.toFixed(1) }));
            }
        }

        // Draw Canvas
        drawPesCanvas(sim);

        // 3D Viewport Animation
        if (!skipAnim) animateSimulatedProton(sim);
    }

    function drawPesCanvas(sim) {
        const canvas = document.getElementById('canvas-proton-pes');
        if (!canvas || !sim || !sim.trajectory || !sim.trajectory.length) return;
        const ctx = canvas.getContext('2d');
        const w = canvas.width, h = canvas.height;
        ctx.clearRect(0, 0, w, h);

        const traj = sim.trajectory;
        const maxE = Math.max(...traj.map(p => p.energy), sim.zero_point_energy_kcal + 1.0, 8.0);

        // Draw ZPE line
        const zpeY = h - (sim.zero_point_energy_kcal / maxE) * (h - 18) - 10;
        ctx.strokeStyle = 'rgba(234, 179, 8, 0.4)';
        ctx.lineWidth = 1;
        ctx.setLineDash([4, 4]);
        ctx.beginPath();
        ctx.moveTo(15, zpeY);
        ctx.lineTo(w - 15, zpeY);
        ctx.stroke();
        ctx.setLineDash([]);

        ctx.fillStyle = 'rgba(234, 179, 8, 0.8)';
        ctx.font = '8px monospace';
        ctx.fillText(`ZPE (${sim.zero_point_energy_kcal.toFixed(1)})`, w - 55, zpeY - 3);

        // Draw Potential Curve V(xi)
        ctx.strokeStyle = '#c084fc';
        ctx.lineWidth = 2;
        ctx.beginPath();
        traj.forEach((p, idx) => {
            const x = 15 + (idx / (traj.length - 1)) * (w - 30);
            const y = h - (p.energy / maxE) * (h - 18) - 10;
            if (idx === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
        });
        ctx.stroke();

        // Fill glow gradient under curve
        const grad = ctx.createLinearGradient(0, 0, 0, h);
        grad.addColorStop(0, 'rgba(168, 85, 247, 0.25)');
        grad.addColorStop(1, 'rgba(168, 85, 247, 0.0)');
        ctx.fillStyle = grad;
        ctx.lineTo(w - 15, h - 5);
        ctx.lineTo(15, h - 5);
        ctx.closePath();
        ctx.fill();

        // Labels
        ctx.fillStyle = '#94a3b8';
        ctx.font = '8px sans-serif';
        ctx.fillText(tr('pes_canvas_donor'), 15, h - 2);
        ctx.fillText(tr('pes_canvas_acceptor'), w - 72, h - 2);
    }

    function animateSimulatedProton(sim) {
        if (!studio.viewer || !sim || !sim.trajectory || sim.trajectory.length < 2) return;
        if (protonSimStopTimer) {
            clearTimeout(protonSimStopTimer);
            protonSimStopTimer = null;
        }
        if (protonSimAnimationId) {
            cancelAnimationFrame(protonSimAnimationId);
            protonSimAnimationId = null;
        }
        if (simProton3dShape) {
            try { studio.viewer.removeShape(simProton3dShape); } catch(e){}
            simProton3dShape = null;
        }

        let frame = 0;
        let direction = 1;
        const traj = sim.trajectory;

        function stepAnim() {
            const pt = traj[frame];
            if (simProton3dShape) {
                try { studio.viewer.removeShape(simProton3dShape); } catch(e){}
            }

            simProton3dShape = studio.viewer.addSphere({
                center: { x: pt.x, y: pt.y, z: pt.z },
                radius: 0.32,
                color: '#e0e7ff',
                opacity: 0.90,
                wireframe: false
            });
            studio.viewer.render();

            frame += direction;
            if (frame >= traj.length - 1) {
                direction = -1;
            } else if (frame <= 0) {
                direction = 1;
            }
            protonSimAnimationId = requestAnimationFrame(stepAnim);
        }

        stepAnim();
        protonSimStopTimer = setTimeout(() => {
            if (protonSimAnimationId) {
                cancelAnimationFrame(protonSimAnimationId);
                protonSimAnimationId = null;
            }
            protonSimStopTimer = null;
        }, 6000);
    }


    function swapProtonTransferDirection() {
        currentProtonTransferDirection = currentProtonTransferDirection === 'forward' ? 'reverse' : 'forward';
        return runInteractiveProtonSimulation(currentProtonTransferDirection);
    }

    if (typeof studio.onLanguageChange === 'function') {
        studio.onLanguageChange(() => {
            if (lastSimRenderArgs) {
                const { sim, evalData, dist, lbl1, lbl2 } = lastSimRenderArgs;
                renderProtonSimUI(sim, evalData, dist, lbl1, lbl2, true);
            }
        });
    }

    return {
        runInteractiveProtonSimulation,
        swapProtonTransferDirection,
        animateSimulatedProton,
        clientSideProtonSim,
        drawPesCanvas,
        renderProtonSimUI,
        redraw: () => { if (currentProtonSimData) drawPesCanvas(currentProtonSimData); },
        reset: () => {
            if (protonSimStopTimer) { clearTimeout(protonSimStopTimer); protonSimStopTimer = null; }
            if (protonSimAnimationId) { cancelAnimationFrame(protonSimAnimationId); protonSimAnimationId = null; }
            if (simProton3dShape && studio.viewer) { try { studio.viewer.removeShape(simProton3dShape); } catch (_) {} simProton3dShape = null; }
            currentProtonSimData = null;
            lastSimRenderArgs = null;
            currentProtonTransferDirection = 'forward';
        }
    };
}
