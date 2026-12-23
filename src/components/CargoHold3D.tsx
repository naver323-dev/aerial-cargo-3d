import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import {
  Camera,
  Eye,
  EyeOff,
  Pause,
  Play,
  RotateCcw,
  SkipBack,
  SkipForward,
  X,
} from 'lucide-react';
import { AircraftPackResult, CATEGORY_META, PlacedCargoUnit } from '../engine/types';

interface CargoHold3DProps {
  packResult: AircraftPackResult;
  selectedUnitId: string | null;
  onSelectUnit: (unitId: string | null) => void;
}

type CameraPreset = 'iso' | 'side' | 'top' | 'rear';

// Scale: 1 Three.js unit = 100 cm (1 meter)
const SCALE = 0.01;

function createLabelTexture(unit: PlacedCargoUnit, bgColor: string, edgeColor: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = bgColor;
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    ctx.strokeStyle = edgeColor;
    ctx.lineWidth = 8;
    ctx.strokeRect(4, 4, canvas.width - 8, canvas.height - 8);

    // Top-left sequence pill
    ctx.fillStyle = 'rgba(15, 23, 42, 0.72)';
    ctx.fillRect(14, 14, 54, 28);
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 18px monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(`#${unit.sequence}`, 41, 29);

    // Code
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 28px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(unit.code.slice(0, 10), 128, 66);

    // Weight & rotation hint
    ctx.fillStyle = 'rgba(255, 255, 255, 0.9)';
    ctx.font = 'bold 19px monospace';
    const wLabel = `${Math.round(unit.weightKg).toLocaleString()}kg${unit.rotated ? ' ↻' : ''}`;
    ctx.fillText(wLabel, 128, 98);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createTextSprite(text: string, color = '#94a3b8'): THREE.Sprite {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.font = 'bold 24px monospace';
    ctx.fillStyle = color;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, 128, 32);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(2.4, 0.6, 1);
  return sprite;
}

function disposeObjectTree(group: THREE.Group): void {
  group.traverse((obj) => {
    if (obj instanceof THREE.Mesh || obj instanceof THREE.Line || obj instanceof THREE.LineSegments) {
      obj.geometry.dispose();
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      mats.forEach((m) => {
        if ('map' in m && m.map instanceof THREE.Texture) {
          m.map.dispose();
        }
        m.dispose();
      });
    } else if (obj instanceof THREE.Sprite) {
      if (obj.material.map) obj.material.map.dispose();
      obj.material.dispose();
    }
  });
  group.clear();
}

export const CargoHold3D: React.FC<CargoHold3DProps> = ({
  packResult,
  selectedUnitId,
  onSelectUnit,
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const sceneRef = useRef<THREE.Scene | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const controlsRef = useRef<OrbitControls | null>(null);
  const aircraftGroupRef = useRef<THREE.Group | null>(null);
  const cargoGroupRef = useRef<THREE.Group | null>(null);
  const cgGroupRef = useRef<THREE.Group | null>(null);
  const boxMeshesRef = useRef<Map<string, THREE.Mesh>>(new Map());
  const onSelectRef = useRef(onSelectUnit);
  onSelectRef.current = onSelectUnit;

  const [showFuselage, setShowFuselage] = useState(true);
  const [cameraPreset, setCameraPreset] = useState<CameraPreset>('iso');
  const [playbackStep, setPlaybackStep] = useState<number>(packResult.placedCount);
  const [isPlaying, setIsPlaying] = useState(false);

  const aircraft = packResult.aircraft;
  const holdL = aircraft.hold.lengthCm * SCALE;
  const holdW = aircraft.hold.widthCm * SCALE;
  const holdH = aircraft.hold.heightCm * SCALE;

  // Reset playback to show all cargo when aircraft or total count changes
  useEffect(() => {
    setIsPlaying(false);
    setPlaybackStep(packResult.placedCount);
  }, [packResult.aircraft.id, packResult.placedCount, packResult.placedUnits]);

  // Sequence animation timer
  useEffect(() => {
    if (!isPlaying) return;
    if (playbackStep >= packResult.placedCount) {
      setIsPlaying(false);
      return;
    }
    const timer = window.setInterval(() => {
      setPlaybackStep((prev) => {
        if (prev >= packResult.placedCount) {
          setIsPlaying(false);
          return prev;
        }
        return prev + 1;
      });
    }, 520);
    return () => window.clearInterval(timer);
  }, [isPlaying, playbackStep, packResult.placedCount]);

  // Apply camera preset
  const applyCameraPreset = (preset: CameraPreset) => {
    setCameraPreset(preset);
    const cam = cameraRef.current;
    const controls = controlsRef.current;
    if (!cam || !controls) return;
    const dist = Math.max(holdL * 0.92, holdW * 2.5, 11);
    controls.target.set(0, holdH * 0.42, 0);

    if (preset === 'iso') {
      cam.position.set(dist * 0.72, Math.max(holdH * 2.4, dist * 0.48), dist * 0.78);
    } else if (preset === 'side') {
      cam.position.set(0, holdH * 0.55, Math.max(holdL * 1.05, 12));
    } else if (preset === 'top') {
      cam.position.set(0, Math.max(holdL * 1.15, holdW * 3.2, 14), 0.01);
    } else {
      // Rear cargo ramp view
      cam.position.set(holdL * 0.5 + Math.max(holdW * 2.4, 7.5), holdH * 0.95, 0);
    }
    controls.update();
  };

  // Initialize Three.js WebGL scene once
  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const scene = new THREE.Scene();
    scene.fog = new THREE.Fog('#0b1320', 60, 190);
    sceneRef.current = scene;

    const width = container.clientWidth || 800;
    const height = container.clientHeight || 460;
    const camera = new THREE.PerspectiveCamera(40, width / height, 0.2, 320);
    cameraRef.current = camera;

    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height);
    renderer.shadowMap.enabled = false;
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.maxPolarAngle = Math.PI * 0.53;
    controls.minDistance = 4;
    controls.maxDistance = 120;
    controlsRef.current = controls;

    // Lighting
    const hemi = new THREE.HemisphereLight(0xf1f5f9, 0x1e293b, 1.15);
    scene.add(hemi);
    const dirKey = new THREE.DirectionalLight(0xffffff, 1.1);
    dirKey.position.set(18, 28, 22);
    scene.add(dirKey);
    const dirFill = new THREE.DirectionalLight(0x7dd3fc, 0.45);
    dirFill.position.set(-16, 12, -18);
    scene.add(dirFill);

    // Subtle hangar floor
    const hangarFloor = new THREE.GridHelper(120, 60, 0x1e3a5f, 0x132033);
    hangarFloor.position.y = -0.35;
    scene.add(hangarFloor);

    // Scene Groups
    const aircraftGroup = new THREE.Group();
    const cargoGroup = new THREE.Group();
    const cgGroup = new THREE.Group();
    scene.add(aircraftGroup, cargoGroup, cgGroup);
    aircraftGroupRef.current = aircraftGroup;
    cargoGroupRef.current = cargoGroup;
    cgGroupRef.current = cgGroup;

    // Pointer click raycasting
    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    let downX = 0;
    let downY = 0;

    const handlePointerDown = (ev: PointerEvent) => {
      downX = ev.clientX;
      downY = ev.clientY;
    };

    const handlePointerUp = (ev: PointerEvent) => {
      if (Math.hypot(ev.clientX - downX, ev.clientY - downY) > 6) return;
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((ev.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((ev.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);

      const meshes = Array.from(boxMeshesRef.current.values()).filter((m) => m.visible);
      const hits = raycaster.intersectObjects(meshes, false);
      if (hits.length > 0) {
        const hitId = hits[0].object.userData.unitId as string | undefined;
        onSelectRef.current(hitId ?? null);
      } else {
        onSelectRef.current(null);
      }
    };

    renderer.domElement.addEventListener('pointerdown', handlePointerDown);
    renderer.domElement.addEventListener('pointerup', handlePointerUp);

    // ResizeObserver
    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const w = entry.contentRect.width;
        const h = entry.contentRect.height;
        if (w > 10 && h > 10) {
          camera.aspect = w / h;
          camera.updateProjectionMatrix();
          renderer.setSize(w, h);
        }
      }
    });
    ro.observe(container);

    let rafId = 0;
    const animate = () => {
      rafId = requestAnimationFrame(animate);
      controls.update();
      renderer.render(scene, camera);
    };
    animate();

    return () => {
      cancelAnimationFrame(rafId);
      ro.disconnect();
      renderer.domElement.removeEventListener('pointerdown', handlePointerDown);
      renderer.domElement.removeEventListener('pointerup', handlePointerUp);
      disposeObjectTree(aircraftGroup);
      disposeObjectTree(cargoGroup);
      disposeObjectTree(cgGroup);
      controls.dispose();
      renderer.dispose();
    };
  }, []);

  // Rebuild aircraft cargo hold + translucent fuselage when aircraft changes
  useEffect(() => {
    const group = aircraftGroupRef.current;
    if (!group) return;
    disposeObjectTree(group);

    // 1. Cargo Hold Floor Deck
    const deckGeo = new THREE.BoxGeometry(holdL, 0.14, holdW);
    const deckMat = new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      roughness: 0.78,
      metalness: 0.25,
    });
    const deck = new THREE.Mesh(deckGeo, deckMat);
    deck.position.set(0, -0.07, 0);
    group.add(deck);

    // Roller conveyor rails on deck
    const railMat = new THREE.MeshStandardMaterial({ color: 0x64748b, metalness: 0.6, roughness: 0.35 });
    for (const frac of [-0.36, -0.18, 0.18, 0.36]) {
      const railGeo = new THREE.BoxGeometry(holdL - 0.15, 0.03, 0.09);
      const rail = new THREE.Mesh(railGeo, railMat);
      rail.position.set(0, 0.01, holdW * frac);
      group.add(rail);
    }

    // Centerline dashed axis
    const centerLineGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(-holdL / 2, 0.025, 0),
      new THREE.Vector3(holdL / 2, 0.025, 0),
    ]);
    const centerLineMat = new THREE.LineDashedMaterial({
      color: 0x38bdf8,
      dashSize: 0.5,
      gapSize: 0.3,
    });
    const centerLine = new THREE.Line(centerLineGeo, centerLineMat);
    centerLine.computeLineDistances();
    group.add(centerLine);

    // Meter station ticks along port side edge
    const tickMat = new THREE.LineBasicMaterial({ color: 0x475569 });
    const stepM = holdL > 30 ? 5 : holdL > 18 ? 3 : 2;
    for (let m = 0; m <= Math.floor(holdL + 0.01); m += stepM) {
      const xPos = -holdL / 2 + m;
      const tickGeo = new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(xPos, 0.02, -holdW / 2),
        new THREE.Vector3(xPos, 0.02, holdW / 2),
      ]);
      group.add(new THREE.Line(tickGeo, tickMat));
      const lbl = createTextSprite(`${m}m`, '#94a3b8');
      lbl.position.set(xPos, 0.25, holdW / 2 + 0.85);
      group.add(lbl);
    }

    // FWD / AFT Labels
    const fwdLbl = createTextSprite('전방 FWD (0m)', '#38bdf8');
    fwdLbl.scale.set(3.2, 0.78, 1);
    fwdLbl.position.set(-holdL / 2 - 1.1, holdH * 0.6, 0);
    group.add(fwdLbl);

    const aftLbl = createTextSprite('후방 AFT (램프)', '#f59e0b');
    aftLbl.scale.set(3.3, 0.78, 1);
    aftLbl.position.set(holdL / 2 + 1.1, holdH * 0.6, 0);
    group.add(aftLbl);

    // Safe CG Floor Envelope Band (emerald)
    const cgMinX = -holdL / 2 + (aircraft.cgMinPct / 100) * holdL;
    const cgMaxX = -holdL / 2 + (aircraft.cgMaxPct / 100) * holdL;
    const safeBandGeo = new THREE.PlaneGeometry(Math.max(0.2, cgMaxX - cgMinX), holdW * 0.96);
    const safeBandMat = new THREE.MeshBasicMaterial({
      color: 0x10b981,
      transparent: true,
      opacity: 0.22,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const safeBand = new THREE.Mesh(safeBandGeo, safeBandMat);
    safeBand.rotation.x = -Math.PI / 2;
    safeBand.position.set((cgMinX + cgMaxX) / 2, 0.028, 0);
    group.add(safeBand);

    // 2. Cargo Hold Wireframe Envelope
    const holdBoxGeo = new THREE.BoxGeometry(holdL, holdH, holdW);
    const holdEdgesGeo = new THREE.EdgesGeometry(holdBoxGeo);
    holdBoxGeo.dispose();
    const holdEdges = new THREE.LineSegments(
      holdEdgesGeo,
      new THREE.LineBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.7 }),
    );
    holdEdges.position.set(0, holdH / 2, 0);
    group.add(holdEdges);

    // Door Aperture Frame Highlight
    const doorW = aircraft.door.widthCm * SCALE;
    const doorH = aircraft.door.heightCm * SCALE;
    const doorMat = new THREE.MeshBasicMaterial({
      color: 0xf59e0b,
      transparent: true,
      opacity: 0.14,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const doorEdgeMat = new THREE.LineBasicMaterial({ color: 0xfbbf24 });
    if (aircraft.door.position === 'side') {
      const sideDoorGeo = new THREE.PlaneGeometry(doorW, doorH);
      const sideDoor = new THREE.Mesh(sideDoorGeo, doorMat);
      sideDoor.position.set(-holdL * 0.22, doorH / 2, holdW / 2 + 0.02);
      group.add(sideDoor);
      const edge = new THREE.LineSegments(new THREE.EdgesGeometry(sideDoorGeo), doorEdgeMat);
      edge.position.copy(sideDoor.position);
      group.add(edge);
    } else {
      const rearDoorGeo = new THREE.PlaneGeometry(doorW, doorH);
      const rearDoor = new THREE.Mesh(rearDoorGeo, doorMat);
      rearDoor.rotation.y = Math.PI / 2;
      rearDoor.position.set(holdL / 2 + 0.02, doorH / 2, 0);
      group.add(rearDoor);
      const edge = new THREE.LineSegments(new THREE.EdgesGeometry(rearDoorGeo), doorEdgeMat);
      edge.rotation.y = Math.PI / 2;
      edge.position.copy(rearDoor.position);
      group.add(edge);
    }

    // 3. Proportional Translucent Aircraft Fuselage Cutaway
    if (showFuselage) {
      const fuselageGroup = new THREE.Group();
      const shellMat = new THREE.MeshStandardMaterial({
        color: 0x94a3b8,
        transparent: true,
        opacity: 0.11,
        roughness: 0.5,
        metalness: 0.3,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const wireMat = new THREE.LineBasicMaterial({
        color: 0x94a3b8,
        transparent: true,
        opacity: 0.28,
      });

      const rad = Math.max(holdW, holdH) * 0.58;
      // Main fuselage cylinder hull
      const hullGeo = new THREE.CylinderGeometry(rad, rad, holdL * 1.02, 24, 1, true);
      hullGeo.rotateZ(Math.PI / 2);
      const hull = new THREE.Mesh(hullGeo, shellMat);
      hull.position.set(0, holdH * 0.45, 0);
      hull.scale.set(1, (holdH * 0.68) / rad, (holdW * 0.64) / rad);
      fuselageGroup.add(hull);

      // Nose cone (pointing -X)
      const noseLen = holdL * aircraft.noseLengthRatio;
      const noseGeo = new THREE.ConeGeometry(rad, noseLen, 20);
      noseGeo.rotateZ(Math.PI / 2);
      const nose = new THREE.Mesh(noseGeo, shellMat);
      nose.position.set(-holdL * 0.51 - noseLen / 2, holdH * 0.45, 0);
      nose.scale.set(1, (holdH * 0.65) / rad, (holdW * 0.62) / rad);
      fuselageGroup.add(nose);
      fuselageGroup.add(
        Object.assign(new THREE.LineSegments(new THREE.EdgesGeometry(noseGeo, 25), wireMat), {
          position: nose.position.clone(),
          scale: nose.scale.clone(),
        }),
      );

      // Cockpit dark accent band on top of nose
      const canopyGeo = new THREE.SphereGeometry(rad * 0.38, 12, 8, 0, Math.PI, 0, Math.PI * 0.5);
      const canopyMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.22 });
      const canopy = new THREE.Mesh(canopyGeo, canopyMat);
      canopy.position.set(-holdL * 0.52 - noseLen * 0.25, holdH * 0.78, 0);
      fuselageGroup.add(canopy);

      // Tail cone (pointing +X)
      const tailLen = holdL * aircraft.tailLengthRatio;
      const tailGeo = new THREE.ConeGeometry(rad, tailLen, 20);
      tailGeo.rotateZ(-Math.PI / 2);
      const tail = new THREE.Mesh(tailGeo, shellMat);
      tail.position.set(holdL * 0.51 + tailLen / 2, holdH * 0.58, 0);
      tail.scale.set(1, (holdH * 0.55) / rad, (holdW * 0.55) / rad);
      fuselageGroup.add(tail);

      // Swept wings
      const wingSpan = holdL * aircraft.wingSpanRatio;
      const wingChord = holdL * aircraft.wingChordRatio;
      const wingY = aircraft.wingStyle === 'high' ? holdH * 1.15 : -0.18;
      const wingX = -holdL / 2 + holdL * aircraft.wingOffsetRatio;

      for (const side of [-1, 1]) {
        const shape = new THREE.Shape();
        shape.moveTo(0, 0);
        shape.lineTo(wingChord * 0.55, (wingSpan / 2) * side);
        shape.lineTo(wingChord * 0.9, (wingSpan / 2) * side);
        shape.lineTo(wingChord, 0);
        shape.closePath();

        const wingGeo = new THREE.ShapeGeometry(shape);
        wingGeo.rotateX(Math.PI / 2);
        const wingMesh = new THREE.Mesh(wingGeo, shellMat);
        wingMesh.position.set(wingX - wingChord * 0.45, wingY, 0);
        fuselageGroup.add(wingMesh);

        const wingEdge = new THREE.LineSegments(new THREE.EdgesGeometry(wingGeo), wireMat);
        wingEdge.position.copy(wingMesh.position);
        fuselageGroup.add(wingEdge);
      }

      // Vertical stabilizer (tail fin)
      const finH = Math.max(holdH * 1.35, 3.8);
      const finShape = new THREE.Shape();
      finShape.moveTo(0, 0);
      finShape.lineTo(tailLen * 0.45, finH);
      finShape.lineTo(tailLen * 0.72, finH);
      finShape.lineTo(tailLen * 0.8, 0);
      finShape.closePath();
      const finGeo = new THREE.ShapeGeometry(finShape);
      const fin = new THREE.Mesh(finGeo, shellMat);
      fin.position.set(holdL * 0.5 + tailLen * 0.15, holdH * 0.8, 0);
      fuselageGroup.add(fin);
      const finEdge = new THREE.LineSegments(new THREE.EdgesGeometry(finGeo), wireMat);
      finEdge.position.copy(fin.position);
      fuselageGroup.add(finEdge);

      // T-tail horizontal stabilizer for C-17
      const hStabW = wingSpan * 0.36;
      const hStabY = aircraft.tailStyle === 't-tail' ? holdH * 0.8 + finH : holdH * 0.68;
      const hStabX = aircraft.tailStyle === 't-tail' ? holdL * 0.5 + tailLen * 0.72 : holdL * 0.5 + tailLen * 0.55;
      const hStabGeo = new THREE.BoxGeometry(tailLen * 0.34, 0.08, hStabW);
      const hStab = new THREE.Mesh(hStabGeo, shellMat);
      hStab.position.set(hStabX, hStabY, 0);
      fuselageGroup.add(hStab);
      const hStabEdge = new THREE.LineSegments(new THREE.EdgesGeometry(hStabGeo), wireMat);
      hStabEdge.position.copy(hStab.position);
      fuselageGroup.add(hStabEdge);

      // Rear loading ramp outline
      if (aircraft.door.position !== 'side') {
        const rampGeo = new THREE.PlaneGeometry(doorW, Math.max(holdH * 1.15, 2.5));
        rampGeo.rotateX(-Math.PI * 0.41);
        rampGeo.rotateY(Math.PI / 2);
        const rampMat = new THREE.MeshBasicMaterial({
          color: 0x475569,
          transparent: true,
          opacity: 0.28,
          side: THREE.DoubleSide,
        });
        const ramp = new THREE.Mesh(rampGeo, rampMat);
        ramp.position.set(holdL / 2 + 1.25, -0.22, 0);
        fuselageGroup.add(ramp);
      }

      group.add(fuselageGroup);
    }

    // Re-frame camera cleanly when aircraft hull dimensions change
    applyCameraPreset(cameraPreset);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [aircraft.id, showFuselage]);

  // Rebuild cargo unit meshes when packing result changes
  useEffect(() => {
    const group = cargoGroupRef.current;
    if (!group) return;
    disposeObjectTree(group);
    boxMeshesRef.current.clear();

    for (const unit of packResult.placedUnits) {
      const meta = CATEGORY_META[unit.category];
      const dx = unit.dx * SCALE;
      const dy = unit.dy * SCALE;
      const dz = unit.dz * SCALE;

      const geo = new THREE.BoxGeometry(dx, dy, dz);
      const sideMat = new THREE.MeshStandardMaterial({
        color: meta.color,
        roughness: 0.42,
        metalness: 0.08,
        transparent: true,
        opacity: 0.94,
      });
      const labelTex = createLabelTexture(unit, meta.topColor, meta.edgeColor);
      const topMat = new THREE.MeshStandardMaterial({
        map: labelTex,
        roughness: 0.38,
        metalness: 0.05,
        transparent: true,
        opacity: 0.96,
      });

      // BoxGeometry material order: +x, -x, +y(top), -y, +z, -z
      const mesh = new THREE.Mesh(geo, [sideMat, sideMat, topMat, sideMat, sideMat, sideMat]);
      mesh.position.set(
        -holdL / 2 + (unit.x + unit.dx / 2) * SCALE,
        (unit.y + unit.dy / 2) * SCALE,
        -holdW / 2 + (unit.z + unit.dz / 2) * SCALE,
      );
      mesh.userData = { unitId: unit.unitId, sequence: unit.sequence, baseColor: meta.color };

      // Sharp crisp wireframe edges
      const edgesGeo = new THREE.EdgesGeometry(geo);
      const edgeMat = new THREE.LineBasicMaterial({ color: meta.edgeColor });
      const edges = new THREE.LineSegments(edgesGeo, edgeMat);
      mesh.add(edges);

      group.add(mesh);
      boxMeshesRef.current.set(unit.unitId, mesh);
    }
  }, [packResult, holdL, holdW]);

  // Update cargo visibility on playback step & highlight selected box
  useEffect(() => {
    boxMeshesRef.current.forEach((mesh, unitId) => {
      const seq = mesh.userData.sequence as number;
      mesh.visible = seq <= playbackStep;
      const isSelected = unitId === selectedUnitId;
      const mats = mesh.material as THREE.MeshStandardMaterial[];
      mats.forEach((m) => {
        if (isSelected) {
          m.emissive.setHex(0x38bdf8);
          m.emissiveIntensity = 0.55;
        } else {
          m.emissive.setHex(0x000000);
          m.emissiveIntensity = 0;
        }
      });
      const edges = mesh.children[0] as THREE.LineSegments | undefined;
      if (edges && edges.material instanceof THREE.LineBasicMaterial) {
        edges.material.color.set(
          isSelected ? '#facc15' : CATEGORY_META[
            packResult.placedUnits.find((u) => u.unitId === unitId)?.category ?? 'standard'
          ].edgeColor,
        );
      }
    });
  }, [playbackStep, selectedUnitId, packResult.placedUnits]);

  // Update live 3D CG plumb-bob indicator
  useEffect(() => {
    const cgGroup = cgGroupRef.current;
    if (!cgGroup) return;
    disposeObjectTree(cgGroup);

    const visibleUnits = packResult.placedUnits.filter((u) => u.sequence <= playbackStep);
    if (visibleUnits.length === 0) return;

    let sumW = 0;
    let sumWX = 0;
    let sumWY = 0;
    let sumWZ = 0;
    for (const u of visibleUnits) {
      sumW += u.weightKg;
      sumWX += u.weightKg * (u.x + u.dx / 2);
      sumWY += u.weightKg * (u.y + u.dy / 2);
      sumWZ += u.weightKg * (u.z + u.dz / 2);
    }
    if (sumW <= 0) return;

    const cgX = sumWX / sumW;
    const cgY = sumWY / sumW;
    const cgZ = sumWZ / sumW;
    const pct = (cgX / aircraft.hold.lengthCm) * 100;
    const latOffset = Math.abs(cgZ - aircraft.hold.widthCm / 2);
    const inTrim =
      pct >= aircraft.cgMinPct &&
      pct <= aircraft.cgMaxPct &&
      latOffset <= packResult.cgLateralLimitCm + 0.05;

    const markerColor = inTrim ? 0x10b981 : 0xef4444;
    const wx = -holdL / 2 + cgX * SCALE;
    const wy = cgY * SCALE;
    const wz = -holdW / 2 + cgZ * SCALE;

    // CG Sphere
    const sphere = new THREE.Mesh(
      new THREE.SphereGeometry(0.28, 20, 20),
      new THREE.MeshBasicMaterial({ color: markerColor, depthTest: false, transparent: true, opacity: 0.95 }),
    );
    sphere.renderOrder = 20;
    sphere.position.set(wx, wy, wz);
    cgGroup.add(sphere);

    // Plumb line down to deck & up to ceiling label
    const plumbGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(wx, 0.03, wz),
      new THREE.Vector3(wx, holdH + 0.9, wz),
    ]);
    cgGroup.add(
      new THREE.Line(
        plumbGeo,
        new THREE.LineBasicMaterial({ color: markerColor, transparent: true, opacity: 0.9 }),
      ),
    );

    // Floor ring
    const ringGeo = new THREE.RingGeometry(0.28, 0.44, 32);
    ringGeo.rotateX(-Math.PI / 2);
    const ring = new THREE.Mesh(
      ringGeo,
      new THREE.MeshBasicMaterial({ color: markerColor, side: THREE.DoubleSide }),
    );
    ring.position.set(wx, 0.04, wz);
    cgGroup.add(ring);

    const cgSprite = createTextSprite(
      `CG ${pct.toFixed(1)}% ${inTrim ? '정상' : '이탈'}`,
      inTrim ? '#34d399' : '#f87171',
    );
    cgSprite.scale.set(3.1, 0.72, 1);
    cgSprite.position.set(wx, holdH + 1.25, wz);
    cgGroup.add(cgSprite);
  }, [playbackStep, packResult, aircraft, holdL, holdW, holdH]);

  const selectedUnit = packResult.placedUnits.find((u) => u.unitId === selectedUnitId) ?? null;

  return (
    <div className="viewport-panel">
      <div className="viewport-toolbar">
        <div className="cam-group">
          <button
            id="btn-cam-iso"
            type="button"
            className={`vp-btn ${cameraPreset === 'iso' ? 'active' : ''}`}
            onClick={() => applyCameraPreset('iso')}
          >
            <Camera size={13} /> 3D 등각
          </button>
          <button
            id="btn-cam-side"
            type="button"
            className={`vp-btn ${cameraPreset === 'side' ? 'active' : ''}`}
            onClick={() => applyCameraPreset('side')}
          >
            측면 (종방향 CG)
          </button>
          <button
            id="btn-cam-top"
            type="button"
            className={`vp-btn ${cameraPreset === 'top' ? 'active' : ''}`}
            onClick={() => applyCameraPreset('top')}
          >
            상단 (횡방향 CG)
          </button>
          <button
            id="btn-cam-rear"
            type="button"
            className={`vp-btn ${cameraPreset === 'rear' ? 'active' : ''}`}
            onClick={() => applyCameraPreset('rear')}
          >
            후방 도어
          </button>
        </div>

        <button
          id="btn-toggle-fuselage"
          type="button"
          className={`vp-btn ${showFuselage ? 'active' : ''}`}
          onClick={() => setShowFuselage((v) => !v)}
        >
          {showFuselage ? <Eye size={13} /> : <EyeOff size={13} />}
          기체 외형 투시
        </button>
      </div>

      <div className="canvas-stage">
        <div ref={mountRef} className="canvas-mount" aria-label="3D 화물실 적재 시뮬레이션 뷰포트" />

        <div className="canvas-legend">
          {Object.entries(CATEGORY_META).map(([key, meta]) => (
            <span key={key} className="legend-dot">
              <span className="legend-swatch" style={{ background: meta.color }} />
              {meta.shortLabel}
            </span>
          ))}
          <span className="legend-dot">
            <span className="legend-swatch" style={{ background: '#10b981', opacity: 0.7 }} />
            CG 안전구간
          </span>
        </div>

        <div className="viewport-hint">드래그: 회전 · 휠: 확대/축소 · 화물 클릭: 상세 좌표</div>

        {selectedUnit && (
          <div className="selection-hud" role="region" aria-label="선택된 화물 상세 정보">
            <div className="selection-hud-head">
              <div>
                <div style={{ fontWeight: 700, fontSize: 13 }}>
                  #{selectedUnit.sequence} · {selectedUnit.code}
                </div>
                <div style={{ fontSize: 11.5, color: '#94a3b8' }}>{selectedUnit.name}</div>
              </div>
              <button
                id="btn-close-hud"
                type="button"
                className="vp-btn"
                style={{ padding: 4 }}
                onClick={() => onSelectUnit(null)}
                aria-label="선택 닫기"
              >
                <X size={13} />
              </button>
            </div>
            <div className="selection-hud-grid">
              <span>배치 좌표 (X·Y·Z)</span>
              <strong>
                {selectedUnit.x} · {selectedUnit.y} · {selectedUnit.z} cm
              </strong>
              <span>적재 치수 (L·H·W)</span>
              <strong>
                {selectedUnit.dx}×{selectedUnit.dy}×{selectedUnit.dz} cm{' '}
                {selectedUnit.rotated ? '(90°회전)' : ''}
              </strong>
              <span>중량</span>
              <strong>{selectedUnit.weightKg.toLocaleString()} kg</strong>
              <span>하부 지지율</span>
              <strong>{Math.round(selectedUnit.supportRatio * 100)}%</strong>
              <span>취급 속성</span>
              <strong>{CATEGORY_META[selectedUnit.category].shortLabel}</strong>
            </div>
          </div>
        )}
      </div>

      <div className="playback-bar">
        <div style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
          <button
            id="btn-seq-reset"
            type="button"
            className="vp-btn"
            style={{ padding: '4px 7px' }}
            onClick={() => {
              setIsPlaying(false);
              setPlaybackStep(0);
            }}
            title="처음으로"
          >
            <SkipBack size={13} />
          </button>
          <button
            id="btn-seq-play"
            type="button"
            className="vp-btn active"
            style={{ padding: '4px 10px' }}
            disabled={packResult.placedCount === 0}
            onClick={() => {
              if (!isPlaying && playbackStep >= packResult.placedCount) {
                setPlaybackStep(0);
              }
              setIsPlaying((p) => !p);
            }}
          >
            {isPlaying ? <Pause size={13} /> : <Play size={13} />}
            {isPlaying ? '일시정지' : '적재 순서 재생'}
          </button>
          <button
            id="btn-seq-end"
            type="button"
            className="vp-btn"
            style={{ padding: '4px 7px' }}
            onClick={() => {
              setIsPlaying(false);
              setPlaybackStep(packResult.placedCount);
            }}
            title="전체 표시"
          >
            <SkipForward size={13} />
          </button>
          <button
            id="btn-cam-reset"
            type="button"
            className="vp-btn"
            style={{ padding: '4px 7px' }}
            onClick={() => applyCameraPreset('iso')}
            title="카메라 초기화"
          >
            <RotateCcw size={13} />
          </button>
        </div>

        <input
          id="input-playback-slider"
          type="range"
          min={0}
          max={Math.max(0, packResult.placedCount)}
          value={Math.min(playbackStep, packResult.placedCount)}
          onChange={(e) => {
            setIsPlaying(false);
            setPlaybackStep(Number(e.target.value));
          }}
          className="playback-slider"
          aria-label="적재 순서 시뮬레이션 단계"
        />

        <span className="playback-counter">
          {Math.min(playbackStep, packResult.placedCount)} / {packResult.placedCount} 적재
        </span>
      </div>
    </div>
  );
};
