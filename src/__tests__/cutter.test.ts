import { describe, it, expect } from "vitest";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { splitMeshByPolygon, extrudeFace, findVerticesNearLoop, scalePositionsAbout } from "../lib/cutter";
import { pointInPolygon2D, polygonArea2D, bboxOf } from "../lib/math";

/** 一个单位立方体的世界空间三角形数据 */
function cube(): { positions: Float32Array; indices: Int32Array } {
  const p: number[] = [];
  const c = 0.5;
  const corners: Array<[number, number, number]> = [
    [-c, -c, -c], [c, -c, -c], [c, c, -c], [-c, c, -c],
    [-c, -c, c], [c, -c, c], [c, c, c], [-c, c, c],
  ];
  for (const [x, y, z] of corners) p.push(x, y, z);
  const idx = [
    0, 1, 2, 0, 2, 3, 4, 6, 5, 4, 7, 6,
    0, 4, 5, 0, 5, 1, 3, 2, 6, 3, 6, 7,
    0, 3, 7, 0, 7, 4, 1, 5, 6, 1, 6, 2,
  ];
  return { positions: new Float32Array(p), indices: new Int32Array(idx) };
}

describe("2D 多边形工具", () => {
  it("点在多边形内/外判定正确", () => {
    const square: Array<[number, number]> = [[0, 0], [2, 0], [2, 2], [0, 2]];
    expect(pointInPolygon2D(1, 1, square)).toBe(true);
    expect(pointInPolygon2D(3, 1, square)).toBe(false);
  });
  it("鞋带面积", () => {
    expect(Math.abs(polygonArea2D([[0, 0], [2, 0], [2, 2], [0, 2]]))).toBe(4);
  });
});

describe("splitMeshByPolygon", () => {
  it("立方体被矩形轮廓切成两个闭合件,两侧都有封盖", () => {
    const { positions, indices } = cube();
    // 在 z=0 平面切一个覆盖整个截面的矩形
    const loop = [
      new Vector3(-0.6, -0.6, 0),
      new Vector3(0.6, -0.6, 0),
      new Vector3(0.6, 0.6, 0),
      new Vector3(-0.6, 0.6, 0),
    ];
    const out = splitMeshByPolygon(positions, indices, loop);
    expect(out.inside).not.toBeNull();
    expect(out.outside).not.toBeNull();
    // 顶点数:两侧各保留半立方体顶点 + 封盖 4 点
    expect(out.inside!.positions!.length / 3).toBeGreaterThanOrEqual(8);
    expect(out.outside!.positions!.length / 3).toBeGreaterThanOrEqual(8);
  });

  it("完全不相交的轮廓返回 inside=null,外侧保留全部原始三角形", () => {
    const { positions, indices } = cube();
    const loop = [
      new Vector3(10, 10, 10),
      new Vector3(11, 10, 10),
      new Vector3(11, 11, 10),
      new Vector3(10, 11, 10),
    ];
    const out = splitMeshByPolygon(positions, indices, loop);
    expect(out.inside).toBeNull();
    expect(out.outside).not.toBeNull();
    // 原立方体 12 个三角形全部保留(封盖是额外的独立几何,索引数只会更多)
    expect((out.outside!.indices! as ArrayLike<number>).length).toBeGreaterThanOrEqual(indices.length);
  });

  it("切割结果两侧三角形总数不小于原始数量(无面丢失)", () => {
    const { positions, indices } = cube();
    const loop = [
      new Vector3(-0.6, -0.2, -0.6),
      new Vector3(0.6, -0.2, -0.6),
      new Vector3(0.6, 0.2, 0.6),
      new Vector3(-0.6, 0.2, 0.6),
    ];
    const out = splitMeshByPolygon(positions, indices, loop);
    const triCount = (vd: { indices?: unknown } | null) =>
      vd?.indices ? ((vd.indices as ArrayLike<number>).length) / 3 : 0;
    expect(triCount(out.inside) + triCount(out.outside)).toBeGreaterThanOrEqual(indices.length / 3);
  });
});

describe("extrudeFace", () => {
  it("挤出后顶点数增加 3,新增侧墙与新面", () => {
    const { positions, indices } = cube();
    const before = positions.length / 3;
    const { vertexData, seamLoop, normal } = extrudeFace(positions, indices, 0, 0.4);
    expect(vertexData.positions!.length / 3).toBe(before + 3);
    expect(seamLoop.length).toBe(3);
    expect(normal.lengthSquared()).toBeCloseTo(1, 5);
    // 索引增加:3 侧墙×2 三角 + 1 新面 = 7 个三角形 = 21 索引
    expect((vertexData.indices as number[]).length - indices.length).toBe(21);
  });
});

describe("缝点与缩放", () => {
  it("空间哈希能找到容差内顶点", () => {
    const positions = new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]);
    const loop = [new Vector3(0.0005, 0.0005, 0)];
    const hit = findVerticesNearLoop(positions, loop, 1e-2);
    expect(hit.has(0)).toBe(true);
    expect(hit.has(1)).toBe(false);
  });
  it("关于原点缩放", () => {
    const positions = new Float32Array([1, 2, 3]);
    scalePositionsAbout(positions, new Vector3(0, 0, 0), new Vector3(2, 1, 1));
    expect(Array.from(positions)).toEqual([2, 2, 3]);
  });
  it("bbox 工具", () => {
    const bb = bboxOf([new Vector3(-1, -2, -3), new Vector3(1, 2, 3)]);
    expect(bb.size.x).toBe(2);
    expect(bb.center.y).toBe(0);
  });
});
