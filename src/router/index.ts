import { createRouter, createWebHashHistory } from 'vue-router'
import type { RouteRecordRaw } from 'vue-router'

const routes: RouteRecordRaw[] = [
  {
    path: '/',
    name: 'home',
    component: () => import('@/views/HomeView.vue'),
    meta: { title: '看懂地球 · 高中地理互动实验室' },
  },
  {
    path: '/lab/earth-motion',
    name: 'lab-earth-motion',
    component: () => import('@/views/LabEarthMotionView.vue'),
    meta: { title: '实验室 1 · 地球运动' },
  },
  {
    path: '/lab/contour',
    name: 'lab-contour',
    component: () => import('@/views/LabContourView.vue'),
    meta: { title: '实验室 2 · 等高线地形' },
  },
  {
    path: '/lab/circulation',
    name: 'lab-circulation',
    component: () => import('@/views/LabCirculationView.vue'),
    meta: { title: '实验室 3 · 大气环流与气候' },
  },
  {
    path: '/lab/urban',
    name: 'lab-urban',
    component: () => import('@/views/LabUrbanView.vue'),
    meta: { title: '城市空间 · 卫星近景与功能分区' },
  },
  {
    path: '/report',
    name: 'report',
    component: () => import('@/views/ReportView.vue'),
    meta: { title: '实验报告' },
  },
  {
    path: '/:pathMatch(.*)*',
    redirect: '/',
  },
]

const router = createRouter({
  history: createWebHashHistory(),
  routes,
  scrollBehavior: () => ({ top: 0 }),
})

router.afterEach((to) => {
  const title = typeof to.meta.title === 'string' ? to.meta.title : ''
  document.title = title ? `${title} · 看懂地球` : '看懂地球 · 高中地理互动实验室'
})

export default router
