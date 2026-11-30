# 全市公交地铁线网一张图 · 方案比选演示

基于 **SolidJS + MapLibre GL JS + Vite + TypeScript** 的全市公交/地铁线网可视化应用，
面向方案比选评审，单页内含四个视图。所有数据在浏览器端确定性生成，**完全离线可用，不依赖任何在线地图服务**。

## 运行

```bash
npm install
npm run dev      # 开发，默认 http://127.0.0.1:5173
npm run build    # 类型检查 + 生产构建，产物在 dist/
npm run preview  # 预览生产构建
node scripts/smoke.mjs   # 数据生成回归测试（规模/去重/接驳圈几何/片区指标）
```

> 首次安装或构建前会自动执行 `scripts/fetch-glyphs.mjs`，仅下载项目实际用到的
> CJK 字形 PBF 分片（约 77 片、15MB）到 `public/fonts`，保证中文标注离线可见。

## 四个视图

| 页签 | 能力 |
| --- | --- |
| **全市总览** | 全市 2 万余站点、900+ 线路按道路等级与走向铺开；缩放分层抽稀，全市视图只留骨干线与换乘枢纽；点击线路高亮、九片区快速定位、实时 zoom 层级提示 |
| **片区细看** | 片区 fitBounds 放大；线路列表点选高亮走向与沿线站点；步行接驳圈按口径（速度×时长）显示；总览页选中线路自动带入 |
| **图层与口径** | 地铁/公交/步行接驳/人口底图四个图层独立开关；步行速度、时长、标注口径可调；全部状态持久化到 localStorage |
| **对比视图** | 两个独立 MapLibre 实例并排；左右地图平移/缩放联动；点站点在对侧定位最近站并显示接驳圈；11 项线网密度与覆盖指标比选表，自动标注较优方 |

顶部「复制评审链接」把当前视图、图层、选线编码进 URL hash；「导出方案」下载含视图状态、
图层口径、选区与数据清单的 JSON，供评审方比选。

## 数据规模（确定性种子，可复现）

- 12 条地铁线路、约 890 条公交（骨干/常规/支线三级）
- 约 2.05 万个去重站点（换乘枢纽 / 地铁一般站 / 骨干大站 / 普通站四层）
- 三级道路网、900 个 1.2km 人口格网（约 1330 万人口）
- 城市生成耗时约 170–210ms（见 `src/lib/cityGen.ts` 的计时钩子）

## 关键技术决策

### 性能与抽稀（数万要素流畅缩放/平移/旋转）
- 数据按**层级拆成独立 GeoJSON 源**（线路 4 源、站点 4 源、道路 3 源），用图层 `minzoom` 控制露出，
  低 zoom 时引擎根本不把高密层提交给 GPU，而非靠过滤全量数据。
- 全部为矢量 GeoJSON，渲染与碰撞检测在 MapLibre  worker/GPU 管线完成，`fadeDuration:0` 让避让即时生效。
- 公交候选站就近地铁站用 500m **空间网格索引**，避免 O(n×m) 线性扫描。

### 标注避让与旋转
- 点标注 `text-rotation-alignment: viewport`，旋转/倾斜时文字始终朝上、不随地图歪斜。
- `text-variable-anchor`（四向让位）+ `text-allow-overlap:false` + `text-optional:true`，
  由 MapLibre 原生碰撞引擎在密集处自动隐藏/移位，保证不压字。
- 线路名走 `symbol-placement: line` 沿线走向重复标注。

### 坐标精度（重要坑点）
`src/lib/geo.ts` 的 `toLngLat` 统一把经纬度**舍入到 6 位小数（约 0.1m）**。
全精度平面投影会产生 15+ 位浮点经纬度，实测会导致 MapLibre GeoJSON 源瓦片切分在部分
GPU/无头环境挂起、`load` 事件不触发。舍入后对站点级几何无损且渲染稳定。

### 状态管理
- 轻量 Solid signal store（`src/store/state.ts`），图层/口径/选线/对比选区均持久化到 localStorage，
  切页或重开浏览器后保留。
- 地图组件 `TransitMap.tsx` 通过响应式 effect 订阅 store，命令式句柄（flyTo/fitBounds/jumpTo）经 ref 暴露。
- 对比页双图通过 `externalView {token, view}` 信号做单向联动，配合 `suppressSync` 防止回环。

### 接驳覆盖计算（`src/lib/stats.ts`）
100m 栅格标记各站接驳圈覆盖，再与 1.2km 人口格网逐格叠加，得到**人口加权覆盖率**与**地理面积覆盖率**
两个互补口径，而非用整体比例粗略估算。

## 目录结构

```
src/
  lib/        rng、城市生成、投影、GeoJSON 构建、地图样式、片区统计
  store/      全局信号状态与 localStorage/URL 编解码
  components/ TransitMap 地图封装、图例、Toast、图层开关
  pages/      四个视图
  context/    城市模型单例（只生成一次）
scripts/      字形预取、数据冒烟测试
public/fonts/ 离线 CJK 字形 PBF
```
