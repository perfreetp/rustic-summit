// three.js 场景渲染器：地形起伏 + 等高线 + 手刷覆盖层 + InstancedMesh 植被 + 笔刷
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { HeightField } from '../lib/terrain';
import { ScatterEngine } from '../lib/scatter';
import type { Species } from '../lib/types';

const BAND_COLORS = [
  new THREE.Color('#3f6f4e'), // 谷底 深绿
  new THREE.Color('#5c8a52'), // 坡脚
  new THREE.Color('#8a9a5b'), // 坡腰 黄绿
  new THREE.Color('#a08a58'), // 坡肩 褐黄
  new THREE.Color('#8d7a5e'), // 坡顶 褐
];

/** 按冠形构建单位树几何体（高度约 1 单位，实例按树高整体缩放）。
 *  带顶点色：树干褐色、树冠白色 —— 材质开启 vertexColors 后，
 *  实例颜色只会乘到树冠（白×实例色），树干保持褐色。 */
function buildUnitTree(form: 'conifer' | 'broadleaf'): THREE.BufferGeometry {
  const geoms: THREE.BufferGeometry[] = [];
  const trunkColor = new THREE.Color('#6b4a2f');
  const crownColor = new THREE.Color('#ffffff');

  const paint = (geo: THREE.BufferGeometry, c: THREE.Color) => {
    const count = geo.attributes.position.count;
    const arr = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      arr[i * 3] = c.r;
      arr[i * 3 + 1] = c.g;
      arr[i * 3 + 2] = c.b;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  };

  const trunk = new THREE.CylinderGeometry(0.035, 0.05, 0.28, 6);
  trunk.translate(0, 0.14, 0);
  paint(trunk, trunkColor);
  geoms.push(trunk);

  if (form === 'conifer') {
    for (let i = 0; i < 3; i++) {
      const baseY = 0.22 + i * 0.22;
      const r = 0.34 - i * 0.08;
      const cone = new THREE.ConeGeometry(r, 0.42, 7);
      cone.translate(0, baseY + 0.21, 0);
      paint(cone, crownColor);
      geoms.push(cone);
    }
  } else {
    const crown = new THREE.IcosahedronGeometry(0.36, 1);
    crown.scale(1, 0.95, 1);
    crown.translate(0, 0.62, 0);
    paint(crown, crownColor);
    geoms.push(crown);
    const crown2 = new THREE.IcosahedronGeometry(0.26, 1);
    crown2.translate(0.16, 0.5, 0.08);
    paint(crown2, crownColor);
    geoms.push(crown2);
  }
  const merged = mergeGeometries(geoms, false)!;
  geoms.forEach((g) => g.dispose());
  return merged;
}

export class ThreeView {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene: THREE.Scene;
  readonly camera: THREE.PerspectiveCamera;
  private controls: OrbitControls;
  private raycaster = new THREE.Raycaster();
  private terrainMesh: THREE.Mesh | null = null;
  private contourLines: THREE.LineSegments | null = null;
  private overlayMesh: THREE.Mesh | null = null;
  private treeMesh: THREE.InstancedMesh | null = null;
  private unitGeoms = new Map<'conifer' | 'broadleaf', THREE.BufferGeometry>();
  private brushRing: THREE.Mesh;
  private engine: ScatterEngine | null = null;
  private container: HTMLElement;
  private resizeObserver: ResizeObserver;
  private raf = 0;
  private painting = false;
  private lastPaint = { x: -9999, z: -9999 };
  private brushSettings: { radius: number; strength: number; mode: 'dense' | 'sparse' | 'erase' } = {
    radius: 24,
    strength: 0.6,
    mode: 'dense',
  };
  onPainted: ((cells: Set<number>) => void) | null = null;
  onHover: (info: string) => void = () => {};

  constructor(container: HTMLElement) {
    this.container = container;
    this.renderer = new THREE.WebGLRenderer({ antialias: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(container.clientWidth, container.clientHeight);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#1a2430');
    this.scene.fog = new THREE.Fog('#1a2430', 380, 900);

    this.camera = new THREE.PerspectiveCamera(
      55,
      container.clientWidth / container.clientHeight,
      0.5,
      2000,
    );
    this.camera.position.set(150, 150, 210);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.maxPolarAngle = Math.PI * 0.49;

    const hemi = new THREE.HemisphereLight('#bcd3e8', '#3a3326', 1.1);
    this.scene.add(hemi);
    const sun = new THREE.DirectionalLight('#fff2d8', 1.6);
    sun.position.set(180, 260, 120);
    this.scene.add(sun);

    this.unitGeoms.set('conifer', buildUnitTree('conifer'));
    this.unitGeoms.set('broadleaf', buildUnitTree('broadleaf'));

    this.brushRing = new THREE.Mesh(
      new THREE.RingGeometry(0.97, 1, 64),
      new THREE.MeshBasicMaterial({
        color: '#ffd24d',
        transparent: true,
        opacity: 0.9,
        side: THREE.DoubleSide,
        depthTest: false,
      }),
    );
    this.brushRing.rotation.x = -Math.PI / 2;
    this.brushRing.visible = false;
    this.brushRing.renderOrder = 10;
    this.scene.add(this.brushRing);

    this.resizeObserver = new ResizeObserver(() => this.handleResize());
    this.resizeObserver.observe(container);
    this.bindPointer();
    this.loop();
  }

  setEngine(engine: ScatterEngine) {
    this.engine = engine;
  }

  setBrush(radius: number, strength: number, mode: 'dense' | 'sparse' | 'erase') {
    this.brushSettings = { radius, strength, mode };
    this.brushRing.scale.setScalar(radius);
    const color =
      mode === 'dense' ? '#7CFC9A' : mode === 'sparse' ? '#ff8f6b' : '#ffd24d';
    (this.brushRing.material as THREE.MeshBasicMaterial).color.set(color);
  }

  setBrushVisible(v: boolean) {
    this.brushRing.visible = v;
  }

  // ---------------- 地形 ----------------

  buildTerrain(terrain: HeightField) {
    this.disposeTerrain();
    const geo = new THREE.PlaneGeometry(
      terrain.width,
      terrain.depth,
      terrain.nx - 1,
      terrain.nz - 1,
    );
    geo.rotateX(-Math.PI / 2);
    const pos = geo.attributes.position as THREE.BufferAttribute;
    const colors = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) {
      const ix = i % terrain.nx;
      const iz = Math.floor(i / terrain.nx);
      const ci = terrain.idx(ix, iz);
      pos.setY(i, terrain.heights[ci]);
      const c = BAND_COLORS[terrain.band[ci]].clone();
      // 坡度越陡越暗，强化坡面起伏感
      const shade = 1 - Math.min(0.42, terrain.slopeDeg[ci] / 90);
      c.multiplyScalar(shade);
      colors[i * 3] = c.r;
      colors[i * 3 + 1] = c.g;
      colors[i * 3 + 2] = c.b;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.computeVertexNormals();

    const mat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.95,
      metalness: 0,
      flatShading: false,
    });
    this.terrainMesh = new THREE.Mesh(geo, mat);
    this.scene.add(this.terrainMesh);
    this.frameCamera(terrain);
  }

  buildContours(terrain: HeightField, interval: number) {
    if (this.contourLines) {
      this.scene.remove(this.contourLines);
      this.contourLines.geometry.dispose();
      (this.contourLines.material as THREE.Material).dispose();
      this.contourLines = null;
    }
    const segs = terrain.contours(interval);
    if (!segs.length) return;
    const arr = new Float32Array(segs.length * 6);
    segs.forEach((s, i) => {
      const o = i * 6;
      arr[o] = s.x1; arr[o + 1] = s.y1; arr[o + 2] = s.z1;
      arr[o + 3] = s.x2; arr[o + 4] = s.y2; arr[o + 5] = s.z2;
    });
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(arr, 3));
    const mat = new THREE.LineBasicMaterial({
      color: '#e8e4c9',
      transparent: true,
      opacity: 0.55,
    });
    this.contourLines = new THREE.LineSegments(geo, mat);
    this.contourLines.renderOrder = 2;
    this.scene.add(this.contourLines);
  }

  setContoursVisible(v: boolean) {
    if (this.contourLines) this.contourLines.visible = v;
  }

  // ---------------- 手刷覆盖层 ----------------

  rebuildOverlay(engine: ScatterEngine) {
    if (!this.terrainMesh) return;
    const terrain = engine.terrain;
    if (this.overlayMesh) {
      this.scene.remove(this.overlayMesh);
      this.overlayMesh.geometry.dispose();
      (this.overlayMesh.material as THREE.Material).dispose();
      this.overlayMesh = null;
    }
    if (engine.paintMap.size === 0) return;

    const geo = new THREE.PlaneGeometry(
      terrain.width,
      terrain.depth,
      terrain.nx - 1,
      terrain.nz - 1,
    );
    geo.rotateX(-Math.PI / 2);
    const pos = geo.attributes.position as THREE.BufferAttribute;
    const colors = new Float32Array(pos.count * 3);
    const dense = new THREE.Color('#39e07d');
    const sparse = new THREE.Color('#ff7a59');
    const transparent = new Float32Array(pos.count);

    for (let i = 0; i < pos.count; i++) {
      const ix = i % terrain.nx;
      const iz = Math.floor(i / terrain.nx);
      pos.setY(i, terrain.heights[i] + 0.18);
      const cell = engine.paintMap.get(terrain.idx(ix, iz));
      if (cell) {
        const c = cell.value > 0 ? dense.clone() : sparse.clone();
        c.multiplyScalar(0.55);
        colors[i * 3] = c.r;
        colors[i * 3 + 1] = c.g;
        colors[i * 3 + 2] = c.b;
        transparent[i] = 0.22 + 0.4 * cell.strength;
      }
    }
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.setAttribute('alpha', new THREE.BufferAttribute(transparent, 1));

    // 顶点 alpha：用 onBeforeCompile 注入，保证覆盖层只在刷过的单元显色
    const mat = new THREE.MeshBasicMaterial({
      vertexColors: true,
      transparent: true,
      depthWrite: false,
    });
    mat.onBeforeCompile = (shader) => {
      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          '#include <common>\nattribute float alpha; varying float vAlpha;',
        )
        .replace(
          '#include <begin_vertex>',
          '#include <begin_vertex>\nvAlpha = alpha;',
        );
      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          '#include <common>\nvarying float vAlpha;',
        )
        .replace(
          '#include <color_fragment>',
          '#include <color_fragment>\ndiffuseColor.a *= vAlpha;',
        );
    };
    this.overlayMesh = new THREE.Mesh(geo, mat);
    this.overlayMesh.renderOrder = 3;
    this.scene.add(this.overlayMesh);
  }

  setOverlayVisible(v: boolean) {
    if (this.overlayMesh) this.overlayMesh.visible = v;
  }

  // ---------------- 植被（InstancedMesh，转视角只走 GPU，单次绘制） ----------------

  syncTrees(engine: ScatterEngine, species: Species[]) {
    if (this.treeMesh) {
      this.scene.remove(this.treeMesh);
      this.treeMesh.geometry.dispose();
      (this.treeMesh.material as THREE.Material).dispose();
      this.treeMesh = null;
    }
    if (!engine.trees.length) return;

    const speciesById = new Map(species.map((s) => [s.id, s]));
    // 统一单位几何（高度约 1），冠形差异通过每实例缩放表达，树种通过实例颜色区分
    const geo = this.unitGeoms.get('conifer')!.clone();
    const mat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.9,
      metalness: 0,
      flatShading: true,
    });
    const mesh = new THREE.InstancedMesh(geo, mat, engine.trees.length);
    mesh.frustumCulled = false;

    const dummy = new THREE.Object3D();
    const color = new THREE.Color();
    engine.trees.forEach((tr, i) => {
      const sp = speciesById.get(tr.speciesId);
      // 树高只由高度区间与固定的 heightT 决定：改区间只换缩放，位置完全不动
      const h = sp ? sp.minH + tr.heightT * (sp.maxH - sp.minH) : 6;
      const broad = sp?.form === 'broadleaf';
      dummy.position.set(tr.x, tr.y, tr.z);
      dummy.rotation.set(0, tr.yaw, 0);
      // 阔叶：压扁高度、放宽冠幅，视觉上与针叶区分
      dummy.scale.set(
        h * (broad ? 1.25 : 1),
        h * (broad ? 0.82 : 1),
        h * (broad ? 1.25 : 1),
      );
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
      color.set(sp?.color ?? '#4a7a4a');
      mesh.setColorAt(i, color);
    });
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    this.scene.add(mesh);
    this.treeMesh = mesh;
  }

  setTreesVisible(v: boolean) {
    if (this.treeMesh) this.treeMesh.visible = v;
  }

  // ---------------- 交互 ----------------

  private pickGround(event: PointerEvent): THREE.Vector3 | null {
    if (!this.terrainMesh || !this.engine) return null;
    const rect = this.renderer.domElement.getBoundingClientRect();
    const ndc = new THREE.Vector2(
      ((event.clientX - rect.left) / rect.width) * 2 - 1,
      -((event.clientY - rect.top) / rect.height) * 2 + 1,
    );
    this.raycaster.setFromCamera(ndc, this.camera);
    const hit = this.raycaster.intersectObject(this.terrainMesh, false)[0];
    return hit ? hit.point : null;
  }

  private bindPointer() {
    const dom = this.renderer.domElement;
    dom.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || !this.engine) return;
      const p = this.pickGround(e);
      if (!p) return;
      this.painting = true;
      // 笔刷操作期间停用轨道控制，避免刷绘与旋转同时发生
      this.controls.enabled = false;
      this.lastPaint = { x: p.x, z: p.z };
      this.applyStroke(p.x, p.z);
      dom.setPointerCapture(e.pointerId);
    });

    dom.addEventListener('pointermove', (e) => {
      const p = this.pickGround(e);
      if (p && this.engine) {
        this.brushRing.position.set(p.x, this.engine.terrain.heightAt(p.x, p.z) + 0.6, p.z);
        this.brushRing.visible = true;
        const t = this.engine.terrain;
        const ix = Math.min(t.nx - 2, Math.max(0, Math.floor(p.x / t.cell)));
        const iz = Math.min(t.nz - 2, Math.max(0, Math.floor(p.z / t.cell)));
        const ci = t.idx(ix, iz);
        const bandNames = ['谷底', '坡脚', '坡腰', '坡肩', '坡顶'];
        this.onHover(
          `坡位:${bandNames[t.band[ci]]} 坡度:${t.slopeDeg[ci].toFixed(1)}° 高程:${t.heights[ci].toFixed(1)}m`,
        );
      } else {
        this.brushRing.visible = false;
      }

      if (this.painting && p) {
        // 沿拖动路径插值补点，避免快速拖动出现断刷
        const dx = p.x - this.lastPaint.x;
        const dz = p.z - this.lastPaint.z;
        const dist = Math.hypot(dx, dz);
        const step = Math.max(2, this.brushSettings.radius * 0.4);
        const steps = Math.max(1, Math.ceil(dist / step));
        for (let i = 1; i <= steps; i++) {
          this.applyStroke(
            this.lastPaint.x + (dx * i) / steps,
            this.lastPaint.z + (dz * i) / steps,
          );
        }
        this.lastPaint = { x: p.x, z: p.z };
      }
    });

    const end = (e: PointerEvent) => {
      this.painting = false;
      this.controls.enabled = true;
      try {
        dom.releasePointerCapture(e.pointerId);
      } catch {
        /* ignore */
      }
    };
    dom.addEventListener('pointerup', end);
    dom.addEventListener('pointercancel', end);
  }

  private applyStroke(x: number, z: number) {
    if (!this.engine) return;
    const { radius, strength, mode } = this.brushSettings;
    const cells = this.engine.paintAt(x, z, radius, strength, mode);
    if (cells.size) this.onPainted?.(cells);
  }

  // ---------------- 相机书签 ----------------

  saveShot(name: string) {
    return {
      name,
      position: [this.camera.position.x, this.camera.position.y, this.camera.position.z] as [
        number,
        number,
        number,
      ],
      target: [
        this.controls.target.x,
        this.controls.target.y,
        this.controls.target.z,
      ] as [number, number, number],
    };
  }

  restoreShot(position: [number, number, number], target: [number, number, number]) {
    this.camera.position.set(...position);
    this.controls.target.set(...target);
    this.controls.update();
  }

  /** 组装 GLB 导出根节点：只含地形与植被，不含等高线/覆盖层/笔刷 */
  buildExportRoot(): THREE.Object3D {
    const root = new THREE.Group();
    root.name = 'ValleyVegetationScene';
    if (this.terrainMesh) {
      const t = this.terrainMesh.clone();
      t.name = 'Terrain';
      root.add(t);
    }
    if (this.treeMesh) {
      const trees = this.treeMesh.clone();
      trees.name = 'VegetationInstances';
      root.add(trees);
    }
    return root;
  }

  private frameCamera(terrain: HeightField) {
    const d = Math.max(terrain.width, terrain.depth) * 1.35;
    this.camera.position.set(d * 0.55, d * 0.62, d * 0.78);
    this.controls.target.set(terrain.width / 2, terrain.minHeight, terrain.depth / 2);
    this.controls.update();
  }

  private handleResize() {
    const w = this.container.clientWidth;
    const h = this.container.clientHeight;
    if (!w || !h) return;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  }

  private loop = () => {
    this.raf = requestAnimationFrame(this.loop);
    this.controls.update();
    this.renderer.render(this.scene, this.camera);
  };

  private disposeTerrain() {
    if (this.terrainMesh) {
      this.scene.remove(this.terrainMesh);
      this.terrainMesh.geometry.dispose();
      (this.terrainMesh.material as THREE.Material).dispose();
      this.terrainMesh = null;
    }
  }

  dispose() {
    cancelAnimationFrame(this.raf);
    this.resizeObserver.disconnect();
    this.disposeTerrain();
    if (this.contourLines) {
      this.contourLines.geometry.dispose();
      (this.contourLines.material as THREE.Material).dispose();
    }
    if (this.overlayMesh) {
      this.overlayMesh.geometry.dispose();
      (this.overlayMesh.material as THREE.Material).dispose();
    }
    if (this.treeMesh) {
      this.treeMesh.geometry.dispose();
      (this.treeMesh.material as THREE.Material).dispose();
    }
    this.unitGeoms.forEach((g) => g.dispose());
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}
