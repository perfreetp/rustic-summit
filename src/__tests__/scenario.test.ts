import { describe, it, expect } from "vitest";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { splitMeshByPolygon, extrudeFace } from "../lib/cutter";
import { buildTransportBoat, vertexDataToGeo } from "../lib/demoModel";
import { bboxOf } from "../lib/math";

/** 剧本场景:连续切 37 刀 → 第 37 刀发现推进器偏左 → 回退一刀 → 再挤出对齐 */
describe("运输艇连续切割剧本(端到端几何)", () => {
  it("连续 37 次切割后件数递增,每次切割都产出闭合两侧", () => {
    const root = vertexDataToGeo(buildTransportBoat());
    let current = root;
    const produced = [root];
    for (let cut = 0; cut < 37; cut++) {
      // 在 z 方向不同位置切薄片轮廓,保证每刀都切到几何
      const z = -3.5 + cut * 0.18;
      const loop = [
        new Vector3(-3, -2, z),
        new Vector3(3, -2, z),
        new Vector3(3, 3, z),
        new Vector3(-3, 3, z),
      ];
      const out = splitMeshByPolygon(current.positions, current.indices, loop);
      expect(out.inside, `第 ${cut + 1} 刀应切出内侧件`).not.toBeNull();
      expect(out.outside, `第 ${cut + 1} 刀母体应保留`).not.toBeNull();
      const insideGeo = {
        positions: new Float32Array(out.inside!.positions!),
        indices: new Int32Array(out.inside!.indices!),
      };
      produced.push(insideGeo);
      current = {
        positions: new Float32Array(out.outside!.positions!),
        indices: new Int32Array(out.outside!.indices!),
      };
    }
    // 37 刀后:1 个母体 + 37 个切出件
    expect(produced).toHaveLength(38);
    // 每个切出件都是闭合的(有位置与索引,且索引为 3 的倍数)
    for (const g of produced) {
      expect(g.indices.length % 3).toBe(0);
      expect(g.positions.length).toBeGreaterThan(0);
    }
  });

  it("回退一刀后再挤出,几何仍然流形可用(模拟推进器对齐)", () => {
    const root = vertexDataToGeo(buildTransportBoat());
    // 第一刀
    const cut1 = splitMeshByPolygon(
      root.positions,
      root.indices,
      [
        new Vector3(-3, -2, -4),
        new Vector3(3, -2, -4),
        new Vector3(3, 3, -4),
        new Vector3(-3, 3, -4),
      ],
    );
    expect(cut1.inside).not.toBeNull();
    // 第二刀(模拟"切错")
    const cut2 = splitMeshByPolygon(
      new Float32Array(cut1.outside!.positions!),
      new Int32Array(cut1.outside!.indices!),
      [
        new Vector3(-3, -2, -3.5),
        new Vector3(3, -2, -3.5),
        new Vector3(3, 3, -3.5),
        new Vector3(-3, 3, -3.5),
      ],
    );
    expect(cut2.inside).not.toBeNull();

    // "回退一刀":丢弃 cut2 结果,回到 cut1 的内侧件 —— 几何与编号由 store 快照保证,
    // 这里验证回退后的几何仍可正常挤出
    const back = {
      positions: new Float32Array(cut1.inside!.positions!),
      indices: new Int32Array(cut1.inside!.indices!),
    };
    const faceCount = back.indices.length / 3;
    const { vertexData, seamLoop } = extrudeFace(back.positions, back.indices, faceCount - 1, 0.5);
    expect(vertexData.positions!.length).toBeGreaterThan(back.positions.length);
    expect(seamLoop).toHaveLength(3);

    // 挤出后整体包围盒沿挤出方向扩张
    const before = bboxOf(
      Array.from({ length: back.positions.length / 3 }, (_, i) => {
        const k = i * 3;
        return new Vector3(back.positions[k], back.positions[k + 1], back.positions[k + 2]);
      }),
    );
    const after = bboxOf(
      Array.from({ length: vertexData.positions!.length / 3 }, (_, i) => {
        const k = i * 3;
        return new Vector3(
          vertexData.positions![k],
          vertexData.positions![k + 1],
          vertexData.positions![k + 2],
        );
      }),
    );
    const grew =
      after.size.x >= before.size.x - 1e-6 &&
      after.size.y >= before.size.y - 1e-6 &&
      after.size.z >= before.size.z - 1e-6;
    expect(grew).toBe(true);
  });

  it("切割轮廓面积为零时安全失败而不是崩溃", () => {
    const root = vertexDataToGeo(buildTransportBoat());
    const loop = [
      new Vector3(0, 0, 0),
      new Vector3(0, 0, 0),
      new Vector3(0, 0, 0),
    ];
    expect(() => splitMeshByPolygon(root.positions, root.indices, loop)).not.toThrow();
  });
});
