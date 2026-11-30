import { reactive } from 'vue'

// 支持 ?view=overlay 深链直接进入叠合核对页
const q = new URLSearchParams(location.search)

export const store = reactive({
  view: q.get('view') === 'overlay' ? 'overlay' : 'section', // 'section' 剖切页 | 'overlay' 叠合核对页
  cutFloor: 5,       // 剖切面所在层(剖切页)
  currentFloor: 5,   // 叠合核对当前层(叠合页)
})
