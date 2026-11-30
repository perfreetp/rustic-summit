import { useRef, useEffect } from 'react'
import { Group, Line, Circle, Text, Image } from 'react-konva'
import { toKonvaPoints } from './coords'

/** 设计 / 实测断面轮廓层(半透明填充 + 描边) */
export function SectionOutline({ outline, scale, color, opacity, name }) {
  if (!outline?.length) return null
  return (
    <Group opacity={opacity} listening={false}>
      <Line
        points={toKonvaPoints(outline, scale)}
        closed
        fill={color}
        fillOpacity={0.05}
        stroke={color}
        strokeWidth={2.4}
      />
      <Text
        x={outline[0][0] * scale + 6}
        y={-outline[0][1] * scale - 18}
        text={name}
        fontSize={12}
        fontStyle="bold"
        fill={color}
      />
    </Group>
  )
}

/**
 * 几千个实测扫描点:沿轮廓加密采样(约 2.5cm 一点),
 * 绘制到一张离屏画布,场景中只保留一个 Image 节点。
 */
export function PointCloud({ outline, scale, color, scanVersion }) {
  const cvRef = useRef(null)
  useEffect(() => {
    if (!outline?.length) return
    const xs = outline.map((p) => p[0])
    const ys = outline.map((p) => p[1])
    const minX = Math.min(...xs), maxX = Math.max(...xs)
    const minY = Math.min(...ys), maxY = Math.max(...ys)
    const pad = 0.15
    const W = Math.ceil((maxX - minX + pad * 2) * scale)
    const H = Math.ceil((maxY - minY + pad * 2) * scale)
    if (!cvRef.current) cvRef.current = document.createElement('canvas')
    const cv = cvRef.current
    cv.width = W
    cv.height = H
    const ctx = cv.getContext('2d')
    ctx.clearRect(0, 0, W, H)
    ctx.fillStyle = color
    for (let i = 0; i < outline.length; i++) {
      const a = outline[i]
      const b = outline[(i + 1) % outline.length]
      const seg = Math.hypot(b[0] - a[0], b[1] - a[1])
      const n = Math.max(1, Math.floor(seg / 0.025))
      for (let k = 0; k < n; k++) {
        const t = k / n
        const wx = a[0] + (b[0] - a[0]) * t
        const wy = a[1] + (b[1] - a[1]) * t
        const px = (wx - minX + pad) * scale
        const py = H - (wy - minY + pad) * scale
        ctx.fillRect(px, py, 1.6, 1.6)
      }
    }
  }, [outline, scale, color, scanVersion])

  if (!outline?.length || !cvRef.current) return null
  const xs = outline.map((p) => p[0])
  const ys = outline.map((p) => p[1])
  const minX = Math.min(...xs), maxX = Math.max(...xs)
  const minY = Math.min(...ys), maxY = Math.max(...ys)
  const pad = 0.15
  return (
    <Image
      image={cvRef.current}
      x={(minX - pad) * scale}
      y={-(maxY + pad) * scale}
      listening={false}
      opacity={0.9}
    />
  )
}

/** 基准标记:中心线(点划线)+ 底板基准线 */
export function Benchmark({ scale }) {
  return (
    <Group listening={false}>
      <Line points={[0, -1.2 * scale, 0, -5.4 * scale]} stroke="#222" strokeWidth={1} dash={[12, 5, 3, 5]} />
      <Line points={[-3.2 * scale, 0, 3.2 * scale, 0]} stroke="#222" strokeWidth={1} dash={[8, 4]} />
      <Circle x={0} y={0} radius={4} fill="#222" />
      <Text x={6} y={-5.4 * scale} text="中心线" fontSize={11} fill="#222" />
      <Text x={3.2 * scale - 56} y={4} text="底板基准" fontSize={11} fill="#222" />
    </Group>
  )
}
