import { Group, Line, Text } from 'react-konva'
import { toKonvaPoints } from './coords'

/** 地质剖面底图层:岩层分带 + 断层 + 层名 */
export default function GeoLayer({ strata, scale, opacity, visible }) {
  if (!visible) return null
  return (
    <Group opacity={opacity} listening={false}>
      {strata.bands.map((band) => (
        <Line
          key={band.name}
          points={toKonvaPoints(band.polygon, scale)}
          closed
          fill={band.color}
          stroke="#6b5d4f"
          strokeWidth={0.6}
        />
      ))}
      <Line
        points={toKonvaPoints(strata.fault, scale)}
        stroke="#d62828"
        strokeWidth={2.2}
        dash={[10, 6]}
      />
      {strata.bands.map((band) => {
        const first = band.polygon[0]
        return (
          <Text
            key={`t-${band.name}`}
            x={first[0] * scale - 28}
            y={-first[1] * scale + 6}
            text={band.name}
            fontSize={11}
            fill="#3a322b"
            opacity={0.85}
          />
        )
      })}
    </Group>
  )
}
