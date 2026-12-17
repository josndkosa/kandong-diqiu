<script lang="ts">
/**
 * 共用 3D 地球组件
 *
 * 由 S0 原型（prototype/s0.html）迁移而来，保留：
 * 真实昼/夜贴图混合、云层、大气辉光、星空、地轴倾斜 23.5°、拖转与缩放。
 *
 * 组件只负责“画地球 + 抛事件”，不做教学面板；所有天文公式在
 * src/composables/useSolar.ts，城市/洋流内容在 src/data/。
 */
import * as THREE from 'three'
import {
  AXIAL_TILT_DEG,
  OBLIQUITY_DEG,
  SUBSOLAR_LON_DEG,
  latLonToVector,
  solarDeclination,
  dayOfYear,
  noonSolarAltitude,
} from '@/composables/useSolar'
import { coreCities, chinaCities, currents as currentCatalog } from '@/data'
import type { City, CurrentKind, CurrentTier, OceanCurrent } from '@/data/types'

const DEG = Math.PI / 180

/* ================= hero 模式（首页大地球）参数 ================= */

/** 实验室页面单层星空粒子数（教学页保持原样，不做视差） */
const LAB_STAR_COUNT = 2600

/** 3D 地球常驻显示的额外城市（青色标点，仍保留在 chinaCities 中供实验室 1 快捷切换） */
const EXTRA_GLOBE_CITY_IDS = new Set(['handan', 'chengdu'])

/**
 * hero 模式的三层星空：远 / 中 / 近。
 * radius 越大离相机越远；parallaxPx 是该层在鼠标视差下的最大屏幕位移（CSS 像素）。
 */
interface StarLayerSpec {
  /** 星空球半径（世界单位） */
  radius: number
  /** 粒子数量 */
  count: number
  /** 粒子直径下限 / 上限（CSS 像素，实际再乘 devicePixelRatio） */
  minSizePx: number
  maxSizePx: number
  /** 亮度系数（越小越暗） */
  brightness: number
  /** 鼠标视差最大位移（CSS 像素） */
  parallaxPx: number
  /** 暖色（偏黄）星占比，其余偏冷色 */
  warmRatio: number
}

const HERO_STAR_LAYERS: readonly StarLayerSpec[] = [
  // 远层：数量最多、颗粒最细、亮度柔和，铺出深空底色
  { radius: 420, count: 45000, minSizePx: 1.2, maxSizePx: 2.6, brightness: 0.85, parallaxPx: 3.5, warmRatio: 0.12 },
  // 中层：数量适中，冷暖星色略有差异
  { radius: 300, count: 14000, minSizePx: 1.8, maxSizePx: 3.4, brightness: 1, parallaxPx: 7.5, warmRatio: 0.34 },
  // 近层：数量少但更大更亮，形成肉眼可见的层次
  { radius: 170, count: 3000, minSizePx: 2.6, maxSizePx: 5, brightness: 1.25, parallaxPx: 14, warmRatio: 0.45 },
]

/** hero 模式地球自身的视差位移上限（CSS 像素） */
const HERO_EARTH_PARALLAX_PX = 4
/** 视差插值速度（越大跟随越快） */
const PARALLAX_LERP = 3.2

/** 已创建的一层星空（拿住半径与视差幅度，供每帧位移用） */
interface StarLayerRef {
  points: THREE.Points
  radius: number
  parallaxPx: number
}

/** 窄屏断点（与首页 CSS 的 768px 断点保持一致） */
const HERO_NARROW_WIDTH = 768
/** 自转一圈的秒数（45 秒一昼夜：打开几秒内就能看清大洲跨过晨昏线） */
const HERO_SPIN_PERIOD_S = 45
/**
 * hero 模式初始太阳直射经线（度）。
 * 初始相机正对东亚 118°E，把太阳放到 196°（约 164°W，向东偏 78°），
 * 于是首屏就是「左夜右昼」：左侧深邃夜景与金色城市灯光，中部斜贯晨昏线，右侧蔚蓝白昼。
 */
const HERO_SUN_INIT_LON = 196
/** 松手后多久恢复自转（毫秒） */
const HERO_RESUME_DELAY_MS = 3000
/** 恢复自转时的缓入时长（毫秒），避免突然启动 */
const HERO_RAMP_MS = 1200

/* ================= 贴图源（依次回退，全部失败才降级/报错） ================= */

/**
 * 本地贴图目录：public/textures/ 下的文件会被 Vite 原样复制到 dist/textures/。
 * 用 BASE_URL 拼接，兼容 base: './' 的构建产物与 Hash 路由（按当前文档路径解析）。
 */
const LOCAL_TEXTURE_BASE = `${import.meta.env.BASE_URL}textures/`

/** 昼面：NASA Blue Marble 类卫星贴图（three.js / three-globe 仓库内的 NASA 素材） */
const DAY_TEXTURE_SOURCES: readonly string[] = [
  `${LOCAL_TEXTURE_BASE}earth-day.jpg`,
  'https://cdn.jsdelivr.net/gh/mrdoob/three.js@r160/examples/textures/planets/earth_atmos_2048.jpg',
  'https://raw.githubusercontent.com/mrdoob/three.js/r160/examples/textures/planets/earth_atmos_2048.jpg',
  'https://registry.npmmirror.com/three-globe/2.31.1/files/example/img/earth-blue-marble.jpg',
  'https://unpkg.com/three-globe@2.31.1/example/img/earth-blue-marble.jpg',
  'https://gibs.earthdata.nasa.gov/wms/epsg4326/best/wms.cgi?SERVICE=WMS&REQUEST=GetMap&VERSION=1.3.0&LAYERS=BlueMarble_ShadedRelief_Bathymetry&CRS=EPSG:4326&BBOX=-90,-180,90,180&WIDTH=2048&HEIGHT=1024&FORMAT=image/jpeg',
  'https://upload.wikimedia.org/wikipedia/commons/c/cd/Land_ocean_ice_2048.jpg',
]

/** 夜面：城市灯光贴图 */
const NIGHT_TEXTURE_SOURCES: readonly string[] = [
  `${LOCAL_TEXTURE_BASE}earth-night.png`,
  'https://cdn.jsdelivr.net/gh/mrdoob/three.js@r160/examples/textures/planets/earth_lights_2048.png',
  'https://raw.githubusercontent.com/mrdoob/three.js/r160/examples/textures/planets/earth_lights_2048.png',
  'https://registry.npmmirror.com/three-globe/2.31.1/files/example/img/earth-night.jpg',
  'https://unpkg.com/three-globe@2.31.1/example/img/earth-night.jpg',
]

/** 云层 */
const CLOUD_TEXTURE_SOURCES: readonly string[] = [
  `${LOCAL_TEXTURE_BASE}earth-clouds.png`,
  'https://cdn.jsdelivr.net/gh/mrdoob/three.js@r160/examples/textures/planets/earth_clouds_1024.png',
  'https://raw.githubusercontent.com/mrdoob/three.js/r160/examples/textures/planets/earth_clouds_1024.png',
]

/* ================= 着色器（沿用 S0） ================= */

const EARTH_VERT = /* glsl */ `
uniform vec3 uSun;
varying vec2 vUv;
varying vec3 vN;
varying vec3 vNv;
varying vec3 vPv;
varying vec3 vSunV;
void main() {
  vUv = uv;
  vN = normalize(normal);
  vNv = normalize(normalMatrix * normal);
  // 太阳方向换到视空间，供海洋镜面反光求半角向量
  vSunV = normalize(mat3(viewMatrix) * (mat3(modelMatrix) * uSun));
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vPv = mv.xyz;
  gl_Position = projectionMatrix * mv;
}`

const EARTH_FRAG = /* glsl */ `
uniform sampler2D dayMap;
uniform sampler2D nightMap;
uniform float uNight;
uniform vec3 uSun;
varying vec2 vUv;
varying vec3 vN;
varying vec3 vNv;
varying vec3 vPv;
varying vec3 vSunV;
void main() {
  vec3 N = normalize(vN);
  float d = dot(N, uSun);
  vec3 day = texture2D(dayMap, vUv).rgb;
  vec3 lights = texture2D(nightMap, vUv).rgb;
  float dayAmt = smoothstep(-0.10, 0.16, d);            // 晨昏线处平滑过渡（几何位置不变）
  vec3 dayCol = day * (0.34 + 0.92 * pow(clamp(d, 0.0, 1.0), 0.75));
  dayCol = 1.0 - exp(-dayCol * 1.55);
  vec3 nightCol = vec3(0.006, 0.011, 0.026) + day * 0.05; // 夜面贴图缺失时的暗色夜面
  nightCol += pow(lights, vec3(0.9)) * vec3(2.1, 1.75, 1.2) * uNight;
  vec3 col = mix(nightCol, dayCol, dayAmt);

  vec3 V = normalize(-vPv);
  vec3 Nv = normalize(vNv);
  float ndv = clamp(dot(Nv, V), 0.0, 1.0);

  // 晨昏暖光：窄而柔的一条带，随地表亮度起伏，向夜侧偏暗红
  float tw = exp(-pow((d - 0.015) / 0.085, 2.0));
  vec3 twilight = mix(vec3(0.26, 0.09, 0.03), vec3(0.42, 0.19, 0.07), smoothstep(-0.06, 0.12, d));
  col += twilight * tw * 0.20 * (0.45 + 0.55 * clamp(dot(day, vec3(0.3333)) * 4.0, 0.0, 1.0));

  // 边缘大气蓝光：夜侧更暗更蓝，昼侧更亮；晨昏处的边缘带一点暖色散射
  float fres = pow(1.0 - ndv, 3.0);
  col += mix(vec3(0.08, 0.22, 0.56), vec3(0.20, 0.46, 0.96), dayAmt) * fres * (0.05 + 0.58 * dayAmt);
  col += vec3(0.42, 0.20, 0.08) * pow(1.0 - ndv, 4.0) * tw * 0.30;

  // 海洋掩码（无需新贴图）：蓝通道相对红绿通道的优势越大越像深海；
  // 再要求蓝通道本身有足够亮度，把暗色森林与冰盖排除在外
  float blueLead = (day.b - max(day.r, day.g)) / max(day.b, 0.0001);
  float ocean = smoothstep(0.50, 0.60, blueLead) * smoothstep(0.034, 0.046, day.b);
  // 克制的 Blinn-Phong 高光：只在昼面靠近直射区的海面上柔和泛起
  vec3 H = normalize(normalize(vSunV) + V);
  float spec = pow(max(dot(Nv, H), 0.0), 56.0);
  col += vec3(1.0, 0.95, 0.86) * spec * ocean * smoothstep(0.30, 0.85, d) * 0.26;

  gl_FragColor = vec4(col, 1.0);
  #include <colorspace_fragment>
}`

const ATMO_FRAG = /* glsl */ `
uniform vec3 uSun;
uniform float uK;
uniform vec3 uColor;
varying vec3 vN;
varying vec3 vNv;
void main() {
  float f = clamp(-normalize(vNv).z * uK, 0.0, 1.0);       // 0 = 光晕外缘，1 = 地球边缘
  float sunAmt = smoothstep(-0.45, 0.35, dot(normalize(vN), uSun));
  // 贴边一圈更亮更细，向外是一层更宽更淡的晕
  float a = (pow(f, 3.2) * 0.72 + pow(f, 1.5) * 0.28) * (0.18 + 0.82 * sunAmt);
  vec3 tint = mix(uColor, vec3(0.60, 0.80, 1.0), pow(f, 5.0) * sunAmt * 0.45);
  gl_FragColor = vec4(tint * a, 1.0);
  #include <colorspace_fragment>
}`

const CLOUD_FRAG = /* glsl */ `
uniform sampler2D cloudMap;
uniform vec3 uSun;
varying vec2 vUv;
varying vec3 vN;
void main() {
  vec4 c = texture2D(cloudMap, vUv);
  float a = c.a < 0.999 ? c.a : dot(c.rgb, vec3(0.3333));  // 兼容带透明通道 / 灰度两种云图
  float lit = smoothstep(-0.12, 0.30, dot(normalize(vN), uSun));
  gl_FragColor = vec4(vec3(0.05 + 0.95 * lit), a * 0.9 * (0.30 + 0.70 * lit));
  #include <colorspace_fragment>
}`

/* 观测纬线圈：昼弧金色、夜弧暗蓝，昼夜占比直接画在球面上 */
const RING_VERT = /* glsl */ `
varying vec3 vN;
void main() {
  vN = normalize(position);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`

const RING_FRAG = /* glsl */ `
uniform vec3 uSun;
uniform vec3 uDayColor;
uniform vec3 uNightColor;
varying vec3 vN;
void main() {
  float d = dot(normalize(vN), uSun);
  float dayAmt = smoothstep(-0.015, 0.015, d);
  vec3 col = mix(uNightColor, uDayColor, dayAmt);
  gl_FragColor = vec4(col, mix(0.55, 0.98, dayAmt));
  #include <colorspace_fragment>
}`

const POINT_VERT = /* glsl */ `
attribute vec3 aColor;
attribute float aSize;
attribute float aAlpha;
attribute float aPhase;
uniform float uScale;
uniform float uMode;                                       // uMode: 1 = 透视缩放（世界单位），0 = 像素
uniform float uTime;
uniform float uTwinkle;
varying vec3 vColor;
varying float vAlpha;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = uMode > 0.5 ? max(1.5, aSize * uScale / -mv.z) : aSize;
  vColor = aColor;
  vAlpha = aAlpha;
  if (uMode > 0.5) {                                       // 贴近球体边缘的粒子渐隐，避免在轮廓外堆积
    vec3 n = normalize(mat3(modelMatrix) * position);
    vec3 toCam = normalize(cameraPosition - (modelMatrix * vec4(position, 1.0)).xyz);
    vAlpha *= smoothstep(0.08, 0.36, dot(n, toCam));
  } else {                                                 // 星空微闪烁：每颗星独立相位，极缓慢的亮度呼吸
    vAlpha *= 1.0 + uTwinkle * sin(uTime * (0.35 + aPhase * 0.5) + aPhase * 6.2831853);
  }
}`

const POINT_FRAG = /* glsl */ `
varying vec3 vColor;
varying float vAlpha;
void main() {
  float r = length(gl_PointCoord - 0.5) * 2.0;
  float a = smoothstep(1.0, 0.0, r);
  gl_FragColor = vec4(vColor * (a * a * vAlpha), 1.0);
  #include <colorspace_fragment>
}`

/* ================= 绘制用的小工具 ================= */

/** 经纬度 → three.js 向量（半径 r） */
function llVec(lat: number, lon: number, r = 1): THREE.Vector3 {
  const v = latLonToVector(lat, lon, r)
  return new THREE.Vector3(v.x, v.y, v.z)
}

/** 星空闪烁幅度：约 ±16% 的亮度呼吸 */
const STAR_TWINKLE = 0.16
/** 星空时间（秒）与闪烁幅度：所有点材质共用同一组 uniform，每帧只更新一次 */
const starTime = { value: 0 }
const starTwinkle = { value: STAR_TWINKLE }

function makePointMaterial(mode: 0 | 1): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uScale: { value: 500 },
      uMode: { value: mode },
      uTime: starTime,
      uTwinkle: starTwinkle,
    },
    vertexShader: POINT_VERT,
    fragmentShader: POINT_FRAG,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  })
}

/** 绘制纬线标签用的贴图名称（同时用于悬停提示） */
const PARALLELS = [
  { lat: 66.5, name: '北极圈 · 北纬 66.5°', cls: '' },
  { lat: 60, name: '北纬 60°', cls: '' },
  { lat: 30, name: '北纬 30°', cls: '' },
  { lat: 23.5, name: '北回归线 · 北纬 23.5°', cls: 'gold' },
  { lat: 0, name: '赤道 · 0°', cls: '' },
  { lat: -23.5, name: '南回归线 · 南纬 23.5°', cls: 'gold' },
  { lat: -30, name: '南纬 30°', cls: '' },
  { lat: -60, name: '南纬 60°', cls: '' },
  { lat: -66.5, name: '南极圈 · 南纬 66.5°', cls: '' },
] as const

/** 洋流配色：暖流珊瑚红、寒流冰川蓝（全站禁用紫色）；subdued 为辅助洋流的低饱和常态色 */
const CURRENT_STYLES = {
  warm: {
    core: 0xff5a4d,
    glow: 0xff3b2f,
    head: 0xffd2b8,
    tail: 0xff3b2f,
    hover: 0xffd2c4,
    subdued: 0xf07064,
  },
  cold: {
    core: 0x4da6ff,
    glow: 0x2a82e8,
    head: 0xc4f4ff,
    tail: 0x2a82e8,
    hover: 0xd6f4ff,
    subdued: 0x5ab2ff,
  },
} as const

interface CurrentParticle {
  phase: number
  speed: number
  off: number
  bright: number
}

interface CurrentLayer {
  /** 对应 currents.json 的 id */
  id: string
  kind: CurrentKind
  /** 层级：重点主干（发光） / 辅助洋流（低调细线） */
  tier: CurrentTier
  /** 季风洋流有两套路径（夏季 / 冬季），普通洋流为 all */
  season: 'all' | 'summer' | 'winter'
  data: OceanCurrent
  group: THREE.Group
  core: THREE.Mesh
  glow: THREE.Mesh
  geo: THREE.BufferGeometry
  parts: CurrentParticle[]
  lut: THREE.Vector3[]
  k: number
  ds: number
  n: number
  /** 是否首尾闭合环流（西风漂流） */
  closed: boolean
  /** 抽样点（球面单位向量 + 屏幕坐标），用于点击拾取 */
  screen: Array<{ p: THREE.Vector3; x: number; y: number; vis: boolean }>
}

interface WindsLayer {
  /** trades = 原信风（实验室 1 行为不变）；global = 完整 6 大风带 */
  mode: 'trades' | 'global'
  points: THREE.Points
  geo: THREE.BufferGeometry
  n: number
  k: number
  ds: number
  lat0: Float32Array
  dlat: Float32Array
  lon0: Float32Array
  dlon: Float32Array
  phase: Float32Array
  speed: Float32Array
  bright: Float32Array
}

/* ================= 星空 ================= */

function buildStars(scene: THREE.Scene, pixelRatio: number, count: number): THREE.Points {
  const n = count
  const pos = new Float32Array(n * 3)
  const col = new Float32Array(n * 3)
  const size = new Float32Array(n)
  const phase = new Float32Array(n)
  for (let i = 0; i < n; i++) {
    const u = Math.random() * 2 - 1
    const a = Math.random() * Math.PI * 2
    const s = Math.sqrt(1 - u * u)
    pos[i * 3] = 150 * s * Math.cos(a)
    pos[i * 3 + 1] = 150 * u
    pos[i * 3 + 2] = 150 * s * Math.sin(a)
    const b = 0.12 + Math.pow(Math.random(), 2.4) * 0.88
    const tint = Math.random()
    col[i * 3] = b * (0.8 + 0.2 * tint)
    col[i * 3 + 1] = b * 0.9
    col[i * 3 + 2] = b * (1.0 - 0.14 * tint)
    size[i] = (1.1 + Math.pow(Math.random(), 3) * 2.4) * pixelRatio
    phase[i] = Math.random()
  }
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3))
  geo.setAttribute('aColor', new THREE.BufferAttribute(col, 3))
  geo.setAttribute('aSize', new THREE.BufferAttribute(size, 1))
  geo.setAttribute('aAlpha', new THREE.BufferAttribute(new Float32Array(n).fill(1), 1))
  geo.setAttribute('aPhase', new THREE.BufferAttribute(phase, 1))
  // depthTest 保持默认开启：地球的深度缓冲会挡住它背后的星星，暗面不被穿透
  const stars = new THREE.Points(geo, makePointMaterial(0))
  stars.frustumCulled = false
  stars.renderOrder = -10
  scene.add(stars)
  return stars
}

/**
 * hero 模式单层星空：在半径为 spec.radius 的球面上均匀撒点。
 * 三层分别用不同半径、尺寸与亮度，配合视差形成远 / 中 / 近的纵深感；
 * 实验室页面仍用上面的单层 buildStars，不引入额外层次干扰教学。
 */
function buildStarLayer(scene: THREE.Scene, pixelRatio: number, spec: StarLayerSpec): THREE.Points {
  const n = spec.count
  const pos = new Float32Array(n * 3)
  const col = new Float32Array(n * 3)
  const size = new Float32Array(n)
  const phase = new Float32Array(n)
  for (let i = 0; i < n; i++) {
    const u = Math.random() * 2 - 1
    const a = Math.random() * Math.PI * 2
    const s = Math.sqrt(1 - u * u)
    pos[i * 3] = spec.radius * s * Math.cos(a)
    pos[i * 3 + 1] = spec.radius * u
    pos[i * 3 + 2] = spec.radius * s * Math.sin(a)
    const brightness = spec.brightness * (0.2 + Math.pow(Math.random(), 2.2) * 0.8)
    const warm = Math.random() < spec.warmRatio
    // 暖色偏黄、冷色偏蓝，做很轻的色温差异
    col[i * 3] = brightness * (warm ? 1 : 0.82)
    col[i * 3 + 1] = brightness * 0.9
    col[i * 3 + 2] = brightness * (warm ? 0.74 : 1)
    size[i] =
      (spec.minSizePx + Math.pow(Math.random(), 3) * (spec.maxSizePx - spec.minSizePx)) * pixelRatio
    phase[i] = Math.random()
  }
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3))
  geo.setAttribute('aColor', new THREE.BufferAttribute(col, 3))
  geo.setAttribute('aSize', new THREE.BufferAttribute(size, 1))
  geo.setAttribute('aAlpha', new THREE.BufferAttribute(new Float32Array(n).fill(1), 1))
  geo.setAttribute('aPhase', new THREE.BufferAttribute(phase, 1))
  // depthTest 保持默认开启：地球的深度缓冲会挡住它背后的星星，暗面不被穿透
  const stars = new THREE.Points(geo, makePointMaterial(0))
  stars.frustumCulled = false
  stars.renderOrder = -10
  scene.add(stars)
  return stars
}

/* ================= 经纬网 ================= */

/** 沿某条纬线生成一条细带（比 Line 更容易看清） */
function buildParallelRibbon(lat: number, color: number, dashed: boolean, halfWidth: number): THREE.Mesh {
  const R = 1.004
  const pos: number[] = []
  const idx: number[] = []
  let n = 0
  for (let lon = -180; lon < 180; lon += 1) {
    if (dashed && (lon + 180) % 8 >= 5) continue
    const a = llVec(lat - halfWidth, lon, R)
    const b = llVec(lat + halfWidth, lon, R)
    const c = llVec(lat - halfWidth, lon + 1, R)
    const d = llVec(lat + halfWidth, lon + 1, R)
    pos.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z, d.x, d.y, d.z)
    idx.push(n, n + 1, n + 2, n + 2, n + 1, n + 3)
    n += 4
  }
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  geo.setIndex(idx)
  return new THREE.Mesh(
    geo,
    new THREE.MeshBasicMaterial({
      color,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.95,
      depthWrite: false,
    }),
  )
}

function buildGraticule(parent: THREE.Group, visible: boolean): THREE.Group {
  const group = new THREE.Group()
  const R = 1.003
  const pts: THREE.Vector3[] = []
  for (let lon = -180; lon < 180; lon += 30) {
    for (let lat = -90; lat < 90; lat += 3) {
      pts.push(llVec(lat, lon, R), llVec(lat + 3, lon, R))
    }
  }
  for (const la of [-60, -30, 30, 60]) {
    for (let lon = -180; lon < 180; lon += 3) {
      pts.push(llVec(la, lon, R), llVec(la, lon + 3, R))
    }
  }
  group.add(
    new THREE.LineSegments(
      new THREE.BufferGeometry().setFromPoints(pts),
      new THREE.LineBasicMaterial({ color: 0x9cc8ff, transparent: true, opacity: 0.24, depthWrite: false }),
    ),
  )
  group.add(buildParallelRibbon(0, 0x5fe3ff, false, 0.21))
  group.add(buildParallelRibbon(23.5, 0xffcf5a, true, 0.2))
  group.add(buildParallelRibbon(-23.5, 0xffcf5a, true, 0.2))
  group.add(buildParallelRibbon(66.5, 0xa9dcff, true, 0.2))
  group.add(buildParallelRibbon(-66.5, 0xa9dcff, true, 0.2))
  group.visible = visible
  parent.add(group)
  return group
}

/* ================= 观测纬线圈 ================= */

/** 观测纬线圈半径：略高于云层（1.011），保证不被云遮住 */
const OBSERVER_RING_RADIUS = 1.014

/**
 * 沿观测纬度画一条细带，昼弧金色、夜弧暗蓝（由着色器按太阳方向逐片元着色），
 * 昼弧与夜弧的占比在球面上一眼可见。几何体随 observerLat 变化重建并释放旧的。
 */
function buildObserverRing(lat: number, sunDir: THREE.Vector3): THREE.Mesh {
  const half = 0.45
  const low = Math.max(-90, lat - half)
  const high = Math.min(90, lat + half)
  const pos: number[] = []
  const idx: number[] = []
  let n = 0
  for (let lon = -180; lon < 180; lon += 1) {
    const a = llVec(low, lon, OBSERVER_RING_RADIUS)
    const b = llVec(high, lon, OBSERVER_RING_RADIUS)
    const c = llVec(low, lon + 1, OBSERVER_RING_RADIUS)
    const d = llVec(high, lon + 1, OBSERVER_RING_RADIUS)
    pos.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z, d.x, d.y, d.z)
    idx.push(n, n + 1, n + 2, n + 2, n + 1, n + 3)
    n += 4
  }
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  geo.setIndex(idx)
  return new THREE.Mesh(
    geo,
    new THREE.ShaderMaterial({
      uniforms: {
        uSun: { value: sunDir },
        uDayColor: { value: new THREE.Color(0xffcf5a) },
        uNightColor: { value: new THREE.Color(0x2c66b4) },
      },
      vertexShader: RING_VERT,
      fragmentShader: RING_FRAG,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
  )
}

/* ================= 洋流层 ================= */

const _curA = new THREE.Vector3()
const _curB = new THREE.Vector3()
const _curN = new THREE.Vector3()
const _curT = new THREE.Vector3()

/**
 * 通用洋流层：暖流 / 寒流配色、闭合环流、季风洋流双路径都由同一套管线生成。
 * path 为 [经度, 纬度] 自上游到下游；closed 为 true 时首尾闭合（西风漂流绕南极一圈）。
 */
function buildCurrentLayer(
  data: OceanCurrent,
  path: number[][],
  season: CurrentLayer['season'],
  parent: THREE.Group,
  visible: boolean,
): CurrentLayer {
  const group = new THREE.Group()
  const closed = data.closed === true
  const points = path.map(([lon, lat]) => llVec(lat, lon, 1.008))
  const curve = new THREE.CatmullRomCurve3(points, closed, 'catmullrom', 0.5)
  const style = CURRENT_STYLES[data.kind]
  const tier: CurrentTier = data.tier ?? 'primary'
  const primary = tier === 'primary'
  // primary：发光主干；secondary：低调半透明细线，仅悬停/选中时提亮
  const segments = closed ? 260 : 120

  const core = new THREE.Mesh(
    new THREE.TubeGeometry(curve, segments, primary ? 0.0038 : 0.0026, 8, closed),
    new THREE.MeshBasicMaterial({
      color: primary ? style.core : style.subdued,
      transparent: !primary,
      opacity: primary ? 1 : 0.78,
    }),
  )
  const glow = new THREE.Mesh(
    new THREE.TubeGeometry(curve, segments, primary ? 0.0115 : 0.01, 8, closed),
    new THREE.MeshBasicMaterial({
      color: style.glow,
      transparent: true,
      opacity: primary ? 0.24 : 0.08,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
  )
  group.add(core)
  group.add(glow)

  // 沿路径流动的粒子：主洋流完整、辅助洋流以稀疏小流点标示流向
  const N = primary ? (closed ? 160 : 84) : 28
  const K = primary ? 7 : 5
  const DS = 0.009
  const lut = curve.getSpacedPoints(511)
  const pos = new Float32Array(N * K * 3)
  const col = new Float32Array(N * K * 3)
  const size = new Float32Array(N * K)
  const alpha = new Float32Array(N * K)
  const head = new THREE.Color(style.head)
  const tail = new THREE.Color(style.tail)
  const tmp = new THREE.Color()
  const parts: CurrentParticle[] = []
  for (let i = 0; i < N; i++) {
    parts.push({
      phase: Math.random(),
      speed: 1 / (6.5 + Math.random() * 2.5),
      // 辅助洋流的流点紧贴线条流动，不向两侧散开
      off: (Math.random() - 0.5) * (primary ? 0.016 : 0.006),
      bright: primary ? 0.6 + Math.random() * 0.4 : 0.48 + Math.random() * 0.22,
    })
    for (let k = 0; k < K; k++) {
      tmp.copy(head).lerp(tail, k / (K - 1))
      col[(i * K + k) * 3] = tmp.r
      col[(i * K + k) * 3 + 1] = tmp.g
      col[(i * K + k) * 3 + 2] = tmp.b
      size[i * K + k] = primary
        ? 0.019 - 0.008 * (k / (K - 1))
        : 0.013 - 0.006 * (k / (K - 1))
    }
  }
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3))
  geo.setAttribute('aColor', new THREE.BufferAttribute(col, 3))
  geo.setAttribute('aSize', new THREE.BufferAttribute(size, 1))
  geo.setAttribute('aAlpha', new THREE.BufferAttribute(alpha, 1))
  const particlePoints = new THREE.Points(geo, makePointMaterial(1))
  particlePoints.scale.setScalar(1.014)
  particlePoints.frustumCulled = false
  group.add(particlePoints)

  group.visible = visible
  parent.add(group)

  return {
    id: data.id,
    kind: data.kind,
    tier,
    season,
    data,
    group,
    core,
    glow,
    geo,
    parts,
    lut,
    k: K,
    ds: DS,
    n: N,
    closed,
    screen: curve.getSpacedPoints(closed ? 160 : 80).map((p) => ({ p: p.clone().normalize(), x: 0, y: 0, vis: false })),
  }
}

function updateCurrentLayer(layer: CurrentLayer, time: number): void {
  const last = layer.lut.length - 1
  const pos = layer.geo.getAttribute('position') as THREE.BufferAttribute
  const alpha = layer.geo.getAttribute('aAlpha') as THREE.BufferAttribute
  const posArr = pos.array as Float32Array
  const alphaArr = alpha.array as Float32Array
  const { k: K, ds: DS, n: N } = layer
  for (let i = 0; i < N; i++) {
    const part = layer.parts[i]
    const s = (part.phase + time * part.speed) % 1
    for (let k = 0; k < K; k++) {
      const j = i * K + k
      // 闭合环流把尾巴绕回起点，避免绕极流在接缝处断流
      const sk = layer.closed ? (s - k * DS + 1) % 1 : s - k * DS
      if (sk < 0) {
        alphaArr[j] = 0
        continue
      }
      const f = sk * last
      const i0 = Math.floor(f)
      const i1 = Math.min(last, i0 + 1)
      _curA.copy(layer.lut[i0]).lerp(layer.lut[i1], f - i0)
      _curN.copy(_curA).normalize()
      _curT.copy(layer.lut[i1]).sub(layer.lut[i0])
      _curB.crossVectors(_curN, _curT).normalize()
      _curA.addScaledVector(_curB, part.off).normalize()
      posArr[j * 3] = _curA.x
      posArr[j * 3 + 1] = _curA.y
      posArr[j * 3 + 2] = _curA.z
      // 闭合环流（西风漂流）首尾相接，跳过 0..1 淡出衰减，消除 ±180° 接缝暗区
      const fade = layer.closed ? 1 : Math.min(1, sk / 0.05) * Math.min(1, (1 - sk) / 0.08)
      alphaArr[j] = part.bright * fade * (1 - k / K)
    }
  }
  pos.needsUpdate = true
  alpha.needsUpdate = true
}

/* ================= 风带层（trades 信风 / global 6 大风带） ================= */

/** 每条风带的粒子数（global 模式均分到 6 条带） */
const GLOBAL_WIND_PER_BELT = 160

/**
 * 6 大风带：起点纬 → 终点纬、纬向位移符号（+ 向东 / - 向西）、配色与速度。
 * 严格按地转偏向力：北半球右偏、南半球左偏（风向按来向命名）。
 * - 北半球东北信风：30°N → 0°，向西南（dlat < 0, dlon < 0）
 * - 南半球东南信风：30°S → 0°，向西北（dlat > 0, dlon < 0）
 * - 北半球盛行西风：30°N → 60°N，向东北（dlat > 0, dlon > 0）
 * - 南半球盛行西风：30°S → 60°S，向东南（dlat < 0, dlon > 0）
 * - 北半球极地东风：90°N → 60°N，向西南（dlat < 0, dlon < 0）
 * - 南半球极地东风：90°S → 60°S，向西北（dlat > 0, dlon < 0）
 */
interface WindBeltSpec {
  latStart: number
  latEnd: number
  lonSign: 1 | -1
  head: number
  tail: number
  speedBase: number
  speedSpread: number
}

const GLOBAL_WIND_BELTS: readonly WindBeltSpec[] = [
  { latStart: 30, latEnd: 7, lonSign: -1, head: 0x9ceeff, tail: 0x2ba8e0, speedBase: 9, speedSpread: 4 },
  { latStart: -30, latEnd: -7, lonSign: -1, head: 0x9ceeff, tail: 0x2ba8e0, speedBase: 9, speedSpread: 4 },
  { latStart: 33, latEnd: 57, lonSign: 1, head: 0x8ee2ff, tail: 0x2490d6, speedBase: 7.5, speedSpread: 3 },
  { latStart: -33, latEnd: -57, lonSign: 1, head: 0x8ee2ff, tail: 0x2490d6, speedBase: 7.5, speedSpread: 3 },
  { latStart: 88, latEnd: 62, lonSign: -1, head: 0xc2ebff, tail: 0x5aa6df, speedBase: 10, speedSpread: 4 },
  { latStart: -88, latEnd: -62, lonSign: -1, head: 0xc2ebff, tail: 0x5aa6df, speedBase: 10, speedSpread: 4 },
]

function buildWindsLayer(parent: THREE.Group, visible: boolean, mode: 'trades' | 'global'): WindsLayer {
  const global = mode === 'global'
  // trades：北半球东北信风（自东北向西南）、南半球东南信风（自东南向西北），向赤道汇聚并向西
  const N = global ? GLOBAL_WIND_PER_BELT * GLOBAL_WIND_BELTS.length : 1300
  const K = 24
  // global 模式用更长的尾迹间距，拉出纤细流畅的青色流线
  const DS = global ? 0.0042 : 0.003
  const lat0 = new Float32Array(N)
  const dlat = new Float32Array(N)
  const lon0 = new Float32Array(N)
  const dlon = new Float32Array(N)
  const phase = new Float32Array(N)
  const speed = new Float32Array(N)
  const bright = new Float32Array(N)
  const pos = new Float32Array(N * K * 3)
  const col = new Float32Array(N * K * 3)
  const size = new Float32Array(N * K)
  const alpha = new Float32Array(N * K)
  const tmp = new THREE.Color()
  const perBelt = global ? N / GLOBAL_WIND_BELTS.length : N / 2
  for (let i = 0; i < N; i++) {
    let head: number
    let tail: number
    if (global) {
      const belt = GLOBAL_WIND_BELTS[Math.min(GLOBAL_WIND_BELTS.length - 1, Math.floor(i / perBelt))]
      lat0[i] = belt.latStart + (Math.random() - 0.5) * 3
      dlat[i] = belt.latEnd - lat0[i]
      dlon[i] = belt.lonSign * Math.abs(dlat[i]) * (2.0 + Math.random() * 0.45)
      speed[i] = 1 / (belt.speedBase + Math.random() * belt.speedSpread)
      head = belt.head
      tail = belt.tail
    } else {
      const north = i < N / 2
      const span = 25 + Math.random() * 8
      lat0[i] = north ? 27 + Math.random() * 6 : -(27 + Math.random() * 6)
      dlat[i] = north ? -(span - (3 + Math.random() * 3)) : span - (3 + Math.random() * 3)
      dlon[i] = -Math.abs(dlat[i]) * (2.0 + Math.random() * 0.45) // 向西
      speed[i] = 1 / (9 + Math.random() * 4)
      head = 0xc4f4ff
      tail = 0x2bb8e8
    }
    lon0[i] = Math.random() * 360 - 180
    phase[i] = Math.random()
    bright[i] = global ? 0.26 + Math.random() * 0.24 : 0.55 + Math.random() * 0.45
    const headColor = new THREE.Color(head)
    const tailColor = new THREE.Color(tail)
    const sizeBase = global ? 0.0125 : 0.022
    const sizeSpread = global ? 0.0055 : 0.009
    for (let k = 0; k < K; k++) {
      tmp.copy(headColor).lerp(tailColor, k / (K - 1))
      col[(i * K + k) * 3] = tmp.r
      col[(i * K + k) * 3 + 1] = tmp.g
      col[(i * K + k) * 3 + 2] = tmp.b
      size[i * K + k] = sizeBase - sizeSpread * (k / (K - 1))
    }
  }
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3))
  geo.setAttribute('aColor', new THREE.BufferAttribute(col, 3))
  geo.setAttribute('aSize', new THREE.BufferAttribute(size, 1))
  geo.setAttribute('aAlpha', new THREE.BufferAttribute(alpha, 1))
  const points = new THREE.Points(geo, makePointMaterial(1))
  points.scale.setScalar(1.018)
  points.frustumCulled = false
  points.visible = visible
  parent.add(points)

  return { mode, points, geo, n: N, k: K, ds: DS, lat0, dlat, lon0, dlon, phase, speed, bright }
}

/**
 * 每帧更新风带粒子。
 * global 模式下整条风带随 beltShiftDeg 南北平移（采样纬度钳制在 ±88°），
 * trades 模式不随偏移变化，保持实验室 1 的原行为。
 */
function updateWindsLayer(layer: WindsLayer, time: number, shiftDeg: number): void {
  const posAttr = layer.geo.getAttribute('position') as THREE.BufferAttribute
  const alphaAttr = layer.geo.getAttribute('aAlpha') as THREE.BufferAttribute
  const posArr = posAttr.array as Float32Array
  const alphaArr = alphaAttr.array as Float32Array
  const { n: N, k: K, ds: DS } = layer
  const shift = layer.mode === 'global' ? shiftDeg : 0
  for (let i = 0; i < N; i++) {
    const s = (layer.phase[i] + time * layer.speed[i]) % 1
    for (let k = 0; k < K; k++) {
      const j = i * K + k
      const sk = s - k * DS
      if (sk < 0) {
        alphaArr[j] = 0
        continue
      }
      const lat = Math.min(88, Math.max(-88, layer.lat0[i] + shift + layer.dlat[i] * sk)) * DEG
      const phi = (layer.lon0[i] + layer.dlon[i] * sk + 180) * DEG
      const ct = Math.cos(lat)
      posArr[j * 3] = -Math.cos(phi) * ct
      posArr[j * 3 + 1] = Math.sin(lat)
      posArr[j * 3 + 2] = Math.sin(phi) * ct
      alphaArr[j] =
        layer.bright[i] * Math.min(1, sk / 0.08) * Math.min(1, (1 - sk) / 0.14) * (1 - k / K)
    }
  }
  posAttr.needsUpdate = true
  alphaAttr.needsUpdate = true
}

/* ================= 气压带（7 条半透明软边纬向环带） ================= */

/** 气压带：低气压上升多云雨（青蓝）/ 高气压下沉干燥（暖金） */
interface PressureBeltSpec {
  key: string
  lat: number
  halfWidth: number
  type: 'low' | 'high'
  name: string
  /** 是否随太阳直射点南北平移（极地高压带固定） */
  shifts: boolean
  /** 标签所在经线（缺省用 PRESSURE_LABEL_LON；极地标签错开经线避免与副极地标签叠字） */
  labelLon?: number
}

const PRESSURE_BELTS: readonly PressureBeltSpec[] = [
  { key: 'eq', lat: 0, halfWidth: 7.5, type: 'low', name: '赤道低压带', shifts: true },
  { key: 'stn', lat: 30, halfWidth: 8.5, type: 'high', name: '副热带高压带', shifts: true },
  { key: 'sts', lat: -30, halfWidth: 8.5, type: 'high', name: '副热带高压带', shifts: true },
  { key: 'spn', lat: 60, halfWidth: 7, type: 'low', name: '副极地低压带', shifts: true },
  { key: 'sps', lat: -60, halfWidth: 7, type: 'low', name: '副极地低压带', shifts: true },
  { key: 'pn', lat: 85, halfWidth: 5, type: 'high', name: '极地高压带', shifts: false, labelLon: 40 },
  { key: 'ps', lat: -85, halfWidth: 5, type: 'high', name: '极地高压带', shifts: false, labelLon: 40 },
]

/** 气压带标签所在经线（可见正面，便于课堂指认） */
const PRESSURE_LABEL_LON = 95

const BELT_VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`

const BELT_FRAG = /* glsl */ `
uniform vec3 uColor;
uniform float uAlpha;
varying vec2 vUv;
void main() {
  // 上下边缘渐隐，形成通透的软边环带
  float edge = smoothstep(0.0, 0.42, vUv.y) * smoothstep(1.0, 0.58, vUv.y);
  gl_FragColor = vec4(uColor, uAlpha * edge);
  #include <colorspace_fragment>
}`

/** 生成一条纬向软边环带（球面半径 1.005，位于地表之上、云层之下） */
function buildBeltStrip(latCenter: number, halfWidth: number, type: 'low' | 'high'): THREE.Mesh {
  const R = 1.005
  const rows = 6
  const cols = 96
  const low = latCenter - halfWidth
  const high = latCenter + halfWidth
  const pos: number[] = []
  const uv: number[] = []
  const idx: number[] = []
  for (let i = 0; i <= rows; i++) {
    const t = i / rows
    const lat = low + (high - low) * t
    for (let j = 0; j <= cols; j++) {
      const lon = -180 + (360 * j) / cols
      const p = llVec(lat, lon, R)
      pos.push(p.x, p.y, p.z)
      uv.push(j / cols, t)
    }
  }
  const stride = cols + 1
  for (let i = 0; i < rows; i++) {
    for (let j = 0; j < cols; j++) {
      const a = i * stride + j
      idx.push(a, a + stride, a + 1, a + 1, a + stride, a + stride + 1)
    }
  }
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
  geo.setIndex(idx)
  return new THREE.Mesh(
    geo,
    new THREE.ShaderMaterial({
      uniforms: {
        uColor: { value: new THREE.Color(type === 'low' ? 0x3ecdf2 : 0xffbe4d) },
        uAlpha: { value: type === 'low' ? 0.2 : 0.18 },
      },
      vertexShader: BELT_VERT,
      fragmentShader: BELT_FRAG,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
  )
}

/* ================= 贴图加载（多源回退 + 超时） ================= */

function loadTextureWithFallback(
  loader: THREE.TextureLoader,
  urls: readonly string[],
  label: string,
  onProgress: (label: string, index: number, total: number) => void,
): Promise<THREE.Texture> {
  return new Promise((resolve, reject) => {
    let index = 0
    const next = (): void => {
      if (index >= urls.length) {
        reject(new Error(`${label}：${urls.length} 个源全部加载失败`))
        return
      }
      const url = urls[index++]
      onProgress(label, index, urls.length)
      let settled = false
      const timer = setTimeout(() => {
        if (settled) return
        settled = true
        next()
      }, 9000)
      loader.load(
        url,
        (texture) => {
          if (settled) {
            texture.dispose()
            return
          }
          settled = true
          clearTimeout(timer)
          resolve(texture)
        },
        undefined,
        () => {
          if (settled) return
          settled = true
          clearTimeout(timer)
          next()
        },
      )
    }
    next()
  })
}
</script>

<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import {
  isDaytime as isDaytimeAt,
  localSolarTimeHours,
  dayLengthHours as dayLengthOf,
} from '@/composables/useSolar'
import type { CityClickPayload, CurrentClickPayload } from '@/components/globe/types'

/* ================= props / emits ================= */

const props = withDefaults(
  defineProps<{
    /** 当前日期（决定太阳直射点与昼夜分布） */
    date: Date
    /** 云层 */
    showClouds?: boolean
    /** 经纬网 */
    showGraticule?: boolean
    /** 信风（风带示意） */
    showWinds?: boolean
    /** 洋流（currents.json 中的全部已核准洋流） */
    showCurrent?: boolean
    /** 是否显示五城标记与拾取（实验室 3 关闭，让洋流 / 风带画幅更清爽） */
    showCities?: boolean
    /** 风带模式：trades 仅信风（默认，行为与实验室 1 一致）；global 完整 6 大风带 */
    windMode?: 'trades' | 'global'
    /** 是否渲染 7 大气压带半透明环带与标签 */
    showPressureBelts?: boolean
    /** 气压带与 6 大风带的南北平移角（度），约 -8..+8 */
    beltShiftDeg?: number
    /** 北印度洋季风洋流的季节：summer 顺时针（西南季风）/ winter 逆时针（东北季风） */
    monsoonSeason?: 'summer' | 'winter'
    /** 外部受控高亮洋流 id（点击洋流卡片时同步球面高亮） */
    selectedCurrentId?: string | null
    /**
     * 首页大地球模式（在挂载时生效）：只保留地球、云层、大气辉光与星空，
     * 地球放大并偏右（窄屏居中在上半部），慢速自转，可拖动。
     */
    hero?: boolean
    /**
     * 当前模型时刻的太阳直射经线（度）。默认 120°E = 北京时间 12:00。
     * 非 hero 模式下，地球绕倾斜地轴自西向东转过 (120 - subsolarLon)°，
     * 太阳光照与晨昏线在空间中静止，大洲与城市真实穿行晨昏线。
     */
    subsolarLon?: number
    /** 黄赤交角（度），默认 23.44；画面地轴倾角同步（接近默认值时按教材显示 23.5°） */
    obliquity?: number
    /** 观测纬度（-90..90）：在该纬度画一条昼弧金色、夜弧暗蓝的观测纬线圈；null 不画 */
    observerLat?: number | null
    /** 外部受控高亮城市 id：五城高亮常驻标记，国内城市显示临时聚焦观测点 */
    selectedCityId?: string | null
    /** 是否显示太阳直射点标记（默认显示） */
    showSubsolarMarker?: boolean
    /** 画面水平偏移（CSS 像素）：让地球圆心右移，给左侧面板让出画幅。默认 0 = 不偏移 */
    viewOffsetX?: number
    /** 画面垂直偏移（CSS 像素）：正值让地球圆心上移，给底部控制条让出画幅。默认 0 = 不偏移 */
    viewOffsetY?: number
    /** 底部被悬浮控件占用的像素高度：计算默认缩放距离时扣除，保证球体与地轴不压进控件。默认 0 */
    fitPaddingBottom?: number
    /** 是否开启「贴近地表提示 + 继续滚轮俯冲切入俯视卫星图」（仅实验室 1 开启，默认 false 零行为变化） */
    enableSatelliteDive?: boolean
  }>(),
  {
    showClouds: true,
    showGraticule: false,
    showWinds: false,
    showCurrent: false,
    showCities: true,
    windMode: 'trades',
    showPressureBelts: false,
    beltShiftDeg: 0,
    monsoonSeason: 'summer',
    selectedCurrentId: null,
    hero: false,
    subsolarLon: SUBSOLAR_LON_DEG,
    obliquity: OBLIQUITY_DEG,
    observerLat: null,
    selectedCityId: null,
    showSubsolarMarker: true,
    viewOffsetX: 0,
    viewOffsetY: 0,
    fitPaddingBottom: 0,
    enableSatelliteDive: false,
  },
)

const emit = defineEmits<{
  'city-click': [payload: CityClickPayload]
  'current-click': [payload: CurrentClickPayload]
  /** 用户开始拖动地球（真正发生位移时触发），实验室可据此暂停自转播放 */
  'drag-start': []
  /** 点击空白处取消选中 */
  'select-clear': []
  /** 相机贴近 / 离开地表（用于显示俯冲提示；仅 enableSatelliteDive 开启时触发） */
  'zoom-near': [payload: { near: boolean; lat: number; lon: number }]
  /** 在最近距离继续向内滚轮，触发切入俯视卫星近景 */
  'satellite-dive': [payload: { lat: number; lon: number }]
}>()

/* ================= DOM 引用与状态 ================= */

const hostRef = ref<HTMLDivElement | null>(null)
const canvasRef = ref<HTMLCanvasElement | null>(null)
const labelsRef = ref<HTMLDivElement | null>(null)
const tipRef = ref<HTMLDivElement | null>(null)

const status = ref<'loading' | 'ready' | 'error'>('loading')
const loadingText = ref('正在初始化 3D 场景…')
const errorTitle = ref('')
const errorDetail = ref('')
const warnings = ref<string[]>([])
/** hero 模式：用户是否已经实际拖动过地球（拖过之后隐藏交互提示） */
const hasDragged = ref(false)

/* 选中态只影响本组件内的视觉高亮，信息展示交给父组件 */
const localSelectedCityId = ref<string | null>(null)
const localSelectedCurrentId = ref<string | null>(null)

interface CityMarker {
  city: City
  el: HTMLDivElement
  pos: THREE.Vector3
  sx: number
  sy: number
  vis: boolean
  labelW: number
}

interface LabelTag {
  el: HTMLDivElement
  pos: THREE.Vector3
  kind: 'graticule' | 'winds' | 'current' | 'pressure' | 'axis'
  world: boolean
  /** 仅在该风带模式下显示（信风 / 6 大风带） */
  windMode?: 'trades' | 'global'
  /** 洋流标签对应的洋流 id（用于选中 / 悬停高亮） */
  currentId?: string
  /** 洋流层级：辅助洋流标签默认隐藏，仅在悬停 / 选中时显示 */
  tier?: CurrentTier
  /** 标签文字宽高（构建时量一次，用于气压带标签的屏幕避让） */
  w: number
  h: number
}

interface GlobeRuntime {
  host: HTMLDivElement
  canvas: HTMLCanvasElement
  labelsHost: HTMLDivElement
  tip: HTMLDivElement
  renderer: THREE.WebGLRenderer
  scene: THREE.Scene
  camera: THREE.PerspectiveCamera
  raycaster: THREE.Raycaster
  ndc: THREE.Vector2
  /** 只负责绕 Z 轴倾斜（地轴倾角），星空与铅垂参考线不挂在它下面 */
  tiltGroup: THREE.Group
  /** 地球本体及其上的全部图层：绕倾斜后的地轴自转 */
  spinGroup: THREE.Group
  earth: THREE.Mesh
  earthMat: THREE.ShaderMaterial
  sunDir: THREE.Vector3
  /** 云层专用太阳方向：sunDir 绕 Y 轴反向旋转云层自转角，保证云的晨昏线与地表严格对齐 */
  cloudSunDir: THREE.Vector3
  uNight: { value: number }
  cloudMesh: THREE.Mesh | null
  cloudMat: THREE.ShaderMaterial | null
  graticule: THREE.Group | null
  /** 全部已核准洋流（季风洋流夏季 / 冬季各一层） */
  currents: CurrentLayer[]
  winds: WindsLayer | null
  /** 7 大气压带环带（随 beltShiftDeg 重建） */
  pressureGroup: THREE.Group | null
  /** 气压带标签（纬度随偏移更新） */
  pressureTags: Array<{ lat: number; shifts: boolean; labelLon: number; tag: LabelTag }>
  /** 风带标签（global 模式下随偏移移动的信风标签） */
  windTags: Array<{ lat: number; tag: LabelTag }>
  /** 观测纬线圈（observerLat 为 null 时不存在） */
  observerRing: THREE.Mesh | null
  /** 倾角弧（随黄赤交角重建） */
  tiltArc: THREE.Line | null
  /** 当前画面地轴倾角（度） */
  tiltDeg: number
  markers: CityMarker[]
  tags: LabelTag[]
  /** 地轴顶标签与倾角数字标签（倾角变化时更新位置 / 文字） */
  axisTopTag: LabelTag | null
  tiltTag: LabelTag | null
  sunMarkerEl: HTMLDivElement
  sunMarkerPos: THREE.Vector3
  /** 太阳直射点标签当前摆放方式（0 下方 / 1 上方 / 2 右下方），用于防重叠 */
  sunPlacement: number
  sunLabelW: number
  sunLabelH: number
  /** 国内城市临时聚焦观测点 */
  focusEl: HTMLDivElement | null
  focusPos: THREE.Vector3
  focusVisible: boolean
  focusLabelW: number
  invWorld: THREE.Matrix4
  viewW: number
  viewH: number
  pixelRatio: number
  declination: number
  nightTarget: number
  lastTime: number
  hover: { kind: 'city' | 'current' | null; index: number }
  cleanups: Array<() => void>
  resizeObserver: ResizeObserver | null
  disposed: boolean
  /** 本次挂载是否处于 hero 模式 */
  hero: boolean
  /** hero 模式累计自转角（度）：太阳在空间中静止，靠它让大陆穿行晨昏线 */
  heroSpinDeg: number
  /** hero 模式的三层星空（实验室页面为空数组） */
  starLayers: StarLayerRef[]
  /** 重新计算视差是否可用（窗口尺寸 / 媒体查询变化时调用） */
  refreshParallax: (() => void) | null
}

const view = {
  theta: 0,
  phi: 1,
  zoom: 1,
  tTheta: 0,
  tPhi: 1,
  tZoom: 1,
  fit: 5,
  homeTheta: 0,
  homePhi: 1,
}

let rt: GlobeRuntime | null = null
let rafId = 0
let alive = false
/** 俯冲交互：贴近最小距离后继续向内滚轮的累计量（仅 enableSatelliteDive 开启时使用） */
let diveWheelAccum = 0
/** 当前是否已上报「贴近地表」状态 */
let diveNearActive = false
/** 贴近地表时经纬度节流上报时间 */
let diveNearEmitAt = 0
/** 拖拽状态 */
let drag: { id: number; x: number; y: number; sx: number; sy: number; moved: boolean } | null = null
/** hero 模式：到了这个时刻（performance.now 时间轴）才恢复自转 */
let heroResumeAt = 0
/** hero 模式是否处于「减少动效」：为真时暂停自动自转，保持半昼半夜的静态构图 */
let heroReducedMotion = false

const clamp = (v: number, min: number, max: number): number => Math.min(max, Math.max(min, v))
const smooth = (a: number, b: number, x: number): number => {
  const t = clamp((x - a) / (b - a), 0, 1)
  return t * t * (3 - 2 * t)
}

/** 当前太阳直射点纬度（度），随日期与黄赤交角假设变化 */
function currentDeclination(): number {
  return solarDeclination(dayOfYear(props.date), props.obliquity)
}

/**
 * 画面上的地轴倾角（度）：接近真实黄赤交角时按教材取 23.5°，
 * 假设实验（0° / 45°）时与传入的黄赤交角一致。
 */
function displayTiltDeg(obliquity: number): number {
  return Math.abs(obliquity - OBLIQUITY_DEG) < 0.2 ? AXIAL_TILT_DEG : obliquity
}

/** 倾角数字标签文字：整数不带小数，其余保留 1 位 */
function formatTilt(deg: number): string {
  return Number.isInteger(deg) ? String(deg) : deg.toFixed(1)
}

/** 当前模型时刻的太阳直射经线（度）；hero 模式固定 120°E，保持原有手感 */
function currentSubsolarLon(): number {
  return props.hero ? SUBSOLAR_LON_DEG : props.subsolarLon
}

/* ================= 相机 ================= */

/**
 * hero 模式下地球在画面中的圆心与半径（像素）。
 * 桌面：圆心在宽度 70% 处，直径约 90vh，并保证右侧不裁切、左缘不压到文字区；
 * 窄屏（< 768px）：圆心在上半部正中，缩小到上半屏内。
 */
function heroFrame(runtime: GlobeRuntime): { cx: number; cy: number; radius: number } {
  const { viewW: width, viewH: height } = runtime
  if (width < HERO_NARROW_WIDTH) {
    return { cx: width / 2, cy: height * 0.27, radius: Math.min(height * 0.23, width * 0.44) }
  }
  return { cx: width * 0.7, cy: height * 0.5, radius: Math.min(height * 0.45, width * 0.26) }
}

/**
 * 让半径 1.18（含大气层）的球体在视口里留边显示。
 * S0 里这一步还要避让左右两块面板，组件化后只要留边即可。
 * hero 模式改为让地球轮廓半径恰好等于 heroFrame 给出的像素半径。
 *
 * 非 hero 模式分两种：
 * - fitPaddingBottom > 0（实验室 1）：改用与 hero 相同的精确球体切线公式，
 *   净空 = “左侧面板之右、底部控制条之上”的可视区域，
 *   地球本体半径精准等于净空短边的 44%（直径占净空 88%），不再叠加 1.18 与 0.84 的双重留白；
 * - fitPaddingBottom === 0（实验室 3 等）：保持 S1 原公式，结果与原来完全一致。
 */
function computeFit(runtime: GlobeRuntime): number {
  const vHalf = (runtime.camera.fov * DEG) / 2
  if (runtime.hero) {
    const tanAlpha = (2 * heroFrame(runtime).radius * Math.tan(vHalf)) / runtime.viewH
    return Math.sqrt(1 + 1 / (tanAlpha * tanAlpha))
  }
  if (props.fitPaddingBottom > 0) {
    const height = Math.max(1, runtime.viewH)
    const width = Math.max(1, runtime.viewW)
    const usableH = Math.max(240, height - props.fitPaddingBottom)
    const usableW = Math.max(260, width - props.viewOffsetX * 2)
    const targetRadiusPx = Math.min(usableW, usableH) * 0.44
    const tanAlpha = (2 * targetRadiusPx * Math.tan(vHalf)) / height
    return Math.sqrt(1 + 1 / (tanAlpha * tanAlpha))
  }
  const sphereRadius = 1.18
  const hHalf = Math.atan(Math.tan(vHalf) * runtime.camera.aspect)
  const limit = Math.min(vHalf, hHalf) * 0.84
  return sphereRadius / Math.sin(limit)
}

function resize(): void {
  const runtime = rt
  if (!runtime) return
  const width = runtime.host.clientWidth || window.innerWidth
  const height = runtime.host.clientHeight || window.innerHeight
  runtime.viewW = width
  runtime.viewH = height
  runtime.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
  runtime.pixelRatio = runtime.renderer.getPixelRatio()
  runtime.renderer.setSize(width, height, false)
  runtime.camera.aspect = width / height
  if (runtime.hero) {
    // 平移主点，让球心落在 heroFrame 指定的位置
    const frame = heroFrame(runtime)
    runtime.camera.setViewOffset(width, height, width / 2 - frame.cx, height / 2 - frame.cy, width, height)
    runtime.host.style.setProperty('--hero-cx', `${frame.cx}px`)
    runtime.host.style.setProperty('--hero-cy', `${frame.cy}px`)
    runtime.host.style.setProperty('--hero-r', `${frame.radius}px`)
  } else if (props.viewOffsetX || props.viewOffsetY) {
    // 实验室 1：把主点右移 / 上移，让地球圆心落在面板与控制条围出的净空正中
    // （setViewOffset 的 y 为正时，主点与球心在屏幕上移）
    runtime.camera.setViewOffset(width, height, -props.viewOffsetX, props.viewOffsetY, width, height)
  } else {
    runtime.camera.clearViewOffset()
  }
  runtime.camera.updateProjectionMatrix()
  view.fit = computeFit(runtime)
  // 视差是否可用与视口宽度有关（窄屏关闭），窗口尺寸变化时重新判定
  runtime.refreshParallax?.()
  const scale = (height * runtime.pixelRatio) / 2 / Math.tan((runtime.camera.fov * DEG) / 2)
  runtime.scene.traverse((obj) => {
    const material = (obj as unknown as { material?: THREE.Material | THREE.Material[] }).material
    const list = Array.isArray(material) ? material : material ? [material] : []
    for (const item of list) {
      const uniforms = (item as THREE.ShaderMaterial).uniforms
      if (uniforms && uniforms.uScale) uniforms.uScale.value = scale
    }
  })
}

/** 运行中新建的粒子层要立刻拿到当前透视缩放，否则粒子大小会停在默认值 */
function updatePointScale(runtime: GlobeRuntime): void {
  const scale = (runtime.viewH * runtime.pixelRatio) / 2 / Math.tan((runtime.camera.fov * DEG) / 2)
  runtime.scene.traverse((obj) => {
    const material = (obj as unknown as { material?: THREE.Material | THREE.Material[] }).material
    const list = Array.isArray(material) ? material : material ? [material] : []
    for (const item of list) {
      const uniforms = (item as THREE.ShaderMaterial).uniforms
      if (uniforms && uniforms.uScale) uniforms.uScale.value = scale
    }
  })
}

/** 切换风带模式：释放旧粒子层并按新模式重建（trades 与原信风行为一致） */
function rebuildWindLayer(): void {
  const runtime = rt
  if (!runtime) return
  if (runtime.winds) {
    runtime.spinGroup.remove(runtime.winds.points)
    disposeObject(runtime.winds.points)
    runtime.winds = null
  }
  runtime.winds = buildWindsLayer(runtime.spinGroup, props.showWinds, props.windMode)
  updatePointScale(runtime)
  applyLayers()
}

function updateCamera(dt: number): void {
  const runtime = rt
  if (!runtime) return
  const k = 1 - Math.exp(-dt * 14)
  view.theta += (view.tTheta - view.theta) * k
  view.phi += (view.tPhi - view.phi) * k
  view.zoom += (view.tZoom - view.zoom) * k
  const distance = clamp(view.fit * view.zoom, 1.35, view.fit * 2.6)
  const sp = Math.sin(view.phi)
  runtime.camera.position.set(
    distance * sp * Math.sin(view.theta),
    distance * Math.cos(view.phi),
    distance * sp * Math.cos(view.theta),
  )
  runtime.camera.lookAt(0, 0, 0)

  // 贴近地表提示（仅实验室 1 开启）：<= 1.56 上报 near:true（节流），> 1.60 离开时上报 near:false
  if (props.enableSatelliteDive) {
    if (distance <= 1.56) {
      const now = performance.now()
      const first = !diveNearActive
      if (first) diveNearActive = true
      if (first || now - diveNearEmitAt >= 220) {
        const center = getCenterLatLon()
        if (center) {
          diveNearEmitAt = now
          emit('zoom-near', { near: true, lat: center.lat, lon: center.lon })
        }
      }
    } else if (distance > 1.6 && diveNearActive) {
      diveNearActive = false
      const center = getCenterLatLon()
      if (center) emit('zoom-near', { near: false, lat: center.lat, lon: center.lon })
    }
  }
}

/** 相机正对地表点的经纬度：latLonToVector 的严格数学逆变换 */
function getCenterLatLon(): { lat: number; lon: number } | null {
  const runtime = rt
  if (!runtime) return null
  const local = runtime.camera.position
    .clone()
    .normalize()
    .applyMatrix4(runtime.spinGroup.matrixWorld.clone().invert())
    .normalize()
  const lat = Math.asin(clamp(local.y, -1, 1)) / DEG
  const lon = ((((Math.atan2(local.z, -local.x) / DEG - 180) % 360) + 540) % 360) - 180
  return { lat, lon }
}

function resetView(): void {
  const delta = view.homeTheta - view.tTheta
  view.tTheta += Math.atan2(Math.sin(delta), Math.cos(delta))
  view.tPhi = view.homePhi
  view.tZoom = 1
}

/**
 * 平滑把相机转到指定经纬度（地球当前姿态下该点正对相机）。
 * 供实验室在点击城市 / 复位视角时调用。
 */
function focusLatLon(lat: number, lon: number): void {
  const runtime = rt
  if (!runtime) return
  const world = llVec(lat, lon, 1).applyMatrix4(runtime.spinGroup.matrixWorld)
  const targetTheta = Math.atan2(world.x, world.z)
  const delta = targetTheta - view.tTheta
  view.tTheta += Math.atan2(Math.sin(delta), Math.cos(delta))
  view.tPhi = clamp(Math.acos(clamp(world.y, -1, 1)), 0.06, Math.PI - 0.06)
}

/** 从俯视卫星近景返回：拉回安全轨道（可选重新正对刚浏览的经纬度），并防止立即误触再次俯冲 */
function pullBackFromDive(lat?: number, lon?: number): void {
  if (
    typeof lat === 'number' &&
    typeof lon === 'number' &&
    Number.isFinite(lat) &&
    Number.isFinite(lon)
  ) {
    focusLatLon(lat, lon)
  }
  view.tZoom = Math.min(1, 1.85 / view.fit)
  diveWheelAccum = 0
}

/* ================= 星空闪烁开关 ================= */

/**
 * 星空微闪烁：prefers-reduced-motion 下把幅度设为 0，星空完全静止。
 * 监听随运行时一起清理，不在组件卸载后残留。
 */
function setupTwinkle(runtime: GlobeRuntime): void {
  const mq = window.matchMedia('(prefers-reduced-motion: reduce)')
  const apply = (): void => {
    starTwinkle.value = mq.matches ? 0 : STAR_TWINKLE
  }
  mq.addEventListener('change', apply)
  runtime.cleanups.push(() => {
    mq.removeEventListener('change', apply)
    starTwinkle.value = STAR_TWINKLE
  })
  apply()
}

/* ================= hero 鼠标视差 ================= */

/** 视差插值状态：target 来自指针，x / y 是平滑后的当前值（-1..1） */
const parallax = { targetX: 0, targetY: 0, x: 0, y: 0 }
/** 复用向量：相机右 / 上方向（每帧从 camera.matrixWorld 的列向量刷新，不重复 new） */
const _camRight = new THREE.Vector3()
const _camUp = new THREE.Vector3()
/** 当前是否允许视差（hero + 非窄屏 + 未开启减少动效） */
let parallaxEnabled = false
/** 是否为精细指针（鼠标 / 触控笔）；触屏走自主漂移 */
let hasFinePointer = true

/**
 * hero 模式下监听指针与媒体查询。
 * - 鼠标移动：记录归一化偏移，交给 updateParallax 平滑处理
 * - 拖拽地球时：把偏移归零，避免和旋转手感打架
 * - prefers-reduced-motion 或窄屏：完全关闭位移
 */
function setupParallax(runtime: GlobeRuntime): void {
  const mqReduced = window.matchMedia('(prefers-reduced-motion: reduce)')
  const mqFine = window.matchMedia('(pointer: fine)')

  const refresh = (): void => {
    hasFinePointer = mqFine.matches
    heroReducedMotion = mqReduced.matches
    parallaxEnabled = runtime.hero && !mqReduced.matches && runtime.viewW >= HERO_NARROW_WIDTH
    if (!parallaxEnabled) {
      parallax.targetX = 0
      parallax.targetY = 0
    }
  }

  const onPointerMove = (event: PointerEvent): void => {
    if (!parallaxEnabled || !hasFinePointer) return
    if (drag) {
      parallax.targetX = 0
      parallax.targetY = 0
      return
    }
    parallax.targetX = (event.clientX / Math.max(1, window.innerWidth)) * 2 - 1
    parallax.targetY = (event.clientY / Math.max(1, window.innerHeight)) * 2 - 1
  }

  window.addEventListener('pointermove', onPointerMove, { passive: true })
  mqReduced.addEventListener('change', refresh)
  mqFine.addEventListener('change', refresh)

  runtime.cleanups.push(
    () => window.removeEventListener('pointermove', onPointerMove),
    () => mqReduced.removeEventListener('change', refresh),
    () => mqFine.removeEventListener('change', refresh),
    () => {
      parallax.x = 0
      parallax.y = 0
      parallax.targetX = 0
      parallax.targetY = 0
      parallaxEnabled = false
    },
  )
  runtime.refreshParallax = refresh
  refresh()
}

/**
 * 每帧：把归一化偏移 lerp 平滑后反向施加到三层星空与地球。
 * 位移沿相机当前的右 / 上方向（camera.matrixWorld 的第 0 / 1 列）换算：
 *   世界位移 = 屏幕像素 × 该层到相机的距离 / 焦距
 * 这样任意机位角度下左右都是屏幕水平、上下都是屏幕垂直，
 * 不会再因为初始机位在 -Z 侧看原点而把水平位移变成深度方向；
 * 同时半径越小的“近层”在同一世界位移下屏幕移动越大，天然形成纵深感。
 */
function updateParallax(runtime: GlobeRuntime, dt: number, now: number): void {
  // 触屏 / 粗指针（宽屏平板）没有鼠标输入：改用极缓慢的自主漂移
  if (parallaxEnabled && !hasFinePointer) {
    const t = now / 1000
    parallax.targetX = Math.sin(t * 0.11) * 0.6
    parallax.targetY = Math.sin(t * 0.083 + 1.2) * 0.45
  }

  const k = 1 - Math.exp(-dt * PARALLAX_LERP)
  parallax.x += (parallax.targetX - parallax.x) * k
  parallax.y += (parallax.targetY - parallax.y) * k
  if (Math.abs(parallax.x) < 0.0005) parallax.x = 0
  if (Math.abs(parallax.y) < 0.0005) parallax.y = 0

  // 先刷新相机世界矩阵，再取右 / 上向量：只用复用向量，不每帧 new
  runtime.camera.updateMatrixWorld()
  _camRight.setFromMatrixColumn(runtime.camera.matrixWorld, 0)
  _camUp.setFromMatrixColumn(runtime.camera.matrixWorld, 1)

  const focal = runtime.viewH / 2 / Math.tan((runtime.camera.fov * DEG) / 2)
  // 反向视差：指针向右 → 场景沿相机右向量反向（向左）；指针向下 → 场景沿相机上向量（向上）
  for (const layer of runtime.starLayers) {
    const worldPerPx = layer.radius / focal
    const dx = parallax.x * layer.parallaxPx * worldPerPx
    const dy = parallax.y * layer.parallaxPx * worldPerPx
    layer.points.position.copy(_camRight).multiplyScalar(-dx).addScaledVector(_camUp, dy)
  }

  const earthWorldPerPx = runtime.camera.position.length() / focal
  const ex = parallax.x * HERO_EARTH_PARALLAX_PX * earthWorldPerPx
  const ey = parallax.y * HERO_EARTH_PARALLAX_PX * earthWorldPerPx
  runtime.tiltGroup.position.copy(_camRight).multiplyScalar(-ex).addScaledVector(_camUp, ey)
}

/* ================= 太阳与图层 ================= */

/**
 * 云层太阳方向同步（零对象分配）：
 * 云层网格在自己的本地坐标里额外绕 Y 转了 angle，所以它看到的太阳方向要把 sunDir
 * 反向转回云层本地坐标，云层亮暗分界线才会与地表晨昏线严格对齐（长时间停留也不漂移）。
 */
function syncCloudSun(runtime: GlobeRuntime): void {
  const cloud = runtime.cloudMesh
  if (!cloud) return
  const angle = cloud.rotation.y
  const cos = Math.cos(angle)
  const sin = Math.sin(angle)
  const dir = runtime.sunDir
  runtime.cloudSunDir.set(dir.x * cos - dir.z * sin, dir.y, dir.x * sin + dir.z * cos)
}

/**
 * 同步太阳方向与地球自转角。
 *
 * 非 hero 模式：着色器的 uSun 用 latLonToVector(δ, subsolarLon)（地球本体坐标），
 * 同时 spinGroup 绕倾斜地轴转过 (120 - subsolarLon)°。两者合起来的效果是
 * 太阳光照与晨昏线在空间中静止，大洲与城市真实穿行晨线 → 正午 → 昏线 → 黑夜。
 *
 * hero 模式：太阳初始放在 HERO_SUN_INIT_LON，之后随 heroSpinDeg 一起后退，
 * 保证太阳在空间中静止；自转由 frame() 每帧驱动。
 */
function syncSun(): void {
  const runtime = rt
  if (!runtime) return
  const dec = currentDeclination()
  runtime.declination = dec
  const lon = runtime.hero ? HERO_SUN_INIT_LON - runtime.heroSpinDeg : currentSubsolarLon()
  const dir = latLonToVector(dec, lon, 1)
  runtime.sunDir.set(dir.x, dir.y, dir.z)
  runtime.sunMarkerPos.copy(runtime.sunDir)
  if (!runtime.hero) runtime.spinGroup.rotation.y = (SUBSOLAR_LON_DEG - lon) * DEG
  syncCloudSun(runtime)
  refreshMatrices()
}

/** 刷新地球本体的世界矩阵与逆矩阵（标签投影、纬度拾取都依赖它） */
function refreshMatrices(): void {
  const runtime = rt
  if (!runtime) return
  runtime.spinGroup.updateMatrixWorld(true)
  runtime.invWorld.copy(runtime.spinGroup.matrixWorld).invert()
}

/**
 * 动态地轴倾角：更新 tiltGroup 的 Z 轴倾斜、倾角弧几何体（旧的及时 dispose）、
 * 地轴顶标签位置与倾角数字标签（如 0° / 23.5° / 45°）。
 */
function applyTilt(): void {
  const runtime = rt
  if (!runtime) return
  const tilt = displayTiltDeg(props.obliquity)
  runtime.tiltDeg = tilt
  runtime.tiltGroup.rotation.z = -tilt * DEG
  runtime.tiltGroup.updateMatrixWorld(true)

  if (runtime.tiltArc) {
    const points: THREE.Vector3[] = []
    const step = Math.max(0.5, tilt / 60)
    for (let angle = 0; angle < tilt; angle += step) {
      points.push(new THREE.Vector3(Math.sin(angle * DEG) * 1.2, Math.cos(angle * DEG) * 1.2, 0))
    }
    if (tilt > 0) {
      points.push(new THREE.Vector3(Math.sin(tilt * DEG) * 1.2, Math.cos(tilt * DEG) * 1.2, 0))
    }
    runtime.tiltArc.geometry.dispose()
    runtime.tiltArc.geometry = new THREE.BufferGeometry().setFromPoints(points)
    runtime.tiltArc.visible = tilt > 0
  }

  if (runtime.axisTopTag) {
    runtime.axisTopTag.pos.set(0, 1.2, 0).applyQuaternion(runtime.tiltGroup.quaternion)
  }
  if (runtime.tiltTag) {
    // 倾角很小时数字标签挪到地轴线右侧，避免和“地轴”标签叠在一起
    if (tilt >= 5) {
      const mid = (tilt / 2) * DEG
      runtime.tiltTag.pos.set(Math.sin(mid) * 1.09, Math.cos(mid) * 1.09, 0)
    } else {
      runtime.tiltTag.pos.set(0.24, 1.0, 0)
    }
    const text = runtime.tiltTag.el.firstElementChild
    if (text) text.textContent = `${formatTilt(tilt)}°`
  }

  // 倾角变了，初始机位对应的“正对东亚”也要重新换算
  const home = llVec(30, 118, 1).applyQuaternion(runtime.tiltGroup.quaternion)
  view.homeTheta = Math.atan2(home.x, home.z)
  view.homePhi = Math.acos(clamp(home.y, -1, 1))

  refreshMatrices()
}

/** 观测纬线圈：随 observerLat 变化重建，旧几何体与材质及时释放 */
function applyObserverLat(): void {
  const runtime = rt
  if (!runtime) return
  if (runtime.observerRing) {
    runtime.spinGroup.remove(runtime.observerRing)
    runtime.observerRing.geometry.dispose()
    ;(runtime.observerRing.material as THREE.Material).dispose()
    runtime.observerRing = null
  }
  const lat = props.observerLat
  if (lat === null || lat === undefined || Number.isNaN(lat)) return
  runtime.observerRing = buildObserverRing(clamp(lat, -90, 90), runtime.sunDir)
  runtime.spinGroup.add(runtime.observerRing)
}

/**
 * 同步选中态：五城高亮常驻标记；国内城市在球面上显示临时聚焦观测点。
 * 外部受控（props.selectedCityId）优先于组件内部的点击选中。
 */
function applySelection(): void {
  const runtime = rt
  if (!runtime) return
  const activeId = props.selectedCityId ?? localSelectedCityId.value
  for (const marker of runtime.markers) {
    marker.el.classList.toggle('is-selected', marker.city.id === activeId)
  }
  // 邯郸 / 成都已作为常驻青色标点显示，不再叠加临时聚焦框
  const focusCity = activeId
    ? chinaCities.find((city) => city.id === activeId && !EXTRA_GLOBE_CITY_IDS.has(city.id))
    : undefined
  if (runtime.focusEl) {
    runtime.focusVisible = !!focusCity
    if (focusCity) {
      runtime.focusPos.copy(llVec(focusCity.lat, focusCity.lon, 1))
      const text = runtime.focusEl.lastElementChild
      if (text) text.textContent = focusCity.name
      runtime.focusLabelW = (text as HTMLElement | null)?.offsetWidth ?? 0
    }
  }
}

function applyLayers(): void {
  const runtime = rt
  if (!runtime) return
  if (runtime.cloudMesh) runtime.cloudMesh.visible = props.showClouds
  if (runtime.graticule) runtime.graticule.visible = props.showGraticule
  if (runtime.winds) runtime.winds.points.visible = props.showWinds
  if (runtime.pressureGroup) runtime.pressureGroup.visible = props.showPressureBelts
  for (const layer of runtime.currents) {
    const seasonOn = layer.season === 'all' || layer.season === props.monsoonSeason
    layer.group.visible = props.showCurrent && seasonOn
  }
}

/**
 * 重建 7 大气压带环带（几何体随 beltShiftDeg 变化，旧的及时 dispose），
 * 并同步气压带标签的纬度位置。
 */
function applyPressureBelts(): void {
  const runtime = rt
  if (!runtime) return
  if (runtime.pressureGroup) {
    runtime.spinGroup.remove(runtime.pressureGroup)
    disposeObject(runtime.pressureGroup)
    runtime.pressureGroup = null
  }
  const group = new THREE.Group()
  for (const belt of PRESSURE_BELTS) {
    const shift = belt.shifts ? props.beltShiftDeg : 0
    const lat = clamp(belt.lat + shift, -89, 89)
    group.add(buildBeltStrip(lat, belt.halfWidth, belt.type))
  }
  group.visible = props.showPressureBelts
  runtime.spinGroup.add(group)
  runtime.pressureGroup = group

  for (const item of runtime.pressureTags) {
    const shift = item.shifts ? props.beltShiftDeg : 0
    item.tag.pos.copy(llVec(clamp(item.lat + shift, -88, 88), item.labelLon, 1))
  }
}

/** 风带标签（global 模式下随气压带一起南北平移） */
function applyWindTags(): void {
  const runtime = rt
  if (!runtime) return
  for (const item of runtime.windTags) {
    item.tag.pos.copy(llVec(clamp(item.lat + props.beltShiftDeg, -88, 88), 150, 1))
  }
}

/* ================= 标签（DOM 叠加层） ================= */

function createMarkerEl(name: string, className: string): HTMLDivElement {
  const el = document.createElement('div')
  el.className = className
  const dot = document.createElement('i')
  const text = document.createElement('span')
  text.textContent = name
  el.append(dot, text)
  return el
}

function buildLabels(runtime: GlobeRuntime): void {
  // 实验室 3 关闭五城标记：不建 DOM、不参与拾取，画幅更清爽
  const globeCities = [
    ...coreCities,
    ...chinaCities.filter((city) => EXTRA_GLOBE_CITY_IDS.has(city.id)),
  ]
  runtime.markers = props.showCities
    ? globeCities.map((city) => {
        // 邯郸 / 成都：青色标点 + 文字摆左侧，与东北的「北京」、东南的「广州」错开
        const extraClass = EXTRA_GLOBE_CITY_IDS.has(city.id) ? ' mk--urban mk--left' : ''
        const el = createMarkerEl(city.name, `mk${extraClass}`)
        runtime.labelsHost.appendChild(el)
        return {
          city,
          el,
          pos: llVec(city.lat, city.lon, 1),
          sx: 0,
          sy: 0,
          vis: false,
          labelW: 0,
        }
      })
    : []

  const sunEl = createMarkerEl('太阳直射点', 'mk sun')
  runtime.labelsHost.appendChild(sunEl)
  runtime.sunMarkerEl = sunEl

  // 国内城市的临时聚焦观测点（默认隐藏，选中时才显示）
  const focusEl = createMarkerEl('', 'mk focus')
  focusEl.style.display = 'none'
  ;(focusEl as HTMLElement & { _on?: boolean })._on = false
  runtime.labelsHost.appendChild(focusEl)
  runtime.focusEl = focusEl

  const addTag = (
    cls: string,
    text: string,
    pos: THREE.Vector3,
    kind: LabelTag['kind'],
    world = false,
  ): LabelTag => {
    const el = document.createElement('div')
    el.className = `tag ${cls}`
    const span = document.createElement('span')
    span.textContent = text
    el.appendChild(span)
    runtime.labelsHost.appendChild(el)
    const tag: LabelTag = { el, pos, kind, world, w: 0, h: 0 }
    runtime.tags.push(tag)
    return tag
  }

  // 每条洋流一枚克制的名称标签（锚点优先 focus，保证交汇洋流天然错开）
  for (const current of currentCatalog) {
    const anchor = current.focus ?? midpointOfPath(current.path)
    const tag = addTag(
      current.kind === 'warm' ? 'current red' : 'current blue',
      current.name,
      llVec(anchor[0], anchor[1], 1),
      'current',
    )
    tag.currentId = current.id
    tag.tier = current.tier ?? 'primary'
  }

  // 信风标签只在 trades 模式出现；global 模式由气压带与剖面图承担命名，避免标签拥挤
  runtime.windTags = []
  const northTrade = addTag('cyan', '东北信风', llVec(22, 150, 1), 'winds')
  const southTrade = addTag('cyan', '东南信风', llVec(-22, 150, 1), 'winds')
  northTrade.windMode = 'trades'
  southTrade.windMode = 'trades'

  for (const lat of [0, 23.5, -23.5, 66.5, -66.5]) {
    const parallel = PARALLELS.find((item) => item.lat === lat)
    if (!parallel) continue
    for (const lon of [148, 265, 25]) {
      addTag(`lat ${parallel.cls}`, parallel.name.split(' · ')[0], llVec(lat, lon, 1), 'graticule')
    }
  }

  // 气压带标签（纬度在 applyPressureBelts 中随偏移更新）
  runtime.pressureTags = []
  for (const belt of PRESSURE_BELTS) {
    const labelLon = belt.labelLon ?? PRESSURE_LABEL_LON
    const tag = addTag(
      belt.type === 'low' ? 'belt-low' : 'belt-high',
      belt.name,
      llVec(belt.lat, labelLon, 1),
      'pressure',
    )
    runtime.pressureTags.push({ lat: belt.lat, shifts: belt.shifts, labelLon, tag })
  }

  // 地轴与倾角（世界坐标，不随地球自转）
  const axisTop = new THREE.Vector3(0, 1.2, 0).applyQuaternion(runtime.tiltGroup.quaternion)
  runtime.axisTopTag = addTag('axis', '地轴', axisTop, 'axis', true)
  const mid = (runtime.tiltDeg / 2) * DEG
  runtime.tiltTag = addTag(
    'axis',
    `${formatTilt(runtime.tiltDeg)}°`,
    new THREE.Vector3(Math.sin(mid) * 1.09, Math.cos(mid) * 1.09, 0),
    'axis',
    true,
  )

  for (const marker of runtime.markers) {
    marker.labelW = (marker.el.lastElementChild as HTMLElement | null)?.offsetWidth ?? 0
  }
  const sunText = runtime.sunMarkerEl.lastElementChild as HTMLElement | null
  runtime.sunLabelW = sunText?.offsetWidth ?? 0
  runtime.sunLabelH = sunText?.offsetHeight ?? 0

  // 量一次标签文字尺寸，供气压带标签做屏幕避让（字体为系统字体，挂载后即可读）
  for (const tag of runtime.tags) {
    const span = tag.el.firstElementChild as HTMLElement | null
    tag.w = span?.offsetWidth ?? 0
    tag.h = span?.offsetHeight ?? 0
  }
}

/** 洋流标签的兜底锚点：路径中点 [纬度, 经度] */
function midpointOfPath(path: number[][]): [number, number] {
  const point = path[Math.floor(path.length / 2)] ?? path[0] ?? [0, 0]
  return [point[1], point[0]]
}

const projected = { x: 0, y: 0, facing: 0 }

function project(local: THREE.Vector3, world: boolean): typeof projected {
  const runtime = rt
  if (!runtime) return projected
  const temp = _projectTemp
  if (world) temp.copy(local)
  else temp.copy(local).applyMatrix4(runtime.spinGroup.matrixWorld)
  const cam = runtime.camera.position
  const dx = cam.x - temp.x
  const dy = cam.y - temp.y
  const dz = cam.z - temp.z
  // 法线与视线夹角的余弦：> 0 表示朝向摄像机（可见面）
  projected.facing =
    (temp.x * dx + temp.y * dy + temp.z * dz) / (temp.length() * Math.sqrt(dx * dx + dy * dy + dz * dz))
  temp.project(runtime.camera)
  projected.x = (temp.x * 0.5 + 0.5) * runtime.viewW
  projected.y = (-temp.y * 0.5 + 0.5) * runtime.viewH
  return projected
}

const _projectTemp = new THREE.Vector3()

function placeLabel(el: HTMLElement, x: number, y: number, opacity: number): void {
  const flag = (el as HTMLElement & { _on?: boolean })._on
  if (opacity <= 0.01) {
    if (flag !== false) {
      el.style.display = 'none'
      ;(el as HTMLElement & { _on?: boolean })._on = false
    }
    return
  }
  if (flag !== true) {
    el.style.display = ''
    ;(el as HTMLElement & { _on?: boolean })._on = true
  }
  el.style.transform = `translate3d(${x.toFixed(1)}px,${y.toFixed(1)}px,0)`
  el.style.opacity = opacity.toFixed(2)
}

/* ---------- 直射点标签与城市标签的 2D 屏幕避让 ---------- */

/** 屏幕矩形（左、上、右、下） */
interface ScreenRect {
  l: number
  t: number
  r: number
  b: number
}

/** 直射点标签的三种摆法：0 下方（默认）/ 1 上方 / 2 右下方，与 CSS 里的 is-up、is-right 对应 */
const SUN_PLACEMENT_CLASSES = ['', 'is-up', 'is-right'] as const

/** 直射点标签在给定摆法下占据的屏幕矩形（与 .mk.sun span 的 CSS 位置一致） */
function sunLabelRect(placement: number, x: number, y: number, w: number, h: number): ScreenRect {
  if (placement === 1) return { l: x - w / 2, t: y - 16 - h, r: x + w / 2, b: y - 16 }
  if (placement === 2) return { l: x + 16, t: y + 8, r: x + 16 + w, b: y + 8 + h }
  return { l: x - w / 2, t: y + 13, r: x + w / 2, b: y + 13 + h }
}

function overlapArea(a: ScreenRect, b: ScreenRect): number {
  const w = Math.min(a.r, b.r) - Math.max(a.l, b.l)
  const h = Math.min(a.b, b.b) - Math.max(a.t, b.t)
  return w > 0 && h > 0 ? w * h : 0
}

/** 以 (x, y) 为中心的标签矩形 */
function rectAt(x: number, y: number, w: number, h: number): ScreenRect {
  return { l: x - w / 2, t: y - h / 2, r: x + w / 2, b: y + h / 2 }
}

/** 两个标签矩形是否实质重叠（留 2px 容差，避免贴边也算碰撞） */
function rectsOverlap(a: ScreenRect, b: ScreenRect): boolean {
  return (
    Math.min(a.r, b.r) - Math.max(a.l, b.l) > 2 && Math.min(a.b, b.b) - Math.max(a.t, b.t) > 2
  )
}

/**
 * 选一种不与可见城市标记 / 标签重叠的摆法：
 * 先按 下方 → 上方 → 右下方 的顺序找第一个零重叠的；都不为零时取重叠面积最小的，
 * 并在差距很小时保持当前摆法，避免标签来回跳动。
 */
function pickSunPlacement(
  x: number,
  y: number,
  w: number,
  h: number,
  rects: ScreenRect[],
  current: number,
): number {
  const scores = SUN_PLACEMENT_CLASSES.map((_, index) => {
    const rect = sunLabelRect(index, x, y, w, h)
    let total = 0
    for (const other of rects) total += overlapArea(rect, other)
    return total
  })
  const free = scores.indexOf(0)
  if (free >= 0) return free
  let best = 0
  for (let i = 1; i < scores.length; i++) {
    if (scores[i] < scores[best]) best = i
  }
  if (scores[current] <= scores[best] * 1.15 + 1) return current
  return best
}

function updateLabels(): void {
  const runtime = rt
  if (!runtime) return

  const blockers: ScreenRect[] = []

  for (const marker of runtime.markers) {
    const p = project(marker.pos, false)
    marker.sx = p.x
    marker.sy = p.y
    marker.vis = p.facing > 0.02
    const opacity = smooth(0.02, 0.16, p.facing)
    placeLabel(marker.el, p.x, p.y, opacity)
    if (opacity > 0.01) {
      blockers.push({ l: p.x - 9, t: p.y - 9, r: p.x + 9, b: p.y + 9 })
      if (marker.el.classList.contains('mk--left')) {
        // 文字在圆点左侧（邯郸 / 成都）：避开太阳直射点标签误撞
        blockers.push({ l: p.x - 13 - marker.labelW, t: p.y - 12, r: p.x - 13, b: p.y + 12 })
      } else {
        blockers.push({ l: p.x + 10, t: p.y - 12, r: p.x + 15 + marker.labelW, b: p.y + 12 })
      }
    }
  }

  if (runtime.focusEl && runtime.focusVisible) {
    const p = project(runtime.focusPos, false)
    const opacity = smooth(0.02, 0.16, p.facing)
    placeLabel(runtime.focusEl, p.x, p.y, opacity)
    if (opacity > 0.01) {
      blockers.push({ l: p.x - 12, t: p.y - 12, r: p.x + 12, b: p.y + 12 })
      blockers.push({ l: p.x + 12, t: p.y - 12, r: p.x + 17 + runtime.focusLabelW, b: p.y + 12 })
    }
  } else if (runtime.focusEl) {
    placeLabel(runtime.focusEl, 0, 0, 0)
  }

  const sun = project(runtime.sunMarkerPos, false)
  const sunOpacity = props.showSubsolarMarker ? smooth(0.02, 0.16, sun.facing) : 0
  if (sunOpacity > 0.01) {
    if (runtime.sunLabelW === 0) {
      const text = runtime.sunMarkerEl.lastElementChild as HTMLElement | null
      runtime.sunLabelW = text?.offsetWidth ?? 0
      runtime.sunLabelH = text?.offsetHeight ?? 0
    }
    const placement = pickSunPlacement(
      sun.x,
      sun.y,
      runtime.sunLabelW,
      runtime.sunLabelH,
      blockers,
      runtime.sunPlacement,
    )
    if (placement !== runtime.sunPlacement) {
      runtime.sunPlacement = placement
      runtime.sunMarkerEl.classList.toggle('is-up', placement === 1)
      runtime.sunMarkerEl.classList.toggle('is-right', placement === 2)
    }
  }
  placeLabel(runtime.sunMarkerEl, sun.x, sun.y, sunOpacity)

  const layerVisible: Record<LabelTag['kind'], boolean> = {
    graticule: props.showGraticule,
    winds: props.showWinds,
    current: props.showCurrent,
    pressure: props.showPressureBelts,
    axis: true,
  }

  // 第一遍：洋流 / 风带 / 经纬网 / 地轴标签正常摆放，并收集洋流标签的屏幕矩形
  const activeCurrentId = props.selectedCurrentId ?? localSelectedCurrentId.value
  const hoverCurrentLayer =
    runtime.hover.kind === 'current' ? runtime.currents[runtime.hover.index] : undefined
  const currentRects: ScreenRect[] = []
  for (const tag of runtime.tags) {
    if (tag.kind === 'pressure') continue
    const windModeOn = tag.windMode === undefined || tag.windMode === props.windMode
    if (!layerVisible[tag.kind] || !windModeOn) {
      placeLabel(tag.el, 0, 0, 0)
      continue
    }
    const p = project(tag.pos, tag.world)
    let opacity: number
    if (tag.kind === 'graticule') {
      opacity = smooth(0.22, 0.45, p.facing)
    } else if (tag.kind === 'current') {
      // 重点主干正面清晰显示；辅助洋流标签默认隐藏，仅悬停 / 选中该条时显示
      const active =
        tag.currentId === activeCurrentId || tag.currentId === hoverCurrentLayer?.id
      opacity = tag.tier === 'secondary' && !active ? 0 : smooth(0.24, 0.44, p.facing)
    } else {
      opacity = smooth(0.03, 0.18, p.facing)
    }
    placeLabel(tag.el, p.x, p.y, opacity)
    if (tag.kind === 'current' && opacity > 0.15) {
      currentRects.push(rectAt(p.x, p.y, tag.w || 80, tag.h || 18))
    }
  }

  // 第二遍：气压带标签做屏幕避让（遇到洋流标签或相邻气压带标签时上下错位，避免叠字）
  const placedPressure: ScreenRect[] = []
  for (const tag of runtime.tags) {
    if (tag.kind !== 'pressure') continue
    if (!layerVisible.pressure) {
      placeLabel(tag.el, 0, 0, 0)
      continue
    }
    const p = project(tag.pos, tag.world)
    const opacity = smooth(0.03, 0.18, p.facing)
    if (opacity <= 0.01) {
      placeLabel(tag.el, 0, 0, 0)
      continue
    }
    const w = tag.w || 78
    const h = tag.h || 20
    const step = h + 6
    let y = p.y
    let chosen = false
    for (const dy of [0, -step, step, -step * 2, step * 2]) {
      const rect = rectAt(p.x, p.y + dy, w, h)
      const hits =
        currentRects.some((other) => rectsOverlap(rect, other)) ||
        placedPressure.some((other) => rectsOverlap(rect, other))
      if (!hits) {
        y = p.y + dy
        placedPressure.push(rect)
        chosen = true
        break
      }
    }
    if (!chosen) placedPressure.push(rectAt(p.x, p.y, w, h))
    placeLabel(tag.el, p.x, y, opacity)
  }

  if (props.showCurrent) {
    for (const layer of runtime.currents) {
      if (!layer.group.visible) continue
      for (const sample of layer.screen) {
        const p = project(sample.p, false)
        sample.x = p.x
        sample.y = p.y
        sample.vis = p.facing > 0.02
      }
    }
  }
}

/* ================= 拾取与交互 ================= */

type Hit =
  | { kind: 'city'; index: number }
  | { kind: 'current'; index: number }
  | { kind: 'lat'; name: string }
  | null

function pickAt(x: number, y: number): Hit {
  const runtime = rt
  if (!runtime) return null

  let bestIndex = -1
  let bestDistance = 1e9
  runtime.markers.forEach((marker, index) => {
    if (!marker.vis) return
    const dx = x - marker.sx
    const dy = y - marker.sy
    let distance = Math.hypot(dx, dy)
    // 标签文字区域也算可点（mk--left 的文字在圆点左侧）
    if (marker.el.classList.contains('mk--left')) {
      if (-dx > 6 && -dx < 13 + marker.labelW && Math.abs(dy) <= 12) {
        distance = Math.min(distance, 8)
      }
    } else if (dx > 6 && dx < 13 + marker.labelW && Math.abs(dy) <= 12) {
      distance = Math.min(distance, 8)
    }
    if (distance < bestDistance) {
      bestDistance = distance
      bestIndex = index
    }
  })
  if (bestIndex >= 0 && bestDistance < 18) return { kind: 'city', index: bestIndex }

  if (props.showCurrent) {
    let bestLayer = -1
    let nearest = 1e9
    runtime.currents.forEach((layer, index) => {
      if (!layer.group.visible) return
      for (const sample of layer.screen) {
        if (!sample.vis) continue
        const distance = Math.hypot(x - sample.x, y - sample.y)
        if (distance < nearest) {
          nearest = distance
          bestLayer = index
        }
      }
    })
    if (bestLayer >= 0 && nearest < 14) return { kind: 'current', index: bestLayer }
  }

  if (props.showGraticule) {
    runtime.ndc.set((x / runtime.viewW) * 2 - 1, -(y / runtime.viewH) * 2 + 1)
    runtime.raycaster.setFromCamera(runtime.ndc, runtime.camera)
    const origin = runtime.raycaster.ray.origin
    const dir = runtime.raycaster.ray.direction
    const b = origin.dot(dir)
    const c2 = origin.lengthSq() - 1
    const disc = b * b - c2
    if (disc >= 0) {
      const t = -b - Math.sqrt(disc)
      if (t > 0) {
        const hit = _hitTemp.copy(dir).multiplyScalar(t).add(origin).applyMatrix4(runtime.invWorld)
        const lat = Math.asin(clamp(hit.y, -1, 1)) / DEG
        const parallel = PARALLELS.find((item) => Math.abs(lat - item.lat) < 1.4)
        if (parallel) return { kind: 'lat', name: parallel.name }
      }
    }
  }
  return null
}

const _hitTemp = new THREE.Vector3()

function showTip(text: string, x: number, y: number): void {
  const tip = tipRef.value
  if (!tip) return
  if (tip.textContent !== text) tip.textContent = text
  tip.style.transform = `translate3d(${x + 14}px,${y + 16}px,0)`
  tip.classList.add('is-on')
}

function hideTip(): void {
  tipRef.value?.classList.remove('is-on')
}

function applyHover(hit: Hit): void {
  const runtime = rt
  if (!runtime) return
  const cityIndex = hit && hit.kind === 'city' ? hit.index : -1
  runtime.markers.forEach((marker, index) => {
    marker.el.classList.toggle('is-hover', index === cityIndex)
  })
  runtime.hover = {
    kind: hit ? (hit.kind === 'city' ? 'city' : hit.kind === 'current' ? 'current' : null) : null,
    // 城市与洋流都记下各自的命中下标；纬度提示没有下标
    index: hit && hit.kind !== 'lat' ? hit.index : -1,
  }
  runtime.canvas.classList.toggle('is-pointing', !!hit && hit.kind !== 'lat')
  applyCurrentHighlight()
}

function applyCurrentHighlight(): void {
  const runtime = rt
  if (!runtime) return
  const activeId = props.selectedCurrentId ?? localSelectedCurrentId.value
  const hoverLayer =
    runtime.hover.kind === 'current' ? runtime.currents[runtime.hover.index] : undefined
  runtime.currents.forEach((layer, index) => {
    const on =
      layer.id === activeId ||
      (runtime.hover.kind === 'current' && runtime.hover.index === index && props.showCurrent)
    const coreMaterial = layer.core.material as THREE.MeshBasicMaterial
    const glowMaterial = layer.glow.material as THREE.MeshBasicMaterial
    const style = CURRENT_STYLES[layer.kind]
    if (layer.tier === 'primary') {
      coreMaterial.color.set(on ? style.hover : style.core)
      coreMaterial.opacity = 1
      glowMaterial.opacity = on ? 0.62 : 0.24
    } else {
      coreMaterial.color.set(on ? style.hover : style.subdued)
      coreMaterial.opacity = on ? 1 : 0.78
      glowMaterial.opacity = on ? 0.52 : 0.08
    }
  })
  // 选中 / 悬停的洋流名称标签同步提亮
  for (const tag of runtime.tags) {
    if (!tag.currentId) continue
    const on = tag.currentId === activeId || tag.currentId === hoverLayer?.id
    tag.el.classList.toggle('is-active', on)
  }
}

function updateHover(x: number, y: number): void {
  const runtime = rt
  const hit = pickAt(x, y)
  applyHover(hit)
  if (!hit) {
    hideTip()
    return
  }
  if (hit.kind === 'city') {
    const city = runtime?.markers[hit.index]?.city
    if (city) showTip(`${city.name} · 点击查看昼长`, x, y)
  } else if (hit.kind === 'current') {
    const data = runtime?.currents[hit.index]?.data
    if (data) {
      showTip(`${data.name}（${data.kind === 'warm' ? '暖流' : '寒流'}）· 点击查看`, x, y)
    }
  } else {
    showTip(hit.name, x, y)
  }
}

function clearSelection(): void {
  localSelectedCityId.value = null
  localSelectedCurrentId.value = null
  applySelection()
  applyCurrentHighlight()
  emit('select-clear')
}

function selectCity(index: number): void {
  const runtime = rt
  if (!runtime) return
  const marker = runtime.markers[index]
  const city = marker.city
  localSelectedCityId.value = city.id
  localSelectedCurrentId.value = null
  applySelection()
  applyCurrentHighlight()

  const dec = runtime.declination
  const lon = currentSubsolarLon()
  emit('city-click', {
    city,
    dayLengthHours: dayLengthOf(city.lat, dec),
    isDaytime: isDaytimeAt(city.lat, city.lon, dec, lon),
    localTimeHours: localSolarTimeHours(city.lon, lon),
    declination: dec,
    noonAltitude: noonSolarAltitude(city.lat, dec),
  })
}

function selectCurrent(index: number): void {
  const layer = rt?.currents[index]
  if (!layer) return
  localSelectedCurrentId.value = layer.id
  localSelectedCityId.value = null
  applySelection()
  applyCurrentHighlight()
  emit('current-click', { current: layer.data })
}

/* ================= 事件绑定 ================= */

function bindEvents(runtime: GlobeRuntime): void {
  const canvas = runtime.canvas

  // 事件坐标是视口坐标，拾取用的是相对宿主元素左上角的坐标（宿主不一定在视口原点）
  const toLocal = (event: PointerEvent): { x: number; y: number } => {
    const rect = runtime.host.getBoundingClientRect()
    return { x: event.clientX - rect.left, y: event.clientY - rect.top }
  }

  const onPointerDown = (event: PointerEvent): void => {
    if (event.button !== 0) return
    drag = {
      id: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      sx: event.clientX,
      sy: event.clientY,
      moved: false,
    }
    try {
      canvas.setPointerCapture(event.pointerId)
    } catch {
      /* 某些浏览器在合成事件下会抛错，忽略即可 */
    }
    canvas.classList.add('is-dragging')
    hideTip()
  }

  const onPointerMove = (event: PointerEvent): void => {
    const current = drag
    if (current && event.pointerId === current.id) {
      if (!current.moved && Math.hypot(event.clientX - current.sx, event.clientY - current.sy) > 4) {
        current.moved = true
        hasDragged.value = true
        emit('drag-start')
      }
      if (current.moved) {
        const wpp =
          (2 * runtime.camera.position.length() * Math.tan((runtime.camera.fov * DEG) / 2)) /
          runtime.viewH
        view.tTheta -= (event.clientX - current.x) * wpp
        view.tPhi = clamp(view.tPhi - (event.clientY - current.y) * wpp, 0.06, Math.PI - 0.06)
      }
      current.x = event.clientX
      current.y = event.clientY
      applyHover(null)
      hideTip()
    } else {
      const point = toLocal(event)
      updateHover(point.x, point.y)
    }
  }

  const endDrag = (event: PointerEvent): void => {
    const current = drag
    if (!current || event.pointerId !== current.id) return
    drag = null
    heroResumeAt = performance.now() + HERO_RESUME_DELAY_MS
    canvas.classList.remove('is-dragging')
    const point = toLocal(event)
    if (!current.moved && event.type === 'pointerup') {
      const hit = pickAt(point.x, point.y)
      if (hit && hit.kind === 'city') selectCity(hit.index)
      else if (hit && hit.kind === 'current') selectCurrent(hit.index)
      else clearSelection()
    }
    updateHover(point.x, point.y)
  }

  const onPointerLeave = (): void => {
    if (!drag) {
      applyHover(null)
      hideTip()
    }
  }

  const onWheel = (event: WheelEvent): void => {
    if (runtime.hero) return // 首页不缩放：滚轮只会破坏构图，仅保留拖动旋转
    event.preventDefault()
    heroResumeAt = performance.now() + HERO_RESUME_DELAY_MS
    const delta = event.deltaMode === 1 ? event.deltaY * 32 : event.deltaY
    view.tZoom = clamp(view.tZoom * Math.exp(delta * 0.0012), 1.35 / view.fit, 2.6)

    // 贴近最小距离后继续向内滚轮：累计到阈值触发俯视卫星近景；向外滚轮或离开地表清零
    if (props.enableSatelliteDive) {
      const atMin = view.fit * view.tZoom <= 1.38
      if (delta > 0 || !atMin) {
        diveWheelAccum = 0
      } else if (delta < 0) {
        diveWheelAccum += Math.abs(delta)
        if (diveWheelAccum >= 180) {
          diveWheelAccum = 0
          const center = getCenterLatLon()
          if (center) emit('satellite-dive', { lat: center.lat, lon: center.lon })
        }
      }
    }
  }

  canvas.addEventListener('pointerdown', onPointerDown)
  canvas.addEventListener('pointermove', onPointerMove)
  canvas.addEventListener('pointerup', endDrag)
  canvas.addEventListener('pointercancel', endDrag)
  canvas.addEventListener('pointerleave', onPointerLeave)
  canvas.addEventListener('wheel', onWheel, { passive: false })

  runtime.cleanups.push(
    () => canvas.removeEventListener('pointerdown', onPointerDown),
    () => canvas.removeEventListener('pointermove', onPointerMove),
    () => canvas.removeEventListener('pointerup', endDrag),
    () => canvas.removeEventListener('pointercancel', endDrag),
    () => canvas.removeEventListener('pointerleave', onPointerLeave),
    () => canvas.removeEventListener('wheel', onWheel),
  )
}

/* ================= 渲染循环 ================= */

function frame(now: number): void {
  const runtime = rt
  if (!runtime || runtime.disposed) return
  // 上限防止切回标签页后 dt 跳变
  const dt = Math.min(0.25, (now - runtime.lastTime) / 1000)
  runtime.lastTime = now

  updateCamera(dt)
  starTime.value = now / 1000
  if (runtime.hero) {
    updateParallax(runtime, dt, now)
    // 自转：拖动时停，松手 3 秒后缓入恢复；开启减少动效时保持静态构图
    const since = now - heroResumeAt
    if (!drag && since > 0 && !heroReducedMotion) {
      const ramp = clamp(since / HERO_RAMP_MS, 0, 1)
      runtime.heroSpinDeg = (runtime.heroSpinDeg + (dt * 360 * ramp) / HERO_SPIN_PERIOD_S) % 360
      runtime.spinGroup.rotation.y = runtime.heroSpinDeg * DEG
      // 太阳在空间中静止：地球自转多少，太阳在地球本体坐标里就后退多少（原地复用 sunDir）
      const dir = latLonToVector(runtime.declination, HERO_SUN_INIT_LON - runtime.heroSpinDeg, 1)
      runtime.sunDir.set(dir.x, dir.y, dir.z)
      runtime.sunMarkerPos.copy(runtime.sunDir)
    }
  }
  if (runtime.cloudMesh && props.showClouds) {
    runtime.cloudMesh.rotation.y += dt * 0.012
    syncCloudSun(runtime)
  }
  if (runtime.winds && props.showWinds) updateWindsLayer(runtime.winds, now / 1000, props.beltShiftDeg)
  if (props.showCurrent) {
    for (const layer of runtime.currents) {
      if (layer.group.visible) updateCurrentLayer(layer, now / 1000)
    }
  }

  if (runtime.nightTarget !== runtime.uNight.value) {
    runtime.uNight.value += (runtime.nightTarget - runtime.uNight.value) * (1 - Math.exp(-dt * 3))
    if (Math.abs(runtime.nightTarget - runtime.uNight.value) < 0.005) {
      runtime.uNight.value = runtime.nightTarget
    }
  }

  // 先渲染刷新相机矩阵（matrixWorldInverse），再投影标签，消除拖拽时标签滞后 1 帧
  runtime.renderer.render(runtime.scene, runtime.camera)
  if (!runtime.hero) updateLabels()
  rafId = requestAnimationFrame(frame)
}

/* ================= 资源释放 ================= */

function disposeMaterial(material: THREE.Material): void {
  const record = material as unknown as Record<string, unknown>
  const uniforms = record.uniforms as Record<string, { value?: unknown }> | undefined
  if (uniforms) {
    for (const key of Object.keys(uniforms)) {
      const value = uniforms[key]?.value
      if (value instanceof THREE.Texture) value.dispose()
    }
  }
  for (const key of Object.keys(record)) {
    const value = record[key]
    if (value instanceof THREE.Texture) value.dispose()
  }
  material.dispose()
}

function disposeObject(root: THREE.Object3D): void {
  root.traverse((obj) => {
    const holder = obj as unknown as {
      geometry?: THREE.BufferGeometry
      material?: THREE.Material | THREE.Material[]
    }
    holder.geometry?.dispose()
    const material = holder.material
    if (Array.isArray(material)) material.forEach(disposeMaterial)
    else if (material) disposeMaterial(material)
  })
}

/**
 * 释放一个运行时持有的全部 GPU / DOM 资源（幂等）。
 * 仅在组件真正卸载时传 loseContext = true 强行释放 WebGL 上下文；
 * 重试 / 加载失败分支传 false，保留复用的 <canvas> 上下文以便再次初始化。
 */
function teardown(runtime: GlobeRuntime, loseContext = false): void {
  if (runtime.disposed) return
  runtime.disposed = true
  for (const cleanup of runtime.cleanups) cleanup()
  runtime.cleanups.length = 0
  runtime.resizeObserver?.disconnect()
  runtime.resizeObserver = null

  // 移除手工插入的 DOM 标签
  runtime.labelsHost.replaceChildren()

  disposeObject(runtime.scene)
  runtime.scene.clear()
  runtime.renderer.dispose()
  if (loseContext) runtime.renderer.forceContextLoss()
}

function disposeGlobe(loseContext = false): void {
  if (rafId) {
    cancelAnimationFrame(rafId)
    rafId = 0
  }
  drag = null
  const runtime = rt
  rt = null
  if (runtime) teardown(runtime, loseContext)
}

/* ================= 启动 ================= */

async function boot(): Promise<void> {
  disposeGlobe()
  alive = true
  warnings.value = []
  errorTitle.value = ''
  errorDetail.value = ''
  status.value = 'loading'
  loadingText.value = '正在初始化 3D 场景…'
  hasDragged.value = false

  const host = hostRef.value
  const canvas = canvasRef.value
  const labelsHost = labelsRef.value
  const tip = tipRef.value
  if (!host || !canvas || !labelsHost || !tip) return

  let renderer: THREE.WebGLRenderer
  try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' })
  } catch {
    status.value = 'error'
    errorTitle.value = 'WebGL 初始化失败'
    errorDetail.value = '当前浏览器或显卡不支持 WebGL，无法显示 3D 地球。'
    return
  }

  renderer.setClearColor(props.hero ? 0x000000 : 0x050914, 1)

  const scene = new THREE.Scene()
  // far 放宽到 1200：hero 模式最远一层星空球半径 420，需要留在视锥内
  const camera = new THREE.PerspectiveCamera(30, 1, 0.15, 1200)

  const runtime: GlobeRuntime = {
    host,
    canvas,
    labelsHost,
    tip,
    renderer,
    scene,
    camera,
    raycaster: new THREE.Raycaster(),
    ndc: new THREE.Vector2(),
    tiltGroup: new THREE.Group(),
    spinGroup: new THREE.Group(),
    earth: undefined as unknown as THREE.Mesh,
    earthMat: undefined as unknown as THREE.ShaderMaterial,
    sunDir: new THREE.Vector3(),
    cloudSunDir: new THREE.Vector3(),
    uNight: { value: 0 },
    cloudMesh: null,
    cloudMat: null,
    graticule: null,
    currents: [],
    winds: null,
    pressureGroup: null,
    pressureTags: [],
    windTags: [],
    observerRing: null,
    tiltArc: null,
    tiltDeg: displayTiltDeg(props.obliquity),
    markers: [],
    tags: [],
    axisTopTag: null,
    tiltTag: null,
    sunMarkerEl: undefined as unknown as HTMLDivElement,
    sunMarkerPos: new THREE.Vector3(),
    sunPlacement: 0,
    sunLabelW: 0,
    sunLabelH: 0,
    focusEl: null,
    focusPos: new THREE.Vector3(),
    focusVisible: false,
    focusLabelW: 0,
    invWorld: new THREE.Matrix4(),
    viewW: 0,
    viewH: 0,
    pixelRatio: 1,
    declination: currentDeclination(),
    nightTarget: 0,
    lastTime: performance.now(),
    hover: { kind: null, index: -1 },
    cleanups: [],
    resizeObserver: null,
    disposed: false,
    hero: props.hero,
    heroSpinDeg: 0,
    starLayers: [],
    refreshParallax: null,
  }
  rt = runtime

  resize()
  runtime.resizeObserver = new ResizeObserver(() => resize())
  runtime.resizeObserver.observe(host)

  // 星空：hero 用远 / 中 / 近三层 + 鼠标视差；实验室页面保持单层
  if (props.hero) {
    for (const spec of HERO_STAR_LAYERS) {
      const points = buildStarLayer(scene, runtime.pixelRatio, spec)
      runtime.starLayers.push({ points, radius: spec.radius, parallaxPx: spec.parallaxPx })
    }
    setupParallax(runtime)
  } else {
    buildStars(scene, runtime.pixelRatio, LAB_STAR_COUNT)
  }
  setupTwinkle(runtime)

  // 两层层级：tiltGroup 只负责绕 Z 轴倾斜（地轴倾角）→ spinGroup 承载地球本体与全部图层
  runtime.tiltGroup.rotation.z = -runtime.tiltDeg * DEG
  runtime.tiltGroup.add(runtime.spinGroup)
  scene.add(runtime.tiltGroup)
  refreshMatrices()

  // 初始机位：正对东亚（北纬 30°、东经 118°）
  const home = llVec(30, 118, 1).applyQuaternion(runtime.tiltGroup.quaternion)
  view.homeTheta = view.theta = view.tTheta = Math.atan2(home.x, home.z)
  view.homePhi = view.phi = view.tPhi = Math.acos(clamp(home.y, -1, 1))
  updateCamera(1)

  // 昼面贴图（必需）：全部源失败则报错，绝不绘制假大陆
  const loader = new THREE.TextureLoader()
  loader.setCrossOrigin('anonymous')
  let dayTexture: THREE.Texture
  try {
    dayTexture = await loadTextureWithFallback(
      loader,
      DAY_TEXTURE_SOURCES,
      '昼面贴图',
      (label, index, total) => {
        loadingText.value = `正在加载${label}（源 ${index}/${total}）…`
      },
    )
  } catch {
    if (!alive || rt !== runtime) {
      teardown(runtime, false)
      return
    }
    // 加载失败：释放已创建的 GL / 监听资源，但不强杀 canvas 上下文，保证「重试」可恢复
    teardown(runtime, false)
    rt = null
    status.value = 'error'
    errorTitle.value = '地球贴图加载失败'
    errorDetail.value = `已依次尝试以下 ${DAY_TEXTURE_SOURCES.length} 个贴图源均未成功，无法显示真实大陆轮廓。请检查网络后重试：\n${DAY_TEXTURE_SOURCES.join('\n')}`
    return
  }
  if (!alive || rt !== runtime) {
    // 组件在贴图加载期间已被卸载：释放已创建的 GL 资源与刚拿到的贴图
    dayTexture.dispose()
    teardown(runtime)
    return
  }

  const anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy())
  dayTexture.colorSpace = THREE.SRGBColorSpace
  dayTexture.anisotropy = anisotropy

  const blank = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1)
  blank.needsUpdate = true

  syncSun()
  const earthMat = new THREE.ShaderMaterial({
    uniforms: {
      dayMap: { value: dayTexture },
      nightMap: { value: blank },
      uNight: runtime.uNight,
      uSun: { value: runtime.sunDir },
    },
    vertexShader: EARTH_VERT,
    fragmentShader: EARTH_FRAG,
  })
  runtime.earthMat = earthMat
  runtime.earth = new THREE.Mesh(new THREE.SphereGeometry(1, 128, 64), earthMat)
  runtime.spinGroup.add(runtime.earth)

  // 大气层辉光
  const ATMO_RADIUS = 1.15
  const atmoMat = new THREE.ShaderMaterial({
    uniforms: {
      uSun: { value: runtime.sunDir },
      uK: { value: ATMO_RADIUS },
      uColor: { value: new THREE.Color(0x4d9dff) },
    },
    vertexShader: EARTH_VERT,
    fragmentShader: ATMO_FRAG,
    side: THREE.BackSide,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  })
  runtime.spinGroup.add(new THREE.Mesh(new THREE.SphereGeometry(ATMO_RADIUS, 96, 48), atmoMat))

  if (!props.hero) {
    // 地轴线（挂在 tiltGroup 上，不随地球自转）+ 铅垂参考线 + 倾角弧
    const axis = new THREE.Mesh(
      new THREE.CylinderGeometry(0.0034, 0.0034, 2.56, 8),
      new THREE.MeshBasicMaterial({ color: 0xbfe9ff, transparent: true, opacity: 0.8 }),
    )
    runtime.tiltGroup.add(axis)

    const refLine = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, 1.0, 0), new THREE.Vector3(0, 1.3, 0)]),
      new THREE.LineDashedMaterial({
        color: 0x9fc4ff,
        dashSize: 0.03,
        gapSize: 0.03,
        transparent: true,
        opacity: 0.55,
      }),
    )
    refLine.computeLineDistances()
    scene.add(refLine)

    const arcPoints: THREE.Vector3[] = []
    for (let angle = 0; angle <= runtime.tiltDeg; angle += 1) {
      arcPoints.push(new THREE.Vector3(Math.sin(angle * DEG) * 1.2, Math.cos(angle * DEG) * 1.2, 0))
    }
    runtime.tiltArc = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints(arcPoints),
      new THREE.LineBasicMaterial({ color: 0x9fc4ff, transparent: true, opacity: 0.7 }),
    )
    scene.add(runtime.tiltArc)

    // 经纬网 / 洋流 / 风带（都挂在 spinGroup 上，随地球自转）
    runtime.graticule = buildGraticule(runtime.spinGroup, props.showGraticule)
    // 全部已核准洋流：季风洋流预先建好夏季 / 冬季两套管线，切换季节只切 visible，
    // 既不产生运行时卡顿，也不会有旧几何体泄漏
    for (const current of currentCatalog) {
      if (current.winterPath && current.winterPath.length > 1) {
        runtime.currents.push(
          buildCurrentLayer(current, current.path, 'summer', runtime.spinGroup, false),
          buildCurrentLayer(current, current.winterPath, 'winter', runtime.spinGroup, false),
        )
      } else {
        runtime.currents.push(
          buildCurrentLayer(current, current.path, 'all', runtime.spinGroup, false),
        )
      }
    }
    runtime.winds = buildWindsLayer(runtime.spinGroup, props.showWinds, props.windMode)

    buildLabels(runtime)
    applyTilt()
    applyObserverLat()
    applySelection()
    applyPressureBelts()
    applyWindTags()
    updatePointScale(runtime)
  }
  bindEvents(runtime)
  applyLayers()
  applyCurrentHighlight()

  runtime.lastTime = performance.now()
  runtime.renderer.render(runtime.scene, runtime.camera)
  if (!runtime.hero) updateLabels()
  rafId = requestAnimationFrame(frame)
  status.value = 'ready'

  // 夜面灯光贴图（可选）：失败则保持暗色夜面
  loadTextureWithFallback(loader, NIGHT_TEXTURE_SOURCES, '夜面灯光贴图', () => {}).then(
    (texture) => {
      if (!alive || rt !== runtime) {
        texture.dispose()
        return
      }
      texture.colorSpace = THREE.SRGBColorSpace
      texture.anisotropy = anisotropy
      // 夜面贴图到位后，占位用的 1×1 暗色贴图没用了，及时释放
      const previous = earthMat.uniforms.nightMap.value as THREE.Texture
      earthMat.uniforms.nightMap.value = texture
      if (previous !== texture) previous.dispose()
      runtime.nightTarget = 1
    },
    () => {
      if (!alive || rt !== runtime) return
      warnings.value.push('夜面灯光贴图加载失败，已降级为暗色夜面，其余功能不受影响。')
    },
  )

  // 云层贴图（可选）：失败则跳过云层
  loadTextureWithFallback(loader, CLOUD_TEXTURE_SOURCES, '云层贴图', () => {}).then(
    (texture) => {
      if (!alive || rt !== runtime) {
        texture.dispose()
        return
      }
      texture.wrapS = THREE.RepeatWrapping
      texture.anisotropy = anisotropy
      const cloudMat = new THREE.ShaderMaterial({
        uniforms: { cloudMap: { value: texture }, uSun: { value: runtime.cloudSunDir } },
        vertexShader: EARTH_VERT,
        fragmentShader: CLOUD_FRAG,
        transparent: true,
        depthWrite: false,
      })
      const cloudMesh = new THREE.Mesh(new THREE.SphereGeometry(1.011, 96, 48), cloudMat)
      cloudMesh.visible = props.showClouds
      runtime.spinGroup.add(cloudMesh)
      runtime.cloudMesh = cloudMesh
      runtime.cloudMat = cloudMat
      syncCloudSun(runtime)
      applyLayers()
    },
    () => {
      if (!alive || rt !== runtime) return
      warnings.value.push('云层贴图加载失败，已跳过云层，其余功能不受影响。')
    },
  )
}

onMounted(() => {
  void boot()
})

onBeforeUnmount(() => {
  alive = false
  disposeGlobe(true)
})

watch(
  () => props.date,
  () => {
    syncSun()
  },
)

watch(
  () => props.subsolarLon,
  () => {
    syncSun()
  },
)

watch(
  () => props.obliquity,
  () => {
    syncSun()
    applyTilt()
  },
)

watch(
  () => props.observerLat,
  () => {
    applyObserverLat()
  },
)

watch(
  () => props.selectedCityId,
  () => {
    // 外部受控选中优先：组件内部的点击选中让位
    localSelectedCityId.value = null
    applySelection()
  },
)

watch(
  () => [props.showClouds, props.showGraticule, props.showWinds, props.showCurrent, props.showPressureBelts, props.monsoonSeason],
  () => {
    applyLayers()
    applyCurrentHighlight()
  },
)

watch(
  () => props.beltShiftDeg,
  () => {
    applyPressureBelts()
    applyWindTags()
  },
)

watch(
  () => props.windMode,
  () => {
    rebuildWindLayer()
  },
)

watch(
  () => props.selectedCurrentId,
  () => {
    // 外部受控选中优先：组件内部的点击选中让位
    localSelectedCurrentId.value = null
    applyCurrentHighlight()
  },
)

watch(
  () => [props.viewOffsetX, props.viewOffsetY, props.fitPaddingBottom],
  () => {
    resize()
  },
)

defineExpose({ resetView, focusLatLon, pullBackFromDive })
</script>

<template>
  <div ref="hostRef" class="globe" :class="{ 'is-hero': hero }">
    <canvas ref="canvasRef" class="globe__canvas" tabindex="-1"></canvas>
    <div ref="labelsRef" class="globe__labels"></div>
    <div ref="tipRef" class="globe__tip"></div>

    <div v-if="status !== 'ready'" class="globe__overlay" :class="{ 'is-error': status === 'error' }">
      <div class="globe__overlay-box">
        <template v-if="status === 'loading'">
          <div class="globe__spinner"></div>
          <p class="globe__overlay-text">{{ loadingText }}</p>
        </template>
        <template v-else>
          <p class="globe__overlay-title">{{ errorTitle }}</p>
          <pre class="globe__overlay-detail">{{ errorDetail }}</pre>
          <button class="globe__retry" type="button" @click="boot">重试</button>
        </template>
      </div>
    </div>

    <ul v-if="warnings.length" class="globe__warnings">
      <li v-for="warning in warnings" :key="warning">{{ warning }}</li>
    </ul>

    <!-- hero 模式的交互引导：拖动过地球后淡出 -->
    <p v-if="hero" class="globe__hint" :class="{ 'is-hidden': hasDragged }">
      <svg viewBox="0 0 14 14" aria-hidden="true">
        <path d="M1.5 7h11M4.2 4.4 1.5 7l2.7 2.6M9.8 4.4 12.5 7l-2.7 2.6" />
      </svg>
      <span>拖动旋转地球</span>
    </p>
  </div>
</template>

<style scoped>
.globe {
  position: relative;
  width: 100%;
  height: 100%;
  overflow: hidden;
  background: var(--color-bg);
}

/* ---------- hero 模式（首页大地球）：纯黑底，加载/报错信息跟随球心 ---------- */
.globe.is-hero {
  background: #000;
}

.globe__overlay-box {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: var(--space-3);
  max-width: 100%;
}

.globe.is-hero .globe__overlay {
  background: transparent;
}

.globe.is-hero .globe__overlay-box {
  position: absolute;
  left: var(--hero-cx, 50%);
  top: var(--hero-cy, 50%);
  width: min(520px, 86vw);
  transform: translate(-50%, -50%);
}

.globe.is-hero .globe__warnings {
  left: auto;
  right: var(--space-4);
  bottom: var(--space-3);
  max-width: min(340px, 70vw);
  text-align: right;
}

/* ---------- hero 交互引导：地球右下方一行极淡的小字 ---------- */
.globe__hint {
  position: absolute;
  z-index: var(--z-overlay);
  left: min(
    calc(var(--hero-cx, 50%) + var(--hero-r, 0px) * 0.74),
    calc(100% - 136px)
  );
  top: calc(var(--hero-cy, 50%) + var(--hero-r, 0px) * 0.74);
  display: inline-flex;
  align-items: center;
  gap: 7px;
  margin: 0;
  font-size: var(--text-xs);
  letter-spacing: 0.14em;
  color: rgba(160, 186, 214, 0.62);
  white-space: nowrap;
  pointer-events: none;
  user-select: none;
  opacity: 1;
  transition: opacity 0.6s var(--ease-out);
}

.globe__hint.is-hidden {
  opacity: 0;
}

.globe__hint svg {
  width: 14px;
  height: 14px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1;
  stroke-linecap: round;
  stroke-linejoin: round;
}

@media (prefers-reduced-motion: reduce) {
  .globe__hint {
    transition: none;
  }
}

/* 窄屏：提示贴在地球右下、标题上方的空隙里，不压标题 */
@media (max-width: 767.98px) {
  .globe__hint {
    left: auto;
    right: var(--space-4);
    top: calc(var(--hero-cy, 27%) + var(--hero-r, 0px) - 20px);
  }
}

/*
 * 窄屏 hero：地球在上半屏，下半屏是首页标题与三个入口。
 * 遮罩只占上半屏，报错信息内部滚动，绝不向下溢出遮挡标题与入口卡片。
 */
@media (max-width: 767.98px) {
  .globe.is-hero .globe__overlay {
    inset: 0 0 50% 0;
    padding: var(--space-3);
  }

  .globe.is-hero .globe__overlay-box {
    left: 50%;
    top: 50%;
    width: min(420px, 92%);
    max-height: calc(100% - 12px);
    overflow-y: auto;
    gap: var(--space-2);
  }

  .globe.is-hero .globe__overlay-title {
    font-size: var(--text-base);
  }

  .globe.is-hero .globe__overlay-detail {
    max-height: 32vh;
    overflow-y: auto;
    padding: var(--space-2) var(--space-3);
    font-size: 11px;
    line-height: 1.6;
    width: 100%;
  }

  .globe.is-hero .globe__retry {
    padding: 5px 14px;
    font-size: var(--text-xs);
  }

  .globe.is-hero .globe__warnings {
    right: var(--space-3);
    top: var(--space-2);
    bottom: auto;
    max-width: min(300px, 80vw);
    font-size: 11px;
  }
}

.globe__canvas {
  position: absolute;
  inset: 0;
  display: block;
  width: 100%;
  height: 100%;
  cursor: grab;
  touch-action: none;
  outline: none;
}

.globe__canvas.is-dragging {
  cursor: grabbing;
}

.globe__canvas.is-pointing {
  cursor: pointer;
}

/* ---------- 3D 锚定标签 ---------- */
.globe__labels {
  position: absolute;
  left: 0;
  top: 0;
  width: 0;
  height: 0;
  pointer-events: none;
  z-index: 1;
}

.globe__labels :deep(.mk),
.globe__labels :deep(.tag) {
  position: absolute;
  left: 0;
  top: 0;
  white-space: nowrap;
  will-change: transform, opacity;
}

.globe__labels :deep(.mk i) {
  position: absolute;
  left: -5px;
  top: -5px;
  width: 10px;
  height: 10px;
  border-radius: 50%;
  background: #e9fbff;
  border: 2px solid var(--color-cyan);
  box-shadow: 0 0 10px rgba(95, 227, 255, 0.9);
}

.globe__labels :deep(.mk span) {
  position: absolute;
  left: 13px;
  top: -11px;
  line-height: 22px;
  font-size: var(--text-sm);
  font-weight: 500;
  text-shadow: 0 1px 3px rgba(0, 0, 0, 0.95), 0 0 8px rgba(0, 0, 0, 0.85);
}

/* 额外常驻城市（邯郸 / 成都）：柔和青色圆点 + 微青文字，与 5 个基准城一眼区分 */
.globe__labels :deep(.mk--urban i) {
  background: rgba(95, 227, 255, 0.92);
  box-shadow: 0 0 10px rgba(95, 227, 255, 0.7);
}

.globe__labels :deep(.mk--urban span) {
  color: #bceeff;
}

/* 文字摆在圆点左侧，与东北方向的「北京」和东南方向的「广州」零重叠 */
.globe__labels :deep(.mk--left span) {
  left: auto;
  right: 13px;
  top: -11px;
}

.globe__labels :deep(.mk.is-hover i) {
  box-shadow: 0 0 0 4px rgba(95, 227, 255, 0.25), 0 0 14px rgba(95, 227, 255, 1);
}

.globe__labels :deep(.mk.is-selected i) {
  background: var(--color-cyan);
  box-shadow: 0 0 0 5px rgba(95, 227, 255, 0.25), 0 0 16px rgba(95, 227, 255, 1);
}

.globe__labels :deep(.mk.is-selected span) {
  color: var(--color-cyan);
}

.globe__labels :deep(.mk.sun i) {
  left: -6px;
  top: -6px;
  width: 12px;
  height: 12px;
  background: var(--color-gold);
  border-color: #fff3cf;
  box-shadow: 0 0 14px rgba(255, 207, 90, 0.95);
}

.globe__labels :deep(.mk.sun i::after) {
  content: "";
  position: absolute;
  left: -9px;
  top: -9px;
  right: -9px;
  bottom: -9px;
  border-radius: 50%;
  border: 2px solid var(--color-gold);
  animation: globe-pulse 2.2s ease-out infinite;
}

.globe__labels :deep(.mk.sun span) {
  left: 0;
  top: 13px;
  transform: translateX(-50%);
  color: var(--color-gold);
  padding: 1px 8px;
  border-radius: var(--radius-pill);
  background: rgba(5, 9, 20, 0.55);
}

/* 防重叠：与城市标签在屏幕上相撞时，直射点标签改到上方或右下方，并带一条极细引导线 */
.globe__labels :deep(.mk.sun.is-up span) {
  top: auto;
  bottom: 16px;
}

.globe__labels :deep(.mk.sun.is-right span) {
  left: 16px;
  top: 8px;
  transform: none;
}

.globe__labels :deep(.mk.sun.is-up::after) {
  content: "";
  position: absolute;
  left: 0;
  top: -16px;
  width: 1px;
  height: 10px;
  background: rgba(255, 207, 90, 0.6);
}

.globe__labels :deep(.mk.sun.is-right::after) {
  content: "";
  position: absolute;
  left: 4px;
  top: 4px;
  width: 16px;
  height: 1px;
  background: rgba(255, 207, 90, 0.6);
  transform-origin: 0 50%;
  transform: rotate(38deg);
}

/* 国内城市的临时聚焦观测点：金色虚线环，缓慢旋转表示“正在观测这里” */
.globe__labels :deep(.mk.focus i) {
  left: -7px;
  top: -7px;
  width: 14px;
  height: 14px;
  background: rgba(255, 207, 90, 0.18);
  border: 2px dashed var(--color-gold);
  box-shadow: 0 0 12px rgba(255, 207, 90, 0.7);
  animation: globe-spin 9s linear infinite;
}

.globe__labels :deep(.mk.focus span) {
  color: var(--color-gold);
}

@keyframes globe-pulse {
  0% {
    transform: scale(0.35);
    opacity: 0.95;
  }
  100% {
    transform: scale(1.35);
    opacity: 0;
  }
}

.globe__labels :deep(.tag span) {
  position: absolute;
  transform: translate(-50%, -50%);
  font-size: var(--text-xs);
  line-height: 1;
  padding: 3px 8px;
  border-radius: var(--radius-pill);
  background: rgba(5, 9, 20, 0.6);
  border: 1px solid rgba(150, 195, 255, 0.25);
  text-shadow: 0 1px 2px rgba(0, 0, 0, 0.8);
}

.globe__labels :deep(.tag.red span) {
  color: #ffb9b2;
  border-color: rgba(255, 90, 77, 0.55);
}

.globe__labels :deep(.tag.cyan span) {
  color: #b9f1ff;
  border-color: rgba(95, 227, 255, 0.45);
}

/* 寒流名称标签（冰川蓝） */
.globe__labels :deep(.tag.blue span) {
  color: #c9e8ff;
  border-color: rgba(77, 166, 255, 0.55);
}

/* 洋流名称标签：21 条同屏时更紧凑克制 */
.globe__labels :deep(.tag.current span) {
  font-size: 11px;
  padding: 2px 7px;
}

/* 选中 / 悬停的洋流标签保持醒目 */
.globe__labels :deep(.tag.current.is-active span) {
  color: #ffffff;
  background: rgba(8, 20, 36, 0.88);
  border-color: rgba(255, 255, 255, 0.55);
  box-shadow: 0 0 12px rgba(95, 227, 255, 0.35);
}

/* 气压带标签：只留一层面纱底与文字，不抢地球画幅 */
.globe__labels :deep(.tag.belt-low span),
.globe__labels :deep(.tag.belt-high span) {
  background: rgba(5, 9, 20, 0.42);
  border-color: transparent;
  letter-spacing: 0.04em;
}

.globe__labels :deep(.tag.belt-low span) {
  color: #a9ecff;
}

.globe__labels :deep(.tag.belt-high span) {
  color: #ffe0a0;
}

.globe__labels :deep(.tag.lat span) {
  color: #d5e6ff;
}

.globe__labels :deep(.tag.lat.gold span) {
  color: #ffe3a1;
  border-color: rgba(255, 207, 90, 0.5);
}

.globe__labels :deep(.tag.axis span) {
  color: #cfe3ff;
  background: transparent;
  border-color: transparent;
  /* 北极亮白冰盖上文字容易发淡，补一层深色阴影 */
  text-shadow: 0 1px 4px rgba(0, 0, 0, 0.92), 0 0 8px rgba(0, 0, 0, 0.78);
}

/* ---------- 悬停提示 ---------- */
.globe__tip {
  position: absolute;
  left: 0;
  top: 0;
  z-index: var(--z-tip);
  pointer-events: none;
  padding: 6px 10px;
  border-radius: var(--radius-sm);
  font-size: var(--text-sm);
  background: rgba(8, 14, 30, 0.9);
  border: 1px solid rgba(150, 195, 255, 0.28);
  color: var(--color-text);
  white-space: nowrap;
  opacity: 0;
  transition: opacity 0.12s var(--ease-out);
}

.globe__tip.is-on {
  opacity: 1;
}

/* ---------- 加载与错误遮罩 ---------- */
.globe__overlay {
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: var(--space-3);
  padding: var(--space-6);
  background: var(--color-bg);
  text-align: center;
  z-index: var(--z-overlay);
}

.globe__spinner {
  width: 34px;
  height: 34px;
  border-radius: 50%;
  border: 2px solid rgba(150, 195, 255, 0.2);
  border-top-color: var(--color-cyan);
  animation: globe-spin 1s linear infinite;
}

@keyframes globe-spin {
  to {
    transform: rotate(360deg);
  }
}

.globe__overlay-text {
  font-size: var(--text-sm);
  color: var(--color-muted);
}

.globe__overlay-title {
  font-size: var(--text-lg);
  font-weight: 600;
}

.globe__overlay-detail {
  max-width: 640px;
  margin: 0;
  padding: var(--space-4);
  border-radius: var(--radius-md);
  border: 1px solid rgba(255, 90, 77, 0.5);
  background: rgba(255, 90, 77, 0.08);
  color: #ffd9d4;
  font-family: var(--font-mono);
  font-size: var(--text-xs);
  line-height: 1.7;
  text-align: left;
  white-space: pre-wrap;
  word-break: break-all;
}

.globe__retry {
  padding: 6px 18px;
  border-radius: var(--radius-sm);
  border: 1px solid rgba(255, 90, 77, 0.6);
  background: transparent;
  color: #ffd9d4;
  font-size: var(--text-sm);
  cursor: pointer;
}

.globe__retry:hover {
  background: rgba(255, 90, 77, 0.16);
}

.globe__warnings {
  position: absolute;
  left: var(--space-4);
  bottom: var(--space-4);
  z-index: var(--z-tip);
  max-width: 340px;
  margin: 0;
  padding: 0;
  list-style: none;
  font-size: var(--text-xs);
  color: #ffb9b2;
  line-height: 1.6;
}
</style>
