<script>
  // 主视窗:PlayCanvas 沟谷场景 + 可拖拽切面手柄 + 实时剖切
  import { onMount } from 'svelte';
  import { get } from 'svelte/store';
  import * as pc from 'playcanvas';
  import {
    X_MIN, X_MAX, Z_MIN, Z_MAX, LAYERS, KNICKPOINTS, SNAP_DIST,
    terrainHeight, exposedLayer, valleyHalfWidth, hexRgb
  } from './terrain.js';
  import { sampleSection } from './section.js';
  import { cutS, snapEnabled, showToast, commitPosition, cameraResetToken, S_MIN, S_MAX } from './store.js';

  let container;
  let canvas;

  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

  onMount(() => {
    const app = new pc.Application(canvas, {
      graphicsDeviceOptions: { antialias: true, alpha: false, preferWebGl2: true }
    });
    app.setCanvasFillMode(pc.FILLMODE_NONE);
    app.setCanvasResolution(pc.RESOLUTION_AUTO);
    app.graphicsDevice.maxPixelRatio = Math.min(window.devicePixelRatio || 1, 2);

    app.scene.ambientLight = new pc.Color(0.5, 0.52, 0.56);
    app.scene.fog = pc.FOG_LINEAR;
    app.scene.fogColor = new pc.Color(0.78, 0.83, 0.89);
    app.scene.fogStart = 280;
    app.scene.fogEnd = 560;

    // ---------- 相机 ----------
    const camera = new pc.Entity('camera');
    camera.addComponent('camera', {
      clearColor: new pc.Color(0.78, 0.83, 0.89),
      nearClip: 0.5,
      farClip: 3000
    });
    app.root.addChild(camera);
    const camTarget = new pc.Vec3(0, 12, 0);
    const HOME = { yaw: 0.95, pitch: 0.44, dist: 245 };
    let yaw = HOME.yaw, pitch = HOME.pitch, dist = HOME.dist;
    function updateCamera() {
      const cp = Math.cos(pitch), sp = Math.sin(pitch);
      camera.setPosition(
        camTarget.x + dist * cp * Math.sin(yaw),
        camTarget.y + dist * sp,
        camTarget.z + dist * cp * Math.cos(yaw)
      );
      camera.lookAt(camTarget);
    }
    updateCamera();

    // ---------- 灯光 ----------
    const sun = new pc.Entity('sun');
    sun.addComponent('light', {
      type: pc.LIGHTTYPE_DIRECTIONAL,
      color: new pc.Color(1, 0.97, 0.9),
      intensity: 1.2,
      castShadows: false
    });
    sun.setEulerAngles(50, 40, 0);
    app.root.addChild(sun);

    // ---------- 剖切:自定义 shader chunk,按世界坐标 x 丢弃片元 ----------
    // (引擎 1.77 无材质级裁剪面,注入 uniform uClipX 实现实时剖切)
    const CLIP_DIFFUSE_PS = `
#ifdef MAPCOLOR
uniform vec3 material_diffuse;
#endif
uniform float uClipX;
void getAlbedo() {
    if (vPositionW.x > uClipX) discard;
    dAlbedo = vec3(1.0);
#ifdef MAPCOLOR
    dAlbedo *= material_diffuse.rgb;
#endif
#ifdef MAPVERTEX
    dAlbedo *= gammaCorrectInput(saturate(vVertexColor.$VC));
#endif
}
`;
    const clipMats = [];
    const applyClip = (mat) => {
      mat.chunks = { diffusePS: CLIP_DIFFUSE_PS };
      clipMats.push(mat);
    };
    const setClipX = (s) => {
      for (const m of clipMats) m.setParameter('uClipX', s);
    };

    // ---------- 地形网格(顶点色 = 层位色带) ----------
    const TNX = 220, TNZ = 150;
    function buildTerrain() {
      const positions = [], normals = [], colors = [], indices = [];
      for (let j = 0; j <= TNZ; j++) {
        const z = Z_MIN + (Z_MAX - Z_MIN) * j / TNZ;
        for (let i = 0; i <= TNX; i++) {
          const x = X_MIN + (X_MAX - X_MIN) * i / TNX;
          const h = terrainHeight(x, z);
          positions.push(x, h, z);
          const e = 0.9;
          const dx = (terrainHeight(x + e, z) - terrainHeight(x - e, z)) / (2 * e);
          const dz = (terrainHeight(x, z + e) - terrainHeight(x, z - e)) / (2 * e);
          const inv = 1 / Math.hypot(dx, 1, dz);
          const ny = inv;
          normals.push(-dx * inv, ny, -dz * inv);
          const [r, g, b] = hexRgb(LAYERS[exposedLayer(x, z)].color);
          const shade = 0.72 + 0.28 * ny;
          colors.push(r * shade, g * shade, b * shade, 255);
        }
      }
      for (let j = 0; j < TNZ; j++) {
        for (let i = 0; i < TNX; i++) {
          const a = j * (TNX + 1) + i, b = a + 1, c = a + TNX + 1, d = c + 1;
          indices.push(a, c, b, b, c, d);
        }
      }
      return pc.createMesh(app.graphicsDevice, positions, { normals, colors, indices });
    }
    const terrainMat = new pc.StandardMaterial();
    terrainMat.diffuse = new pc.Color(1, 1, 1);
    terrainMat.diffuseVertexColor = true;
    terrainMat.specular = new pc.Color(0.05, 0.05, 0.05);
    terrainMat.shininess = 8;
    applyClip(terrainMat);
    terrainMat.update();
    const terrainEnt = new pc.Entity('terrain');
    terrainEnt.addComponent('render', { meshInstances: [new pc.MeshInstance(buildTerrain(), terrainMat)] });
    app.root.addChild(terrainEnt);

    // ---------- 等高线(2 m 间距,marching squares) ----------
    function buildContours() {
      const nx = 200, nz = 140;
      const w = nx + 1;
      const hs = new Float32Array(w * (nz + 1));
      let mn = Infinity, mx = -Infinity;
      for (let j = 0; j <= nz; j++) {
        const z = Z_MIN + (Z_MAX - Z_MIN) * j / nz;
        for (let i = 0; i <= nx; i++) {
          const x = X_MIN + (X_MAX - X_MIN) * i / nx;
          const h = terrainHeight(x, z);
          hs[j * w + i] = h;
          if (h < mn) mn = h;
          if (h > mx) mx = h;
        }
      }
      const pos = [];
      const dx = (X_MAX - X_MIN) / nx, dz = (Z_MAX - Z_MIN) / nz;
      const X = (i) => X_MIN + i * dx, Z = (j) => Z_MIN + j * dz;
      for (let level = Math.ceil(mn / 2) * 2; level <= mx; level += 2) {
        for (let j = 0; j < nz; j++) {
          for (let i = 0; i < nx; i++) {
            const h00 = hs[j * w + i], h10 = hs[j * w + i + 1];
            const h01 = hs[(j + 1) * w + i], h11 = hs[(j + 1) * w + i + 1];
            // 四条边上的交点
            const pts = [];
            if ((h00 - level) * (h10 - level) < 0) {
              const t = (level - h00) / (h10 - h00);
              pts.push([X(i) + t * dx, Z(j)]);
            }
            if ((h10 - level) * (h11 - level) < 0) {
              const t = (level - h10) / (h11 - h10);
              pts.push([X(i + 1), Z(j) + t * dz]);
            }
            if ((h01 - level) * (h11 - level) < 0) {
              const t = (level - h01) / (h11 - h01);
              pts.push([X(i) + t * dx, Z(j + 1)]);
            }
            if ((h00 - level) * (h01 - level) < 0) {
              const t = (level - h00) / (h01 - h00);
              pts.push([X(i), Z(j) + t * dz]);
            }
            if (pts.length === 2) {
              pos.push(pts[0][0], level + 0.18, pts[0][1], pts[1][0], level + 0.18, pts[1][1]);
            } else if (pts.length === 4) {
              pos.push(pts[0][0], level + 0.18, pts[0][1], pts[1][0], level + 0.18, pts[1][1]);
              pos.push(pts[2][0], level + 0.18, pts[2][1], pts[3][0], level + 0.18, pts[3][1]);
            }
          }
        }
      }
      const indices = [];
      for (let i = 0; i < pos.length / 3; i++) indices.push(i);
      const normals = [];
      for (let i = 0; i < pos.length / 3; i++) normals.push(0, 1, 0);
      const mesh = pc.createMesh(app.graphicsDevice, pos, { normals, indices });
      mesh.primitive[0].type = pc.PRIMITIVE_LINES;
      return mesh;
    }
    const contourMat = new pc.StandardMaterial();
    contourMat.diffuse = new pc.Color(0.23, 0.16, 0.1);
    contourMat.specular = new pc.Color(0, 0, 0);
    applyClip(contourMat);
    contourMat.update();
    const contourEnt = new pc.Entity('contours');
    contourEnt.addComponent('render', { meshInstances: [new pc.MeshInstance(buildContours(), contourMat)] });
    app.root.addChild(contourEnt);

    // ---------- 坡折线(陡坎位置,黄色,随切面一起被裁) ----------
    function buildKnickLines() {
      const pos = [];
      for (const kp of KNICKPOINTS) {
        const w = valleyHalfWidth(kp.x) * 2.1 + 6;
        for (let z = -w; z < w; z += 1.2) {
          pos.push(kp.x, terrainHeight(kp.x, z) + 0.35, z);
          pos.push(kp.x, terrainHeight(kp.x, z + 1.2) + 0.35, z + 1.2);
        }
      }
      const indices = [], normals = [];
      for (let i = 0; i < pos.length / 3; i++) { indices.push(i); normals.push(0, 1, 0); }
      const mesh = pc.createMesh(app.graphicsDevice, pos, { normals, indices });
      mesh.primitive[0].type = pc.PRIMITIVE_LINES;
      return mesh;
    }
    const knickMat = new pc.StandardMaterial();
    knickMat.diffuse = new pc.Color(0.95, 0.75, 0.05);
    knickMat.emissive = new pc.Color(0.4, 0.3, 0.02);
    knickMat.specular = new pc.Color(0, 0, 0);
    applyClip(knickMat);
    knickMat.update();
    const knickEnt = new pc.Entity('knicks');
    knickEnt.addComponent('render', { meshInstances: [new pc.MeshInstance(buildKnickLines(), knickMat)] });
    app.root.addChild(knickEnt);

    // ---------- 切面可视化(半透明橙色板) ----------
    const planeMat = new pc.StandardMaterial();
    planeMat.diffuse = new pc.Color(1, 0.55, 0.1);
    planeMat.emissive = new pc.Color(0.45, 0.22, 0.03);
    planeMat.opacity = 0.08;
    planeMat.blendType = pc.BLEND_NORMAL;
    planeMat.depthWrite = false;
    planeMat.cull = pc.CULLFACE_NONE;
    planeMat.update();
    const planeEnt = new pc.Entity('cutplane');
    planeEnt.addComponent('render', { type: 'box' });
    app.root.addChild(planeEnt);
    if (planeEnt.render.meshInstances.length) {
      planeEnt.render.meshInstances.forEach((mi) => { mi.material = planeMat; });
    }

    // ---------- 剖面盖(切开后露出的层位剖面,双面、无光照) ----------
    const capMat = new pc.BasicMaterial();
    capMat.vertexColors = true;
    capMat.cull = pc.CULLFACE_NONE;
    capMat.update();
    let capMesh = null;
    const capEnt = new pc.Entity('cap');
    const capMI = new pc.MeshInstance(new pc.Mesh(app.graphicsDevice), capMat);
    capEnt.addComponent('render', { meshInstances: [capMI] });
    app.root.addChild(capEnt);

    let lastCapS = Infinity;
    function rebuildCap(s) {
      if (Math.abs(s - lastCapS) < 0.02) return;
      lastCapS = s;
      const sec = sampleSection(s);
      const positions = [], colors = [], indices = [];
      const yBase = sec.bottom;
      for (let k = 0; k < LAYERS.length; k++) {
        const [r, g, b] = hexRgb(LAYERS[k].color);
        const base = positions.length / 3;
        for (const p of sec.pts) {
          const yTop = Math.min(p.tops[k], p.h);
          const yBot = k === 0 ? yBase : Math.min(p.tops[k - 1], p.h);
          positions.push(s + 0.03, yBot, p.z, s + 0.03, yTop, p.z);
          colors.push(r, g, b, 255, r, g, b, 255);
        }
        for (let i = 0; i < sec.pts.length - 1; i++) {
          const a = base + i * 2;
          indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
        }
      }
      const mesh = pc.createMesh(app.graphicsDevice, positions, { colors, indices });
      if (capMesh && capMesh.destroy) capMesh.destroy();
      capMesh = mesh;
      capMI.mesh = mesh;
    }

    // ---------- 切面手柄(浮在右岸一侧) ----------
    const handleMat = new pc.StandardMaterial();
    handleMat.diffuse = new pc.Color(1, 0.45, 0.05);
    handleMat.emissive = new pc.Color(0.85, 0.32, 0.02);
    handleMat.update();
    const poleMat = new pc.StandardMaterial();
    poleMat.diffuse = new pc.Color(0.95, 0.5, 0.1);
    poleMat.emissive = new pc.Color(0.3, 0.14, 0.02);
    poleMat.update();

    const handleRoot = new pc.Entity('handle');
    app.root.addChild(handleRoot);
    const sphere = new pc.Entity('hsphere');
    sphere.addComponent('render', { type: 'sphere' });
    sphere.setLocalScale(3.6, 3.6, 3.6);
    handleRoot.addChild(sphere);
    if (sphere.render.meshInstances.length) {
      sphere.render.meshInstances.forEach((mi) => { mi.material = handleMat; });
    }
    const pole = new pc.Entity('hpole');
    pole.addComponent('render', { type: 'cylinder' });
    pole.setLocalScale(0.5, 8, 0.5);
    app.root.addChild(pole);
    if (pole.render.meshInstances.length) {
      pole.render.meshInstances.forEach((mi) => { mi.material = poleMat; });
    }

    // ---------- 切面位置 → 场景更新 ----------
    function updateCut(s) {
      setClipX(s);
      const zw = valleyHalfWidth(s) * 2.1 + 8;
      planeEnt.setLocalScale(0.4, 52, 2 * zw);
      planeEnt.setPosition(s, 26, 0);
      rebuildCap(s);
      const zH = valleyHalfWidth(s) + 12;
      const yB = terrainHeight(s, zH);
      handleRoot.setPosition(s, yB + 8.5, zH);
      pole.setPosition(s, yB + 4, zH);
    }

    // ---------- 交互:拖手柄 / 旋转 / 缩放 ----------
    let mode = null; // 'handle' | 'orbit'
    let lastX = 0, lastY = 0;
    let dragPlaneY = 0;
    let snappedIdx = -1;

    function rayFromEvent(e) {
      const rect = canvas.getBoundingClientRect();
      const mx = (e.clientX - rect.left) * (canvas.width / rect.width);
      const my = (e.clientY - rect.top) * (canvas.height / rect.height);
      const cam = camera.camera;
      const near = cam.screenToWorld(mx, my, cam.nearClip, new pc.Vec3());
      const far = cam.screenToWorld(mx, my, cam.farClip, new pc.Vec3());
      const dir = far.clone().sub(near).normalize();
      return { origin: near, dir };
    }
    function rayHitsHandle(ray) {
      const c = handleRoot.getPosition();
      const oc = ray.origin.clone().sub(c);
      const b = oc.dot(ray.dir);
      const cc = oc.dot(oc) - 3.4 * 3.4;
      return b * b - cc > 0;
    }
    function applySnap(s) {
      if (!get(snapEnabled)) { snappedIdx = -1; return s; }
      for (let i = 0; i < KNICKPOINTS.length; i++) {
        if (Math.abs(s - KNICKPOINTS[i].x) <= SNAP_DIST) {
          if (snappedIdx !== i) {
            snappedIdx = i;
            showToast(`已吸附到坡折线 · 陡坎 K${i + 1}(x = ${KNICKPOINTS[i].x} m)`);
          }
          return KNICKPOINTS[i].x;
        }
      }
      snappedIdx = -1;
      return s;
    }

    function onPointerDown(e) {
      if (e.button !== 0) return;
      const ray = rayFromEvent(e);
      if (rayHitsHandle(ray)) {
        mode = 'handle';
        dragPlaneY = handleRoot.getPosition().y;
      } else {
        mode = 'orbit';
        lastX = e.clientX;
        lastY = e.clientY;
      }
      canvas.setPointerCapture(e.pointerId);
    }
    function onPointerMove(e) {
      if (mode === 'orbit') {
        yaw -= (e.clientX - lastX) * 0.0052;
        pitch = clamp(pitch + (e.clientY - lastY) * 0.0052, 0.1, 1.4);
        lastX = e.clientX;
        lastY = e.clientY;
        updateCamera();
      } else if (mode === 'handle') {
        const ray = rayFromEvent(e);
        if (Math.abs(ray.dir.y) < 1e-4) return;
        const t = (dragPlaneY - ray.origin.y) / ray.dir.y;
        if (t <= 0) return;
        const px = ray.origin.x + ray.dir.x * t;
        cutS.set(applySnap(clamp(px, S_MIN, S_MAX)));
      }
    }
    function onPointerUp(e) {
      if (mode === 'handle') commitPosition(get(cutS));
      mode = null;
      try { canvas.releasePointerCapture(e.pointerId); } catch (_) { /* ignore */ }
    }
    function onWheel(e) {
      e.preventDefault();
      dist = clamp(dist * (1 + e.deltaY * 0.0011), 70, 480);
      updateCamera();
    }
    canvas.addEventListener('pointerdown', onPointerDown);
    canvas.addEventListener('pointermove', onPointerMove);
    canvas.addEventListener('pointerup', onPointerUp);
    canvas.addEventListener('wheel', onWheel, { passive: false });

    // ---------- 尺寸自适应 ----------
    const ro = new ResizeObserver(() => {
      if (container.clientWidth && container.clientHeight) app.resizeCanvas();
    });
    ro.observe(container);

    // ---------- 状态订阅 ----------
    const unCut = cutS.subscribe((s) => updateCut(s));
    const unReset = cameraResetToken.subscribe(() => {
      yaw = HOME.yaw; pitch = HOME.pitch; dist = HOME.dist;
      updateCamera();
    });

    // 手柄轻微浮动
    let time = 0;
    app.on('update', (dt) => {
      time += dt;
      sphere.setLocalPosition(0, Math.sin(time * 1.8) * 0.4, 0);
    });

    app.start();

    // 调试/测试钩子
    window.__demo = {
      setS: (v) => cutS.set(v),
      commit: () => commitPosition(get(cutS)),
      getS: () => get(cutS)
    };

    return () => {
      ro.disconnect();
      unCut();
      unReset();
      app.destroy();
    };
  });
</script>

<div class="scene" bind:this={container}>
  <canvas bind:this={canvas}></canvas>
  <div class="scene-hint">拖动橙色手柄移动切面 · 拖拽空白处旋转视角 · 滚轮缩放 · 黄线为坡折线</div>
</div>

<style>
  .scene {
    position: absolute;
    inset: 0;
    overflow: hidden;
  }
  .scene canvas {
    width: 100%;
    height: 100%;
    display: block;
    touch-action: none;
    cursor: grab;
  }
  .scene canvas:active {
    cursor: grabbing;
  }
  .scene-hint {
    position: absolute;
    left: 12px;
    bottom: 10px;
    padding: 5px 10px;
    border-radius: 6px;
    background: rgba(20, 26, 34, 0.55);
    color: #e8edf3;
    font-size: 12px;
    pointer-events: none;
  }
</style>
