/**
 * 课堂大字投屏模式
 *
 * 模块级单例：所有组件共享同一份状态；持久化到 localStorage。
 * 开启时给 <html> 挂 `mode-classroom`，tokens.css 里的字号与对比度覆盖随之生效。
 */
import { ref } from 'vue'

const STORAGE_KEY = 'kandong-diqiu:classroom:v1'
const CLASS_NAME = 'mode-classroom'

/** 当前是否处于课堂大字模式 */
const classroomMode = ref(false)

function applyClass(on: boolean): void {
  if (typeof document === 'undefined') return
  document.documentElement.classList.toggle(CLASS_NAME, on)
}

function load(): boolean {
  if (typeof localStorage === 'undefined') return false
  try {
    return localStorage.getItem(STORAGE_KEY) === 'on'
  } catch {
    // 隐私模式 / localStorage 被禁用时静默降级
    return false
  }
}

function save(on: boolean): void {
  if (typeof localStorage === 'undefined') return
  try {
    localStorage.setItem(STORAGE_KEY, on ? 'on' : 'off')
  } catch {
    // 配额写满时不影响页面
  }
}

/** 读取持久化状态并同步 <html> class（App 挂载时调用，保证刷新后保留） */
export function initClassroomMode(): void {
  classroomMode.value = load()
  applyClass(classroomMode.value)
}

/** 切换课堂大字模式并持久化 */
export function toggleClassroomMode(): void {
  classroomMode.value = !classroomMode.value
  applyClass(classroomMode.value)
  save(classroomMode.value)
}

export { classroomMode }
