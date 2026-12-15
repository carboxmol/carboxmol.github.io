/**
 * Pure GROMACS .gro -> Crystallographic PDB Transpiler
 */

export function convertGroToPdb(groText) {
    if (!groText) return '';
    const rawLines = groText.split(/\r?\n/).filter(l => l.trim().length > 0);
    if (rawLines.length < 3) return groText;
    const title = rawLines[0].trim();
    const atomCount = parseInt(rawLines[1].trim(), 10) || 0;
    let pdb = `TITLE     ${title}\nREMARK    Converted from GROMACS .gro by CarboxMol\n`;

    // Check if last line contains box vectors (3 numbers in nm)
    const lastLine = rawLines[rawLines.length - 1].trim().split(/\s+/);
    if (lastLine.length >= 3) {
        const bx = parseFloat(lastLine[0]) * 10;
        const by = parseFloat(lastLine[1]) * 10;
        const bz = parseFloat(lastLine[2]) * 10;
        if (!isNaN(bx) && !isNaN(by) && !isNaN(bz) && bx > 0) {
            const sBx = bx.toFixed(3).padStart(9, ' ');
            const sBy = by.toFixed(3).padStart(9, ' ');
            const sBz = bz.toFixed(3).padStart(9, ' ');
            pdb += `CRYST1${sBx}${sBy}${sBz}  90.00  90.00  90.00 P 1           1\n`;
        }
    }

    const STD_AMINO = new Set([
        'ALA','ARG','ASN','ASP','CYS','GLN','GLU','GLY','HIS','ILE',
        'LEU','LYS','MET','PHE','PRO','SER','THR','TRP','TYR','VAL',
        'ASH','GLH','LYN','HID','HIE','HIP','CYX','CYM'
    ]);
    const WATER_RES = new Set(['SOL', 'WAT', 'HOH', 'TIP', 'TIP3', 'TIP4', 'DOD', 'OH2']);
    const ION_RES = new Set(['NA', 'CL', 'MG', 'CA', 'K', 'ZN', 'FE', 'SOD', 'CLA']);

    let inProtein = true;
    let atomIndex = 1;
    for (let i = 2; i < rawLines.length - 1; i++) {
        const line = rawLines[i];
        if (line.length < 38) continue;
        const resNr = parseInt(line.substring(0, 5).trim(), 10) || 1;
        const resName = line.substring(5, 10).trim().toUpperCase() || 'MOL';
        const atomName = line.substring(10, 15).trim() || 'C';
        const x = (parseFloat(line.substring(20, 28)) * 10).toFixed(3);
        const y = (parseFloat(line.substring(28, 36)) * 10).toFixed(3);
        const z = (parseFloat(line.substring(36, 44)) * 10).toFixed(3);
        if (isNaN(x) || isNaN(y) || isNaN(z)) continue;

        let recordType = 'ATOM  ';
        let chain = 'A';

        if (STD_AMINO.has(resName)) {
            recordType = 'ATOM  ';
            chain = 'A';
        } else if (WATER_RES.has(resName)) {
            if (inProtein) {
                pdb += `TER   ${String(atomIndex % 100000).padStart(5, ' ')}      ${resName} A\n`;
                inProtein = false;
            }
            recordType = 'HETATM';
            chain = 'W';
        } else if (ION_RES.has(resName)) {
            if (inProtein) {
                pdb += `TER   ${String(atomIndex % 100000).padStart(5, ' ')}      ${resName} A\n`;
                inProtein = false;
            }
            recordType = 'HETATM';
            chain = 'I';
        } else {
            recordType = 'HETATM';
            chain = 'B';
        }

        const atomNumStr = String(atomIndex % 100000).padStart(5, ' ');
        const resNumStr = String(resNr % 10000).padStart(4, ' ');
        let formattedAtomName = atomName.length >= 4 ? atomName.substring(0, 4) : ' ' + atomName.padEnd(3, ' ');
        if (atomName === 'O1' || atomName === 'OT1') formattedAtomName = ' O  ';
        else if (atomName === 'O2' || atomName === 'OT2') formattedAtomName = ' OXT';
        const formattedResName = resName.padEnd(3, ' ').substring(0, 3);

        // Extract standard chemical element for accurate CPK styling & atomic bonds
        let element = 'C';
        const cleanName = atomName.replace(/[0-9]/g, '').trim().toUpperCase();
        if (['CL', 'NA', 'MG', 'FE', 'ZN', 'BR'].some(m => cleanName.startsWith(m))) {
            element = cleanName.substring(0, 2);
        } else if (cleanName.length > 0) {
            element = cleanName[0];
        }
        const elementPadded = element.padStart(2, ' ');

        const pdbLine = `${recordType}${atomNumStr} ${formattedAtomName} ${formattedResName} ${chain}${resNumStr}    ${String(x).padStart(8, ' ')}${String(y).padStart(8, ' ')}${String(z).padStart(8, ' ')}  1.00  0.00          ${elementPadded}\n`;
        pdb += pdbLine;
        atomIndex++;
        if (atomCount > 0 && atomIndex > atomCount) break;
    }
    pdb += "TER\nENDMDL\n";
    return pdb;
}
