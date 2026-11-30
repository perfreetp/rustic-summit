import { describe, it, expect } from "vitest";
import { createEditorStore, buildSeamLinks } from "../state/store";

function boxGeo() {
  return {
    positions: new Float32Array([0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0]),
    indices: new Int32Array([0, 1, 2, 0, 2, 3]),
  };
}

describe("编辑器历史", () => {
  it("回退恢复几何,序号单调不回收", () => {
    const store = createEditorStore();
    store.mutate((d) => {
      const g = boxGeo();
      d.parts["p1"] = {
        id: "p1", seq: d.nextSeq, name: "机身 #1", group: "hull",
        visible: true, position: [0, 0, 0],
        bbox: { min: [0, 0, 0], max: [1, 1, 0], center: [0.5, 0.5, 0], size: [1, 1, 0] },
      };
      d.geometry["p1"] = g;
      d.children["p1"] = [];
      d.rootIds = ["p1"];
      d.nextSeq = 2;
    });
    expect(store.state().nextSeq).toBe(2);

    // 第二次提交:加一个约束
    store.mutate((d) => {
      d.constraints.push({
        id: "c1", partA: "p1", partB: "p1",
        normal: [0, 0, 1], dA: 1, dB: 1, gap: 0, locked: true,
      });
    });
    expect(store.state().constraints).toHaveLength(1);

    // 回退:约束消失,但 nextSeq 保持单调
    expect(store.undo()).toBe(true);
    expect(store.state().constraints).toHaveLength(0);
    expect(store.state().nextSeq).toBe(2);

    // 重做:约束回来
    expect(store.redo()).toBe(true);
    expect(store.state().constraints).toHaveLength(1);
  });

  it("没有历史时 undo/redo 返回 false", () => {
    const store = createEditorStore();
    expect(store.undo()).toBe(false);
    expect(store.redo()).toBe(false);
  });
});

describe("缝点链接", () => {
  it("重合顶点建立 link", () => {
    const a = new Float32Array([0, 0, 0, 1, 0, 0, 1, 1, 0]);
    const b = new Float32Array([0, 0, 0, 2, 0, 0]);
    const links = buildSeamLinks("pa", "pb", a, b, 1e-3);
    expect(links.length).toBe(1);
    expect(links[0].vertA).toBe(0);
    expect(links[0].vertB).toBe(0);
  });
});
