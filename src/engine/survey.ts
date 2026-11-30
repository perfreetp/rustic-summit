// 溪流调查表的矢量叠加层（Fabric 对象），始终浮在栅格层之上
import { Canvas, Circle, Polyline, Textbox, Triangle, Group, Line, type FabricObject } from 'fabric';
import type { SurveyPoint } from './types';
import type { Pt } from './geometry';
import { resamplePolyline, segmentFrame } from './geometry';

export interface SurveyObjects {
  group: Group;
  /** 常水位水面线，用于按调查表宽度绘制 */
  waterLines: Line[];
}

const COLOR = {
  center: '#39d6e0',
  water: 'rgba(64, 150, 255, 0.55)',
  point: '#2f7fe0',
  knick: '#ff9a2e',
  text: '#eaf6ff',
};

export function buildSurveyOverlay(
  fabric: Canvas,
  centerline: Pt[],
  survey: SurveyPoint[],
): SurveyObjects {
  const dense = resamplePolyline(centerline, 22);
  const objects: FabricObject[] = [];
  const waterLines: Line[] = [];

  // 溪流中心线（虚线）
  const center = new Polyline(
    dense.map((p) => ({ x: p.x, y: p.y })),
    {
      stroke: COLOR.center,
      strokeWidth: 2.5,
      strokeDashArray: [12, 8],
      fill: 'transparent',
      selectable: false,
      evented: false,
      opacity: 0.9,
    },
  );
  objects.push(center);

  // 常水位水面：每个调查点按水面宽画横向蓝线（项目坐标，宽度做像素比例换算）
  for (const sp of survey) {
    const halfPx = sp.waterWidth * 4.2; // 1m ≈ 4.2px 的示意比例
    const idx = nearestIndex(dense, sp);
    const f = segmentFrame(dense, Math.min(idx, dense.length - 2));
    const ln = new Line(
      [sp.x - f.nx * halfPx, sp.y - f.ny * halfPx, sp.x + f.nx * halfPx, sp.y + f.ny * halfPx],
      {
        stroke: COLOR.water,
        strokeWidth: 7,
        selectable: false,
        evented: false,
        opacity: 0.85,
      },
    );
    waterLines.push(ln);
    objects.push(ln);
  }

  // 调查点与标注
  for (const sp of survey) {
    if (sp.knickpoint) {
      const tri = new Triangle({
        left: sp.x,
        top: sp.y - 26,
        width: 22,
        height: 20,
        fill: COLOR.knick,
        stroke: '#7a4410',
        strokeWidth: 1.5,
        originX: 'center',
        originY: 'center',
        selectable: false,
        evented: false,
      });
      objects.push(tri);
      objects.push(makeLabel(`跌水 Δ${sp.dropHeight}m`, sp.x, sp.y - 46, COLOR.knick));
    }
    const dot = new Circle({
      left: sp.x,
      top: sp.y,
      radius: 7,
      fill: sp.knickpoint ? COLOR.knick : COLOR.point,
      stroke: '#0c2740',
      strokeWidth: 2,
      originX: 'center',
      originY: 'center',
      selectable: false,
      evented: false,
    });
    objects.push(dot);
    objects.push(makeLabel(`${sp.station} Q=${sp.discharge}`, sp.x + 14, sp.y - 16, COLOR.text));
  }

  const group = new Group(objects, {
    selectable: false,
    evented: false,
    subTargetCheck: false,
  });
  fabric.add(group);
  return { group, waterLines };
}

function makeLabel(text: string, x: number, y: number, color: string): Textbox {
  return new Textbox(text, {
    left: x,
    top: y,
    fontSize: 17,
    fontFamily: 'system-ui, sans-serif',
    fill: color,
    backgroundColor: 'rgba(10, 22, 34, 0.62)',
    padding: 3,
    selectable: false,
    evented: false,
    splitByGrapheme: true,
  });
}

function nearestIndex(line: Pt[], p: Pt): number {
  let best = 0;
  let bd = Infinity;
  line.forEach((q, i) => {
    const d = (q.x - p.x) ** 2 + (q.y - p.y) ** 2;
    if (d < bd) {
      bd = d;
      best = i;
    }
  });
  return best;
}
