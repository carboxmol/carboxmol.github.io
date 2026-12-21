---
title: "Raw Sources Catalog — carboxmol.github.io"
repo: "carboxmol/carboxmol.github.io"
organization: "carboxmol"
type: raw-index
languages: [en, az]
tags: [llm-wiki, raw-sources, inventory, carboxmol]
created: 2026-12-20
updated: 2026-12-20
---

# Raw Sources Catalog — `carboxmol/carboxmol.github.io`

## 🇬🇧 English

All Layer 1 source files remain completely untouched on disk. *(Note: This repository does not contain a root `README.md`.)*

### Root HTML, Config, PWA & SEO Files
| File | Size (Bytes) | Role |
| :--- | ---: | :--- |
| `index.html` | 42,900 | Main CarboxMol portal landing page |
| `studio.html` | 207,201 | Interactive 3D Crystallography, GROMACS MD & Docking Studio |
| `dashboard.html` | 53,137 | Structural biology survey & pKa anomaly analytics dashboard |
| `docs.html` | 30,943 | Documentation portal selector (Carbox vs. CarboxMol) |
| `downloads.html` | 45,341 | Distribution hub (wheels, desktop binaries, CLI, benchmarks) |
| `maintenance.html` | 15,310 | Maintenance & cluster update status page |
| `404.html` | 13,964 | Custom error fallback page |
| `.nojekyll` | 0 | Bypasses Jekyll processing on GitHub Pages |
| `manifest.json` | 3,255 | PWA manifest (`start_url: "./studio.html"`, `theme_color: "#030814"`) |
| `sw.js` | 6,997 | Universal PWA Service Worker (`carboxmol-pwa-v0.9.0`) |
| `pwa-sync.js` | 4,461 | PWA registration & background update controller (`v0.8.9`) |
| `vercel.json` | 228 | Permanent redirects from Vercel host to `https://carboxmol.github.io/$1` |
| `robots.txt` | 1,062 | Multi-engine crawler rules (`Clean-param` for Yandex, disallows `/libs/`) |
| `sitemap.xml` | 4,366 | Multilingual (`en`, `az`, `he`) XML sitemap |
| `a8f4c2e91b7d3065e4a1f9c82d6b0731.txt` | 32 | Search engine IndexNow verification key |
| `data.json` | 1,368,643 | 1,919 carboxyl contact validation records |
| `structures.js` | 162,843 | Offline reference structure cache (`EMBEDDED_STRUCTURES["5GY6"]`) |
| `favicon.ico`, `favicon.png` | — | Root favicons |

### Stylesheets (`css/` + Root)
- `styles.css` (55,133 B), `studio.css` (172,946 B)
- `css/tokens.css` (1,407 B), `css/site-shell.css` (870 B)
- `css/pages/`: `404.css`, `docs.css`, `downloads.css`, `index.css`, `maintenance.css`

### Modular JavaScript (`js/`) & Third-Party Libraries (`libs/`)
- `js/core/`: `config.js` (3,772 B), `dom.js` (1,711 B)
- `js/dashboard/`: `app.js` (63,822 B)
- `js/i18n/`: `dashboard-i18n.js` (26,113 B), `studio-i18n.js` (83,673 B)
- `js/studio/` (22 ES modules): `catalog-data.js`, `ccp4-binary.js`, `chicken-wire.js`, `cli-terminal.js`, `crystal-nav.js`, `density-histogram.js`, `density-profile.js`, `diffraction-parser.js`, `docking-controller.js`, `docking-engine.js`, `download-hub.js`, `gro-transpiler.js`, `gromacs-controller.js`, `ligand-pocket.js`, `main.js` (593,698 B), `md-engine.js`, `metal-coordination.js`, `proton-simulation.js`, `ref-gallery.js`, `references-data.js`, `restraints-gen.js`, `symmetry-mates.js`
- `libs/`: `3Dmol-min.js`, `chart.min.js`

### Brand & PWA Assets (`assets/`)
- 21 files including `carbox_logo.{png,svg}`, `carboxmol_logo.png`, `docs_logo.svg`, `og-image.png`, Apple Touch icons (`152`, `167`, `180`), favicons (`32`, `64`), and PWA icons (`128` to `1024`, plus maskable `192` and `512`).

### Navigation
- [Wiki Index](../index.md) · [Overview](../overview.md) · [Site Structure](../entities/site-structure-and-pages.md) · [Web Architecture](../concepts/web-architecture-and-publishing.md) · [Portal Map](../syntheses/portal-and-content-map.md) · [Log](../log.md)

---

## 🇦🇿 Azərbaycan dili

1-ci Qata aid bütün xam mənbə faylları diskdə dəyişdirilmədən saxlanılır. *(Qeyd: Bu repozitoriyada kök `README.md` faylı yoxdur.)*

### Kök HTML, Konfiqurasiya, PWA və SEO Faylları
- `index.html`, `studio.html` (207,201 bayt), `dashboard.html` (53,137 bayt), `docs.html`, `downloads.html`, `maintenance.html`, `404.html`
- `.nojekyll`, `manifest.json`, `sw.js` (`carboxmol-pwa-v0.9.0`), `pwa-sync.js`, `vercel.json`, `robots.txt`, `sitemap.xml`, `a8f4c2e91b7d3065e4a1f9c82d6b0731.txt`
- `data.json` (1,919 karboksil kontakt qeydi) və `structures.js` (`5GY6` oflayn strukturu)

### Üslublar, ES Modulları, Kitabxanalar və Qrafika
- `styles.css`, `studio.css`, `css/tokens.css`, `css/site-shell.css`, `css/pages/*.css`
- `js/core/`, `js/dashboard/app.js`, `js/i18n/` (`dashboard-i18n.js`, `studio-i18n.js`), `js/studio/` (22 ES modulu)
- `libs/3Dmol-min.js`, `libs/chart.min.js` və `assets/` qovluğundakı 21 nişan/loqo faylı

### Naviqasiya
- [Wiki İndeksi](../index.md) · [İcmal](../overview.md) · [Sayt Strukturu](../entities/site-structure-and-pages.md) · [Veb Arxitektura](../concepts/web-architecture-and-publishing.md) · [Portal Xəritəsi](../syntheses/portal-and-content-map.md) · [Jurnal](../log.md)
