// 点号标注自动排布:
// - 8 朝向 × 4 档距离候选位
// - 优先级:手动锁定 > 关联户多(公共角点) > 点号小
// - 间距规则:标注盒之间、标注与户室文字、标注与点位标记保持最小间距
// - 相邻点号挤在一起时按距离档自动错开;手动微调(朝向/偏移)后锁定,不再参与自动重排

export const DIRS = [
  [1, 0], [0.7071, -0.7071], [0, -1], [-0.7071, -0.7071],
  [-1, 0], [-0.7071, 0.7071], [0, 1], [0.7071, 0.7071],
];
export const ANCHOR_NAMES = ['东', '东北', '北', '西北', '西', '西南', '南', '东南'];
const TIERS = [4, 9, 15, 22]; // 错开距离档(px)
const GAP = 2;                // 标注盒最小间距(px)

export function estimateBox(text, size = 12) {
  return { w: text.length * size * 0.62 + 6, h: size + 4 };
}

function boxFor(item, anchor, dist, w, h, dx, dy) {
  const [ux, uy] = DIRS[anchor];
  const reach = dist + (Math.abs(ux) * w) / 2 + (Math.abs(uy) * h) / 2;
  const cx = item.x + ux * reach + dx;
  const cy = item.y + uy * reach + dy;
  return { x: cx - w / 2, y: cy - h / 2, w, h };
}

function overlap(a, b, gap) {
  return a.x - gap < b.x + b.w && a.x + a.w + gap > b.x &&
         a.y - gap < b.y + b.h && a.y + a.h + gap > b.y;
}

/**
 * items: [{id, text, x, y, manual, anchor, dx, dy, priority}]
 * obstacles: 户室文字等固定障碍盒 [{x,y,w,h}]
 * markers: 点位标记盒(含 id,自身除外)
 * 返回 {id: {x, y, anchor, auto}} —— 标注文本中心(屏幕坐标)
 */
export function layoutLabels(items, obstacles = [], markers = []) {
  const placed = [];
  const result = {};
  const sorted = [...items].sort(
    (a, b) => b.priority - a.priority || a.text.localeCompare(b.text, 'zh-Hans-CN', { numeric: true })
  );

  // 第一遍:手动锁定的标注按用户设定落位,成为后续自动标注的障碍
  for (const it of sorted) {
    if (!it.manual) continue;
    const { w, h } = estimateBox(it.text);
    const box = boxFor(it, it.anchor, TIERS[0], w, h, it.dx || 0, it.dy || 0);
    placed.push(box);
    result[it.id] = { x: box.x + box.w / 2, y: box.y + box.h / 2, anchor: it.anchor, auto: false };
  }

  // 第二遍:自动标注按优先级贪心选位,冲突最少者优先
  for (const it of sorted) {
    if (it.manual) continue;
    const { w, h } = estimateBox(it.text);
    let best = null;
    for (let a = 0; a < 8; a++) {
      for (let t = 0; t < TIERS.length; t++) {
        const box = boxFor(it, a, TIERS[t], w, h, 0, 0);
        let score = t * 8;                          // 距离档:尽量贴近点位
        if (a !== it.anchor) score += 6;            // 朝向惯性:避免整版跳动
        if (a === 0 || a === 4) score -= 1;         // 水平朝向略优先,易读
        for (const ob of obstacles) if (overlap(box, ob, GAP)) score += 500; // 户室文字
        for (const m of markers) if (m.id !== it.id && overlap(box, m, GAP)) score += 120; // 别的点位
        for (const pb of placed) if (overlap(box, pb, GAP)) score += 1000;   // 已落位标注
        if (!best || score < best.score) best = { score, box, anchor: a };
      }
    }
    placed.push(best.box);
    result[it.id] = { x: best.box.x + best.box.w / 2, y: best.box.y + best.box.h / 2, anchor: best.anchor, auto: true };
  }
  return result;
}
