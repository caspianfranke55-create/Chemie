import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { getElementInfo } from '../chemistry/elements.js';
import { BOND_TYPE_META } from '../chemistry/functionalGroups.js';

export class MoleculeViewer {
  constructor(container, callbacks = {}) {
    this.container = container;
    this.onAtomHover = callbacks.onAtomHover || (() => {});
    this.onConstructionComplete = callbacks.onConstructionComplete || (() => {});

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(
      45,
      container.clientWidth / Math.max(1, container.clientHeight),
      0.1,
      200
    );
    this.camera.position.set(0, 2.5, 11);

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: true,
      preserveDrawingBuffer: true,
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(container.clientWidth, container.clientHeight);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.15;
    container.appendChild(this.renderer.domElement);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.06;
    this.controls.rotateSpeed = 0.75;
    this.controls.zoomSpeed = 0.9;
    this.controls.minDistance = 2.2;
    this.controls.maxDistance = 45;
    this.controls.autoRotate = true;
    this.controls.autoRotateSpeed = 0.9;

    this.moleculeGroup = new THREE.Group();
    this.scene.add(this.moleculeGroup);

    this.atomMeshes = [];
    this.bondEntries = [];
    this.currentMolecule = null;
    this.viewMode = 'ball-stick'; // 'ball-stick' | 'space-filling' | 'wireframe'
    this.thermalMotion = true;
    this.highlightEnabled = false;
    this.highlightFilter = null; // { kind: 'bond' | 'group', id: string } | null
    this.moleculeFeatures = null;
    this.constructionActive = false;
    this.constructionStartTime = 0;

    // Kamera-Übergang
    this.cameraTransition = null;

    // Hover & Raycasting
    this.raycaster = new THREE.Raycaster();
    this.pointer = new THREE.Vector2(-99, -99);
    this.hoveredAtomIdx = -1;
    this.hoverHalo = this.createHoverHalo();
    this.scene.add(this.hoverHalo);

    this.setupLights();
    this.setupAmbientParticles();
    this.bindEvents();

    this.clock = new THREE.Clock();
    this.animate();
  }

  setupLights() {
    const hemi = new THREE.HemisphereLight(0xdbeafe, 0x0f172a, 0.95);
    this.scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xffffff, 2.2);
    keyLight.position.set(8, 12, 10);
    this.scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x38bdf8, 1.15);
    rimLight.position.set(-10, -4, -8);
    this.scene.add(rimLight);

    const fillLight = new THREE.DirectionalLight(0xa855f7, 0.55);
    fillLight.position.set(0, -10, 6);
    this.scene.add(fillLight);
  }

  setupAmbientParticles() {
    const count = 140;
    const positions = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      positions[i * 3] = (Math.random() - 0.5) * 40;
      positions[i * 3 + 1] = (Math.random() - 0.5) * 30;
      positions[i * 3 + 2] = (Math.random() - 0.5) * 40 - 6;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const mat = new THREE.PointsMaterial({
      color: 0x60a5fa,
      size: 0.06,
      transparent: true,
      opacity: 0.32,
      depthWrite: false,
    });
    this.particles = new THREE.Points(geo, mat);
    this.scene.add(this.particles);
  }

  createHoverHalo() {
    const geo = new THREE.RingGeometry(0.45, 0.54, 32);
    const mat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.85,
      depthTest: false,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.visible = false;
    return mesh;
  }

  bindEvents() {
    this._onResize = () => {
      const w = this.container.clientWidth;
      const h = Math.max(1, this.container.clientHeight);
      this.camera.aspect = w / h;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(w, h);
    };
    window.addEventListener('resize', this._onResize);

    this._onPointerMove = (e) => {
      const rect = this.renderer.domElement.getBoundingClientRect();
      this.pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      this.pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      this._lastClientPos = { x: e.clientX, y: e.clientY };
    };
    this.renderer.domElement.addEventListener('pointermove', this._onPointerMove);

    this._onPointerLeave = () => {
      this.pointer.set(-99, -99);
      this.hoveredAtomIdx = -1;
      this.hoverHalo.visible = false;
      this.onAtomHover(null, null);
    };
    this.renderer.domElement.addEventListener('pointerleave', this._onPointerLeave);
  }

  /**
   * Lädt ein Molekül und startet die choreographierte 3D-Konstruktionsanimation.
   */
  loadMolecule(molecule, { animateConstruction = true } = {}) {
    this.currentMolecule = molecule;
    this.clearMoleculeGroup();

    const { atoms, bonds } = molecule;
    if (!atoms || atoms.length === 0) return;

    const sphereGeo = new THREE.SphereGeometry(1, 32, 24);
    const cylGeo = new THREE.CylinderGeometry(1, 1, 1, 20, 1);

    // 1. Atome anlegen (Schweratome zuerst animieren, dann H)
    let heavyOrder = 0;
    let hOrder = 0;
    const heavyCount = atoms.filter((a) => a.element !== 'H').length;

    const atomAppearTimes = new Array(atoms.length).fill(0);

    atoms.forEach((atom, idx) => {
      const info = getElementInfo(atom.element);
      const isH = atom.element === 'H';
      const delay = isH
        ? Math.min(0.45 + hOrder++ * 0.025, 1.15)
        : Math.min(heavyOrder++ * 0.055, 0.55);

      atomAppearTimes[idx] = delay;

      const mat = new THREE.MeshPhysicalMaterial({
        color: info.color,
        emissive: info.emissive,
        emissiveIntensity: 0.25,
        roughness: 0.22,
        metalness: 0.08,
        clearcoat: 0.65,
        clearcoatRoughness: 0.18,
      });

      const mesh = new THREE.Mesh(sphereGeo, mat);
      const basePos = new THREE.Vector3(atom.x, atom.y, atom.z);
      mesh.position.copy(basePos);

      const targetRadius = this.getAtomRadius(info);
      mesh.userData = {
        atomIndex: idx,
        atom,
        info,
        basePos,
        targetRadius,
        appearDelay: delay,
        phase: idx * 1.37,
      };

      if (animateConstruction) {
        mesh.scale.setScalar(0.0001);
      } else {
        mesh.scale.setScalar(targetRadius);
      }

      this.moleculeGroup.add(mesh);
      this.atomMeshes.push(mesh);
    });

    // 2. Bindungen anlegen (Einzel-, Doppel-, Dreifach- & aromatische Bindungen)
    bonds.forEach((bond, bondIdx) => {
      const a1 = atoms[bond.from];
      const a2 = atoms[bond.to];
      if (!a1 || !a2) return;

      const p1 = new THREE.Vector3(a1.x, a1.y, a1.z);
      const p2 = new THREE.Vector3(a2.x, a2.y, a2.z);
      const appearDelay = Math.max(atomAppearTimes[bond.from], atomAppearTimes[bond.to]) + 0.05;

      const bondGroup = new THREE.Group();
      const order = bond.order || 1;
      const offsets = this.getBondOffsets(p1, p2, order);
      const stickRadius = this.getBondRadius(order);

      offsets.forEach((off, oIdx) => {
        const isAromaticSecond = order === 1.5 && oIdx === 1;
        const baseColor = isAromaticSecond ? 0x38bdf8 : 0x94a3b8;
        const baseEmissive = isAromaticSecond ? 0x0c4a6e : 0x0f172a;
        const mat = new THREE.MeshPhysicalMaterial({
          color: baseColor,
          emissive: baseEmissive,
          emissiveIntensity: isAromaticSecond ? 0.35 : 0.15,
          roughness: 0.32,
          metalness: 0.2,
          clearcoat: 0.3,
        });
        mat.userData.baseColor = baseColor;
        mat.userData.baseEmissive = baseEmissive;
        mat.userData.baseEmissiveIntensity = isAromaticSecond ? 0.35 : 0.15;

        const stick = new THREE.Mesh(cylGeo, mat);
        stick.userData.offset = off;
        stick.userData.stickRadius = isAromaticSecond ? stickRadius * 0.72 : stickRadius;
        bondGroup.add(stick);
      });

      this.moleculeGroup.add(bondGroup);
      this.bondEntries.push({
        group: bondGroup,
        bondIndex: bondIdx,
        from: bond.from,
        to: bond.to,
        order,
        appearDelay,
      });

      this.updateBondTransform(
        this.bondEntries[this.bondEntries.length - 1],
        animateConstruction ? 0.001 : 1
      );
    });

    this.applyViewModeVisibility();
    this.applyHighlightColors();

    // Konstruktionsanimation starten
    if (animateConstruction) {
      this.constructionActive = true;
      this.constructionStartTime = this.clock.getElapsedTime();
    } else {
      this.constructionActive = false;
    }

    // Kamera sanft auf das Molekül ausrichten
    this.frameMolecule(atoms);
  }

  getAtomRadius(info) {
    if (this.viewMode === 'space-filling') {
      return info.vdwRadius * 0.78;
    }
    if (this.viewMode === 'wireframe') {
      return info.symbol === 'H' ? 0.09 : 0.14;
    }
    // ball-stick
    return info.symbol === 'H' ? 0.24 : 0.34 + (info.covalentRadius - 0.6) * 0.25;
  }

  getBondRadius(order) {
    if (this.viewMode === 'wireframe') return 0.045;
    if (order >= 2) return 0.062;
    if (order === 1.5) return 0.068;
    return 0.088;
  }

  getBondOffsets(p1, p2, order) {
    const dir = new THREE.Vector3().subVectors(p2, p1).normalize();
    const ref = Math.abs(dir.z) < 0.9 ? new THREE.Vector3(0, 0, 1) : new THREE.Vector3(0, 1, 0);
    const perp = new THREE.Vector3().crossVectors(dir, ref).normalize();

    if (order === 2 || order === 1.5) {
      const sep = 0.095;
      return [perp.clone().multiplyScalar(sep), perp.clone().multiplyScalar(-sep)];
    }
    if (order === 3) {
      const sep = 0.11;
      return [
        new THREE.Vector3(0, 0, 0),
        perp.clone().multiplyScalar(sep),
        perp.clone().multiplyScalar(-sep),
      ];
    }
    return [new THREE.Vector3(0, 0, 0)];
  }

  updateBondTransform(entry, growth = 1) {
    const m1 = this.atomMeshes[entry.from];
    const m2 = this.atomMeshes[entry.to];
    if (!m1 || !m2) return;

    const p1 = m1.position;
    const p2 = m2.position;
    const vec = new THREE.Vector3().subVectors(p2, p1);
    const len = vec.length();
    if (len < 0.0001) return;

    const mid = new THREE.Vector3().addVectors(p1, p2).multiplyScalar(0.5);
    const quat = new THREE.Quaternion().setFromUnitVectors(
      new THREE.Vector3(0, 1, 0),
      vec.clone().normalize()
    );

    entry.group.children.forEach((stick) => {
      const off = stick.userData.offset;
      const r = stick.userData.stickRadius;
      stick.position.copy(mid).add(off);
      stick.quaternion.copy(quat);
      stick.scale.set(r * Math.min(1, growth * 1.4), len * growth, r * Math.min(1, growth * 1.4));
    });
  }

  setViewMode(mode) {
    this.viewMode = mode;
    this.atomMeshes.forEach((mesh) => {
      const r = this.getAtomRadius(mesh.userData.info);
      mesh.userData.targetRadius = r;
      if (!this.constructionActive) {
        mesh.scale.setScalar(r);
      }
    });
    this.bondEntries.forEach((entry) => {
      entry.group.children.forEach((stick) => {
        stick.userData.stickRadius =
          entry.order === 1.5 && entry.group.children.indexOf(stick) === 1
            ? this.getBondRadius(entry.order) * 0.72
            : this.getBondRadius(entry.order);
      });
      this.updateBondTransform(entry, 1);
    });
    this.applyViewModeVisibility();
  }

  applyViewModeVisibility() {
    const showBonds = this.viewMode !== 'space-filling';
    this.bondEntries.forEach((e) => {
      e.group.visible = showBonds;
    });
  }

  setHighlightState(enabled, features = null, filter = null) {
    this.highlightEnabled = enabled;
    if (features) this.moleculeFeatures = features;
    this.highlightFilter = filter;
    this.applyHighlightColors();
  }

  applyHighlightColors() {
    // 1. Standard-CPK-Farben auf Atomen wiederherstellen
    this.atomMeshes.forEach((mesh) => {
      const info = mesh.userData.info;
      mesh.material.color.setHex(info.color);
      mesh.material.emissive.setHex(info.emissive);
      mesh.material.emissiveIntensity = 0.25;
    });

    // 2. Standard-Bindungsfarben wiederherstellen
    this.bondEntries.forEach((entry) => {
      entry.group.children.forEach((stick) => {
        const m = stick.material;
        m.color.setHex(m.userData.baseColor);
        m.emissive.setHex(m.userData.baseEmissive);
        m.emissiveIntensity = m.userData.baseEmissiveIntensity;
      });
    });

    if (!this.highlightEnabled || !this.moleculeFeatures) return;

    const { bondTypes = [], functionalGroups = [] } = this.moleculeFeatures;
    const filter = this.highlightFilter;

    // 3. Bindungsarten farblich hinterlegen
    if (!filter || filter.kind === 'bond') {
      this.bondEntries.forEach((entry) => {
        const order = entry.order || 1;
        let key = 'single';
        if (order === 1.5) key = 'aromatic';
        else if (order === 2) key = 'double';
        else if (order === 3) key = 'triple';

        if (filter && filter.id !== key) return;
        const meta = BOND_TYPE_META[key];
        if (!meta) return;

        entry.group.children.forEach((stick) => {
          stick.material.color.setHex(meta.color);
          stick.material.emissive.setHex(meta.color);
          stick.material.emissiveIntensity = 0.45;
        });
      });
    }

    // 4. Funktionelle Gruppen farblich hinterlegen (Atome + Gruppen-Bindungen)
    if (!filter || filter.kind === 'group') {
      functionalGroups.forEach((group) => {
        if (filter && filter.id !== group.id) return;

        group.atomIndices.forEach((atomIdx) => {
          const mesh = this.atomMeshes[atomIdx];
          if (!mesh) return;
          mesh.material.color.setHex(group.color);
          mesh.material.emissive.setHex(group.color);
          mesh.material.emissiveIntensity = 0.55;
        });

        group.bondIndices.forEach((bIdx) => {
          const entry = this.bondEntries.find((e) => e.bondIndex === bIdx);
          if (!entry) return;
          entry.group.children.forEach((stick) => {
            stick.material.color.setHex(group.color);
            stick.material.emissive.setHex(group.color);
            stick.material.emissiveIntensity = 0.5;
          });
        });
      });
    }
  }

  setAutoRotate(enabled) {
    this.controls.autoRotate = enabled;
  }

  setThermalMotion(enabled) {
    this.thermalMotion = enabled;
    if (!enabled) {
      this.atomMeshes.forEach((m) => m.position.copy(m.userData.basePos));
      this.bondEntries.forEach((e) => this.updateBondTransform(e, 1));
    }
  }

  resetCamera() {
    if (this.currentMolecule?.atoms) {
      this.frameMolecule(this.currentMolecule.atoms);
    }
  }

  replayConstruction() {
    if (!this.currentMolecule) return;
    this.loadMolecule(this.currentMolecule, { animateConstruction: true });
  }

  captureScreenshot() {
    this.renderer.render(this.scene, this.camera);
    return this.renderer.domElement.toDataURL('image/png');
  }

  frameMolecule(atoms) {
    let maxR = 1.5;
    for (const a of atoms) {
      const d = Math.hypot(a.x, a.y, a.z);
      if (d > maxR) maxR = d;
    }
    const dist = Math.max(5.5, maxR * 2.55 + 2.2);
    const targetPos = new THREE.Vector3(dist * 0.35, dist * 0.25, dist * 0.9);

    this.cameraTransition = {
      startPos: this.camera.position.clone(),
      endPos: targetPos,
      startTarget: this.controls.target.clone(),
      endTarget: new THREE.Vector3(0, 0, 0),
      progress: 0,
    };
  }

  clearMoleculeGroup() {
    while (this.moleculeGroup.children.length > 0) {
      const child = this.moleculeGroup.children[0];
      this.moleculeGroup.remove(child);
    }
    this.atomMeshes = [];
    this.bondEntries = [];
    this.hoverHalo.visible = false;
  }

  updateRaycast() {
    if (this.atomMeshes.length === 0 || this.pointer.x < -10) return;

    this.raycaster.setFromCamera(this.pointer, this.camera);
    const hits = this.raycaster.intersectObjects(this.atomMeshes, false);

    if (hits.length > 0) {
      const hitMesh = hits[0].object;
      const idx = hitMesh.userData.atomIndex;
      this.hoveredAtomIdx = idx;

      this.hoverHalo.visible = true;
      this.hoverHalo.position.copy(hitMesh.position);
      this.hoverHalo.quaternion.copy(this.camera.quaternion);
      const haloScale = Math.max(0.75, hitMesh.userData.targetRadius * 2.35);
      this.hoverHalo.scale.setScalar(haloScale);

      this.onAtomHover(hitMesh.userData, this._lastClientPos);
      this.renderer.domElement.style.cursor = 'pointer';
    } else if (this.hoveredAtomIdx !== -1) {
      this.hoveredAtomIdx = -1;
      this.hoverHalo.visible = false;
      this.onAtomHover(null, null);
      this.renderer.domElement.style.cursor = 'grab';
    }
  }

  animate() {
    requestAnimationFrame(() => this.animate());
    const delta = Math.min(this.clock.getDelta(), 0.05);
    const elapsed = this.clock.getElapsedTime();

    // Sanfter Kamera-Übergang
    if (this.cameraTransition) {
      this.cameraTransition.progress += delta * 1.8;
      const t = Math.min(1, this.cameraTransition.progress);
      const ease = 1 - Math.pow(1 - t, 3);
      this.camera.position.lerpVectors(
        this.cameraTransition.startPos,
        this.cameraTransition.endPos,
        ease
      );
      this.controls.target.lerpVectors(
        this.cameraTransition.startTarget,
        this.cameraTransition.endTarget,
        ease
      );
      if (t >= 1) this.cameraTransition = null;
    }

    // Konstruktions-Animation (gestaffeltes Einfliegen & Wachsen)
    let allFinished = true;
    if (this.constructionActive) {
      const animTime = elapsed - this.constructionStartTime;

      for (const mesh of this.atomMeshes) {
        const localT = (animTime - mesh.userData.appearDelay) / 0.38;
        if (localT <= 0) {
          mesh.scale.setScalar(0.0001);
          allFinished = false;
        } else if (localT < 1) {
          const eased = easeOutBack(localT);
          mesh.scale.setScalar(Math.max(0.001, mesh.userData.targetRadius * eased));
          allFinished = false;
        } else {
          mesh.scale.setScalar(mesh.userData.targetRadius);
        }
      }

      for (const entry of this.bondEntries) {
        const localT = (animTime - entry.appearDelay) / 0.28;
        if (localT <= 0) {
          this.updateBondTransform(entry, 0.0001);
          allFinished = false;
        } else if (localT < 1) {
          const eased = 1 - Math.pow(1 - localT, 3);
          this.updateBondTransform(entry, eased);
          allFinished = false;
        } else {
          this.updateBondTransform(entry, 1);
        }
      }

      if (allFinished) {
        this.constructionActive = false;
        this.onConstructionComplete();
      }
    }

    // Subtile thermische Bewegung (Atmung der Atome)
    if (this.thermalMotion && !this.constructionActive && this.atomMeshes.length > 0) {
      const amp = 0.016;
      for (const mesh of this.atomMeshes) {
        const p = mesh.userData.phase;
        const base = mesh.userData.basePos;
        mesh.position.set(
          base.x + Math.sin(elapsed * 2.1 + p) * amp,
          base.y + Math.cos(elapsed * 1.8 + p * 1.3) * amp,
          base.z + Math.sin(elapsed * 2.4 + p * 0.7) * amp
        );
      }
      for (const entry of this.bondEntries) {
        this.updateBondTransform(entry, 1);
      }
    }

    if (this.particles) {
      this.particles.rotation.y = elapsed * 0.02;
    }

    this.controls.update();
    this.updateRaycast();
    this.renderer.render(this.scene, this.camera);
  }
}

function easeOutBack(x) {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2);
}
