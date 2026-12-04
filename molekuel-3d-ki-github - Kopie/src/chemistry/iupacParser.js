import { getBondLength, getElementInfo } from './elements.js';
import { finalizeMoleculeGeometry } from './sdfParser.js';

const STEMS = {
  meth: 1,
  eth: 2,
  prop: 3,
  but: 4,
  pent: 5,
  hex: 6,
  hept: 7,
  oct: 8,
  okt: 8,
  non: 9,
  dec: 10,
  dek: 10,
  undec: 11,
  dodec: 12,
};

const MULTIPLIERS = {
  di: 2,
  tri: 3,
  tetra: 4,
  penta: 5,
  hexa: 6,
};

/**
 * Bekannte Trivialnamen & Abkürzungen -> IUPAC-Name oder Spezialkonstruktion
 */
const COMMON_ALIASES = {
  isobutan: '2-methylpropan',
  isopentan: '2-methylbutan',
  neopentan: '2,2-dimethylpropan',
  isooctan: '2,2,4-trimethylpentan',
  isooktan: '2,2,4-trimethylpentan',
  aceton: 'propan-2-on',
  acetone: 'propan-2-on',
  formaldehyd: 'methanal',
  formaldehyde: 'methanal',
  acetaldehyd: 'ethanal',
  acetaldehyde: 'ethanal',
  ameisensäure: 'methansäure',
  'formic acid': 'methansäure',
  essigsäure: 'ethansäure',
  'acetic acid': 'ethansäure',
  propionsäure: 'propansäure',
  buttersäure: 'butansäure',
  chloroform: 'trichlormethan',
  tetrachlormethan: 'tetrachlormethan',
  ethylalkohol: 'ethanol',
  methylalkohol: 'methanol',
  isopropanol: 'propan-2-ol',
  isopropylalkohol: 'propan-2-ol',
  glycerin: 'propan-1,2,3-triol',
  glycerol: 'propan-1,2,3-triol',
  glykol: 'ethan-1,2-diol',
  ethylenglykol: 'ethan-1,2-diol',
  ethylen: 'ethen',
  ethylene: 'ethen',
  acetylen: 'ethin',
  acetylene: 'ethin',
  propylen: 'propen',
  propylene: 'propen',
  benzene: 'benzol',
  toluene: 'toluol',
  aniline: 'anilin',
  naphthalene: 'naphthalin',
  styrene: 'styrol',
};

const HALOGENS = {
  fluor: 'F',
  fluoro: 'F',
  chlor: 'Cl',
  chloro: 'Cl',
  brom: 'Br',
  bromo: 'Br',
  iod: 'I',
  iodo: 'I',
  jod: 'I',
};

/**
 * Normalisiert deutsche/englische IUPAC-Eingaben.
 */
function normalizeName(raw) {
  let s = raw
    .toLowerCase()
    .trim()
    .replace(/\s+/g, ' ')
    .replace(/^n-/, '')
    .replace(/ane$/, 'an')
    .replace(/ene$/, 'en')
    .replace(/yne$/, 'in')
    .replace(/oic acid$/, 'säure')
    .replace(/ol$/, 'ol');

  if (COMMON_ALIASES[s]) {
    return COMMON_ALIASES[s];
  }
  return s;
}

/**
 * Versucht einen organischen IUPAC-Namen oder Trivialnamen lokal in ein 3D-Molekül zu übersetzen.
 * Gibt `null` zurück, wenn der Name nicht sicher lokal geparst werden kann (dann übernimmt PubChem/Gemini).
 */
export function buildOrganicMoleculeFromName(rawName) {
  if (!rawName || typeof rawName !== 'string') return null;
  const name = normalizeName(rawName);

  // 1. Spezielle aromatische / cyclische Systeme
  if (name === 'benzol' || name === 'benzen') {
    return buildBenzeneSubstituted([]);
  }
  if (name === 'toluol') {
    return buildBenzeneSubstituted([{ pos: 0, type: 'methyl' }]);
  }
  if (name === 'phenol') {
    return buildBenzeneSubstituted([{ pos: 0, type: 'oh' }]);
  }
  if (name === 'anilin') {
    return buildBenzeneSubstituted([{ pos: 0, type: 'nh2' }]);
  }
  if (name === 'nitrobenzol') {
    return buildBenzeneSubstituted([{ pos: 0, type: 'no2' }]);
  }
  if (name === 'chlorbenzol') {
    return buildBenzeneSubstituted([{ pos: 0, type: 'Cl' }]);
  }
  if (name === 'brombenzol') {
    return buildBenzeneSubstituted([{ pos: 0, type: 'Br' }]);
  }
  if (name === 'styrol') {
    return buildBenzeneSubstituted([{ pos: 0, type: 'vinyl' }]);
  }
  if (name === 'naphthalin') {
    return buildNaphthalene();
  }

  // Cycloalkane / Cycloalkene
  const cycloMatch = name.match(/^cyclo(prop|but|pent|hex|hept|oct)(an|en|anol|anon)$/);
  if (cycloMatch) {
    const n = STEMS[cycloMatch[1]];
    const suffix = cycloMatch[2];
    return buildCycloMolecule(n, suffix);
  }

  // 2. Systematischer IUPAC-Parser für offenkettige organische Moleküle
  const parsed = parseAcyclicIUPAC(name);
  if (!parsed) return null;

  return construct3DFromGraph(parsed.heavyAtoms, parsed.bonds, {
    iupacName: formatIupacTitle(rawName),
    category: parsed.category,
    description: parsed.description,
  });
}

function formatIupacTitle(str) {
  const trimmed = str.trim();
  return trimmed.charAt(0).toUpperCase() + trimmed.slice(1);
}

/**
 * Parst offenkettige IUPAC-Namen wie:
 * - heptan, 2-methylpropan, 2,2,4-trimethylpentan, 3-ethylheptan
 * - but-2-en, 2-buten, 1,3-butadien, hept-1-en, ethin, but-2-in
 * - ethanol, propan-2-ol, ethan-1,2-diol, propan-1,2,3-triol
 * - methanal, ethanal, propan-2-on, butanon, ethansäure, heptansäure
 * - trichlormethan, 2-brombutan, 1-chlorheptan, ethylamin
 */
function parseAcyclicIUPAC(name) {
  // Sonderfall: "methylamin", "ethylamin", "propylamin"
  const simpleAmine = name.match(/^(meth|eth|prop|but|pent|hex|hept|oct)ylamin$/);
  if (simpleAmine) {
    const len = STEMS[simpleAmine[1]];
    return buildChainGraph(len, [], [], [{ pos: 1, type: 'nh2' }], 'Amin', `Aliphatisches primäres Amin mit ${len} Kohlenstoffatomen.`);
  }

  // Hauptkette finden: suche den letzten Stamm vor an/en/in/ol/al/on/säure/amin
  // Wir zerlegen in Präfix (Substituenten) + Hauptstamm + Endung
  const stemKeys = Object.keys(STEMS).sort((a, b) => b.length - a.length);
  const stemRegex = new RegExp(
    `(${stemKeys.join('|')})(?:a)?((?:-(?:\\d+(?:,\\d+)*)-)?(?:di|tri|tetra)?(?:an|en|in))?((?:-(?:\\d+(?:,\\d+)*)-)?(?:di|tri)?(?:ol|al|on|säure|amin))?$`
  );

  // Bereinige Bindestriche vor der Suche nur für das Matching am Ende
  const match = name.match(stemRegex);
  if (!match) return null;

  const stemName = match[1];
  const chainLength = STEMS[stemName];
  if (!chainLength) return null;

  const unsatPart = match[2] || 'an';
  const funcPart = match[3] || '';
  let prefixPart = name.slice(0, match.index).replace(/-$/, '');

  // Prüfe, ob Lokanten vor dem Stamm stehen (z.B. "2-buten" oder "2-propanol")
  const unsatLocants = [];
  let bondOrder = 1;
  if (unsatPart.includes('en')) bondOrder = 2;
  if (unsatPart.includes('in')) bondOrder = 3;

  // Lokanten aus unsatPart extrahieren (z.B. "-2-en" -> [2], "-1,3-dien" -> [1,3])
  const unsatLocMatch = unsatPart.match(/(\d+(?:,\d+)*)/);
  if (unsatLocMatch) {
    unsatLocMatch[1].split(',').forEach((n) => unsatLocants.push(parseInt(n, 10)));
  }

  // Lokanten aus funcPart extrahieren (z.B. "-2-ol" -> [2])
  const funcLocants = [];
  const funcLocMatch = funcPart.match(/(\d+(?:,\d+)*)/);
  if (funcLocMatch) {
    funcLocMatch[1].split(',').forEach((n) => funcLocants.push(parseInt(n, 10)));
  }

  // Falls Lokant direkt vor dem Stamm steht (z.B. "2-buten" oder "2-propanol" oder "1,3-butadien")
  const leadingLocMatch = prefixPart.match(/(?:^|-)(\d+(?:,\d+)*)$/);
  if (leadingLocMatch && unsatLocants.length === 0 && funcLocants.length === 0) {
    const locs = leadingLocMatch[1].split(',').map((n) => parseInt(n, 10));
    if (funcPart) {
      funcLocants.push(...locs);
    } else if (bondOrder > 1) {
      unsatLocants.push(...locs);
    }
    prefixPart = prefixPart.slice(0, leadingLocMatch.index).replace(/-$/, '');
  }

  // Standard-Lokant 1, falls Mehrfachbindung oder Funktionelle Gruppe ohne Nummer
  const multiBonds = [];
  if (bondOrder > 1) {
    const locs = unsatLocants.length > 0 ? unsatLocants : [1];
    for (const pos of locs) {
      if (pos >= 1 && pos < chainLength) {
        multiBonds.push({ pos, order: bondOrder });
      }
    }
  }

  const funcGroups = [];
  let category = bondOrder === 2 ? 'Alken' : bondOrder === 3 ? 'Alkin' : 'Alkan';
  if (funcPart.includes('säure')) {
    funcGroups.push({ pos: 1, type: 'cooh' });
    category = 'Carbonsäure';
  } else if (funcPart.includes('al')) {
    funcGroups.push({ pos: 1, type: 'cho' });
    category = 'Aldehyd';
  } else if (funcPart.includes('on')) {
    const locs = funcLocants.length > 0 ? funcLocants : [chainLength >= 3 ? 2 : 1];
    locs.forEach((p) => funcGroups.push({ pos: p, type: 'oxo' }));
    category = 'Keton';
  } else if (funcPart.includes('ol')) {
    const locs = funcLocants.length > 0 ? funcLocants : [1];
    locs.forEach((p) => funcGroups.push({ pos: p, type: 'oh' }));
    category = 'Alkohol';
  } else if (funcPart.includes('amin')) {
    const locs = funcLocants.length > 0 ? funcLocants : [1];
    locs.forEach((p) => funcGroups.push({ pos: p, type: 'nh2' }));
    category = 'Amin';
  }

  // Substituenten aus prefixPart parsen (z.B. "2,2,4-trimethyl", "3-ethyl-2-methyl", "trichlor")
  const substituents = [];
  if (prefixPart) {
    const subTokens = parseSubstituents(prefixPart, chainLength);
    if (!subTokens) return null;
    substituents.push(...subTokens);
    if (substituents.length > 0 && category === 'Alkan') {
      const hasHalogen = substituents.some((s) => ['F', 'Cl', 'Br', 'I'].includes(s.type));
      category = hasHalogen ? 'Halogenalkan' : 'Verzweigtes Alkan';
    }
  }

  const desc = buildGermanDescription(chainLength, category, substituents, multiBonds, funcGroups);
  return buildChainGraph(chainLength, substituents, multiBonds, funcGroups, category, desc);
}

/**
 * Parst Substituenten-Präfixe wie "2,2,4-trimethyl", "3-ethyl-2-methyl", "trichlor", "2-brom"
 */
function parseSubstituents(prefix, chainLength) {
  const results = [];
  const subPattern = /(?:(\d+(?:,\d+)*)-)?(di|tri|tetra|penta|hexa)?(methyl|ethyl|propyl|butyl|fluoro?|chloro?|bromo?|iodo?|jod|hydroxy|amino|nitro)/g;
  let matchedLength = 0;
  let m;

  while ((m = subPattern.exec(prefix)) !== null) {
    matchedLength += m[0].length;
    const locStr = m[1];
    const multWord = m[2];
    const groupWord = m[3];

    let locs = [];
    if (locStr) {
      locs = locStr.split(',').map((n) => parseInt(n, 10));
    } else {
      const count = multWord ? MULTIPLIERS[multWord] || 1 : 1;
      for (let i = 0; i < count; i++) {
        locs.push(chainLength === 1 ? 1 : 1);
      }
    }

    let type = groupWord;
    if (HALOGENS[groupWord]) type = HALOGENS[groupWord];
    else if (groupWord === 'hydroxy') type = 'oh';
    else if (groupWord === 'amino') type = 'nh2';
    else if (groupWord === 'nitro') type = 'no2';

    for (const pos of locs) {
      if (pos < 1 || pos > chainLength) return null;
      results.push({ pos, type });
    }
  }

  // Prüfe ob der gesamte Prefix-String (abgesehen von Bindestrichen) erkannt wurde
  const cleaned = prefix.replace(/-/g, '');
  if (matchedLength === 0 || matchedLength < cleaned.length - 2) {
    return null;
  }

  return results;
}

function buildGermanDescription(chainLength, category, substituents, multiBonds, funcGroups) {
  const parts = [`${category} mit einer Hauptkette aus ${chainLength} Kohlenstoffatomen.`];
  if (multiBonds.length > 0) {
    const bType = multiBonds[0].order === 2 ? 'Doppelbindung' : 'Dreifachbindung';
    parts.push(`Enthält eine ${bType} an Position C${multiBonds.map((b) => b.pos).join(', C')}.`);
  }
  if (substituents.length > 0) {
    parts.push(`Trägt ${substituents.length} Substituent(en) entlang der Kette.`);
  }
  if (funcGroups.length > 0) {
    parts.push(`Charakteristische funktionelle Gruppe: ${funcGroups.map((f) => f.type.toUpperCase()).join(', ')}.`);
  }
  return parts.join(' ');
}

/**
 * Erzeugt den Molekülgraphen (Schweratome + Bindungen) für eine Kette.
 */
function buildChainGraph(chainLength, substituents, multiBonds, funcGroups, category, description) {
  const heavyAtoms = [];
  const bonds = [];

  // Hauptkette C1..Cn (Indizes 0..n-1)
  for (let i = 0; i < chainLength; i++) {
    heavyAtoms.push({ element: 'C', chainIdx: i });
    if (i > 0) {
      const mb = multiBonds.find((b) => b.pos === i);
      bonds.push({ from: i - 1, to: i, order: mb ? mb.order : 1 });
    }
  }

  const addAtom = (element, attachTo, order = 1) => {
    const idx = heavyAtoms.length;
    heavyAtoms.push({ element });
    bonds.push({ from: attachTo, to: idx, order });
    return idx;
  };

  // Funktionelle Gruppen anhängen
  for (const fg of funcGroups) {
    const cIdx = fg.pos - 1;
    if (fg.type === 'oh') {
      addAtom('O', cIdx, 1);
    } else if (fg.type === 'nh2') {
      addAtom('N', cIdx, 1);
    } else if (fg.type === 'oxo' || fg.type === 'cho') {
      addAtom('O', cIdx, 2);
    } else if (fg.type === 'cooh') {
      addAtom('O', cIdx, 2);
      addAtom('O', cIdx, 1);
    }
  }

  // Substituenten anhängen
  for (const sub of substituents) {
    const cIdx = sub.pos - 1;
    if (['F', 'Cl', 'Br', 'I'].includes(sub.type)) {
      addAtom(sub.type, cIdx, 1);
    } else if (sub.type === 'oh') {
      addAtom('O', cIdx, 1);
    } else if (sub.type === 'nh2') {
      addAtom('N', cIdx, 1);
    } else if (sub.type === 'no2') {
      const nIdx = addAtom('N', cIdx, 1);
      addAtom('O', nIdx, 2);
      addAtom('O', nIdx, 1);
    } else if (sub.type === 'methyl') {
      addAtom('C', cIdx, 1);
    } else if (sub.type === 'ethyl') {
      const c1 = addAtom('C', cIdx, 1);
      addAtom('C', c1, 1);
    } else if (sub.type === 'propyl') {
      const c1 = addAtom('C', cIdx, 1);
      const c2 = addAtom('C', c1, 1);
      addAtom('C', c2, 1);
    } else if (sub.type === 'butyl') {
      const c1 = addAtom('C', cIdx, 1);
      const c2 = addAtom('C', c1, 1);
      const c3 = addAtom('C', c2, 1);
      addAtom('C', c3, 1);
    }
  }

  return { heavyAtoms, bonds, category, description };
}

/**
 * Erzeugt ein substituiertes Benzol-Molekül mit planarer 3D-Geometrie.
 */
function buildBenzeneSubstituted(substituents) {
  const atoms = [];
  const bonds = [];
  const r = 1.39; // C-C aromatisch

  for (let i = 0; i < 6; i++) {
    const angle = (i * Math.PI) / 3;
    atoms.push({
      element: 'C',
      x: r * Math.cos(angle),
      y: r * Math.sin(angle),
      z: 0,
    });
    bonds.push({ from: i, to: (i + 1) % 6, order: 1.5 });
  }

  const occupied = new Set();
  for (const sub of substituents) {
    occupied.add(sub.pos);
    const angle = (sub.pos * Math.PI) / 3;
    const ux = Math.cos(angle);
    const uy = Math.sin(angle);
    const base = atoms[sub.pos];

    if (sub.type === 'methyl') {
      const cIdx = atoms.length;
      atoms.push({ element: 'C', x: base.x + ux * 1.51, y: base.y + uy * 1.51, z: 0 });
      bonds.push({ from: sub.pos, to: cIdx, order: 1 });
    } else if (sub.type === 'oh') {
      const oIdx = atoms.length;
      atoms.push({ element: 'O', x: base.x + ux * 1.36, y: base.y + uy * 1.36, z: 0 });
      bonds.push({ from: sub.pos, to: oIdx, order: 1 });
    } else if (sub.type === 'nh2') {
      const nIdx = atoms.length;
      atoms.push({ element: 'N', x: base.x + ux * 1.40, y: base.y + uy * 1.40, z: 0 });
      bonds.push({ from: sub.pos, to: nIdx, order: 1 });
    } else if (sub.type === 'no2') {
      const nIdx = atoms.length;
      atoms.push({ element: 'N', x: base.x + ux * 1.47, y: base.y + uy * 1.47, z: 0 });
      bonds.push({ from: sub.pos, to: nIdx, order: 1 });
      const px = -uy;
      const py = ux;
      const o1 = atoms.length;
      atoms.push({ element: 'O', x: atoms[nIdx].x + ux * 0.65 + px * 1.05, y: atoms[nIdx].y + uy * 0.65 + py * 1.05, z: 0 });
      const o2 = atoms.length;
      atoms.push({ element: 'O', x: atoms[nIdx].x + ux * 0.65 - px * 1.05, y: atoms[nIdx].y + uy * 0.65 - py * 1.05, z: 0 });
      bonds.push({ from: nIdx, to: o1, order: 2 });
      bonds.push({ from: nIdx, to: o2, order: 1 });
    } else if (sub.type === 'vinyl') {
      const c1 = atoms.length;
      atoms.push({ element: 'C', x: base.x + ux * 1.48, y: base.y + uy * 1.48, z: 0 });
      bonds.push({ from: sub.pos, to: c1, order: 1 });
      const c2 = atoms.length;
      const a2 = angle + Math.PI / 3;
      atoms.push({ element: 'C', x: atoms[c1].x + Math.cos(a2) * 1.34, y: atoms[c1].y + Math.sin(a2) * 1.34, z: 0 });
      bonds.push({ from: c1, to: c2, order: 2 });
    } else if (['Cl', 'Br', 'F', 'I'].includes(sub.type)) {
      const len = getBondLength('C', sub.type, 1);
      const hIdx = atoms.length;
      atoms.push({ element: sub.type, x: base.x + ux * len, y: base.y + uy * len, z: 0 });
      bonds.push({ from: sub.pos, to: hIdx, order: 1 });
    }
  }

  attachHydrogens(atoms, bonds);
  const finalized = finalizeMoleculeGeometry({ atoms, bonds });
  return {
    ...finalized,
    category: 'Aromatischer Kohlenwasserstoff',
    description: 'Planarer aromatischer Sechsring mit delokalisiertem π-Elektronensystem (sp²-hybridisiert).',
  };
}

/**
 * Naphthalin (zwei kondensierte Benzolringe)
 */
function buildNaphthalene() {
  const r = 1.39;
  const dx = r * Math.cos(Math.PI / 6);
  const atoms = [];
  const bonds = [];

  // Ring 1 Zentrum (-dx, 0), Ring 2 Zentrum (+dx, 0)
  for (let i = 0; i < 6; i++) {
    const a = (i * Math.PI) / 3 + Math.PI / 6;
    atoms.push({ element: 'C', x: -dx + r * Math.cos(a), y: r * Math.sin(a), z: 0 });
  }
  for (let i = 0; i < 6; i++) {
    bonds.push({ from: i, to: (i + 1) % 6, order: 1.5 });
  }
  // Ring 2: teilt Atome 0 (oben rechts) und 5 (unten rechts) von Ring 1
  const rightAngles = [Math.PI / 3, 0, -Math.PI / 3, (-2 * Math.PI) / 3];
  const r2Indices = [0];
  // Vereinfacht über Koordinaten-Deduplizierung:
  const ring2Coords = [];
  for (let i = 0; i < 6; i++) {
    const a = (i * Math.PI) / 3 + Math.PI / 6;
    ring2Coords.push({ x: dx + r * Math.cos(a), y: r * Math.sin(a) });
  }
  const ring2Map = ring2Coords.map((pt) => {
    const existing = atoms.findIndex((a) => Math.hypot(a.x - pt.x, a.y - pt.y) < 0.25);
    if (existing !== -1) return existing;
    const idx = atoms.length;
    atoms.push({ element: 'C', x: pt.x, y: pt.y, z: 0 });
    return idx;
  });
  for (let i = 0; i < 6; i++) {
    const u = ring2Map[i];
    const v = ring2Map[(i + 1) % 6];
    const exists = bonds.some((b) => (b.from === u && b.to === v) || (b.from === v && b.to === u));
    if (!exists) bonds.push({ from: u, to: v, order: 1.5 });
  }

  attachHydrogens(atoms, bonds);
  const finalized = finalizeMoleculeGeometry({ atoms, bonds });
  return {
    ...finalized,
    category: 'Polyzyklischer Aromat',
    description: 'Bicyclischer aromatischer Kohlenwasserstoff aus zwei kondensierten Benzolringen.',
  };
}

/**
 * Cycloalkane (Cyclohexan in echter 3D-Sesselkonformation!)
 */
function buildCycloMolecule(n, suffix) {
  const atoms = [];
  const bonds = [];
  const bondLen = 1.54;
  const r = bondLen / (2 * Math.sin(Math.PI / n));

  for (let i = 0; i < n; i++) {
    const angle = (i * 2 * Math.PI) / n;
    let z = 0;
    if (n === 6 && suffix === 'an') {
      // Echte Sesselkonformation (Chair)
      z = (i % 2 === 0 ? 1 : -1) * 0.24;
    } else if (n === 5) {
      // Briefumschlag-Konformation (Envelope)
      z = i === 0 ? 0.38 : 0;
    } else if (n === 4) {
      z = (i % 2 === 0 ? 1 : -1) * 0.16;
    }
    atoms.push({
      element: 'C',
      x: r * Math.cos(angle),
      y: r * Math.sin(angle),
      z,
    });
    const order = suffix === 'en' && i === 0 ? 2 : 1;
    bonds.push({ from: i, to: (i + 1) % n, order });
  }

  if (suffix === 'anol') {
    atoms.push({ element: 'O', x: atoms[0].x + 1.4, y: atoms[0].y, z: atoms[0].z + 0.3 });
    bonds.push({ from: 0, to: atoms.length - 1, order: 1 });
  } else if (suffix === 'anon') {
    atoms.push({ element: 'O', x: atoms[0].x + 1.22, y: atoms[0].y, z: atoms[0].z });
    bonds.push({ from: 0, to: atoms.length - 1, order: 2 });
  }

  attachHydrogens(atoms, bonds);
  relaxGeometry(atoms, bonds, 40);
  const finalized = finalizeMoleculeGeometry({ atoms, bonds });
  return {
    ...finalized,
    category: suffix === 'en' ? 'Cycloalken' : 'Cycloalkan',
    description:
      n === 6 && suffix === 'an'
        ? 'Cyclohexan in stabiler 3D-Sesselkonformation mit spannungsfreien Tetraederwinkeln (109,5°).'
        : `Ringförmiger Kohlenwasserstoff mit ${n} Ring-Kohlenstoffatomen.`,
  };
}

/**
 * Baut aus einem Schweratom-Graphen realistische 3D-Koordinaten (Zickzack-Kette + VSEPR-Äste + Relaxation + H-Atome).
 */
function construct3DFromGraph(heavyAtoms, bonds, meta) {
  const n = heavyAtoms.length;
  const atoms = heavyAtoms.map((a) => ({ element: a.element, x: 0, y: 0, z: 0 }));
  const placed = new Array(n).fill(false);

  // Adjazenzliste aufbauen
  const adj = Array.from({ length: n }, () => []);
  for (const b of bonds) {
    adj[b.from].push({ to: b.to, order: b.order });
    adj[b.to].push({ to: b.from, order: b.order });
  }

  // Hauptkette (alle Atome mit chainIdx) zuerst im realistischen 3D-Zickzack platzieren
  const chainAtoms = heavyAtoms
    .map((a, idx) => ({ ...a, idx }))
    .filter((a) => typeof a.chainIdx === 'number')
    .sort((a, b) => a.chainIdx - b.chainIdx);

  if (chainAtoms.length > 0) {
    let curPos = { x: 0, y: 0, z: 0 };
    atoms[chainAtoms[0].idx].x = 0;
    atoms[chainAtoms[0].idx].y = 0;
    atoms[chainAtoms[0].idx].z = 0;
    placed[chainAtoms[0].idx] = true;

    for (let i = 1; i < chainAtoms.length; i++) {
      const prevIdx = chainAtoms[i - 1].idx;
      const curIdx = chainAtoms[i].idx;
      const edge = adj[prevIdx].find((e) => e.to === curIdx);
      const order = edge ? edge.order : 1;
      const len = getBondLength(atoms[prevIdx].element, atoms[curIdx].element, order);

      // Prüfe ob vorheriger Knoten sp-hybridisiert (Dreifachbindung -> 180° linear)
      const prevHasTriple = adj[prevIdx].some((e) => e.order === 3);
      const curHasDouble = adj[curIdx].some((e) => e.order === 2);

      let angleRad;
      if (prevHasTriple) {
        angleRad = 0; // Linear fortsetzen
      } else if (curHasDouble || order === 2) {
        // 120° Trigonal-planar Zickzack
        angleRad = (i % 2 === 1 ? 1 : -1) * (Math.PI / 6);
      } else {
        // 109.47° Tetraeder-Zickzack (35.26° zur X-Achse)
        angleRad = (i % 2 === 1 ? 1 : -1) * ((35.26 * Math.PI) / 180);
      }

      curPos = {
        x: curPos.x + len * Math.cos(angleRad),
        y: curPos.y + len * Math.sin(angleRad),
        z: 0,
      };
      atoms[curIdx].x = curPos.x;
      atoms[curIdx].y = curPos.y;
      atoms[curIdx].z = curPos.z;
      placed[curIdx] = true;
    }
  } else {
    placed[0] = true;
  }

  // BFS für alle übrigen Seitenketten / Substituenten
  const queue = [];
  for (let i = 0; i < n; i++) {
    if (placed[i]) queue.push(i);
  }

  while (queue.length > 0) {
    const u = queue.shift();
    for (const edge of adj[u]) {
      const v = edge.to;
      if (placed[v]) continue;

      const existingDirs = adj[u]
        .filter((e) => placed[e.to])
        .map((e) => normalizeVec(subVec(atoms[e.to], atoms[u])));

      const targetCount = adj[u].length;
      const dir = pickNextVseprDirection(existingDirs, targetCount, edge.order);
      const len = getBondLength(atoms[u].element, atoms[v].element, edge.order);

      atoms[v].x = atoms[u].x + dir.x * len;
      atoms[v].y = atoms[u].y + dir.y * len;
      atoms[v].z = atoms[u].z + dir.z * len;
      placed[v] = true;
      queue.push(v);
    }
  }

  // Kurze Kraftfeld-Relaxation für Schweratome (verhindert Überlappungen bei Verzweigungen)
  relaxGeometry(atoms, bonds, 65);

  // Wasserstoffatome nach VSEPR anfügen
  attachHydrogens(atoms, bonds);

  // Kurze H-Relaxation
  relaxGeometry(atoms, bonds, 25);

  const finalized = finalizeMoleculeGeometry({ atoms, bonds });
  return {
    ...finalized,
    ...meta,
  };
}

/**
 * Fügt fehlende Wasserstoffatome anhand der Valenz jedes Schweratoms in optimalen 3D-Richtungen hinzu.
 */
function attachHydrogens(atoms, bonds) {
  const heavyCount = atoms.length;
  const adj = Array.from({ length: heavyCount }, () => []);

  for (const b of bonds) {
    adj[b.from].push({ to: b.to, order: b.order });
    adj[b.to].push({ to: b.from, order: b.order });
  }

  for (let i = 0; i < heavyCount; i++) {
    const el = atoms[i].element;
    const valence = getElementInfo(el).valence;
    const usedValence = adj[i].reduce((sum, e) => sum + e.order, 0);
    const hNeeded = Math.max(0, Math.round(valence - usedValence));

    if (hNeeded === 0) continue;

    const existingDirs = adj[i].map((e) => normalizeVec(subVec(atoms[e.to], atoms[i])));
    const totalNeighbors = existingDirs.length + hNeeded;
    const hLen = getBondLength(el, 'H', 1);

    for (let h = 0; h < hNeeded; h++) {
      const dir = pickNextVseprDirection(existingDirs, totalNeighbors, 1);
      existingDirs.push(dir);

      const hIdx = atoms.length;
      atoms.push({
        element: 'H',
        x: atoms[i].x + dir.x * hLen,
        y: atoms[i].y + dir.y * hLen,
        z: atoms[i].z + dir.z * hLen,
      });
      bonds.push({ from: i, to: hIdx, order: 1 });
    }
  }
}

/**
 * Wählt eine freie VSEPR-Richtung, die den minimalen Abstand zu bereits belegten Bindungsrichtungen maximiert.
 */
function pickNextVseprDirection(existingDirs, totalSites, order) {
  if (existingDirs.length === 0) {
    return { x: 1, y: 0, z: 0 };
  }
  if (existingDirs.length === 1) {
    const d = existingDirs[0];
    // Finde eine senkrechte Achse
    const ref = Math.abs(d.z) < 0.9 ? { x: 0, y: 0, z: 1 } : { x: 0, y: 1, z: 0 };
    const perp = normalizeVec(cross(d, ref));
    const angle = totalSites === 2 ? Math.PI : totalSites === 3 ? (2 * Math.PI) / 3 : (109.47 * Math.PI) / 180;
    return normalizeVec({
      x: d.x * Math.cos(angle) + perp.x * Math.sin(angle),
      y: d.y * Math.cos(angle) + perp.y * Math.sin(angle),
      z: d.z * Math.cos(angle) + perp.z * Math.sin(angle),
    });
  }

  // Fibonacci-Sphäre abtasten und den Punkt mit maximalem Abstand zu allen existingDirs wählen
  let bestDir = { x: 0, y: 0, z: 1 };
  let bestScore = -Infinity;
  const samples = 64;
  const goldenAngle = Math.PI * (3 - Math.sqrt(5));

  for (let i = 0; i < samples; i++) {
    const y = 1 - (i / (samples - 1)) * 2;
    const radius = Math.sqrt(1 - y * y);
    const theta = goldenAngle * i;
    const cand = { x: Math.cos(theta) * radius, y, z: Math.sin(theta) * radius };

    let minDist = Infinity;
    for (const ex of existingDirs) {
      const dist = Math.hypot(cand.x - ex.x, cand.y - ex.y, cand.z - ex.z);
      if (dist < minDist) minDist = dist;
    }

    // Bei trigonal-planar (3 Bindungen) leicht in die Ebene ziehen
    if (totalSites === 3 && existingDirs.length === 2) {
      const normal = cross(existingDirs[0], existingDirs[1]);
      const nLen = Math.hypot(normal.x, normal.y, normal.z);
      if (nLen > 0.05) {
        const dot = Math.abs((cand.x * normal.x + cand.y * normal.y + cand.z * normal.z) / nLen);
        minDist -= dot * 0.4;
      }
    }

    if (minDist > bestScore) {
      bestScore = minDist;
      bestDir = cand;
    }
  }

  return bestDir;
}

/**
 * Leichtgewichtiges 3D-Kraftfeld zur Entspannung von Bindungslängen und nicht-gebundenen Abstoßungen.
 */
function relaxGeometry(atoms, bonds, iterations = 50) {
  const n = atoms.length;
  if (n < 2) return;

  const bonded = new Set();
  for (const b of bonds) {
    bonded.add(`${Math.min(b.from, b.to)}-${Math.max(b.from, b.to)}`);
  }

  for (let iter = 0; iter < iterations; iter++) {
    const forces = Array.from({ length: n }, () => ({ x: 0, y: 0, z: 0 }));

    // 1. Bindungs-Federn (Hooke)
    for (const b of bonds) {
      const a1 = atoms[b.from];
      const a2 = atoms[b.to];
      const target = getBondLength(a1.element, a2.element, b.order);
      const dx = a2.x - a1.x;
      const dy = a2.y - a1.y;
      const dz = a2.z - a1.z;
      const dist = Math.hypot(dx, dy, dz) || 0.001;
      const diff = (dist - target) * 0.32;
      const fx = (dx / dist) * diff;
      const fy = (dy / dist) * diff;
      const fz = (dz / dist) * diff;

      forces[b.from].x += fx;
      forces[b.from].y += fy;
      forces[b.from].z += fz;
      forces[b.to].x -= fx;
      forces[b.to].y -= fy;
      forces[b.to].z -= fz;
    }

    // 2. Nicht-gebundene Abstoßung (verhindert Atom-Kollisionen)
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        const key = `${i}-${j}`;
        if (bonded.has(key)) continue;

        const dx = atoms[j].x - atoms[i].x;
        const dy = atoms[j].y - atoms[i].y;
        const dz = atoms[j].z - atoms[i].z;
        const dist = Math.hypot(dx, dy, dz) || 0.01;
        const minPreferred = atoms[i].element === 'H' && atoms[j].element === 'H' ? 1.75 : 2.15;

        if (dist < minPreferred) {
          const repulse = ((minPreferred - dist) / dist) * 0.14;
          forces[i].x -= dx * repulse;
          forces[i].y -= dy * repulse;
          forces[i].z -= dz * repulse;
          forces[j].x += dx * repulse;
          forces[j].y += dy * repulse;
          forces[j].z += dz * repulse;
        }
      }
    }

    for (let i = 0; i < n; i++) {
      atoms[i].x += Math.max(-0.2, Math.min(0.2, forces[i].x));
      atoms[i].y += Math.max(-0.2, Math.min(0.2, forces[i].y));
      atoms[i].z += Math.max(-0.2, Math.min(0.2, forces[i].z));
    }
  }
}

function subVec(a, b) {
  return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z };
}

function cross(a, b) {
  return {
    x: a.y * b.z - a.z * b.y,
    y: a.z * b.x - a.x * b.z,
    z: a.x * b.y - a.y * b.x,
  };
}

function normalizeVec(v) {
  const len = Math.hypot(v.x, v.y, v.z) || 1;
  return { x: v.x / len, y: v.y / len, z: v.z / len };
}
