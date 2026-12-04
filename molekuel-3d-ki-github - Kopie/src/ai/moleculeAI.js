import { buildOrganicMoleculeFromName } from '../chemistry/iupacParser.js';
import { finalizeMoleculeGeometry, parseSDF } from '../chemistry/sdfParser.js';

const DE_TO_EN_CHEMICALS = {
  koffein: 'caffeine',
  coffein: 'caffeine',
  aspirin: 'aspirin',
  acetylsalicylsäure: 'aspirin',
  glucose: 'glucose',
  traubenzucker: 'glucose',
  fructose: 'fructose',
  fruchtzucker: 'fructose',
  saccharose: 'sucrose',
  ibuprofen: 'ibuprofen',
  paracetamol: 'acetaminophen',
  dopamin: 'dopamine',
  serotonin: 'serotonin',
  adrenalin: 'epinephrine',
  melatonin: 'melatonin',
  cholesterin: 'cholesterol',
  harnstoff: 'urea',
  ascorbinsäure: 'ascorbic acid',
  'vitamin c': 'ascorbic acid',
  nikotin: 'nicotine',
  morphin: 'morphine',
  penicillin: 'penicillin g',
  zitronensäure: 'citric acid',
  citronensäure: 'citric acid',
  milchsäure: 'lactic acid',
  weinsäure: 'tartaric acid',
  oxalsäure: 'oxalic acid',
  benzoesäure: 'benzoic acid',
  salicylsäure: 'salicylic acid',
  vanillin: 'vanillin',
  menthol: 'menthol',
  campher: 'camphor',
  capsaicin: 'capsaicin',
  theobromin: 'theobromine',
  adenin: 'adenine',
  guanin: 'guanine',
  cytosin: 'cytosine',
  thymin: 'thymine',
  alanin: 'alanine',
  glycin: 'glycine',
  tryptophan: 'tryptophan',
  tnt: 'trinitrotoluene',
  trinitrotoluol: 'trinitrotoluene',
};

const FAMOUS_DESCRIPTIONS = {
  koffein: 'Purin-Alkaloid und natürliches Stimulans aus Kaffeebohnen und Teeblättern mit einem charakteristischen Xanthin-Grundgerüst.',
  caffeine: 'Purin-Alkaloid und natürliches Stimulans aus Kaffeebohnen und Teeblättern mit einem charakteristischen Xanthin-Grundgerüst.',
  aspirin: 'Acetylsalicylsäure – ein weit verbreiteter schmerzstillender und entzündungshemmender Arzneistoff mit Ester- und Carboxylgruppe.',
  glucose: 'Wichtigstes Monosaccharid (Einfachzucker) im Energiestoffwechsel mit sechs Kohlenstoffatomen und fünf Hydroxygruppen.',
  ibuprofen: 'Nichtsteroidales Antirheumatikum (NSAR) auf Basis einer Propionsäure-Seitenkette an einem Isobutylbenzol-Gerüst.',
  dopamin: 'Wichtiger Neurotransmitter im Zentralnervensystem aus der Gruppe der Katecholamine.',
  serotonin: 'Gewebshormon und Neurotransmitter mit einem Indol-Ringsystem (5-Hydroxytryptamin).',
  ascorbinsäure: 'Vitamin C – ein wasserlösliches Antioxidans mit einer Endiol-Struktur im Lactonring.',
  zitronensäure: 'Tricarbonsäure und zentrales Zwischenprodukt des Citratzyklus in allen aeroben Zellen.',
};

const STORAGE_KEY_API = 'molekuel_gemini_api_key';

export function getSavedApiKey() {
  return localStorage.getItem(STORAGE_KEY_API) || '';
}

export function saveApiKey(key) {
  const clean = (key || '').trim();
  if (clean) {
    localStorage.setItem(STORAGE_KEY_API, clean);
  } else {
    localStorage.removeItem(STORAGE_KEY_API);
  }
}

/**
 * Hauptfunktion: Konstruiert ein 3D-Molekül aus einer Benutzereingabe mittels KI / IUPAC-Engine / PubChem 3D.
 */
export async function generateMoleculeWithAI(query, onProgress = () => {}) {
  const trimmed = (query || '').trim();
  if (!trimmed) {
    throw new Error('Bitte gib eine organische Struktur ein (z. B. Heptan, Ethanol, Benzol oder Koffein).');
  }

  const apiKey = getSavedApiKey();

  if (apiKey) {
    return await generateViaGeminiPipeline(trimmed, apiKey, onProgress);
  }

  return await generateViaLocalAndPubChem(trimmed, onProgress);
}

/**
 * Pipeline 1: Gemini KI + Lokaler 3D-Konstruktor / PubChem 3D
 */
async function generateViaGeminiPipeline(query, apiKey, onProgress) {
  onProgress('Gemini KI analysiert chemische Struktur…', 20);

  const prompt = `Du bist ein präziser Chemie-KI-Assistent für 3D-Molekülmodellierung.
Analysiere die folgende Benutzereingabe: "${query}".
Antworte AUSSCHLIESSLICH mit validem JSON (ohne Markdown-Codeblock) in diesem Schema:
{
  "iupacName": "Deutscher IUPAC-Name (z.B. Heptan, 2-Methylpropan, Koffein)",
  "englishName": "Standard englischer Name für PubChem (z.B. heptane, caffeine, aspirin)",
  "category": "Stoffklasse auf Deutsch (z.B. Alkan, Alkohol, Aromat, Alkaloid)",
  "description": "Kurze, präzise wissenschaftliche Beschreibung auf Deutsch (max. 2 Sätze).",
  "fallbackAtoms": [
    { "element": "C", "x": 0.0, "y": 0.0, "z": 0.0 }
  ],
  "fallbackBonds": [
    { "from": 0, "to": 1, "order": 1 }
  ]
}
Wichtig: Gib bei "fallbackAtoms" und "fallbackBonds" nur dann vollständige 3D-Koordinaten (inkl. H-Atome) an, wenn es sich um ein ungewöhnliches oder hypothetisches Molekül handelt (maximal 40 Atome). Bei bekannten Molekülen reicht ein leeres Array [], da dann die exakte 3D-Geometrie berechnet wird.`;

  let aiData = null;
  try {
    const resp = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: {
            temperature: 0.15,
            responseMimeType: 'application/json',
          },
        }),
      }
    );

    if (!resp.ok) {
      const errBody = await resp.text();
      throw new Error(`Gemini API Fehler (${resp.status}): ${errBody.slice(0, 140)}`);
    }

    const json = await resp.json();
    const text = json?.candidates?.[0]?.content?.parts?.[0]?.text || '';
    aiData = JSON.parse(text.replace(/```json|```/g, '').trim());
  } catch (err) {
    // Falls Gemini fehlschlägt, sauber auf lokale Chemie-KI zurückfallen, aber Fehler vermerken
    console.warn('Gemini Fallback aktiv:', err);
    onProgress('Wechsle auf lokale Chemie-KI + PubChem 3D…', 35);
    const localResult = await generateViaLocalAndPubChem(query, onProgress);
    localResult.sourceNote = `Lokaler Fallback (${err.message})`;
    return localResult;
  }

  onProgress(`KI erkannt: ${aiData.iupacName} – berechne 3D-Konformation…`, 55);

  // 1. Versuche lokalen IUPAC 3D-Konstruktor
  let molecule =
    buildOrganicMoleculeFromName(aiData.iupacName) ||
    buildOrganicMoleculeFromName(aiData.englishName);

  let source = 'Gemini KI + VSEPR 3D-Engine';

  // 2. Versuche PubChem 3D Conformer für exakte komplexe Strukturen
  if (!molecule && aiData.englishName) {
    onProgress(`Lade 3D-Konformer für ${aiData.englishName}…`, 75);
    try {
      molecule = await fetchPubChem3D(aiData.englishName);
      source = 'Gemini KI + PubChem 3D';
    } catch {
      // ignore and try fallbackAtoms
    }
  }

  // 3. Fallback auf direkt von Gemini generierte 3D-Atome
  if (!molecule && Array.isArray(aiData.fallbackAtoms) && aiData.fallbackAtoms.length > 0) {
    molecule = finalizeMoleculeGeometry({
      atoms: aiData.fallbackAtoms,
      bonds: aiData.fallbackBonds || [],
    });
    source = 'Gemini KI (Direkt-3D)';
  }

  if (!molecule) {
    throw new Error(`Konnte für "${query}" keine 3D-Koordinaten erzeugen.`);
  }

  onProgress('Konstruiere 3D-Bindungen und Orbitale…', 95);

  return {
    ...molecule,
    name: aiData.iupacName || query,
    category: aiData.category || molecule.category || 'Organische Verbindung',
    description: aiData.description || molecule.description || '',
    source,
  };
}

/**
 * Pipeline 2: Lokale Chemie-KI (IUPAC-Parser + VSEPR 3D) + PubChem 3D Fallback
 */
async function generateViaLocalAndPubChem(query, onProgress) {
  onProgress('Chemie-KI analysiert Nomenklatur & Bindungsstruktur…', 25);
  await sleep(180);

  // 1. Lokaler IUPAC 3D-Konstruktor
  const localMol = buildOrganicMoleculeFromName(query);
  if (localMol) {
    onProgress('Berechne VSEPR-Bindungswinkel & 3D-Relaxation…', 70);
    await sleep(180);
    onProgress('Konstruiere 3D-Modell…', 95);
    return {
      ...localMol,
      name: formatDisplayName(query),
      source: 'Lokale Chemie-KI (VSEPR 3D)',
    };
  }

  // 2. PubChem 3D Lookup (mit deutschem Wörterbuch-Mapping)
  const lower = query.toLowerCase();
  const mappedName = DE_TO_EN_CHEMICALS[lower] || query;

  onProgress(`Suche 3D-Konformer für „${query}“ in Strukturdatenbank…`, 55);
  try {
    const pubchemMol = await fetchPubChem3D(mappedName);
    onProgress('Optimiere 3D-Koordinaten & Hybridisierung…', 90);
    return {
      ...pubchemMol,
      name: formatDisplayName(query),
      category: 'Organische Verbindung (3D-Konformer)',
      description:
        FAMOUS_DESCRIPTIONS[lower] ||
        `Experimentell/rechnerisch optimierte 3D-Struktur von ${formatDisplayName(query)} (${pubchemMol.formula}).`,
      source: 'Chemie-KI + PubChem 3D',
    };
  } catch (err) {
    throw new Error(
      `Struktur "${query}" konnte nicht konstruiert werden. Tipp: Prüfe die Schreibweise (z. B. "Heptan", "2-Methylbutan", "Cyclohexan", "Koffein") oder hinterlege einen Gemini API-Key für freie KI-Abfragen.`
    );
  }
}

/**
 * Lädt ein 3D-SDF von PubChem PUG REST.
 */
async function fetchPubChem3D(compoundName) {
  const url = `https://pubchem.ncbi.nlm.nih.gov/rest/pug/compound/name/${encodeURIComponent(
    compoundName
  )}/SDF?record_type=3d`;

  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`PubChem 3D nicht gefunden (${response.status})`);
  }
  const sdfText = await response.text();
  return parseSDF(sdfText);
}

function formatDisplayName(str) {
  const s = str.trim();
  return s.charAt(0).toUpperCase() + s.slice(1);
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
