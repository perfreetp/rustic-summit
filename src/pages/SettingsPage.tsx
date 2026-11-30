import LayerToggles from '../components/LayerToggles';
import { catchmentRadiusM, resetSettings, state, updateCaliber } from '../store/state';
import { showToast } from '../components/Toast';

export default function SettingsPage() {
  return (
    <div class="page-row" style={{ 'justify-content': 'center' }}>
      <div class="side-panel panel" style={{ width: '560px', 'max-width': '100%' }}>
        <h3>图层开关与口径设置</h3>
        <p style={{ color: 'var(--text-muted)', 'font-size': '12px', 'line-height': 1.7 }}>
          所有设置自动保存在浏览器本地（localStorage）。切换到其他页面再回来，甚至关闭浏览器重新打开，
          图层开关、口径参数和选中线路都会保留。
        </p>

        <h4 style={{ margin: '18px 0 6px' }}>图层开关</h4>
        <LayerToggles />

        <h4 style={{ margin: '18px 0 6px' }}>步行接驳口径</h4>
        <div class="range-row">
          <div class="top">
            <span>步行速度</span>
            <span>
              <b>{state.caliber().walkSpeed.toFixed(1)}</b> km/h
            </span>
          </div>
          <input
            type="range"
            min="3"
            max="6"
            step="0.1"
            value={state.caliber().walkSpeed}
            onInput={(e) => updateCaliber({ walkSpeed: +e.currentTarget.value })}
          />
        </div>
        <div class="range-row">
          <div class="top">
            <span>可接受步行时长</span>
            <span>
              <b>{state.caliber().walkMinutes}</b> 分钟
            </span>
          </div>
          <input
            type="range"
            min="5"
            max="15"
            step="1"
            value={state.caliber().walkMinutes}
            onInput={(e) => updateCaliber({ walkMinutes: +e.currentTarget.value })}
          />
        </div>
        <div
          class="metric"
          style={{ margin: '6px 4px 14px', background: 'var(--primary-soft)', border: 'none' }}
        >
          <div class="label">推算接驳半径（速度 × 时长）</div>
          <div class="value" style={{ color: 'var(--primary)' }}>
            {catchmentRadiusM()}
            <span class="unit">米</span>
          </div>
        </div>

        <h4 style={{ margin: '18px 0 6px' }}>标注口径</h4>
        <div class="toggle-row">
          <div>
            <div>线路名标注</div>
            <div style={{ 'font-size': '11px', color: 'var(--text-muted)' }}>沿线路走向重复标注线路名</div>
          </div>
          <label class="switch">
            <input
              type="checkbox"
              checked={state.caliber().showRouteLabels}
              onChange={(e) => updateCaliber({ showRouteLabels: e.currentTarget.checked })}
            />
            <span class="slider" />
          </label>
        </div>
        <div class="toggle-row">
          <div>
            <div>站点名标注</div>
            <div style={{ 'font-size': '11px', color: 'var(--text-muted)' }}>
              密集处自动让位，旋转时始终朝上不压字
            </div>
          </div>
          <label class="switch">
            <input
              type="checkbox"
              checked={state.caliber().showStopLabels}
              onChange={(e) => updateCaliber({ showStopLabels: e.currentTarget.checked })}
            />
            <span class="slider" />
          </label>
        </div>

        <h4 style={{ margin: '22px 0 6px' }}>数据口径说明</h4>
        <ul style={{ 'font-size': '12px', color: 'var(--text-muted)', 'line-height': 1.8, 'padding-left': '18px' }}>
          <li>站点按 110m 栅格吸附去重，同一位置的公交与地铁站点合并为换乘站。</li>
          <li>线路分四级：地铁、公交骨干线（主干道走廊）、常规线（次干道）、支线（支路、短半径）。</li>
          <li>线网密度 = 片区内线路总长 / 片区面积；覆盖率按接驳圈与人口格网逐格叠加计算。</li>
          <li>标注抽稀阈值随 zoom 层级配置，要素在矢量引擎中做碰撞检测，旋转时文字保持朝上。</li>
        </ul>

        <div class="btn-row" style={{ margin: '20px 0 8px' }}>
          <button
            class="btn ghost-danger"
            onClick={() => {
              resetSettings();
              showToast('已恢复默认设置');
            }}
          >
            恢复全部默认
          </button>
        </div>
      </div>
    </div>
  );
}
