// 坐标换算:工程坐标(米,y 向上)<-> Konva 屏幕坐标(px,y 向下)
export function worldToStage(p, scale, offset) {
  return {
    x: p[0] * scale + offset.x,
    y: -p[1] * scale + offset.y,
  }
}

export function stageToWorld(pos, scale, offset) {
  return [
    (pos.x - offset.x) / scale,
    -(pos.y - offset.y) / scale,
  ]
}

/** 滚轮缩放,以鼠标位置为锚点 */
export function zoomAt(viewport, pointer, factor) {
  const next = Math.min(400, Math.max(20, viewport.scale * factor))
  const k = next / viewport.scale
  return {
    scale: next,
    stageX: pointer.x - (pointer.x - viewport.stageX) * k,
    stageY: pointer.y - (pointer.y - viewport.stageY) * k,
  }
}

/** 工程坐标多边形 -> Konva points 扁平数组(在 y 翻转组内使用) */
export function toKonvaPoints(polygon, scale) {
  const out = []
  for (const [x, y] of polygon) out.push(x * scale, -y * scale)
  return out
}
