/**
 * Metal Coordination 4-Fold & 6-Fold Geometry & Polyhedra Suite
 */
import { getCarboxApiBase, hasCarboxApiBackend } from '../core/config.js';
import { copyTextToClipboard, escapeHtml, showToast } from '../core/dom.js';

export function createMetalCoordinationSuite(studio) {
    // ─── Metal Coordination, 4-Fold & 6-Fold Geometry Suite ─────────────────────
    const TARGET_METAL_ELEMENTS = new Set([
        "ZN", "MG", "CA", "FE", "MN", "CU", "CO", "NI", "CD",
        "NA", "K", "PT", "AU", "PB", "HG", "MO", "W", "V", "SR", "BA", "CS", "LI"
    ]);

    const METAL_ELEMENT_PALETTES = {
        "ZN": { color: "#a855f7", name: "Electric Violet", typical_cn: 4 },
        "MG": { color: "#10b981", name: "Emerald Green", typical_cn: 6 },
        "CA": { color: "#84cc16", name: "Lime Green", typical_cn: 6 },
        "FE": { color: "#f97316", name: "Vivid Orange", typical_cn: 6 },
        "CU": { color: "#06b6d4", name: "Turquoise Bronze", typical_cn: 4 },
        "MN": { color: "#ec4899", name: "Hot Magenta", typical_cn: 6 },
        "CO": { color: "#3b82f6", name: "Cobalt Blue", typical_cn: 6 },
        "NI": { color: "#14b8a6", name: "Teal", typical_cn: 4 },
        "CD": { color: "#eab308", name: "Cadmium Gold", typical_cn: 6 },
        "NA": { color: "#60a5fa", name: "Sky Blue", typical_cn: 6 },
        "K":  { color: "#818cf8", name: "Indigo", typical_cn: 8 },
        "DEFAULT": { color: "#e2e8f0", name: "Silver Metal", typical_cn: 4 }
    };

    const GEOMETRY_COLOR_PALETTES = {
        "FOUR_FOLD_TETRAHEDRAL": "#a855f7",          // Vivid Violet
        "FOUR_FOLD_SQUARE_PLANAR": "#06b6d4",        // Cyan
        "SIX_FOLD_OCTAHEDRAL": "#10b981",            // Emerald
        "FIVE_FOLD_TRIGONAL_BIPYRAMIDAL": "#f59e0b", // Amber
        "FIVE_FOLD_SQUARE_PYRAMIDAL": "#f97316",     // Orange
        "THREE_FOLD_TRIGONAL": "#ec4899",            // Pink
        "TWO_FOLD_LINEAR": "#38bdf8",                // Sky Blue
        "IRREGULAR": "#94a3b8"                       // Slate Gray
    };

    let detectedMetalSites = [];
    let metalBondShapes = [];
    let metalPolyhedronShapes = [];
    let metalValenceAngleShapes = [];
    let metalLabels = [];
    let metalColorScheme = 'geometry'; // 'geometry' or 'element'
    let currentSelectedMetalSite = null;
    let isGeometryPolyhedraActive = false;
    let isPolyhedronSolidFaces = true;

    function clearMetalVisualShapes() {
        if (!studio.viewer) return;
        const allShapes = [...metalBondShapes, ...metalPolyhedronShapes, ...metalValenceAngleShapes];
        allShapes.forEach(s => {
            try {
                if (typeof studio.viewer.removeShape === 'function') studio.viewer.removeShape(s);
            } catch (_) {}
        });
        metalLabels.forEach(l => {
            try {
                if (typeof studio.viewer.removeLabel === 'function') studio.viewer.removeLabel(l);
            } catch (_) {}
        });
        metalBondShapes = [];
        metalPolyhedronShapes = [];
        metalValenceAngleShapes = [];
        metalLabels = [];
    }

    function classifyGeometryFromLigands(mCoord, ligandCoords) {
        const cn = ligandCoords.length;
        if (cn < 2) {
            return {
                geometry_type: "LOW_COORDINATION",
                geometry_name: cn === 1 ? "Monocoordinate" : "Uncoordinated",
                rmsd: 0.0,
                tau_index: null,
                angles: [],
                faces: [],
                edges: [],
                volume: 0.0
            };
        }

        const vecs = [];
        for (const lc of ligandCoords) {
            const dx = lc[0] - mCoord[0], dy = lc[1] - mCoord[1], dz = lc[2] - mCoord[2];
            const mag = Math.hypot(dx, dy, dz) || 1e-4;
            vecs.push([dx / mag, dy / mag, dz / mag]);
        }

        const angles = [];
        for (let i = 0; i < vecs.length; i++) {
            for (let j = i + 1; j < vecs.length; j++) {
                const dot = Math.max(-1.0, Math.min(1.0,
                    vecs[i][0] * vecs[j][0] + vecs[i][1] * vecs[j][1] + vecs[i][2] * vecs[j][2]
                ));
                const ang = Number((Math.acos(dot) * (180 / Math.PI)).toFixed(1));
                angles.push({ i, j, angle: ang });
            }
        }

        const angVals = angles.map(a => a.angle);
        const sortedAngs = [...angVals].sort((a, b) => a - b);

        let geomType = "IRREGULAR";
        let geomName = `Irregular (${cn}-Coord)`;
        let rmsd = 0.0;
        let tauIndex = null;
        let faces = [];
        let edges = [];
        let volume = 0.0;

        if (cn === 2) {
            const a = angVals[0];
            if (a >= 150.0) {
                geomType = "TWO_FOLD_LINEAR";
                geomName = "Linear (180°)";
                rmsd = Number(Math.abs(a - 180.0).toFixed(1));
            } else {
                geomType = "TWO_FOLD_BENT";
                geomName = `Bent (${a.toFixed(1)}°)`;
                rmsd = Number(Math.abs(a - 109.5).toFixed(1));
            }
            edges = [[0, 1]];
        } else if (cn === 3) {
            const meanA = angVals.reduce((acc, v) => acc + v, 0) / 3.0;
            if (Math.abs(meanA - 120.0) < 15.0) {
                geomType = "THREE_FOLD_TRIGONAL";
                geomName = "Trigonal Planar (120°)";
                rmsd = Number(Math.sqrt(angVals.reduce((acc, v) => acc + (v - 120.0) ** 2, 0) / 3.0).toFixed(1));
            } else {
                geomType = "THREE_FOLD_TRIGONAL";
                geomName = "Trigonal Pyramidal";
                rmsd = Number(Math.sqrt(angVals.reduce((acc, v) => acc + (v - 107.0) ** 2, 0) / 3.0).toFixed(1));
            }
            faces = [[0, 1, 2]];
            edges = [[0, 1], [1, 2], [2, 0]];
        } else if (cn === 4) {
            // Tetrahedral ideal: 109.47°
            const sqErrTetra = angVals.reduce((acc, a) => acc + (a - 109.47) ** 2, 0) / 6.0;
            const rmsdTetra = Math.sqrt(sqErrTetra);

            // Square Planar ideal: 4 angles ~ 90°, 2 angles ~ 180°
            const sqErrSp = (
                sortedAngs.slice(0, 4).reduce((acc, a) => acc + (a - 90.0) ** 2, 0) +
                sortedAngs.slice(4).reduce((acc, a) => acc + (a - 180.0) ** 2, 0)
            ) / 6.0;
            const rmsdSp = Math.sqrt(sqErrSp);

            // Yang geometry index tau_4: (360 - (alpha + beta)) / 141
            const alpha = sortedAngs[5];
            const beta = sortedAngs[4];
            const tau4 = Number(Math.max(0.0, Math.min(1.0, (360.0 - (alpha + beta)) / 141.0)).toFixed(2));
            tauIndex = { name: "τ₄", val: tau4, ideal_tetra: 1.00, ideal_sp: 0.00 };

            if (rmsdTetra <= rmsdSp || tau4 >= 0.5) {
                geomType = "FOUR_FOLD_TETRAHEDRAL";
                geomName = "Tetrahedral (Td)";
                rmsd = Number(rmsdTetra.toFixed(1));
                faces = [
                    [0, 1, 2],
                    [0, 2, 3],
                    [0, 3, 1],
                    [1, 3, 2]
                ];
                edges = [
                    [0, 1], [0, 2], [0, 3],
                    [1, 2], [1, 3], [2, 3]
                ];
                // Polyhedron volume: 1/6 * |(v1-v0) . ((v2-v0) x (v3-v0))|
                const p0 = ligandCoords[0], p1 = ligandCoords[1], p2 = ligandCoords[2], p3 = ligandCoords[3];
                const a0 = [p1[0]-p0[0], p1[1]-p0[1], p1[2]-p0[2]];
                const b0 = [p2[0]-p0[0], p2[1]-p0[1], p2[2]-p0[2]];
                const c0 = [p3[0]-p0[0], p3[1]-p0[1], p3[2]-p0[2]];
                const crossX = b0[1]*c0[2] - b0[2]*c0[1];
                const crossY = b0[2]*c0[0] - b0[0]*c0[2];
                const crossZ = b0[0]*c0[1] - b0[1]*c0[0];
                const det = Math.abs(a0[0]*crossX + a0[1]*crossY + a0[2]*crossZ);
                volume = Number((det / 6.0).toFixed(2));
            } else {
                geomType = "FOUR_FOLD_SQUARE_PLANAR";
                geomName = "Square Planar (D4h)";
                rmsd = Number(rmsdSp.toFixed(1));
                faces = [[0, 1, 2], [0, 2, 3]];
                edges = [[0, 1], [1, 2], [2, 3], [3, 0]];
            }
        } else if (cn === 5) {
            const beta = sortedAngs[9];
            const alpha = sortedAngs[8];
            const tau5 = Number(Math.max(0.0, Math.min(1.0, (beta - alpha) / 60.0)).toFixed(2));
            tauIndex = { name: "τ₅", val: tau5, ideal_tbp: 1.00, ideal_spy: 0.00 };

            if (tau5 >= 0.5) {
                geomType = "FIVE_FOLD_TRIGONAL_BIPYRAMIDAL";
                geomName = "Trigonal Bipyramidal";
            } else {
                geomType = "FIVE_FOLD_SQUARE_PYRAMIDAL";
                geomName = "Square Pyramidal";
            }
            faces = [
                [0, 1, 2], [0, 2, 3], [0, 3, 4],
                [1, 2, 4], [2, 3, 4], [3, 1, 4]
            ];
            edges = [
                [0, 1], [1, 2], [2, 0],
                [3, 0], [3, 1], [3, 2],
                [4, 0], [4, 1], [4, 2]
            ];
        } else if (cn === 6) {
            const sqErrOct = (
                sortedAngs.slice(0, 12).reduce((acc, a) => acc + (a - 90.0) ** 2, 0) +
                sortedAngs.slice(12).reduce((acc, a) => acc + (a - 180.0) ** 2, 0)
            ) / 15.0;
            rmsd = Number(Math.sqrt(sqErrOct).toFixed(1));
            geomType = "SIX_FOLD_OCTAHEDRAL";
            geomName = "Octahedral (Oh)";

            const used = new Set();
            const transPairs = [];
            for (let step = 0; step < 3; step++) {
                let maxAng = -1, bestI = -1, bestJ = -1;
                for (const item of angles) {
                    if (!used.has(item.i) && !used.has(item.j)) {
                        if (item.angle > maxAng) {
                            maxAng = item.angle;
                            bestI = item.i;
                            bestJ = item.j;
                        }
                    }
                }
                if (bestI >= 0 && bestJ >= 0) {
                    transPairs.push([bestI, bestJ]);
                    used.add(bestI);
                    used.add(bestJ);
                }
            }
            if (transPairs.length === 3) {
                const [p0, p1, p2] = transPairs;
                faces = [
                    [p0[0], p1[0], p2[0]],
                    [p0[0], p1[0], p2[1]],
                    [p0[0], p1[1], p2[0]],
                    [p0[0], p1[1], p2[1]],
                    [p0[1], p1[0], p2[0]],
                    [p0[1], p1[0], p2[1]],
                    [p0[1], p1[1], p2[0]],
                    [p0[1], p1[1], p2[1]]
                ];
                edges = [];
                for (let a of p0) for (let b of p1) edges.push([a, b]);
                for (let a of p1) for (let b of p2) edges.push([a, b]);
                for (let a of p2) for (let b of p0) edges.push([a, b]);
            } else {
                faces = [[0, 1, 2], [1, 2, 3], [2, 3, 4], [3, 4, 5], [4, 5, 0], [5, 0, 1]];
                edges = [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [5, 0]];
            }

            // Robinson et al. (1971, Science 172:567) exact octahedral polyhedron volume V
            // and mean quadratic elongation λ_oct = (1/6) Σ (l_i / l_0)^2 with l_0 = (3V/4)^(1/3)
            let volOct = 0.0;
            for (const f of faces) {
                const va = ligandCoords[f[0]], vb = ligandCoords[f[1]], vc = ligandCoords[f[2]];
                const ax = va[0] - mCoord[0], ay = va[1] - mCoord[1], az = va[2] - mCoord[2];
                const bx = vb[0] - mCoord[0], by = vb[1] - mCoord[1], bz = vb[2] - mCoord[2];
                const cx = vc[0] - mCoord[0], cy = vc[1] - mCoord[1], cz = vc[2] - mCoord[2];
                const crX = by * cz - bz * cy;
                const crY = bz * cx - bx * cz;
                const crZ = bx * cy - by * cx;
                volOct += Math.abs(ax * crX + ay * crY + az * crZ) / 6.0;
            }
            volume = Number(volOct.toFixed(2));
            const bondLens = ligandCoords.map(lc => Math.hypot(lc[0] - mCoord[0], lc[1] - mCoord[1], lc[2] - mCoord[2]));
            const l0 = volOct > 1e-4 ? Math.cbrt((3.0 * volOct) / 4.0) : (bondLens.reduce((a, b) => a + b, 0) / 6.0 || 2.1);
            const lambdaOct = bondLens.reduce((acc, li) => acc + Math.pow(li / l0, 2), 0) / 6.0;
            tauIndex = { name: "λ_oct", val: Number(lambdaOct.toFixed(3)), ideal: 1.000 };
        }

        return {
            geometry_type: geomType,
            geometry_name: geomName,
            rmsd: rmsd,
            tau_index: tauIndex,
            angles: angles,
            faces: faces,
            edges: edges,
            volume: volume
        };
    }

    function detectMetalsFromViewerAtoms(cutoff = 3.10) {
        if (!studio.viewer || typeof studio.viewer.selectedAtoms !== 'function') return [];
        const allAtoms = studio.viewer.selectedAtoms({}) || [];
        if (!allAtoms.length) return [];

        const metalAtoms = [];
        const potentialDonors = [];

        for (let i = 0; i < allAtoms.length; i++) {
            const a = allAtoms[i];
            const elemRaw = String(a.elem || '').trim().toUpperCase();
            const resn = String(a.resn || '').trim().toUpperCase();
            const elem = elemRaw || (a.hetflag ? resn : String(a.atom || '').trim().toUpperCase().slice(0, 1));

            // Strict element-level metal check: never misclassify backbone C-alpha ("CA"),
            // Glu/Lys C-delta ("CD"), or Ser H-gamma ("HG") polymer atoms as Ca/Cd/Hg metals.
            const isMetal = TARGET_METAL_ELEMENTS.has(elemRaw) ||
                            (Boolean(a.hetflag) && TARGET_METAL_ELEMENTS.has(resn) && (!elemRaw || elemRaw === resn || TARGET_METAL_ELEMENTS.has(elemRaw)));

            if (isMetal) {
                const actualElem = TARGET_METAL_ELEMENTS.has(elemRaw) ? elemRaw : resn;
                metalAtoms.push({
                    atom: a,
                    element: actualElem,
                    coords: [a.x, a.y, a.z],
                    chain: String(a.chain || 'A').trim(),
                    resi: a.resi,
                    resn: a.resn || actualElem
                });
            } else {
                const firstLetter = (a.elem || a.atom || '').trim().toUpperCase()[0];
                const donorElems = ['O', 'N', 'S', 'CL', 'F', 'BR'];
                if (donorElems.includes(elem) || ['O', 'N', 'S'].includes(firstLetter)) {
                    potentialDonors.push({
                        atom: a,
                        element: elem || firstLetter,
                        atom_name: a.atom || elem,
                        resn: a.resn,
                        resi: a.resi,
                        chain: String(a.chain || 'A').trim(),
                        coords: [a.x, a.y, a.z]
                    });
                }
            }
        }

        if (!metalAtoms.length) return [];

        const sites = [];
        for (const m of metalAtoms) {
            const mCoords = m.coords;
            const ligands = [];

            for (const d of potentialDonors) {
                if (d.chain === m.chain && d.resi === m.resi && d.atom_name === m.atom.atom) continue;

                const dx = d.coords[0] - mCoords[0];
                const dy = d.coords[1] - mCoords[1];
                const dz = d.coords[2] - mCoords[2];
                const dist = Math.hypot(dx, dy, dz);

                if (dist >= 1.35 && dist <= cutoff) {
                    const resnUp = String(d.resn || '').toUpperCase();
                    const anameUp = String(d.atom_name || '').toUpperCase();
                    const isCarboxyl = ['ASP', 'GLU', 'ASH', 'GLH'].includes(resnUp) && ['OD1', 'OD2', 'OE1', 'OE2'].includes(anameUp);
                    const isHis = resnUp === 'HIS' && ['ND1', 'NE2'].includes(anameUp);
                    const isWater = ['HOH', 'WAT', 'H2O', 'DOD'].includes(resnUp);

                    ligands.push({
                        atom_name: d.atom_name,
                        element: d.element,
                        resn: d.resn,
                        resi: d.resi,
                        chain: d.chain,
                        distance: Number(dist.toFixed(3)),
                        coords: d.coords,
                        is_carboxyl: isCarboxyl,
                        is_histidine: isHis,
                        is_water: isWater,
                        atomObj: d.atom
                    });
                }
            }

            ligands.sort((a, b) => a.distance - b.distance);

            const cn = ligands.length;
            const geomInfo = classifyGeometryFromLigands(mCoords, ligands.map(l => l.coords));

            const elemColor = (METAL_ELEMENT_PALETTES[m.element] || METAL_ELEMENT_PALETTES.DEFAULT).color;
            const geomColor = GEOMETRY_COLOR_PALETTES[geomInfo.geometry_type] || '#94a3b8';

            const avgDist = ligands.length ? Number((ligands.reduce((acc, l) => acc + l.distance, 0) / ligands.length).toFixed(3)) : 0.0;

            const restraints = ligands.map(l =>
                `exte dist first chain ${m.chain} resi ${m.resi} atom ${m.atom.atom || m.element} second chain ${l.chain} resi ${l.resi} atom ${l.atom_name} value ${l.distance.toFixed(2)} sigma 0.02`
            );

            sites.push({
                metal_name: m.atom.atom || m.element,
                element: m.element,
                coords: mCoords,
                chain: m.chain,
                resi: m.resi,
                resn: m.resn,
                atomObj: m.atom,
                coordination_number: cn,
                geometry: geomInfo.geometry_name,
                geometry_type: geomInfo.geometry_type,
                is_four_fold: cn === 4 || geomInfo.geometry_type.startsWith('FOUR_FOLD'),
                is_octahedral: cn === 6 || geomInfo.geometry_type.startsWith('SIX_FOLD'),
                element_color: elemColor,
                geometry_color: geomColor,
                average_distance: avgDist,
                rmsd_ideal_angles: geomInfo.rmsd,
                tau_index: geomInfo.tau_index,
                valence_angles: geomInfo.angles,
                polyhedron_faces: geomInfo.faces,
                polyhedron_edges: geomInfo.edges,
                polyhedron_volume: geomInfo.volume,
                ligands: ligands,
                suggested_restraints: restraints
            });
        }

        return sites;
    }

    async function analyzeAndDisplayMetals() {
        const pdbId = (typeof studio.currentPdbId !== 'undefined' && studio.currentPdbId) ? studio.currentPdbId : '4LGN';
        showToast(`Scanning active macromolecule for metal coordination centers...`, 'info');
        const container = document.getElementById('metal-sites-container');
        const badge = document.getElementById('studio-metal-count-badge');
        const detailBox = document.getElementById('metal-site-detail-box');

        // 1. First run high-precision native client-side detector on active viewer atoms
        let sites = detectMetalsFromViewerAtoms(3.10);

        // 2. If client scan found nothing and a local/explicit backend is configured, attempt Carbox API query
        if (sites.length === 0 && pdbId && hasCarboxApiBackend()) {
            try {
                const apiBase = getCarboxApiBase();
                const resp = await fetch(`${apiBase}/api/metals/coordination`, {
                    method: 'POST',
                    mode: apiBase ? 'cors' : 'same-origin',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ pdb_id: pdbId, cutoff: 3.10 })
                });
                if (resp.ok) {
                    const data = await resp.json();
                    if (data.sites && data.sites.length > 0) {
                        sites = data.sites;
                    }
                }
            } catch (_) {}
        }

        const tr = (k, v) => (typeof studio.t === 'function' ? studio.t(k, v) : k);
        detectedMetalSites = sites;

        if (badge) {
            badge.textContent = tr('metal_count_fmt', { n: detectedMetalSites.length });
        }

        if (container) {
            if (detectedMetalSites.length === 0) {
                container.innerHTML = `
                    <div style="font-size: 10px; color: #94a3b8; line-height: 1.4; width: 100%;">
                        ${escapeHtml(tr('metal_none_msg'))}<br>
                        <button class="btn-measure-action" id="btn-load-sample-metal" style="margin-top: 5px; background: rgba(56, 189, 248, 0.2); border: 1px solid rgba(56, 189, 248, 0.5); color: #38bdf8; font-size: 10px; padding: 3px 8px; border-radius: 6px; cursor: pointer;">
                            <i class="fa-solid fa-flask"></i> <span data-i18n="btn_load_sample_metal">${escapeHtml(tr('btn_load_sample_metal'))}</span>
                        </button>
                    </div>`;
                if (detailBox) detailBox.style.display = 'none';
                clearMetalVisualShapes();
                showToast(tr('metal_none_msg'), 'warning');
                return;
            }

            container.innerHTML = '';
            detectedMetalSites.forEach((site, idx) => {
                const pill = document.createElement('button');
                pill.className = 'btn-measure-action metal-site-pill';
                pill.setAttribute('data-metal-idx', idx);
                const col = metalColorScheme === 'geometry' ? site.geometry_color : site.element_color;
                pill.style.cssText = `font-size: 10px; padding: 3px 8px; border-radius: 12px; display: inline-flex; align-items: center; gap: 5px; background: rgba(15,23,42,0.85); border: 1px solid ${col}; color: #e2e8f0; cursor: pointer; margin-bottom: 3px;`;
                const dot = `<span style="width: 7px; height: 7px; border-radius: 50%; background: ${col}; display: inline-block;"></span>`;
                const geomTag = site.is_four_fold ? `⚡ ${tr('metal_4fold')}` : (site.is_octahedral ? `💎 ${tr('metal_6fold')}` : tr('metal_ncoord', { n: site.coordination_number }));
                pill.innerHTML = `${dot} <strong>${escapeHtml(site.element)}${escapeHtml(site.resi)}</strong> (${escapeHtml(geomTag)})`;
                pill.onclick = () => selectAndZoomMetalSite(site);
                container.appendChild(pill);
            });
        }

        // Auto-select and zoom to first metal site
        if (detectedMetalSites.length > 0) {
            selectAndZoomMetalSite(detectedMetalSites[0], true);
            showToast(`Detected ${detectedMetalSites.length} metal center${detectedMetalSites.length > 1 ? 's' : ''} in active structure.`, 'success');
        }
    }

    function selectAndZoomMetalSite(site, triggerZoom = true) {
        if (!site) return;
        currentSelectedMetalSite = site;

        // Highlight active pill
        document.querySelectorAll('.metal-site-pill').forEach(pill => {
            pill.classList.remove('selected');
        });
        const activeIdx = detectedMetalSites.indexOf(site);
        if (activeIdx >= 0) {
            const activePill = document.querySelector(`.metal-site-pill[data-metal-idx="${activeIdx}"]`);
            if (activePill) activePill.classList.add('selected');
        }

        const detailBox = document.getElementById('metal-site-detail-box');
        const title = document.getElementById('metal-detail-title');
        const ligs = document.getElementById('metal-detail-ligands');
        const geomBox = document.getElementById('metal-geometry-telemetry-box');

        if (detailBox) detailBox.style.display = 'block';
        if (title) {
            title.textContent = `${site.element} (${site.chain}:${site.metal_name}${site.resi}) — ${site.geometry}`;
            title.style.color = metalColorScheme === 'geometry' ? site.geometry_color : site.element_color;
        }

        const tr = (k, v) => (typeof studio.t === 'function' ? studio.t(k, v) : k);
        if (ligs) {
            const ligHtml = site.ligands
                .map(l => `<span style="color:#e2e8f0;">${escapeHtml(l.resn)}${escapeHtml(l.resi)}:${escapeHtml(l.atom_name)}</span> (<span style="color:#38bdf8;" dir="ltr">${escapeHtml(l.distance)}Å</span>)`)
                .join(', ');
            ligs.innerHTML = `<strong>${escapeHtml(tr('metal_coord_ligands', { n: Number(site.coordination_number) || 0 }))}</strong> ${ligHtml}<br>
                <span style="color:#c084fc;">${escapeHtml(tr('metal_mean_dist', { d: site.average_distance, r: site.rmsd_ideal_angles }))}</span>`;
        }

        // Live Geometry Telemetry Box
        if (geomBox) {
            if (isGeometryPolyhedraActive) {
                geomBox.style.display = 'block';
                let tauInfo = '';
                if (site.tau_index) {
                    tauInfo = `<span style="color:#38bdf8; font-weight:700;">${site.tau_index.name} = ${site.tau_index.val}</span>`;
                }
                const volInfo = site.polyhedron_volume > 0 ? ` · Vol: <span style="color:#34d399;">${site.polyhedron_volume} Å³</span>` : '';
                const angleSummary = site.valence_angles && site.valence_angles.length ?
                    site.valence_angles.slice(0, 6).map(a => `${site.ligands[a.i].atom_name}-${site.element}-${site.ligands[a.j].atom_name}: ${a.angle}°`).join(' | ') : '--';

                geomBox.innerHTML = `
                    <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:3px; border-bottom:1px solid rgba(255,255,255,0.08); padding-bottom:3px;">
                        <span style="font-weight:700; color:${site.geometry_color};"><i class="fa-solid fa-shapes"></i> ${escapeHtml(tr('metal_poly_title', { geom: site.geometry }))}</span>
                        ${tauInfo}${volInfo}
                    </div>
                    <div style="font-size:9px; color:#94a3b8; font-family:monospace; line-height:1.4;">
                        <strong>${escapeHtml(tr('metal_lml_angles'))}</strong> ${angleSummary}
                    </div>`;
            } else {
                geomBox.style.display = 'none';
            }
        }

        // Render in 3D (smoothly preserves viewing angle & avoids dual competing animations)
        if (typeof studio.focusMetalSite === 'function') {
            studio.focusMetalSite(site, triggerZoom);
        } else if (triggerZoom && studio.viewer) {
            studio.setRotationPivot(site.coords[0], site.coords[1], site.coords[2], `${site.element} ${site.chain}:${site.resi}`, true, true);
        }
        renderMetalSiteIn3D(site, { showGeometry: isGeometryPolyhedraActive, colorScheme: metalColorScheme });
    }

    function renderMetalSiteIn3D(site, options = {}) {
        if (!studio.viewer || !site) return;
        const showGeometry = options.showGeometry ?? isGeometryPolyhedraActive;
        const colorScheme = options.colorScheme ?? metalColorScheme;

        clearMetalVisualShapes();

        const siteColor = colorScheme === 'geometry' ? site.geometry_color : site.element_color;
        const polyColor = site.geometry_color || '#a855f7';

        // 1. Subtle Central Metal Halo Sphere (does not obscure v0.8.9 coordination sticks)
        const mSphere = studio.viewer.addSphere({
            center: { x: site.coords[0], y: site.coords[1], z: site.coords[2] },
            radius: 0.36,
            color: siteColor,
            opacity: 0.42
        });
        metalBondShapes.push(mSphere);

        // 2. Delicate Coordinating Bond Distance Guides (no coarse donor spheres)
        site.ligands.forEach(lig => {
            const cyl = studio.viewer.addCylinder({
                start: { x: site.coords[0], y: site.coords[1], z: site.coords[2] },
                end: { x: lig.coords[0], y: lig.coords[1], z: lig.coords[2] },
                radius: 0.032,
                color: siteColor,
                dashed: true
            });
            metalBondShapes.push(cyl);

            // Midpoint distance label (shown cleanly when geometry polyhedron analysis is toggled on)
            if (showGeometry) {
                const midX = (site.coords[0] + lig.coords[0]) / 2.0;
                const midY = (site.coords[1] + lig.coords[1]) / 2.0;
                const midZ = (site.coords[2] + lig.coords[2]) / 2.0;
                try {
                    const lbl = studio.viewer.addLabel(`${lig.distance}Å`, {
                        position: { x: midX, y: midY, z: midZ },
                        fontSize: 9,
                        backgroundColor: 'rgba(9, 13, 22, 0.72)',
                        backgroundOpacity: 0.72,
                        fontColor: '#38bdf8',
                        borderColor: 'transparent',
                        borderThickness: 0
                    });
                    if (lbl) metalLabels.push(lbl);
                } catch (_) {}
            }
        });

        // 3. 3D Coordination Polyhedron (Faces & Wireframe Edges)
        if (showGeometry && site.ligands.length >= 3) {
            const ligCoords = site.ligands.map(l => ({ x: l.coords[0], y: l.coords[1], z: l.coords[2] }));

            // A. Solid Translucent Custom Polygonal Faces
            if (isPolyhedronSolidFaces && site.polyhedron_faces && site.polyhedron_faces.length > 0 && typeof studio.viewer.addCustom === 'function') {
                try {
                    const flatFaces = [];
                    for (const f of site.polyhedron_faces) {
                        flatFaces.push(f[0], f[1], f[2]);
                        flatFaces.push(f[0], f[2], f[1]); // double-sided
                    }
                    const customPoly = studio.viewer.addCustom({
                        vertexArr: ligCoords,
                        faceArr: flatFaces,
                        color: polyColor,
                        alpha: 0.32,
                        opacity: 0.32,
                        wireframe: false
                    });
                    if (customPoly) metalPolyhedronShapes.push(customPoly);
                } catch (e) {
                    console.warn('[CarboxMol] Custom polyhedron mesh exception:', e);
                }
            }

            // B. Luminous Wireframe Cage Edges
            if (site.polyhedron_edges && site.polyhedron_edges.length > 0) {
                site.polyhedron_edges.forEach(e => {
                    const vA = site.ligands[e[0]].coords;
                    const vB = site.ligands[e[1]].coords;
                    try {
                        const edgeCyl = studio.viewer.addCylinder({
                            start: { x: vA[0], y: vA[1], z: vA[2] },
                            end: { x: vB[0], y: vB[1], z: vB[2] },
                            radius: 0.045,
                            color: polyColor,
                            opacity: 0.88
                        });
                        metalPolyhedronShapes.push(edgeCyl);
                    } catch (_) {}
                });
            }

            // C. Valence Angle Badges
            if (site.valence_angles && site.valence_angles.length > 0) {
                site.valence_angles.slice(0, 4).forEach(a => {
                    const ligA = site.ligands[a.i];
                    const ligB = site.ligands[a.j];
                    const arcPos = {
                        x: (site.coords[0] * 2 + ligA.coords[0] + ligB.coords[0]) / 4,
                        y: (site.coords[1] * 2 + ligA.coords[1] + ligB.coords[1]) / 4,
                        z: (site.coords[2] * 2 + ligA.coords[2] + ligB.coords[2]) / 4
                    };
                    try {
                        const aLbl = studio.viewer.addLabel(`${a.angle}°`, {
                            position: arcPos,
                            fontSize: 8,
                            backgroundColor: 'rgba(24, 16, 42, 0.85)',
                            fontColor: '#c084fc',
                            borderColor: 'rgba(168, 85, 247, 0.4)',
                            borderThickness: 1
                        });
                        metalValenceAngleShapes.push(aLbl);
                    } catch (_) {}
                });
            }
        }

        studio.viewer.render();
    }

    function toggleMetalGeometryMode() {
        if (detectedMetalSites.length === 0) {
            analyzeAndDisplayMetals().then(() => {
                if (detectedMetalSites.length > 0) {
                    isGeometryPolyhedraActive = true;
                    applyGeometryVisualState();
                }
            });
            return;
        }

        isGeometryPolyhedraActive = !isGeometryPolyhedraActive;
        applyGeometryVisualState();
    }

    function applyGeometryVisualState() {
        const btn = document.getElementById('btn-color-metals-elem');
        if (btn) {
            btn.classList.toggle('active', isGeometryPolyhedraActive);
        }

        if (isGeometryPolyhedraActive) {
            metalColorScheme = 'geometry';
        }

        const targetSite = currentSelectedMetalSite || detectedMetalSites[0];
        if (targetSite) {
            selectAndZoomMetalSite(targetSite, false);
        }

        if (isGeometryPolyhedraActive) {
            showToast(`Rendered 3D ${targetSite ? targetSite.geometry : ''} Coordination Polyhedron.`, 'success');
        } else {
            showToast('Coordination Polyhedra hidden.', 'info');
        }
    }

    function togglePolyhedronFaces() {
        const tr = (k, v) => (typeof studio.t === 'function' ? studio.t(k, v) : k);
        isPolyhedronSolidFaces = !isPolyhedronSolidFaces;
        const btn = document.getElementById('btn-toggle-poly-faces');
        if (btn) {
            btn.innerHTML = isPolyhedronSolidFaces ?
                `<i class="fa-solid fa-cubes"></i> ${escapeHtml(tr('lbl_geom_polyhedron'))}` :
                `<i class="fa-solid fa-border-all"></i> ${escapeHtml(tr('metal_wireframe'))}`;
        }
        if (currentSelectedMetalSite) {
            renderMetalSiteIn3D(currentSelectedMetalSite, { showGeometry: true });
        }
    }

    if (typeof studio.onLanguageChange === 'function') {
        studio.onLanguageChange(() => {
            const tr = (k, v) => (typeof studio.t === 'function' ? studio.t(k, v) : k);
            const badge = document.getElementById('studio-metal-count-badge');
            if (badge && detectedMetalSites.length > 0) {
                badge.textContent = tr('metal_count_fmt', { n: detectedMetalSites.length });
            }
            if (currentSelectedMetalSite) {
                selectAndZoomMetalSite(currentSelectedMetalSite, false);
            }
        });
    }

    async function copyMetalRestraintsToClipboard() {
        if (!currentSelectedMetalSite || !currentSelectedMetalSite.suggested_restraints) {
            showToast('No metal site selected for restraints.', 'warning');
            return;
        }
        const text = currentSelectedMetalSite.suggested_restraints.join('\n');
        const ok = await copyTextToClipboard(text);
        showToast(
            ok ? `Copied ${currentSelectedMetalSite.suggested_restraints.length} Refinement Restraints to clipboard.` : 'Clipboard access denied.',
            ok ? 'success' : 'error'
        );
    }


    return { analyzeAndDisplayMetals, applyGeometryVisualState, classifyGeometryFromLigands, clearMetalVisualShapes, copyMetalRestraintsToClipboard, detectMetalsFromViewerAtoms, renderMetalSiteIn3D, selectAndZoomMetalSite, toggleMetalGeometryMode, togglePolyhedronFaces, reset: () => { detectedMetalSites = []; currentSelectedMetalSite = null; isGeometryPolyhedraActive = false; clearMetalVisualShapes(); }, getDetectedMetalSites: () => detectedMetalSites, getSelectedMetalSite: () => currentSelectedMetalSite || detectedMetalSites[0] || null };
}
