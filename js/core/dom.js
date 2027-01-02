/**
 * CarboxMol Shared DOM, Sanitization & Toast Utilities
 */

export function escapeHtml(str) {
    if (str === null || str === undefined) return '';
    return String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

export function $id(id) {
    return typeof document !== 'undefined' ? document.getElementById(id) : null;
}

export function safeSet(id, text) {
    const el = $id(id);
    if (el) el.textContent = text;
}

export function logNonFatal(scope, err) {
    if (typeof console !== 'undefined' && console.debug) {
        console.debug(`[CarboxMol:${scope}]`, err && err.message ? err.message : err);
    }
}

export function showToast(message, type = 'info') {
    const container = $id('toast-container');
    if (!container) return;
    const toast = document.createElement('div');
    toast.className = `toast ${type}`;
    const iconMap = {
        info: 'fa-circle-info',
        success: 'fa-circle-check',
        warning: 'fa-triangle-exclamation',
        error: 'fa-circle-xmark'
    };
    const icon = document.createElement('i');
    icon.className = `fa-solid ${iconMap[type] || 'fa-circle-info'}`;
    const span = document.createElement('span');
    span.textContent = String(message ?? '');
    toast.appendChild(icon);
    toast.appendChild(document.createTextNode(' '));
    toast.appendChild(span);
    container.appendChild(toast);
    setTimeout(() => {
        toast.style.opacity = '0';
        toast.style.transform = 'translateY(10px)';
        toast.style.transition = 'all 0.3s ease';
        setTimeout(() => toast.remove(), 300);
    }, 3600);
}

/**
 * Universal Cross-OS Clipboard Copy (macOS, iOS Safari, Android, Windows, Linux)
 * Uses Clipboard API first with an automatic readonly textarea fallback for restricted WebViews/Safari.
 */
export async function copyTextToClipboard(text) {
    const str = String(text ?? '');
    if (typeof navigator !== 'undefined' && navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        try {
            await navigator.clipboard.writeText(str);
            return true;
        } catch (_) {}
    }
    try {
        const ta = document.createElement('textarea');
        ta.value = str;
        ta.setAttribute('readonly', '');
        ta.style.position = 'fixed';
        ta.style.top = '-9999px';
        ta.style.left = '-9999px';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.focus();
        ta.select();
        ta.setSelectionRange(0, str.length);
        const ok = document.execCommand('copy');
        document.body.removeChild(ta);
        return Boolean(ok);
    } catch (_) {
        return false;
    }
}
