import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { Plane } from "@babylonjs/core/Maths/math.plane";

export const v3 = (x: number, y: number, z: number) => new Vector3(x, y, z);
export const toTuple = (v: Vector3): [number, number, number] => [v.x, v.y, v.z];
export const fromTuple = (t: readonly [number, number, number]) => new Vector3(t[0], t[1], t[2]);

export const EPS = 1e-5;

/** 点到有向平面 normal·x = d 的有符号距离 */
export function planeSignedDistance(normal: Vector3, d: number, p: Vector3): number {
  return Vector3.Dot(normal, p) - d;
}

export function makePlane(normal: Vector3, point: Vector3): Plane {
  const n = normal.clone().normalize();
  return new Plane(n.x, n.y, n.z, -Vector3.Dot(n, point));
}

/** 线段与平面交点;s 为线段两端的有符号距离 */
export function intersectSegmentPlane(
  a: Vector3,
  b: Vector3,
  sa: number,
  sb: number,
  normal: Vector3,
  d: number,
): Vector3 {
  const t = sa / (sa - sb);
  return Vector3.Lerp(a, b, t);
}

export function clamp(x: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, x));
}

/** 多边形面积(2D,鞋带公式) */
export function polygonArea2D(poly: Array<[number, number]>): number {
  let a = 0;
  for (let i = 0, n = poly.length; i < n; i++) {
    const [x1, y1] = poly[i];
    const [x2, y2] = poly[(i + 1) % n];
    a += x1 * y2 - x2 * y1;
  }
  return a * 0.5;
}

/** 质心 */
export function centroid3D(points: Vector3[]): Vector3 {
  const c = Vector3.Zero();
  for (const p of points) c.addInPlace(p);
  return c.scaleInPlace(1 / points.length);
}

export function bboxOf(points: Vector3[]): {
  min: Vector3;
  max: Vector3;
  center: Vector3;
  size: Vector3;
} {
  const min = points[0].clone();
  const max = points[0].clone();
  for (let i = 1; i < points.length; i++) {
    min.minimizeInPlace(points[i]);
    max.maximizeInPlace(points[i]);
  }
  const center = min.add(max).scaleInPlace(0.5);
  const size = max.subtract(min);
  return { min, max, center, size };
}

/** 在由 normal 与切向 u/v 定义的平面内,把 3D 点转 2D */
export function projectToPlane(
  points: Vector3[],
  origin: Vector3,
  u: Vector3,
  v: Vector3,
): Array<[number, number]> {
  return points.map((p) => {
    const rel = p.subtract(origin);
    return [Vector3.Dot(rel, u), Vector3.Dot(rel, v)];
  });
}

/** 射线式判断 2D 点是否在多边形内 */
export function pointInPolygon2D(x: number, y: number, poly: Array<[number, number]>): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    const intersect =
      yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

/** 判断两轴对齐包围盒在某轴上是否重叠 */
export function rangesOverlap(
  aMin: number,
  aMax: number,
  bMin: number,
  bMax: number,
  eps = 1e-4,
): boolean {
  return aMin <= bMax + eps && bMin <= aMax + eps;
}

export function uid(prefix = "id"): string {
  return `${prefix}_${Math.random().toString(36).slice(2, 9)}${Date.now().toString(36).slice(-4)}`;
}
