import Toolbar from './components/Toolbar'
import LayerPanel from './components/LayerPanel'
import ImportPanel from './components/ImportPanel'
import StatsPanel from './components/StatsPanel'
import StageCanvas from './canvas/StageCanvas'

export default function App() {
  return (
    <div className="app">
      <header className="app-header">
        <h1>煤矿巷道断面超挖 / 欠挖与层位偏差比对工具</h1>
        <span className="subtitle">地质剖面 · 实测断面 · 设计断面 三层叠加 · React + Konva</span>
      </header>
      <Toolbar />
      <div className="workspace">
        <aside className="sidebar left">
          <LayerPanel />
          <ImportPanel />
        </aside>
        <main className="canvas-area">
          <StageCanvas />
          <div className="legend">
            <span><i style={{ background: '#ff7a45' }} />超挖蒙版/笔刷</span>
            <span><i style={{ background: '#7c5cff' }} />欠挖圈选</span>
            <span><i style={{ background: '#e85d45' }} />实测断面</span>
            <span><i style={{ background: '#2f6fed' }} />设计断面</span>
            <span className="hint">滚轮缩放 · 空格+拖动平移 · 双击闭合圈选 · 右键回退圈选点 · Ctrl+Z 整笔撤销</span>
          </div>
        </main>
        <aside className="sidebar right">
          <StatsPanel />
        </aside>
      </div>
    </div>
  )
}
