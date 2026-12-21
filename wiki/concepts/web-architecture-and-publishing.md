---
title: "Web Architecture and Publishing — carboxmol.github.io"
repo: "carboxmol/carboxmol.github.io"
organization: "carboxmol"
type: concept
languages: [en, az]
tags: [llm-wiki, concept, pwa, service-worker, dual-runtime, github-pages]
created: 2026-12-20
updated: 2026-12-20
---

# Web Architecture and Publishing — `carboxmol/carboxmol.github.io`

## 🇬🇧 English

### 1. Dual-Runtime Static-First Architecture (`js/core/config.js`)
CarboxMol is engineered to work standalone on static hosts (`github.io`, `vercel.app`, `file:`) without a backend server, while optionally connecting to an explicit API endpoint:
- `isStaticHost()` detects static origins.
- `getCarboxApiBase()` and `hasCarboxApiBackend()` gate backend API calls unless `?api=`, `window.CARBOX_API_BASE`, or `localStorage.carbox_api_base` is explicitly configured (commit `2026-12-20`: *"refactor: remove tunnel logic and gate static-host API calls via hasCarboxApiBackend"*).
- Controllers such as `gromacs-controller.js` and `docking-controller.js` document this dual-runtime design: pure browser-native engines (`md-engine.js`, `docking-engine.js`) run directly in JS/WebGL when no host backend is attached.

### 2. Progressive Web App & Service Worker (`sw.js`, `pwa-sync.js`, `manifest.json`)
- **`manifest.json`**: Configures standalone desktop/mobile installation launching `./studio.html`, with `display_override: ["window-controls-overlay", "standalone", "minimal-ui"]` and 15+ icon entries.
- **`sw.js` (`carboxmol-pwa-v0.9.0`)**: Separates `CACHE_NAME` (`CORE_ASSETS` lean App Shell pre-cache covering HTML, CSS, `3Dmol-min.js`, `chart.min.js`, `structures.js`, and core studio JS) from `RUNTIME_CACHE` (heavy `data.json` and large icons cached on demand), and evicts older caches on `activate`.
- **`pwa-sync.js`**: Unregisters service workers on `localhost`/`127.0.0.1` for local development, registers `sw.js` in production, and triggers background sync when `online` fires.

### 3. Canonical Hosting, Redirects & Trilingual SEO
- **GitHub Pages + `.nojekyll`**: Primary canonical origin `https://carboxmol.github.io/`. No `.github/workflows/` directory exists; GitHub Pages publishes directly from `main`.
- **Vercel Canonical Redirect (`vercel.json`)** + inline `<head>` script: Permanently redirects any `.vercel.app` traffic (`/(.*)`) to `https://carboxmol.github.io/$1`.
- **SEO & i18n**: `sitemap.xml` includes `xhtml:link` `hreflang` entries for `en`, `az`, and `he`, matched by `js/i18n/dashboard-i18n.js` and `js/i18n/studio-i18n.js`.

### Related Pages
- [Wiki Index](../index.md) · [Overview](../overview.md) · [Site Structure](../entities/site-structure-and-pages.md) · [Portal Map](../syntheses/portal-and-content-map.md) · [Raw Sources](../raw/README.md) · [Log](../log.md)

---

## 🇦🇿 Azərbaycan dili

### 1. Statik-Birinci İkili İcra Arxitekturası (`js/core/config.js`)
CarboxMol backend serveri olmadan statik hostlarda (`github.io`, `vercel.app`, `file:`) tam işləmək üçün qurulub, eyni zamanda opsional API bağlantısını dəstəkləyir:
- `isStaticHost()` statik hostları müəyyən edir; `getCarboxApiBase()` və `hasCarboxApiBackend()` yalnız açıq `?api=`, `window.CARBOX_API_BASE` və ya `localStorage.carbox_api_base` təyin edildikdə backend sorğularına icazə verir.
- Backend olmadıqda `md-engine.js` və `docking-engine.js` kimi modullar birbaşa brauzerdə icra olunur.

### 2. PWA və Service Worker (`sw.js`, `pwa-sync.js`, `manifest.json`)
- `manifest.json` tətbiqi `./studio.html` girişi ilə müstəqil PWA kimi quraşdırır (`window-controls-overlay` dəstəyi ilə).
- `sw.js` (`carboxmol-pwa-v0.9.0`) əsas App Shell fayllarını (`CORE_ASSETS`) quraşdırma zamanı, böyük `data.json` faylını isə istifadə zamanı (`RUNTIME_CACHE`) keşləyir.
- `pwa-sync.js` lokal inkişafda (`localhost`) Service Worker-i deaktiv edir, istehsal mühitində isə avtomatik yeniləməni idarə edir.

### 3. Kanonik Nəşr, Yönləndirmə və Üçdilli SEO
- `.nojekyll` ilə GitHub Pages (`https://carboxmol.github.io/`) əsas hostdur; `vercel.json` bütün Vercel trafikini daimi olaraq `carboxmol.github.io` ünvanına yönləndirir.
- `sitemap.xml` və `js/i18n/` faylları `en`, `az` və `he` dillərini dəstəkləyir.

### Əlaqəli Səhifələr
- [Wiki İndeksi](../index.md) · [İcmal](../overview.md) · [Sayt Strukturu](../entities/site-structure-and-pages.md) · [Portal Xəritəsi](../syntheses/portal-and-content-map.md) · [Xam Mənbələr](../raw/README.md) · [Jurnal](../log.md)
