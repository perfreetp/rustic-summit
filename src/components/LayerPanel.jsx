import { useStore } from '../state/store'

const LAYER_META = [
  { key: 'geo', label: '地质剖面(底图)', designerOnly: false },
  { key: 'measured', label: '实测断面', designerOnly: false },
  { key: 'design', label: '设计断面', designerOnly: false },
]

export default function LayerPanel() {
  const role = useStore((s) => s.role)
  const activeSectionId = useStore((s) => s.activeSectionId)
  const layers = useStore((s) => s.view[s.activeSectionId].layers)
  const updateLayer = useStore((s) => s.updateLayer)
  const readOnly = role !== 'designer'

  return (
    <div className="panel">
      <h3>
        图层控制
        {readOnly && <span className="panel-note">设计人员可编辑</span>}
      </h3>
      {LAYER_META.map((meta) => {
        const L = layers[meta.key]
        return (
          <div key={meta.key} className={`layer-row ${L.locked ? 'locked' : ''}`}>
            <div className="layer-head">
              <label className="layer-name">
                <input
                  type="checkbox"
                  checked={L.visible}
                  disabled={readOnly}
                  onChange={(e) => updateLayer(meta.key, { visible: e.target.checked })}
                />
                <span
                  className="color-dot"
                  style={{ background: L.color, opacity: readOnly ? 0.6 : 1 }}
                />
                {meta.label}
              </label>
              <input
                type="color"
                value={L.color}
                disabled={readOnly}
                onChange={(e) => updateLayer(meta.key, { color: e.target.value })}
                title="图层颜色"
              />
            </div>
            <div className="opacity-row">
              <span>透明度</span>
              <input
                type="range"
                min={0.05}
                max={1}
                step={0.01}
                value={L.opacity}
                disabled={readOnly}
                onChange={(e) => updateLayer(meta.key, { opacity: Number(e.target.value) })}
              />
              <span className="num">{Math.round(L.opacity * 100)}%</span>
            </div>
            {meta.key === 'geo' && (
              <div className="lock-row">
                <label>
                  <input
                    type="checkbox"
                    checked={!!L.locked}
                    disabled={readOnly}
                    onChange={(e) => updateLayer('geo', { locked: e.target.checked })}
                  />
                  锁定底图(技术员无法平移/修改地质层)
                </label>
              </div>
            )}
          </div>
        )
      })}
      <p className="panel-tip">
        滑杆调节互不打断:设计侧改透明度/锁定时,技术员正在进行的笔刷笔划继续生效。
      </p>
      <SectionSwitch />
    </div>
  )
}

function SectionSwitch() {
  const sections = useStore((s) => s.sections)
  const activeSectionId = useStore((s) => s.activeSectionId)
  const setSection = useStore((s) => s.setSection)
  return (
    <div className="section-switch">
      <h4>巷道分段(翻段对比连续超挖)</h4>
      {sections.map((s) => (
        <button
          key={s.id}
          className={s.id === activeSectionId ? 'active' : ''}
          onClick={() => setSection(s.id)}
        >
          <b>{s.chainage}</b>
          <span>{s.note}</span>
        </button>
      ))}
    </div>
  )
}
