import { Show, createMemo } from "solid-js";
import { GROUP_LABEL, type PartGroup } from "../types";
import type { EditorStore } from "../state/store";
import type { EditorController } from "../state/controller";

interface Props {
  store: EditorStore;
  ctrl: EditorController;
}

export default function Inspector(props: Props) {
  const { store } = props;

  const selected = createMemo(() => {
    const id = store.selectedId();
    return id ? store.state().parts[id] : null;
  });

  const relatedConstraints = createMemo(() => {
    const id = store.selectedId();
    if (!id) return [];
    return store.state().constraints.filter((c) => c.partA === id || c.partB === id);
  });

  const partName = (id: string) => store.state().parts[id]?.name ?? id;

  return (
    <div class="panel inspector">
      <h3>检查器</h3>
      <Show when={selected()} fallback={<p class="muted">未选中分件。用选择工具点模型,或在分件树里选。</p>}>
        {(part) => (
          <div class="inspector-body">
            <div class="kv"><span>编号</span><b>#{part().seq}</b></div>
            <div class="kv"><span>名称</span><b>{part().name}</b></div>
            <div class="kv">
              <span>分组</span>
              <select
                value={part().group}
                onChange={(e) => props.ctrl.setPartGroup(part().id, e.currentTarget.value as PartGroup)}
              >
                {(Object.keys(GROUP_LABEL) as PartGroup[]).map((g) => (
                  <option value={g}>{GROUP_LABEL[g]}</option>
                ))}
              </select>
            </div>
            <div class="kv">
              <span>尺寸</span>
              <b>
                {part().bbox.size.map((v) => v.toFixed(2)).join(" × ")}
              </b>
            </div>

            <h4>贴合面约束({relatedConstraints().length})</h4>
            <Show when={relatedConstraints().length} fallback={<p class="muted">切割会自动生成锁定贴合面。</p>}>
              <ul class="constraint-list">
                {relatedConstraints().map((c) => {
                  const other = c.partA === part().id ? c.partB : c.partA;
                  return (
                    <li>
                      <label class="lock-row">
                        <input
                          type="checkbox"
                          checked={c.locked}
                          onChange={() => props.ctrl.toggleConstraintLock(c.id)}
                        />
                        <span class="lock-icon">{c.locked ? "🔒" : "🔓"}</span>
                        <span class="lock-target">{partName(other)}</span>
                        <span class="lock-gap">gap {c.gap.toFixed(3)}</span>
                      </label>
                    </li>
                  );
                })}
              </ul>
            </Show>
          </div>
        )}
      </Show>
    </div>
  );
}
