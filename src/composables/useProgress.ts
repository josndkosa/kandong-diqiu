/**
 * useProgress —— 学习进度在 localStorage 中的存取
 *
 * 本轮只定义数据形状与读写接口，实验室内还没有需要记录的具体步骤。
 * 后续每个实验室用 completeStep(labId, stepId) 记录“已亲手验证过什么”。
 */
import { ref } from 'vue'

/** 实验室标识（与路由 /lab/<id> 对应） */
export type LabId = 'earth-motion' | 'contour' | 'circulation'

export const LAB_IDS: readonly LabId[] = ['earth-motion', 'contour', 'circulation']

/** 单个实验室的进度 */
export interface LabProgress {
  /** 是否进入过 */
  visited: boolean
  /** 已完成的验证步骤 id 列表 */
  completedSteps: string[]
  /** 最近一次进入时间（ISO 8601 字符串） */
  lastVisitedAt: string | null
}

/** 整份进度 */
export interface ProgressState {
  /** 数据版本号，结构变更时递增并做迁移 */
  version: 1
  labs: Record<LabId, LabProgress>
  /** 最近一次写入时间（ISO 8601 字符串） */
  updatedAt: string | null
}

const STORAGE_KEY = 'kandong-diqiu:progress:v1'

function createEmptyLab(): LabProgress {
  return { visited: false, completedSteps: [], lastVisitedAt: null }
}

export function createEmptyProgress(): ProgressState {
  return {
    version: 1,
    labs: {
      'earth-motion': createEmptyLab(),
      contour: createEmptyLab(),
      circulation: createEmptyLab(),
    },
    updatedAt: null,
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

/** 把读到的任意 JSON 补齐成完整结构，坏数据一律回退到空进度 */
function normalize(raw: unknown): ProgressState {
  const next = createEmptyProgress()
  if (!isRecord(raw) || !isRecord(raw.labs)) return next
  for (const labId of LAB_IDS) {
    const lab = raw.labs[labId]
    if (!isRecord(lab)) continue
    next.labs[labId] = {
      visited: lab.visited === true,
      completedSteps: Array.isArray(lab.completedSteps)
        ? lab.completedSteps.filter((step): step is string => typeof step === 'string')
        : [],
      lastVisitedAt: typeof lab.lastVisitedAt === 'string' ? lab.lastVisitedAt : null,
    }
  }
  next.updatedAt = typeof raw.updatedAt === 'string' ? raw.updatedAt : null
  return next
}

export function loadProgress(): ProgressState {
  if (typeof localStorage === 'undefined') return createEmptyProgress()
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return createEmptyProgress()
    return normalize(JSON.parse(raw))
  } catch {
    // localStorage 被禁用或内容损坏时静默降级
    return createEmptyProgress()
  }
}

export function saveProgress(state: ProgressState): void {
  if (typeof localStorage === 'undefined') return
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state))
  } catch {
    // 配额写满 / 隐私模式等情况下不阻断页面
  }
}

/** 模块级单例，多个组件共享同一份内存状态 */
const progress = ref<ProgressState>(loadProgress())

export function useProgress() {
  function commit(): void {
    progress.value.updatedAt = new Date().toISOString()
    saveProgress(progress.value)
  }

  /** 标记进入过某实验室（后续由实验室页面在 onMounted 调用） */
  function markVisited(labId: LabId): void {
    const lab = progress.value.labs[labId]
    lab.visited = true
    lab.lastVisitedAt = new Date().toISOString()
    commit()
  }

  /** 记录一个已完成步骤（后续由各实验室的验证动作调用） */
  function completeStep(labId: LabId, stepId: string): void {
    const lab = progress.value.labs[labId]
    if (!lab.completedSteps.includes(stepId)) lab.completedSteps.push(stepId)
    lab.visited = true
    lab.lastVisitedAt = new Date().toISOString()
    commit()
  }

  function reset(): void {
    progress.value = createEmptyProgress()
    commit()
  }

  return { progress, markVisited, completeStep, reset }
}
