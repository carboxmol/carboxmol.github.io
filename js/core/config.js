/**
 * CarboxMol Core Configuration & Shared Scientific Constants
 */

export const APP_VERSION = 'v0.8.8';
export const DEFAULT_SLAB_DEPTH_A = 10;

export const WATER_RESNAMES = Object.freeze([
    'HOH', 'WAT', 'DOD', 'H2O', 'D2O', 'TIP', 'TIP3', 'TIP4',
    'SOL', 'OH2', 'MTO', 'MOH', 'ACT', 'hoh', 'wat', 'dod', 'HOH2', 'DIS'
]);

export const AA_MAP = Object.freeze({
    ALA: { code: 'A', type: 'hydrophobic', name: 'Alanine' },
    ARG: { code: 'R', type: 'basic', name: 'Arginine' },
    ASN: { code: 'N', type: 'polar', name: 'Asparagine' },
    ASP: { code: 'D', type: 'asp', name: 'Aspartate' },
    ASH: { code: 'D', type: 'asp', name: 'Neutral Asp' },
    CYS: { code: 'C', type: 'polar', name: 'Cysteine' },
    GLU: { code: 'E', type: 'glu', name: 'Glutamate' },
    GLH: { code: 'E', type: 'glu', name: 'Neutral Glu' },
    GLN: { code: 'Q', type: 'polar', name: 'Glutamine' },
    GLY: { code: 'G', type: 'special', name: 'Glycine' },
    HIS: { code: 'H', type: 'basic', name: 'Histidine' },
    ILE: { code: 'I', type: 'hydrophobic', name: 'Isoleucine' },
    LEU: { code: 'L', type: 'hydrophobic', name: 'Leucine' },
    LYS: { code: 'K', type: 'basic', name: 'Lysine' },
    MET: { code: 'M', type: 'hydrophobic', name: 'Methionine' },
    PHE: { code: 'F', type: 'aromatic', name: 'Phenylalanine' },
    PRO: { code: 'P', type: 'special', name: 'Proline' },
    SER: { code: 'S', type: 'polar', name: 'Serine' },
    THR: { code: 'T', type: 'polar', name: 'Threonine' },
    TRP: { code: 'W', type: 'aromatic', name: 'Tryptophan' },
    TYR: { code: 'Y', type: 'aromatic', name: 'Tyrosine' },
    VAL: { code: 'V', type: 'hydrophobic', name: 'Valine' },
    DA: { code: 'A', type: 'dna', name: 'Deoxyadenosine' },
    DC: { code: 'C', type: 'dna', name: 'Deoxycytidine' },
    DG: { code: 'G', type: 'dna', name: 'Deoxyguanosine' },
    DT: { code: 'T', type: 'dna', name: 'Deoxythymidine' },
    A: { code: 'A', type: 'rna', name: 'Adenosine' },
    C: { code: 'C', type: 'rna', name: 'Cytidine' },
    G: { code: 'G', type: 'rna', name: 'Guanosine' },
    U: { code: 'U', type: 'rna', name: 'Uridine' }
});

export function isStaticHost() {
    if (typeof window === 'undefined') return true;
    const host = window.location.hostname || '';
    return host.includes('github.io') || host.includes('vercel.app') || window.location.protocol === 'file:';
}

/**
 * Resolves an optional live Carbox FastAPI bridge URL.
 * On static hosts (carboxmol.github.io), returns empty string unless explicitly provided via
 * ?api=https://..., window.CARBOX_API_BASE, or localStorage.carbox_api_base.
 */
export function getCarboxApiBase() {
    if (typeof window === 'undefined') return '';
    try {
        const urlApi = new URLSearchParams(window.location.search).get('api');
        if (urlApi && /^https?:\/\//i.test(urlApi.trim())) {
            return urlApi.trim().replace(/\/+$/, '');
        }
    } catch (_) {}
    if (window.CARBOX_API_BASE) {
        return String(window.CARBOX_API_BASE).replace(/\/+$/, '');
    }
    try {
        const lsBase = localStorage.getItem('carbox_api_base');
        if (lsBase && /^https?:\/\//i.test(lsBase.trim())) {
            return lsBase.trim().replace(/\/+$/, '');
        }
    } catch (_) {}
    return '';
}
