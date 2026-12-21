---
title: "Site Structure and Pages — carboxmol.github.io"
repo: "carboxmol/carboxmol.github.io"
organization: "carboxmol"
type: entity
languages: [en, az]
tags: [llm-wiki, entity, pages, modules, carboxmol, 3dmol]
created: 2026-12-20
updated: 2026-12-20
---

# Site Structure and Pages — `carboxmol/carboxmol.github.io`

## 🇬🇧 English

### 1. HTML Entry Points (7 Pages)
| File | Size (Bytes) | Role |
| :--- | ---: | :--- |
| `index.html` | 42,900 | Portal landing page introducing CarboxMol & Carbox ecosystem |
| `studio.html` | 207,201 | Interactive 3D WebGL crystallography & GROMACS MD / Docking workbench |
| `dashboard.html` | 53,137 | Analytics dashboard over the 1,919-entry `data.json` survey |
| `docs.html` | 30,943 | Documentation router linking Carbox and CarboxMol Read the Docs |
| `downloads.html` | 45,341 | Distribution hub for Python wheels, binaries, CLI tools, and structures |
| `maintenance.html` | 15,310 | Infrastructure maintenance status page |
| `404.html` | 13,964 | Custom error fallback |

### 2. Modular JavaScript Architecture (`js/`)
- **Core (`js/core/`)**:
  - `config.js`: Exports `APP_VERSION` (`'v0.9.0'`), `DEFAULT_SLAB_DEPTH_A` (`10`), `WATER_RESNAMES`, `AA_MAP` (amino acids + `ASH`/`GLH` neutral protonated forms + DNA/RNA residues), `isStaticHost()`, `getCarboxApiBase()`, and `hasCarboxApiBackend()`.
  - `dom.js`: Shared DOM utilities (`safeSet`, `showToast`).
- **Dashboard & i18n**:
  - `js/dashboard/app.js` (63,822 B): Interactive filtering, Chart.js analytics, and contact table rendering over `data.json`.
  - `js/i18n/dashboard-i18n.js` & `js/i18n/studio-i18n.js`: Trilingual (`en`, `az`, `he`) dictionaries.
- **Studio (`js/studio/`, 22 ES Modules)**:
  - `main.js` (593,698 B): Master Studio orchestrator.
  - *Electron Density & Diffraction*: `ccp4-binary.js`, `chicken-wire.js`, `density-histogram.js`, `density-profile.js`, `diffraction-parser.js`.
  - *Crystal Geometry & Restraints*: `crystal-nav.js`, `symmetry-mates.js`, `restraints-gen.js`.
  - *Molecular Dynamics & Docking*: `md-engine.js`, `gromacs-controller.js`, `gro-transpiler.js`, `docking-engine.js`, `docking-controller.js`.
  - *Interactions, Metal & CLI*: `ligand-pocket.js`, `metal-coordination.js`, `proton-simulation.js`, `cli-terminal.js`, `download-hub.js`, `catalog-data.js`, `references-data.js`, `ref-gallery.js`.

### 3. Datasets & Bundled Libraries
- `data.json` (1,919 objects): Fields include `PDB`, `Resolution`, `Occupancy`, `Res1`, `Res2`, `PairType`, `Distance_A`, `Category`, `Closest_Water_A`, `Environment`, `Is_Buried`, `Is_Ultra_Short`, `Is_Symmetry_Mate`, `Symmetry_Op`, `Carbox_Status`, `Is_Reliable`, `Is_Benchmark_20`, `Max_B`, `Max_Bz`, `Nearest_Metal`, `Protonation_Verdict`, `Refmac5_Restraint`.
- `structures.js`: Pre-loads `window.EMBEDDED_STRUCTURES["5GY6"]`.
- `libs/`: `3Dmol-min.js` (WebGL molecular rendering) and `chart.min.js` (dashboard charts).

### Related Pages
- [Wiki Index](../index.md) · [Overview](../overview.md) · [Web Architecture](../concepts/web-architecture-and-publishing.md) · [Portal Map](../syntheses/portal-and-content-map.md) · [Raw Sources](../raw/README.md) · [Log](../log.md)

---

## 🇦🇿 Azərbaycan dili

### 1. HTML Səhifələri (7 Səhifə)
- `index.html` (42,900 B) — Əsas giriş portalı
- `studio.html` (207,201 B) — İnteraktiv 3D WebGL kristalloqrafiya, GROMACS MD və Dokinq studiyası
- `dashboard.html` (53,137 B) — 1,919 qeydlik `data.json` bazası üzərində analitika paneli
- `docs.html` (30,943 B) — Carbox və CarboxMol sənədlərinə keçid mərkəzi
- `downloads.html` (45,341 B) — Python paketləri, masaüstü ikili fayllar və CLI alətləri mərkəzi
- `maintenance.html` (15,310 B) və `404.html` (13,964 B)

### 2. Modulyar JavaScript Arxitekturası (`js/`)
- `js/core/config.js` (`APP_VERSION = 'v0.9.0'`, `AA_MAP` daxil olmaqla `ASH`/`GLH`, `isStaticHost`, `getCarboxApiBase`) və `dom.js`.
- `js/dashboard/app.js` və üçdilli (`en`, `az`, `he`) `js/i18n/` lüğətləri.
- `js/studio/` altında 22 ES modulu (`main.js`, `ccp4-binary.js`, `chicken-wire.js`, `md-engine.js`, `docking-engine.js`, `cli-terminal.js` və s.).

### 3. Verilənlər və Kitabxanalar
- `data.json` (1,919 karboksil kontakt qeydi, 22 sahə), `structures.js` (`5GY6` oflayn PDB keşləməsi), `libs/3Dmol-min.js` və `libs/chart.min.js`.

### Əlaqəli Səhifələr
- [Wiki İndeksi](../index.md) · [İcmal](../overview.md) · [Veb Arxitektura](../concepts/web-architecture-and-publishing.md) · [Portal Xəritəsi](../syntheses/portal-and-content-map.md) · [Xam Mənbələr](../raw/README.md) · [Jurnal](../log.md)
