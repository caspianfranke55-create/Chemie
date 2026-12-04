/**
 * Analysiert ein Molekül ({ atoms, bonds }) und erkennt vorhandene Bindungsarten
 * sowie funktionelle Gruppen inkl. der zugehörigen Atom- und Bindungsindizes.
 */

export const BOND_TYPE_META = {
  single: { id: 'single', label: 'Einfachbindung (σ)', color: 0x38bdf8, hex: '#38bdf8' },
  double: { id: 'double', label: 'Doppelbindung (σ+π)', color: 0xf59e0b, hex: '#f59e0b' },
  triple: { id: 'triple', label: 'Dreifachbindung (σ+2π)', color: 0xec4899, hex: '#ec4899' },
  aromatic: { id: 'aromatic', label: 'Aromatische Bindung', color: 0xa855f7, hex: '#a855f7' },
};

export const GROUP_TYPE_META = {
  carboxyl: { id: 'carboxyl', label: 'Carboxylgruppe (-COOH)', color: 0xef4444, hex: '#ef4444' },
  carbonyl: { id: 'carbonyl', label: 'Carbonylgruppe (C=O)', color: 0xf97316, hex: '#f97316' },
  hydroxyl: { id: 'hydroxyl', label: 'Hydroxygruppe (-OH)', color: 0x06b6d4, hex: '#06b6d4' },
  amino: { id: 'amino', label: 'Aminogruppe (-NH₂ / -N-)', color: 0x3b82f6, hex: '#3b82f6' },
  nitro: { id: 'nitro', label: 'Nitrogruppe (-NO₂)', color: 0xeab308, hex: '#eab308' },
  halogen: { id: 'halogen', label: 'Halogengruppe (-F/Cl/Br/I)', color: 0x22c55e, hex: '#22c55e' },
  aromaticRing: { id: 'aromaticRing', label: 'Aromatischer Ring', color: 0xa855f7, hex: '#a855f7' },
  alkene: { id: 'alkene', label: 'Alken-Gruppe (C=C)', color: 0xf59e0b, hex: '#f59e0b' },
  alkyne: { id: 'alkyne', label: 'Alkin-Gruppe (C≡C)', color: 0xec4899, hex: '#ec4899' },
};

export function analyzeMoleculeFeatures(molecule) {
  const { atoms = [], bonds = [] } = molecule || {};
  const adj = Array.from({ length: atoms.length }, () => []);

  bonds.forEach((b, bondIdx) => {
    adj[b.from]?.push({ to: b.to, order: b.order || 1, bondIdx });
    adj[b.to]?.push({ to: b.from, order: b.order || 1, bondIdx });
  });

  // 1. Bindungsarten sammeln
  const bondTypesMap = new Map();
  bonds.forEach((b, bondIdx) => {
    const order = b.order || 1;
    let key = 'single';
    if (order === 1.5) key = 'aromatic';
    else if (order === 2) key = 'double';
    else if (order === 3) key = 'triple';

    if (!bondTypesMap.has(key)) {
      bondTypesMap.set(key, { ...BOND_TYPE_META[key], bondIndices: [], count: 0 });
    }
    const entry = bondTypesMap.get(key);
    entry.bondIndices.push(bondIdx);
    entry.count++;
  });

  // 2. Funktionelle Gruppen erkennen
  const groupsMap = new Map();
  const usedInCarboxyl = new Set();
  const usedInNitro = new Set();

  const ensureGroup = (key) => {
    if (!groupsMap.has(key)) {
      groupsMap.set(key, {
        ...GROUP_TYPE_META[key],
        atomIndices: new Set(),
        bondIndices: new Set(),
        count: 0,
      });
    }
    return groupsMap.get(key);
  };

  // Aromatische Atome & Bindungen
  bonds.forEach((b, bondIdx) => {
    if (b.order === 1.5) {
      const g = ensureGroup('aromaticRing');
      g.atomIndices.add(b.from);
      g.atomIndices.add(b.to);
      g.bondIndices.add(bondIdx);
    }
  });
  if (groupsMap.has('aromaticRing')) {
    groupsMap.get('aromaticRing').count = 1;
  }

  // Carboxylgruppen (-COOH): C mit C=O und C-O(-H)
  atoms.forEach((atom, cIdx) => {
    if (atom.element !== 'C') return;
    const neighbors = adj[cIdx];
    const doubleO = neighbors.find((n) => atoms[n.to]?.element === 'O' && n.order === 2);
    const singleO = neighbors.find((n) => atoms[n.to]?.element === 'O' && n.order === 1);

    if (doubleO && singleO) {
      const oNeighbors = adj[singleO.to];
      const hOnO = oNeighbors.find((n) => atoms[n.to]?.element === 'H');
      if (hOnO) {
        const g = ensureGroup('carboxyl');
        g.atomIndices.add(cIdx);
        g.atomIndices.add(doubleO.to);
        g.atomIndices.add(singleO.to);
        g.atomIndices.add(hOnO.to);
        g.bondIndices.add(doubleO.bondIdx);
        g.bondIndices.add(singleO.bondIdx);
        g.bondIndices.add(hOnO.bondIdx);
        g.count++;
        usedInCarboxyl.add(cIdx);
        usedInCarboxyl.add(doubleO.to);
        usedInCarboxyl.add(singleO.to);
      }
    }
  });

  // Nitrogruppen (-NO2)
  atoms.forEach((atom, nIdx) => {
    if (atom.element !== 'N') return;
    const oNeighbors = adj[nIdx].filter((n) => atoms[n.to]?.element === 'O');
    if (oNeighbors.length >= 2) {
      const g = ensureGroup('nitro');
      g.atomIndices.add(nIdx);
      oNeighbors.forEach((o) => {
        g.atomIndices.add(o.to);
        g.bondIndices.add(o.bondIdx);
        usedInNitro.add(o.to);
      });
      usedInNitro.add(nIdx);
      g.count++;
    }
  });

  // Carbonylgruppen (C=O, nicht in COOH)
  atoms.forEach((atom, cIdx) => {
    if (atom.element !== 'C' || usedInCarboxyl.has(cIdx)) return;
    const doubleO = adj[cIdx].find((n) => atoms[n.to]?.element === 'O' && n.order === 2);
    if (doubleO) {
      const g = ensureGroup('carbonyl');
      g.atomIndices.add(cIdx);
      g.atomIndices.add(doubleO.to);
      g.bondIndices.add(doubleO.bondIdx);
      g.count++;
    }
  });

  // Hydroxygruppen (-OH, nicht in COOH)
  atoms.forEach((atom, oIdx) => {
    if (atom.element !== 'O' || usedInCarboxyl.has(oIdx)) return;
    const hNeighbor = adj[oIdx].find((n) => atoms[n.to]?.element === 'H');
    const cNeighbor = adj[oIdx].find((n) => atoms[n.to]?.element === 'C' && n.order === 1);
    if (hNeighbor && cNeighbor) {
      const g = ensureGroup('hydroxyl');
      g.atomIndices.add(oIdx);
      g.atomIndices.add(hNeighbor.to);
      g.bondIndices.add(hNeighbor.bondIdx);
      g.bondIndices.add(cNeighbor.bondIdx);
      g.count++;
    }
  });

  // Aminogruppen (N, nicht in NO2)
  atoms.forEach((atom, nIdx) => {
    if (atom.element !== 'N' || usedInNitro.has(nIdx)) return;
    const g = ensureGroup('amino');
    g.atomIndices.add(nIdx);
    adj[nIdx].forEach((n) => {
      if (atoms[n.to]?.element === 'H') {
        g.atomIndices.add(n.to);
        g.bondIndices.add(n.bondIdx);
      }
    });
    g.count++;
  });

  // Halogene
  atoms.forEach((atom, idx) => {
    if (['F', 'Cl', 'Br', 'I'].includes(atom.element)) {
      const g = ensureGroup('halogen');
      g.atomIndices.add(idx);
      adj[idx].forEach((n) => g.bondIndices.add(n.bondIdx));
      g.count++;
    }
  });

  // Alken (C=C) & Alkin (C≡C)
  bonds.forEach((b, bondIdx) => {
    const elA = atoms[b.from]?.element;
    const elB = atoms[b.to]?.element;
    if (elA === 'C' && elB === 'C') {
      if (b.order === 2) {
        const g = ensureGroup('alkene');
        g.atomIndices.add(b.from);
        g.atomIndices.add(b.to);
        g.bondIndices.add(bondIdx);
        g.count++;
      } else if (b.order === 3) {
        const g = ensureGroup('alkyne');
        g.atomIndices.add(b.from);
        g.atomIndices.add(b.to);
        g.bondIndices.add(bondIdx);
        g.count++;
      }
    }
  });

  const bondTypes = Array.from(bondTypesMap.values());
  const functionalGroups = Array.from(groupsMap.values()).map((g) => ({
    ...g,
    atomIndices: Array.from(g.atomIndices),
    bondIndices: Array.from(g.bondIndices),
  }));

  return { bondTypes, functionalGroups };
}
