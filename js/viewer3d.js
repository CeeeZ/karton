/**
 * KartonStudio - Interactive Three.js 3D Folding Carton Studio
 * True hierarchical hinge kinematics matching the exact 2D dieline geometry
 * (including angular straight/trapezoidal tuck flaps with zero semicircles).
 */

import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

const SCALE = 0.01; // 100 mm = 1.0 Three.js unit

const MATERIAL_PRESETS = {
  white: { outer: '#ffffff', inner: '#edf1f6', edge: '#d5dde7', roughness: 0.62, metalness: 0.01 },
  kraft: { outer: '#cca477', inner: '#b88e5f', edge: '#966f45', roughness: 0.86, metalness: 0.0 },
  black: { outer: '#252b34', inner: '#363e4a', edge: '#191d24', roughness: 0.62, metalness: 0.06 },
};

function smoothstep(edge0, edge1, x) {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

export class Box3DViewer {
  constructor(container, onProgressChange) {
    this.container = container;
    this.onProgressChange = onProgressChange;

    this.foldProgress = 0.68; // Start semi-folded so users immediately grasp the 3D carton!
    this.isPlaying = false;
    this.direction = 1; // 1 = folding closed, -1 = unfolding flat
    this.loop = true;
    this.speed = 0.32; // full cycles per second (~3.1s per fold)
    this.hinges = null;
    this.geometryData = null;
    this.config = null;
    this.lastTime = performance.now();
    this.disposed = false;

    this.initScene();
    this.animate();
  }

  initScene() {
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#eef1f6');

    const w = Math.max(200, this.container.clientWidth);
    const h = Math.max(200, this.container.clientHeight);

    this.camera = new THREE.PerspectiveCamera(38, w / h, 0.05, 80);
    this.camera.position.set(2.3, 1.9, 3.1);

    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(w, h);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.container.appendChild(this.renderer.domElement);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.07;
    this.controls.minDistance = 0.7;
    this.controls.maxDistance = 14;
    this.controls.maxPolarAngle = Math.PI * 0.49;
    this.controls.target.set(0, 0.55, 0);

    // Studio 3-point lighting
    const hemi = new THREE.HemisphereLight('#ffffff', '#d8e0ec', 1.15);
    this.scene.add(hemi);

    const keyLight = new THREE.DirectionalLight('#ffffff', 1.35);
    keyLight.position.set(3.5, 5.5, 4.2);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.camera.near = 0.5;
    keyLight.shadow.camera.far = 18;
    const d = 3.2;
    keyLight.shadow.camera.left = -d;
    keyLight.shadow.camera.right = d;
    keyLight.shadow.camera.top = d;
    keyLight.shadow.camera.bottom = -d;
    keyLight.shadow.bias = -0.0005;
    this.scene.add(keyLight);

    const fillLight = new THREE.DirectionalLight('#e8f1ff', 0.7);
    fillLight.position.set(-4.0, 2.8, 2.2);
    this.scene.add(fillLight);

    const rimLight = new THREE.DirectionalLight('#ffffff', 0.5);
    rimLight.position.set(0, 3.2, -5.0);
    this.scene.add(rimLight);

    // Studio floor + subtle technical grid
    const floorGeo = new THREE.PlaneGeometry(30, 30);
    const floorMat = new THREE.ShadowMaterial({ opacity: 0.14 });
    const floor = new THREE.Mesh(floorGeo, floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = 0;
    floor.receiveShadow = true;
    this.scene.add(floor);

    this.gridHelper = new THREE.GridHelper(10, 40, '#cbd5e1', '#dfe5ee');
    this.gridHelper.position.y = 0.001;
    this.scene.add(this.gridHelper);

    // Root container for carton assembly
    this.poseGroup = new THREE.Group();
    this.scene.add(this.poseGroup);

    // Resize observer
    this.resizeObserver = new ResizeObserver(() => this.handleResize());
    this.resizeObserver.observe(this.container);
  }

  handleResize() {
    if (this.disposed) return;
    const w = this.container.clientWidth;
    const h = this.container.clientHeight;
    if (w < 10 || h < 10) return;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  }

  /**
   * Creates a double-sided extruded cardboard panel from a 2D array of [x, y] mm points
   * (with local +Z facing outward, -Z facing inward) plus optional cut/crease line overlays.
   */
  createPanelMesh(ptsMm, materials, thicknessMm, config, cutEdges = [], creaseEdges = []) {
    const group = new THREE.Group();
    const shape = new THREE.Shape();
    ptsMm.forEach(([x, y], i) => {
      if (i === 0) shape.moveTo(x * SCALE, y * SCALE);
      else shape.lineTo(x * SCALE, y * SCALE);
    });
    shape.closePath();

    const depth = Math.max(0.004, thicknessMm * SCALE);
    const geo = new THREE.ExtrudeGeometry(shape, {
      depth,
      bevelEnabled: false,
      curveSegments: 1,
    });
    // Center thickness around z = 0 so z = +depth/2 is outer face, z = -depth/2 is inner face
    geo.translate(0, 0, -depth / 2);

    // ExtrudeGeometry groups: group 0 = front/back caps, group 1 = side edges
    const mesh = new THREE.Mesh(geo, [materials.outer, materials.edge]);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);

    // Subtle inner face tint plane (offset slightly on -Z side) so inside cardboard differs realistically
    const innerGeo = new THREE.ShapeGeometry(shape);
    innerGeo.rotateY(Math.PI); // Flip normal to -Z
    // Mirror X back since rotateY(PI) flipped X
    const pos = innerGeo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      pos.setX(i, -pos.getX(i));
    }
    // Reverse triangle winding so normal still points -Z
    const idx = innerGeo.getIndex();
    if (idx) {
      for (let i = 0; i < idx.count; i += 3) {
        const b = idx.getX(i + 1);
        const c = idx.getX(i + 2);
        idx.setX(i + 1, c);
        idx.setX(i + 2, b);
      }
      idx.needsUpdate = true;
    }
    innerGeo.computeVertexNormals();
    const innerMesh = new THREE.Mesh(innerGeo, materials.inner);
    innerMesh.position.z = -depth / 2 - 0.0005;
    group.add(innerMesh);

    if (config.showLinesOn3D) {
      const zOut = depth / 2 + 0.0012;
      const zIn = -depth / 2 - 0.0012;

      if (config.showCut && cutEdges.length > 0) {
        const lineMat = new THREE.LineBasicMaterial({ color: config.cutColor });
        for (const poly of cutEdges) {
          const verts = poly.map(([x, y]) => new THREE.Vector3(x * SCALE, y * SCALE, zOut));
          const g1 = new THREE.BufferGeometry().setFromPoints(verts);
          group.add(new THREE.Line(g1, lineMat));
          const vertsIn = poly.map(([x, y]) => new THREE.Vector3(x * SCALE, y * SCALE, zIn));
          const g2 = new THREE.BufferGeometry().setFromPoints(vertsIn);
          group.add(new THREE.Line(g2, lineMat));
        }
      }

      if (config.showCrease && creaseEdges.length > 0) {
        const dashMat = new THREE.LineDashedMaterial({
          color: config.creaseColor,
          dashSize: Math.max(0.015, (Number(config.creaseDash) || 2.5) * SCALE),
          gapSize: Math.max(0.01, (Number(config.creaseGap) || 1.8) * SCALE),
        });
        for (const [p1, p2] of creaseEdges) {
          for (const zVal of [zOut, zIn]) {
            const gLine = new THREE.BufferGeometry().setFromPoints([
              new THREE.Vector3(p1[0] * SCALE, p1[1] * SCALE, zVal),
              new THREE.Vector3(p2[0] * SCALE, p2[1] * SCALE, zVal),
            ]);
            const line = new THREE.Line(gLine, dashMat);
            line.computeLineDistances();
            group.add(line);
          }
        }
      }
    }

    return group;
  }

  rebuild(geometry, config) {
    this.geometryData = geometry;
    this.config = config;

    // Clean up previous meshes
    while (this.poseGroup.children.length > 0) {
      const child = this.poseGroup.children[0];
      child.traverse((obj) => {
        if (obj.geometry) obj.geometry.dispose();
        if (obj.material) {
          if (Array.isArray(obj.material)) obj.material.forEach((m) => m.dispose());
          else obj.material.dispose();
        }
      });
      this.poseGroup.remove(child);
    }

    const { W, D, H, glueWidth, tuckLength, tuckBevel, dustLength, thickness, closureStyle } = geometry.params;
    const { glueChamfer, innerGap, innerReliefY, shoulder, outerTaper } = geometry.coords;

    // Select materials
    let matSpec = MATERIAL_PRESETS[config.materialPreset] || MATERIAL_PRESETS.white;
    if (config.materialPreset === 'custom') {
      const base = new THREE.Color(config.customBoxColor || '#2563eb');
      const inner = base.clone().lerp(new THREE.Color('#f1f5f9'), 0.72);
      const edge = base.clone().multiplyScalar(0.8);
      matSpec = { outer: base, inner, edge, roughness: 0.74, metalness: 0.04 };
    }

    const materials = {
      outer: new THREE.MeshStandardMaterial({
        color: matSpec.outer,
        roughness: matSpec.roughness,
        metalness: matSpec.metalness,
      }),
      inner: new THREE.MeshStandardMaterial({
        color: matSpec.inner,
        roughness: Math.min(0.95, matSpec.roughness + 0.12),
        metalness: 0.0,
      }),
      edge: new THREE.MeshStandardMaterial({
        color: matSpec.edge,
        roughness: 0.9,
        metalness: 0.0,
      }),
    };

    const rectPts = (x1, y1, x2, y2) => [
      [x1, y1],
      [x2, y1],
      [x2, y2],
      [x1, y2],
    ];

    // Root: Front panel occupies local [0..W] x [0..H]
    const frontGroup = new THREE.Group();
    const frontCreases = [
      [[0, 0], [0, H]],
      [[W, 0], [W, H]],
      [[0, H], [W, H]],
    ];
    if (closureStyle === 'straight') frontCreases.push([[0, 0], [W, 0]]);
    const frontCuts = closureStyle === 'reverse' ? [[[0, 0], [W, 0]]] : [];
    frontGroup.add(this.createPanelMesh(rectPts(0, 0, W, H), materials, thickness, config, frontCuts, frontCreases));

    // --- LEFT SIDE PANEL (hinged at Front x = 0, extends [-D..0]) ---
    const leftPivot = new THREE.Group();
    leftPivot.position.set(0, 0, 0);
    leftPivot.add(
      this.createPanelMesh(
        rectPts(-D, 0, 0, H),
        materials,
        thickness,
        config,
        [[[-D, 0], [-D, H]]],
        [[[-D, H], [0, H]], [[-D, 0], [0, 0]]]
      )
    );
    frontGroup.add(leftPivot);

    // Top-Left Dust Flap (hinged at Left y = H, extends +Y)
    const topLeftDustPivot = new THREE.Group();
    topLeftDustPivot.position.set(0, H * SCALE, 0);
    const tldPts = [
      [-D, 0],
      [-D, shoulder],
      [-D + outerTaper, dustLength],
      [-innerGap, dustLength],
      [-innerGap, innerReliefY],
      [0, 0],
    ];
    topLeftDustPivot.add(this.createPanelMesh(tldPts, materials, thickness, config, [tldPts], []));
    leftPivot.add(topLeftDustPivot);

    // Bottom-Left Dust Flap (hinged at Left y = 0, extends -Y)
    const botLeftDustPivot = new THREE.Group();
    botLeftDustPivot.position.set(0, 0, 0);
    const bldPts =
      closureStyle === 'reverse'
        ? [
            [-D, 0],
            [-D, -dustLength],
            [-outerTaper, -dustLength],
            [0, -shoulder],
            [0, 0],
          ]
        : [
            [-D, 0],
            [-D, -shoulder],
            [-D + outerTaper, -dustLength],
            [-innerGap, -dustLength],
            [-innerGap, -innerReliefY],
            [0, 0],
          ];
    botLeftDustPivot.add(this.createPanelMesh(bldPts, materials, thickness, config, [bldPts], []));
    leftPivot.add(botLeftDustPivot);

    // --- RIGHT SIDE PANEL (hinged at Front x = W, extends [0..D]) ---
    const rightPivot = new THREE.Group();
    rightPivot.position.set(W * SCALE, 0, 0);
    rightPivot.add(
      this.createPanelMesh(
        rectPts(0, 0, D, H),
        materials,
        thickness,
        config,
        [],
        [[[D, 0], [D, H]], [[0, H], [D, H]], [[0, 0], [D, 0]]]
      )
    );
    frontGroup.add(rightPivot);

    // Top-Right Dust Flap (hinged at Right y = H, extends +Y)
    const topRightDustPivot = new THREE.Group();
    topRightDustPivot.position.set(0, H * SCALE, 0);
    const trdPts = [
      [0, 0],
      [innerGap, innerReliefY],
      [innerGap, dustLength],
      [D - outerTaper, dustLength],
      [D, shoulder],
      [D, 0],
    ];
    topRightDustPivot.add(this.createPanelMesh(trdPts, materials, thickness, config, [trdPts], []));
    rightPivot.add(topRightDustPivot);

    // Bottom-Right Dust Flap (hinged at Right y = 0, extends -Y)
    const botRightDustPivot = new THREE.Group();
    botRightDustPivot.position.set(0, 0, 0);
    const brdPts =
      closureStyle === 'reverse'
        ? [
            [0, 0],
            [0, -shoulder],
            [outerTaper, -dustLength],
            [D - innerGap, -dustLength],
            [D - innerGap, -innerReliefY],
            [D, 0],
          ]
        : [
            [0, 0],
            [innerGap, -innerReliefY],
            [innerGap, -dustLength],
            [D - outerTaper, -dustLength],
            [D, -shoulder],
            [D, 0],
          ];
    botRightDustPivot.add(this.createPanelMesh(brdPts, materials, thickness, config, [brdPts], []));
    rightPivot.add(botRightDustPivot);

    // --- BACK PANEL (hinged at Right x = D, extends [0..W]) ---
    const backPivot = new THREE.Group();
    backPivot.position.set(D * SCALE, 0, 0);
    const backCreases = [[[W, 0], [W, H]]];
    const backCuts = [[[0, H], [W, H]]];
    if (closureStyle === 'reverse') backCreases.push([[0, 0], [W, 0]]);
    else backCuts.push([[0, 0], [W, 0]]);
    backPivot.add(this.createPanelMesh(rectPts(0, 0, W, H), materials, thickness, config, backCuts, backCreases));
    rightPivot.add(backPivot);

    // --- GLUE FLAP (hinged at Back x = W, extends [0..glueWidth]) ---
    const gluePivot = new THREE.Group();
    gluePivot.position.set(W * SCALE, 0, 0);
    const gluePts = [
      [0, 0],
      [glueWidth, glueChamfer],
      [glueWidth, H - glueChamfer],
      [0, H],
    ];
    gluePivot.add(
      this.createPanelMesh(
        gluePts,
        materials,
        thickness,
        config,
        [[[0, 0], [glueWidth, glueChamfer], [glueWidth, H - glueChamfer], [0, H]]],
        []
      )
    );
    backPivot.add(gluePivot);

    // --- TOP LID + ANGULAR TUCK FLAP (hinged at Front y = H) ---
    const topLidPivot = new THREE.Group();
    topLidPivot.position.set(0, H * SCALE, 0);
    topLidPivot.add(
      this.createPanelMesh(
        rectPts(0, 0, W, D),
        materials,
        thickness,
        config,
        [[[0, 0], [0, D]], [[W, 0], [W, D]]],
        [[[0, D], [W, D]]]
      )
    );
    frontGroup.add(topLidPivot);

    const topTuckPivot = new THREE.Group();
    topTuckPivot.position.set(0, D * SCALE, 0);
    const topTuckPts = [
      [0, 0],
      [tuckBevel, tuckLength],
      [W - tuckBevel, tuckLength],
      [W, 0],
    ];
    topTuckPivot.add(
      this.createPanelMesh(
        topTuckPts,
        materials,
        thickness,
        config,
        [[[0, 0], [tuckBevel, tuckLength], [W - tuckBevel, tuckLength], [W, 0]]],
        []
      )
    );
    topLidPivot.add(topTuckPivot);

    // --- BOTTOM LID + ANGULAR TUCK FLAP (on Back for Reverse Tuck, on Front for Straight Tuck) ---
    const botLidPivot = new THREE.Group();
    botLidPivot.position.set(0, 0, 0);
    botLidPivot.add(
      this.createPanelMesh(
        rectPts(0, -D, W, 0),
        materials,
        thickness,
        config,
        [[[0, 0], [0, -D]], [[W, 0], [W, -D]]],
        [[[0, -D], [W, -D]]]
      )
    );
    if (closureStyle === 'reverse') {
      backPivot.add(botLidPivot);
    } else {
      frontGroup.add(botLidPivot);
    }

    const botTuckPivot = new THREE.Group();
    botTuckPivot.position.set(0, -D * SCALE, 0);
    const botTuckPts = [
      [0, 0],
      [tuckBevel, -tuckLength],
      [W - tuckBevel, -tuckLength],
      [W, 0],
    ];
    botTuckPivot.add(
      this.createPanelMesh(
        botTuckPts,
        materials,
        thickness,
        config,
        [[[0, 0], [tuckBevel, -tuckLength], [W - tuckBevel, -tuckLength], [W, 0]]],
        []
      )
    );
    botLidPivot.add(botTuckPivot);

    this.poseGroup.add(frontGroup);

    this.hinges = {
      frontGroup,
      leftPivot,
      rightPivot,
      backPivot,
      gluePivot,
      topLeftDustPivot,
      topRightDustPivot,
      botLeftDustPivot,
      botRightDustPivot,
      topLidPivot,
      topTuckPivot,
      botLidPivot,
      botTuckPivot,
    };

    this.applyFold(this.foldProgress);
  }

  /**
   * Staged realistic folding choreography (zero panel collisions):
   * 0.00 -> 0.36 : Glue flap & main vertical body walls fold into tube
   * 0.34 -> 0.56 : Top & bottom side dust flaps fold fully inward FIRST
   * 0.56 -> 0.78 : Angular tuck-in flaps pre-bend inward for clean insertion
   * 0.60 -> 0.98 : Top & bottom main lids close over dust flaps, tucking flaps inside
   */
  applyFold(progress) {
    this.foldProgress = Math.max(0, Math.min(1, progress));
    if (!this.hinges || !this.geometryData) return;

    const p = this.foldProgress;
    const { W, D, H, glueWidth, thickness } = this.geometryData.params;
    const h = this.hinges;

    const halfPi = Math.PI / 2;

    // Stage 1: Glue flap & vertical walls form the closed rectangular tube
    const sGlue = smoothstep(0.0, 0.20, p);
    const sWalls = smoothstep(0.04, 0.34, p);
    const wallClearance = Math.max(0.008, thickness * 2.0 * SCALE);
    h.gluePivot.rotation.y = sGlue * halfPi;
    h.gluePivot.position.x = W * SCALE - sGlue * wallClearance;
    h.leftPivot.rotation.y = -sWalls * halfPi;
    h.rightPivot.rotation.y = sWalls * halfPi;
    h.backPivot.rotation.y = sWalls * halfPi;

    // Stage 2: Side dust flaps fold fully inward (0.34 -> 0.54) BEFORE main lids start closing
    const sDust = smoothstep(0.34, 0.54, p);
    const dustInset = sDust * wallClearance;
    h.topLeftDustPivot.rotation.x = -sDust * halfPi;
    h.topRightDustPivot.rotation.x = -sDust * halfPi;
    h.topLeftDustPivot.position.y = H * SCALE - dustInset;
    h.topRightDustPivot.position.y = H * SCALE - dustInset;

    h.botLeftDustPivot.rotation.x = sDust * halfPi;
    h.botRightDustPivot.rotation.x = sDust * halfPi;
    h.botLeftDustPivot.position.y = dustInset;
    h.botRightDustPivot.position.y = dustInset;

    // Stage 3 & 4: Main lids close over dust flaps while tuck flaps pre-bend & flex cleanly inside rim
    const sTuck = smoothstep(0.52, 0.72, p);
    const sLid = smoothstep(0.58, 0.98, p);
    const tuckFlex = Math.sin(sLid * Math.PI) * 0.42; // Realistic flex past 90 deg while clearing wall rim
    const tuckAngle = sTuck * halfPi + tuckFlex;
    const tuckInset = sTuck * wallClearance;

    h.topLidPivot.rotation.x = -sLid * halfPi;
    h.botLidPivot.rotation.x = sLid * halfPi;

    h.topTuckPivot.rotation.x = -tuckAngle;
    h.topTuckPivot.position.y = D * SCALE - tuckInset;
    h.botTuckPivot.rotation.x = tuckAngle;
    h.botTuckPivot.position.y = -D * SCALE + tuckInset;

    // Smooth pose transition: flat on drafting table while tube forms -> rises upright as lids close
    const sStand = smoothstep(0.34, 0.78, p);

    // Center of flat dieline in frontGroup local coords:
    const flatCenterX = (W + (W + glueWidth) / 2) * 0.5 * SCALE;
    const flatCenterY = (H / 2) * SCALE;

    // Center of folded box in frontGroup local coords:
    const boxCenterX = (W / 2) * SCALE;
    const boxCenterY = 0; // bottom rests at y=0
    const boxCenterZ = -(D / 2) * SCALE;

    const cx = THREE.MathUtils.lerp(flatCenterX, boxCenterX, sStand);
    const cy = THREE.MathUtils.lerp(flatCenterY, boxCenterY, sStand);
    const cz = THREE.MathUtils.lerp(0, boxCenterZ, sStand);

    h.frontGroup.position.set(-cx, -cy, -cz);

    // Rotate from lying flat on table (+PI/2 around X, inside facing up so flaps fold UPWARD)
    // to standing upright (0)
    this.poseGroup.rotation.x = THREE.MathUtils.lerp(Math.PI / 2, 0, sStand);
    this.poseGroup.position.set(0, 0, 0);
    this.poseGroup.updateMatrixWorld(true);

    // Rest lowest vertex cleanly on the studio floor (y = 0) at every animation frame
    const bbox = new THREE.Box3().setFromObject(this.poseGroup);
    if (isFinite(bbox.min.y)) {
      this.poseGroup.position.y = -bbox.min.y + 0.004;
      const center = new THREE.Vector3();
      bbox.getCenter(center);
      this.controls.target.y = center.y + this.poseGroup.position.y;
    }
  }

  setProgress(val) {
    this.applyFold(val);
  }

  play(targetDir = null) {
    if (targetDir !== null) this.direction = targetDir;
    else if (this.foldProgress >= 0.99) this.direction = -1;
    else if (this.foldProgress <= 0.01) this.direction = 1;
    this.isPlaying = true;
    this.lastTime = performance.now();
  }

  pause() {
    this.isPlaying = false;
  }

  togglePlay() {
    if (this.isPlaying) this.pause();
    else this.play();
    return this.isPlaying;
  }

  setCameraPreset(preset) {
    const H = this.geometryData ? this.geometryData.params.H * SCALE : 1.15;
    const W = this.geometryData ? this.geometryData.params.W * SCALE : 0.65;
    const D = this.geometryData ? this.geometryData.params.D * SCALE : 0.35;
    const span = Math.max(W, D, H, 1.0);

    if (preset === 'iso') {
      this.camera.position.set(span * 1.9, span * 1.45, span * 2.15);
    } else if (preset === 'front') {
      this.camera.position.set(0, H * 0.55, span * 2.4);
    } else if (preset === 'top') {
      this.camera.position.set(0.01, span * 2.9, 0.25);
    }
    this.controls.update();
  }

  animate() {
    if (this.disposed) return;
    requestAnimationFrame(() => this.animate());

    const now = performance.now();
    const dt = Math.min(0.05, (now - this.lastTime) / 1000);
    this.lastTime = now;

    if (this.isPlaying) {
      let next = this.foldProgress + this.direction * this.speed * dt;
      if (next >= 1) {
        next = 1;
        if (this.loop) {
          this.direction = -1;
        } else {
          this.isPlaying = false;
        }
      } else if (next <= 0) {
        next = 0;
        if (this.loop) {
          this.direction = 1;
        } else {
          this.isPlaying = false;
        }
      }
      this.applyFold(next);
      if (this.onProgressChange) {
        this.onProgressChange(this.foldProgress, this.isPlaying);
      }
    }

    this.controls.update();
    this.renderer.render(this.scene, this.camera);
  }
}
