import { getElementInfo } from './elements.js';

/**
 * Parst ein V2000 MOL/SDF-Format (z. B. von PubChem 3D) in unser internes Molekülformat.
 * @param {string} sdfText
 * @returns {{ atoms: Array, bonds: Array }}
 */
export function parseSDF(sdfText) {
  const lines = sdfText.split(/\r?\n/);
  if (lines.length < 4) {
    throw new Error('Ungültiges SDF-Format.');
  }

  // Counts line ist Zeile 3 (0-basiert)
  const countsLine = lines[3];
  let atomCount = parseInt(countsLine.slice(0, 3).trim(), 10);
  let bondCount = parseInt(countsLine.slice(3, 6).trim(), 10);

  if (Number.isNaN(atomCount) || Number.isNaN(bondCount)) {
    const parts = countsLine.trim().split(/\s+/);
    atomCount = parseInt(parts[0], 10);
    bondCount = parseInt(parts[1], 10);
  }

  if (Number.isNaN(atomCount) || atomCount <= 0) {
    throw new Error('Keine Atome in SDF-Datei gefunden.');
  }

  const atoms = [];
  for (let i = 0; i < atomCount; i++) {
    const line = lines[4 + i];
    if (!line) continue;
    let x = parseFloat(line.slice(0, 10).trim());
    let y = parseFloat(line.slice(10, 20).trim());
    let z = parseFloat(line.slice(20, 30).trim());
    let element = line.slice(31, 34).trim();

    if (Number.isNaN(x) || !element) {
      const parts = line.trim().split(/\s+/);
      x = parseFloat(parts[0]);
      y = parseFloat(parts[1]);
      z = parseFloat(parts[2]);
      element = parts[3];
    }

    atoms.push({
      id: i,
      element,
      x,
      y,
      z,
    });
  }

  const bonds = [];
  const bondStart = 4 + atomCount;
  for (let i = 0; i < bondCount; i++) {
    const line = lines[bondStart + i];
    if (!line) continue;
    let from = parseInt(line.slice(0, 3).trim(), 10) - 1;
    let to = parseInt(line.slice(3, 6).trim(), 10) - 1;
    let order = parseInt(line.slice(6, 9).trim(), 10);

    if (Number.isNaN(from) || Number.isNaN(to)) {
      const parts = line.trim().split(/\s+/);
      from = parseInt(parts[0], 10) - 1;
      to = parseInt(parts[1], 10) - 1;
      order = parseInt(parts[2], 10) || 1;
    }

    // Aromatische Bindungen (4 in SDF) -> 1.5
    if (order === 4) order = 1.5;

    if (from >= 0 && to >= 0 && from < atoms.length && to < atoms.length) {
      bonds.push({ from, to, order });
    }
  }

  return finalizeMoleculeGeometry({ atoms, bonds });
}

/**
 * Zentriert das Molekül auf (0,0,0), berechnet Hybridisierung und Summenformel.
 */
export function finalizeMoleculeGeometry(molecule) {
  const { atoms, bonds } = molecule;
  if (!atoms || atoms.length === 0) return molecule;

  // Schwerpunkt berechnen und auf (0,0,0) verschieben
  let cx = 0;
  let cy = 0;
  let cz = 0;
  for (const a of atoms) {
    cx += a.x;
    cy += a.y;
    cz += a.z;
  }
  cx /= atoms.length;
  cy /= atoms.length;
  cz /= atoms.length;

  for (let i = 0; i < atoms.length; i++) {
    atoms[i].id = i;
    atoms[i].x = Number((atoms[i].x - cx).toFixed(4));
    atoms[i].y = Number((atoms[i].y - cy).toFixed(4));
    atoms[i].z = Number((atoms[i].z - cz).toFixed(4));
  }

  // Hybridisierung & Bindungspartner zählen
  const neighborCounts = new Array(atoms.length).fill(0);
  const maxOrder = new Array(atoms.length).fill(1);
  const hasAromatic = new Array(atoms.length).fill(false);

  for (const b of bonds) {
    neighborCounts[b.from]++;
    neighborCounts[b.to]++;
    if (b.order === 1.5) {
      hasAromatic[b.from] = true;
      hasAromatic[b.to] = true;
    }
    if (b.order > maxOrder[b.from]) maxOrder[b.from] = b.order;
    if (b.order > maxOrder[b.to]) maxOrder[b.to] = b.order;
  }

  for (let i = 0; i < atoms.length; i++) {
    const el = atoms[i].element;
    if (el === 'H') {
      atoms[i].hybridization = 's';
    } else if (hasAromatic[i] || maxOrder[i] === 2) {
      atoms[i].hybridization = 'sp²';
    } else if (maxOrder[i] === 3) {
      atoms[i].hybridization = 'sp';
    } else {
      atoms[i].hybridization = 'sp³';
    }
  }

  // Summenformel & Molare Masse nach Hill-System (C, H, dann alphabetisch)
  const counts = {};
  let molarMass = 0;
  for (const a of atoms) {
    counts[a.element] = (counts[a.element] || 0) + 1;
    molarMass += getElementInfo(a.element).mass;
  }

  const orderedKeys = [];
  if (counts.C) orderedKeys.push('C');
  if (counts.H) orderedKeys.push('H');
  Object.keys(counts)
    .filter((k) => k !== 'C' && k !== 'H')
    .sort()
    .forEach((k) => orderedKeys.push(k));

  const formula = orderedKeys
    .map((k) => (counts[k] === 1 ? k : `${k}${counts[k]}`))
    .join('');

  return {
    atoms,
    bonds,
    formula,
    molarMass: Number(molarMass.toFixed(2)),
    atomCount: atoms.length,
    bondCount: bonds.length,
  };
}
