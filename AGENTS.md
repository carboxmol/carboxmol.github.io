---
title: "AGENTS.md — LLM Wiki Schema & Maintenance Rules"
repo: "carboxmol/carboxmol.github.io"
organization: "carboxmol"
type: schema
languages: [en, az]
tags: [llm-wiki, schema, agents, carboxmol, crystallography, github-pages]
created: 2026-12-20
updated: 2026-12-20
---

# AGENTS.md — LLM Wiki Schema (`carboxmol/carboxmol.github.io`)

## 🇬🇧 English

### Purpose & Scope
This document defines the **Layer 3 Schema** for the Karpathy-style LLM Wiki under `wiki/` for `carboxmol/carboxmol.github.io` (`https://carboxmol.github.io/`), the 3D macromolecular crystallography workbench, electron density validation dashboard, and in-browser GROMACS MD / molecular docking PWA.

### 3-Layer Architecture
1. **Layer 1 — Raw Sources (Untouched)**: All HTML entry points (`index.html`, `studio.html`, `dashboard.html`, `docs.html`, `downloads.html`, `maintenance.html`, `404.html`), CSS files, modular ES JavaScript under `js/`, bundled `libs/`, `data.json`, `structures.js`, `sw.js`, `pwa-sync.js`, `vercel.json`, `manifest.json`, SEO files, and `assets/` remain untouched and are cataloged in [wiki/raw/README.md](wiki/raw/README.md).
2. **Layer 2 — The Wiki (`wiki/`)**:
   - [wiki/index.md](wiki/index.md) — Master navigation index and Obsidian graph hub.
   - [wiki/overview.md](wiki/overview.md) — Bilingual platform overview.
   - `wiki/entities/` — Verified inventory of pages, ES modules, datasets, and assets ([site-structure-and-pages.md](wiki/entities/site-structure-and-pages.md)).
   - `wiki/concepts/` — Static dual-runtime architecture, PWA caching, Vercel redirect, and trilingual i18n ([web-architecture-and-publishing.md](wiki/concepts/web-architecture-and-publishing.md)).
   - `wiki/syntheses/` — End-to-end synthesis of the CarboxMol portal, Studio engines, and Dataset Dashboard ([portal-and-content-map.md](wiki/syntheses/portal-and-content-map.md)).
   - [wiki/log.md](wiki/log.md) — Chronological append-only maintenance log.
3. **Layer 3 — Schema**: [AGENTS.md](AGENTS.md) and [CLAUDE.md](CLAUDE.md). *(Note: This repository contains no root `README.md`.)*

### Strict Grounding Rules
- Document only files, modules, exports, and data schemas verified on disk.
- Keep every wiki `.md` file strictly bilingual (English + Azerbaijani) with YAML frontmatter and zero broken relative links.

---

## 🇦🇿 Azərbaycan dili

### Məqsəd və Əhatə Dairəsi
Bu sənəd 3D makromolekulyar kristalloqrafiya iş masası, elektron sıxlığı doğrulama paneli və brauzerdaxili GROMACS MD / molekulyar dokinq PWA platforması olan `carboxmol/carboxmol.github.io` (`https://carboxmol.github.io/`) repozitoriyasının `wiki/` qovluğundakı LLM Wiki üçün **3-cü Qat Sxemini** müəyyən edir.

### 3-Qatlı Arxitektura
1. **1-ci Qat — Xam Mənbələr (Toxunulmaz)**: Bütün HTML səhifələri (`index.html`, `studio.html`, `dashboard.html`, `docs.html`, `downloads.html`, `maintenance.html`, `404.html`), CSS üslubları, `js/` altındakı ES modulları, `libs/`, `data.json`, `structures.js`, `sw.js`, `pwa-sync.js`, `vercel.json`, `manifest.json`, SEO faylları və `assets/` dəyişdirilmədən saxlanılır və [wiki/raw/README.md](wiki/raw/README.md) daxilində siyahıya alınır.
2. **2-ci Qat — Wiki (`wiki/`)**:
   - [wiki/index.md](wiki/index.md) — Əsas naviqasiya indeksi və qrafik mərkəzi.
   - [wiki/overview.md](wiki/overview.md) — Platformanın ikidilli icmalı.
   - [wiki/entities/site-structure-and-pages.md](wiki/entities/site-structure-and-pages.md) — Səhifələr, modullar və verilənlər.
   - [wiki/concepts/web-architecture-and-publishing.md](wiki/concepts/web-architecture-and-publishing.md) — Statik ikili icra (dual-runtime), PWA və nəşr mexanizmi.
   - [wiki/syntheses/portal-and-content-map.md](wiki/syntheses/portal-and-content-map.md) — Portal, 3D Studiya və Analitika Panelinin sintezi.
   - [wiki/log.md](wiki/log.md) — Xronoloji jurnal.
3. **3-cü Qat — Sxem**: [AGENTS.md](AGENTS.md) və [CLAUDE.md](CLAUDE.md). *(Qeyd: Bu repozitoriyada kök `README.md` faylı mövcud deyil.)*
