import { useStore } from '../state/store'

const TOOLS = [
  { key: 'brush', label: '超挖笔刷', icon: '🖌', hint: 'B', role: 'technician' },
  { key: 'polygon', label: '欠挖圈选', icon: '⬠', hint: 'P', role: 'technician' },
  { key: 'move', label: '图层移动', icon: '✥', hint: 'M', role: 'technician' },
  { key: 'pan', label: '平移视图', icon: '✋', hint: 'V', role: 'any' },
]

export default function Toolbar() {
  const role = useStore((s) => s.role)
  const tool = useStore((s) => s.tool)
  const setTool = useStore((s) => s.setTool)
  const setRole = useStore((s) => s.setRole)
  const brushSize = useStore((s) => s.brushSize)
  const setBrushSize = useStore((s) => s.setBrushSize)
  const undo = useStore((s) => s.undo)
  const redo = useStore((s) => s.redo)
  const history = useStore((s) => s.history[s.activeSectionId])

  return (
    <div className="toolbar">
      <div className="role-switch">
        <button
          className={role === 'designer' ? 'active' : ''}
          onClick={() => setRole('designer')}
          title="设计人员:图层配置与底图锁定,画布只读"
        >
          🎛 设计人员
        </button>
        <button
          className={role === 'technician' ? 'active' : ''}
          onClick={() => setRole('technician')}
          title="施工技术员:笔刷/圈选/移动"
        >
          ⛏ 施工技术员
        </button>
      </div>

      <div className="divider" />

      <div className="tool-group">
        {TOOLS.filter((t) => t.role === 'any' || role === t.role).map((t) => (
          <button
            key={t.key}
            className={`tool-btn ${tool === t.key ? 'active' : ''}`}
            onClick={() => setTool(t.key)}
            title={`${t.label} (${t.hint})`}
          >
            <span className="tool-icon">{t.icon}</span>
            <span className="tool-label">{t.label}</span>
          </button>
        ))}
      </div>

      {tool === 'brush' && role === 'technician' && (
        <div className="brush-control">
          <label>笔刷直径</label>
          <input
            type="range"
            min={6}
            max={100}
            value={brushSize}
            onChange={(e) => setBrushSize(Number(e.target.value))}
          />
          <span className="num">{brushSize}px</span>
          <span className="num">≈ {(brushSize / useStore.getState().viewport.scale).toFixed(2)}m</span>
        </div>
      )}

      <div className="divider" />

      <div className="undo-group">
        <button onClick={undo} disabled={!history.past.length} title="撤销:笔刷按整笔回退 (Ctrl+Z)">
          ↶ 撤销
        </button>
        <button onClick={redo} disabled={!history.future.length} title="重做 (Ctrl+Shift+Z)">
          ↷ 重做
        </button>
      </div>
    </div>
  )
}
