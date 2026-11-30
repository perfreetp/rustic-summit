/* 坝址地形与开挖面综合视看工具 — React + ECharts 主应用 */
const { useState, useEffect, useRef, useMemo, useCallback } = React;
const G = window.Geo;

/* ================= 常量 ================= */
const COLORS = {
  left: '#36d0c0', right: '#ff9f43', dam: '#e8eef7', spoil: '#c084fc',
  sightOk: '#4ade80', sightBlock: '#ff6b6b', contour: '#7fa8d8', contourMajor: '#b8d4f5'
};
const BANK_NAME = { left: '左岸', right: '右岸' };
const uid = (p) => p + Math.random().toString(36).slice(2, 8);

const DEFAULT_LAYERS = {
  elevation: true, contours: true, points: false, excavation: true,
  dam: true, spoil: true, sight: true, labels: true
};

/* ================= 通用工具 ================= */
function readTextFile(file) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result);
    r.onerror = reject;
    r.readAsText(file);
  });
}
function downloadJSON(obj, name) {
  const blob = new Blob([JSON.stringify(obj)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}
function compactGrid(grid) {
  return {
    xs: grid.xs, ys: grid.ys, z: grid.z, step: grid.step,
    xmin: grid.xmin, xmax: grid.xmax, ymin: grid.ymin, ymax: grid.ymax,
    zmin: grid.zmin, zmax: grid.zmax
  };
}
// 由网格与要素定义重建派生数据
function rebuildDerived(grid, features) {
  const contours = G.buildContours(grid, 20, 9);
  const excavations = (features.excavationDefs || []).map(d =>
    G.buildExcavation(d.id, d.bank, d.name, d.line2d, grid, d.depth));
  const spoils = (features.spoilDefs || []).map(s => {
    const c = G.centroid(s.polygon);
    const mg = G.meanGroundInside(grid, s.polygon);
    return { ...s, centroid: c, topZ: +(mg + (s.fillHeight || 28)).toFixed(1), area: G.polygonArea(s.polygon) };
  });
  const sights = (features.sightDefs || []).map(s => {
    const r = G.analyzeSightline(grid, s.p0, s.p1, { clearance: s.clearance || 0 });
    return { ...r, id: s.id, name: s.name };
  });
  return { contours, excavations, spoils, sights };
}

/* ================= 主视图 ECharts option ================= */
function ringBBox(ring) {
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const [x, y] of ring) {
    if (x < minX) minX = x; if (x > maxX) maxX = x;
    if (y < minY) minY = y; if (y > maxY) maxY = y;
  }
  return { minX, maxX, minY, maxY };
}

function buildMainOption(st, chart, toasts) {
  const { grid, layers, selection, drawMode, drawBuffer, sightDraft } = st;
  const toPx = (p) => chart.convertToPixel({ seriesIndex: 0 }, p);
  const selKey = selection ? selection.type + ':' + selection.id : null;

  // ---- 标注数据（统一防重叠，renderItem 内按屏幕网格占位）----
  const labelItems = [];
  if (layers.labels) {
    for (const ex of st.excavations) {
      ex.vertices.forEach((v, i) => labelItems.push({
        id: ex.id + '-lb' + i, feature: { type: 'excavation', id: ex.id },
        x: v.x, y: v.y, text: G.formatKShort(v.k),
        color: ex.bank === 'left' ? COLORS.left : COLORS.right, priority: 2
      }));
    }
    for (const sp of st.spoils) labelItems.push({
      id: sp.id + '-lb', feature: { type: 'spoil', id: sp.id },
      x: sp.centroid[0], y: sp.centroid[1], text: sp.name, color: COLORS.spoil, priority: 1
    });
    if (st.dam) labelItems.push({
      id: 'dam-lb', feature: { type: 'dam', id: 'dam' },
      x: (st.dam.p1[0] + st.dam.p2[0]) / 2, y: st.dam.p1[1],
      text: '坝轴线 ▏坝顶 ' + st.dam.crestZ + 'm', color: COLORS.dam, priority: 1
    });
    for (const c of st.contours) {
      if (c.level % 100 !== 0) continue;
      for (const ring of c.rings) {
        const mid = ring[Math.floor(ring.length / 2)];
        labelItems.push({
          id: c.id + '-lb', feature: { type: 'contour', id: c.id, level: c.level },
          x: mid[0], y: mid[1], text: c.level + '', color: COLORS.contourMajor, priority: 5
        });
      }
    }
  }

  // ---- 等高线 LOD：按当前缩放过滤小环（首次渲染像素坐标不可用时全量保留）----
  let zoomScale = 1;
  if (st._zoomInit) {
    const spanX = Math.max(1, st._zoomInit[1] - st._zoomInit[0]);
    zoomScale = 100 / spanX;
  }
  const pixelReady = (() => {
    try { return !!toPx([grid.xmin, grid.ymin]); } catch (e) { return false; }
  })();
  const contourData = [];
  if (layers.contours) {
    for (const c of st.contours) {
      const major = c.level % 100 === 0;
      if (zoomScale < 1.4 && !major) continue; // 全幅时只绘计曲线
      for (const ring of c.rings) {
        if (pixelReady) {
          const bb = ringBBox(ring);
          const pA = toPx([bb.minX, bb.minY]), pB = toPx([bb.maxX, bb.maxY]);
          if (!pA || !pB) continue;
          if (Math.abs(pB[0] - pA[0]) < 10 && Math.abs(pB[1] - pA[1]) < 10) continue;
        }
        contourData.push({ value: [ring[0][0], ring[0][1]], feature: { type: 'contour', id: c.id, level: c.level }, pts: ring, major });
      }
    }
  }

  // ---- 开挖面数据 ----
  const exData = layers.excavation ? st.excavations.map(ex => ({
    value: [ex.vertices[0].x, ex.vertices[0].y],
    feature: { type: 'excavation', id: ex.id }, ex
  })) : [];
  const spoilData = layers.spoil ? st.spoils.map(sp => ({
    value: sp.centroid, feature: { type: 'spoil', id: sp.id }, sp
  })) : [];
  const sightData = layers.sight ? st.sights.map(sl => ({
    value: sl.p0.slice(0, 2), feature: { type: 'sight', id: sl.id }, sl
  })) : [];

  // ---- 绘制中的临时要素 ----
  const draft = drawBuffer.length ? { mode: drawMode, pts: drawBuffer, sightDraft } : null;

  // 绘制模式下所有自定义系列静默：双击命中元素时 ECharts 不再构造 item 事件参数，规避系列重建的 getRawIndex 竞态
  const baseCustom = {
    type: 'custom', coordinateSystem: 'cartesian2d',
    animation: false, silent: !!drawMode, data: []
  };

  const option = {
    backgroundColor: 'transparent',
    animation: false,
    tooltip: {
      trigger: 'item', backgroundColor: 'rgba(16,26,42,.94)', borderColor: '#2c4263',
      textStyle: { color: '#d7e2f0', fontSize: 12 },
      formatter: (p) => {
        const f = p.data && p.data.feature;
        if (!f) return '';
        if (f.type === 'contour') return `等高线 <b>${f.level} m</b>`;
        if (f.type === 'excavation') {
          const ex = p.data.ex;
          return `<b>${ex.name}</b>（${BANK_NAME[ex.bank]}）<br/>开挖深度 ${ex.depth} m<br/>顶点 ${ex.vertices.length} 个<br/>桩号 ${G.formatKShort(ex.vertices[0].k)} ~ ${G.formatKShort(ex.vertices[ex.vertices.length - 1].k)}`;
        }
        if (f.type === 'spoil') {
          const sp = p.data.sp;
          return `<b>${sp.name}</b><br/>顶面高程 ${sp.topZ} m<br/>占地 ${(sp.area / 1e4).toFixed(2)} 万 m²`;
        }
        if (f.type === 'sight') {
          const sl = p.data.sl;
          return `<b>${sl.name}</b><br/>长度 ${sl.length} m<br/>状态：${sl.blocked ? `<span style="color:${COLORS.sightBlock}">被遮挡 ${(sl.blockedRatio * 100).toFixed(1)}%</span>` : '<span style="color:' + COLORS.sightOk + '">通视</span>'}`;
        }
        if (f.type === 'dam') return `<b>坝轴线</b><br/>坝顶高程 ${st.dam.crestZ} m`;
        return '';
      }
    },
    grid: { left: 60, right: 22, top: 34, bottom: 48 },
    xAxis: {
      type: 'value', name: 'x / m（横河向）', min: grid.xmin, max: grid.xmax,
      nameTextStyle: { color: '#8aa0bd' }, nameGap: 28,
      axisLine: { lineStyle: { color: '#3a557e' } }, axisLabel: { color: '#8aa0bd' },
      splitLine: { lineStyle: { color: 'rgba(60,90,130,.25)' } }
    },
    yAxis: {
      type: 'value', name: 'y / m（沿河谷·桩号，+下游）', min: grid.ymin, max: grid.ymax,
      nameTextStyle: { color: '#8aa0bd' }, nameGap: 30,
      axisLine: { lineStyle: { color: '#3a557e' } }, axisLabel: { color: '#8aa0bd' },
      splitLine: { lineStyle: { color: 'rgba(60,90,130,.25)' } }
    },
    dataZoom: st._zoomInit ? [{
      type: 'inside', xAxisIndex: 0, filterMode: 'none', start: st._zoomInit[0], end: st._zoomInit[1]
    }, {
      type: 'inside', yAxisIndex: 0, filterMode: 'none', start: st._zoomInit[2], end: st._zoomInit[3]
    }] : [
      { type: 'inside', xAxisIndex: 0, filterMode: 'none' },
      { type: 'inside', yAxisIndex: 0, filterMode: 'none' }
    ],
    series: []
  };
  delete st._zoomInit;

  // 系列 1：高程分层底图（单 image 元素，随 roam 自动重定位）
  if (layers.elevation && st._elevUrl) {
    option.series.push({
      ...baseCustom, z: -10, silent: true,
      data: [{ value: [grid.xmin, grid.ymin] }],
      renderItem: (params, api) => {
        const p0 = api.coord([grid.xmin, grid.ymax]);
        const p1 = api.coord([grid.xmax, grid.ymin]);
        return {
          type: 'image',
          shape: { x: p0[0], y: p0[1], width: p1[0] - p0[0], height: p1[1] - p0[1] },
          style: { image: st._elevUrl, opacity: 0.9 }
        };
      }
    });
  }

  // 系列 2：等高线
  option.series.push({
    ...baseCustom, z: 1, data: contourData,
    renderItem: (params, api) => {
      const d = contourData[params.dataIndex];
      const px = d.pts.map(p => api.coord(p));      const path = 'M' + px.map(p => p[0].toFixed(1) + ' ' + p[1].toFixed(1)).join('L');
      return {
        type: 'path',
        shape: { pathData: path, x: 0, y: 0 },
        style: {
          stroke: d.major ? COLORS.contourMajor : COLORS.contour,
          lineWidth: d.major ? 1.4 : 0.7, fill: 'none',
          opacity: d.major ? 0.95 : 0.6
        }
      };
    }
  });

  // 系列 3：地形点（LOD 抽稀）
  if (layers.points) {
    const stride = zoomScale > 3 ? 1 : zoomScale > 1.5 ? 2 : 4;
    const pts = [];
    for (let j = 0; j < grid.ys.length; j += stride)
      for (let i = 0; i < grid.xs.length; i += stride)
        pts.push({ value: [grid.xs[i], grid.ys[j], grid.z[j][i]] });
    option.series.push({
      type: 'scatter', coordinateSystem: 'cartesian2d', z: 2, animation: false,
      symbolSize: 2.5, itemStyle: { color: '#cfe0f4', opacity: 0.55 },
      data: pts, progressive: 4000, tooltip: { show: false }, silent: true
    });
  }

  // 系列 4：开挖面（条带 + 岸坡线 + 顶点）
  option.series.push({
    ...baseCustom, z: 4, data: exData,
    renderItem: (params, api) => {
      const { ex } = exData[params.dataIndex];
      const col = ex.bank === 'left' ? COLORS.left : COLORS.right;
      const selected = selKey === 'excavation:' + ex.id;
      const linePx = ex.vertices.map(v => api.coord([v.x, v.y]));
      const bandPx = ex.band.map(p => api.coord(p));
      const bandPath = 'M' + bandPx.map(p => p[0].toFixed(1) + ' ' + p[1].toFixed(1)).join('L') + 'Z';
      const linePath = 'M' + linePx.map(p => p[0].toFixed(1) + ' ' + p[1].toFixed(1)).join('L');
      const children = [
        { type: 'path', shape: { pathData: bandPath, x: 0, y: 0 }, style: { fill: col, opacity: 0.16 } },
        {
          type: 'path', shape: { pathData: linePath, x: 0, y: 0 },
          style: { stroke: col, lineWidth: selected ? 4.5 : 2.6, fill: 'none', shadowBlur: selected ? 12 : 0, shadowColor: col }
        }
      ];
      linePx.forEach(p => children.push({
        type: 'circle', shape: { cx: p[0], cy: p[1], r: selected ? 5 : 3.4 },
        style: { fill: col, stroke: '#0e1622', lineWidth: 1 }
      }));
      return { type: 'group', children };
    }
  });

  // 系列 5：坝轴线
  if (layers.dam && st.dam) {
    option.series.push({
      ...baseCustom, z: 5,
      data: [{ value: st.dam.p1, feature: { type: 'dam', id: 'dam' } }],
      renderItem: (params, api) => {
        const a = api.coord(st.dam.p1), b = api.coord(st.dam.p2);
        const selected = selKey === 'dam:dam';
        return {
          type: 'group',
          children: [
            { type: 'line', shape: { x1: a[0], y1: a[1], x2: b[0], y2: b[1] }, style: { stroke: COLORS.dam, lineWidth: selected ? 5 : 3.4, shadowBlur: selected ? 12 : 0, shadowColor: COLORS.dam } },
            { type: 'circle', shape: { cx: a[0], cy: a[1], r: 5 }, style: { fill: COLORS.dam } },
            { type: 'circle', shape: { cx: b[0], cy: b[1], r: 5 }, style: { fill: COLORS.dam } }
          ]
        };
      }
    });
  }

  // 系列 6：弃渣场
  option.series.push({
    ...baseCustom, z: 4, data: spoilData,
    renderItem: (params, api) => {
      const { sp } = spoilData[params.dataIndex];
      const selected = selKey === 'spoil:' + sp.id;
      const px = sp.polygon.map(p => api.coord(p));
      const path = 'M' + px.map(p => p[0].toFixed(1) + ' ' + p[1].toFixed(1)).join('L') + 'Z';
      const c = api.coord(sp.centroid);
      return {
        type: 'group',
        children: [
          { type: 'path', shape: { pathData: path, x: 0, y: 0 }, style: { fill: COLORS.spoil, opacity: 0.2, stroke: COLORS.spoil, lineWidth: selected ? 3.4 : 2 } },
          { type: 'rect', shape: { x: c[0] - 7, y: c[1] - 7, width: 14, height: 14, r: 3 }, style: { fill: COLORS.spoil, stroke: '#0e1622', lineWidth: 1.5, shadowBlur: selected ? 12 : 0, shadowColor: COLORS.spoil } }
        ]
      };
    }
  });

  // 系列 7：视线（绿/红 + 遮挡段加粗）
  option.series.push({
    ...baseCustom, z: 6, data: sightData,
    renderItem: (params, api) => {
      const { sl } = sightData[params.dataIndex];
      const selected = selKey === 'sight:' + sl.id;
      const children = [];
      // 全线（通视绿/含遮挡红虚线）
      const a = api.coord([sl.p0[0], sl.p0[1]]), b = api.coord([sl.p1[0], sl.p1[1]]);
      children.push({
        type: 'line',
        shape: { x1: a[0], y1: a[1], x2: b[0], y2: b[1] },
        style: { stroke: sl.blocked ? COLORS.sightBlock : COLORS.sightOk, lineWidth: selected ? 3 : 2, lineDash: [7, 5], opacity: 0.85 }
      });
      // 遮挡段落（平面位置，按 d 比例插值）
      if (sl.blocked) for (const seg of sl.segments) {
        const t0 = seg.dStart / sl.length, t1 = seg.dEnd / sl.length;
        const s0 = [G.lerp(sl.p0[0], sl.p1[0], t0), G.lerp(sl.p0[1], sl.p1[1], t0)];
        const s1 = [G.lerp(sl.p0[0], sl.p1[0], t1), G.lerp(sl.p0[1], sl.p1[1], t1)];
        const q0 = api.coord(s0), q1 = api.coord(s1);
        children.push({ type: 'line', shape: { x1: q0[0], y1: q0[1], x2: q1[0], y2: q1[1] }, style: { stroke: COLORS.sightBlock, lineWidth: 6, opacity: 0.55 } });
        if (seg.at) {
          const q = api.coord([seg.at.x, seg.at.y]);
          children.push({ type: 'circle', shape: { cx: q[0], cy: q[1], r: 6 }, style: { fill: COLORS.sightBlock, stroke: '#fff', lineWidth: 1 } });
        }
      }
      [sl.p0, sl.p1].forEach(p => {
        const q = api.coord([p[0], p[1]]);
        children.push({ type: 'circle', shape: { cx: q[0], cy: q[1], r: 5 }, style: { fill: '#fff', stroke: sl.blocked ? COLORS.sightBlock : COLORS.sightOk, lineWidth: 2 } });
      });
      return { type: 'group', children };
    }
  });

  // 系列 8：绘制预览
  if (draft) {
    option.series.push({
      ...baseCustom, z: 7, silent: true,
      data: [{ value: drawBuffer[0] || [0, 0] }],
      renderItem: () => {
        const children = [];
        const px = drawBuffer.map(p => toPx(p));
        if (px.length > 1) {
          const path = 'M' + px.map(p => p[0].toFixed(1) + ' ' + p[1].toFixed(1)).join('L');
          const col = drawMode === 'excavation-left' ? COLORS.left : drawMode === 'excavation-right' ? COLORS.right :
            drawMode === 'spoil' ? COLORS.spoil : drawMode === 'dam' ? COLORS.dam : COLORS.sightOk;
          children.push({ type: 'path', shape: { pathData: path, x: 0, y: 0 }, style: { stroke: col, lineWidth: 2.4, lineDash: [6, 4], fill: 'none' } });
        }
        px.forEach(p => children.push({ type: 'circle', shape: { cx: p[0], cy: p[1], r: 4 }, style: { fill: '#fff', stroke: '#1d3a5f', lineWidth: 1.5 } }));
        if (drawMode === 'sight' && sightDraft && sightDraft.p0 && !sightDraft.p1) {
          // 第二点提示
        }
        return { type: 'group', children };
      }
    });
  }

  // 系列 9：标注（每轮渲染重置占位表，实现屏幕空间防重叠）
  if (layers.labels && labelItems.length) {
    const labelData = labelItems.map((it, i) => ({ value: [it.x, it.y], feature: it.feature, label: it, idx: i }))
      .sort((a, b) => a.label.priority - b.label.priority);
    option.series.push({
      ...baseCustom, z: 8, silent: false,
      data: labelData,
      renderItem: (params, api) => {
        const d = labelData[params.dataIndex];
        if (d.idx === 0) params.context.occupied = new Set();
        const occupied = params.context.occupied || (params.context.occupied = new Set());
        const p = api.coord([d.label.x, d.label.y]);
        const cell = Math.round(p[0] / 58) + '_' + Math.round(p[1] / 26);
        if (occupied.has(cell)) return null;
        occupied.add(cell);
        const text = d.label.text;
        return {
          type: 'text',
          style: { text, font: '11px "Microsoft YaHei"', fill: d.label.color, backgroundColor: 'rgba(14,22,34,.72)', padding: [2, 5], borderColor: 'rgba(80,120,170,.35)', borderWidth: 1, borderRadius: 3 }
        };
      }
    });
  }

  return option;
}

/* ================= 右窗：剖面 / 视线 option ================= */
function buildProfileOption(st) {
  const sel = st.selection;
  let title = '坝轴线横河向地形剖面（y = 0）';
  let xs = [], ground = [], cut = null, markLine = null;

  if (sel && sel.type === 'excavation') {
    const ex = st.excavations.find(e => e.id === sel.id);
    if (ex) {
      title = ex.name + ' · 纵剖面（沿桩号）';
      xs = ex.vertices.map(v => v.k);
      ground = ex.vertices.map(v => [v.k, v.zg]);
      cut = ex.vertices.map(v => [v.k, v.zc]);
    }
  }
  if (!ground.length && st.dam) {
    const prof = G.terrainProfile(st.grid, [st.grid.xmin, 0], [st.grid.xmax, 0], 20);
    xs = prof.map(p => p.x);
    ground = prof.map(p => [p.x, p.z]);
    markLine = {
      symbol: 'none', lineStyle: { color: COLORS.dam, type: 'solid', width: 2 },
      label: { formatter: '坝顶 ' + st.dam.crestZ + 'm', color: COLORS.dam, position: 'insideEndTop' },
      data: [[{ coord: [st.dam.p1[0], st.dam.crestZ] }, { coord: [st.dam.p2[0], st.dam.crestZ] }]]
    };
  }

  const series = [{
    name: '原地面', type: 'line', data: ground, showSymbol: false, smooth: false,
    lineStyle: { color: '#9db8d8', width: 2 },
    areaStyle: { color: 'rgba(120,160,210,.12)' },
    markLine
  }];
  if (cut) series.push({
    name: '开挖底线', type: 'line', data: cut, showSymbol: false,
    lineStyle: { color: COLORS.right, width: 2.4, type: 'dashed' }
  });
  return {
    backgroundColor: 'transparent', animation: false,
    title: { text: title, left: 'center', top: 4, textStyle: { color: '#cdd9ea', fontSize: 12.5, fontWeight: 600 } },
    grid: { left: 58, right: 18, top: 42, bottom: 40 },
    tooltip: { trigger: 'axis', backgroundColor: 'rgba(16,26,42,.94)', borderColor: '#2c4263', textStyle: { color: '#d7e2f0', fontSize: 12 } },
    legend: cut ? { top: 24, textStyle: { color: '#8aa0bd', fontSize: 11 } } : { show: false },
    xAxis: { type: 'value', name: sel && sel.type === 'excavation' ? '桩号 y / m' : 'x / m', nameTextStyle: { color: '#8aa0bd' }, axisLabel: { color: '#8aa0bd' }, axisLine: { lineStyle: { color: '#3a557e' } }, splitLine: { lineStyle: { color: 'rgba(60,90,130,.2)' } } },
    yAxis: { type: 'value', name: '高程 / m', nameTextStyle: { color: '#8aa0bd' }, scale: true, axisLabel: { color: '#8aa0bd' }, axisLine: { lineStyle: { color: '#3a557e' } }, splitLine: { lineStyle: { color: 'rgba(60,90,130,.2)' } } },
    series
  };
}

function buildSightChartOption(sl) {
  if (!sl) return null;
  const ground = sl.samples.map(s => [s.d, s.ground]);
  const sight = sl.samples.map(s => [s.d, s.sightZ]);
  const markAreas = sl.segments.map(seg => ([
    { xAxis: seg.dStart, itemStyle: { color: 'rgba(255,107,107,.16)' } },
    { xAxis: seg.dEnd }
  ]));
  return {
    backgroundColor: 'transparent', animation: false,
    title: { text: sl.name + ' · 视线校核剖面', left: 'center', top: 4, textStyle: { color: '#cdd9ea', fontSize: 12.5, fontWeight: 600 } },
    grid: { left: 58, right: 18, top: 42, bottom: 40 },
    tooltip: { trigger: 'axis', backgroundColor: 'rgba(16,26,42,.94)', borderColor: '#2c4263', textStyle: { color: '#d7e2f0', fontSize: 12 } },
    xAxis: { type: 'value', name: '水平距离 / m', nameTextStyle: { color: '#8aa0bd' }, axisLabel: { color: '#8aa0bd' }, axisLine: { lineStyle: { color: '#3a557e' } }, splitLine: { lineStyle: { color: 'rgba(60,90,130,.2)' } } },
    yAxis: { type: 'value', name: '高程 / m', scale: true, nameTextStyle: { color: '#8aa0bd' }, axisLabel: { color: '#8aa0bd' }, axisLine: { lineStyle: { color: '#3a557e' } }, splitLine: { lineStyle: { color: 'rgba(60,90,130,.2)' } } },
    series: [
      {
        name: '原地面', type: 'line', data: ground, showSymbol: false,
        lineStyle: { color: '#9db8d8', width: 2 }, areaStyle: { color: 'rgba(120,160,210,.1)' },
        markArea: { silent: true, data: markAreas }
      },
      { name: '视线', type: 'line', data: sight, showSymbol: false, lineStyle: { color: sl.blocked ? COLORS.sightBlock : COLORS.sightOk, width: 2.4, type: 'dashed' } }
    ]
  };
}

/* ================= 3D 视图 option（echarts-gl） ================= */
function build3DOption(st) {
  const { grid } = st;
  const surfaceData = [];
  for (let j = 0; j < grid.ys.length; j++)
    for (let i = 0; i < grid.xs.length; i++)
      surfaceData.push([grid.xs[i], grid.ys[j], grid.z[j][i]]);
  const line3d = (pts3d, color, width) => ({
    type: 'line3D', coordinateSystem: 'cartesian3D',
    lineStyle: { color, width: width || 4 },
    data: pts3d
  });
  const series = [{
    type: 'surface', coordinateSystem: 'cartesian3D', wireframe: { show: false },
    shading: 'color', gridSize: 1, data: surfaceData,
    itemStyle: { opacity: 0.95 }
  }];
  if (st.layers.excavation) for (const ex of st.excavations) {
    const pts = ex.vertices.map(v => [v.x, v.y, G.bilinear(grid, v.x, v.y) + 4]);
    series.push(line3d(pts, ex.bank === 'left' ? COLORS.left : COLORS.right, 5));
  }
  if (st.layers.dam && st.dam) {
    series.push(line3d([[st.dam.p1[0], st.dam.p1[1], st.dam.crestZ], [st.dam.p2[0], st.dam.p2[1], st.dam.crestZ]], COLORS.dam, 6));
  }
  if (st.layers.spoil) for (const sp of st.spoils) {
    const pts = sp.polygon.concat([sp.polygon[0]]).map(p => [p[0], p[1], sp.topZ]);
    series.push(line3d(pts, COLORS.spoil, 5));
    series.push({
      type: 'scatter3D', coordinateSystem: 'cartesian3D', symbolSize: 14,
      itemStyle: { color: COLORS.spoil }, data: [[sp.centroid[0], sp.centroid[1], sp.topZ]]
    });
  }
  if (st.layers.sight) for (const sl of st.sights) {
    series.push(line3d([[...sl.p0], [...sl.p1]], sl.blocked ? COLORS.sightBlock : COLORS.sightOk, 4));
  }
  return {
    backgroundColor: 'transparent', animation: false,
    visualMap: {
      show: true, min: grid.zmin, max: grid.zmax, dimension: 2, calculable: true,
      textStyle: { color: '#8aa0bd' }, left: 8, bottom: 40, itemHeight: 120,
      inRange: { color: G.BAND_PALETTE }
    },
    xAxis3D: { type: 'value', name: 'x', min: grid.xmin, max: grid.xmax, axisLabel: { color: '#8aa0bd' } },
    yAxis3D: { type: 'value', name: 'y', min: grid.ymin, max: grid.ymax, axisLabel: { color: '#8aa0bd' } },
    zAxis3D: { type: 'value', name: '高程', min: Math.floor(grid.zmin / 100) * 100, axisLabel: { color: '#8aa0bd' } },
    grid3D: {
      boxWidth: 110, boxDepth: 150, boxHeight: 46, viewControl: { alpha: 34, beta: 210, distance: 165, rotateSensitivity: 1.2 },
      light: { main: { intensity: 1.25, shadow: false }, ambient: { intensity: 0.55 } },
      environment: '#0e1622', axisPointer: { show: false }
    },
    series
  };
}

/* ================= 左侧面板 ================= */
function LeftPanel(props) {
  const { st, setLayer, select, setDrawMode, drawControls, centerOnChainage } = props;
  const layerDefs = [
    ['elevation', '高程分层底图'], ['contours', '等高线'], ['points', '地形测点'],
    ['excavation', '开挖面/开挖线'], ['dam', '坝轴线'], ['spoil', '弃渣场'], ['sight', '视线'], ['labels', '标注与桩号']
  ];
  const selKey = st.selection ? st.selection.type + ':' + st.selection.id : '';
  return (
    <div className="panel-left">
      <div className="lp-section">
        <div className="lp-head">图层控制</div>
        <div className="lp-group">
          {layerDefs.map(([k, name]) => (
            <label className="layer-toggle" key={k}>
              <input type="checkbox" checked={!!st.layers[k]} onChange={() => setLayer(k)} />
              <span>{name}</span>
            </label>
          ))}
          {st.layers.elevation && (
            <div className="band-slider">
              <span style={{ color: 'var(--fg-faint)', fontSize: 11 }}>分层步距 {st.bandStep} m</span>
              <input type="range" min="20" max="200" step="20" value={st.bandStep}
                onChange={(e) => drawControls.setBand(+e.target.value)} />
              <div className="vals"><span>细 20m</span><span>粗 200m</span></div>
            </div>
          )}
        </div>
      </div>

      <div className="lp-section">
        <div className="lp-head">
          岸坡开挖线
          <button className="mini-btn" onClick={() => setDrawMode('excavation-left')}>＋ 新增</button>
        </div>
        <div className="lp-group">
          {st.excavations.length === 0 && <div className="empty-hint">暂无开挖线<br />点击「新增」在图上勾绘</div>}
          {st.excavations.map(ex => (
            <div key={ex.id} className={'lp-row' + (selKey === 'excavation:' + ex.id ? ' selected' : '')}
              onClick={() => select({ type: 'excavation', id: ex.id })}>
              <span className="swatch" style={{ background: ex.bank === 'left' ? COLORS.left : COLORS.right }} />
              <span className="label">{ex.name}</span>
              <span className="meta">{BANK_NAME[ex.bank]} · {ex.depth}m</span>
              <button className="mini-btn danger" title="删除"
                onClick={(e) => { e.stopPropagation(); drawControls.delFeature('excavation', ex.id); }}>×</button>
            </div>
          ))}
        </div>
      </div>

      <div className="lp-section">
        <div className="lp-head">弃渣场 / 坝轴线 / 视线</div>
        <div className="lp-group">
          {st.spoils.map(sp => (
            <div key={sp.id} className={'lp-row' + (selKey === 'spoil:' + sp.id ? ' selected' : '')}
              onClick={() => select({ type: 'spoil', id: sp.id })}>
              <span className="swatch" style={{ background: COLORS.spoil }} />
              <span className="label">{sp.name}</span>
              <span className="meta">{(sp.area / 1e4).toFixed(1)}万m²</span>
              <button className="mini-btn danger" onClick={(e) => { e.stopPropagation(); drawControls.delFeature('spoil', sp.id); }}>×</button>
            </div>
          ))}
          {st.dam && (
            <div className={'lp-row' + (selKey === 'dam:dam' ? ' selected' : '')} onClick={() => select({ type: 'dam', id: 'dam' })}>
              <span className="swatch" style={{ background: COLORS.dam }} />
              <span className="label">坝轴线（坝顶 {st.dam.crestZ}m）</span>
            </div>
          )}
          {st.sights.map(sl => (
            <div key={sl.id} className={'lp-row' + (selKey === 'sight:' + sl.id ? ' selected' : '')}
              onClick={() => { select({ type: 'sight', id: sl.id }); drawControls.setTab('sight'); }}>
              <span className="swatch" style={{ background: sl.blocked ? COLORS.sightBlock : COLORS.sightOk }} />
              <span className="label">{sl.name}</span>
              <span className="meta">{sl.blocked ? '遮挡' : '通视'}</span>
              <button className="mini-btn danger" onClick={(e) => { e.stopPropagation(); drawControls.delFeature('sight', sl.id); }}>×</button>
            </div>
          ))}
        </div>
      </div>

      <div className="lp-section">
        <div className="lp-head">桩号列表（点击定位）</div>
        <div className="lp-group" style={{ maxHeight: 240, overflowY: 'auto' }}>
          {st.excavations.flatMap(ex => ex.vertices.map((v, i) => (
            <div key={ex.id + '-k' + i} className="lp-row chain-item"
              onClick={() => { select({ type: 'excavation', id: ex.id }); centerOnChainage(v.y); }}>
              <span className="k">{G.formatKShort(v.k)}</span>
              <span className="label" style={{ flex: 'none' }}>{BANK_NAME[ex.bank]}{i + 1}#点</span>
              <span className="meta">{v.zg.toFixed(0)}→{v.zc.toFixed(0)}m</span>
            </div>
          )))}
          {st.excavations.length === 0 && <div className="empty-hint">暂无桩号</div>}
        </div>
      </div>
    </div>
  );
}

/* ================= 右侧面板 ================= */
function RightPanel(props) {
  const { st, select, drawControls } = props;
  const [tab, setTab] = [st.rightTab, drawControls.setTab];
  const selSight = st.selection && st.selection.type === 'sight' ? st.sights.find(s => s.id === st.selection.id) : null;
  const shownSight = selSight || st.sights[0] || null;

  return (
    <div className="panel-right">
      <div className="rp-tabs">
        <div className={'rp-tab' + (tab === 'profile' ? ' active' : '')} onClick={() => setTab('profile')}>剖面校核</div>
        <div className={'rp-tab' + (tab === 'sight' ? ' active' : '')} onClick={() => setTab('sight')}>视线校核（{st.sights.length}）</div>
      </div>
      <div className="rp-body">
        {tab === 'profile' && (
          <div>
            <div id="profileChart" className="rp-chart tall"></div>
            <div className="rp-card">
              <h4>当前选中要素</h4>
              {!st.selection && <div className="kv"><span>未选中</span><b>显示坝轴线横剖面</b></div>}
              {st.selection && st.selection.type === 'excavation' && (() => {
                const ex = st.excavations.find(e => e.id === st.selection.id);
                return ex && (<div>
                  <div className="kv"><span>{ex.name}（{BANK_NAME[ex.bank]}）</span><b>{ex.vertices.length} 个顶点</b></div>
                  <div className="kv"><span>桩号范围</span><b>{G.formatKShort(ex.vertices[0].k)} ~ {G.formatKShort(ex.vertices[ex.vertices.length - 1].k)}</b></div>
                  <div className="kv"><span>开挖深度</span>
                    <b><input type="text" style={{ width: 64, textAlign: 'right' }} value={ex.depth}
                      onChange={(e) => drawControls.updateDepth(ex.id, +e.target.value)} /> m</b></div>
                </div>);
              })()}
              {st.selection && st.selection.type === 'spoil' && (() => {
                const sp = st.spoils.find(s => s.id === st.selection.id);
                return sp && (<div>
                  <div className="kv"><span>{sp.name}</span><b>顶面 {sp.topZ}m</b></div>
                  <div className="kv"><span>占地面积</span><b>{(sp.area / 1e4).toFixed(2)} 万 m²</b></div>
                  <div className="kv"><span>质心桩号</span><b>{G.formatChainage(sp.centroid[1])}</b></div>
                </div>);
              })()}
              {st.selection && st.selection.type === 'dam' && st.dam && (
                <div className="kv"><span>坝顶高程</span>
                  <b><input type="text" style={{ width: 70, textAlign: 'right' }} value={st.dam.crestZ}
                    onChange={(e) => drawControls.updateDam({ crestZ: +e.target.value })} /> m</b></div>
              )}
              {st.selection && st.selection.type === 'contour' && (
                <div className="kv"><span>等高线高程</span><b>{st.selection.level} m</b></div>
              )}
            </div>
          </div>
        )}

        {tab === 'sight' && (
          <div>
            {st.sights.length === 0 && <div className="empty-hint">暂无视线<br />点击顶部「⑤ 拉视线」在图上选取两点</div>}
            {st.sights.map(sl => (
              <div key={sl.id} className="rp-card" style={{ borderColor: st.selection && st.selection.id === sl.id ? 'var(--accent)' : 'var(--border)' }}
                onClick={() => select({ type: 'sight', id: sl.id })}>
                <h4>
                  <span style={{ cursor: 'pointer' }}>{sl.name}</span>
                  <span className={'tag ' + (sl.blocked ? 'block' : 'clear')}>{sl.blocked ? '被遮挡' : '通视'}</span>
                </h4>
                <div className="kv"><span>视线长度</span><b>{sl.length} m</b></div>
                <div className="kv"><span>起 / 终点高程</span><b>{sl.p0[2].toFixed(1)} → {sl.p1[2].toFixed(1)} m</b></div>
                <div className="kv"><span>安全净空</span>
                  <b><input type="text" style={{ width: 56, textAlign: 'right' }} value={sl.clearance}
                    onChange={(e) => drawControls.updateSight(sl.id, { clearance: +e.target.value || 0 })} /> m</b></div>
                {sl.blocked && sl.segments.map((seg, i) => (
                  <div key={i} className="seg-item">
                    <div>遮挡段 {i + 1} · 桩号区间</div>
                    <div className="kv"><b>{G.formatChainage(seg.kStart)} ~ {G.formatChainage(seg.kEnd)}</b></div>
                    <div className="kv"><span>水平距离 {seg.dStart.toFixed(0)}~{seg.dEnd.toFixed(0)}m · 最大入岩 {seg.maxPenetration}m</span></div>
                  </div>
                ))}
                <div style={{ display: 'flex', gap: 8, marginTop: 6 }}>
                  <button className="mini-btn" onClick={(e) => { e.stopPropagation(); drawControls.editSightZ(sl, 'p0'); }}>改起点高程</button>
                  <button className="mini-btn" onClick={(e) => { e.stopPropagation(); drawControls.editSightZ(sl, 'p1'); }}>改终点高程</button>
                  <button className="mini-btn danger" style={{ marginLeft: 'auto' }}
                    onClick={(e) => { e.stopPropagation(); drawControls.delFeature('sight', sl.id); }}>删除</button>
                </div>
              </div>
            ))}
            <div id="sightChart" className="rp-chart tall" style={{ display: shownSight ? 'block' : 'none' }}></div>
          </div>
        )}
      </div>
    </div>
  );
}

/* ================= 帮助 / 快照弹窗 ================= */
function HelpModal({ onClose }) {
  const funcs = [
    ['① 载入地形点与等高线', '工具栏「载入地形点」支持 CSV/TSV（表头 X,Y,Z 或无表头三列），自动构建规则网格并补洞；「等高线 GeoJSON」可导入 LineString 等高线。打开默认载入程序生成的示例坝址。'],
    ['② 生成开挖面', '「开挖面」选择左岸（青）/右岸（橙），图上单击勾绘开挖线、双击结束，按设定深度自动生成开挖面条带与开挖底线，右窗出纵剖面。'],
    ['③ 叠加坝轴线', '「坝轴线」在图上点两点，可在右窗修改坝顶高程；横剖面中同步显示坝顶线。'],
    ['④ 画弃渣场范围', '「弃渣场」勾绘闭合多边形，自动算占地面积、质心桩号与顶面高程（地面均值+堆渣高度）。'],
    ['⑤ 拉视线查遮挡', '「拉视线」点选起终点（默认贴地面，可在右窗改高程与净空），自动输出通视/遮挡结论、遮挡段桩号区间与最大入岩深度。'],
    ['⑥ 按高程分层看', '左栏开关高程分层底图，滑块调分层步距 20~200m；配合等高线计曲线/首曲线自动 LOD。'],
    ['⑦ 缩放平移浏览', '滚轮缩放、右键/双指平移；右上角可切 3D 鸟瞰并旋转；右下按钮复位视图。万级测点按缩放级别抽稀保持流畅。'],
    ['⑧ 标注开挖线与桩号', '开挖顶点标注 K 桩号，标注在缩放后按屏幕网格自动避让，不重叠；等高线计曲线带高程注记。'],
    ['⑨ 多视图选中联动', '左栏列表、中部主图、右窗剖面/视线卡三处选中同一要素同步高亮；桩号列表点击可平移定位。'],
    ['⑩ 保存查看状态', '「保存状态」存浏览器快照（可随时恢复）或导出 JSON 给同事；同事用「导入状态」打开即可接着看。']
  ];
  return (
    <div className="modal-mask" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <span className="close-x" onClick={onClose}>×</span>
        <h3>使用说明 · 十项功能与桩号约定</h3>
        <table>
          <tbody>{funcs.map(([n, d]) => (
            <tr key={n}><td className="func-name">{n}</td><td>{d}</td></tr>
          ))}</tbody>
        </table>
        <p style={{ color: 'var(--fg-dim)', fontSize: 12, marginTop: 14, lineHeight: 1.8 }}>
          <b>坐标与桩号</b>：x 为横河向（左岸为负、右岸为正），y 沿河谷方向，坝轴线 y=0，下游为正、上游为负；桩号 K 按 |y| 计，如 K0+420（下游）。<br />
          <b>推演示例</b>：默认视线「坝顶 → 1#弃渣场」被下游山脊遮挡，遮挡段落在 K0+375.7~K0+559.1，可据此判断是否挪动弃渣场。
        </p>
      </div>
    </div>
  );
}

function SnapModal({ snapshots, onLoad, onDelete, onClose }) {
  return (
    <div className="modal-mask" onClick={onClose}>
      <div className="modal" style={{ width: 520 }} onClick={(e) => e.stopPropagation()}>
        <span className="close-x" onClick={onClose}>×</span>
        <h3>本地查看状态快照</h3>
        {snapshots.length === 0 && <div className="empty-hint">暂无快照，点击顶部「⑩ 保存状态」</div>}
        {snapshots.map(s => (
          <div key={s.id} className="snap-row">
            <span className="snap-name">{s.projectName}</span>
            <span className="snap-time">{new Date(s.savedAt).toLocaleString('zh-CN')}</span>
            <button className="mini-btn" onClick={() => onLoad(s)}>恢复</button>
            <button className="mini-btn danger" onClick={() => onDelete(s.id)}>删除</button>
          </div>
        ))}
      </div>
    </div>
  );
}

/* ================= App 根组件 ================= */
function App() {
  const sample = useMemo(() => G.generateSampleProject(), []);
  const [st, setSt] = useState({
    projectName: sample.meta.name,
    grid: sample.grid, contours: sample.contours,
    excavations: sample.excavations, dam: sample.dam, spoils: sample.spoils, sights: sample.sights,
    layers: { ...DEFAULT_LAYERS }, bandStep: 100,
    drawMode: null, drawBuffer: [], sightDraft: {}, drawDepth: 25, drawCrest: 950,
    selection: null, rightTab: 'profile', viewMode: 'plan',
    bandStep: 100, elevVersion: 0
  });
  const [toasts, setToasts] = useState([]);
  const [snapshots, setSnapshots] = useState([]);
  const stRef = useRef(st); stRef.current = st;
  const chartRef = useRef(null), chart3dRef = useRef(null);
  const elevCanvasRef = useRef(null), elevUrlRef = useRef(null);
  const rebuildTimer = useRef(null), lastDbl = useRef(0);
  const fileCsv = useRef(null), fileGeo = useRef(null), fileSnap = useRef(null);
  const [showHelp, setShowHelp] = useState(false);
  const [showSnap, setShowSnap] = useState(false);
  const [glOk, setGlOk] = useState(true);

  const toast = useCallback((text, type) => {
    const id = uid('t');
    setToasts(ts => [...ts, { id, text, type: type || 'info' }]);
    setTimeout(() => setToasts(ts => ts.filter(t => t.id !== id)), 5200);
  }, []);

  /* ---------- 高程分层底图 ---------- */
  useEffect(() => {
    if (!st.layers.elevation) { elevUrlRef.current = null; return; }
    const c = document.createElement('canvas');
    c.width = 720; c.height = 720;
    G.renderElevationOverlay(c, st.grid, st.bandStep, 0.62);
    elevUrlRef.current = c.toDataURL();
    setSt(s => ({ ...s, elevVersion: s.elevVersion + 1 }));
  }, [st.layers.elevation, st.bandStep, st.grid]);

  /* ---------- 快照列表 ---------- */
  useEffect(() => {
    try { setSnapshots(JSON.parse(localStorage.getItem('damSnapshots') || '[]')); } catch (e) { }
  }, []);

  /* ---------- 主图刷新（保留当前缩放/平移窗口） ---------- */
  const refreshMain = useCallback(() => {
    const chart = chartRef.current;
    if (!chart) return;
    let zoomInit = null;
    try {
      const dz = chart.getOption().dataZoom;
      if (dz && dz.length === 2 && dz[0].start != null) zoomInit = [dz[0].start, dz[0].end, dz[1].start, dz[1].end];
    } catch (e) { /* 首次无 dataZoom */ }
    chart.setOption(buildMainOption({ ...stRef.current, _elevUrl: elevUrlRef.current, _zoomInit: zoomInit }, chart, toast),
      { notMerge: true, lazyUpdate: true });
  }, [toast]);

  /* ---------- 主图初始化与事件 ---------- */
  useEffect(() => {
    const chart = echarts.init(document.getElementById('mainChart'), null, { renderer: 'canvas' });
    chartRef.current = chart;
    const zr = chart.getZr();

    chart.on('click', (params) => {
      const s = stRef.current;
      if (s.drawMode) return; // 绘制模式交给 zr
      try {
        const f = params && params.data && params.data.feature;
        if (f) setSt(x => ({ ...x, selection: f }));
      } catch (e) { /* notMerge 重建期间的陈旧事件，忽略 */ }
    });

    zr.on('click', (e) => {
      const s = stRef.current;
      if (!s.drawMode) return;
      // 双击结束时浏览器会先派发 click，用时间窗丢弃重复点
      if (Date.now() - lastDbl.current < 480) return;
      try {
        const pt = chart.convertFromPixel({ seriesIndex: 0 }, [e.offsetX, e.offsetY]);
        if (!pt) return;
        handleDrawClick(pt);
      } catch (err) { /* 视图重建竞态，忽略本次取点 */ }
    });
    zr.on('dblclick', () => {
      const s = stRef.current;
      if (s.drawMode && (s.drawMode === 'excavation-left' || s.drawMode === 'excavation-right' || s.drawMode === 'spoil')) {
        lastDbl.current = Date.now();
        const mode = s.drawMode, pts = s.drawBuffer.slice();
        // 先退出绘制模式（移除可命中预览系列），事件栈外再提交要素
        setSt(x => ({ ...x, drawMode: null, drawBuffer: [] }));
        setTimeout(() => finishDraw(mode, pts), 0);
      }
    });
    zr.on('mousemove', (e) => {
      const badge = document.getElementById('coordBadge');
      if (!badge) return;
      const s = stRef.current;
      const pt = chart.convertFromPixel({ seriesIndex: 0 }, [e.offsetX, e.offsetY]);
      if (!pt) { badge.textContent = ''; return; }
      const z = G.bilinear(s.grid, pt[0], pt[1]);
      badge.innerHTML = `x <b>${pt[0].toFixed(0)}</b> m　y <b>${pt[1].toFixed(0)}</b> m　${G.formatChainage(pt[1])}　地面高程 <b>${z ? z.toFixed(1) : '—'}</b> m`;
    });
    chart.on('dataZoom', () => {
      clearTimeout(rebuildTimer.current);
      rebuildTimer.current = setTimeout(() => refreshMain(), 140);
    });

    const ro = new ResizeObserver(() => chart.resize());
    ro.observe(document.getElementById('mainChart'));
    return () => { ro.disconnect(); chart.dispose(); };
    // eslint-disable-next-line
  }, []);

  /* ---------- 主图 option 同步（保留缩放窗口） ---------- */
  useEffect(() => {
    if (st.viewMode !== 'plan') return;
    refreshMain();
  }, [st, st.elevVersion, st.viewMode, refreshMain]);

  /* ---------- 右窗两个图表 ---------- */
  useEffect(() => {
    if (st.rightTab !== 'profile') return;
    const el = document.getElementById('profileChart');
    if (!el) return;
    const c = echarts.getInstanceByDom(el) || echarts.init(el);
    c.setOption(buildProfileOption(st), { notMerge: true });
  }, [st.rightTab, st.selection, st.excavations, st.dam, st.grid]);

  useEffect(() => {
    if (st.rightTab !== 'sight') return;
    const el = document.getElementById('sightChart');
    if (!el) return;
    const c = echarts.getInstanceByDom(el) || echarts.init(el);
    const sel = st.selection && st.selection.type === 'sight' ? st.sights.find(x => x.id === st.selection.id) : st.sights[0];
    if (!sel) { c.clear(); return; }
    c.setOption(buildSightChartOption(sel), { notMerge: true });
  }, [st.rightTab, st.selection, st.sights]);

  /* ---------- 3D ---------- */
  useEffect(() => {
    if (st.viewMode !== '3d') return;
    const el = document.getElementById('chart3d');
    if (!el) return;
    let c = echarts.getInstanceByDom(el);
    try {
      if (!c) c = echarts.init(el);
      c.setOption(build3DOption(st), { notMerge: true });
      // 确认 surface 系列真正注册成功，否则视为 gl 未加载
      const ok3d = c.getOption().series.some(s => s.type === 'surface' || String(s.type).endsWith('3D') || String(s.type) === 'lines3D');
      if (!ok3d) throw new Error('surface series unavailable');
      chart3dRef.current = c;
      const ro = new ResizeObserver(() => c.resize());
      ro.observe(el);
      return () => ro.disconnect();
    } catch (err) {
      setGlOk(false);
      toast('3D 组件（echarts-gl）加载失败，已保持二维视图：' + err.message, 'danger');
      setSt(s => ({ ...s, viewMode: 'plan' }));
    }
  }, [st.viewMode]);

  useEffect(() => {
    if (st.viewMode !== '3d' || !chart3dRef.current) return;
    try { chart3dRef.current.setOption(build3DOption(st), { notMerge: true, lazyUpdate: true }); } catch (e) { /* 3D 同步失败静默，主视图不受影响 */ }
  }, [st.excavations, st.spoils, st.sights, st.dam, st.layers]);

  /* ================= 绘制与要素操作 ================= */
  const select = (f) => setSt(s => ({ ...s, selection: f }));

  const setDrawMode = (mode) => {
    setSt(s => ({ ...s, drawMode: mode, drawBuffer: [], sightDraft: {}, selection: null }));
    const hints = {
      'excavation-left': '左岸开挖线：单击添加顶点，双击结束（Esc 取消）',
      'excavation-right': '右岸开挖线：单击添加顶点，双击结束（Esc 取消）',
      dam: '坝轴线：单击选择两个端点',
      spoil: '弃渣场：单击勾绘边界，双击闭合（至少 3 点）',
      sight: '拉视线：先点起点，再点终点（高程可在右窗修改）'
    };
    if (mode) toast(hints[mode], 'info');
  };

  function handleDrawClick(pt) {
    const s = stRef.current;
    if (s.drawMode === 'sight') {
      const z0 = G.bilinear(s.grid, pt[0], pt[1]);
      if (!s.sightDraft || !s.sightDraft.p0) {
        setSt(x => ({ ...x, sightDraft: { p0: [pt[0], pt[1], +z0.toFixed(1)] } }));
        toast('起点已选（贴地面 ' + z0.toFixed(1) + 'm），再点终点', 'info');
      } else {
        const p0 = s.sightDraft.p0;
        const p1 = [pt[0], pt[1], +z0.toFixed(1)];
        finishSight(p0, p1);
      }
      return;
    }
    if (s.drawMode === 'dam') {
      if (s.drawBuffer.length === 0) { setSt(x => ({ ...x, drawBuffer: [pt] })); return; }
      const dam = { id: 'dam', p1: s.drawBuffer[0], p2: pt, crestZ: s.drawCrest, width: 18 };
      commitAfterEvent(x => ({ ...x, dam, drawMode: null, drawBuffer: [], selection: { type: 'dam', id: 'dam' } }));
      toast('坝轴线已生成，坝顶高程 ' + dam.crestZ + 'm（右窗可改）', 'success');
      return;
    }
    setSt(x => ({ ...x, drawBuffer: [...x.drawBuffer, pt] }));
  }

  // 将结束绘制类的状态更新推迟到当前 zr 事件派发栈之后，
  // 避免 notMerge 重建系列时 ECharts 仍在为旧系列构造 tooltip 参数（getRawIndex 竞态）
  const commitAfterEvent = (updater) => setTimeout(() => setSt(updater), 0);

  // mode/pts 由 dblclick 回调在退出绘制模式前快照传入
  function finishDraw(modeArg, ptsArg) {
    const s = stRef.current;
    const mode = modeArg != null ? modeArg : s.drawMode;
    const pts = ptsArg != null ? ptsArg : s.drawBuffer;
    if (mode === 'spoil') {
      if (pts.length < 3) { toast('弃渣场至少需要 3 个点', 'warn'); return; }
      const ring = pts.map(p => [+p[0].toFixed(1), +p[1].toFixed(1)]);
      const c = G.centroid(ring);
      const mg = G.meanGroundInside(s.grid, ring);
      const id = uid('sp');
      const sp = { id, name: (s.spoils.length + 1) + '# 弃渣场', polygon: ring, centroid: c, topZ: +(mg + 28).toFixed(1), fillHeight: 28, area: G.polygonArea(ring) };
      setSt(x => ({ ...x, spoils: [...x.spoils, sp], selection: { type: 'spoil', id } }));
      toast('弃渣场已勾绘：占地 ' + (sp.area / 1e4).toFixed(2) + ' 万m²，顶面 ' + sp.topZ + 'm', 'success');
      return;
    }
    if (mode === 'excavation-left' || mode === 'excavation-right') {
      if (pts.length < 2) { toast('开挖线至少需要 2 个点', 'warn'); return; }
      const bank = mode === 'excavation-left' ? 'left' : 'right';
      const id = uid('ex');
      const line2d = pts.map(p => [+p[0].toFixed(1), +p[1].toFixed(1)]);
      const ex = G.buildExcavation(id, bank, BANK_NAME[bank] + '开挖线 ' + (s.excavations.filter(e => e.bank === bank).length + 1), line2d, s.grid, s.drawDepth);
      setSt(x => ({ ...x, excavations: [...x.excavations, ex], selection: { type: 'excavation', id } }));
      toast(ex.name + ' 已生成，深度 ' + ex.depth + 'm，右窗查看纵剖面', 'success');
      return;
    }
  }

  function finishSight(p0, p1) {
    const s = stRef.current;
    const id = uid('sl');
    const r = G.analyzeSightline(s.grid, p0, p1, { clearance: 2 });
    const name = '视线 ' + (s.sights.length + 1);
    const sl = { ...r, id, name };
    commitAfterEvent(x => ({ ...x, sights: [...x.sights, sl], drawMode: null, sightDraft: {}, selection: { type: 'sight', id }, rightTab: 'sight' }));
    if (sl.blocked) {
      const seg = sl.segments[0];
      toast(`【视线校核】${name} 被中间山体遮挡，遮挡段 ${G.formatChainage(seg.kStart)} ~ ${G.formatChainage(seg.kEnd)}，最大入岩 ${seg.maxPenetration}m，建议评估弃渣场移位或抬高观察点`, 'danger');
    } else {
      toast(`【视线校核】${name} 全程通视（长度 ${sl.length}m）`, 'success');
    }
  }

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape') setSt(s => ({ ...s, drawMode: null, drawBuffer: [], sightDraft: {} }));
      if (e.key === 'Enter' && stRef.current.drawMode) finishDraw();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  /* ---------- 要素编辑 ---------- */
  const drawControls = {
    setTab: (t) => setSt(s => ({ ...s, rightTab: t })),
    setBand: (v) => setSt(s => ({ ...s, bandStep: v })),
    setDrawDepth: (v) => setSt(s => ({ ...s, drawDepth: +v || 0 })),
    setDrawCrest: (v) => setSt(s => ({ ...s, drawCrest: +v || 0 })),
    delFeature: (type, id) => setSt(s => {
      if (type === 'excavation') return { ...s, excavations: s.excavations.filter(e => e.id !== id), selection: null };
      if (type === 'spoil') return { ...s, spoils: s.spoils.filter(x => x.id !== id), selection: null };
      if (type === 'sight') return { ...s, sights: s.sights.filter(x => x.id !== id), selection: null };
      return s;
    }),
    updateDepth: (id, depth) => setSt(s => ({
      ...s,
      excavations: s.excavations.map(e => e.id === id ? G.buildExcavation(e.id, e.bank, e.name, e.vertices.map(v => [v.x, v.y]), s.grid, depth) : e)
    })),
    updateDam: (patch) => setSt(s => ({ ...s, dam: { ...s.dam, ...patch } })),
    updateSight: (id, patch) => setSt(s => ({
      ...s,
      sights: s.sights.map(sl => {
        if (sl.id !== id) return sl;
        const next = { ...sl, ...patch };
        const r = G.analyzeSightline(s.grid, next.p0, next.p1, { clearance: next.clearance });
        return { ...r, id: sl.id, name: sl.name };
      })
    })),
    editSightZ: (sl, which) => {
      const v = window.prompt(which === 'p0' ? '输入起点高程 (m)' : '输入终点高程 (m)', sl[which][2]);
      if (v == null || Number.isNaN(+v)) return;
      const p = sl[which].slice(); p[2] = +v;
      drawControls.updateSight(sl.id, { [which]: p });
    }
  };

  const centerOnChainage = (y) => {
    const chart = chartRef.current;
    if (!chart) return;
    const opt = chart.getOption().dataZoom;
    const span = opt && opt[1] ? (opt[1].end - opt[1].start) * 0.5 : 25;
    const pct = (y - st.grid.ymin) / (st.grid.ymax - st.grid.ymin) * 100;
    chart.dispatchAction({ type: 'dataZoom', dataZoomIndex: 1, start: Math.max(0, pct - span), end: Math.min(100, pct + span) });
  };

  const zoomBy = (factor) => {
    const chart = chartRef.current;
    if (!chart) return;
    const dz = chart.getOption().dataZoom;
    if (!dz || dz.length < 2) return;
    const shrink = (start, end) => {
      const c = (start + end) / 2, half = (end - start) / 2 / factor;
      return [Math.max(0, c - half), Math.min(100, c + half)];
    };
    const [x0, x1] = shrink(dz[0].start, dz[0].end);
    const [y0, y1] = shrink(dz[1].start, dz[1].end);
    chart.dispatchAction({ type: 'dataZoom', dataZoomIndex: 0, start: x0, end: x1 });
    chart.dispatchAction({ type: 'dataZoom', dataZoomIndex: 1, start: y0, end: y1 });
  };

  const resetView = () => {
    const chart = chartRef.current;
    if (!chart) return;
    chart.dispatchAction({ type: 'dataZoom', dataZoomIndex: 0, start: 0, end: 100 });
    chart.dispatchAction({ type: 'dataZoom', dataZoomIndex: 1, start: 0, end: 100 });
    toast('视图已复位', 'info');
  };

  /* ---------- 数据导入 ---------- */
  const onCsv = async (e) => {
    const file = e.target.files[0]; if (!file) return;
    try {
      const text = await readTextFile(file);
      const rows = G.parseCSV(text);
      if (rows.length < 4) throw new Error('有效数据行不足（需要 X,Y,Z 三列）');
      toast('正在由 ' + rows.length + ' 个测点构建网格…', 'info');
      await new Promise(r => setTimeout(r, 30));
      const grid = G.pointsToGrid(rows);
      applyNewGrid(grid, '导入地形 · ' + file.name);
      toast('地形载入完成：' + grid.xs.length + '×' + grid.ys.length + ' 网格，高程 ' + grid.zmin.toFixed(1) + '~' + grid.zmax.toFixed(1) + 'm', 'success');
    } catch (err) {
      toast('载入失败：' + err.message, 'danger');
    } finally { e.target.value = ''; }
  };

  const onGeo = async (e) => {
    const file = e.target.files[0]; if (!file) return;
    try {
      const geo = JSON.parse(await readTextFile(file));
      const contours = G.parseGeoJSONContours(geo);
      if (!contours.length) throw new Error('未识别到 LineString 等高线要素');
      setSt(s => ({ ...s, contours }));
      toast('等高线导入完成：' + contours.length + ' 条高程层级', 'success');
    } catch (err) {
      toast('等高线导入失败：' + err.message, 'danger');
    } finally { e.target.value = ''; }
  };

  function applyNewGrid(grid, name) {
    const s = stRef.current;
    const features = {
      excavationDefs: s.excavations.map(e => ({ id: e.id, bank: e.bank, name: e.name, line2d: e.vertices.map(v => [v.x, v.y]), depth: e.depth })),
      spoilDefs: s.spoils.map(x => ({ id: x.id, name: x.name, polygon: x.polygon, fillHeight: x.fillHeight || 28 })),
      sightDefs: s.sights.map(x => ({ id: x.id, name: x.name, p0: x.p0, p1: x.p1, clearance: x.clearance }))
    };
    const d = rebuildDerived(grid, features);
    const blocked = d.sights.find(x => x.blocked);
    if (blocked) {
      const seg = blocked.segments[0];
      toast(`导入后重算：${blocked.name} 仍被遮挡，段落 ${G.formatChainage(seg.kStart)} ~ ${G.formatChainage(seg.kEnd)}`, 'warn');
    }
    setSt(x => ({ ...x, projectName: name, grid, ...d, selection: null, drawMode: null, drawBuffer: [] }));
  }

  /* ---------- 状态保存 / 恢复（功能⑩） ---------- */
  const serialize = () => ({
    version: 1, savedAt: Date.now(), projectName: st.projectName,
    grid: compactGrid(st.grid), bandStep: st.bandStep, layers: st.layers, viewMode: st.viewMode,
    excavationDefs: st.excavations.map(e => ({ id: e.id, bank: e.bank, name: e.name, line2d: e.vertices.map(v => [v.x, v.y]), depth: e.depth })),
    dam: st.dam,
    spoilDefs: st.spoils.map(x => ({ id: x.id, name: x.name, polygon: x.polygon, fillHeight: x.fillHeight || 28 })),
    sightDefs: st.sights.map(x => ({ id: x.id, name: x.name, p0: x.p0, p1: x.p1, clearance: x.clearance }))
  });

  const saveSnapshot = () => {
    const snap = { ...serialize(), id: uid('snap') };
    let list = JSON.parse(localStorage.getItem('damSnapshots') || '[]');
    list.unshift(snap);
    list = list.slice(0, 12);
    try {
      localStorage.setItem('damSnapshots', JSON.stringify(list));
      setSnapshots(list);
      toast('查看状态已存入本地快照（共 ' + list.length + ' 个）', 'success');
    } catch (err) {
      toast('本地存储已满，请改用「导出」下载 JSON 后再清理旧快照', 'danger');
    }
  };

  const exportState = () => {
    downloadJSON(serialize(), 'dam-view-state-' + new Date().toISOString().slice(0, 10) + '.json');
    toast('状态 JSON 已导出，可发给同事用「导入状态」打开', 'success');
  };

  const restoreSnapshot = (snap) => {
    loadSnapshotObject(snap);
    setShowSnap(false);
  };
  const deleteSnapshot = (id) => {
    const list = snapshots.filter(x => x.id !== id);
    localStorage.setItem('damSnapshots', JSON.stringify(list));
    setSnapshots(list);
  };
  const onSnapFile = async (e) => {
    const file = e.target.files[0]; if (!file) return;
    try {
      const snap = JSON.parse(await readTextFile(file));
      loadSnapshotObject(snap);
    } catch (err) { toast('状态文件解析失败：' + err.message, 'danger'); }
    finally { e.target.value = ''; }
  };
  function loadSnapshotObject(snap) {
    if (!snap.grid || !snap.grid.xs) throw new Error('文件格式不正确');
    const d = rebuildDerived(snap.grid, {
      excavationDefs: snap.excavationDefs || [], spoilDefs: snap.spoilDefs || [], sightDefs: snap.sightDefs || []
    });
    setSt(s => ({
      ...s, projectName: snap.projectName || '恢复的工程', grid: snap.grid, ...d,
      dam: snap.dam || null, bandStep: snap.bandStep || 100, layers: { ...DEFAULT_LAYERS, ...(snap.layers || {}) },
      selection: null, drawMode: null, drawBuffer: [], viewMode: 'plan'
    }));
    toast('查看状态已恢复：' + (snap.projectName || ''), 'success');
  }

  /* ================= 渲染 ================= */
  const drawing = !!st.drawMode;
  return (
    <div className="app">
      <div className="topbar">
        <h1>坝址地形 · 开挖面 · 弃渣视线综合视看平台</h1>
        <span className="sub">{st.projectName}</span>
        <div className="spacer" />
        <div className="toolbar">
          <button className="tb-btn" onClick={() => fileCsv.current.click()}><span className="num">1</span>载入地形点</button>
          <button className="tb-btn" onClick={() => fileGeo.current.click()}><span className="num">1</span>等高线</button>
          <div className="tb-sep" />
          <button className={'tb-btn' + (drawing && st.drawMode.startsWith('excavation') ? ' active' : '')}
            onClick={() => setDrawMode(drawing && st.drawMode.startsWith('excavation') ? null : 'excavation-left')}>
            <span className="num">2</span>开挖面
          </button>
          <button className={'tb-btn' + (drawing && st.drawMode === 'dam' ? ' active' : '')} onClick={() => setDrawMode(drawing && st.drawMode === 'dam' ? null : 'dam')}><span className="num">3</span>坝轴线</button>
          <button className={'tb-btn' + (drawing && st.drawMode === 'spoil' ? ' active' : '')} onClick={() => setDrawMode(drawing && st.drawMode === 'spoil' ? null : 'spoil')}><span className="num">4</span>弃渣场</button>
          <button className={'tb-btn' + (drawing && st.drawMode === 'sight' ? ' active' : '')} onClick={() => setDrawMode(drawing && st.drawMode === 'sight' ? null : 'sight')}><span className="num">5</span>拉视线</button>
          <div className="tb-sep" />
          <button className="tb-btn" onClick={resetView}><span className="num">7</span>复位视图</button>
          <button className={'tb-btn' + (st.layers.labels ? ' active' : '')} onClick={() => setSt(s => ({ ...s, layers: { ...s.layers, labels: !s.layers.labels } }))}><span className="num">8</span>标注</button>
          <div className="tb-sep" />
          <button className="tb-btn" onClick={saveSnapshot}><span className="num">10</span>保存状态</button>
          <button className="tb-btn" onClick={exportState}>导出</button>
          <button className="tb-btn" onClick={() => fileSnap.current.click()}>导入状态</button>
          <button className="tb-btn" onClick={() => setShowSnap(true)}>快照</button>
          <button className="tb-btn" onClick={() => setShowHelp(true)}>帮助</button>
        </div>
        <input ref={fileCsv} type="file" accept=".csv,.tsv,.txt" style={{ display: 'none' }} onChange={onCsv} />
        <input ref={fileGeo} type="file" accept=".json,.geojson" style={{ display: 'none' }} onChange={onGeo} />
        <input ref={fileSnap} type="file" accept=".json" style={{ display: 'none' }} onChange={onSnapFile} />
      </div>

      <div className="workspace">
        <LeftPanel st={st} setLayer={(k) => setSt(s => ({ ...s, layers: { ...s.layers, [k]: !s.layers[k] } }))}
          select={select} setDrawMode={setDrawMode} drawControls={drawControls} centerOnChainage={centerOnChainage} />

        <div className="panel-center">
          <div className={'chart-wrap' + (drawing ? ' drawing' : '')}>
            <div id="mainChart" style={{ display: st.viewMode === 'plan' ? 'block' : 'none', height: '100%' }}></div>
            <div id="chart3d" style={{ display: st.viewMode === '3d' ? 'block' : 'none', height: '100%' }}></div>
            {drawing && (
              <div className="map-hint">
                {st.drawMode === 'excavation-left' && <span>左岸开挖线绘制中 · 已 {st.drawBuffer.length} 点 · 深度
                  <input type="text" style={{ width: 60, margin: '0 6px' }} value={st.drawDepth} onChange={(e) => drawControls.setDrawDepth(e.target.value)} />m
                  <button className="mini-btn" style={{ marginLeft: 10 }} onClick={finishDraw}>✓ 完成</button>
                  <button className="mini-btn" style={{ marginLeft: 6 }} onClick={() => setDrawMode(null)}>取消</button>
                  <span style={{ marginLeft: 10 }}>
                    <button className="mini-btn" onClick={() => setDrawMode('excavation-right')}>切到右岸</button>
                  </span>
                </span>}
                {st.drawMode === 'excavation-right' && <span>右岸开挖线绘制中 · 已 {st.drawBuffer.length} 点 · 深度
                  <input type="text" style={{ width: 60, margin: '0 6px' }} value={st.drawDepth} onChange={(e) => drawControls.setDrawDepth(e.target.value)} />m
                  <button className="mini-btn" style={{ marginLeft: 10 }} onClick={finishDraw}>✓ 完成</button>
                  <button className="mini-btn" style={{ marginLeft: 6 }} onClick={() => setDrawMode(null)}>取消</button>
                  <span style={{ marginLeft: 10 }}><button className="mini-btn" onClick={() => setDrawMode('excavation-left')}>切到左岸</button></span>
                </span>}
                {st.drawMode === 'dam' && <span>坝轴线：已 {st.drawBuffer.length}/2 点 · 坝顶
                  <input type="text" style={{ width: 70, margin: '0 6px' }} value={st.drawCrest} onChange={(e) => drawControls.setDrawCrest(e.target.value)} />m
                  <button className="mini-btn" style={{ marginLeft: 10 }} onClick={() => setDrawMode(null)}>取消</button></span>}
                {st.drawMode === 'spoil' && <span>弃渣场边界绘制中 · 已 {st.drawBuffer.length} 点（≥3）
                  <button className="mini-btn" style={{ marginLeft: 10 }} onClick={finishDraw}>✓ 闭合</button>
                  <button className="mini-btn" style={{ marginLeft: 6 }} onClick={() => setDrawMode(null)}>取消</button></span>}
                {st.drawMode === 'sight' && <span>拉视线：{st.sightDraft.p0 ? '请点击终点' : '请点击起点'}（双击无效，Esc 取消）
                  <button className="mini-btn" style={{ marginLeft: 10 }} onClick={() => setDrawMode(null)}>取消</button></span>}
              </div>
            )}
            <div className="view-tabs">
              <button className={'view-tab' + (st.viewMode === 'plan' ? ' active' : '')} onClick={() => setSt(s => ({ ...s, viewMode: 'plan' }))}>二维平面</button>
              <button className={'view-tab' + (st.viewMode === '3d' ? ' active' : '')} disabled={!glOk}
                onClick={() => setSt(s => ({ ...s, viewMode: '3d' }))}>三维鸟瞰（可旋转）</button>
            </div>
            <div className="map-badge">
              <div id="coordBadge"></div>
              <div>
                <span className="legend-pill"><span className="legend-dot" style={{ background: COLORS.left }}></span>左岸开挖</span>
                <span className="legend-pill"><span className="legend-dot" style={{ background: COLORS.right }}></span>右岸开挖</span>
                <span className="legend-pill"><span className="legend-dot" style={{ background: COLORS.spoil }}></span>弃渣场</span>
                <span className="legend-pill"><span className="legend-dot" style={{ background: COLORS.sightBlock }}></span>遮挡视线</span>
              </div>
            </div>
            <div className="zoom-ctrl">
              <button onClick={() => zoomBy(1.4)} title="放大">＋</button>
              <button onClick={() => zoomBy(0.72)} title="缩小">－</button>
              <button onClick={resetView} title="复位视图" style={{ fontSize: 13 }}>⌂</button>
            </div>
          </div>
        </div>

        <RightPanel st={st} select={select} drawControls={drawControls} />
      </div>

      <div className="toast-wrap">
        {toasts.map(t => <div key={t.id} className={'toast ' + (t.type || '')}>{t.text}</div>)}
      </div>
      {showHelp && <HelpModal onClose={() => setShowHelp(false)} />}
      {showSnap && <SnapModal snapshots={snapshots} onLoad={restoreSnapshot} onDelete={deleteSnapshot} onClose={() => setShowSnap(false)} />}
    </div>
  );
}

ReactDOM.createRoot(document.getElementById('root')).render(<App />);
