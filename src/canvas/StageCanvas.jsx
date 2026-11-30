import { useEffect, useRef, useState, useCallback } from 'react'
import { Stage, Layer, Group, Line, Circle } from 'react-konva'
import { useStore } from '../state/store'
import { stageToWorld, zoomAt } from './coords'
import { makeStrata } from '../engine/sampleData'
import { ensureGrid } from '../engine/mask'
import { isOverbreakPoint } from '../engine/geometry'
import GeoLayer from './GeoLayer'
import MaskLayer from './MaskLayer'
import { SectionOutline, PointCloud, Benchmark } from './SectionLayers'
import AnnotationsLayer from './AnnotationsLayer'

const strata = makeStrata()

export default function StageCanvas() {
  const stageRef = useRef(null)
  const wrapRef = useRef(null)
  const tunnelRef = useRef(null) // 隧道整体组(实测/设计/蒙版/标注),移动作用于此
  const brushLayerRef = useRef(null)
  const trailRef = useRef(null)
  const cursorRef = useRef(null)
  const rubberRef = useRef(null) // 圈选橡皮筋(直接改节点,不触发 React 渲染)

  const [size, setSize] = useState({ width: 1200, height: 800 })
  const [polyDraft, setPolyDraft] = useState([]) // 多边形圈选草稿(屏幕坐标)

  const state = useStore()
  const {
    role, tool, brushSize, sections, activeSectionId, view,
    viewport, overbreakColor, underbreakColor,
  } = state
  const section = sections.find((s) => s.id === activeSectionId)
  const v = view[activeSectionId]
  const { scale, stageX, stageY } = viewport

  // 拖动过程引用(不触发渲染)
  const drag = useRef(null)
  const stroke = useRef(null)
  const spaceDown = useRef(false)
  const centered = useRef(false)

  /** 隧道组实时屏幕位置:移动中取节点当前值,否则取 store 派生值 */
  const tunnelPosNow = () =>
    tunnelRef.current
      ? tunnelRef.current.position()
      : { x: v.offset.x * scale, y: -v.offset.y * scale }

  /** 鼠标 -> stage 内坐标(扣除 stage 平移,与所有图层节点同一坐标系) */
  const getStagePos = () => {
    const stage = stageRef.current
    const p = stage.getPointerPosition()
    return { x: p.x - stage.x(), y: p.y - stage.y() }
  }

  useEffect(() => {
    const el = wrapRef.current
    const ro = new ResizeObserver(() => {
      setSize({ width: el.clientWidth, height: el.clientHeight })
    })
    ro.observe(el)
    setSize({ width: el.clientWidth, height: el.clientHeight }) // 挂载即同步真实尺寸
    return () => ro.disconnect()
  }, [])

  // 首次拿到真实容器尺寸后,把巷道基准原点放到画布中下位置(场景向上延伸约 7m)
  useEffect(() => {
    const el = wrapRef.current
    if (centered.current || !el) return
    const real = { w: el.clientWidth, h: el.clientHeight }
    if (real.w < 50 || real.h < 50) return
    centered.current = true
    useStore.getState().setViewport({
      scale: 90,
      stageX: real.w / 2,
      stageY: real.h * 0.8, // 基准靠下,给上方 7m 高的巷道/地层留空间
    })
  }, [size])

  // 切换断面时清草稿
  useEffect(() => {
    setPolyDraft([])
    stroke.current = null
    drag.current = null
    if (trailRef.current) trailRef.current.points([])
  }, [activeSectionId])

  // 工具/角色/笔刷尺寸变化时同步光标节点
  useEffect(() => {
    if (!cursorRef.current) return
    const show = tool === 'brush' && role === 'technician'
    cursorRef.current.visible(show)
    cursorRef.current.radius(brushSize / 2)
    brushLayerRef.current?.batchDraw()
  }, [tool, role, brushSize])

  const getWorld = useCallback(
    (pos) => {
      // 世界坐标扣除隧道组当前屏幕平移(移动工具进行中也正确)
      const off = tunnelPosNow()
      const local = stageToWorld({ x: pos.x - off.x, y: pos.y - off.y }, scale, { x: 0, y: 0 })
      return local
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [scale, v.offset.x, v.offset.y]
  )

  const getPointer = () => getStagePos()

  /* ---------------- 滚轮缩放 ---------------- */
  const onWheel = (e) => {
    e.evt.preventDefault()
    const raw = stageRef.current.getPointerPosition() // 缩放锚点需用浏览器原始坐标
    const factor = e.evt.deltaY < 0 ? 1.12 : 1 / 1.12
    useStore.getState().setViewport(zoomAt(viewport, raw, factor))
  }

  /* ---------------- 鼠标按下 ---------------- */
  const onMouseDown = (e) => {
    if (e.evt.button !== 0) return
    const pos = getPointer()
    const st = useStore.getState()

    if (tool === 'pan' || spaceDown.current || st.role === 'designer') {
      drag.current = { kind: 'pan', start: pos, vp: { ...viewport } }
      return
    }

    if (tool === 'move') {
      // 记录拖动起点与起始 offset(从 store 快照取,避免闭包过期)
      const st0 = useStore.getState()
      const off0 = st0.view[st0.activeSectionId].offset
      drag.current = {
        kind: 'move',
        start: pos,
        baseNode: { x: off0.x * st0.viewport.scale, y: -off0.y * st0.viewport.scale },
        from: { ...off0 },
      }
      return
    }

    if (tool === 'brush') {
      const grid = ensureGrid(activeSectionId, gridBounds())
      const world = getWorld(pos)
      const touched = []
      const accept = (p) => isOverbreakPoint(p, section.measuredOutline, section.designOutline)
      const radius = brushSize / 2 / scale
      grid.paintSegment(world, world, radius, accept, touched)
      stroke.current = {
        grid,
        touched,
        last: world,
        radius,
        accept,
        trail: [[world[0] * scale, -world[1] * scale]],
      }
      drawTrail()
      brushLayerRef.current?.batchDraw()
    }

    if (tool === 'polygon') {
      setPolyDraft((d) => [...d, pos])
    }
  }

  /* ---------------- 鼠标移动 ---------------- */
  const onMouseMove = () => {
    const pos = getPointer()
    const d = drag.current

    // 笔刷光标 / 圈选橡皮筋:直接操作 Konva 节点,不经过 React 重渲染
    if (cursorRef.current) {
      const show = tool === 'brush' && role === 'technician'
      cursorRef.current.visible(show)
      if (show) cursorRef.current.position(pos)
    }
    if (rubberRef.current) rubberRef.current.position(pos)
    brushLayerRef.current?.batchDraw()

    if (d?.kind === 'pan') {
      useStore.getState().setViewport({
        stageX: d.vp.stageX + (pos.x - d.start.x),
        stageY: d.vp.stageY + (pos.y - d.start.y),
      })
      return
    }

    if (d?.kind === 'move') {
      const g = tunnelRef.current
      g.position({
        x: d.baseNode.x + (pos.x - d.start.x),
        y: d.baseNode.y + (pos.y - d.start.y),
      })
      g.getLayer()?.batchDraw()
      return
    }

    const s = stroke.current
    if (tool === 'brush' && s) {
      const world = getWorld(pos)
      s.grid.paintSegment(s.last, world, s.radius, s.accept, s.touched)
      s.last = world
      s.trail.push([world[0] * scale, -world[1] * scale])
      drawTrail()
      brushLayerRef.current?.batchDraw()
    }
  }

  const drawTrail = () => {
    const s = stroke.current
    if (!s || !trailRef.current) return
    trailRef.current.points(s.trail.flat())
    trailRef.current.strokeWidth(brushSize)
  }

  /* ---------------- 鼠标抬起 ---------------- */
  const onMouseUp = () => {
    const d = drag.current
    if (d?.kind === 'pan') {
      drag.current = null
      return
    }
    if (d?.kind === 'move') {
      const node = tunnelRef.current
      const sc = useStore.getState().viewport.scale
      const to = { x: node.x() / sc, y: -node.y() / sc }
      useStore.getState().commitMove(d.from, to)
      drag.current = null
      return
    }
    const s = stroke.current
    if (s) {
      const label = s.touched.length
        ? s.grid.cellCenterDomain(s.touched[Math.floor(s.touched.length / 2)][0])
        : s.last
      useStore.getState().commitStroke(s.touched, label)
      stroke.current = null
      if (trailRef.current) trailRef.current.points([])
      brushLayerRef.current?.batchDraw()
    }
  }

  /* ---------------- 多边形:双击闭合 / 右键撤销点 / Esc 取消 ---------------- */
  const finishPolygon = () => {
    // dblClick 前会多触发一次 mousedown,落点与末点几乎重合,先剔除
    const pts = [...polyDraft]
    if (pts.length >= 2) {
      const a = pts[pts.length - 1]
      const b = pts[pts.length - 2]
      if (Math.hypot(a.x - b.x, a.y - b.y) < 6) pts.pop()
    }
    if (pts.length < 3) return
    const g = tunnelRef.current?.position() ?? { x: 0, y: 0 }
    const sc = useStore.getState().viewport.scale
    // 草稿点已是 stage 内坐标,只需扣隧道组平移再做米/像素换算
    const worldPts = pts.map((p) =>
      stageToWorld({ x: p.x - g.x, y: p.y - g.y }, sc, { x: 0, y: 0 })
    )
    useStore.getState().commitPolygon(worldPts)
    setPolyDraft([])
    brushLayerRef.current?.batchDraw()
  }

  const onKeyDown = useCallback(
    (e) => {
      if (e.target.tagName === 'INPUT') return
      const st = useStore.getState()
      if (e.code === 'Space') {
        spaceDown.current = true
        e.preventDefault()
        return
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault()
        e.shiftKey ? st.redo() : st.undo()
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault()
        st.redo()
      } else if (e.key === 'Escape') {
        setPolyDraft([])
      } else if (e.key === 'Enter' && polyDraft.length >= 3) {
        finishPolygon()
      } else if (e.key === 'b') st.setTool('brush')
      else if (e.key === 'p') st.setTool('polygon')
      else if (e.key === 'm') st.setTool('move')
      else if (e.key === 'v') st.setTool('pan')
    },
    [polyDraft, scale]
  )

  useEffect(() => {
    window.addEventListener('keydown', onKeyDown)
    const up = (e) => {
      if (e.code === 'Space') spaceDown.current = false
    }
    window.addEventListener('keyup', up)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('keyup', up)
    }
  }, [onKeyDown])

  const onContextMenu = (e) => {
    e.evt.preventDefault()
    setPolyDraft((d) => d.slice(0, -1))
  }

  const tunnelPos = { x: v.offset.x * scale, y: -v.offset.y * scale }
  const lockedHint = role === 'designer'
  const layer = v.layers

  return (
    <div ref={wrapRef} className="stage-wrap">
      <Stage
        ref={stageRef}
        width={size.width}
        height={size.height}
        x={stageX}
        y={stageY}
        onWheel={onWheel}
        onMouseDown={onMouseDown}
        onMouseMove={onMouseMove}
        onMouseUp={onMouseUp}
        onDblClick={finishPolygon}
        onContextMenu={onContextMenu}
        onMouseLeave={() => cursorRef.current?.visible(false)}
        style={{
          cursor: tool === 'pan' ? 'grab' : tool === 'move' ? 'move' : 'crosshair',
          background: '#f4f1ea',
        }}
      >
        {/* 地质剖面底图(固定,不随隧道组移动) */}
        <Layer listening={false}>
          <GeoLayer strata={strata} scale={scale} opacity={layer.geo.opacity} visible={layer.geo.visible} />
        </Layer>

        {/* 隧道整体组:y 翻转,移动作用于整组,蒙版/标注自动对齐 */}
        <Layer>
          <Group ref={tunnelRef} position={tunnelPos}>
            <Group scaleY={-1}>
              <Benchmark scale={scale} />
              <MaskLayer
                sectionId={activeSectionId}
                scale={scale}
                maskVersion={v.maskVersion}
                color={overbreakColor}
              />
              <SectionOutline
                outline={section.measuredOutline}
                scale={scale}
                color={layer.measured.color}
                opacity={layer.measured.visible ? layer.measured.opacity : 0}
                name="实测断面"
              />
              <PointCloud
                outline={section.measuredOutline}
                scale={scale}
                color={layer.measured.color}
                scanVersion={v.scanVersion}
              />
              <SectionOutline
                outline={section.designOutline}
                scale={scale}
                color={layer.design.color}
                opacity={layer.design.visible ? layer.design.opacity : 0}
                name="设计断面"
              />
            </Group>

            <AnnotationsLayer
              scale={scale}
              offset={v.offset}
              overStrokes={v.overStrokes}
              underRegions={v.underRegions}
              measuredOutline={section.measuredOutline}
              overColor={overbreakColor}
              underColor={underbreakColor}
              onRemoveRegion={(id) => useStore.getState().removeRegion(id)}
              role={role}
            />
          </Group>
        </Layer>

        {/* 交互反馈层:笔刷轨迹(随隧道组)、圈选草稿、笔刷光标 —— 均直接操作节点,不走 React 高频渲染 */}
        <Layer ref={brushLayerRef} listening={false}>
          <Group position={tunnelPos}>
            <Group scaleY={-1}>
              <Line
                ref={trailRef}
                points={[]}
                stroke={overbreakColor}
                strokeWidth={brushSize}
                opacity={0.55}
                lineCap="round"
                lineJoin="round"
                listening={false}
              />
            </Group>
          </Group>
          {polyDraft.map((p, i) => (
            <Circle key={i} x={p.x} y={p.y} radius={4} fill="#fff" stroke={underbreakColor} strokeWidth={2} listening={false} />
          ))}
          {polyDraft.length > 0 && (
            <Line
              points={polyDraft.flatMap((p) => [p.x, p.y])}
              stroke={underbreakColor}
              strokeWidth={1.5}
              dash={[6, 4]}
              listening={false}
            />
          )}
          {/* 橡皮筋:Group 跟随鼠标,内部一条从原点出发的线接到最后一个草稿点 */}
          {polyDraft.length > 0 && (
            <Group ref={rubberRef}>
              <Line
                points={[0, 0, polyDraft[polyDraft.length - 1].x, polyDraft[polyDraft.length - 1].y]}
                stroke={underbreakColor}
                strokeWidth={1.5}
                dash={[6, 4]}
                listening={false}
              />
            </Group>
          )}
          <Circle
            ref={cursorRef}
            radius={brushSize / 2}
            stroke="#333"
            strokeWidth={1}
            dash={[4, 3]}
            fill={overbreakColor}
            fillOpacity={0.08}
            listening={false}
            visible={false}
          />
        </Layer>
      </Stage>

      {lockedHint && <div className="lock-badge">设计人员模式:画布只读,可调整图层样式 / 锁定底图</div>}
    </div>
  )
}

function gridBounds() {
  // 与 sampleData.sceneBounds 保持一致的兜底范围
  return { minX: -7.5, minY: -1.7, maxX: 7.5, maxY: 7.1 }
}
