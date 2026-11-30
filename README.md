# 科幻载具分件编辑器(运输艇)

在 3D 白模上沿表面轮廓切割、拆分科幻载具结构分件的编辑器。TypeScript + SolidJS + Babylon.js。

## 启动

```bash
npm install
npm run dev        # 开发服务器,自动开浏览器
npm test           # 单元 + 剧本测试(Vitest,15 个)
npm run build      # 类型检查 + 生产构建
node scripts/smoke.mjs   # 无头 Chrome 端到端冒烟(需先 npm run dev)
```

没有模型文件时,点工具栏 **内置运输艇** 即可载入程序化生成的运输艇白模(机身/舱门/悬挂/推进器区域齐全);**千件压力场** 生成 768 个独立分件用于流畅度验证。外部白模支持 `.glb / .gltf / .obj`。

## 操作

| 操作 | 方式 |
| --- | --- |
| 切割 | 切割工具(快捷键 C)→ 在同一分件表面依次点出轮廓 → 双击或 Enter 闭合 |
| 挤出 | 挤出工具(E)→ 点住分件表面拖动,射线与面平面求交,拖多远挤出多深 |
| 选择 | 选择工具(S)点模型,或在左侧分件树选 |
| 闭合/取消 | Enter/双击闭合,Esc 取消当前轮廓并回到选择工具 |
| 撤销/重做 | Ctrl+Z / Ctrl+Shift+Z,编号与贴合约束随历史整体保留 |
| 视图 | 透视 / 侧视 / 顶视 / 前视,四相机共用同一 target,切换不跳位 |

## 九条需求与代码落点

1. **按包围盒自动摆三视图、切视图不跳位** — `viewport/cameras.ts`。四个 `ArcRotateCamera` 共用模型包围盒中心作为 target,正交相机宽度按半径取;切相机只换方向/投影,target 不动。`reframeCameras` 在尺寸变化后只更新半径。
2. **沿鼠标轨迹切闭合轮廓、立刻生成编号分件** — `viewport/BabylonScene.ts`(拾取/轮廓线)+ `lib/cutter.ts`(`splitMeshByPolygon`)+ `state/controller.ts`(`applyCut`)。轮廓点拾取到表面后吸附到切割平面;三角形按 2D 投影分全内/全外/跨界,跨界用 Sutherland–Hodgman 裁剪再以重心坐标提升回原平面,两侧独立封盖。序号单调分配、回退不回收。
3. **拖面挤出、接缝贴合不留缝** — `lib/cutter.ts`(`extrudeFace`)+ `controller.propagateSeams`。挤出深度由鼠标射线与过锚点的面平面求交得到;相邻分件通过切割时建立的缝点链接(`store.buildSeamLinks`)+ 空间哈希(`findVerticesNearLoop`)双通道平移缝点。
4. **锁定贴合面、移动时贴着走** — `types.MateConstraint` + `store.seams`。切割自动在切割平面建锁定约束,检查器可开关;约束与缝点都进历史快照。
5. **改总长/轴距按比例重排、间距锁定** — `controller.resize`。非悬挂件沿长度轴缩放,悬挂本体不拉伸、按车轴位置平移;锁定约束的 gap 保持。
6. **三视图实时投影、侧视看前后关系** — `viewport/ProjectionRenderer.ts`,Canvas2D 把三角边投影到侧/顶/前三个正交平面,侧视横轴即长度方向(z),标注前后,选中件高亮带编号。
7. **分件树按舱门/悬挂/推进器分组、点组压暗其余** — `components/PartTree.tsx` + `BabylonScene.applyHighlight`,非本组材质 alpha 降到 0.18 且不可拾取。
8. **回退保留编号与贴合约束** — `state/store.ts` 的 `undo/redo`,深拷贝整个 `EditorState`(几何/约束/缝点/`nextSeq`),`nextSeq` 单调不回收。
9. **几千件流畅** — 冻结世界矩阵、共享材质、场景选择 octree;**静态合批**按钮把同组分件 `MergeMeshes` 成一个网格(冒烟实测 768 网格 17 FPS → 合批后 1 网格 48 FPS),切割/挤出时自动拆批恢复独立 mesh。剧本里的"第 37 刀发现偏左 → 回退 → 叠着看 → 再挤出两格"由 `__tests__/scenario.test.ts` 覆盖。

## 目录结构

```
src/
  lib/
    math.ts          向量/包围盒/2D 多边形包含等纯函数
    cutter.ts        平面切割、封盖、面挤出、缝点空间哈希、轴向缩放
    demoModel.ts     内置运输艇白模 + 千件压力场
  state/
    store.ts         SolidJS 信号 + EditorState 深拷贝历史栈 + 缝点链接
    controller.ts    业务编排:导入/切割/挤出/约束/重排/分组
  viewport/
    cameras.ts       四相机取景与无跳位切换
    BabylonScene.ts  场景、交互拾取、高亮、octree、静态合批
    ProjectionRenderer.ts  三视图 Canvas2D 投影
  components/        SolidJS UI:工具栏/分件树/检查器/视口
  __tests__/         Vitest:几何、历史、37 刀剧本
scripts/smoke.mjs    CDP 无头浏览器端到端冒烟
```

## 关键设计取舍

- **世界空间烘焙**:所有分件几何都烘焙在世界坐标、网格恒等变换,切割/挤出直接改顶点,历史快照只需拷贝几何缓冲,避免层级变换累积误差。
- **2D 裁剪 + 重心提升**:切割在轮廓平面的 2D 投影里做,交点用三角形重心坐标提升回 3D,保证内外两侧共享同一批交点、严丝合缝;投影退化(三角形垂直切割面)的三角形整体归外侧,防止除零和错误封盖。
- **合批与可编辑互斥**:静态合批只用于展示/转相机,任何切割或挤出动作自动拆批;合批网格的拾取通过命中点到各分件包围盒的距离反查具体分件。
