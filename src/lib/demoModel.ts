import { VertexData } from "@babylonjs/core/Meshes/mesh.vertexData";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";

/**
 * 程序化运输艇白模:盒体拼出机身、舱门区、悬挂臂、推进器舱。
 * 纯 VertexData 输出,与导入的外部白模走同一条切割管线。
 */
export function buildTransportBoat(): VertexData {
  const positions: number[] = [];
  const indices: number[] = [];

  const addBox = (
    cx: number,
    cy: number,
    cz: number,
    sx: number,
    sy: number,
    sz: number,
  ) => {
    const base = positions.length / 3;
    const hx = sx / 2, hy = sy / 2, hz = sz / 2;
    const corners: Array<[number, number, number]> = [
      [cx - hx, cy - hy, cz - hz],
      [cx + hx, cy - hy, cz - hz],
      [cx + hx, cy + hy, cz - hz],
      [cx - hx, cy + hy, cz - hz],
      [cx - hx, cy - hy, cz + hz],
      [cx + hx, cy - hy, cz + hz],
      [cx + hx, cy + hy, cz + hz],
      [cx - hx, cy + hy, cz + hz],
    ];
    for (const [x, y, z] of corners) positions.push(x, y, z);
    const faces: Array<[number, number, number]> = [
      [0, 1, 2], [0, 2, 3], // 后
      [4, 6, 5], [4, 7, 6], // 前
      [0, 4, 5], [0, 5, 1], // 底
      [3, 2, 6], [3, 6, 7], // 顶
      [0, 3, 7], [0, 7, 4], // 左
      [1, 5, 6], [1, 6, 2], // 右
    ];
    for (const [a, b, c] of faces) indices.push(base + a, base + b, base + c);
  };

  // 机身:长条形主舱(长度沿 z)
  addBox(0, 0.6, 0, 3.2, 1.6, 8.0);
  // 上部舰桥
  addBox(0, 1.75, -0.8, 2.2, 0.9, 3.4);
  // 前鼻锥(渐缩用两个错位盒近似)
  addBox(0, 0.5, 4.5, 2.4, 1.2, 1.4);
  addBox(0, 0.45, 5.35, 1.6, 0.9, 0.7);

  // 舱门区:左右侧壁各两块门板(贴在机身侧面)
  addBox(1.62, 0.55, -2.2, 0.12, 1.1, 1.5);
  addBox(-1.62, 0.55, -2.2, 0.12, 1.1, 1.5);
  addBox(1.62, 0.55, 0.8, 0.12, 1.1, 1.5);
  addBox(-1.62, 0.55, 0.8, 0.12, 1.1, 1.5);
  // 尾舱门
  addBox(0, 0.5, -4.05, 2.4, 1.2, 0.12);

  // 悬挂:四条悬挂臂 + 着陆滑橇
  for (const z of [-2.6, 2.6]) {
    for (const x of [-1.2, 1.2]) {
      addBox(x, -0.55, z, 0.28, 1.0, 0.28); // 臂
      addBox(x, -1.15, z, 0.5, 0.22, 0.9); // 铰接座
    }
    addBox(0, -1.45, z, 3.4, 0.18, 0.3); // 滑橇横梁
  }
  addBox(-1.2, -1.5, 0, 0.22, 0.18, 6.2); // 左纵梁
  addBox(1.2, -1.5, 0, 0.22, 0.18, 6.2); // 右纵梁

  // 推进器:尾部两侧发动机舱 + 喷口
  for (const x of [-1.15, 1.15]) {
    addBox(x, 0.75, -4.4, 0.85, 0.9, 1.1); // 发动机舱
    addBox(x, 0.75, -5.05, 0.65, 0.7, 0.35); // 喷口环
    addBox(x, 0.75, -5.3, 0.45, 0.5, 0.18); // 喷口芯
  }
  // 中央尾喷
  addBox(0, 0.4, -4.35, 1.0, 0.7, 0.8);

  const vd = new VertexData();
  vd.positions = positions;
  vd.indices = indices;
  const normals = new Float32Array(positions.length);
  VertexData.ComputeNormals(positions, indices, normals);
  vd.normals = normals;
  return vd;
}

/** 生成一个高密度小分件场景(压力测试:几千件流畅度),返回独立盒体几何数组 */
export function buildStressField(perSide = 16): VertexData[] {
  const out: VertexData[] = [];
  const addBox = (cx: number, cy: number, cz: number, s: number) => {
    const positions: number[] = [];
    const indices: number[] = [];
    const h = s / 2;
    const c: Array<[number, number, number]> = [
      [cx - h, cy - h, cz - h], [cx + h, cy - h, cz - h],
      [cx + h, cy + h, cz - h], [cx - h, cy + h, cz - h],
      [cx - h, cy - h, cz + h], [cx + h, cy - h, cz + h],
      [cx + h, cy + h, cz + h], [cx - h, cy + h, cz + h],
    ];
    for (const [x, y, z] of c) positions.push(x, y, z);
    const f: Array<[number, number, number]> = [
      [0, 1, 2], [0, 2, 3], [4, 6, 5], [4, 7, 6],
      [0, 4, 5], [0, 5, 1], [3, 2, 6], [3, 6, 7],
      [0, 3, 7], [0, 7, 4], [1, 5, 6], [1, 6, 2],
    ];
    for (const [a, b, cc] of f) indices.push(a, b, cc);
    const vd = new VertexData();
    vd.positions = positions;
    vd.indices = indices;
    vd.normals = new Float32Array(positions.length);
    VertexData.ComputeNormals(positions, indices, vd.normals);
    out.push(vd);
  };
  for (let i = 0; i < perSide; i++)
    for (let j = 0; j < perSide; j++)
      for (let k = 0; k < 3; k++) {
        addBox(
          (i - perSide / 2) * 0.42,
          (k - 1) * 0.42,
          (j - perSide / 2) * 0.42,
          0.34,
        );
      }
  return out;
}

export function vertexDataToGeo(vd: VertexData) {
  return {
    positions: new Float32Array(vd.positions!),
    indices: new Int32Array(vd.indices!),
  };
}

export function emptyVector(): Vector3 {
  return Vector3.Zero();
}
