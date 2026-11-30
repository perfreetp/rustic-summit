import { useRef, useState } from 'react'
import { useStore } from '../state/store'
import { importOutline, downloadJSON } from '../engine/importer'

export default function ImportPanel() {
  const role = useStore((s) => s.role)
  const section = useStore((s) => s.sections.find((x) => x.id === s.activeSectionId))
  const importOutlines = useStore((s) => s.importOutlines)
  const [msg, setMsg] = useState('')
  const [autoAlign, setAutoAlign] = useState(true)
  const measuredFile = useRef(null)
  const designFile = useRef(null)

  const readFile = (file) =>
    new Promise((resolve, reject) => {
      const r = new FileReader()
      r.onload = () => resolve(String(r.result))
      r.onerror = reject
      r.readAsText(file)
    })

  const doImport = async (which) => {
    const input = which === 'measured' ? measuredFile.current : designFile.current
    const file = input.files?.[0]
    if (!file) {
      setMsg('请先选择文件')
      return
    }
    try {
      const text = await readFile(file)
      const outline = importOutline(text, { autoAlign })
      importOutlines(
        which === 'measured' ? { measuredOutline: outline } : { designOutline: outline }
      )
      setMsg(`✓ ${which === 'measured' ? '实测' : '设计'}断面已导入(${outline.length} 点),已对齐中心线与底板基准`)
    } catch (err) {
      setMsg(`✗ 导入失败:${err.message}`)
    }
  }

  const disabled = role !== 'designer'

  return (
    <div className="panel">
      <h3>
        轮廓导入
        {disabled && <span className="panel-note">设计人员可编辑</span>}
      </h3>
      <label className="check-line">
        <input
          type="checkbox"
          checked={autoAlign}
          disabled={disabled}
          onChange={(e) => setAutoAlign(e.target.checked)}
        />
        自动对齐巷道中心线与底板基准
      </label>
      <ImportRow title="实测断面轮廓" inputRef={measuredFile} onImport={() => doImport('measured')} disabled={disabled} />
      <ImportRow title="设计断面轮廓" inputRef={designFile} onImport={() => doImport('design')} disabled={disabled} />
      <p className="format-hint">支持 .json([[x,y],…])或 .csv / .txt(每行 x,y)</p>
      <div className="export-row">
        <button disabled={disabled} onClick={() => downloadJSON(`${section.chainage}-实测.json`, section.measuredOutline)}>
          导出实测 JSON
        </button>
        <button disabled={disabled} onClick={() => downloadJSON(`${section.chainage}-设计.json`, section.designOutline)}>
          导出设计 JSON
        </button>
      </div>
      {msg && <p className="import-msg">{msg}</p>}
    </div>
  )
}

function ImportRow({ title, inputRef, onImport, disabled }) {
  return (
    <div className="import-row">
      <span>{title}</span>
      <input ref={inputRef} type="file" accept=".json,.csv,.txt" disabled={disabled} />
      <button onClick={onImport} disabled={disabled}>
        导入
      </button>
    </div>
  )
}
