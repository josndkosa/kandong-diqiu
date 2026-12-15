<script setup lang="ts">
/**
 * 实验室 2 · 右侧 3D 交互山体
 *
 * 网格顶点高度直接取自 useTerrain 的同一张高程网格（getElevationGrid），
 * 与 2D 等高线图、剖面图完全同源；着色器按海拔设色并叠加与 2D 同步的等高线。
 *
 * 四大联动：
 *   - 水平水位切面：半透明水面随 waterLevel 升降，交界线用 2D 同源的 Marching Squares 线段描出；
 *   - 2D → 3D 探针：光标处亮起金色光点 + 细垂线；
 *   - 贴地剖面轨迹：2D 剖面线同步渲染成亮金色曲线；
 *   - 选址柱标：安全青色、危险红色。
 *
 * 相机是手写的轻量球面轨道控制（拖动 360° 旋转、滚轮缩放、阻尼平滑、复位视角），
 * 组件卸载时完整释放几何体、材质、渲染器（含 forceContextLoss）、ResizeObserver 与事件监听。
 */
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import * as THREE from 'three'
import { Line2 } from 'three/examples/jsm/lines/Line2.js'
import { LineGeometry } from 'three/examples/jsm/lines/LineGeometry.js'
import { LineMaterial, type LineMaterialParameters } from 'three/examples/jsm/lines/LineMaterial.js'
import { LineSegments2 } from 'three/examples/jsm/lines/LineSegments2.js'
import { LineSegmentsGeometry } from 'three/examples/jsm/lines/LineSegmentsGeometry.js'
import {
  DEFAULT_GRID,
  ELEVATION_RANGE,
  RIDGE_LINE,
  TERRAIN_FEATURES,
  VALLEY_LINE,
  elevationAt,
  extractContours,
  getElevationGrid,
  sampleProfile,
  type ProfileLine,
  type SiteMark,
  type UV,
} from '@/composables/useTerrain'

const props = defineProps<{
  /** 水位切片（米）；0 表示未注水 */
  waterLevel: number
  /** 2D 光标位置：null 表示移出图幅 */
  probe: UV | null
  /** 当前剖面线 */
  profileLine: ProfileLine | null
  /** 选址挑战落点 */
  marks: readonly SiteMark[]
  /** 是否显示山脊线 / 山谷线等部位标记 */
  showFeatures: boolean
  /** 露营点落在山谷时：山谷线红色闪烁警示 */
  alertValley: boolean
}>()

/* ================= 尺度 ================= */

/** 垂直比例：1 m 海拔对应的世界单位（水平 1 单位 = 1000 m，垂直夸大 1.55 倍） */
const VS = 1.55 / 1000
/** 地质剖面侧壁向下延伸的深度（世界单位） */
const BASE_DEPTH = 0.18
/** 场景清屏色：与方案 B 黑曜石面板无缝融入 */
const CLEAR_COLOR = 0x040812
const GRID = DEFAULT_GRID

const hostRef = ref<HTMLDivElement | null>(null)
const errorText = ref('')

/* ================= 着色器 ================= */

/* ---- 地表：写实地理微缩沙盘 ---- */

const TERRAIN_VERT = /* glsl */ `
attribute float aHeight;
attribute float aAO;
attribute vec2 aUV;
varying float vHeight;
varying float vAO;
varying vec2 vUV;
varying vec3 vNormalW;
varying vec3 vWorldPos;
void main() {
  vHeight = aHeight;
  vAO = aAO;
  vUV = aUV;
  vNormalW = normalize(mat3(modelMatrix) * normal);
  vec4 world = modelMatrix * vec4(position, 1.0);
  vWorldPos = world.xyz;
  gl_Position = projectionMatrix * viewMatrix * world;
}`

const TERRAIN_FRAG = /* glsl */ `
uniform vec3 uSun;
uniform vec3 uSky;
uniform vec3 uGround;
uniform vec3 uCamPos;
uniform float uMin;
uniform float uMax;
uniform float uInterval;
uniform float uIndex;
uniform float uWaterLevel;
varying float vHeight;
varying float vAO;
varying vec2 vUV;
varying vec3 vNormalW;
varying vec3 vWorldPos;

/* ---- 程序化噪声：确定性哈希 + 平滑值噪声 ---- */
float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = hash21(i);
  float b = hash21(i + vec2(1.0, 0.0));
  float c = hash21(i + vec2(0.0, 1.0));
  float d = hash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}

/* 三层岩石颗粒：手指数尺度，越往下越细 */
float rockDetail(vec2 p) {
  float h = 0.0;
  h += vnoise(p * 12.0) * 0.6;
  h += vnoise(p * 27.0 + 13.7) * 0.28;
  h += vnoise(p * 52.0 - 7.3) * 0.12;
  return h;
}

vec3 aces(vec3 x) {
  float a = 2.51;
  float b = 0.03;
  float c = 2.43;
  float d = 0.59;
  float e = 0.14;
  return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
}

void main() {
  vec3 N = normalize(vNormalW);
  float slope = clamp(1.0 - N.y, 0.0, 1.0);

  /* ---- 程序化岩石微法线：陡坡扰动更强，缓坡更柔 ---- */
  vec2 p = vUV * 3.0;
  float detail = rockDetail(p);
  // 抗锯齿：细节在屏幕上过密（每格不足三像素）时整体淡出，避免摩尔纹
  float footprint = max(fwidth(p.x), fwidth(p.y));
  float detailFade = smoothstep(2.0, 5.0, 1.0 / max(52.0 * footprint, 1e-6));
  float bumpHeight = detail * (0.0034 + 0.0105 * smoothstep(0.0, 0.8, slope)) * detailFade;
  vec3 dpdx = dFdx(vWorldPos);
  vec3 dpdy = dFdy(vWorldPos);
  float dhdx = dFdx(bumpHeight);
  float dhdy = dFdy(bumpHeight);
  vec3 r1 = cross(dpdy, N);
  vec3 r2 = cross(N, dpdx);
  float det = dot(dpdx, r1);
  vec3 grad = sign(det) * (dhdx * r1 + dhdy * r2);
  vec3 Nb = normalize(abs(det) * N - grad);
  // 微法线只在法线附近轻微偏转，避免出现塑料高光
  Nb = normalize(mix(N, Nb, 0.7));

  /* ---- 海拔 + 坡度双因子混色 ---- */
  float t = clamp((vHeight - uMin) / (uMax - uMin), 0.0, 1.0);
  vec3 forestLow = vec3(0.050, 0.118, 0.082);   // 深苍翠林地
  vec3 forestHigh = vec3(0.094, 0.184, 0.110);  // 山坡林地
  vec3 meadow = vec3(0.212, 0.252, 0.142);      // 暖橄榄高山草甸
  vec3 rockDark = vec3(0.192, 0.186, 0.172);    // 暖灰褐花岗岩
  vec3 rockLight = vec3(0.352, 0.344, 0.322);
  vec3 alpine = vec3(0.55, 0.56, 0.58);         // 高寒岩屑

  vec3 veg = mix(forestLow, forestHigh, smoothstep(0.0, 0.36, t));
  veg = mix(veg, meadow, smoothstep(0.42, 0.84, t));

  // 陡坡自动裸露岩壁：噪声打散边界，避免出现一条死板的等高线式分界
  float rockNoise = vnoise(p * 2.2) * 0.62 + vnoise(p * 5.7 + 9.1) * 0.38;
  float rockMask = smoothstep(0.2, 0.46, slope + (rockNoise - 0.5) * 0.18);

  // 岩壁自身的大尺度斑驳 + 竖向冲沟纹理（在远景下也能看出来，不依赖高频细节）
  float coarse = vnoise(p * 0.85) * 0.6 + vnoise(p * 2.1 + 5.0) * 0.4;
  float streak = vnoise(vec2(p.x * 5.5, p.y * 1.1) + 3.0);
  // 水平岩层条纹：周期约 22 m，屏幕采样过密时淡出，避免细密条纹变成灰紫灯芯绒
  float strataPeriod = 22.44;
  float strataStride = fwidth(vHeight) / strataPeriod;
  float strataFade = 1.0 - smoothstep(0.045, 0.11, strataStride);
  float strata = 0.5 + 0.5 * sin(vHeight * 0.28 + rockNoise * 3.2);
  float rockMix = 0.34 + 0.4 * (coarse - 0.5) + 0.26 * (streak - 0.5) + 0.3 * (strata - 0.5) * strataFade;
  vec3 rock = mix(rockDark, rockLight, clamp(rockMix, 0.0, 1.0)) * (0.9 + 0.2 * streak);
  vec3 col = mix(veg, rock, rockMask);

  // 高峰脊线：浅灰高寒岩屑，陡处不铺满，也不做成死白
  float alpineMask = smoothstep(0.84, 0.99, t) * (1.0 - 0.7 * smoothstep(0.12, 0.5, slope));
  col = mix(col, alpine, alpineMask * 0.4);

  /* ---- 博物馆展柜级光照 ---- */
  vec3 sunColor = vec3(1.05, 0.97, 0.86);
  float ndl = max(dot(Nb, uSun), 0.0);
  float hemi = 0.5 + 0.5 * Nb.y;
  vec3 ambient = mix(uGround, uSky, hemi);
  vec3 lit = col * (ambient + sunColor * ndl * 1.0) * vAO;

  // 极克制的冷色轮廓光
  vec3 V = normalize(uCamPos - vWorldPos);
  float rim = pow(1.0 - clamp(dot(Nb, V), 0.0, 1.0), 3.0);
  lit += vec3(0.26, 0.44, 0.64) * rim * 0.1 * (0.35 + 0.65 * vAO);

  /* ---- 细腻象牙白等高线（与 2D 同源，固定 1 px 线宽） ---- */
  vec3 ivory = vec3(0.87, 0.85, 0.76);
  float f = vHeight / uInterval;
  float w = fwidth(f);
  float d = abs(fract(f - 0.5) - 0.5) / max(w, 1e-5);
  float thinLine = 1.0 - smoothstep(0.1, 0.95, d);
  float fi = vHeight / uIndex;
  float wi = fwidth(fi);
  float di = abs(fract(fi - 0.5) - 0.5) / max(wi, 1e-5);
  float indexLine = 1.0 - smoothstep(0.3, 1.3, di);
  // 一个 25 m 间隔在屏幕上挤到 12 px 以内时整体淡出，避免糊成刺眼白带
  float contourFade = 1.0 - smoothstep(0.035, 0.085, w);
  lit = mix(lit, ivory, (thinLine * 0.075 + indexLine * 0.13) * contourFade);

  /* ---- 水下湿润与水岸高光 ---- */
  if (uWaterLevel > 0.5) {
    float below = uWaterLevel - vHeight;
    if (below > 0.0) {
      float wetAmount = clamp(below / 55.0, 0.0, 0.82);
      lit = mix(lit, vec3(0.042, 0.090, 0.124), wetAmount);
    }
    float shore = exp(-abs(vHeight - uWaterLevel) / 3.5);
    lit += vec3(0.14, 0.5, 0.68) * shore * 0.18;
  }

  vec3 mapped = pow(aces(lit * 1.14), vec3(1.0 / 2.2));
  gl_FragColor = vec4(mapped, 1.0);
}`

/* ---- 地质沉积岩层剖面侧壁 ---- */

const SKIRT_VERT = /* glsl */ `
attribute float aTopY;
attribute vec3 aOut;
attribute float aAlong;
varying float vDepthMeters;
varying float vDepthNorm;
varying vec2 vOut;
varying float vAlong;
void main() {
  vec4 world = modelMatrix * vec4(position, 1.0);
  vDepthMeters = (aTopY - position.y) * 645.161;
  vDepthNorm = (aTopY - position.y) / max(aTopY + ${BASE_DEPTH.toFixed(3)}, 1e-4);
  vOut = normalize(aOut.xz + vec2(1e-5, 0.0));
  vAlong = aAlong;
  gl_Position = projectionMatrix * viewMatrix * world;
}`

const SKIRT_FRAG = /* glsl */ `
uniform vec3 uSun;
uniform vec3 uSky;
uniform vec3 uGround;
varying float vDepthMeters;
varying float vDepthNorm;
varying vec2 vOut;
varying float vAlong;

vec3 aces(vec3 x) {
  float a = 2.51;
  float b = 0.03;
  float c = 2.43;
  float d = 0.59;
  float e = 0.14;
  return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
}

void main() {
  float depth = vDepthMeters;
  // 深炭灰蓝的玄武岩 / 页岩层理：轻微柔和波浪
  float waves = sin(depth * 0.045 + sin(vAlong * 26.0 + depth * 0.02) * 1.25);
  vec3 basaltDark = vec3(0.030, 0.036, 0.044);
  vec3 basaltLight = vec3(0.058, 0.063, 0.073);
  vec3 rock = mix(basaltDark, basaltLight, 0.5 + 0.35 * waves);

  // 紧贴地表的一薄层深棕表土
  vec3 soil = vec3(0.105, 0.080, 0.056);
  float soilMask = 1.0 - smoothstep(5.0, 26.0, depth);
  vec3 col = mix(rock, soil, soilMask * 0.8);

  // 每 100 m 一道极淡细刻度
  float band = abs(fract(depth / 100.0 + 0.5) - 0.5) * 100.0;
  float bw = fwidth(depth);
  float tick = 1.0 - smoothstep(0.0, 1.4 * max(bw, 0.001) + 0.8, band);
  col = mix(col, vec3(0.135, 0.148, 0.165), tick * 0.4);

  vec3 n = vec3(vOut.x, 0.0, vOut.y);
  float ndl = max(dot(n, normalize(vec3(uSun.x, 0.0, uSun.z))), 0.0);
  vec3 light = mix(uGround, uSky, 0.3) + vec3(1.0, 0.9, 0.77) * ndl * 0.36;
  col *= light;

  // 与地表接缝处极细的亮边，往下迅速收敛
  col += vec3(0.07, 0.09, 0.11) * exp(-depth / 12.0) * 0.45;

  // 底部向展厅黑自然渐隐
  col *= mix(0.16, 1.0, 1.0 - smoothstep(0.55, 0.98, vDepthNorm));

  vec3 mapped = pow(aces(col * 0.95), vec3(1.0 / 2.2));
  gl_FragColor = vec4(mapped, 1.0);
}`

/* ================= 运行时 ================= */

interface Runtime {
  renderer: THREE.WebGLRenderer
  scene: THREE.Scene
  camera: THREE.PerspectiveCamera
  terrainMaterial: THREE.ShaderMaterial
  waterGroup: THREE.Group
  waterPlane: THREE.Mesh
  waterSkirt: THREE.Mesh
  waterLine: LineSegments2 | null
  waterLineMaterial: LineMaterial
  profileLine: Line2 | null
  profileMaterial: LineMaterial
  probe: THREE.Group
  probeStem: Line2
  featureGroup: THREE.Group
  alertLine: Line2
  lineMaterials: LineMaterial[]
  markGroups: THREE.Group[]
  cleanups: Array<() => void>
  resizeObserver: ResizeObserver | null
  disposed: boolean
}

let rt: Runtime | null = null
let rafId = 0
let lastTime = 0

/** 相机轨道状态（当前值 / 目标值，阻尼插值） */
const orbit = {
  theta: 0.42,
  phi: 0.96,
  zoom: 1,
  tTheta: 0.42,
  tPhi: 0.96,
  tZoom: 1,
}
const HOME = { theta: 0.42, phi: 0.96, zoom: 1 }
const TARGET = new THREE.Vector3(0, 0.26, 0)
const BASE_DISTANCE = 4.25

const SUN_DIR = new THREE.Vector3(-0.6, 0.57, -0.55).normalize()

function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v))
}

function disposeObject(root: THREE.Object3D): void {
  root.traverse((obj) => {
    const holder = obj as unknown as {
      geometry?: THREE.BufferGeometry
      material?: THREE.Material | THREE.Material[]
    }
    holder.geometry?.dispose()
    const material = holder.material
    if (Array.isArray(material)) material.forEach((item) => item.dispose())
    else if (material) material.dispose()
  })
}

function lineMaterial(params: LineMaterialParameters): LineMaterial {
  return new LineMaterial(params)
}

/* ================= 几何构建 ================= */

/** 8 方向地形遮蔽采样：方向单位向量 */
const AO_DIRS: ReadonlyArray<readonly [number, number]> = [
  [1, 0],
  [0.7071, 0.7071],
  [0, 1],
  [-0.7071, 0.7071],
  [-1, 0],
  [-0.7071, -0.7071],
  [0, -1],
  [0.7071, -0.7071],
]
/** 多半径采样（单位：格） */
const AO_RADII: readonly number[] = [2, 5, 10]

/**
 * 烘焙 8 方向山谷环境光遮蔽：
 * 每个顶点向 8 个方向、3 个半径看一圈，取“最高仰角”估计天光被挡掉多少，
 * 山谷 / 冲沟 / 崖底因此自带深沉阴影。结果钳制在 [0.28, 1]。
 */
function bakeAO(grid: Float32Array, row: number, n: number): Float32Array {
  const ao = new Float32Array(row * row)
  const cell = 2 / n
  for (let j = 0; j <= n; j++) {
    for (let i = 0; i <= n; i++) {
      const h = grid[j * row + i]
      let maxTan = 0
      for (let d = 0; d < AO_DIRS.length; d++) {
        const [dx, dy] = AO_DIRS[d]
        for (let r = 0; r < AO_RADII.length; r++) {
          const step = AO_RADII[r]
          const si = Math.round(i + dx * step)
          const sj = Math.round(j + dy * step)
          if (si < 0 || sj < 0 || si > n || sj > n) continue
          const horizontal = Math.max(1, Math.hypot(si - i, sj - j)) * cell
          const rise = (grid[sj * row + si] - h) * VS
          const t = rise / horizontal
          if (t > maxTan) maxTan = t
        }
      }
      const shade = clamp(maxTan / 2.6, 0, 1)
      ao[j * row + i] = clamp(1 - 0.7 * Math.pow(shade, 1.05), 0.32, 1)
    }
  }
  return ao
}

function buildTerrain(): THREE.Mesh {
  const n = GRID
  const row = n + 1
  const grid = getElevationGrid(n)
  const ao = bakeAO(grid, row, n)
  const positions = new Float32Array(row * row * 3)
  const heights = new Float32Array(row * row)
  const uvs = new Float32Array(row * row * 2)
  for (let j = 0; j < row; j++) {
    for (let i = 0; i < row; i++) {
      const index = j * row + i
      const u = -1 + (2 * i) / n
      const v = 1 - (2 * j) / n
      positions[index * 3] = u
      positions[index * 3 + 1] = grid[index] * VS
      positions[index * 3 + 2] = v
      heights[index] = grid[index]
      uvs[index * 2] = u
      uvs[index * 2 + 1] = v
    }
  }
  const indices = new Uint32Array(n * n * 6)
  let cursor = 0
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const a = j * row + i
      const b = a + 1
      const c = a + row + 1
      const d = a + row
      indices[cursor++] = a
      indices[cursor++] = b
      indices[cursor++] = c
      indices[cursor++] = a
      indices[cursor++] = c
      indices[cursor++] = d
    }
  }
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3))
  geometry.setAttribute('aHeight', new THREE.BufferAttribute(heights, 1))
  geometry.setAttribute('aAO', new THREE.BufferAttribute(ao, 1))
  geometry.setAttribute('aUV', new THREE.BufferAttribute(uvs, 2))
  geometry.setIndex(new THREE.BufferAttribute(indices, 1))
  geometry.computeVertexNormals()

  const material = new THREE.ShaderMaterial({
    uniforms: {
      uSun: { value: SUN_DIR.clone() },
      uSky: { value: new THREE.Color(0.30, 0.36, 0.45) },
      uGround: { value: new THREE.Color(0.055, 0.058, 0.066) },
      uCamPos: { value: new THREE.Vector3(0, 3, 3) },
      uMin: { value: ELEVATION_RANGE.min },
      uMax: { value: ELEVATION_RANGE.max },
      uInterval: { value: 25 },
      uIndex: { value: 100 },
      uWaterLevel: { value: 0 },
    },
    vertexShader: TERRAIN_VERT,
    fragmentShader: TERRAIN_FRAG,
    // WebGL1 下等高线抗锯齿与微法线需要导数扩展；WebGL2 内置
    extensions: { derivatives: true },
  })
  return new THREE.Mesh(geometry, material)
}

interface EdgePoint {
  x: number
  z: number
  h: number
  /** 朝外法线（水平） */
  nx: number
  nz: number
}

/** 图幅四周的边界点（南 → 东 → 北 → 西，逆时针一圈） */
function buildPerimeter(): EdgePoint[] {
  const n = GRID
  const row = n + 1
  const grid = getElevationGrid(n)
  const points: EdgePoint[] = []
  for (let i = 0; i < n; i++) points.push({ x: -1 + (2 * i) / n, z: 1, h: grid[i], nx: 0, nz: 1 })
  for (let j = 0; j < n; j++) points.push({ x: 1, z: 1 - (2 * j) / n, h: grid[j * row + n], nx: 1, nz: 0 })
  for (let i = n; i > 0; i--) points.push({ x: -1 + (2 * i) / n, z: -1, h: grid[n * row + i], nx: 0, nz: -1 })
  for (let j = n; j > 0; j--) points.push({ x: -1, z: 1 - (2 * j) / n, h: grid[j * row], nx: -1, nz: 0 })
  return points
}

/**
 * 地质剖面侧壁：从地表边界垂直延伸到 y = -BASE_DEPTH，
 * 用自定义着色器画出表土薄层、暗玄武岩层理、每 100 m 一道细刻度与底部渐隐。
 */
function buildSkirt(perimeter: EdgePoint[]): THREE.Mesh {
  const count = perimeter.length
  const positions = new Float32Array(count * 2 * 3)
  const topY = new Float32Array(count * 2)
  const outDir = new Float32Array(count * 2 * 3)
  const along = new Float32Array(count * 2)
  const indices: number[] = []
  for (let k = 0; k < count; k++) {
    const p = perimeter[k]
    const surfaceY = p.h * VS
    positions.set([p.x, surfaceY, p.z, p.x, -BASE_DEPTH, p.z], k * 6)
    topY[k * 2] = surfaceY
    topY[k * 2 + 1] = surfaceY
    outDir.set([p.nx, 0, p.nz, p.nx, 0, p.nz], k * 6)
    along[k * 2] = k / count
    along[k * 2 + 1] = k / count
    const a = k * 2
    const b = ((k + 1) % count) * 2
    indices.push(a, b, a + 1, b, b + 1, a + 1)
  }
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3))
  geometry.setAttribute('aTopY', new THREE.BufferAttribute(topY, 1))
  geometry.setAttribute('aOut', new THREE.BufferAttribute(outDir, 3))
  geometry.setAttribute('aAlong', new THREE.BufferAttribute(along, 1))
  geometry.setIndex(indices)
  const material = new THREE.ShaderMaterial({
    uniforms: {
      uSun: { value: SUN_DIR.clone() },
      uSky: { value: new THREE.Color(0.30, 0.39, 0.52) },
      uGround: { value: new THREE.Color(0.05, 0.06, 0.075) },
    },
    vertexShader: SKIRT_VERT,
    fragmentShader: SKIRT_FRAG,
    side: THREE.DoubleSide,
    extensions: { derivatives: true },
  })
  return new THREE.Mesh(geometry, material)
}

/** 底部封底：一块纯深色薄面，防止从下方看到穿帮 */
function buildBottomCap(): THREE.Mesh {
  const geometry = new THREE.PlaneGeometry(2, 2)
  const material = new THREE.MeshBasicMaterial({
    color: 0x05080f,
    side: THREE.DoubleSide,
  })
  const mesh = new THREE.Mesh(geometry, material)
  mesh.rotation.x = Math.PI / 2
  mesh.position.y = -BASE_DEPTH
  return mesh
}

/** 水体侧壁：顶面在当前水位，底面贴着地表边缘（地形高于水位处退化为零高度） */
function buildWaterSkirt(perimeter: EdgePoint[]): THREE.Mesh {
  const count = perimeter.length
  const positions = new Float32Array(count * 2 * 3)
  const indices: number[] = []
  for (let k = 0; k < count; k++) {
    const p = perimeter[k]
    positions.set([p.x, p.h * VS, p.z, p.x, p.h * VS, p.z], k * 6)
    const a = k * 2
    const b = ((k + 1) % count) * 2
    indices.push(a, b, a + 1, b, b + 1, a + 1)
  }
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3))
  geometry.setIndex(indices)
  const material = new THREE.MeshBasicMaterial({
    color: 0x155a72,
    transparent: true,
    opacity: 0.26,
    depthWrite: false,
    side: THREE.DoubleSide,
  })
  const mesh = new THREE.Mesh(geometry, material)
  mesh.renderOrder = 1
  mesh.frustumCulled = false
  return mesh
}

function updateWaterSkirt(mesh: THREE.Mesh, perimeter: EdgePoint[], level: number): void {
  const attribute = mesh.geometry.getAttribute('position') as THREE.BufferAttribute
  const y = level * VS
  for (let k = 0; k < perimeter.length; k++) {
    // 顶面顶点贴水面 y，底面顶点取地表与水面较低者：岸边高出水面时水体有真实侧壁，
    // 地表高于水面时两者重合，侧壁退化为零高度自动隐藏
    attribute.setY(k * 2, y)
    attribute.setY(k * 2 + 1, Math.min(perimeter[k].h * VS, y))
  }
  attribute.needsUpdate = true
}

/** 把一条贴地折线（u, v 序列）转成 Line2 */
function buildDrapedLine(
  points: readonly UV[],
  material: LineMaterial,
  lift = 0.006,
): Line2 {
  const positions: number[] = []
  for (const point of points) {
    positions.push(point.u, elevationAt(point.u, point.v) * VS + lift, -point.v)
  }
  const geometry = new LineGeometry()
  geometry.setPositions(positions)
  const line = new Line2(geometry, material)
  line.computeLineDistances()
  return line
}

function verdictColor(verdict: SiteMark['verdict']): number {
  if (verdict === 'safe') return 0x5fe3ff
  if (verdict === 'caution') return 0xffcf5a
  return 0xff5a4d
}

const PILLAR_HEIGHT = 0.17

function buildMark(mark: SiteMark): THREE.Group {
  const color = verdictColor(mark.verdict)
  const group = new THREE.Group()
  const solid = new THREE.MeshBasicMaterial({ color })
  const pillar = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.011, PILLAR_HEIGHT, 14), solid)
  pillar.position.y = PILLAR_HEIGHT / 2
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.026, 18, 14), solid)
  head.position.y = PILLAR_HEIGHT + 0.02
  const ring = new THREE.Mesh(
    new THREE.RingGeometry(0.032, 0.044, 36),
    new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide, depthTest: false, transparent: true, opacity: 0.9 }),
  )
  ring.rotation.x = -Math.PI / 2
  ring.position.y = 0.006
  ring.renderOrder = 6
  group.add(pillar, head, ring)
  group.position.set(mark.u, elevationAt(mark.u, mark.v) * VS, -mark.v)
  return group
}

/* ================= 场景装配 ================= */

/** 创建渲染器：浏览器不支持 WebGL 时这里会抛错，由调用方降级提示 */
function createRenderer(host: HTMLDivElement): THREE.WebGLRenderer {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, powerPreference: 'high-performance' })
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
  renderer.setClearColor(CLEAR_COLOR, 1)
  const canvas = renderer.domElement
  canvas.className = 't3d__canvas'
  host.appendChild(canvas)
  return renderer
}

function createRuntime(host: HTMLDivElement, renderer: THREE.WebGLRenderer): Runtime {
  const canvas = renderer.domElement
  const scene = new THREE.Scene()
  const camera = new THREE.PerspectiveCamera(32, 1, 0.1, 60)

  const terrain = buildTerrain()
  const terrainMaterial = terrain.material as THREE.ShaderMaterial
  scene.add(terrain)
  const perimeter = buildPerimeter()
  scene.add(buildSkirt(perimeter))
  scene.add(buildBottomCap())

  // 部位标记：山脊线（金色虚线）、山谷线（青色虚线）与几个关键点
  const featureGroup = new THREE.Group()
  const lineMaterials: LineMaterial[] = []
  const ridgeMaterial = lineMaterial({ color: 0xffcf5a, linewidth: 2, dashed: true, dashSize: 0.045, gapSize: 0.03 })
  const valleyMaterial = lineMaterial({ color: 0x5fe3ff, linewidth: 2, dashed: true, dashSize: 0.045, gapSize: 0.03 })
  const waterLineMaterial = lineMaterial({ color: 0x7ff0ff, linewidth: 2.6 })
  const profileMaterial = lineMaterial({ color: 0xffcf5a, linewidth: 3.2 })
  lineMaterials.push(ridgeMaterial, valleyMaterial, waterLineMaterial, profileMaterial)
  featureGroup.add(buildDrapedLine(RIDGE_LINE, ridgeMaterial))
  featureGroup.add(buildDrapedLine(VALLEY_LINE, valleyMaterial))
  for (const feature of TERRAIN_FEATURES) {
    if (feature.kind !== 'peak' && feature.kind !== 'saddle') continue
    const dot = new THREE.Mesh(
      new THREE.SphereGeometry(0.016, 14, 10),
      new THREE.MeshBasicMaterial({ color: 0xffcf5a }),
    )
    dot.position.set(feature.u, feature.elevation * VS + 0.012, -feature.v)
    featureGroup.add(dot)
  }
  featureGroup.visible = props.showFeatures
  scene.add(featureGroup)

  // 山洪警示：山谷线红色闪烁
  const alertMaterial = lineMaterial({
    color: 0xff5a4d,
    linewidth: 3.4,
    transparent: true,
    opacity: 0.9,
    depthTest: false,
  })
  lineMaterials.push(alertMaterial)
  const alertLine = buildDrapedLine(VALLEY_LINE, alertMaterial, 0.01)
  alertLine.renderOrder = 5
  alertLine.visible = props.alertValley
  scene.add(alertLine)

  // 水位切面
  const waterGroup = new THREE.Group()
  const waterPlane = new THREE.Mesh(
    new THREE.PlaneGeometry(2, 2),
    new THREE.MeshBasicMaterial({
      color: 0x1a5872,
      transparent: true,
      opacity: 0.28,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
  )
  waterPlane.rotation.x = -Math.PI / 2
  waterPlane.renderOrder = 2
  const waterSkirt = buildWaterSkirt(perimeter)
  waterGroup.add(waterSkirt, waterPlane)
  waterGroup.visible = false
  scene.add(waterGroup)

  // 探针：发光金色光点 + 细垂线
  const probe = new THREE.Group()
  const probeCore = new THREE.Mesh(
    new THREE.SphereGeometry(0.017, 18, 14),
    new THREE.MeshBasicMaterial({ color: 0xffcf5a }),
  )
  const probeHalo = new THREE.Mesh(
    new THREE.SphereGeometry(0.038, 18, 14),
    new THREE.MeshBasicMaterial({
      color: 0xffcf5a,
      transparent: true,
      opacity: 0.32,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
  )
  probeHalo.renderOrder = 4
  const stemMaterial = lineMaterial({
    color: 0xffcf5a,
    linewidth: 1.3,
    dashed: true,
    dashSize: 0.03,
    gapSize: 0.022,
    transparent: true,
    opacity: 0.8,
    depthTest: false,
  })
  lineMaterials.push(stemMaterial)
  const stemGeometry = new LineGeometry()
  stemGeometry.setPositions([0, 0, 0, 0, -1, 0])
  const probeStem = new Line2(stemGeometry, stemMaterial)
  probeStem.computeLineDistances()
  probeStem.renderOrder = 5
  probeStem.frustumCulled = false
  probe.add(probeCore, probeHalo, probeStem)
  probe.visible = false
  scene.add(probe)

  const runtime: Runtime = {
    renderer,
    scene,
    camera,
    terrainMaterial,
    waterGroup,
    waterPlane,
    waterSkirt,
    waterLine: null,
    waterLineMaterial,
    profileLine: null,
    profileMaterial,
    probe,
    probeStem,
    featureGroup,
    alertLine,
    lineMaterials,
    markGroups: [],
    cleanups: [],
    resizeObserver: null,
    disposed: false,
  }

  /* ---- 相机与渲染循环 ---- */
  let aspect = 1

  const applyCamera = (dt: number): void => {
    const k = 1 - Math.exp(-dt * 12)
    orbit.theta += (orbit.tTheta - orbit.theta) * k
    orbit.phi += (orbit.tPhi - orbit.phi) * k
    orbit.zoom += (orbit.tZoom - orbit.zoom) * k
    // zoom < 1 拉近，> 1 拉远（与滚轮方向一致：向上滚拉近）
    const distance = BASE_DISTANCE * Math.max(1, 1.2 / aspect) * orbit.zoom
    const sp = Math.sin(orbit.phi)
    camera.position.set(
      TARGET.x + distance * sp * Math.sin(orbit.theta),
      TARGET.y + distance * Math.cos(orbit.phi),
      TARGET.z + distance * sp * Math.cos(orbit.theta),
    )
    camera.lookAt(TARGET)
  }

  const resize = (): void => {
    if (runtime.disposed) return
    const w = host.clientWidth
    const h = host.clientHeight
    if (w <= 0 || h <= 0) return
    aspect = w / h
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
    renderer.setSize(w, h, false)
    camera.aspect = aspect
    camera.updateProjectionMatrix()
    for (const material of lineMaterials) material.resolution.set(w, h)
  }

  const frame = (now: number): void => {
    if (runtime.disposed) return
    const dt = Math.min(0.25, Math.max(0, (now - lastTime) / 1000))
    lastTime = now
    applyCamera(dt)
    // 微法线与轮廓光需要相机世界坐标
    ;(terrainMaterial.uniforms.uCamPos.value as THREE.Vector3).copy(camera.position)
    if (alertLine.visible) {
      const material = alertLine.material as LineMaterial
      material.opacity = 0.55 + 0.45 * Math.sin(now / 160)
    }
    renderer.render(scene, camera)
    rafId = requestAnimationFrame(frame)
  }

  /* ---- 事件：拖动旋转、滚轮缩放 ---- */
  let drag: { id: number; x: number; y: number } | null = null

  const onPointerDown = (event: PointerEvent): void => {
    if (event.button !== 0) return
    drag = { id: event.pointerId, x: event.clientX, y: event.clientY }
    try {
      canvas.setPointerCapture(event.pointerId)
    } catch {
      /* 合成事件下可能抛错，忽略即可 */
    }
    canvas.classList.add('is-dragging')
  }

  const onPointerMove = (event: PointerEvent): void => {
    if (!drag || event.pointerId !== drag.id) return
    orbit.tTheta -= (event.clientX - drag.x) * 0.0065
    orbit.tPhi = clamp(orbit.tPhi - (event.clientY - drag.y) * 0.0055, 0.2, 1.46)
    drag.x = event.clientX
    drag.y = event.clientY
  }

  const endDrag = (event: PointerEvent): void => {
    if (!drag || event.pointerId !== drag.id) return
    drag = null
    try {
      canvas.releasePointerCapture(event.pointerId)
    } catch {
      /* 同上 */
    }
    canvas.classList.remove('is-dragging')
  }

  const onWheel = (event: WheelEvent): void => {
    event.preventDefault()
    const delta = event.deltaMode === 1 ? event.deltaY * 32 : event.deltaY
    orbit.tZoom = clamp(orbit.tZoom * Math.exp(delta * 0.0012), 0.55, 1.9)
  }

  canvas.addEventListener('pointerdown', onPointerDown)
  canvas.addEventListener('pointermove', onPointerMove)
  canvas.addEventListener('pointerup', endDrag)
  canvas.addEventListener('pointercancel', endDrag)
  canvas.addEventListener('wheel', onWheel, { passive: false })
  runtime.cleanups.push(
    () => canvas.removeEventListener('pointerdown', onPointerDown),
    () => canvas.removeEventListener('pointermove', onPointerMove),
    () => canvas.removeEventListener('pointerup', endDrag),
    () => canvas.removeEventListener('pointercancel', endDrag),
    () => canvas.removeEventListener('wheel', onWheel),
  )

  resize()
  runtime.resizeObserver = new ResizeObserver(() => resize())
  runtime.resizeObserver.observe(host)

  applyCamera(1)
  lastTime = performance.now()
  rafId = requestAnimationFrame(frame)
  return runtime
}

/* ================= 联动更新 ================= */

let perimeterCache: EdgePoint[] | null = null

function updateWater(level: number): void {
  const runtime = rt
  if (!runtime) return
  // 地表着色器同步水位：水下湿润 + 水岸高光
  ;(runtime.terrainMaterial.uniforms.uWaterLevel as { value: number }).value = level
  if (runtime.waterLine) {
    runtime.waterGroup.remove(runtime.waterLine)
    runtime.waterLine.geometry.dispose()
    runtime.waterLine = null
  }
  const visible = level > 0
  runtime.waterGroup.visible = visible
  if (!visible) return
  const y = level * VS
  runtime.waterPlane.position.y = y
  perimeterCache ??= buildPerimeter()
  updateWaterSkirt(runtime.waterSkirt, perimeterCache, level)

  // 交界线：2D 同源 Marching Squares 线段，按 y = 水位 浮在山体表面
  const extraction = extractContours(level, GRID)
  const positions = new Float32Array(extraction.count * 6)
  for (let s = 0; s < extraction.count; s++) {
    const offset = s * 6
    positions[offset] = extraction.segments[s * 4]
    positions[offset + 1] = y + 0.004
    positions[offset + 2] = -extraction.segments[s * 4 + 1]
    positions[offset + 3] = extraction.segments[s * 4 + 2]
    positions[offset + 4] = y + 0.004
    positions[offset + 5] = -extraction.segments[s * 4 + 3]
  }
  const geometry = new LineSegmentsGeometry()
  geometry.setPositions(positions)
  const line = new LineSegments2(geometry, runtime.waterLineMaterial)
  line.renderOrder = 3
  line.frustumCulled = false
  runtime.waterLine = line
  runtime.waterGroup.add(line)
}

function updateProfileLine(line: ProfileLine | null): void {
  const runtime = rt
  if (!runtime) return
  if (runtime.profileLine) {
    runtime.scene.remove(runtime.profileLine)
    runtime.profileLine.geometry.dispose()
    runtime.profileLine = null
  }
  if (!line) return
  const profile = sampleProfile(line.from, line.to, 120)
  const positions: number[] = []
  for (const sample of profile.samples) {
    positions.push(sample.u, sample.elevation * VS + 0.008, -sample.v)
  }
  const geometry = new LineGeometry()
  geometry.setPositions(positions)
  runtime.profileLine = new Line2(geometry, runtime.profileMaterial)
  runtime.profileLine.computeLineDistances()
  runtime.profileLine.frustumCulled = false
  runtime.scene.add(runtime.profileLine)
}

function updateProbe(point: UV | null): void {
  const runtime = rt
  if (!runtime) return
  runtime.probe.visible = point !== null
  if (!point) return
  const y = elevationAt(point.u, point.v) * VS
  runtime.probe.position.set(point.u, y, -point.v)
  // 细垂线从光点垂到 y = 0 的底座面
  runtime.probeStem.scale.y = y
}

function updateMarks(marks: readonly SiteMark[]): void {
  const runtime = rt
  if (!runtime) return
  for (const group of runtime.markGroups) {
    runtime.scene.remove(group)
    disposeObject(group)
  }
  runtime.markGroups = marks.map((mark) => {
    const group = buildMark(mark)
    runtime.scene.add(group)
    return group
  })
}

function updateFeatures(): void {
  if (rt) rt.featureGroup.visible = props.showFeatures
}

function updateAlert(): void {
  if (rt) rt.alertLine.visible = props.alertValley
}

function resetView(): void {
  const delta = HOME.theta - orbit.tTheta
  orbit.tTheta += Math.atan2(Math.sin(delta), Math.cos(delta))
  orbit.tPhi = HOME.phi
  orbit.tZoom = HOME.zoom
}

defineExpose({ resetView })

/* ================= 生命周期 ================= */

function teardown(runtime: Runtime): void {
  if (runtime.disposed) return
  runtime.disposed = true
  for (const cleanup of runtime.cleanups) cleanup()
  runtime.cleanups.length = 0
  runtime.resizeObserver?.disconnect()
  runtime.resizeObserver = null
  // 场景里的全部几何体与材质（含水体、剖面线、柱标、探针）
  disposeObject(runtime.scene)
  runtime.scene.clear()
  for (const material of runtime.lineMaterials) material.dispose()
  runtime.lineMaterials.length = 0
  runtime.renderer.dispose()
  runtime.renderer.forceContextLoss()
  runtime.renderer.domElement.remove()
}

onMounted(() => {
  const host = hostRef.value
  if (!host) return
  let renderer: THREE.WebGLRenderer | null = null
  try {
    renderer = createRenderer(host)
    rt = createRuntime(host, renderer)
  } catch {
    if (renderer) {
      renderer.dispose()
      renderer.forceContextLoss()
      renderer.domElement.remove()
    }
    errorText.value = '当前浏览器或显卡不支持 WebGL，无法显示 3D 山体。左侧 2D 等高线图不受影响。'
    return
  }
  updateWater(props.waterLevel)
  updateProfileLine(props.profileLine)
  updateProbe(props.probe)
  updateMarks(props.marks)
})

watch(
  () => props.waterLevel,
  (level) => updateWater(level),
)

watch(
  () => props.profileLine,
  (line) => updateProfileLine(line),
  { deep: true },
)

watch(
  () => props.probe,
  (point) => updateProbe(point),
)

watch(
  () => props.marks,
  (marks) => updateMarks(marks),
  { deep: true },
)

watch(
  () => props.showFeatures,
  () => updateFeatures(),
)

watch(
  () => props.alertValley,
  () => updateAlert(),
)

onBeforeUnmount(() => {
  if (rafId) {
    cancelAnimationFrame(rafId)
    rafId = 0
  }
  const runtime = rt
  rt = null
  if (runtime) teardown(runtime)
})
</script>

<template>
  <div ref="hostRef" class="t3d">
    <p v-if="errorText" class="t3d__error">{{ errorText }}</p>
    <p v-else class="t3d__hint">拖动旋转 · 滚轮缩放</p>
  </div>
</template>

<style scoped>
.t3d {
  position: relative;
  width: 100%;
  height: 100%;
  overflow: hidden;
  border-radius: var(--radius-md);
  background: #060b18;
}

.t3d :deep(.t3d__canvas) {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  display: block;
  cursor: grab;
  touch-action: none;
}

.t3d :deep(.t3d__canvas.is-dragging) {
  cursor: grabbing;
}

.t3d__hint {
  position: absolute;
  left: 12px;
  bottom: 8px;
  z-index: var(--z-overlay);
  font-size: 11px;
  color: var(--color-muted);
  pointer-events: none;
}

.t3d__error {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: var(--space-5);
  font-size: var(--text-sm);
  color: #ff8f86;
  text-align: center;
  line-height: 1.7;
}
</style>
