import { For, Show, createMemo } from "solid-js";
import { GROUP_LABEL, type PartGroup, type PartState } from "../types";
import type { EditorStore } from "../state/store";
import type { EditorController } from "../state/controller";

const GROUPS: PartGroup[] = ["hull", "door", "suspension", "thruster"];

interface Props {
  store: EditorStore;
  ctrl: EditorController;
}

export default function PartTree(props: Props) {
  const { store } = props;

  const grouped = createMemo(() => {
    const s = store.state();
    const map = new Map<PartGroup, PartState[]>();
    for (const g of GROUPS) map.set(g, []);
    for (const part of Object.values(s.parts)) {
      map.get(part.group)!.push(part);
    }
    for (const list of map.values()) list.sort((a, b) => a.seq - b.seq);
    return map;
  });

  const toggleFilter = (g: PartGroup) => {
    const next = store.activeGroupFilter() === g ? null : g;
    store.setActiveGroupFilter(next);
    props.ctrl.setGroupFilter(next);
  };

  return (
    <div class="panel part-tree">
      <h3>分件树</h3>
      <div class="tree-scroll">
        <For each={GROUPS}>
          {(g) => {
            const parts = () => grouped().get(g)!;
            const active = () => store.activeGroupFilter() === g;
            return (
              <div class="tree-group" classList={{ active: active() }}>
                <button class="group-header" onClick={() => toggleFilter(g)} title="点击只高亮这组,其余压成半透明">
                  <span class="group-dot" data-group={g} />
                  <span class="group-name">{GROUP_LABEL[g]}</span>
                  <span class="group-count">{parts().length}</span>
                </button>
                <Show when={active() || store.activeGroupFilter() === null}>
                  <ul>
                    <For each={parts()}>
                      {(part) => (
                        <li
                          classList={{ selected: store.selectedId() === part.id }}
                          onClick={() => store.setSelectedId(part.id)}
                        >
                          <span class="part-seq">#{part.seq}</span>
                          <span class="part-name">{part.name}</span>
                          <select
                            class="group-select"
                            value={part.group}
                            onClick={(e) => e.stopPropagation()}
                            onChange={(e) =>
                              props.ctrl.setPartGroup(part.id, e.currentTarget.value as PartGroup)
                            }
                          >
                            <For each={GROUPS}>
                              {(gg) => <option value={gg}>{GROUP_LABEL[gg]}</option>}
                            </For>
                          </select>
                          <button
                            class="eye-btn"
                            title={part.visible ? "隐藏" : "显示"}
                            onClick={(e) => {
                              e.stopPropagation();
                              props.ctrl.setPartVisible(part.id, !part.visible);
                            }}
                          >
                            {part.visible ? "👁" : "—"}
                          </button>
                        </li>
                      )}
                    </For>
                  </ul>
                </Show>
              </div>
            );
          }}
        </For>
      </div>
    </div>
  );
}
