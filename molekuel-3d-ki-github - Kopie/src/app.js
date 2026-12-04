import { generateMoleculeWithAI, getSavedApiKey, saveApiKey } from './ai/moleculeAI.js';
import { getElementInfo } from './chemistry/elements.js';
import { analyzeMoleculeFeatures } from './chemistry/functionalGroups.js';
import { MoleculeViewer } from './renderer/moleculeViewer.js';

const form = document.getElementById('moleculeForm');
const input = document.getElementById('moleculeInput');
const buildBtn = document.getElementById('buildBtn');
const exampleChips = document.getElementById('exampleChips');

const aiProgressBanner = document.getElementById('aiProgressBanner');
const aiProgressText = document.getElementById('aiProgressText');
const aiProgressBar = document.getElementById('aiProgressBar');

const errorBanner = document.getElementById('errorBanner');
const errorText = document.getElementById('errorText');
const closeErrorBtn = document.getElementById('closeErrorBtn');

const atomTooltip = document.getElementById('atomTooltip');

// Info Panel
const molCategory = document.getElementById('molCategory');
const molName = document.getElementById('molName');
const molFormula = document.getElementById('molFormula');
const molDescription = document.getElementById('molDescription');
const molMass = document.getElementById('molMass');
const molCounts = document.getElementById('molCounts');
const molSource = document.getElementById('molSource');
const featuresLegend = document.getElementById('featuresLegend');
const sidebarHighlightBtn = document.getElementById('sidebarHighlightBtn');
const elementLegend = document.getElementById('elementLegend');
const historyList = document.getElementById('historyList');

// Toolbar
const segButtons = document.querySelectorAll('.seg-btn');
const toggleHighlightBtn = document.getElementById('toggleHighlightBtn');
const toggleRotateBtn = document.getElementById('toggleRotateBtn');
const toggleThermalBtn = document.getElementById('toggleThermalBtn');
const replayAnimBtn = document.getElementById('replayAnimBtn');
const resetCamBtn = document.getElementById('resetCamBtn');
const screenshotBtn = document.getElementById('screenshotBtn');

// Settings Modal
const aiStatusBadge = document.getElementById('aiStatusBadge');
const aiStatusText = document.getElementById('aiStatusText');
const openSettingsBtn = document.getElementById('openSettingsBtn');
const settingsModal = document.getElementById('settingsModal');
const closeModalBtn = document.getElementById('closeModalBtn');
const geminiKeyInput = document.getElementById('geminiKeyInput');
const saveKeyBtn = document.getElementById('saveKeyBtn');
const clearKeyBtn = document.getElementById('clearKeyBtn');

const historyItems = [];
let autoRotate = true;
let thermalMotion = true;
let highlightEnabled = false;
let activeFeatureFilter = null;
let currentFeatures = { bondTypes: [], functionalGroups: [] };

// 3D Viewer initialisieren
const viewer = new MoleculeViewer(document.getElementById('viewerContainer'), {
  onAtomHover: (data, pos) => {
    if (!data || !pos) {
      atomTooltip.classList.add('hidden');
      return;
    }
    const { atomIndex, atom, info } = data;
    atomTooltip.innerHTML = `<strong>${info.symbol}${atomIndex + 1}</strong> · ${info.nameDe} · <span style="color:#94a3b8">${atom.hybridization || 'sp³'}</span>`;
    atomTooltip.style.left = `${pos.x + 14}px`;
    atomTooltip.style.top = `${pos.y - 12}px`;
    atomTooltip.classList.remove('hidden');
  },
  onConstructionComplete: () => {
    setTimeout(() => {
      aiProgressBanner.classList.add('hidden');
    }, 350);
  },
});

function updateAiStatusBadge() {
  const hasKey = Boolean(getSavedApiKey());
  if (hasKey) {
    aiStatusBadge.classList.add('gemini-active');
    aiStatusText.textContent = 'Gemini KI Aktiv';
  } else {
    aiStatusBadge.classList.remove('gemini-active');
    aiStatusText.textContent = 'Chemie-KI + PubChem 3D';
  }
}

function formatFormulaHTML(formula) {
  return (formula || '').replace(/(\d+)/g, '<sub>$1</sub>');
}

function renderFeaturesLegend(features) {
  featuresLegend.innerHTML = '';

  const { bondTypes, functionalGroups } = features;

  const createPill = (kind, item) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'feature-pill';
    btn.style.setProperty('--pill-color', item.hex);

    const isSelected =
      highlightEnabled &&
      (!activeFeatureFilter ||
        (activeFeatureFilter.kind === kind && activeFeatureFilter.id === item.id));
    if (isSelected) btn.classList.add('active');

    btn.innerHTML = `
      <span class="feature-swatch" style="background:${item.hex}; box-shadow: 0 0 8px ${item.hex}"></span>
      <span>${item.label} (${item.count})</span>
    `;

    btn.addEventListener('click', () => {
      if (
        highlightEnabled &&
        activeFeatureFilter &&
        activeFeatureFilter.kind === kind &&
        activeFeatureFilter.id === item.id
      ) {
        // Erneuter Klick auf isolierte Gruppe -> wieder alle oder aus
        activeFeatureFilter = null;
      } else {
        highlightEnabled = true;
        activeFeatureFilter = { kind, id: item.id };
      }
      syncHighlightState();
    });

    return btn;
  };

  if (bondTypes.length > 0) {
    const label = document.createElement('div');
    label.className = 'feature-group-label';
    label.textContent = 'Bindungsarten';
    featuresLegend.appendChild(label);

    const wrap = document.createElement('div');
    wrap.className = 'feature-pills';
    bondTypes.forEach((bt) => wrap.appendChild(createPill('bond', bt)));
    featuresLegend.appendChild(wrap);
  }

  if (functionalGroups.length > 0) {
    const label = document.createElement('div');
    label.className = 'feature-group-label';
    label.textContent = 'Funktionelle Gruppen';
    featuresLegend.appendChild(label);

    const wrap = document.createElement('div');
    wrap.className = 'feature-pills';
    functionalGroups.forEach((fg) => wrap.appendChild(createPill('group', fg)));
    featuresLegend.appendChild(wrap);
  } else {
    const note = document.createElement('div');
    note.className = 'feature-group-label';
    note.textContent = 'Keine speziellen funktionellen Gruppen (reiner Kohlenwasserstoff)';
    featuresLegend.appendChild(note);
  }
}

function syncHighlightState() {
  toggleHighlightBtn.classList.toggle('active', highlightEnabled);
  sidebarHighlightBtn.classList.toggle('active', highlightEnabled);
  sidebarHighlightBtn.textContent = highlightEnabled ? 'Aktiv' : 'Aus';

  viewer.setHighlightState(highlightEnabled, currentFeatures, activeFeatureFilter);
  renderFeaturesLegend(currentFeatures);
}

function renderElementLegend(atoms) {
  const counts = {};
  for (const a of atoms) {
    counts[a.element] = (counts[a.element] || 0) + 1;
  }

  elementLegend.innerHTML = '';
  const order = ['C', 'H', 'O', 'N', 'Cl', 'Br', 'F', 'I', 'S', 'P'];
  const keys = Object.keys(counts).sort((a, b) => {
    const ia = order.indexOf(a);
    const ib = order.indexOf(b);
    return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
  });

  for (const el of keys) {
    const info = getElementInfo(el);
    const hex = '#' + info.color.toString(16).padStart(6, '0');
    const item = document.createElement('div');
    item.className = 'legend-item';
    item.innerHTML = `
      <span class="legend-dot" style="background:${hex}"></span>
      <span><strong>${el}</strong> ${info.nameDe} (${counts[el]})</span>
    `;
    elementLegend.appendChild(item);
  }
}

function addToHistory(name) {
  const clean = name.trim();
  if (!clean) return;
  const existingIdx = historyItems.findIndex((h) => h.toLowerCase() === clean.toLowerCase());
  if (existingIdx !== -1) historyItems.splice(existingIdx, 1);
  historyItems.unshift(clean);
  if (historyItems.length > 10) historyItems.pop();

  historyList.innerHTML = '';
  for (const item of historyItems) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'history-pill';
    btn.textContent = item;
    btn.addEventListener('click', () => {
      input.value = item;
      constructMolecule(item);
    });
    historyList.appendChild(btn);
  }
}

function updateActiveChip(query) {
  const lower = query.trim().toLowerCase();
  document.querySelectorAll('.chip').forEach((chip) => {
    chip.classList.toggle('active', chip.dataset.query.toLowerCase() === lower);
  });
}

function showError(msg) {
  errorText.textContent = msg;
  errorBanner.classList.remove('hidden');
}

function hideError() {
  errorBanner.classList.add('hidden');
}

async function constructMolecule(query) {
  hideError();
  updateActiveChip(query);

  buildBtn.disabled = true;
  buildBtn.classList.add('loading');
  aiProgressBanner.classList.remove('hidden');
  aiProgressBar.style.width = '10%';
  aiProgressText.textContent = 'Starte KI-Analyse…';

  try {
    const molecule = await generateMoleculeWithAI(query, (statusText, percent) => {
      aiProgressText.textContent = statusText;
      aiProgressBar.style.width = `${percent}%`;
    });

    aiProgressBar.style.width = '100%';
    aiProgressText.textContent = `${molecule.name} wird in 3D aufgebaut…`;

    // Info-Sidebar aktualisieren
    molCategory.textContent = molecule.category || 'Organische Verbindung';
    molName.textContent = molecule.name;
    molFormula.innerHTML = formatFormulaHTML(molecule.formula);
    molDescription.textContent = molecule.description || '';
    molMass.textContent = `${molecule.molarMass.toFixed(2).replace('.', ',')} g/mol`;
    molCounts.textContent = `${molecule.atomCount} / ${molecule.bondCount}`;
    molSource.textContent = molecule.source || 'Chemie-KI';

    currentFeatures = analyzeMoleculeFeatures(molecule);
    activeFeatureFilter = null;

    renderElementLegend(molecule.atoms);
    renderFeaturesLegend(currentFeatures);
    addToHistory(molecule.name);

    // 3D-Modell mit Konstruktionsanimation laden
    viewer.setHighlightState(highlightEnabled, currentFeatures, activeFeatureFilter);
    viewer.loadMolecule(molecule, { animateConstruction: true });
  } catch (err) {
    aiProgressBanner.classList.add('hidden');
    showError(err.message || 'Fehler bei der Molekülkonstruktion.');
  } finally {
    buildBtn.disabled = false;
    buildBtn.classList.remove('loading');
  }
}

// Event Listener
form.addEventListener('submit', (e) => {
  e.preventDefault();
  constructMolecule(input.value);
});

exampleChips.addEventListener('click', (e) => {
  const chip = e.target.closest('.chip');
  if (!chip) return;
  const q = chip.dataset.query;
  input.value = q;
  constructMolecule(q);
});

closeErrorBtn.addEventListener('click', hideError);

segButtons.forEach((btn) => {
  btn.addEventListener('click', () => {
    segButtons.forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    viewer.setViewMode(btn.dataset.mode);
  });
});

function toggleAllHighlights() {
  highlightEnabled = !highlightEnabled;
  if (!highlightEnabled) {
    activeFeatureFilter = null;
  }
  syncHighlightState();
}

toggleHighlightBtn.addEventListener('click', toggleAllHighlights);
sidebarHighlightBtn.addEventListener('click', toggleAllHighlights);

toggleRotateBtn.addEventListener('click', () => {
  autoRotate = !autoRotate;
  toggleRotateBtn.classList.toggle('active', autoRotate);
  viewer.setAutoRotate(autoRotate);
});

toggleThermalBtn.addEventListener('click', () => {
  thermalMotion = !thermalMotion;
  toggleThermalBtn.classList.toggle('active', thermalMotion);
  viewer.setThermalMotion(thermalMotion);
});

replayAnimBtn.addEventListener('click', () => {
  viewer.replayConstruction();
});

resetCamBtn.addEventListener('click', () => {
  viewer.resetCamera();
});

screenshotBtn.addEventListener('click', () => {
  const dataUrl = viewer.captureScreenshot();
  const a = document.createElement('a');
  a.href = dataUrl;
  a.download = `${(molName.textContent || 'molekuel').toLowerCase().replace(/\s+/g, '-')}-3d.png`;
  a.click();
});

// Settings Modal
function openModal() {
  geminiKeyInput.value = getSavedApiKey();
  settingsModal.classList.remove('hidden');
}

function closeModal() {
  settingsModal.classList.add('hidden');
}

openSettingsBtn.addEventListener('click', openModal);
aiStatusBadge.addEventListener('click', openModal);
closeModalBtn.addEventListener('click', closeModal);
settingsModal.addEventListener('click', (e) => {
  if (e.target === settingsModal) closeModal();
});

saveKeyBtn.addEventListener('click', () => {
  saveApiKey(geminiKeyInput.value);
  updateAiStatusBadge();
  closeModal();
});

clearKeyBtn.addEventListener('click', () => {
  geminiKeyInput.value = '';
  saveApiKey('');
  updateAiStatusBadge();
  closeModal();
});

// Initialisierung mit Heptan
updateAiStatusBadge();
constructMolecule('Heptan');
