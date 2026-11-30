import { createSignal, onCleanup } from 'solid-js';

const [toast, setToast] = createSignal<string | null>(null);
let timer: ReturnType<typeof setTimeout> | undefined;

export function showToast(message: string, duration = 2200) {
  clearTimeout(timer);
  setToast(message);
  timer = setTimeout(() => setToast(null), duration);
}

export default function Toast() {
  onCleanup(() => clearTimeout(timer));
  return <>{toast() && <div class="toast">{toast()}</div>}</>;
}
