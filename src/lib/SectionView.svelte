<script>
  // 剖面图:按层位分色,标注坡度/层厚/缺失段。剖面窗与对照窗共用。
  import { LAYERS, Z_MIN, Z_MAX } from './terrain.js';

  export let section;   // sampleSection 的结果
  export let title = '';
  export let compact = false;

  // 由 section 一次性算出全部绘图数据(单一响应式入口,避免依赖顺序问题)
  function buildView(section, compact) {
    const PX = compact ? 1.9 : 2.9;  // 水平比例 px/m
    const VE = 1.7;                  // 垂直夸张
    const ML = compact ? 34 : 46, MR = 12, MT = 24, MB = 20;
    const pts = section.pts;
    const yMin = section.bottom, yMax = section.top;
    const W = ML + MR + (Z_MAX - Z_MIN) * PX;
    const H = MT + MB + (yMax - yMin) * PX * VE;
    const sx = (p) => ML + (p - Z_MIN) * PX;
    const sy = (y) => H - MB - (y - yMin) * PX * VE;

    // 层位分带多边形
    const bands = LAYERS.map((_, k) => {
      const topPts = [], botPts = [];
      for (const p of pts) {
        const yT = Math.min(p.tops[k], p.h);
        const yB = k === 0 ? yMin : Math.min(p.tops[k - 1], p.h);
        topPts.push([sx(p.p), sy(yT)]);
        botPts.push([sx(p.p), sy(Math.min(yB, yT))]);
      }
      let d = 'M' + topPts.map((q) => `${q[0].toFixed(1)},${q[1].toFixed(1)}`).join(' L');
      d += ' L' + botPts.reverse().map((q) => `${q[0].toFixed(1)},${q[1].toFixed(1)}`).join(' L') + ' Z';
      return d;
    });

    const surface = 'M' + pts.map((p) => `${sx(p.p).toFixed(1)},${sy(p.h).toFixed(1)}`).join(' L');

    // 高程网格
    const grid = [];
    for (let y = Math.ceil(yMin / 10) * 10; y <= yMax; y += 10) {
      grid.push({ y: sy(y), label: `${y}m` });
    }

    // 坡度标注(最陡点切线)
    const sp = section.slopePoint;
    const i0 = pts.findIndex((p) => p.p >= sp.p);
    const i = Math.max(1, Math.min(pts.length - 2, i0));
    const a = pts[i - 1], b = pts[i + 1];
    let vx = sx(b.p) - sx(a.p);
    let vy = sy(b.h) - sy(a.h);
    const vlen = Math.hypot(vx, vy) || 1;
    vx /= vlen; vy /= vlen;
    const cx = sx(sp.p), cy = sy(sp.h);
    const L = compact ? 18 : 30;
    const slopeMark = {
      x1: cx - vx * L, y1: cy - vy * L,
      x2: cx + vx * L, y2: cy + vy * L,
      cx, cy, tx: cx + 8, ty: cy - 10
    };

    // 层厚标注列(选层序最完整的位置,并列时取右侧)
    let labCol = pts[Math.floor(pts.length * 0.8)];
    let bestScore = -1;
    for (let j = 0; j < pts.length; j++) {
      const p = pts[j];
      let score = 0;
      for (let k = 0; k < LAYERS.length; k++) {
        const top = Math.min(p.tops[k], p.h);
        const bot = k === 0 ? p.tops[0] - LAYERS[0].thick : Math.min(p.tops[k - 1], p.h);
        if (top - bot > 1.0) score++;
      }
      if (score > bestScore || (score === bestScore && p.p > labCol.p)) {
        bestScore = score;
        labCol = p;
      }
    }
    const labMarks = LAYERS.map((Lk, k) => {
      const top = Math.min(labCol.tops[k], labCol.h);
      const bot = k === 0 ? Math.max(yMin, labCol.tops[0] - Lk.thick) : Math.min(labCol.tops[k - 1], labCol.h);
      const th = k === 0 ? Lk.thick : labCol.tops[k] - labCol.tops[k - 1];
      return {
        x: sx(labCol.p),
        y: sy((top + bot) / 2),
        text: `${Lk.short} ${th.toFixed(1)}m`,
        show: (top - bot) * PX * VE > (compact ? 14 : 12)
      };
    });

    // L3 缺失段标注
    const missMarks = section.missing.map(([p0, p1]) => {
      const seg = pts.filter((p) => p.p >= p0 - 0.01 && p.p <= p1 + 0.01);
      if (!seg.length) return null;
      const top = Math.max(...seg.map((p) => p.h));
      return {
        d: 'M' + seg.map((p) => `${sx(p.p).toFixed(1)},${sy(p.h + 2.2).toFixed(1)}`).join(' L'),
        x: sx((p0 + p1) / 2),
        y: sy(top + 7.5)
      };
    }).filter(Boolean);

    return { W, H, ML, MR, MB, bands, surface, grid, slopeMark, labCol, labMarks, missMarks, sx, sy, yMin };
  }

  $: vm = buildView(section, compact);
</script>

<svg viewBox={`0 0 ${vm.W} ${vm.H}`} class="sec" preserveAspectRatio="xMidYMid meet">
  <rect x="0" y="0" width={vm.W} height={vm.H} fill="#fbfcfd" />
  {#each vm.grid as g}
    <line x1={vm.ML} x2={vm.W - vm.MR} y1={g.y} y2={g.y} class="grid" />
    <text x={vm.ML - 6} y={g.y + 4} class="tick" text-anchor="end">{g.label}</text>
  {/each}

  {#each vm.bands as b, k}
    <path d={b} fill={LAYERS[k].color} stroke="rgba(0,0,0,0.28)" stroke-width="0.6" />
  {/each}
  <path d={vm.surface} fill="none" stroke="#1c1c1c" stroke-width="2.2" />

  <line x1={vm.sx(vm.labCol.p)} x2={vm.sx(vm.labCol.p)} y1={vm.sy(vm.yMin)} y2={vm.sy(vm.labCol.h)} class="labline" />
  {#each vm.labMarks as m}
    {#if m.show}
      <text x={m.x} y={m.y + 4} class="halo lab">{m.text}</text>
    {/if}
  {/each}

  <line x1={vm.slopeMark.x1} y1={vm.slopeMark.y1} x2={vm.slopeMark.x2} y2={vm.slopeMark.y2} class="slope" />
  <circle cx={vm.slopeMark.cx} cy={vm.slopeMark.cy} r="3" fill="#c0392b" />
  <text x={vm.slopeMark.tx} y={vm.slopeMark.ty} class="halo slope-label">{section.slopeDeg.toFixed(1)}°</text>

  {#each vm.missMarks as m}
    <path d={m.d} class="missing" />
    <text x={m.x} y={m.y} class="halo missing-label">⚠ L3 缺失</text>
  {/each}

  <text x={vm.ML + 2} y={14} class="bank">左岸 · 北</text>
  <text x={vm.W - vm.MR - 2} y={14} class="bank" text-anchor="end">右岸 · 南</text>
  {#if title}
    <text x={vm.W / 2} y={vm.H - 5} class="cap" text-anchor="middle">{title}</text>
  {/if}
</svg>

<style>
  .sec {
    width: 100%;
    height: auto;
    display: block;
  }
  .grid { stroke: #dfe5ea; stroke-width: 1; }
  .tick { font-size: 10px; fill: #8a94a0; }
  .labline { stroke: #9aa4ae; stroke-width: 1; stroke-dasharray: 4 3; }
  .lab { font-size: 11px; fill: #2c3540; text-anchor: middle; font-weight: 600; }
  .slope { stroke: #c0392b; stroke-width: 2; }
  .slope-label { font-size: 13px; fill: #c0392b; font-weight: 700; }
  .missing { stroke: #d63031; stroke-width: 2.4; stroke-dasharray: 6 4; fill: none; }
  .missing-label { font-size: 12px; fill: #d63031; font-weight: 700; text-anchor: middle; }
  .bank { font-size: 11px; fill: #6b7684; }
  .cap { font-size: 12px; fill: #46505c; font-weight: 600; }
  .halo { paint-order: stroke; stroke: #fff; stroke-width: 3px; stroke-linejoin: round; }
</style>
