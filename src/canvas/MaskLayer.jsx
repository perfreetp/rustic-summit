import { useEffect, useState } from 'react'
import { Image, Group } from 'react-konva'
import { getGrid } from '../engine/mask'

/**
 * 超挖栅格蒙版:整张离屏 canvas 只产出一个 Konva.Image 节点,
 * 笔划提交后按 maskVersion 重绘,绘制成本与标注点数无关。
 * 本层处于 y 翻转组内:格网按"行翻转"写入离屏画布,
 * 配合 Image 负方向定位,使蒙版在翻转组中正向显示。
 */
export default function MaskLayer({ sectionId, scale, maskVersion, color }) {
  const grid = getGrid(sectionId)
  const [canvas, setCanvas] = useState(null)

  useEffect(() => {
    if (!grid) return
    const cv = document.createElement('canvas')
    cv.width = grid.cols
    cv.height = grid.rows
    const ctx = cv.getContext('2d')
    ctx.clearRect(0, 0, grid.cols, grid.rows)
    ctx.fillStyle = color
    for (let cy = 0; cy < grid.rows; cy++) {
      for (let cx = 0; cx < grid.cols; cx++) {
        // 行翻转:格网第 0 行在工程 y 最低处,画布行从上到下
        if (grid.cells[(grid.rows - 1 - cy) * grid.cols + cx]) {
          ctx.fillRect(cx, cy, 1, 1)
        }
      }
    }
    setCanvas(cv)
  }, [grid, sectionId, maskVersion, color])

  if (!grid || !canvas) return null

  const w = grid.cols * grid.cell * scale
  const h = grid.rows * grid.cell * scale
  // 翻转组内 y 向上为正:Image 左上角 = 格网左下角,负高使其向上展开
  const x = grid.bounds.minX * scale
  const y = -grid.bounds.minY * scale

  return (
    <Group listening={false}>
      <Image image={canvas} x={x} y={y - h} width={w} height={h} opacity={0.92} />
    </Group>
  )
}
