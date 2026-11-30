import { useStore } from '../state/store'
import { getGrid } from '../engine/mask'

export default function StatsPanel() {
  const activeSectionId = useStore((s) => s.activeSectionId)
  const section = useStore((s) => s.sections.find((x) => x.id === s.activeSectionId))
  const v = useStore((s) => s.view[s.activeSectionId])
  const history = useStore((s) => s.history[s.activeSectionId])

  const grid = getGrid(activeSectionId)
  const totalOver = grid ? grid.area : 0
  const totalUnder = v.underRegions.reduce((sum, r) => sum + r.area, 0)
  const maxUnder = v.underRegions.reduce((m, r) => Math.max(m, r.maxDepth), 0)
  const offset = v.offset

  return (
    <div className="panel stats">
      <h3>
        比对结果 · {section.chainage}
        <span className="panel-note">{section.note}</span>
      </h3>
      <div className="stat-grid">
        <Stat label="超挖总面积" value={`${totalOver.toFixed(2)} m²`} color="#ff7a45" />
        <Stat label="超挖笔划" value={`${v.overStrokes.length} 笔`} color="#ff7a45" />
        <Stat label="欠挖圈选区" value={`${v.underRegions.length} 处`} color="#7c5cff" />
        <Stat label="最大欠挖深度" value={`${maxUnder.toFixed(2)} m`} color="#7c5cff" />
        <Stat label="欠挖面积合计" value={`${totalUnder.toFixed(2)} m²`} color="#7c5cff" />
        <Stat
          label="层位偏移"
          value={`Δx ${offset.x.toFixed(2)} / Δy ${offset.y.toFixed(2)} m`}
          color="#444"
        />
      </div>

      <h4>超挖笔划明细(整笔撤销)</h4>
      <ul className="record-list">
        {v.overStrokes.map((s, i) => (
          <li key={s.id}>
            <span className="dot over" />
            第 {i + 1} 笔 · {s.area.toFixed(2)} m²{s.time ? ` · ${s.time}` : ''}
          </li>
        ))}
        {!v.overStrokes.length && <li className="empty">尚无笔刷记录</li>}
      </ul>

      <h4>欠挖圈选明细</h4>
      <ul className="record-list">
        {v.underRegions.map((r, i) => (
          <li key={r.id}>
            <span className="dot under" />
            第 {i + 1} 区 · 最大欠挖 {r.maxDepth.toFixed(2)} m · {r.area.toFixed(2)} m²
            {r.location && (
              <span className="loc">
                位置(x {r.location[0].toFixed(2)}, y {r.location[1].toFixed(2)})
              </span>
            )}
          </li>
        ))}
        {!v.underRegions.length && <li className="empty">尚无圈选记录(点击已完成的圈选可删除)</li>}
      </ul>

      <p className="history-line">
        可撤销 {history.past.length} 步 · 可重做 {history.future.length} 步(笔刷/圈选/移动各算一步,按断面独立)
      </p>
    </div>
  )
}

function Stat({ label, value, color }) {
  return (
    <div className="stat-item">
      <span className="stat-label">{label}</span>
      <span className="stat-value" style={{ color }}>
        {value}
      </span>
    </div>
  )
}
