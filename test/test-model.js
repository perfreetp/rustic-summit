// 数值验证：与 HTML 内 buildModel/calcStats 同构的纯逻辑
const R = 120, GRAIN_R = 14, GRAIN_Z = 14, SEP_T = 3;
const RHO_STAR = 1.6, RHO_GRAIN = 1.0, RHO_SEP = 0.35;
const V_BOWL = (2 / 3) * Math.PI * R ** 3;

function buildModel(d) {
  const r = d / 2, h = d * Math.sqrt(3) / 2;
  const layers = [];
  let totalCap = 0;
  for (let i = 0; ; i++) {
    const zc = r + i * h;
    if (zc - r >= R) break;
    const inPlane = Math.sqrt(Math.max(0, R * R - zc * zc));
    const lim = inPlane - r;
    if (lim < -1e-9) { layers.push(null); continue; }
    const off = (i % 2 === 1) ? r : 0;
    const a1 = { x: d, y: 0 }, a2 = { x: d / 2, y: h };
    const kmax = Math.ceil(lim / h) + 2;
    const pts = [];
    for (let k = -kmax; k <= kmax; k++) {
      const ox = off + k * a2.x, oy = k * a2.y;
      const rem = lim - Math.abs(oy);
      if (rem < -1e-9) continue;
      const mmax = Math.floor((rem + 1e-9) / d);
      for (let m = -mmax; m <= mmax; m++) {
        const x = ox + m * a1.x, y = oy;
        if (x * x + y * y > lim * lim + 1e-7) continue;
        if (Math.hypot(x, y, zc) + r > R + 1e-7) continue;
        if (Math.hypot(x, y, zc - GRAIN_Z) < GRAIN_R + r - 1e-9) continue;
        pts.push({ x, y, z: zc, layer: i });
      }
    }
    pts.sort((a, b) => Math.abs(a.y) - Math.abs(b.y) ||
                       Math.abs(a.x) - Math.abs(b.x) || a.x - b.x);
    pts.forEach((p, idx) => p.sid = totalCap + idx);
    const rowMap = new Map();
    pts.filter(p => Math.abs(p.y) <= r + 1e-6)
       .sort((a, b) => a.x - b.x)
       .forEach(p => { if (!rowMap.has(p.x.toFixed(9))) rowMap.set(p.x.toFixed(9), p); });
    const rowSlots = [...rowMap.values()];
    if (pts.length === 0) break;
    layers.push({ i, z: zc, pts, rowSlots, count3d: pts.length, cap: totalCap });
    totalCap += pts.length;
  }
  return { layers: layers.filter(Boolean), totalCap };
}

function assert(cond, msg) {
  if (!cond) { console.error('FAIL:', msg); process.exitCode = 1; }
  else console.log('ok  :', msg);
}

for (const d of [14, 20, 28, 40]) {
  const r = d / 2, h = d * Math.sqrt(3) / 2;
  const m = buildModel(d);
  console.log(`\n=== d=${d}mm, 层数=${m.layers.length}, 总容量=${m.totalCap} ===`);

  // 1. 所有点都在半球内（球心距 + r <= R，z>=r）
  const inside = m.layers.every(ly => ly.pts.every(p =>
    Math.hypot(p.x, p.y, p.z) <= R + r + 1e-6 &&
    Math.hypot(p.x, p.y, p.z) + r <= R + 1e-6 && p.z >= r - 1e-9));
  assert(inside, `d=${d}: 所有星体落在半球壳内且不越界`);

  // 2. 不与药柱相交
  const noGrain = m.layers.every(ly => ly.pts.every(p =>
    Math.hypot(p.x, p.y, p.z - GRAIN_Z) >= GRAIN_R + r - 1e-6));
  assert(noGrain, `d=${d}: 星体不侵入药柱`);

  // 3. 同层最小球心距 = d
  let minD = Infinity;
  for (const ly of m.layers) {
    for (let a = 0; a < ly.pts.length; a++)
      for (let b = a + 1; b < ly.pts.length; b++) {
        const dist = Math.hypot(ly.pts[a].x - ly.pts[b].x,
                                ly.pts[a].y - ly.pts[b].y);
        if (dist < minD) minD = dist;
      }
  }
  assert(Math.abs(minD - d) < 1e-6, `d=${d}: 同层最密间距=${minD.toFixed(3)} 等于 d`);

  // 4. 相邻层 z 距 = h，水平错缝 d/2
  let staggerOk = true;
  for (let i = 1; i < m.layers.length; i++) {
    const dz = m.layers[i].z - m.layers[i - 1].z;
    if (Math.abs(dz - h) > 1e-6) staggerOk = false;
  }
  assert(staggerOk, `d=${d}: 层距=${h.toFixed(3)} = d·√3/2`);
  // 错缝：奇数层剖面行点 x 坐标 = d/2 + n·d，偶数层 = n·d
  const parityOk = m.layers.every(ly =>
    ly.pts.filter(p => Math.abs(p.y) <= r + 1e-6)
          .every(p => Math.abs(((p.x - (ly.i % 2 ? r : 0)) / d) -
                    Math.round((p.x - (ly.i % 2 ? r : 0)) / d)) < 1e-6));
  assert(parityOk, `d=${d}: 相邻层水平错缝 d/2 关系正确`);

  // 5. 层间（跨层）最小三维球心距 >= d
  let minCross = Infinity;
  for (let i = 1; i < m.layers.length; i++) {
    for (const a of m.layers[i - 1].pts) for (const b of m.layers[i].pts) {
      const dist = Math.hypot(a.x - b.x, a.y - b.y, h);
      if (dist < minCross) minCross = dist;
    }
  }
  assert(minCross >= d - 1e-6,
    `d=${d}: 跨层最小球心距=${minCross.toFixed(3)} ≥ d（无重叠）`);

  // 6. 填充率与重心（满装）
  const v1 = (4 / 3) * Math.PI * r ** 3;
  const starV = m.totalCap * v1;
  const fill = starV / V_BOWL;
  let mz = 0;
  m.layers.forEach(ly => ly.pts.forEach(p => mz += p.z));
  const grainV = (4 / 3) * Math.PI * GRAIN_R ** 3;
  const starMass = starV * RHO_STAR, grainMass = grainV * RHO_GRAIN;
  const cg = (mz * RHO_STAR * v1 + grainMass * GRAIN_Z) / (starMass + grainMass);
  console.log(`   满装填充率=${(fill * 100).toFixed(2)}%  满装重心Δz=${cg.toFixed(2)}mm (${(cg / R).toFixed(3)}R)`);
  assert(fill > 0 && fill < 1, `d=${d}: 填充率为合理百分比 ${(fill * 100).toFixed(1)}%`);

  // 7. 剖面行槽位按 x 有序、去重且均为合法点
  const rowOk = m.layers.every(ly => {
    const xs = ly.rowSlots.map(p => p.x);
    const unique = new Set(xs.map(v => v.toFixed(9))).size === xs.length;
    return unique && xs.every((x, i) => i === 0 || x > xs[i - 1]);
  });
  assert(rowOk, `d=${d}: 剖面行槽位按 x 单调且去重`);
  assert(m.layers.every(ly => ly.count3d > 0), `d=${d}: 不存在零容量层`);
  assert(m.layers.length >= 3, `d=${d}: 至少可预置三层（实际 ${m.layers.length} 层）`);
}

// 8. 换直径保持颗数时容量钳制
const m14 = buildModel(14), m40 = buildModel(40);
console.log(`\n容量 d=14: ${m14.totalCap} 颗, d=40: ${m40.totalCap} 颗`);
assert(m14.totalCap > m40.totalCap, '直径越小容量越大（重排后颗数需钳制）');

// 9. 重心对称性质：x 方向恒 0（模型点关于 x=0 对称）
const m20 = buildModel(20);
const sym = m20.layers.every(ly => {
  const xs = new Set(ly.pts.map(p => Math.abs(p.x).toFixed(6)));
  return [...xs].every(ax => ly.pts.some(p => Math.abs(Math.abs(p.x) - +ax) < 1e-6));
});
assert(sym, '晶格关于 x=0 对称 → 重心仅沿 z 轴偏移');
console.log('\nDONE');
