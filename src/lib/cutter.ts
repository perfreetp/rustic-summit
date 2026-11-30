import { VertexData } from "@babylonjs/core/Meshes/mesh.vertexData";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import earcut from "earcut";
import { centroid3D, pointInPolygon2D, projectToPlane } from "./math";

type FloatArray = Float32Array | number[];

export interface PlaneFrame {
  normal: Vector3;
  origin: Vector3;
  u: Vector3;
  v: Vector3;
}

/** Newell 法求平均法线(对近共面点稳健),再正交化出平面基 */
export function computePlaneFrame(points: Vector3[]): PlaneFrame {
  const origin = centroid3D(points);
  const normal = Vector3.Zero();
  for (let i = 0; i < points.length; i++) {
    const a = points[i].subtract(origin);
    const b = points[(i + 1) % points.length].subtract(origin);
    normal.x += a.y * b.z - a.z * b.y;
    normal.y += a.z * b.x - a.x * b.z;
    normal.z += a.x * b.y - a.y * b.x;
  }
  normal.normalize();
  const ref = Math.abs(normal.y) < 0.9 ? new Vector3(0, 1, 0) : new Vector3(1, 0, 0);
  const u = Vector3.Cross(ref, normal).normalize();
  const v = Vector3.Cross(normal, u).normalize();
  return { normal, origin, u, v };
}

/** 用 earcut 三角化平面多边形(投影到 frame 的 u/v),绕向对齐 frame.normal */
export function triangulatePolygon(points: Vector3[], frame: PlaneFrame): number[] {
  const flat: number[] = [];
  for (const p of points) {
    const rel = p.subtract(frame.origin);
    flat.push(Vector3.Dot(rel, frame.u), Vector3.Dot(rel, frame.v));
  }
  const tris = earcut(flat);
  const indices: number[] = [];
  for (let i = 0; i < tris.length; i += 3) {
    const a = points[tris[i]];
    const b = points[tris[i + 1]];
    const c = points[tris[i + 2]];
    const n = Vector3.Cross(b.subtract(a), c.subtract(a));
    if (Vector3.Dot(n, frame.normal) >= 0) indices.push(tris[i], tris[i + 2], tris[i + 1]);
    else indices.push(tris[i], tris[i + 1], tris[i + 2]);
  }
  return indices;
}

function fragmentsToVertexData(
  fragments: Vector3[][],
  capLoop: Vector3[] | null,
  frame: PlaneFrame | null,
  /** 封盖法线相对 frame.normal 的朝向:内侧件朝 -normal,外侧件朝 +normal */
  capSign: 1 | -1,
): VertexData {
  const positions: number[] = [];
  const indices: number[] = [];
  for (const frag of fragments) {
    const base = positions.length / 3;
    for (const p of frag) positions.push(p.x, p.y, p.z);
    for (let i = 1; i < frag.length - 1; i++) indices.push(base, base + i, base + i + 1);
  }
  if (capLoop && capLoop.length >= 3 && frame) {
    const capBase = positions.length / 3;
    for (const p of capLoop) positions.push(p.x, p.y, p.z);
    const capIdx = triangulatePolygon(capLoop, frame);
    for (let i = 0; i < capIdx.length; i += 3) {
      if (capSign === -1) indices.push(capBase + capIdx[i], capBase + capIdx[i + 1], capBase + capIdx[i + 2]);
      else indices.push(capBase + capIdx[i], capBase + capIdx[i + 2], capBase + capIdx[i + 1]);
    }
  }
  const normals: number[] = new Array(positions.length).fill(0);
  const vd = new VertexData();
  vd.positions = positions;
  vd.indices = indices;
  VertexData.ComputeNormals(positions, indices, normals);
  vd.normals = normals;
  return vd;
}

export interface MeshSplitOutput {
  inside: VertexData | null;
  outside: VertexData | null;
  capLoop: Vector3[];
  frame: PlaneFrame;
}

type Pt2 = [number, number];

/** 2D Sutherland–Hodgman:把 subject 裁剪到 clip 多边形内/外 */
function clipPolygon2D(subject: Pt2[], clip: Pt2[], keepInside: boolean): Pt2[] {
  let out = subject.map((p) => [...p] as Pt2);
  const side = (p: Pt2, a: Pt2, b: Pt2) =>
    (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]);
  for (let k = 0; k < clip.length; k++) {
    const a = clip[k];
    const b = clip[(k + 1) % clip.length];
    const input = out;
    out = [];
    const isIn = (p: Pt2) => {
      const s = side(p, a, b);
      return keepInside ? s >= -1e-9 : s <= 1e-9;
    };
    for (let i = 0; i < input.length; i++) {
      const cur = input[i];
      const prev = input[(i + input.length - 1) % input.length];
      const curIn = isIn(cur);
      const prevIn = isIn(prev);
      if (curIn !== prevIn) {
        const t = side(prev, a, b) / (side(prev, a, b) - side(cur, a, b));
        out.push([prev[0] + (cur[0] - prev[0]) * t, prev[1] + (cur[1] - prev[1]) * t]);
      }
      if (curIn) out.push(cur);
    }
    if (out.length === 0) break;
  }
  return out;
}

/** 把 2D 点用三角形重心坐标提升回 3D 原三角形平面 */
function liftToTriangle(points2d: Pt2[], tri2d: Pt2[], tri3d: Vector3[]): Vector3[] {
  const [a, b, c] = tri2d;
  const den = (b[1] - c[1]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[1] - c[1]);
  if (Math.abs(den) < 1e-12) return [];
  return points2d.map((p) => {
    const w1 = ((b[1] - c[1]) * (p[0] - c[0]) + (c[0] - b[0]) * (p[1] - c[1])) / den;
    const w2 = ((c[1] - a[1]) * (p[0] - c[0]) + (a[0] - c[0]) * (p[1] - c[1])) / den;
    const w3 = 1 - w1 - w2;
    return tri3d[0].scale(w1).add(tri3d[1].scale(w2)).add(tri3d[2].scale(w3));
  });
}

/** 2D 三角形面积(带符号) */
function triArea2D(a: Pt2, b: Pt2, c: Pt2): number {
  return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
}

/** 去掉裁剪结果里的重复点与退化边 */
function sanitize2D(poly: Pt2[], eps = 1e-9): Pt2[] {
  const out: Pt2[] = [];
  for (const p of poly) {
    const last = out[out.length - 1];
    if (!last || Math.abs(last[0] - p[0]) > eps || Math.abs(last[1] - p[1]) > eps) out.push(p);
  }
  if (out.length >= 2) {
    const first = out[0];
    const last = out[out.length - 1];
    if (Math.abs(last[0] - first[0]) <= eps && Math.abs(last[1] - first[1]) <= eps) out.pop();
  }
  return out;
}

/**
 * 主切割:源网格三角形按轮廓分为全内/全外/跨界三类。
 * 跨界三角形在 2D 投影中用 Sutherland–Hodgman 裁剪,再以重心坐标提升回原平面;
 * 退化(投影面积≈0)三角形整体归外侧,不参与封盖。两侧分别独立封盖。
 * 输入输出均为世界坐标(编辑器分件统一烘焙在世界空间,单位变换)。
 */
export function splitMeshByPolygon(
  sourcePositions: FloatArray,
  sourceIndices: Int32Array | number[],
  worldPoints: Vector3[],
): MeshSplitOutput {
  const frame = computePlaneFrame(worldPoints);
  const polygon = worldPoints.map((p) => {
    const d = Vector3.Dot(p.subtract(frame.origin), frame.normal);
    return p.subtract(frame.normal.scale(d)); // 拾取点吸附到切割平面
  });
  const poly2d = sanitize2D(projectToPlane(polygon, frame.origin, frame.u, frame.v));

  const insideFrags: Vector3[][] = [];
  const outsideFrags: Vector3[][] = [];
  const tri = [Vector3.Zero(), Vector3.Zero(), Vector3.Zero()];

  for (let i = 0; i < sourceIndices.length; i += 3) {
    const ia = sourceIndices[i] * 3;
    const ib = sourceIndices[i + 1] * 3;
    const ic = sourceIndices[i + 2] * 3;
    tri[0].copyFromFloats(sourcePositions[ia], sourcePositions[ia + 1], sourcePositions[ia + 2]);
    tri[1].copyFromFloats(sourcePositions[ib], sourcePositions[ib + 1], sourcePositions[ib + 2]);
    tri[2].copyFromFloats(sourcePositions[ic], sourcePositions[ic + 1], sourcePositions[ic + 2]);

    const proj2d = projectToPlane(tri, frame.origin, frame.u, frame.v);

    // 投影退化(三角形垂直于切割平面):整体归外侧,避免重心除零与错误封盖
    if (Math.abs(triArea2D(proj2d[0], proj2d[1], proj2d[2])) < 1e-10) {
      outsideFrags.push(tri.map((p) => p.clone()));
      continue;
    }

    const flags = proj2d.map(([x, y]) => pointInPolygon2D(x, y, poly2d));
    const inCount = flags.filter(Boolean).length;

    if (inCount === 3) {
      insideFrags.push(tri.map((p) => p.clone()));
      continue;
    }
    if (inCount === 0) {
      // 仍需排除"轮廓完全落在三角形内部"的跨界情形
      const inClip = sanitize2D(clipPolygon2D(proj2d, poly2d, true));
      if (inClip.length >= 3) {
        const lift = liftToTriangle(inClip, proj2d, tri);
        if (lift.length >= 3) insideFrags.push(lift);
        // 三角形减去轮廓内区域可能是带洞多边形,保守起见原三角形留外侧,
        // 重叠面在视觉上被内侧件覆盖,不产生空洞
        outsideFrags.push(tri.map((p) => p.clone()));
      } else {
        outsideFrags.push(tri.map((p) => p.clone()));
      }
      continue;
    }

    // 跨界:内外两侧分别裁剪
    const inClip = sanitize2D(clipPolygon2D(proj2d, poly2d, true));
    if (inClip.length >= 3) {
      const lift = liftToTriangle(inClip, proj2d, tri);
      if (lift.length >= 3) insideFrags.push(lift);
    }
    const outClip = sanitize2D(clipPolygon2D(proj2d, poly2d, false));
    if (outClip.length >= 3) {
      const lift = liftToTriangle(outClip, proj2d, tri);
      if (lift.length >= 3) outsideFrags.push(lift);
    }
    // 裁剪数值失败时兜底,保证不丢面
    if (!inClip.length && !outClip.length) {
      outsideFrags.push(tri.map((p) => p.clone()));
    }
  }

  const inside = insideFrags.length ? fragmentsToVertexData(insideFrags, polygon, frame, -1) : null;
  const outside = outsideFrags.length ? fragmentsToVertexData(outsideFrags, polygon, frame, 1) : null;
  return { inside, outside, capLoop: polygon, frame };
}

/**
 * 面挤出:faceId 对应三角面沿其法线平移 distance,三边补墙,其余几何不动。
 * 返回新 VertexData 与挤出后新面的三角环(用于接缝传播)。
 */
export function extrudeFace(
  positions: FloatArray,
  indices: Int32Array | number[],
  faceId: number,
  distance: number,
): { vertexData: VertexData; seamLoop: Vector3[]; normal: Vector3 } {
  const out: number[] = Array.from(positions);
  const outIdx: number[] = Array.from(indices);

  const a = readVert(positions, indices[faceId * 3]);
  const b = readVert(positions, indices[faceId * 3 + 1]);
  const c = readVert(positions, indices[faceId * 3 + 2]);
  const normal = Vector3.Cross(b.subtract(a), c.subtract(a)).normalize();
  const delta = normal.scale(distance);

  const base = out.length / 3;
  const moved = [a.add(delta), b.add(delta), c.add(delta)];
  for (const p of moved) out.push(p.x, p.y, p.z);
  const [na, nb, nc] = [base, base + 1, base + 2];

  // 三面侧墙
  const walls: Array<[number, number, number, number]> = [
    [indices[faceId * 3], indices[faceId * 3 + 1], nb, na],
    [indices[faceId * 3 + 1], indices[faceId * 3 + 2], nc, nb],
    [indices[faceId * 3 + 2], indices[faceId * 3], na, nc],
  ];
  for (const [e0, e1, e2, e3] of walls) outIdx.push(e0, e1, e2, e0, e2, e3);
  outIdx.push(na, nc, nb); // 朝外的新面

  const normals: number[] = new Array(out.length).fill(0);
  const vd = new VertexData();
  vd.positions = out;
  vd.indices = outIdx;
  VertexData.ComputeNormals(out, outIdx, normals);
  vd.normals = normals;
  return { vertexData: vd, seamLoop: moved, normal };
}

function readVert(positions: FloatArray, index: number): Vector3 {
  const i = index * 3;
  return new Vector3(positions[i], positions[i + 1], positions[i + 2]);
}

/** 把指定顶点沿 delta 平移(接缝传播:相邻分件缝环跟着走,不留缝) */
export function shiftVertices(positions: Float32Array, vertexIndices: Set<number>, delta: Vector3): void {
  for (const vi of vertexIndices) {
    const i = vi * 3;
    positions[i] += delta.x;
    positions[i + 1] += delta.y;
    positions[i + 2] += delta.z;
  }
}

/** 空间哈希:找距离缝环 tolerance 内的顶点索引 */
export function findVerticesNearLoop(
  positions: Float32Array,
  loop: Vector3[],
  tolerance: number,
): Set<number> {
  const cell = Math.max(tolerance, 1e-4);
  const hash = new Map<string, number[]>();
  const key = (x: number, y: number, z: number) =>
    `${Math.floor(x / cell)},${Math.floor(y / cell)},${Math.floor(z / cell)}`;
  for (let i = 0, n = positions.length / 3; i < n; i++) {
    const k = key(positions[i * 3], positions[i * 3 + 1], positions[i * 3 + 2]);
    const bucket = hash.get(k);
    if (bucket) bucket.push(i);
    else hash.set(k, [i]);
  }
  const hit = new Set<number>();
  const tol2 = tolerance * tolerance;
  for (const p of loop) {
    const cx = Math.floor(p.x / cell);
    const cy = Math.floor(p.y / cell);
    const cz = Math.floor(p.z / cell);
    for (let dx = -1; dx <= 1; dx++)
      for (let dy = -1; dy <= 1; dy++)
        for (let dz = -1; dz <= 1; dz++) {
          const bucket = hash.get(`${cx + dx},${cy + dy},${cz + dz}`);
          if (!bucket) continue;
          for (const vi of bucket) {
            const ex = positions[vi * 3] - p.x;
            const ey = positions[vi * 3 + 1] - p.y;
            const ez = positions[vi * 3 + 2] - p.z;
            if (ex * ex + ey * ey + ez * ez <= tol2) hit.add(vi);
          }
        }
  }
  return hit;
}

/** 关于 origin 做轴向缩放(参数化重排用) */
export function scalePositionsAbout(positions: Float32Array, origin: Vector3, scale: Vector3): void {
  for (let i = 0, n = positions.length / 3; i < n; i++) {
    positions[i * 3] = origin.x + (positions[i * 3] - origin.x) * scale.x;
    positions[i * 3 + 1] = origin.y + (positions[i * 3 + 1] - origin.y) * scale.y;
    positions[i * 3 + 2] = origin.z + (positions[i * 3 + 2] - origin.z) * scale.z;
  }
}
