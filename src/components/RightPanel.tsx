import { For } from 'solid-js';
import { app, setApp } from '../engine/state';
import { getEngine } from './CanvasStage';

export default function RightPanel() {
  const eng = getEngine();
  let fileRef: HTMLInputElement | undefined;

  const onPickFile = async (e: Event) => {
    const input = e.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    if (file) {
      setApp({ busy: '正在导入无人机正射影像…' });
      try {
        await eng.importBaseImage(file);
      } finally {
        setApp({ busy: '' });
        input.value = '';
      }
    }
  };

  return (
    <div class="panel right">
      <div class="section-title">溪流调查表（底图标注来源）</div>
      <For each={app.survey}>
        {(sp) => (
          <div class={`survey-card ${sp.knickpoint ? 'knick' : ''}`}>
            <div class="survey-id">
              <span>
                {sp.id} · {sp.station}
              </span>
              {sp.knickpoint && <span class="tag">跌水 Δ{sp.dropHeight}m</span>}
            </div>
            <div class="kv">
              <span>常水位宽</span>
              <b>{sp.waterWidth} m</b>
            </div>
            <div class="kv">
              <span>流量 Q</span>
              <b>{sp.discharge} m³/s</b>
            </div>
            <div class="kv">
              <span>常水位高程</span>
              <b>{sp.waterLevel} m</b>
            </div>
            <div class="kv">
              <span>备注</span>
              <span>{sp.note}</span>
            </div>
          </div>
        )}
      </For>
      <div class="hint">
        跌水段沟岸束窄，湿度遮罩自动收成窄条；用加湿笔刷在两侧来回补画可手工恢复湿区宽度。
      </div>

      <div class="section-title">植被与树种</div>
      <label class="switch">
        树种图层（独立开关对比）
        <input
          type="checkbox"
          checked={app.layers.find((l) => l.id === 'trees')?.visible ?? true}
          onChange={(e) => eng.setLayerVisible('trees', e.currentTarget.checked)}
        />
      </label>
      <label class="switch">
        植被层（草/灌丛）
        <input
          type="checkbox"
          checked={app.layers.find((l) => l.id === 'veg')?.visible ?? true}
          onChange={(e) => eng.setLayerVisible('veg', e.currentTarget.checked)}
        />
      </label>
      <div class="kv" style={{ margin: '6px 0' }}>
        <span>草/灌丛株丛（随湿度自动加密）</span>
        <b>{app.vegCount}</b>
      </div>
      <div class="kv" style={{ margin: '6px 0' }}>
        <span>乔木株数（落于沟岸干区）</span>
        <b>{app.treeCount}</b>
      </div>
      <button class="wide" style={{ width: '100%', margin: '6px 0' }} onClick={() => eng.regenerateVegetation()}>
        按当前遮罩重新布置种植点
      </button>
      <div class="hint">
        植被密度逐格读取遮罩湿度：水边高湿灌丛密、过渡带草本渐稀、裸土湿度≈0 自动留空。
      </div>

      <div class="section-title">底图与成果</div>
      <input ref={fileRef} type="file" accept="image/*" hidden onChange={onPickFile} />
      <button class="wide" style={{ width: '100%', margin: '6px 0' }} onClick={() => fileRef?.click()}>
        导入无人机倾斜摄影正射影像
      </button>
      <button
        class="primary wide"
        style={{ width: '100%', margin: '6px 0' }}
        onClick={() => eng.exportComposite()}
      >
        合成布置底图并导出 PNG
      </button>
      <div class="hint">
        导出按全分辨率合成沟底砾石、湿土（蒙版裁切）、遮罩、植被、树种，并叠加调查表矢量标注与图例，
        交绿化队定种植点。
      </div>

      {app.busy && <div class="survey-card" style={{ 'margin-top': '10px' }}>{app.busy}</div>}
    </div>
  );
}
