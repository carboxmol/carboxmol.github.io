---
title: "Portal and Content Map — carboxmol.github.io"
repo: "carboxmol/carboxmol.github.io"
organization: "carboxmol"
type: synthesis
languages: [en, az]
tags: [llm-wiki, synthesis, carboxmol, crystallography, gromacs, docking]
created: 2026-12-20
updated: 2026-12-20
---

# Portal and Content Map — `carboxmol/carboxmol.github.io`

## 🇬🇧 English

### Unified Scientific Workbench Flow
`carboxmol.github.io` transforms the crystallographic validation methodology of **Project Carbox** into an interactive, offline-capable WebGL and simulation suite across five functional pillars:

1. **Discovery & Entry (`index.html` + `docs.html` + `downloads.html`)**:
   - `index.html` introduces the CarboxMol platform, while `docs.html` routes researchers between **Carbox** (the coordinate & restraints engine) and **CarboxMol** (the 3D workbench) documentation on Read the Docs (`carboxmol.readthedocs.io`).
   - `downloads.html` (backed by `js/studio/download-hub.js`) centralizes Python wheel packages, desktop binaries, CLI utilities, and benchmark structures.
2. **Population-Scale Telemetry (`dashboard.html` + `js/dashboard/app.js` + `data.json`)**:
   - Provides searchable analytics across **1,919** structural carboxyl-carboxyl pairs, exposing resolution, B-factor (`Max_B`, `Max_Bz`), solvent proximity (`Closest_Water_A`, `Is_Buried`), metal coordination (`Nearest_Metal`), symmetry operations (`Is_Symmetry_Mate`, `Symmetry_Op`), protonation verdicts, and REFMAC5 restraints.
3. **3D Electron Density & Stereochemical Inspection (`studio.html` + `3Dmol-min.js`)**:
   - `ccp4-binary.js` and `chicken-wire.js` decode CCP4/MRC2014 maps in pure JavaScript and carve `2mFo-DFc` / `mFo-DFc` isosurfaces around structures (including bundled offline `5GY6` in `structures.js` and `LOCAL_REFERENCE_STRUCTURES` in `catalog-data.js`).
   - `symmetry-mates.js`, `crystal-nav.js`, `metal-coordination.js`, `ligand-pocket.js`, and `proton-simulation.js` evaluate symmetry contacts, difference blobs, $\tau_4/\tau_6$ metal geometry, and proton-transfer potential energy surfaces.
4. **In-Browser Molecular Dynamics & Docking (`md-engine.js`, `docking-engine.js`, `cli-terminal.js`)**:
   - Recent `v0.9.0` additions (`2026-12-20`) deliver browser-native MM/MD with SHAKE bond constraints, `.gro`-to-PDB transpilation (`gro-transpiler.js`), Vina-calibrated ligand docking with PubChem lookup (`fetchLigandFromPubChem`), and `.CXL` macro automation (`restraints-gen.js`, `cli-terminal.js`).

### Cross-References
- [Wiki Index](../index.md) · [Overview](../overview.md) · [Site Structure](../entities/site-structure-and-pages.md) · [Web Architecture](../concepts/web-architecture-and-publishing.md) · [Raw Sources](../raw/README.md) · [Log](../log.md)

---

## 🇦🇿 Azərbaycan dili

### Vahid Elmi İş Masası Axını
`carboxmol.github.io` **Project Carbox** kristalloqrafik doğrulama metodologiyasını beş əsas funksional sütun üzərində oflayn işləyə bilən interaktiv WebGL və simulyasiya mühitinə çevirir:

1. **Giriş, Sənədlər və Paylama (`index.html`, `docs.html`, `downloads.html`)**:
   - `docs.html` istifadəçiləri Carbox və CarboxMol Read the Docs sənədlərinə yönləndirir; `downloads.html` isə Python paketlərini, masaüstü binar faylları və CLI alətlərini təqdim edir.
2. **Populyasiya Miqyaslı Analitika (`dashboard.html` + `data.json`)**:
   - `1,919` karboksil-karboksil kontaktı üzrə həlletmə qabiliyyəti, B-faktor (`Max_B`, `Max_Bz`), su məsafəsi (`Closest_Water_A`), metal koordinasiyası (`Nearest_Metal`), simmetriya əməliyyatları və REFMAC5 məhdudiyyətləri üzrə axtarış və vizuallaşdırma aparır.
3. **3D Elektron Sıxlığı və Həndəsi Təftiş (`studio.html` + `3Dmol-min.js`)**:
   - `ccp4-binary.js` və `chicken-wire.js` CCP4/MRC2014 xəritələrini brauzerdə oxuyur; `symmetry-mates.js`, `crystal-nav.js`, `metal-coordination.js`, `ligand-pocket.js` və `proton-simulation.js` kristal simmetriyasını, metal koordinasiyasını və proton ötürülməsini təhlil edir.
4. **Brauzerdaxili Molekulyar Dinamika və Dokinq (`md-engine.js`, `docking-engine.js`, `cli-terminal.js`)**:
   - `v0.9.0` yeniləmələri SHAKE məhdudiyyətli NVT MD simulyasiyalarını, `.gro`-dan PDB-yə çevirməni (`gro-transpiler.js`), Vina əsaslı dokinqi və `.CXL` makro terminalını təmin edir.

### Əlaqəli Səhifələr
- [Wiki İndeksi](../index.md) · [İcmal](../overview.md) · [Sayt Strukturu](../entities/site-structure-and-pages.md) · [Veb Arxitektura](../concepts/web-architecture-and-publishing.md) · [Xam Mənbələr](../raw/README.md) · [Jurnal](../log.md)
