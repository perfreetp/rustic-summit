/* @refresh reload */
import { render } from 'solid-js/web';
import App from './App';
import { CityProvider } from './context/CityContext';
import './styles.css';

const root = document.getElementById('root');
if (!root) throw new Error('缺少 #root 挂载节点');

render(
  () => (
    <CityProvider>
      <App />
    </CityProvider>
  ),
  root,
);
