---
title: "Portal Overview — carboxmol.github.io"
repo: "carboxmol/carboxmol.github.io"
organization: "carboxmol"
type: overview
languages: [en, az]
tags: [llm-wiki, overview, carboxmol, webgl, gromacs, pwa]
created: 2026-12-20
updated: 2026-12-20
---

# Portal Overview — `carboxmol/carboxmol.github.io`

## 🇬🇧 English

### Executive Summary
`carboxmol.github.io` is the public distribution of **CarboxMol (`v0.9.0`)**, a browser-native 3D macromolecular crystallography workbench, anomalous carboxyl protonation / Low-Barrier Hydrogen Bond (LBHB) survey dashboard, and in-browser GROMACS molecular dynamics & molecular docking studio engineered by Suleiman M Hajizadeh.

### Verified Core Subsystems on Disk
1. **Multi-Page Static Application (7 HTML Pages)**:
   - `index.html` (landing hub), `studio.html` (207 KB 3D WebGL Workbench), `dashboard.html` (53 KB survey & telemetry dashboard), `docs.html` (Carbox vs. CarboxMol Read the Docs hub), `downloads.html` (desktop/wheel/CLI distribution hub), `maintenance.html`, and `404.html`.
2. **Modular ES Studio Engine (`js/studio/`, 22 files)**:
   - **Crystallography & Electron Density**: Pure-binary CCP4/MRC2014 parser (`ccp4-binary.js`), marching-cubes/wireframe isosurface renderer (`chicken-wire.js`), 1D density profile & histogram inspectors (`density-profile.js`, `density-histogram.js`), diffraction telemetry (`diffraction-parser.js`), symmetry mates (`symmetry-mates.js`), and unmodeled difference blobs (`crystal-nav.js`).
   - **In-Browser Molecular Dynamics & Docking**: Browser MM/MD engine with SHAKE constraints (`md-engine.js`, `gromacs-controller.js`, `gro-transpiler.js`) and Vina-calibrated docking (`docking-engine.js`, `docking-controller.js`).
   - **Interactions, Metal Coordination & CLI**: `ligand-pocket.js`, `metal-coordination.js`, `proton-simulation.js`, `restraints-gen.js`, and bottom-docked `.CXL` interpreter (`cli-terminal.js`).
3. **Survey Dataset & Offline Cache**:
   - `data.json` (1.37 MB) holds **1,919** structural records with 22 crystallographic/protonation fields (`PDB`, `Resolution`, `Distance_A`, `Category`, `Carbox_Status`, `Protonation_Verdict`, `Refmac5_Restraint`, etc.).
   - `structures.js` embeds offline reference coordinates (`window.EMBEDDED_STRUCTURES["5GY6"]`).
4. **Trilingual UI & PWA Shell**:
   - `js/i18n/dashboard-i18n.js` and `js/i18n/studio-i18n.js` support English (`en`), Azerbaijani (`az`), and Hebrew (`he`).
   - `sw.js` (`carboxmol-pwa-v0.9.0`), `pwa-sync.js`, and `manifest.json` provide offline App Shell pre-caching and standalone window launch (`start_url: "./studio.html"`).

### Cross-Links
- [Wiki Index](index.md) · [Raw Sources](raw/README.md) · [Log](log.md)
- [Site Structure & Pages](entities/site-structure-and-pages.md) · [Web Architecture & Publishing](concepts/web-architecture-and-publishing.md) · [Portal & Content Map](syntheses/portal-and-content-map.md)
- Schema: [AGENTS.md](../AGENTS.md) · [CLAUDE.md](../CLAUDE.md)

---

## 🇦🇿 Azərbaycan dili

### Ümumi İcmal
`carboxmol.github.io` Süleyman M Hacızadə tərəfindən hazırlanmış **CarboxMol (`v0.9.0`)** platformasının ictimai veb tətbiqidir. O, 3D makromolekulyar kristalloqrafiya iş masasını, anomal karboksil protonlaşması / LBHB analitika panelini, brauzerdaxili GROMACS molekulyar dinamikasını və molekulyar dokinq studiyasını vahid PWA platformasında birləşdirir.

### Diskdə Təsdiqlənmiş Əsas Alt-Sistemlər
1. **Çoxsəhifəli Statik Tətbiq (7 HTML Səhifəsi)**: `index.html`, `studio.html` (3D WebGL Studiyası), `dashboard.html` (Analitika Paneli), `docs.html` (Sənədlər), `downloads.html` (Yükləmə Mərkəzi), `maintenance.html` və `404.html`.
2. **Modulyar ES Studiya Mühərriki (`js/studio/`, 22 fayl)**:
   - *Kristalloqrafiya və Elektron Sıxlığı*: `ccp4-binary.js`, `chicken-wire.js`, `density-profile.js`, `density-histogram.js`, `diffraction-parser.js`, `symmetry-mates.js`, `crystal-nav.js`.
   - *Molekulyar Dinamika və Dokinq*: `md-engine.js`, `gromacs-controller.js`, `gro-transpiler.js`, `docking-engine.js`, `docking-controller.js`.
   - *Liqandlar, Metal Koordinasiyası və CLI*: `ligand-pocket.js`, `metal-coordination.js`, `proton-simulation.js`, `restraints-gen.js`, `cli-terminal.js`.
3. **Skrininq Bazası və Oflayn Keş**: `data.json` faylında 22 sahədən ibarət **1,919** struktur kontaktı saxlanılır; `structures.js` oflayn referans koordinatını (`5GY6`) təmin edir.
4. **Üçdilli İnterfeys və PWA**: `js/i18n/` modulları ingilis (`en`), Azərbaycan (`az`) və ivritsə (`he`) dəstəyi verir; `sw.js` (`carboxmol-pwa-v0.9.0`), `pwa-sync.js` və `manifest.json` oflayn işləməni təmin edir.

### Çarpaz Keçidlər
- [Wiki İndeksi](index.md) · [Xam Mənbələr](raw/README.md) · [Jurnal](log.md)
- [Sayt Strukturu və Səhifələr](entities/site-structure-and-pages.md) · [Veb Arxitektura və Nəşr](concepts/web-architecture-and-publishing.md) · [Portal və Məzmun Xəritəsi](syntheses/portal-and-content-map.md)
- Sxem: [AGENTS.md](../AGENTS.md) · [CLAUDE.md](../CLAUDE.md)
