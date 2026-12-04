/**
 * Chemische Elementdaten nach CPK-Standard, kovalenten Radien,
 * Van-der-Waals-Radien und Atommassen.
 */
export const ELEMENTS = {
  H: {
    symbol: 'H',
    nameDe: 'Wasserstoff',
    atomicNumber: 1,
    mass: 1.008,
    color: 0xf4f6f8,
    emissive: 0x11151c,
    covalentRadius: 0.31,
    vdwRadius: 1.20,
    valence: 1,
  },
  C: {
    symbol: 'C',
    nameDe: 'Kohlenstoff',
    atomicNumber: 6,
    mass: 12.011,
    color: 0x2b303a,
    emissive: 0x090b10,
    covalentRadius: 0.76,
    vdwRadius: 1.70,
    valence: 4,
  },
  N: {
    symbol: 'N',
    nameDe: 'Stickstoff',
    atomicNumber: 7,
    mass: 14.007,
    color: 0x3b82f6,
    emissive: 0x0a1e4a,
    covalentRadius: 0.71,
    vdwRadius: 1.55,
    valence: 3,
  },
  O: {
    symbol: 'O',
    nameDe: 'Sauerstoff',
    atomicNumber: 8,
    mass: 15.999,
    color: 0xef4444,
    emissive: 0x450a0a,
    covalentRadius: 0.66,
    vdwRadius: 1.52,
    valence: 2,
  },
  F: {
    symbol: 'F',
    nameDe: 'Fluor',
    atomicNumber: 9,
    mass: 18.998,
    color: 0x84cc16,
    emissive: 0x1a2e05,
    covalentRadius: 0.57,
    vdwRadius: 1.47,
    valence: 1,
  },
  P: {
    symbol: 'P',
    nameDe: 'Phosphor',
    atomicNumber: 15,
    mass: 30.974,
    color: 0xf97316,
    emissive: 0x431407,
    covalentRadius: 1.07,
    vdwRadius: 1.80,
    valence: 3,
  },
  S: {
    symbol: 'S',
    nameDe: 'Schwefel',
    atomicNumber: 16,
    mass: 32.06,
    color: 0xeab308,
    emissive: 0x422006,
    covalentRadius: 1.05,
    vdwRadius: 1.80,
    valence: 2,
  },
  Cl: {
    symbol: 'Cl',
    nameDe: 'Chlor',
    atomicNumber: 17,
    mass: 35.45,
    color: 0x22c55e,
    emissive: 0x052e16,
    covalentRadius: 1.02,
    vdwRadius: 1.75,
    valence: 1,
  },
  Br: {
    symbol: 'Br',
    nameDe: 'Brom',
    atomicNumber: 35,
    mass: 79.904,
    color: 0x991b1b,
    emissive: 0x2d0707,
    covalentRadius: 1.20,
    vdwRadius: 1.85,
    valence: 1,
  },
  I: {
    symbol: 'I',
    nameDe: 'Iod',
    atomicNumber: 53,
    mass: 126.90,
    color: 0x9333ea,
    emissive: 0x2e1065,
    covalentRadius: 1.39,
    vdwRadius: 1.98,
    valence: 1,
  },
};

export function getElementInfo(symbol) {
  return (
    ELEMENTS[symbol] || {
      symbol,
      nameDe: symbol,
      atomicNumber: 0,
      mass: 12.0,
      color: 0xa855f7,
      emissive: 0x1e0b36,
      covalentRadius: 0.75,
      vdwRadius: 1.7,
      valence: 4,
    }
  );
}

/**
 * Typische Bindungslängen in Ångström (Å)
 */
export function getBondLength(elA, elB, order = 1) {
  const pair = [elA, elB].sort().join('-');
  const table = {
    'C-C': order === 3 ? 1.20 : order === 2 ? 1.34 : order === 1.5 ? 1.39 : 1.54,
    'C-H': 1.09,
    'C-O': order === 2 ? 1.22 : 1.43,
    'C-N': order === 3 ? 1.16 : order === 2 ? 1.29 : 1.47,
    'C-F': 1.35,
    'C-Cl': 1.77,
    'C-Br': 1.94,
    'C-I': 2.14,
    'C-S': order === 2 ? 1.60 : 1.82,
    'H-O': 0.96,
    'H-N': 1.01,
    'H-S': 1.34,
    'N-O': order === 2 ? 1.22 : 1.40,
  };
  if (table[pair]) return table[pair];
  const a = getElementInfo(elA);
  const b = getElementInfo(elB);
  return (a.covalentRadius + b.covalentRadius) * (order === 2 ? 0.88 : order === 3 ? 0.78 : 1.0);
}
