import { state } from '../store/state';

export default function Legend() {
  return (
    <div class="floating-card legend">
      <h4>图例</h4>
      <div class="row">
        <span class="swatch" style={{ background: '#4363d8', height: '6px' }} />
        <span>地铁线路</span>
      </div>
      <div class="row">
        <span class="swatch" style={{ background: '#2e7d32' }} />
        <span>公交骨干线</span>
      </div>
      <div class="row">
        <span class="swatch" style={{ background: '#546e7a' }} />
        <span>常规 / 支线公交</span>
      </div>
      <div class="row">
        <span class="dot" style={{ background: '#d7263d' }} />
        <span>换乘枢纽</span>
      </div>
      <div class="row">
        <span class="dot" style={{ background: '#fff', border: '2px solid #1d3557' }} />
        <span>地铁一般站</span>
      </div>
      <div class="row">
        <span class="dot" style={{ background: '#2a9d8f' }} />
        <span>骨干公交站</span>
      </div>
      <div class="row">
        <span class="dot" style={{ background: '#6c757d' }} />
        <span>普通公交站</span>
      </div>
      {state.layers().catchment && (
        <div class="row">
          <span class="swatch" style={{ background: 'rgba(0,180,216,0.35)', height: '10px' }} />
          <span>步行接驳圈</span>
        </div>
      )}
      {state.layers().pop && (
        <div class="row">
          <span
            class="swatch"
            style={{
              height: '10px',
              background: 'linear-gradient(90deg,#f7fcf5,#fec44f,#800026)',
            }}
          />
          <span>人口密度（人/km²）</span>
        </div>
      )}
    </div>
  );
}
