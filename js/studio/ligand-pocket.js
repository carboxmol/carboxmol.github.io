/**
 * Ligand Interactions & Binding Pocket 3D Suite
 */
import { getCarboxApiBase, hasCarboxApiBackend } from '../core/config.js';
import { safeSet, showToast } from '../core/dom.js';

export function initLigandPocketSuite(studio) {
    // ─── Ligand Interactions & Binding Pocket 3D Suite ────────────────────────
    let activeLigandsData = null;
    let selectedLigandId = null;
    let activeLigandInteractions = [];
    let activeLigandFilter = 'all';
    let pocketFocusMode = true;
    let showPocketLabels = true;
    let ligand3DShapes = [];
    let ligand3DLabels = [];
    let activeHighlightInteraction = null;
    let isPocket3DActive = false;

    function clearLigand3DVisuals() {
        ligand3DShapes.forEach(s => {
            try { studio.viewer.removeShape(s); } catch (e) {}
        });
        ligand3DLabels.forEach(l => {
            try { studio.viewer.removeLabel(l); } catch (e) {}
        });
        ligand3DShapes = [];
        ligand3DLabels = [];
    }

    function hideLigandFloatingBar() {
        const bar = document.getElementById('ligand-3d-floating-bar');
        if (bar) bar.style.display = 'none';
        const vp = document.querySelector('.studio-viewport-center');
        if (vp) vp.classList.remove('ligand-pocket-bar-active');
    }

    function showLigandFloatingBar(labelText) {
        const bar = document.getElementById('ligand-3d-floating-bar');
        const lbl = document.getElementById('ligand-3d-bar-label');
        if (lbl && labelText) lbl.textContent = labelText;
        if (bar) bar.style.display = 'inline-flex';
        const vp = document.querySelector('.studio-viewport-center');
        if (vp) vp.classList.add('ligand-pocket-bar-active');
    }

    function hideLigandModalKeep3D(labelText = null) {
        const m = document.getElementById('modal-ligand-explorer');
        if (m) m.style.display = 'none';
        if (isPocket3DActive) {
            const lig = (activeLigandsData?.ligands || []).find(l => l.id === selectedLigandId);
            const fallbackLbl = lig ? `${lig.name} (${lig.chain}:${lig.seq_num})` : 'Ligand Pocket';
            showLigandFloatingBar(labelText || fallbackLbl);
        }
    }

    function openLigandModal() {
        try { studio.closeModuleInspectorModal?.(); } catch (_) {}
        if (!studio.currentModelData) {
            const emptyOverlay = document.getElementById('studio-empty-state');
            const targetInput = (emptyOverlay && emptyOverlay.style.display !== 'none' && document.getElementById('studio-empty-pdb-input')) ? document.getElementById('studio-empty-pdb-input') : document.getElementById('studio-pdb-input');
            if (targetInput) {
                targetInput.focus();
                targetInput.classList.add('input-highlight-warn');
                setTimeout(() => targetInput.classList.remove('input-highlight-warn'), 1500);
            }
            const msg = studio.currentLanguage === 'az' ? 'Zəhmət olmasa, əvvəlcə PDB strukturunu daxil edib yükləyin.'
                      : (studio.currentLanguage === 'he' ? 'נא להזין ולטעון מבנה PDB תחילה.'
                      : 'Please enter and fetch a PDB structure first.');
            showToast(msg, 'warning');
            return;
        }
        hideLigandFloatingBar();
        const m = document.getElementById('modal-ligand-explorer');
        if (m) m.style.display = 'flex';
        if (selectedLigandId) {
            selectAndRenderLigand(selectedLigandId, { skipCameraFocus: isPocket3DActive });
        } else if (activeLigandsData && activeLigandsData.ligands && activeLigandsData.ligands.length) {
            selectAndRenderLigand(activeLigandsData.ligands[0].id);
        } else if (studio.currentPdbId) {
            fetchAndDetectLigands(studio.currentPdbId);
        }
    }

    function exitLigandPocketView(restoreCamera = true) {
        const m = document.getElementById('modal-ligand-explorer');
        if (m) m.style.display = 'none';
        hideLigandFloatingBar();
        isPocket3DActive = false;
        activeHighlightInteraction = null;
        clearLigand3DVisuals();
        // Restore full macromolecular protein representation & active carboxyl pair
        if (studio.viewer && studio.currentModelData) {
            studio.renderProtonationModel(studio.currentProtonState || 'none');
            if (restoreCamera) {
                if (studio.discoveredPairs && studio.discoveredPairs[studio.activePairIdx]) {
                    studio.zoomToCarboxylPair(studio.discoveredPairs[studio.activePairIdx], 400);
                } else {
                    studio.viewer.zoomTo({}, 400);
                    studio.viewer.render();
                }
            } else {
                studio.viewer.render();
            }
        }
    }

    function closeLigandModal() {
        if (isPocket3DActive) {
            // Dismiss the table overlay while keeping the active 3D pocket inspectable via the floating pill
            hideLigandModalKeep3D();
        } else {
            const m = document.getElementById('modal-ligand-explorer');
            if (m) m.style.display = 'none';
            hideLigandFloatingBar();
        }
    }

    function detectLigandsClientSide(ligTarget = null) {
        if (!studio.viewer) return { ligands: [], interactions: [], pocket_residues: [] };
        const waters = new Set(['HOH', 'WAT', 'DOD', 'H2O', 'SOL', 'TIP', 'TIP3', 'OH2']);
        const metals = new Set(['ZN', 'MG', 'CA', 'FE', 'MN', 'CU', 'CO', 'NI', 'NA', 'K', 'CD', 'HG', 'PT', 'AU', 'FE2', 'FE3']);
        const halogens = new Set(['F', 'CL', 'BR', 'I']);
        // Strictly charged sidechain atoms for Salt Bridges (never backbone carbonyl O or amide N)
        const ACID_SIDECHAIN_O = { ASP: new Set(['OD1', 'OD2']), GLU: new Set(['OE1', 'OE2']) };
        const BASE_SIDECHAIN_N = { LYS: new Set(['NZ']), ARG: new Set(['NE', 'NH1', 'NH2']), HIS: new Set(['ND1', 'NE2']) };
        // Complete aromatic ring atoms across PHE, TYR, TRP (indole 9-ring), HIS (imidazole 5-ring)
        const AROMATIC_RING_ATOMS = {
            PHE: new Set(['CG', 'CD1', 'CD2', 'CE1', 'CE2', 'CZ']),
            TYR: new Set(['CG', 'CD1', 'CD2', 'CE1', 'CE2', 'CZ']),
            TRP: new Set(['CG', 'CD1', 'CD2', 'NE1', 'CE2', 'CE3', 'CZ2', 'CZ3', 'CH2']),
            HIS: new Set(['CG', 'ND1', 'CD2', 'CE1', 'NE2'])
        };
        const TYPE_COLORS = {
            'Hydrogen Bond': '#10b981',
            'Salt Bridge': '#f59e0b',
            'Pi Interaction': '#a855f7',
            'Hydrophobic': '#06b6d4',
            'Halogen Bond': '#14b8a6',
            'Metal Coordination': '#ec4899',
            'Water Bridge': '#38bdf8'
        };

        const allAtoms = studio.viewer.selectedAtoms({}) || [];
        const waterAtoms = allAtoms.filter(a => waters.has(String(a.resn || '').toUpperCase()) && String(a.elem || a.atom || '').toUpperCase().startsWith('O'));
        const hetAtoms = allAtoms.filter(a => a.hetflag && !waters.has(String(a.resn || '').toUpperCase()));
        const protAtoms = allAtoms.filter(a => !a.hetflag && String(a.elem || '').toUpperCase() !== 'H');

        const groups = new Map();
        hetAtoms.forEach(a => {
            const chain = String(a.chain || 'A');
            const seq = Number(a.resi) || 1;
            const name = String(a.resn || 'LIG').toUpperCase();
            const id = `${name}_${chain}_${seq}`;
            if (!groups.has(id)) {
                groups.set(id, { id, name, chain, seq_num: seq, icode: '', atoms: [], is_metal: metals.has(name) });
            }
            groups.get(id).atoms.push(a);
        });

        const ligands = Array.from(groups.values()).map(g => ({
            id: g.id,
            name: g.name,
            chain: g.chain,
            seq_num: g.seq_num,
            icode: g.icode,
            num_atoms: g.atoms.length,
            is_metal: g.is_metal
        }));

        const chosen = ligTarget
            ? (Array.from(groups.values()).find(g => g.id === ligTarget || String(g.seq_num) === String(ligTarget)) || Array.from(groups.values())[0])
            : Array.from(groups.values())[0];

        const interactions = [];
        const pocketSet = new Set();
        const seenPair = new Set();
        const directPolarSet = new Set();

        if (chosen) {
            // Collect all pocket residues within 5.0 Å (using 3-part key: chain:resi:resn)
            for (const la of chosen.atoms) {
                for (const pa of protAtoms) {
                    const dx = la.x - pa.x, dy = la.y - pa.y, dz = la.z - pa.z;
                    const d2 = dx * dx + dy * dy + dz * dz;
                    if (d2 <= 25.0) {
                        pocketSet.add(`${pa.chain || 'A'}:${pa.resi}:${String(pa.resn || '').toUpperCase()}`);
                    }
                    if (d2 > 20.25) continue; // 4.5 Å interaction horizon
                    const dist = Math.sqrt(d2);
                    const lElem = String(la.elem || la.atom || '').replace(/[0-9]/g, '').toUpperCase();
                    const pElem = String(pa.elem || pa.atom || '').replace(/[0-9]/g, '').toUpperCase();
                    const pResn = String(pa.resn || '').toUpperCase();
                    const pAtomName = String(pa.atom || pElem).toUpperCase();
                    const lAtomName = String(la.atom || lElem).toUpperCase();
                    const polarL = lElem === 'O' || lElem === 'N' || lElem === 'S';
                    const polarP = pElem === 'O' || pElem === 'N' || pElem === 'S';

                    const isAcidSidechainO = Boolean(ACID_SIDECHAIN_O[pResn] && ACID_SIDECHAIN_O[pResn].has(pAtomName));
                    const isBaseSidechainN = Boolean(BASE_SIDECHAIN_N[pResn] && BASE_SIDECHAIN_N[pResn].has(pAtomName));
                    const isAromaticRingAtom = Boolean(AROMATIC_RING_ATOMS[pResn] && AROMATIC_RING_ATOMS[pResn].has(pAtomName));

                    let type = null;
                    let subtype = '';
                    if (chosen.is_metal && polarP && dist <= 2.95) {
                        type = 'Metal Coordination';
                        subtype = `${chosen.name}-${pElem}`;
                    } else if (((isAcidSidechainO && lElem === 'N') || (isBaseSidechainN && lElem === 'O')) && dist <= 4.00) {
                        type = 'Salt Bridge';
                        subtype = 'Ionic';
                    } else if (polarL && polarP && dist <= 3.55) {
                        type = 'Hydrogen Bond';
                        subtype = dist <= 2.60 ? 'Short Strong' : 'Conventional';
                    } else if (halogens.has(lElem) && polarP && dist <= 3.70) {
                        type = 'Halogen Bond';
                        subtype = `${lElem}...${pElem}`;
                    } else if (isAromaticRingAtom && lElem === 'C' && dist <= 4.30) {
                        type = 'Pi Interaction';
                        subtype = 'Pi-Stacking / CH-Pi';
                    } else if (lElem === 'C' && pElem === 'C' && dist <= 4.00) {
                        type = 'Hydrophobic';
                        subtype = 'Van der Waals';
                    }

                    if (type) {
                        const dedupKey = `${type}_${pa.chain || 'A'}_${pa.resi}_${pAtomName}_${lAtomName}`;
                        if (!seenPair.has(dedupKey)) {
                            seenPair.add(dedupKey);
                            if (type === 'Hydrogen Bond' || type === 'Salt Bridge' || type === 'Metal Coordination') {
                                directPolarSet.add(`${pa.chain || 'A'}_${pa.resi}_${pAtomName}_${lAtomName}`);
                            }
                            interactions.push({
                                type,
                                subtype,
                                color: TYPE_COLORS[type] || '#10b981',
                                ligand_id: chosen.seq_num,
                                ligand_chain: chosen.chain,
                                ligand_name: chosen.name,
                                ligand_atom: lAtomName,
                                ligand_pos: [Number(la.x), Number(la.y), Number(la.z)],
                                prot_res: pResn,
                                prot_chain: pa.chain || 'A',
                                prot_seq: pa.resi,
                                prot_atom: pAtomName,
                                prot_pos: [Number(pa.x), Number(pa.y), Number(pa.z)],
                                distance: Number(dist.toFixed(3))
                            });
                        }
                    }
                }
            }

            // Detect true 3-body Crystallographic Water Bridges:
            //   d(Lig···HOH) ≤ 3.50 Å, d(HOH···Prot) ≤ 3.50 Å, ∠Lig–HOH–Prot ≥ 70°,
            //   and exclude atom pairs that already form a direct H-Bond / Salt Bridge.
            for (const wa of waterAtoms) {
                let nearLig = null;
                let nearLigD = 3.501;
                for (const la of chosen.atoms) {
                    const le = String(la.elem || la.atom || '').replace(/[0-9]/g, '').toUpperCase();
                    if (le !== 'O' && le !== 'N' && le !== 'S') continue;
                    const d = Math.hypot(wa.x - la.x, wa.y - la.y, wa.z - la.z);
                    if (d < nearLigD) { nearLigD = d; nearLig = la; }
                }
                if (!nearLig) continue;

                const lAtomName = String(nearLig.atom || nearLig.elem || '').toUpperCase();
                const vLx = nearLig.x - wa.x, vLy = nearLig.y - wa.y, vLz = nearLig.z - wa.z;

                for (const pa of protAtoms) {
                    const pe = String(pa.elem || pa.atom || '').replace(/[0-9]/g, '').toUpperCase();
                    if (pe !== 'O' && pe !== 'N' && pe !== 'S') continue;
                    const dp = Math.hypot(wa.x - pa.x, wa.y - pa.y, wa.z - pa.z);
                    if (dp > 3.50 || dp < 1.80 || nearLigD < 1.80) continue;

                    // Verify non-collapsed tetrahedral water angle (∠Lig–HOH–Prot ≥ 70°)
                    const vPx = pa.x - wa.x, vPy = pa.y - wa.y, vPz = pa.z - wa.z;
                    const cosAng = Math.max(-1, Math.min(1, (vLx * vPx + vLy * vPy + vLz * vPz) / (nearLigD * dp)));
                    const angleDeg = Math.acos(cosAng) * (180 / Math.PI);
                    if (angleDeg < 70.0) continue;

                    const pAtomName = String(pa.atom || pe).toUpperCase();
                    const pChain = pa.chain || 'A';
                    const pairCore = `${pChain}_${pa.resi}_${pAtomName}_${lAtomName}`;
                    if (directPolarSet.has(pairCore)) continue;

                    const dedupKey = `WB_${pairCore}`;
                    if (!seenPair.has(dedupKey)) {
                        seenPair.add(dedupKey);
                        interactions.push({
                            type: 'Water Bridge',
                            subtype: `via HOH${wa.resi}`,
                            color: TYPE_COLORS['Water Bridge'],
                            ligand_id: chosen.seq_num,
                            ligand_chain: chosen.chain,
                            ligand_name: chosen.name,
                            ligand_atom: lAtomName,
                            ligand_pos: [Number(nearLig.x), Number(nearLig.y), Number(nearLig.z)],
                            prot_res: String(pa.resn || '').toUpperCase(),
                            prot_chain: pChain,
                            prot_seq: pa.resi,
                            prot_atom: pAtomName,
                            prot_pos: [Number(pa.x), Number(pa.y), Number(pa.z)],
                            water_resi: wa.resi,
                            water_chain: wa.chain || pChain,
                            water_pos: [Number(wa.x), Number(wa.y), Number(wa.z)],
                            d_lig_wat: Number(nearLigD.toFixed(2)),
                            d_wat_prot: Number(dp.toFixed(2)),
                            bridge_angle: Number(angleDeg.toFixed(1)),
                            distance: Number(Math.max(nearLigD, dp).toFixed(3))
                        });
                    }
                }
            }

            interactions.sort((a, b) => a.distance - b.distance);
        }

        return {
            ligands,
            interactions: interactions.slice(0, 60),
            pocket_residues: Array.from(pocketSet)
        };
    }

    async function fetchAndDetectLigands(pdbId, autoTarget = null) {
        const dropdown = document.getElementById('ligand-select-dropdown');
        const countBadge = document.getElementById('badge-ligand-count');
        if (dropdown) dropdown.innerHTML = '<option value="">Detecting non-polymer ligands...</option>';

        let data = null;
        if (hasCarboxApiBackend()) {
            try {
                const apiBase = getCarboxApiBase();
                const res = await fetch(`${apiBase}/api/ligands/${pdbId.toLowerCase()}`, { mode: apiBase ? 'cors' : 'same-origin' });
                if (res.ok) {
                    data = await res.json();
                }
            } catch (e) {
                console.warn('[Ligands] Backend API detection error, switching to client-side 3D detector:', e);
            }
        }
        if (!data || !Array.isArray(data.ligands)) {
            data = detectLigandsClientSide(autoTarget);
        }
        activeLigandsData = data;

        const ligands = data.ligands || [];
        if (countBadge) {
            countBadge.textContent = ligands.length;
            countBadge.style.display = ligands.length ? 'inline-block' : 'none';
        }

        if (!dropdown) return;
        dropdown.innerHTML = '';

        const tr = (k, v) => (typeof studio.t === 'function' ? studio.t(k, v) : k);
        if (!ligands.length) {
            dropdown.innerHTML = `<option value="">${tr('lig_none_found')}</option>`;
            renderLigandInteractionsTable([]);
            return;
        }

        let targetLig = ligands[0];
        ligands.forEach((lig) => {
            const opt = document.createElement('option');
            opt.value = lig.id;
            opt.textContent = tr('lig_opt_fmt', {
                name: lig.name,
                ch: lig.chain,
                resi: `${lig.seq_num}${lig.icode ? ':' + lig.icode : ''}`,
                n: lig.num_atoms,
                met: lig.is_metal ? tr('lig_metal_tag') : ''
            });
            dropdown.appendChild(opt);

            if (autoTarget) {
                const at = String(autoTarget).trim().toUpperCase();
                if (lig.id.toUpperCase().includes(at) || lig.name.toUpperCase() === at || lig.chain.toUpperCase() === at || String(lig.seq_num) === at) {
                    targetLig = lig;
                }
            }
        });

        dropdown.value = targetLig.id;
        selectedLigandId = targetLig.id;

        // ONLY render into 3D scene if user opened the Ligand Explorer or a preset was requested
        const modal = document.getElementById('modal-ligand-explorer');
        const isModalOpen = modal && modal.style.display === 'flex';
        if (autoTarget || isModalOpen || studio.pendingLigandPreset) {
            await selectAndRenderLigand(targetLig.id);
        } else if (hasCarboxApiBackend()) {
            const apiBase = getCarboxApiBase();
            fetch(`${apiBase}/api/ligands/${studio.currentPdbId.toLowerCase()}?ligand=${targetLig.seq_num}`, { mode: apiBase ? 'cors' : 'same-origin' })
                .then(r => r.ok ? r.json() : null)
                .then(sd => {
                    if (sd && Array.isArray(sd.interactions) && sd.interactions.length) {
                        activeLigandInteractions = sd.interactions;
                    } else {
                        activeLigandInteractions = (data.interactions && data.interactions.length)
                            ? data.interactions
                            : detectLigandsClientSide(targetLig.id).interactions;
                    }
                    renderLigandInteractionsTable(activeLigandInteractions);
                }).catch(() => {
                    activeLigandInteractions = detectLigandsClientSide(targetLig.id).interactions;
                    renderLigandInteractionsTable(activeLigandInteractions);
                });
        } else {
            activeLigandInteractions = (data.interactions && data.interactions.length)
                ? data.interactions
                : detectLigandsClientSide(targetLig.id).interactions;
            renderLigandInteractionsTable(activeLigandInteractions);
        }
    }

    async function selectAndRenderLigand(ligandId, opts = {}) {
        selectedLigandId = ligandId;
        activeHighlightInteraction = null;
        if (!studio.viewer || !activeLigandsData) return;

        const lig = (activeLigandsData.ligands || []).find(l => l.id === ligandId);
        if (!lig) return;

        let loadedFromApi = false;
        if (hasCarboxApiBackend()) {
            try {
                const apiBase = getCarboxApiBase();
                const res = await fetch(`${apiBase}/api/ligands/${studio.currentPdbId.toLowerCase()}?ligand=${lig.seq_num}`, { mode: apiBase ? 'cors' : 'same-origin' });
                if (res.ok) {
                    const specificData = await res.json();
                    activeLigandInteractions = (specificData.interactions || []).map(it => ({
                        ...it,
                        ligand_chain: it.ligand_chain || lig.chain
                    }));
                    if (specificData.pocket_residues) {
                        activeLigandsData.pocket_residues = specificData.pocket_residues;
                    }
                    loadedFromApi = true;
                }
            } catch (_) {}
        }
        if (!loadedFromApi) {
            const clientFallback = detectLigandsClientSide(lig.id);
            activeLigandInteractions = clientFallback.interactions.length ? clientFallback.interactions : (activeLigandsData.interactions || []);
            if (!activeLigandsData.pocket_residues || !activeLigandsData.pocket_residues.length) {
                activeLigandsData.pocket_residues = clientFallback.pocket_residues;
            }
        }

        renderLigandInteractions3D({ skipCameraFocus: Boolean(opts.skipCameraFocus) });
    }

    function interactionMatchesHighlight(a, b) {
        if (!a || !b) return false;
        return a.type === b.type
            && a.prot_chain === b.prot_chain
            && String(a.prot_seq) === String(b.prot_seq)
            && a.prot_atom === b.prot_atom
            && a.ligand_atom === b.ligand_atom;
    }

    function renderLigandInteractions3D(opts = {}) {
        if (!studio.viewer) return;
        const highlightInt = opts.highlightInteraction !== undefined ? opts.highlightInteraction : activeHighlightInteraction;
        const skipCameraFocus = Boolean(opts.skipCameraFocus);

        clearLigand3DVisuals();

        if (!selectedLigandId || !activeLigandsData) return;
        const lig = (activeLigandsData.ligands || []).find(l => l.id === selectedLigandId);
        if (!lig) return;

        isPocket3DActive = true;
        const ligSel = { chain: lig.chain, resi: lig.seq_num, resn: lig.name };

        if (pocketFocusMode) {
            // Translucent ghost background for non-pocket protein
            studio.viewer.setStyle({}, {
                cartoon: { color: 'spectrum', opacity: 0.18 },
                stick: { hidden: true }
            });

            // Highlight pocket residues (< 5.0 Å) with consistent depth-cued coloring
            const pocketRes = activeLigandsData.pocket_residues || [];
            pocketRes.forEach(rKey => {
                const parts = rKey.split(':');
                if (parts.length >= 3) {
                    const pChain = parts[0];
                    const pSeq = parseInt(parts[1], 10);
                    const pName = parts[2];
                    if (!['HOH', 'WAT', 'DOD'].includes(pName)) {
                        studio.viewer.setStyle({ chain: pChain, resi: pSeq }, {
                            cartoon: { color: 'spectrum', opacity: 0.25 },
                            stick: { colorfunc: studio.getDepthAtomColor, radius: 0.11 }
                        });

                        if (showPocketLabels) {
                            const atms = studio.viewer.selectedAtoms({ chain: pChain, resi: pSeq });
                            const labelAtom = (atms || []).find(a => a.atom === 'CA') || (atms && atms[0]);
                            if (labelAtom) {
                                const lbl = studio.viewer.addLabel(`${pName} ${pSeq}`, {
                                    position: { x: labelAtom.x, y: labelAtom.y + 0.45, z: labelAtom.z },
                                    backgroundColor: '#000000',
                                    backgroundOpacity: 0.62,
                                    fontColor: '#38bdf8',
                                    fontSize: 10,
                                    showBackground: true,
                                    borderColor: '#38bdf8',
                                    borderThickness: 0.8
                                });
                                if (lbl) ligand3DLabels.push(lbl);
                            }
                        }
                    }
                }
            });

            // Target Ligand rendered in glossy 2:1 WebGL Ball-and-Stick (ball 0.38Å, stick 0.19Å)
            studio.viewer.setStyle(ligSel, {
                stick: { colorfunc: studio.getDepthAtomColor, radius: 0.19 },
                sphere: { colorfunc: studio.getDepthAtomColor, radius: 0.38, quality: 6 }
            });

            if (!skipCameraFocus) {
                const allLigAtoms = studio.viewer.selectedAtoms(ligSel) || [];
                if (allLigAtoms.length > 0) {
                    const ligLabel = `[${lig.name}] ${lig.chain}:${lig.seq_num}`;
                    const ligClick = allLigAtoms.length === 1 ? allLigAtoms[0]
                        : (allLigAtoms.find(a => String(a.atom || '').toUpperCase() === 'C1') || allLigAtoms[0]);
                    studio.autoSelectAndFocusAtom(allLigAtoms, ligLabel, ligClick, true, {
                        preserveStyles: true,
                        forceZoom: true,
                        eyeDist: 20.5
                    });
                } else {
                    studio.safeZoomToAtoms(ligSel, 0);
                }
            }
        }

        // Filter interactions by active chip
        const filtered = activeLigandInteractions.filter(i => {
            if (activeLigandFilter === 'all') return true;
            return i.type === activeLigandFilter;
        });

        // Draw 3D interaction cylinders (true 2-leg water bridges + highlight halos)
        filtered.forEach(int => {
            const p1 = { x: int.ligand_pos[0], y: int.ligand_pos[1], z: int.ligand_pos[2] };
            const p2 = { x: int.prot_pos[0], y: int.prot_pos[1], z: int.prot_pos[2] };
            const isHighlighted = interactionMatchesHighlight(int, highlightInt);
            const col = isHighlighted ? '#fbbf24' : (int.color || '#10b981');
            const baseRad = int.type === 'Hydrogen Bond' ? 0.08 : (int.type === 'Salt Bridge' ? 0.11 : 0.06);
            const rad = isHighlighted ? 0.13 : baseRad;

            if (int.type === 'Water Bridge' && Array.isArray(int.water_pos) && int.water_pos.length === 3) {
                const pw = { x: int.water_pos[0], y: int.water_pos[1], z: int.water_pos[2] };
                // Highlight bridging crystallographic water oxygen sphere
                const wSph = studio.viewer.addSphere({
                    center: pw,
                    radius: isHighlighted ? 0.44 : 0.34,
                    color: isHighlighted ? '#38bdf8' : '#0ea5e9',
                    opacity: 0.88
                });
                if (wSph) ligand3DShapes.push(wSph);

                // Leg 1: Ligand ↔ HOH
                const cyl1 = studio.viewer.addCylinder({
                    start: p1, end: pw, radius: rad, color: col, dashed: true, fromCap: 1, toCap: 1
                });
                if (cyl1) ligand3DShapes.push(cyl1);

                // Leg 2: HOH ↔ Protein
                const cyl2 = studio.viewer.addCylinder({
                    start: pw, end: p2, radius: rad, color: col, dashed: true, fromCap: 1, toCap: 1
                });
                if (cyl2) ligand3DShapes.push(cyl2);

                if (showPocketLabels || isHighlighted) {
                    const d1 = typeof int.d_lig_wat === 'number' ? int.d_lig_wat : int.distance;
                    const d2 = typeof int.d_wat_prot === 'number' ? int.d_wat_prot : int.distance;
                    const lblW = studio.viewer.addLabel(`HOH${int.water_resi || ''} (${d1.toFixed(2)} / ${d2.toFixed(2)} Å)`, {
                        position: { x: pw.x, y: pw.y + 0.42, z: pw.z },
                        backgroundColor: 'rgba(15, 23, 42, 0.92)',
                        fontColor: col,
                        fontSize: 10,
                        showBackground: true,
                        borderColor: col,
                        borderWidth: 1
                    });
                    if (lblW) ligand3DLabels.push(lblW);
                }
            } else {
                const cyl = studio.viewer.addCylinder({
                    start: p1,
                    end: p2,
                    radius: rad,
                    color: col,
                    dashed: true,
                    fromCap: 1,
                    toCap: 1,
                    clickable: true,
                    callback: () => {
                        showToast(`Interaction: ${int.type} (${int.ligand_name}:${int.ligand_atom} ... ${int.prot_res} ${int.prot_seq}:${int.prot_atom}) = ${int.distance} Å`, 'info');
                    }
                });
                if (cyl) ligand3DShapes.push(cyl);

                if (showPocketLabels || isHighlighted) {
                    const distLbl = studio.viewer.addLabel(`${int.distance.toFixed(2)} Å`, {
                        position: { x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2, z: (p1.z + p2.z) / 2 },
                        backgroundColor: 'rgba(15, 23, 42, 0.92)',
                        fontColor: col,
                        fontSize: isHighlighted ? 11 : 10,
                        showBackground: true,
                        borderColor: col,
                        borderWidth: 1
                    });
                    if (distLbl) ligand3DLabels.push(distLbl);
                }
            }

            // Crisp translucent halos on the two zoomed contact atoms
            if (isHighlighted) {
                [p1, p2].forEach(pt => {
                    const halo = studio.viewer.addSphere({
                        center: pt,
                        radius: 0.52,
                        color: '#fbbf24',
                        opacity: 0.28
                    });
                    if (halo) ligand3DShapes.push(halo);
                });
            }
        });

        studio.viewer.render();
        studio.enableAtomClickInteraction();
        updateInteractionCounts();
        renderLigandInteractionsTable(filtered);
    }

    function updateInteractionCounts() {
        const all = activeLigandInteractions.length;
        const hb = activeLigandInteractions.filter(i => i.type === 'Hydrogen Bond').length;
        const sb = activeLigandInteractions.filter(i => i.type === 'Salt Bridge').length;
        const pi = activeLigandInteractions.filter(i => i.type === 'Pi Interaction').length;
        const hp = activeLigandInteractions.filter(i => i.type === 'Hydrophobic').length;
        const hg = activeLigandInteractions.filter(i => i.type === 'Halogen Bond').length;
        const mt = activeLigandInteractions.filter(i => i.type === 'Metal Coordination').length;
        const wb = activeLigandInteractions.filter(i => i.type === 'Water Bridge').length;

        safeSet('count-all', all);
        safeSet('count-hbonds', hb);
        safeSet('count-salt', sb);
        safeSet('count-pi', pi);
        safeSet('count-hydro', hp);
        safeSet('count-halogen', hg);
        safeSet('count-metals', mt);
        safeSet('count-water', wb);
    }

    function localizeInteractionType(type) {
        const tr = (k, v) => (typeof studio.t === 'function' ? studio.t(k, v) : k);
        const map = {
            'Hydrogen Bond': 'int_hbond',
            'Salt Bridge': 'int_salt',
            'Pi Interaction': 'int_pi',
            'Hydrophobic': 'int_hydro',
            'Halogen Bond': 'int_halogen',
            'Metal Coordination': 'int_metal',
            'Water Bridge': 'int_water'
        };
        return map[type] ? tr(map[type]) : type;
    }

    function zoomToInteractionIn3D(int) {
        if (!int || !studio.viewer) return;
        const lig = (activeLigandsData?.ligands || []).find(l => l.id === selectedLigandId);
        const ligChain = int.ligand_chain || lig?.chain || 'A';
        const ligAtom = {
            x: int.ligand_pos[0], y: int.ligand_pos[1], z: int.ligand_pos[2],
            atom: int.ligand_atom, elem: String(int.ligand_atom || '').replace(/[0-9]/g, '').slice(0, 1),
            resn: int.ligand_name, resi: int.ligand_id, chain: ligChain
        };
        const protAtom = {
            x: int.prot_pos[0], y: int.prot_pos[1], z: int.prot_pos[2],
            atom: int.prot_atom, elem: String(int.prot_atom || '').replace(/[0-9]/g, '').slice(0, 1),
            resn: int.prot_res, resi: int.prot_seq, chain: int.prot_chain || 'A'
        };
        const focusAtoms = [ligAtom, protAtom];
        let distSummary = `${int.distance.toFixed(2)} Å`;
        if (int.type === 'Water Bridge' && Array.isArray(int.water_pos) && int.water_pos.length === 3) {
            focusAtoms.push({
                x: int.water_pos[0], y: int.water_pos[1], z: int.water_pos[2],
                atom: 'O', elem: 'O', resn: 'HOH', resi: int.water_resi || 0, chain: int.water_chain || protAtom.chain
            });
            if (typeof int.d_lig_wat === 'number' && typeof int.d_wat_prot === 'number') {
                distSummary = `via HOH${int.water_resi || ''} · ${int.d_lig_wat.toFixed(2)} / ${int.d_wat_prot.toFixed(2)} Å`;
            }
        }
        const locType = localizeInteractionType(int.type);
        const label = `${locType}: ${int.prot_res}${int.prot_seq}:${int.prot_atom} ↔ ${int.ligand_name}:${int.ligand_atom} (${distSummary})`;

        activeHighlightInteraction = int;
        // Render pocket + highlighted contact WITHOUT resetting zoom to whole ligand
        renderLigandInteractions3D({ highlightInteraction: int, skipCameraFocus: true });
        // Force-zoom closely onto the exact interaction while preserving pocket ball-and-stick styles
        studio.autoSelectAndFocusAtom(focusAtoms, label, ligAtom, true, {
            preserveStyles: true,
            forceZoom: true,
            eyeDist: 15.0
        });
        // Dismiss modal so the zoomed 3D interaction is immediately visible, with non-blocking floating pill
        hideLigandModalKeep3D(label);
        showToast(label, 'info');
    }

    function renderLigandInteractionsTable(interactions) {
        const tr = (k, v) => (typeof studio.t === 'function' ? studio.t(k, v) : k);
        const tbody = document.getElementById('ligand-contacts-tbody');
        if (!tbody) return;

        if (!interactions.length) {
            tbody.innerHTML = `<tr><td colspan="6" style="text-align: center; color: var(--text-muted); padding: 24px;">${tr('lig_no_contacts')}</td></tr>`;
            return;
        }

        tbody.innerHTML = interactions.map((item, idx) => {
            const typeBadgeColor = item.color || '#10b981';
            const locType = localizeInteractionType(item.type);
            const isWB = item.type === 'Water Bridge' && typeof item.d_lig_wat === 'number' && typeof item.d_wat_prot === 'number';
            const wbSub = isWB
                ? `<div style="font-size:9.5px;color:#7dd3fc;margin-top:2px;font-family:var(--font-mono);">${tr('lig_via_water', { resi: item.water_resi || '' })}</div>`
                : '';
            const distText = isWB
                ? `${item.d_lig_wat.toFixed(2)} / ${item.d_wat_prot.toFixed(2)} Å`
                : `${item.distance.toFixed(3)} Å`;
            return `
                <tr data-idx="${idx}" style="cursor: pointer;">
                    <td>
                        <span class="int-type-badge" style="background: ${typeBadgeColor}22; color: ${typeBadgeColor}; border: 1px solid ${typeBadgeColor}66;">${locType}</span>
                        ${wbSub}
                    </td>
                    <td><strong>${item.prot_res} ${item.prot_seq}</strong> (${tr('lig_chain_lbl', { ch: item.prot_chain })})</td>
                    <td><code style="color: var(--accent-cyan);">${item.prot_atom}</code></td>
                    <td><code style="color: var(--accent-emerald, #10b981);">${item.ligand_name}:${item.ligand_atom}</code></td>
                    <td><span class="dist-badge" dir="ltr" style="background: rgba(255,255,255,0.06); color: ${item.distance <= 2.8 ? '#10b981' : (item.distance <= 3.2 ? '#38bdf8' : '#94a3b8')};">${distText}</span></td>
                    <td>
                        <button type="button" class="chip-btn btn-zoom-contact" data-idx="${idx}" style="padding: 2px 8px; font-size: 10px;">
                            <i class="fa-solid fa-crosshairs"></i> ${tr('lig_btn_zoom')}
                        </button>
                    </td>
                </tr>
            `;
        }).join('');

        tbody.querySelectorAll('tr[data-idx]').forEach(rowEl => {
            const idx = parseInt(rowEl.dataset.idx, 10);
            const int = interactions[idx];
            if (!int) return;
            rowEl.addEventListener('click', () => zoomToInteractionIn3D(int));
        });

        tbody.querySelectorAll('.btn-zoom-contact').forEach(btn => {
            btn.addEventListener('click', (e) => {
                e.stopPropagation();
                const idx = parseInt(btn.dataset.idx, 10);
                const int = interactions[idx];
                if (int) zoomToInteractionIn3D(int);
            });
        });
    }

    function exportLigandInteractionsCsv() {
        if (!activeLigandInteractions.length) {
            showToast('No active ligand interactions to export.', 'error');
            return;
        }
        const headers = ['Type', 'Subtype', 'Ligand_ID', 'Ligand_Name', 'Ligand_Atom', 'Protein_Chain', 'Protein_Res', 'Protein_Seq', 'Protein_Atom', 'Distance_A'];
        const rows = activeLigandInteractions.map(i => [
            `"${i.type}"`,
            `"${i.subtype || ''}"`,
            `"${i.ligand_id}"`,
            `"${i.ligand_name}"`,
            `"${i.ligand_atom}"`,
            `"${i.prot_chain}"`,
            `"${i.prot_res}"`,
            i.prot_seq,
            `"${i.prot_atom}"`,
            i.distance
        ].join(','));
        const csv = [headers.join(','), ...rows].join('\n');
        const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `ligand_interactions_${studio.currentPdbId.toLowerCase()}_${selectedLigandId || 'all'}.csv`;
        a.click();
        URL.revokeObjectURL(url);
        showToast('Exported ligand interaction telemetry as CSV.', 'success');
    }

    function exportLigandCarboxMolScript() {
        if (!selectedLigandId || !activeLigandsData) {
            showToast('No active ligand selected for export.', 'error');
            return;
        }
        const lig = (activeLigandsData.ligands || []).find(l => l.id === selectedLigandId);
        if (!lig) return;

        const cxl = [
            `# ==============================================================================`,
            `# CarboxMol Binding Pocket Macro Script (.cxl)`,
            `# Target Structure : ${studio.currentPdbId.toUpperCase()}`,
            `# Author           : Suleiman M Hajizadeh & Garib N Murshudov`,
            `# Ligand Identifier: ${lig.name} (Chain ${lig.chain}, Res ${lig.seq_num})`,
            `# ==============================================================================`,
            `load_structure ${studio.currentPdbId.toUpperCase()} --source=pdbe --type=cif`,
            `set_view_preset high_contrast_dark`,
            `style_cartoon --enabled=true`,
            `select_ligand --name=${lig.name} --chain=${lig.chain} --resi=${lig.seq_num}`,
            `focus_pocket --radius=5.0 --include_waters=true`,
            `center_camera ${lig.chain}:${lig.seq_num} --zoom=16`
        ].join('\n');

        const blob = new Blob([cxl], { type: 'text/plain;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `pocket_${studio.currentPdbId.toLowerCase()}_${lig.name.toLowerCase()}.cxl`;
        a.click();
        URL.revokeObjectURL(url);
        showToast(`Exported Pocket Macro: pocket_${studio.currentPdbId.toLowerCase()}_${lig.name.toLowerCase()}.cxl`, 'success');
    }

    function closeAllModals() {
        try { studio.closeModuleInspectorModal?.(true); } catch (_) {}
        try { studio.closeGotoAtomModal(); } catch (_) {}
        try { studio.closeShortcutsModal(); } catch (_) {}
        try { studio.closeRefineModal(); } catch (_) {}
        try {
            const lm = document.getElementById('modal-ligand-explorer');
            if (lm && lm.style.display !== 'none' && lm.style.display !== '') {
                closeLigandModal();
            }
        } catch (_) {}
        try { studio.closeCxlModal(); } catch (_) {}
        try { studio.closeDownloadHubModal(); } catch (_) {}
        ['modal-ref-structures', 'modal-density-profile', 'modal-gromacs-md', 'modal-molecular-docking', 'modal-structure-align', 'modal-export-studio', 'modal-refinement-suite'].forEach(id => {
            const el = document.getElementById(id);
            if (el) el.style.display = 'none';
        });
    }


    // Ligand Explorer Event Handlers
    const btnLigands = document.getElementById('btn-studio-ligands');
    if (btnLigands) btnLigands.addEventListener('click', openLigandModal);

    const btnCloseLigand = document.getElementById('btn-close-ligand-modal');
    if (btnCloseLigand) btnCloseLigand.addEventListener('click', closeLigandModal);

    const modalLigand = document.getElementById('modal-ligand-explorer');
    if (modalLigand) {
        modalLigand.addEventListener('click', (e) => {
            if (e.target === modalLigand) closeLigandModal();
        });
    }

    const ligandSelectDropdown = document.getElementById('ligand-select-dropdown');
    if (ligandSelectDropdown) {
        ligandSelectDropdown.addEventListener('change', (e) => {
            selectAndRenderLigand(e.target.value);
        });
    }

    const btnTogglePocketFocus = document.getElementById('btn-toggle-pocket-focus');
    if (btnTogglePocketFocus) {
        btnTogglePocketFocus.addEventListener('click', () => {
            const tr = (k, v) => (typeof studio.t === 'function' ? studio.t(k, v) : k);
            pocketFocusMode = !pocketFocusMode;
            btnTogglePocketFocus.classList.toggle('active', pocketFocusMode);
            btnTogglePocketFocus.classList.toggle('primary', pocketFocusMode);
            const lblEl = document.getElementById('lbl-pocket-focus');
            if (lblEl) lblEl.innerHTML = pocketFocusMode ? tr('lig_focus_pocket') : tr('lig_full_view');
            renderLigandInteractions3D();
        });
    }

    const btnTogglePocketLabels = document.getElementById('btn-toggle-pocket-labels');
    if (btnTogglePocketLabels) {
        btnTogglePocketLabels.addEventListener('click', () => {
            const tr = (k, v) => (typeof studio.t === 'function' ? studio.t(k, v) : k);
            showPocketLabels = !showPocketLabels;
            btnTogglePocketLabels.classList.toggle('active', showPocketLabels);
            safeSet('lbl-pocket-labels', showPocketLabels ? tr('lig_labels_on') : tr('lig_labels_off'));
            renderLigandInteractions3D();
        });
    }

    if (typeof studio.onLanguageChange === 'function') {
        studio.onLanguageChange(() => {
            const tr = (k, v) => (typeof studio.t === 'function' ? studio.t(k, v) : k);
            const lblF = document.getElementById('lbl-pocket-focus');
            if (lblF) lblF.innerHTML = pocketFocusMode ? tr('lig_focus_pocket') : tr('lig_full_view');
            safeSet('lbl-pocket-labels', showPocketLabels ? tr('lig_labels_on') : tr('lig_labels_off'));
            if (activeLigandInteractions.length) {
                const filtered = activeLigandInteractions.filter(i => activeLigandFilter === 'all' || i.type === activeLigandFilter);
                renderLigandInteractionsTable(filtered);
            } else if (activeLigandsData && (!activeLigandsData.ligands || !activeLigandsData.ligands.length)) {
                const dropdown = document.getElementById('ligand-select-dropdown');
                if (dropdown) dropdown.innerHTML = `<option value="">${tr('lig_none_found')}</option>`;
                renderLigandInteractionsTable([]);
            }
        });
    }

    const btnExportLigCsv = document.getElementById('btn-export-ligand-csv');
    if (btnExportLigCsv) btnExportLigCsv.addEventListener('click', exportLigandInteractionsCsv);

    const btnExportLigPymol = document.getElementById('btn-export-ligand-cxl');
    if (btnExportLigPymol) btnExportLigPymol.addEventListener('click', exportLigandCarboxMolScript);

    const btnRedockLigand = document.getElementById('btn-ligand-redock');
    if (btnRedockLigand) {
        btnRedockLigand.addEventListener('click', () => {
            const targetId = selectedLigandId;
            exitLigandPocketView(false);
            if (typeof studio.openDockingModal === 'function') {
                studio.openDockingModal(targetId);
            }
        });
    }

    const btnLigandView3d = document.getElementById('btn-ligand-view-3d');
    if (btnLigandView3d) {
        btnLigandView3d.addEventListener('click', () => {
            renderLigandInteractions3D({ skipCameraFocus: false });
            hideLigandModalKeep3D();
        });
    }

    const btnLigandBarOpen = document.getElementById('btn-ligand-bar-open');
    if (btnLigandBarOpen) btnLigandBarOpen.addEventListener('click', () => openLigandModal());

    const btnLigandBarExit = document.getElementById('btn-ligand-bar-exit');
    if (btnLigandBarExit) btnLigandBarExit.addEventListener('click', () => exitLigandPocketView(true));

    document.querySelectorAll('#interaction-filter-chips .int-chip').forEach(chip => {
        chip.addEventListener('click', () => {
            document.querySelectorAll('#interaction-filter-chips .int-chip').forEach(c => c.classList.remove('active'));
            chip.classList.add('active');
            activeLigandFilter = chip.dataset.type;
            renderLigandInteractions3D({ skipCameraFocus: true });
        });
    });

    return {
        openLigandModal,
        closeLigandModal,
        hideLigandModalKeep3D,
        hideLigandFloatingBar,
        exitLigandPocketView,
        closeAllModals,
        fetchAndDetectLigands,
        selectAndRenderLigand,
        renderLigandInteractions3D,
        exportLigandInteractionsCsv,
        exportLigandCarboxMolScript,
        getActiveLigandsData: () => activeLigandsData
    };
}
