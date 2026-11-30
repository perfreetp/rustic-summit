import { Group, Line, Circle, Text, Star } from 'react-konva'
import { worldToStage, toKonvaPoints } from './coords'
import { nearestPointOnPolygon } from '../engine/geometry'

/**
 * 标注层:不做 y 翻转(文字正向),坐标用 worldToStage 手工换算。
 * 随隧道组移动,与蒙版/轮廓天然对齐。
 */
export default function AnnotationsLayer({
  scale,
  offset,
  overStrokes,
  underRegions,
  measuredOutline,
  overColor,
  underColor,
  onRemoveRegion,
  role,
}) {
  return (
    <Group>
      {overStrokes.map((s) => {
        const p = worldToStage([s.labelX, s.labelY], scale, offset)
        return (
          <Group key={s.id}>
            <Circle x={p.x} y={p.y} radius={3.5} fill={overColor} stroke="#fff" strokeWidth={1} />
            <Line points={[p.x, p.y, p.x + 14, p.y - 16]} stroke={overColor} strokeWidth={1} />
            <Text
              x={p.x + 16}
              y={p.y - 30}
              text={`超挖面积 ${s.area.toFixed(2)} m²`}
              fontSize={12}
              fontStyle="bold"
              fill={overColor}
              stroke="#fff"
              strokeWidth={3}
              fillAfterStrokeEnabled
            />
          </Group>
        )
      })}

      {underRegions.map((r) => {
        const pts = r.polygon.map((p) => worldToStage(p, scale, offset))
        const flat = pts.flatMap((p) => [p.x, p.y])
        const loc = r.location ? worldToStage(r.location, scale, offset) : null
        const nearest = r.location
          ? nearestPointOnPolygon(r.location, measuredOutline)
          : null
        const nearPt = nearest ? worldToStage(nearest.point, scale, offset) : null
        const labelAt = loc ?? pts[0]
        return (
          <Group key={r.id}>
            <Line
              points={flat}
              closed
              fill={underColor}
              fillOpacity={0.12}
              stroke={underColor}
              strokeWidth={1.8}
              dash={[7, 4]}
              onClick={() => role === 'technician' && onRemoveRegion(r.id)}
              onTap={() => role === 'technician' && onRemoveRegion(r.id)}
            />
            {nearPt && loc && (
              <Line points={[loc.x, loc.y, nearPt.x, nearPt.y]} stroke={underColor} strokeWidth={1.4} dash={[3, 3]} />
            )}
            {loc && <Star x={loc.x} y={loc.y} numPoints={5} innerRadius={4} outerRadius={8} fill={underColor} stroke="#fff" strokeWidth={1} />}
            <Text
              x={labelAt.x + 10}
              y={labelAt.y + 6}
              text={`最大欠挖 ${r.maxDepth.toFixed(2)} m\n圈选面积 ${r.area.toFixed(2)} m²`}
              fontSize={12}
              fontStyle="bold"
              fill={underColor}
              stroke="#fff"
              strokeWidth={3}
              fillAfterStrokeEnabled
            />
          </Group>
        )
      })}
    </Group>
  )
}
