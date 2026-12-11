/* =========================================================
   groove3D · 3D 黑胶唱机场景与机械联动
   - 所有材质均为 Canvas 程序化纹理，无外部图片依赖
   - 唱臂角度通过三角求解得到，唱针始终落在沟槽半径上
   ========================================================= */
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

const TAU = Math.PI * 2;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

/* ---------------- 机械参数 ---------------- */
const SPINDLE = { x: -0.34, z: 0.05 };
const PIVOT = { x: 0.46, z: -0.68 };
const PIVOT_Y = 0.79;
const ARM_LEN = 1.18;
const STYLUS_X = 1.17;
const GROOVE_OUTER = 0.7;
const GROOVE_INNER = 0.3;
const DECK_TOP = 0.458;

/** 根据黑胶沟槽半径求解唱臂 yaw 角度 */
function yawForRadius(radius) {
  const dx = SPINDLE.x - PIVOT.x;
  const dz = SPINDLE.z - PIVOT.z;
  const D = Math.hypot(dx, dz);
  const cosPhi = clamp((D * D + ARM_LEN * ARM_LEN - radius * radius) / (2 * D * ARM_LEN), -1, 1);
  const phi = Math.acos(cosPhi);
  const ex = dx / D;
  const ez = dz / D;
  const cos = Math.cos(phi);
  const sin = Math.sin(phi);
  // 旋转 -phi，让唱针落在靠近操作者的一侧
  const dxr = ex * cos + ez * sin;
  const dzr = -ex * sin + ez * cos;
  return Math.atan2(-dzr, dxr);
}

const YAW_OUTER = yawForRadius(GROOVE_OUTER);
const YAW_INNER = yawForRadius(GROOVE_INNER);
const REST_YAW = YAW_OUTER + 0.46;

function yawForProgress(p) {
  const radius = GROOVE_OUTER + (GROOVE_INNER - GROOVE_OUTER) * clamp(p, 0, 1);
  return yawForRadius(radius);
}

/* ---------------- 换碟 / 翻面动画参数 ---------------- */
const RECORD_Y = DECK_TOP + 0.102; // 唱片贴合唱盘（橡胶垫）时的中心高度
const DISC_DECK = new THREE.Vector3(SPINDLE.x, RECORD_Y, SPINDLE.z);
const DISC_LIFT = new THREE.Vector3(SPINDLE.x, RECORD_Y + 0.34, SPINDLE.z);
const DISC_SHELF = new THREE.Vector3(SPINDLE.x + 1.78, RECORD_Y + 0.62, SPINDLE.z - 1.15);
const DISC_ABOVE = new THREE.Vector3(SPINDLE.x, RECORD_Y + 0.42, SPINDLE.z);
/* 退碟 / 进碟的弧线控制点：朝右侧唱片架方向划出，形成上扬的飞行弧 */
const EJECT_CTRL = new THREE.Vector3(SPINDLE.x + 0.98, RECORD_Y + 0.86, SPINDLE.z - 0.5);
const INSERT_CTRL = new THREE.Vector3(SPINDLE.x + 0.92, RECORD_Y + 1.0, SPINDLE.z - 0.44);
const SHELF_SCALE = 0.42;
const EJECT_DISTANCE = 1.04; // 拖出卸碟时，超过该水平距离即视为“卸载”

const easeInOut = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const easeOut = (t) => 1 - Math.pow(1 - t, 3);
const easeIn = (t) => t * t * t;
const seg = (p, from, to) => clamp((p - from) / Math.max(0.0001, to - from), 0, 1);

/* 二次贝塞尔取样：用于碟片飞向 / 飞离右侧唱片架的弧线轨迹 */
function arcPoint(out, from, ctrl, to, t) {
  const u = 1 - t;
  out.set(
    u * u * from.x + 2 * u * t * ctrl.x + t * t * to.x,
    u * u * from.y + 2 * u * t * ctrl.y + t * t * to.y,
    u * u * from.z + 2 * u * t * ctrl.z + t * t * to.z
  );
  return out;
}

/* ---------------- 预设数据 ---------------- */
export const BODY_STYLES = {
  walnut: {
    key: 'walnut',
    label: '胡桃木复古',
    texture: 'wood',
    wood: { base: '#5c3b25', dark: '#2a1810', light: '#b07a48' },
    deckColor: '#c7a063',
    deckRoughness: 0.36,
    deckMetalness: 0.86,
    accent: '#c9a05a',
    led: '#ffb15a',
    neon: '#ff9d3d',
    metalness: 0.14,
    roughness: 0.55,
  },
  titanium: {
    key: 'titanium',
    label: '钛金现代',
    texture: 'metal',
    wood: { base: '#3b3f46', dark: '#23262b', light: '#828a95' },
    deckColor: '#8d949d',
    deckRoughness: 0.28,
    deckMetalness: 0.96,
    accent: '#d5dbe3',
    led: '#8fd8ff',
    neon: '#79c7ff',
    metalness: 0.88,
    roughness: 0.32,
  },
  birch: {
    key: 'birch',
    label: '原木极简',
    texture: 'wood',
    wood: { base: '#dcc49c', dark: '#b18c5a', light: '#f6ead3' },
    deckColor: '#f1e9db',
    deckRoughness: 0.5,
    deckMetalness: 0.12,
    accent: '#b98e57',
    led: '#ffd79c',
    neon: '#ffce8a',
    metalness: 0.06,
    roughness: 0.62,
  },
  neon: {
    key: 'neon',
    label: '夜灯霓虹',
    texture: 'matte',
    wood: { base: '#1a1a22', dark: '#0d0d12', light: '#353541' },
    deckColor: '#24242e',
    deckRoughness: 0.42,
    deckMetalness: 0.72,
    accent: '#5ef0ff',
    led: '#74f7ff',
    neon: '#5ef0ff',
    metalness: 0.38,
    roughness: 0.48,
  },
};

export const LIGHT_PRESETS = {
  warm: {
    key: 'warm',
    label: '暖黄午后',
    bgTop: '#3a2c20',
    bgBottom: '#100a07',
    key: '#ffd7a3',
    keyIntensity: 3.1,
    hemiSky: '#ffd9a8',
    hemiGround: '#2a1c12',
    hemiIntensity: 0.5,
    rimA: '#ff9d55',
    rimAIntensity: 16,
    rimB: '#7fb0ff',
    rimBIntensity: 5,
    floor: '#241811',
    exposure: 1.05,
    envIntensity: 0.85,
  },
  night: {
    key: 'night',
    label: '深夜听音',
    bgTop: '#101623',
    bgBottom: '#04060a',
    key: '#a9c4ff',
    keyIntensity: 1.9,
    hemiSky: '#6f86b8',
    hemiGround: '#080a10',
    hemiIntensity: 0.28,
    rimA: '#4d7cff',
    rimAIntensity: 20,
    rimB: '#ff5f9e',
    rimBIntensity: 4.5,
    floor: '#0a0e16',
    exposure: 0.95,
    envIntensity: 0.68,
  },
  morning: {
    key: 'morning',
    label: '清晨自然',
    bgTop: '#e8e2d4',
    bgBottom: '#b3ac9d',
    key: '#fff6e6',
    keyIntensity: 3.3,
    hemiSky: '#ffffff',
    hemiGround: '#b7ae9c',
    hemiIntensity: 0.95,
    rimA: '#ffe2b8',
    rimAIntensity: 4,
    rimB: '#bcd9ff',
    rimBIntensity: 7,
    floor: '#cfc7b6',
    exposure: 1.0,
    envIntensity: 1.05,
  },
  neon: {
    key: 'neon',
    label: '霓虹夜色',
    bgTop: '#1a0a2a',
    bgBottom: '#04020a',
    key: '#c49bff',
    keyIntensity: 2.1,
    hemiSky: '#7b50b8',
    hemiGround: '#08050e',
    hemiIntensity: 0.3,
    rimA: '#00e5ff',
    rimAIntensity: 24,
    rimB: '#ff3bd4',
    rimBIntensity: 22,
    floor: '#0e0718',
    exposure: 1.1,
    envIntensity: 0.8,
  },
};

const COVER_ROTATIONS = { closed: 0, half: -0.62, open: -1.92, hidden: -1.92 };

/* 空间氛围预设：决定台面质感、背景纵深与冷暖光比 */
export const ENVIRONMENT_PRESETS = {
  studio: {
    key: 'studio',
    label: '暗房展台',
    floor: '#0e1219',
    floorRoughness: 0.42,
    floorMetalness: 0.42,
    platform: '#0c0f16',
    backdropTop: '#101a2e',
    backdropHorizon: '#182338',
    backdropBottom: '#03050a',
    keyScale: 1,
    rimWarm: 1.2,
    rimCool: 1.15,
    exposure: 0.98,
    envScale: 1,
  },
  wood: {
    key: 'wood',
    label: '监听木桌',
    floor: '#241910',
    floorRoughness: 0.74,
    floorMetalness: 0.1,
    platform: '#1a130c',
    backdropTop: '#221a12',
    backdropHorizon: '#3a2a1c',
    backdropBottom: '#070503',
    keyScale: 0.95,
    rimWarm: 1,
    rimCool: 0.5,
    exposure: 1.02,
    envScale: 0.88,
  },
  mono: {
    key: 'mono',
    label: '极简光影',
    floor: '#15181d',
    floorRoughness: 0.56,
    floorMetalness: 0.24,
    platform: '#12151a',
    backdropTop: '#151b24',
    backdropHorizon: '#232a36',
    backdropBottom: '#04060a',
    keyScale: 1.12,
    rimWarm: 0.5,
    rimCool: 0.68,
    exposure: 1.04,
    envScale: 1.05,
  },
};

export const CAMERA_PRESETS = {
  classic: { pos: [3.45, 3.1, 4.4], target: [0, 0.46, 0] },
  top: { pos: [0.02, 6.6, 1.05], target: [0, 0.44, 0.04] },
  stylus: { pos: [0.95, 1.42, 1.98], target: [0.22, 0.62, 0.4] },
  reset: { pos: [3.45, 3.1, 4.4], target: [0, 0.46, 0] },
};

/* ---------------- Canvas 纹理工具 ---------------- */
function makeCanvas(w, h) {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  return canvas;
}

function textureFromCanvas(canvas, { srgb = true, repeatX = 1, repeatY = 1 } = {}) {
  const texture = new THREE.CanvasTexture(canvas);
  if (srgb) texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(repeatX, repeatY);
  texture.anisotropy = 8;
  texture.needsUpdate = true;
  return texture;
}

function rgba(hex, alpha) {
  const color = new THREE.Color(hex);
  return `rgba(${Math.round(color.r * 255)},${Math.round(color.g * 255)},${Math.round(color.b * 255)},${alpha})`;
}

function inkFor(hex) {
  const color = new THREE.Color(hex);
  const luminance = 0.2126 * color.r + 0.7152 * color.g + 0.0722 * color.b;
  return luminance > 0.56 ? '#1b1712' : '#f5efe3';
}

function createWoodTexture(colors) {
  const canvas = makeCanvas(1024, 1024);
  const g = canvas.getContext('2d');
  g.fillStyle = colors.base;
  g.fillRect(0, 0, 1024, 1024);

  // 大块色带
  for (let i = 0; i < 26; i += 1) {
    const y = Math.random() * 1024;
    const height = 14 + Math.random() * 76;
    g.beginPath();
    g.moveTo(0, y);
    for (let x = 0; x <= 1024; x += 72) {
      g.lineTo(x, y + Math.sin(x * 0.006 + i * 1.4) * 7);
    }
    g.lineTo(1024, y + height);
    for (let x = 1024; x >= 0; x -= 72) {
      g.lineTo(x, y + height + Math.sin(x * 0.007 + i * 2.1) * 7);
    }
    g.closePath();
    g.fillStyle = rgba(Math.random() < 0.5 ? colors.dark : colors.light, 0.035 + Math.random() * 0.055);
    g.fill();
  }

  // 细木纹
  for (let i = 0; i < 920; i += 1) {
    const y = Math.random() * 1024;
    const amp = 1.5 + Math.random() * 9;
    const freq = 0.002 + Math.random() * 0.005;
    const phase = Math.random() * 12;
    g.beginPath();
    for (let x = 0; x <= 1024; x += 24) {
      const yy = y + Math.sin(x * freq + phase) * amp;
      if (x === 0) g.moveTo(x, yy);
      else g.lineTo(x, yy);
    }
    g.strokeStyle =
      Math.random() < 0.55
        ? rgba(colors.dark, 0.05 + Math.random() * 0.12)
        : rgba(colors.light, 0.04 + Math.random() * 0.08);
    g.lineWidth = 0.5 + Math.random() * 1.5;
    g.stroke();
  }

  // 木结
  for (let k = 0; k < 4; k += 1) {
    const cx = Math.random() * 1024;
    const cy = Math.random() * 1024;
    const tilt = Math.random() * 0.8;
    for (let ring = 1; ring <= 7; ring += 1) {
      g.beginPath();
      g.ellipse(cx, cy, ring * 5.4, ring * 3.2, tilt, 0, TAU);
      g.strokeStyle = rgba(colors.dark, 0.09);
      g.lineWidth = 1.1;
      g.stroke();
    }
  }

  return textureFromCanvas(canvas);
}

function createMetalTexture(colors) {
  const canvas = makeCanvas(1024, 1024);
  const g = canvas.getContext('2d');
  const base = g.createLinearGradient(0, 0, 0, 1024);
  base.addColorStop(0, colors.light);
  base.addColorStop(0.35, colors.base);
  base.addColorStop(1, colors.dark);
  g.fillStyle = base;
  g.fillRect(0, 0, 1024, 1024);

  for (let i = 0; i < 2600; i += 1) {
    const y = Math.random() * 1024;
    const width = 90 + Math.random() * 900;
    const x = Math.random() * 1024 - width;
    g.strokeStyle =
      Math.random() < 0.5
        ? rgba(colors.light, 0.02 + Math.random() * 0.06)
        : rgba(colors.dark, 0.02 + Math.random() * 0.07);
    g.lineWidth = 0.5 + Math.random() * 1.4;
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x + width, y + (Math.random() - 0.5) * 1.8);
    g.stroke();
  }

  for (let i = 0; i < 90; i += 1) {
    const x = Math.random() * 1024;
    g.strokeStyle = rgba(colors.light, 0.012 + Math.random() * 0.02);
    g.lineWidth = 1 + Math.random() * 2;
    g.beginPath();
    g.moveTo(x, 0);
    g.lineTo(x + (Math.random() - 0.5) * 10, 1024);
    g.stroke();
  }

  return textureFromCanvas(canvas, { repeatX: 2, repeatY: 2 });
}

function createMatteTexture(colors) {
  const canvas = makeCanvas(512, 512);
  const g = canvas.getContext('2d');
  g.fillStyle = colors.base;
  g.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 16000; i += 1) {
    const x = Math.random() * 512;
    const y = Math.random() * 512;
    g.fillStyle = Math.random() < 0.5 ? rgba(colors.light, 0.035) : rgba(colors.dark, 0.05);
    g.fillRect(x, y, 1.2, 1.2);
  }
  const sheen = g.createLinearGradient(0, 0, 512, 512);
  sheen.addColorStop(0, 'rgba(255,255,255,0.06)');
  sheen.addColorStop(0.5, 'rgba(255,255,255,0)');
  sheen.addColorStop(1, 'rgba(0,0,0,0.12)');
  g.fillStyle = sheen;
  g.fillRect(0, 0, 512, 512);
  return textureFromCanvas(canvas, { repeatX: 2, repeatY: 2 });
}

function createGrooveTexture() {
  const canvas = makeCanvas(1024, 1024);
  const g = canvas.getContext('2d');
  g.fillStyle = '#7a7a7a';
  g.fillRect(0, 0, 1024, 1024);

  const cx = 512;
  const cy = 512;
  for (let r = 186; r < 508; r += 2.15) {
    g.beginPath();
    g.arc(cx, cy, r, 0, TAU);
    g.strokeStyle = Math.floor(r / 2.15) % 2 === 0 ? 'rgba(255,255,255,0.2)' : 'rgba(0,0,0,0.22)';
    g.lineWidth = 1.15;
    g.stroke();
  }

  // 柔和的反光扇区
  const sheen = g.createLinearGradient(120, 120, 900, 900);
  sheen.addColorStop(0, 'rgba(255,255,255,0.14)');
  sheen.addColorStop(0.45, 'rgba(255,255,255,0)');
  sheen.addColorStop(1, 'rgba(0,0,0,0.12)');
  g.save();
  g.beginPath();
  g.arc(cx, cy, 508, 0, TAU);
  g.clip();
  g.fillStyle = sheen;
  g.fillRect(0, 0, 1024, 1024);
  g.restore();

  // 中心标签区域
  g.beginPath();
  g.arc(cx, cy, 182, 0, TAU);
  g.fillStyle = '#5f5f5f';
  g.fill();

  return textureFromCanvas(canvas, { srgb: false });
}

function createPlatterEdgeTexture() {
  const canvas = makeCanvas(1024, 128);
  const g = canvas.getContext('2d');
  const base = g.createLinearGradient(0, 0, 0, 128);
  base.addColorStop(0, '#3a3e46');
  base.addColorStop(0.5, '#22252b');
  base.addColorStop(1, '#14161a');
  g.fillStyle = base;
  g.fillRect(0, 0, 1024, 128);

  for (let i = 0; i < 80; i += 1) {
    const x = (i / 80) * 1024 + 4;
    g.fillStyle = i % 5 === 0 ? 'rgba(255,255,255,0.5)' : 'rgba(255,255,255,0.16)';
    g.fillRect(x, 52, i % 5 === 0 ? 3 : 1.6, 24);
  }
  g.fillStyle = 'rgba(0,0,0,0.28)';
  g.fillRect(0, 90, 1024, 3);
  g.fillStyle = 'rgba(255,255,255,0.08)';
  g.fillRect(0, 30, 1024, 2);

  return textureFromCanvas(canvas);
}

function drawCoverImage(g, image, size, center) {
  const scale = Math.max(size / image.width, size / image.height);
  const w = image.width * scale;
  const h = image.height * scale;
  g.drawImage(image, center - w / 2, center - h / 2, w, h);
}

function createLabelTexture(style, color, image, side = 'A') {
  const size = 512;
  const c = 256;
  const canvas = makeCanvas(size, size);
  const g = canvas.getContext('2d');
  g.clearRect(0, 0, size, size);

  g.save();
  g.beginPath();
  g.arc(c, c, 250, 0, TAU);
  g.clip();

  if (image && style === 'cover') {
    g.fillStyle = '#111';
    g.fillRect(0, 0, size, size);
    drawCoverImage(g, image, 512, c);
    const vignette = g.createRadialGradient(c, c, 90, c, c, 260);
    vignette.addColorStop(0, 'rgba(0,0,0,0)');
    vignette.addColorStop(1, 'rgba(0,0,0,0.42)');
    g.fillStyle = vignette;
    g.fillRect(0, 0, size, size);
    g.strokeStyle = color;
    g.lineWidth = 12;
    g.beginPath();
    g.arc(c, c, 232, 0, TAU);
    g.stroke();
    g.strokeStyle = 'rgba(255,255,255,0.32)';
    g.lineWidth = 2;
    g.beginPath();
    g.arc(c, c, 246, 0, TAU);
    g.stroke();
  } else if (style === 'minimal') {
    g.fillStyle = '#f3eee3';
    g.fillRect(0, 0, size, size);
    g.strokeStyle = color;
    g.lineWidth = 2.5;
    g.beginPath();
    g.arc(c, c, 200, 0, TAU);
    g.stroke();
    g.strokeStyle = 'rgba(36,32,26,0.55)';
    g.lineWidth = 1.2;
    g.beginPath();
    g.arc(c, c, 168, 0, TAU);
    g.stroke();
    g.fillStyle = '#262219';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.font = '600 26px "Trebuchet MS", sans-serif';
    g.fillText('groove3D', c, c - 8);
    g.font = '500 15px "Trebuchet MS", sans-serif';
    g.fillStyle = 'rgba(38,34,25,0.55)';
    g.fillText(`SIDE ${side} · 33⅓`, c, c + 30);
    g.fillStyle = color;
    g.beginPath();
    g.arc(c, c - 70, 8, 0, TAU);
    g.fill();
  } else if (style === 'retro') {
    g.fillStyle = '#efe3c9';
    g.fillRect(0, 0, size, size);
    g.fillStyle = color;
    g.fillRect(0, 352, size, 72);
    g.fillStyle = 'rgba(35,30,22,0.1)';
    g.fillRect(0, 424, size, 18);
    g.strokeStyle = color;
    g.lineWidth = 10;
    g.beginPath();
    g.arc(c, c, 232, 0, TAU);
    g.stroke();
    g.fillStyle = '#2b2418';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.font = '700 116px Georgia, serif';
    g.fillText('001', c, c - 34);
    g.font = '600 22px Georgia, serif';
    g.fillStyle = '#2b2418';
    g.fillText('GROOVE RECORDS', c, c + 58);
    g.font = '500 14px Georgia, serif';
    g.fillStyle = 'rgba(43,36,24,0.65)';
    g.fillText('33⅓ RPM · STEREO', c, c + 88);
    g.fillStyle = color;
    g.beginPath();
    g.arc(c - 150, c - 150, 14, 0, TAU);
    g.fill();
    g.beginPath();
    g.arc(c + 150, c - 150, 14, 0, TAU);
    g.fill();
  } else if (style === 'blank') {
    g.fillStyle = color;
    g.fillRect(0, 0, size, size);
    g.strokeStyle = 'rgba(255,255,255,0.28)';
    g.lineWidth = 2;
    g.beginPath();
    g.arc(c, c, 210, 0, TAU);
    g.stroke();
    g.fillStyle = inkFor(color);
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.font = '600 24px "Trebuchet MS", sans-serif';
    g.globalAlpha = 0.62;
    g.fillText('groove3D', c, c);
    g.globalAlpha = 1;
  } else {
    // 厂牌风
    g.fillStyle = color;
    g.fillRect(0, 0, size, size);
    g.fillStyle = 'rgba(0,0,0,0.18)';
    g.fillRect(0, 0, size, 74);
    g.fillRect(0, 438, size, 74);
    g.strokeStyle = 'rgba(255,255,255,0.32)';
    g.lineWidth = 2;
    g.beginPath();
    g.arc(c, c, 206, 0, TAU);
    g.stroke();
    g.strokeStyle = 'rgba(0,0,0,0.28)';
    g.beginPath();
    g.arc(c, c, 186, 0, TAU);
    g.stroke();
    const ink = inkFor(color);
    g.fillStyle = ink;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.font = '700 27px "Trebuchet MS", sans-serif';
    g.fillText('GROOVE3D', c, 104);
    g.font = '500 13px "Trebuchet MS", sans-serif';
    g.fillText('HIGH FIDELITY RECORDS', c, 130);
    g.font = '700 44px "Trebuchet MS", sans-serif';
    g.fillText(`SIDE ${side}`, c, c - 18);
    g.font = '500 17px "Trebuchet MS", sans-serif';
    g.fillText('33⅓ RPM · STEREO', c, c + 34);
    g.font = '600 15px "Trebuchet MS", sans-serif';
    g.globalAlpha = 0.75;
    g.fillText('G3D-001 · 2026', c, 418);
    g.globalAlpha = 1;
    g.fillStyle = ink;
    g.beginPath();
    g.arc(c, 380, 7, 0, TAU);
    g.fill();
  }

  // 边压纹
  g.strokeStyle = 'rgba(0,0,0,0.35)';
  g.lineWidth = 3;
  g.beginPath();
  g.arc(c, c, 248, 0, TAU);
  g.stroke();
  g.restore();

  // 中心孔
  g.beginPath();
  g.arc(c, c, 9, 0, TAU);
  g.fillStyle = '#0a0a0c';
  g.fill();
  g.beginPath();
  g.arc(c, c, 13, 0, TAU);
  g.strokeStyle = 'rgba(255,255,255,0.22)';
  g.lineWidth = 2;
  g.stroke();

  return textureFromCanvas(canvas);
}

function createLogoTexture() {
  const canvas = makeCanvas(512, 128);
  const g = canvas.getContext('2d');
  g.clearRect(0, 0, 512, 128);
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillStyle = '#ffffff';
  g.font = '600 52px "Trebuchet MS", sans-serif';
  g.fillText('groove3D', 256, 52);
  g.fillStyle = 'rgba(255,255,255,0.6)';
  g.font = '500 17px "Trebuchet MS", sans-serif';
  g.fillText('HIGH FIDELITY · 3D', 256, 98);
  const texture = textureFromCanvas(canvas);
  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  return texture;
}

function createButtonTexture(label) {
  const canvas = makeCanvas(128, 128);
  const g = canvas.getContext('2d');
  g.fillStyle = '#14151a';
  g.fillRect(0, 0, 128, 128);
  g.strokeStyle = 'rgba(255,255,255,0.2)';
  g.lineWidth = 4;
  g.beginPath();
  g.arc(64, 64, 52, 0, TAU);
  g.stroke();
  g.fillStyle = '#f0e5d3';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = '600 52px "Trebuchet MS", sans-serif';
  g.fillText(label, 64, 66);
  const texture = textureFromCanvas(canvas);
  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  return texture;
}

/* 屏幕空间暗调光场：中心微亮、四周沉入炭黑，避免纯平或生硬边界 */
function createVignetteTexture(center, edge) {
  const size = 512;
  const canvas = makeCanvas(size, size);
  const g = canvas.getContext('2d');
  const gradient = g.createRadialGradient(size * 0.5, size * 0.44, 24, size * 0.5, size * 0.5, size * 0.8);
  gradient.addColorStop(0, center);
  gradient.addColorStop(0.52, edge);
  gradient.addColorStop(1, '#020305');
  g.fillStyle = gradient;
  g.fillRect(0, 0, size, size);
  const texture = textureFromCanvas(canvas);
  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  return texture;
}

/* 球形天幕：深靛蓝/炭灰纵向渐变 + 后上方冷暖漫射光晕，360° 旋转都有纵深 */
function createBackdropTexture(env = ENVIRONMENT_PRESETS.studio) {
  const width = 1024;
  const height = 512;
  const canvas = makeCanvas(width, height);
  const g = canvas.getContext('2d');

  const top = env.backdropTop || '#101a2e';
  const horizon = env.backdropHorizon || top;
  const bottom = env.backdropBottom || '#03050a';
  const sky = g.createLinearGradient(0, 0, 0, height);
  sky.addColorStop(0, top);
  sky.addColorStop(0.44, horizon);
  sky.addColorStop(0.62, '#070b12');
  sky.addColorStop(1, bottom);
  g.fillStyle = sky;
  g.fillRect(0, 0, width, height);

  const soft = (x, y, rx, ry, color, alpha) => {
    g.save();
    g.translate(x, y);
    g.scale(rx, ry);
    const halo = g.createRadialGradient(0, 0, 0, 0, 0, 1);
    halo.addColorStop(0, rgba(color, alpha));
    halo.addColorStop(0.5, rgba(color, alpha * 0.4));
    halo.addColorStop(1, rgba(color, 0));
    g.fillStyle = halo;
    g.beginPath();
    g.arc(0, 0, 1, 0, TAU);
    g.fill();
    g.restore();
  };

  // 唱机后上方主漫射光晕（冷调）
  soft(width * 0.5, height * 0.42, width * 0.46, height * 0.34, '#b7cfff', 0.22);
  // 侧后方冷暖微光，形成过渡而非死板灰面
  soft(width * 0.16, height * 0.5, width * 0.24, height * 0.24, '#ffb478', 0.11);
  soft(width * 0.84, height * 0.48, width * 0.26, height * 0.26, '#8fb4ff', 0.12);
  // 顶部极淡天光
  soft(width * 0.5, height * 0.06, width * 0.34, height * 0.16, '#ffffff', 0.05);

  // 地平线柔光带，弱化天幕与台面交界
  const band = g.createLinearGradient(0, height * 0.4, 0, height * 0.66);
  band.addColorStop(0, 'rgba(150,180,255,0)');
  band.addColorStop(0.5, 'rgba(150,180,255,0.07)');
  band.addColorStop(1, 'rgba(150,180,255,0)');
  g.fillStyle = band;
  g.fillRect(0, height * 0.4, width, height * 0.26);

  const texture = textureFromCanvas(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  return texture;
}

function createGlowTexture() {
  const canvas = makeCanvas(256, 256);
  const g = canvas.getContext('2d');
  const gradient = g.createRadialGradient(128, 128, 8, 128, 128, 126);
  gradient.addColorStop(0, 'rgba(255,255,255,0.9)');
  gradient.addColorStop(0.45, 'rgba(255,255,255,0.32)');
  gradient.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gradient;
  g.fillRect(0, 0, 256, 256);
  const texture = textureFromCanvas(canvas);
  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  return texture;
}

/* 柔和接触阴影：黑底径向渐隐，用于机身与脚垫贴合台面 */
function createContactShadowTexture() {
  const canvas = makeCanvas(256, 256);
  const g = canvas.getContext('2d');
  const gradient = g.createRadialGradient(128, 128, 12, 128, 128, 126);
  gradient.addColorStop(0, 'rgba(0,0,0,0.78)');
  gradient.addColorStop(0.52, 'rgba(0,0,0,0.42)');
  gradient.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = gradient;
  g.fillRect(0, 0, 256, 256);
  const texture = textureFromCanvas(canvas, { srgb: false });
  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  return texture;
}

/* 地面光影衰减：平滑径向渐变，无噪点、无纹理网格 */
function createFloorFalloffTexture() {
  const size = 512;
  const canvas = makeCanvas(size, size);
  const g = canvas.getContext('2d');
  g.fillStyle = '#ffffff';
  g.fillRect(0, 0, size, size);
  const falloff = g.createRadialGradient(size / 2, size / 2, size * 0.05, size / 2, size / 2, size * 0.5);
  falloff.addColorStop(0, 'rgba(255,255,255,1)');
  falloff.addColorStop(0.46, 'rgba(255,255,255,0.8)');
  falloff.addColorStop(0.78, 'rgba(255,255,255,0.38)');
  falloff.addColorStop(1, 'rgba(255,255,255,0.12)');
  g.fillStyle = falloff;
  g.fillRect(0, 0, size, size);
  const texture = textureFromCanvas(canvas, { srgb: false });
  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  return texture;
}

/* 黑胶盘面的扇形高光纹理：随灯光角度变化产生细密反光 */
function createVinylSheenTexture() {
  const size = 512;
  const canvas = makeCanvas(size, size);
  const g = canvas.getContext('2d');
  g.clearRect(0, 0, size, size);
  const cx = size / 2;
  const cy = size / 2;
  const wedges = 7;
  for (let i = 0; i < wedges; i += 1) {
    const start = (i / wedges) * Math.PI * 2 + 0.18;
    const end = start + 0.34;
    const gradient = g.createLinearGradient(cx, cy, cx + Math.cos(start) * cx, cy + Math.sin(start) * cy);
    gradient.addColorStop(0, 'rgba(255,255,255,0)');
    gradient.addColorStop(0.55, 'rgba(255,255,255,0.09)');
    gradient.addColorStop(1, 'rgba(255,255,255,0)');
    g.beginPath();
    g.moveTo(cx, cy);
    g.arc(cx, cy, cx - 2, start, end);
    g.closePath();
    g.fillStyle = gradient;
    g.fill();
  }
  const texture = textureFromCanvas(canvas);
  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  return texture;
}

/* ---------------- 碟片材质（一曲一碟共用） ---------------- */
function applyVinylFinish(material, finish, color) {
  if (!material) return;
  const tint = new THREE.Color(/^#[0-9a-fA-F]{6}$/.test(color || '') ? color : '#0b0b0e');
  if (finish === 'color') {
    material.color.copy(tint);
    material.metalness = 0.12;
    material.roughness = 0.26;
    material.clearcoat = 1;
    material.clearcoatRoughness = 0.16;
    material.transparent = true;
    material.opacity = 0.92;
    material.emissive.copy(tint);
    material.emissiveIntensity = 0.3;
    material.bumpScale = 0.002;
  } else if (finish === 'metal') {
    material.color.set(0xb8c0c9);
    material.metalness = 0.98;
    material.roughness = 0.24;
    material.clearcoat = 0.4;
    material.clearcoatRoughness = 0.2;
    material.transparent = false;
    material.opacity = 1;
    material.emissive.set(0x000000);
    material.emissiveIntensity = 0;
    material.bumpScale = 0.0012;
  } else {
    material.color.copy(tint);
    material.metalness = 0.05;
    material.roughness = 0.34;
    material.clearcoat = 1;
    material.clearcoatRoughness = 0.22;
    material.transparent = false;
    material.opacity = 1;
    material.emissive.set(0x000000);
    material.emissiveIntensity = 0;
    material.bumpScale = 0.0024;
  }
  material.needsUpdate = true;
}

/* =========================================================
   Turntable3D
   ========================================================= */
export class Turntable3D {
  constructor(container, options = {}) {
    if (!container) throw new Error('缺少 3D 舞台容器');

    const testCanvas = document.createElement('canvas');
    const gl = testCanvas.getContext('webgl2') || testCanvas.getContext('webgl');
    if (!gl) throw new Error('当前浏览器未启用 WebGL');

    this.container = container;
    this.onRpmChange = typeof options.onRpmChange === 'function' ? options.onRpmChange : () => {};
    this.onArmClick = typeof options.onArmClick === 'function' ? options.onArmClick : () => {};
    this.onCoverClick = typeof options.onCoverClick === 'function' ? options.onCoverClick : () => {};
    this.onError = typeof options.onError === 'function' ? options.onError : () => {};
    // 换碟 / 翻面 / 机械音效回调
    this.onDiscSeated = typeof options.onDiscSeated === 'function' ? options.onDiscSeated : () => {};
    this.onDiscRemoved = typeof options.onDiscRemoved === 'function' ? options.onDiscRemoved : () => {};
    this.onSfx = typeof options.onSfx === 'function' ? options.onSfx : () => {};
    this.onDragState = typeof options.onDragState === 'function' ? options.onDragState : () => {};
    this.onShelfReturn = typeof options.onShelfReturn === 'function' ? options.onShelfReturn : () => {};
    this.onShelfPull = typeof options.onShelfPull === 'function' ? options.onShelfPull : () => {};
    this.onPartHover = typeof options.onPartHover === 'function' ? options.onPartHover : () => {};

    this._disposed = false;
    this._playing = false;
    this._cueHold = false;
    this._progress = 0;
    this._rpm = 33.33;
    this._speed = 0;
    this._yaw = REST_YAW;
    this._lift = 0.17;
    this._coverRot = 0;
    this._coverTarget = 0;
    this._coverState = 'closed';
    this._energy = 0;
    this._bass = 0;
    this._energyTarget = 0;
    this._bassTarget = 0;
    this._neonEnabled = true;
    this._bodyKey = 'walnut';
    this._lightKey = 'warm';
    this._body = BODY_STYLES.walnut;
    this._light = LIGHT_PRESETS.warm;
    this._env = ENVIRONMENT_PRESETS.studio;
    this._envKey = 'studio';
    this._sticker = { style: 'label', color: '#d9a85a', image: null };
    this._pickables = [];
    this._armHit = null;
    this._camActive = false;
    this._camT = 0;
    this._pointerDown = null;
    this._lastTime = 0;
    this._raf = 0;

    // 一曲一碟 / 换碟状态机
    this._activeDisc = null;
    this._idleDisc = null;
    this._discState = 'idle'; // idle | changing | flipping | dragging | removing | returning
    this._discPhase = null;
    this._phaseT = 0;
    this._phaseDur = 0;
    this._discT = 0;
    this._discMeta = null;
    this._incomingRecord = null;
    this._incomingMeta = null;
    this._pendingChange = null;
    this._discSide = 'A';
    this._discPresent = true;
    this._flipFrom = 'A';
    this._flipTo = 'B';
    this._lastDiscClick = 0;
    this._recordFinish = 'black';
    this._recordColor = '#0b0b0e';
    this._seqStart = { lift: 0.17, yaw: REST_YAW, speed: 0 };
    this._dropHint = false;
    this._drag = null;
    this._ejectFrom = new THREE.Vector3();
    // 唱片架锚点：曲目 id -> 视口坐标（换算为唱盘高度平面的世界坐标）
    this._shelfAnchors = new Map();
    this._activeTrackId = null;
    this._ejectAnchor = DISC_SHELF.clone();
    this._insertAnchor = DISC_SHELF.clone();
    this._ejectSlot = DISC_SHELF.clone();
    this._insertSlot = DISC_SHELF.clone();
    this._ejectCtrl = EJECT_CTRL.clone();
    this._insertCtrl = INSERT_CTRL.clone();
    this._insertFromDrop = false;

    // 爆炸拆解 / 部件标注状态
    this._explode = 0;
    this._explodeTarget = 0;
    this._explodeVel = 0;
    this._explodeApplied = false;
    this._coverExplodeTilt = 0;
    this._hoverPart = null;

    this._init();
  }

  /* ---------------- 初始化 ---------------- */
  _init() {
    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: false,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.domElement.setAttribute('aria-label', '可旋转的 3D 黑胶唱片机');
    this.container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(38, 1, 0.1, 100);
    this.camera.position.set(3.45, 3.1, 4.4);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.075;
    // 只做安全边界：允许贴近观察、环绕整圈与低角度查看，不锁死俯仰
    this.controls.minDistance = 1.35;
    this.controls.maxDistance = 12;
    this.controls.minPolarAngle = 0.02;
    this.controls.maxPolarAngle = Math.PI * 0.95;
    this.controls.target.set(0, 0.46, 0);
    this.controls.update();

    this._buildLights();
    this._buildEnvironment();
    this._buildFloor();
    this._buildPlinth();
    this._buildPlatter();
    this._buildMechanics();
    this._buildTonearm();
    this._buildControls();
    this._buildCover();
    this._initParts();

    this.setBodyStyle('walnut');
    this.setLighting('warm');
    this.setEnvironment('studio');
    this.setSticker({ style: 'label', color: '#d9a85a', image: null });
    this.setCoverState('half');

    this._lastTime = performance.now();
    this._resize();
    this._bindEvents();
    this._raf = requestAnimationFrame(this._tick);
  }

  _buildLights() {
    this.hemi = new THREE.HemisphereLight(0xffd9a8, 0x2a1c12, 0.5);
    this.scene.add(this.hemi);

    this.keyLight = new THREE.DirectionalLight(0xffd7a3, 3.1);
    this.keyLight.position.set(3.8, 5.4, 3.4);
    this.keyLight.castShadow = true;
    this.keyLight.shadow.mapSize.set(2048, 2048);
    this.keyLight.shadow.camera.left = -4;
    this.keyLight.shadow.camera.right = 4;
    this.keyLight.shadow.camera.top = 4;
    this.keyLight.shadow.camera.bottom = -4;
    this.keyLight.shadow.camera.near = 0.5;
    this.keyLight.shadow.camera.far = 16;
    this.keyLight.shadow.bias = -0.0004;
    this.keyLight.shadow.normalBias = 0.02;
    this.keyLight.shadow.radius = 3;
    this.scene.add(this.keyLight);
    this.keyLight.target.position.set(0, 0.2, 0);
    this.scene.add(this.keyLight.target);

    this.rimA = new THREE.PointLight(0xff9d55, 16, 12, 2);
    this.rimA.position.set(-3.2, 2.2, -2.6);
    this.scene.add(this.rimA);

    this.rimB = new THREE.PointLight(0x7fb0ff, 5, 12, 2);
    this.rimB.position.set(3.2, 1.8, 2.6);
    this.scene.add(this.rimB);

    this.fillLight = new THREE.PointLight(0xffe3c4, 5, 14, 2);
    this.fillLight.position.set(0.4, 2.2, 4.2);
    this.scene.add(this.fillLight);

    // 顶部冷调射灯：加大柔光扩散，拉开金属与亚克力的高光层次
    this.topLight = new THREE.SpotLight(0xd8e6ff, 52, 20, 0.68, 0.86, 1.6);
    this.topLight.position.set(0.2, 6.6, 0.5);
    this.topLight.target.position.set(0, 0.42, 0);
    this.scene.add(this.topLight);
    this.scene.add(this.topLight.target);

    // 低位冷色补光，勾勒台面与脚垫边缘
    this.coolFill = new THREE.PointLight(0x8fb4ff, 6, 10, 2);
    this.coolFill.position.set(-4.2, 0.7, -3.4);
    this.scene.add(this.coolFill);

    // 底部侧方暖色回光：让机身底缘、脚垫与台面接触处有克制的暖调过渡
    this.warmBounce = new THREE.PointLight(0xffb277, 3.6, 9, 2);
    this.warmBounce.position.set(-2.5, 0.42, 1.9);
    this.scene.add(this.warmBounce);
  }

  _buildEnvironment() {
    // 程序化影棚环境贴图：冷调天光 + 柔和灯箱，让金属倒角拥有克制的反射层次
    const canvas = makeCanvas(1024, 512);
    const g = canvas.getContext('2d');
    const sky = g.createLinearGradient(0, 0, 0, 512);
    sky.addColorStop(0, '#dfe8f6');
    sky.addColorStop(0.46, '#4a5566');
    sky.addColorStop(0.54, '#222834');
    sky.addColorStop(1, '#080a0f');
    g.fillStyle = sky;
    g.fillRect(0, 0, 1024, 512);

    const softbox = (x, y, rx, ry, color, alpha) => {
      g.save();
      g.translate(x, y);
      g.scale(rx, ry);
      const gradient = g.createRadialGradient(0, 0, 0, 0, 0, 1);
      gradient.addColorStop(0, rgba(color, alpha));
      gradient.addColorStop(0.55, rgba(color, alpha * 0.35));
      gradient.addColorStop(1, rgba(color, 0));
      g.fillStyle = gradient;
      g.beginPath();
      g.arc(0, 0, 1, 0, TAU);
      g.fill();
      g.restore();
    };

    softbox(250, 120, 200, 90, '#ffffff', 0.82);
    softbox(760, 130, 150, 72, '#ffe6c2', 0.68);
    softbox(520, 330, 320, 110, '#9cc4ff', 0.36);
    softbox(70, 300, 110, 65, '#ffb46b', 0.26);
    softbox(940, 320, 120, 60, '#d8b4ff', 0.2);

    const envSource = new THREE.CanvasTexture(canvas);
    envSource.mapping = THREE.EquirectangularReflectionMapping;
    envSource.colorSpace = THREE.SRGBColorSpace;
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this._envTarget = pmrem.fromEquirectangular(envSource);
    this.scene.environment = this._envTarget.texture;
    this.scene.environmentIntensity = 0.85;
    envSource.dispose();
    pmrem.dispose();
  }

  _buildFloor() {
    // 深色暗房地面：平滑径向光影衰减 + 低强度环境反射，无可见纹理噪点
    this._floorTexture = createFloorFalloffTexture();
    this.floorMaterial = new THREE.MeshStandardMaterial({
      color: 0x101216,
      roughness: 0.46,
      metalness: 0.38,
      map: this._floorTexture,
      envMapIntensity: 0.5,
    });
    this.floor = new THREE.Mesh(new THREE.CircleGeometry(25.6, 160), this.floorMaterial);
    this.floor.rotation.x = -Math.PI / 2;
    this.floor.position.y = -0.01;
    this.floor.receiveShadow = true;
    this.scene.add(this.floor);

    // 展台圆盘：仅保留低对比的薄台面，边界依靠光影自然过渡
    this.platformMaterial = new THREE.MeshStandardMaterial({
      color: 0x0c0f16,
      roughness: 0.5,
      metalness: 0.42,
      envMapIntensity: 0.5,
    });
    this.platform = new THREE.Mesh(new THREE.CylinderGeometry(2.34, 2.46, 0.04, 160), this.platformMaterial);
    this.platform.position.y = -0.014;
    this.platform.receiveShadow = true;
    this.scene.add(this.platform);

    this.glowTexture = createGlowTexture();
    this.glowMaterial = new THREE.MeshBasicMaterial({
      map: this.glowTexture,
      transparent: true,
      opacity: 0.22,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      color: 0xffcaa0,
    });
    this.floorGlow = new THREE.Mesh(new THREE.PlaneGeometry(9.2, 9.2), this.glowMaterial);
    this.floorGlow.rotation.x = -Math.PI / 2;
    this.floorGlow.position.set(0, 0.012, 0.12);
    this.scene.add(this.floorGlow);

    // 机身与脚垫的柔和接触阴影，压住底盘消除悬浮感
    this._contactShadowTexture = createContactShadowTexture();
    this.contactShadowMaterial = new THREE.MeshBasicMaterial({
      map: this._contactShadowTexture,
      transparent: true,
      opacity: 0.66,
      depthWrite: false,
      color: 0x000000,
    });
    this.contactShadow = new THREE.Mesh(new THREE.PlaneGeometry(4.2, 3.5), this.contactShadowMaterial);
    this.contactShadow.rotation.x = -Math.PI / 2;
    this.contactShadow.position.set(0, 0.02, 0.06);
    this.scene.add(this.contactShadow);

    // 球形暗房天幕：无顶边硬线，360° 旋转时始终包裹空间
    this._backdropTexture = createBackdropTexture(this._env || ENVIRONMENT_PRESETS.studio);
    this.backdropMaterial = new THREE.MeshBasicMaterial({
      map: this._backdropTexture,
      side: THREE.BackSide,
      depthWrite: false,
      depthTest: false,
      toneMapped: true,
      fog: false,
    });
    this.backdrop = new THREE.Mesh(new THREE.SphereGeometry(26, 48, 32), this.backdropMaterial);
    this.backdrop.position.y = 2;
    this.backdrop.rotation.y = Math.PI;
    this.backdrop.renderOrder = -10;
    this.scene.add(this.backdrop);
  }

  _buildPlinth() {
    const root = new THREE.Group();
    this.scene.add(root);
    this.root = root;

    this.plinthMaterial = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.55,
      metalness: 0.14,
    });
    this.plinth = new THREE.Mesh(new RoundedBoxGeometry(3.0, 0.26, 2.3, 5, 0.055), this.plinthMaterial);
    this.plinth.position.y = 0.3;
    this.plinth.castShadow = true;
    this.plinth.receiveShadow = true;
    root.add(this.plinth);

    this.deckMaterial = new THREE.MeshStandardMaterial({
      color: 0xc7a063,
      roughness: 0.36,
      metalness: 0.86,
    });
    // 顶盖面板组：爆炸拆解时整体向上抬起
    this.panelGroup = new THREE.Group();
    root.add(this.panelGroup);

    this.deck = new THREE.Mesh(new RoundedBoxGeometry(2.74, 0.028, 2.04, 4, 0.028), this.deckMaterial);
    this.deck.position.y = 0.444;
    this.deck.castShadow = true;
    this.deck.receiveShadow = true;
    this.deck.userData.part = 'panel';
    this.panelGroup.add(this.deck);
    this._pickables.push(this.deck);

    // 防滑脚垫：爆炸拆解时整体向下分离
    this.footGroup = new THREE.Group();
    root.add(this.footGroup);
    const rubber = new THREE.MeshStandardMaterial({ color: 0x111216, roughness: 0.92, metalness: 0.04 });
    this.footMaterial = rubber;
    const footGeometry = new THREE.CylinderGeometry(0.09, 0.11, 0.18, 22);
    [
      [-1.33, -1.02],
      [1.33, -1.02],
      [-1.33, 1.02],
      [1.33, 1.02],
    ].forEach(([x, z]) => {
      const foot = new THREE.Mesh(footGeometry, rubber);
      foot.position.set(x, 0.09, z);
      foot.castShadow = true;
      foot.receiveShadow = true;
      foot.userData.part = 'feet';
      this.footGroup.add(foot);
      this._pickables.push(foot);
    });

    // 前面板电源灯
    this.ledMaterial = new THREE.MeshStandardMaterial({
      color: 0x1a1a1a,
      emissive: 0xffb15a,
      emissiveIntensity: 1.6,
      roughness: 0.3,
      metalness: 0.2,
    });
    this.led = new THREE.Mesh(new THREE.SphereGeometry(0.018, 16, 16), this.ledMaterial);
    this.led.position.set(1.31, 0.305, 1.155);
    root.add(this.led);

    // 前面板 logo
    this.logoTexture = createLogoTexture();
    this.logoMaterial = new THREE.MeshBasicMaterial({
      map: this.logoTexture,
      transparent: true,
      depthWrite: false,
      toneMapped: false,
      color: 0xc9a05a,
    });
    this.logo = new THREE.Mesh(new THREE.PlaneGeometry(0.74, 0.185), this.logoMaterial);
    this.logo.position.set(0, 0.312, 1.156);
    root.add(this.logo);

    // 氛围灯带
    this.neonMaterials = [];
    this.neonStripGroup = new THREE.Group();
    root.add(this.neonStripGroup);
    const stripGeometryFront = new THREE.BoxGeometry(2.6, 0.012, 0.012);
    const stripGeometrySide = new THREE.BoxGeometry(0.012, 0.012, 1.9);
    const addStrip = (geometry, x, z) => {
      const material = new THREE.MeshStandardMaterial({
        color: 0x101014,
        emissive: 0xff9d3d,
        emissiveIntensity: 1.4,
        roughness: 0.4,
        metalness: 0.2,
      });
      const strip = new THREE.Mesh(geometry, material);
      strip.position.set(x, 0.178, z);
      this.neonMaterials.push(material);
      this.neonStripGroup.add(strip);
    };
    addStrip(stripGeometryFront, 0, 1.152);
    addStrip(stripGeometryFront, 0, -1.152);
    addStrip(stripGeometrySide, 1.497, 0);
    addStrip(stripGeometrySide, -1.497, 0);
  }

  _buildPlatter() {
    this.accentMaterial = new THREE.MeshStandardMaterial({
      color: 0xc9a05a,
      metalness: 0.92,
      roughness: 0.26,
    });
    this.darkMetalMaterial = new THREE.MeshStandardMaterial({
      color: 0x2a2c31,
      metalness: 0.78,
      roughness: 0.34,
    });
    this.chromeMaterial = new THREE.MeshStandardMaterial({
      color: 0xd7dde5,
      metalness: 1,
      roughness: 0.16,
    });

    this.platter = new THREE.Group();
    this.platter.position.set(SPINDLE.x, DECK_TOP, SPINDLE.z);
    this.root.add(this.platter);

    this.sheenTexture = createVinylSheenTexture();

    const edgeTexture = createPlatterEdgeTexture();
    const sideMaterial = new THREE.MeshStandardMaterial({
      map: edgeTexture,
      metalness: 0.88,
      roughness: 0.34,
    });
    const topMaterial = new THREE.MeshStandardMaterial({
      color: 0x3c4048,
      metalness: 0.9,
      roughness: 0.28,
    });
    const bottomMaterial = new THREE.MeshStandardMaterial({
      color: 0x14161a,
      metalness: 0.6,
      roughness: 0.5,
    });
    this.platterMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.83, 0.83, 0.09, 96), [
      sideMaterial,
      topMaterial,
      bottomMaterial,
    ]);
    this.platterMesh.position.y = 0.045;
    this.platterMesh.castShadow = true;
    this.platterMesh.receiveShadow = true;
    this.platterMesh.userData.part = 'platter';
    this.platter.add(this.platterMesh);
    this._pickables.push(this.platterMesh);
    this.platterMaterials = [sideMaterial, topMaterial, bottomMaterial];

    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.828, 0.011, 12, 140), this.accentMaterial);
    rim.rotation.x = Math.PI / 2;
    rim.position.y = 0.088;
    this.platter.add(rim);

    // 橡胶唱片垫
    this.matMaterial = new THREE.MeshStandardMaterial({ color: 0x14151a, roughness: 0.96, metalness: 0.02 });
    this.matMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.775, 0.775, 0.004, 96), this.matMaterial);
    this.matMesh.position.y = 0.0935;
    this.matMesh.receiveShadow = true;
    this.matMesh.userData.part = 'platter';
    this.platter.add(this.matMesh);

    // 铝盘外圈频闪测速点
    const dotGeometry = new THREE.BoxGeometry(0.016, 0.004, 0.009);
    const dotMaterial = new THREE.MeshStandardMaterial({
      color: 0xe9e3d6,
      metalness: 0.35,
      roughness: 0.35,
      emissive: 0x2a1c08,
      emissiveIntensity: 0.6,
    });
    const dots = new THREE.InstancedMesh(dotGeometry, dotMaterial, 72);
    const matrix = new THREE.Matrix4();
    const quaternion = new THREE.Quaternion();
    const euler = new THREE.Euler();
    const position = new THREE.Vector3();
    const scale = new THREE.Vector3(1, 1, 1);
    for (let i = 0; i < 72; i += 1) {
      const angle = (i / 72) * Math.PI * 2;
      position.set(Math.cos(angle) * 0.797, 0.091, Math.sin(angle) * 0.797);
      euler.set(0, -angle, 0);
      quaternion.setFromEuler(euler);
      matrix.compose(position, quaternion, scale);
      dots.setMatrixAt(i, matrix);
    }
    dots.instanceMatrix.needsUpdate = true;
    this.platter.add(dots);

    // 唱机主轴：固定在唱盘上，不随碟片飞出
    const spindle = new THREE.Mesh(new THREE.CylinderGeometry(0.021, 0.021, 0.075, 20), this.chromeMaterial);
    spindle.position.y = 0.045;
    this.platter.add(spindle);
    const spindleCap = new THREE.Mesh(new THREE.SphereGeometry(0.026, 18, 12), this.chromeMaterial);
    spindleCap.position.y = 0.083;
    spindleCap.scale.y = 0.55;
    this.platter.add(spindleCap);

    // 中心装配基准轴线：拆解时显隐，强调装配秩序
    this._axisMaterial = new THREE.MeshBasicMaterial({
      color: 0xffd7a3,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
    });
    this._axisGroup = new THREE.Group();
    this._axisGroup.position.set(SPINDLE.x, 0, SPINDLE.z);
    const axisLine = new THREE.Mesh(new THREE.CylinderGeometry(0.0032, 0.0032, 3.3, 8), this._axisMaterial);
    axisLine.position.y = 1.95;
    this._axisGroup.add(axisLine);
    [0.62, 1.05, 1.5, 1.95, 2.4].forEach((y) => {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.075, 0.0024, 8, 40), this._axisMaterial);
      ring.rotation.x = Math.PI / 2;
      ring.position.y = y;
      this._axisGroup.add(ring);
    });
    this._axisGroup.visible = false;
    this.root.add(this._axisGroup);

    // 一曲一碟：两片独立唱片载体，一片在唱盘上（active），一片备用（idle）
    this.grooveTexture = createGrooveTexture();
    this._activeDisc = this._createDisc();
    this._idleDisc = this._createDisc();
    this.root.add(this._activeDisc);
    this.root.add(this._idleDisc);
    this._placeDisc(this._activeDisc, DISC_DECK, 1);
    this._placeDisc(this._idleDisc, DISC_SHELF, SHELF_SCALE);
    this._idleDisc.visible = false;
    this.record = this._activeDisc; // 兼容引用：指向当前唱盘上的唱片

    // 放置引导光圈（拖拽唱片时提示可放入）
    this.dropRingMaterial = new THREE.MeshBasicMaterial({
      map: this.glowTexture,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      color: 0xffd7a3,
    });
    this.dropRing = new THREE.Mesh(new THREE.RingGeometry(0.78, 1.06, 72), this.dropRingMaterial);
    this.dropRing.rotation.x = -Math.PI / 2;
    this.dropRing.position.set(SPINDLE.x, DECK_TOP + 0.022, SPINDLE.z);
    this.dropRing.visible = false;
    this.root.add(this.dropRing);
  }

  /* 生成一片可独立飞行的黑胶（含正 / 反两面贴纸） */
  _createDisc() {
    const discRoot = new THREE.Group();
    const spin = new THREE.Group();
    discRoot.add(spin);

    const vinylMaterial = new THREE.MeshPhysicalMaterial({
      color: 0x0b0b0e,
      roughness: 0.34,
      metalness: 0.05,
      clearcoat: 1,
      clearcoatRoughness: 0.22,
      bumpMap: this.grooveTexture,
      bumpScale: 0.0024,
      roughnessMap: this.grooveTexture,
      transparent: true,
    });
    const recordMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.78, 0.78, 0.012, 128), vinylMaterial);
    recordMesh.castShadow = true;
    recordMesh.receiveShadow = true;
    recordMesh.userData.pick = 'disc';
    recordMesh.userData.part = 'disc';
    spin.add(recordMesh);
    this._pickables.push(recordMesh);

    // 盘面扇形高光：随唱片旋转呈现细腻反光
    const sheenMaterial = new THREE.MeshBasicMaterial({
      map: this.sheenTexture,
      transparent: true,
      opacity: 0.16,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
    });
    const sheen = new THREE.Mesh(new THREE.CircleGeometry(0.77, 96), sheenMaterial);
    sheen.rotation.x = -Math.PI / 2;
    sheen.position.y = 0.0062;
    spin.add(sheen);

    const topMaterial = new THREE.MeshStandardMaterial({ roughness: 0.72, metalness: 0.04, transparent: true });
    const labelTop = new THREE.Mesh(new THREE.CircleGeometry(0.275, 72), topMaterial);
    labelTop.rotation.x = -Math.PI / 2;
    labelTop.position.y = 0.0072;
    spin.add(labelTop);

    const bottomMaterial = new THREE.MeshStandardMaterial({ roughness: 0.72, metalness: 0.04, transparent: true });
    const labelBottom = new THREE.Mesh(new THREE.CircleGeometry(0.275, 72), bottomMaterial);
    labelBottom.rotation.x = Math.PI / 2;
    labelBottom.position.y = -0.0072;
    spin.add(labelBottom);

    discRoot.userData = {
      spin,
      recordMesh,
      labelTop,
      labelBottom,
      vinylMaterial,
      topMaterial,
      bottomMaterial,
      texA: null,
      texB: null,
      side: 'A',
    };
    return discRoot;
  }

  _placeDisc(disc, vec, scale = 1) {
    if (!disc) return;
    disc.position.copy(vec);
    disc.scale.setScalar(scale);
  }

  /* 把一套唱片外观应用到指定碟片（盘面材质 + 正反贴纸） */
  _styleDisc(disc, record = {}) {
    if (!disc) return;
    const ud = disc.userData;
    const finish = ['black', 'color', 'metal'].includes(record.finish) ? record.finish : 'black';
    applyVinylFinish(ud.vinylMaterial, finish, record.color);
    ud.vinylMaterial.userData.baseOpacity = ud.vinylMaterial.opacity;
    const style = record.stickerStyle || 'label';
    const stickerColor = record.stickerColor || '#d9a85a';
    const image = record.image || null;
    if (ud.texA) ud.texA.dispose();
    if (ud.texB) ud.texB.dispose();
    ud.texA = createLabelTexture(style, stickerColor, image, 'A');
    ud.texB = createLabelTexture(style, stickerColor, image, 'B');
    ud.topMaterial.map = ud.texA;
    ud.topMaterial.needsUpdate = true;
    ud.bottomMaterial.map = ud.texB;
    ud.bottomMaterial.needsUpdate = true;
  }

  _setDiscSide(disc, side) {
    if (!disc) return;
    const resolved = side === 'B' ? 'B' : 'A';
    disc.userData.side = resolved;
    disc.rotation.x = resolved === 'B' ? Math.PI : 0;
  }

  /* 给碟片做整体透明度淡入 / 淡出（飞入飞出唱片架时使用） */
  _setDiscOpacity(disc, value) {
    const v = clamp(Number(value) || 0, 0, 1);
    const ud = disc && disc.userData;
    if (!ud) return;
    [ud.vinylMaterial, ud.topMaterial, ud.bottomMaterial].forEach((material) => {
      if (!material) return;
      const base = Number.isFinite(material.userData.baseOpacity) ? material.userData.baseOpacity : 1;
      const target = base * v;
      material.opacity = target;
      const needTransparent = target < 0.999;
      if (material.transparent !== needTransparent) {
        material.transparent = needTransparent;
        material.needsUpdate = true;
      }
      material.depthWrite = target > 0.6;
    });
  }

  _buildTonearm() {
    this.armGroup = new THREE.Group();
    this.armGroup.position.set(PIVOT.x, PIVOT_Y, PIVOT.z);
    this.root.add(this.armGroup);

    // 静态底座
    const baseColumn = new THREE.Mesh(
      new THREE.CylinderGeometry(0.075, 0.105, 0.332, 28),
      this.darkMetalMaterial
    );
    baseColumn.position.y = -0.166;
    baseColumn.castShadow = true;
    baseColumn.receiveShadow = true;
    this.armGroup.add(baseColumn);

    const basePlate = new THREE.Mesh(new THREE.CylinderGeometry(0.145, 0.155, 0.022, 32), this.accentMaterial);
    basePlate.position.y = -0.326;
    basePlate.castShadow = true;
    this.armGroup.add(basePlate);

    this.armYaw = new THREE.Group();
    this.armYaw.rotation.y = REST_YAW;
    this.armGroup.add(this.armYaw);

    this.armLift = new THREE.Group();
    this.armLift.rotation.z = this._lift;
    this.armYaw.add(this.armLift);

    // 转轴
    const pivotJoint = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.095, 24), this.chromeMaterial);
    pivotJoint.position.y = 0.012;
    pivotJoint.castShadow = true;
    this.armLift.add(pivotJoint);

    // 配重锤
    const counterWeight = new THREE.Mesh(
      new THREE.CylinderGeometry(0.078, 0.078, 0.14, 28),
      this.darkMetalMaterial
    );
    counterWeight.rotation.z = Math.PI / 2;
    counterWeight.position.set(-0.255, -0.005, 0);
    counterWeight.castShadow = true;
    this.armLift.add(counterWeight);
    const counterRing = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.018, 28), this.accentMaterial);
    counterRing.rotation.z = Math.PI / 2;
    counterRing.position.set(-0.318, -0.005, 0);
    this.armLift.add(counterRing);

    // 直管唱臂
    const straightTube = new THREE.Mesh(
      new THREE.CylinderGeometry(0.013, 0.013, 1.16, 14),
      this.accentMaterial
    );
    straightTube.rotation.z = Math.PI / 2;
    straightTube.position.set(0.52, 0, 0);
    straightTube.castShadow = true;
    this.straightTube = straightTube;

    // S 型弯管
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0.02, 0, 0),
      new THREE.Vector3(0.3, 0, 0.018),
      new THREE.Vector3(0.62, 0, 0.095),
      new THREE.Vector3(0.88, 0, -0.02),
      new THREE.Vector3(1.1, 0, 0),
    ]);
    const sTube = new THREE.Mesh(new THREE.TubeGeometry(curve, 72, 0.013, 10, false), this.accentMaterial);
    sTube.castShadow = true;
    this.sTube = sTube;

    this.armLift.add(straightTube);
    this.armLift.add(sTube);
    sTube.visible = false;

    // 唱头壳与唱针
    this.headshell = new THREE.Group();
    this.headshell.position.set(1.055, -0.072, 0);
    this.armLift.add(this.headshell);

    const shell = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.045, 0.11), this.darkMetalMaterial);
    shell.rotation.z = -0.16;
    shell.castShadow = true;
    this.headshell.add(shell);

    const cartridge = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.058, 0.075), this.chromeMaterial);
    cartridge.position.set(0.068, -0.052, 0);
    cartridge.rotation.z = -0.16;
    cartridge.castShadow = true;
    this.headshell.add(cartridge);

    const stylus = new THREE.Mesh(new THREE.ConeGeometry(0.013, 0.055, 12), this.chromeMaterial);
    stylus.position.set(0.115, -0.128, 0);
    stylus.rotation.z = Math.PI;
    this.headshell.add(stylus);

    // 唱臂拾取代理：不可见，覆盖配重锤到唱头，用于鼠标点击播放 / 暂停
    const armHit = new THREE.Mesh(
      new THREE.BoxGeometry(1.54, 0.32, 0.3),
      new THREE.MeshBasicMaterial({ visible: false })
    );
    armHit.position.set(0.42, -0.04, 0);
    armHit.userData.part = 'bearing';
    this.armLift.add(armHit);
    this._armHit = armHit;
    this._pickables.push(armHit);

    // 唱臂底座精密轴承环（拆解时随唱臂抬升露出）
    this.bearingMaterial = new THREE.MeshStandardMaterial({ color: 0xd9b06a, metalness: 0.96, roughness: 0.18 });
    const bearingRing = new THREE.Mesh(new THREE.TorusGeometry(0.092, 0.011, 12, 44), this.bearingMaterial);
    bearingRing.rotation.x = Math.PI / 2;
    bearingRing.position.y = -0.3;
    bearingRing.userData.part = 'bearing';
    this.armGroup.add(bearingRing);
    const ballGeometry = new THREE.SphereGeometry(0.0125, 10, 8);
    for (let i = 0; i < 12; i += 1) {
      const angle = (i / 12) * Math.PI * 2;
      const ball = new THREE.Mesh(ballGeometry, this.bearingMaterial);
      ball.position.set(Math.cos(angle) * 0.092, -0.3, Math.sin(angle) * 0.092);
      this.armGroup.add(ball);
    }

    // 唱臂托架（依归位角计算位置，随顶盖一起抬升）
    const restX = PIVOT.x + ARM_LEN * 0.86 * Math.cos(REST_YAW);
    const restZ = PIVOT.z - ARM_LEN * 0.86 * Math.sin(REST_YAW);
    const restPost = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.028, 0.3, 16), this.darkMetalMaterial);
    restPost.position.set(restX, DECK_TOP + 0.15, restZ);
    restPost.castShadow = true;
    this.panelGroup.add(restPost);
    const restCradle = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.022, 0.11), this.accentMaterial);
    restCradle.position.set(restX, DECK_TOP + 0.305, restZ);
    restCradle.castShadow = true;
    this.panelGroup.add(restCradle);
  }

  _buildControls() {
    // 转速按键
    const buttonGeometry = new THREE.CylinderGeometry(0.056, 0.06, 0.026, 28);
    const buttonSide = new THREE.MeshStandardMaterial({ color: 0x191b20, metalness: 0.7, roughness: 0.3 });
    const makeButton = (label, rpm, x, z) => {
      const topTexture = createButtonTexture(label);
      const top = new THREE.MeshStandardMaterial({ map: topTexture, metalness: 0.35, roughness: 0.42 });
      const mesh = new THREE.Mesh(buttonGeometry, [buttonSide, top, buttonSide]);
      mesh.position.set(x, DECK_TOP + 0.013, z);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.userData.rpm = rpm;
      mesh.userData.part = 'panel';
      this.panelGroup.add(mesh);
      this._pickables.push(mesh);

      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.062, 0.0035, 8, 32), this.accentMaterial);
      ring.rotation.x = Math.PI / 2;
      ring.position.set(x, DECK_TOP + 0.001, z);
      this.panelGroup.add(ring);
    };
    makeButton('33', 33.33, 0.72, 0.85);
    makeButton('45', 45, 0.94, 0.85);

    // 实体旋钮
    const knobGeometry = new THREE.CylinderGeometry(0.062, 0.07, 0.055, 32);
    const makeKnob = (x, z) => {
      const knob = new THREE.Mesh(knobGeometry, this.darkMetalMaterial);
      knob.position.set(x, DECK_TOP + 0.028, z);
      knob.castShadow = true;
      knob.receiveShadow = true;
      this.panelGroup.add(knob);

      const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.048, 0.01, 32), this.accentMaterial);
      cap.position.set(x, DECK_TOP + 0.06, z);
      this.panelGroup.add(cap);

      const marker = new THREE.Mesh(new THREE.BoxGeometry(0.008, 0.006, 0.046), this.accentMaterial);
      marker.position.set(x, DECK_TOP + 0.066, z + 0.02);
      this.panelGroup.add(marker);
    };
    makeKnob(-1.2, 0.82);
    makeKnob(-1.2, 0.56);
  }

  _buildCover() {
    this.coverGroup = new THREE.Group();
    this.coverGroup.position.set(0, 0.435, -1.16);
    this.root.add(this.coverGroup);

    const width = 3.04;
    const height = 0.55;
    const depth = 2.36;
    const sheet = 0.022; // 亚克力板材厚度
    const bevel = 0.009; // 边缘倒角半径

    // 高通透亚克力：双面可见、低不透明度，兼顾无缺面与不发白雾
    const glass = new THREE.MeshPhysicalMaterial({
      color: 0xf3f8fc,
      transparent: true,
      opacity: 0.042,
      roughness: 0.06,
      metalness: 0,
      clearcoat: 0.38,
      clearcoatRoughness: 0.1,
      specularIntensity: 0.36,
      envMapIntensity: 0.68,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.coverGlassMaterial = glass;

    // 用带倒角的薄板拼出有厚度的罩体（顶板 + 侧板 + 前板，底部敞开）
    const addPanel = (w, h, d, x, y, z) => {
      const radius = Math.min(bevel, w / 2 - 0.001, h / 2 - 0.001, d / 2 - 0.001);
      const mesh = new THREE.Mesh(new RoundedBoxGeometry(w, h, d, 3, radius), glass);
      mesh.position.set(x, y, z);
      mesh.userData.part = 'cover';
      mesh.userData.pick = 'cover';
      this.coverGroup.add(mesh);
      this._pickables.push(mesh);
      return mesh;
    };

    addPanel(width, sheet, depth, 0, height - sheet / 2, depth / 2);
    addPanel(sheet, height - sheet, depth, -width / 2 + sheet / 2, (height - sheet) / 2, depth / 2);
    addPanel(sheet, height - sheet, depth, width / 2 - sheet / 2, (height - sheet) / 2, depth / 2);
    addPanel(width - sheet * 2, height - sheet, sheet, 0, (height - sheet) / 2, depth - sheet / 2);
    // 铰链侧背板：补齐后侧盖板，避免侧后方视角缺面
    addPanel(width - sheet * 2, height - sheet, sheet, 0, (height - sheet) / 2, sheet / 2);

    // 铰链
    const hingeGeometry = new THREE.CylinderGeometry(0.022, 0.022, 0.12, 16);
    [-1.1, 1.1].forEach((x) => {
      const hinge = new THREE.Mesh(hingeGeometry, this.chromeMaterial);
      hinge.rotation.z = Math.PI / 2;
      hinge.position.set(x, 0.435, -1.165);
      this.root.add(hinge);
    });
  }

  /* ---------------- 内部机械结构（爆炸拆解时升起露出） ---------------- */
  _buildMechanics() {
    const mech = new THREE.Group();
    this.mechGroup = mech;
    this.root.add(mech);

    this.motorMaterial = new THREE.MeshStandardMaterial({ color: 0xb8894a, metalness: 0.92, roughness: 0.3 });
    this.pulleyMaterial = new THREE.MeshStandardMaterial({ color: 0xd8dde4, metalness: 1, roughness: 0.18 });
    this.beltMaterial = new THREE.MeshStandardMaterial({ color: 0x1a1b1f, metalness: 0.1, roughness: 0.85 });
    this.pcbMaterial = new THREE.MeshStandardMaterial({
      color: 0x1f3b33,
      metalness: 0.28,
      roughness: 0.62,
      emissive: 0x0a1c17,
      emissiveIntensity: 0.5,
    });

    // 马达组（黄铜外壳 + 皮带轮）
    const motor = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.11, 0.17, 28), this.motorMaterial);
    motor.position.set(SPINDLE.x + 0.56, 0.265, SPINDLE.z + 0.34);
    motor.castShadow = true;
    motor.userData.part = 'motor';
    mech.add(motor);
    this.motorMesh = motor;
    this._pickables.push(motor);

    const pulley = new THREE.Mesh(new THREE.CylinderGeometry(0.062, 0.07, 0.045, 24), this.pulleyMaterial);
    pulley.position.set(SPINDLE.x + 0.56, 0.372, SPINDLE.z + 0.34);
    pulley.userData.part = 'motor';
    mech.add(pulley);

    // 传动皮带与副转盘
    const belt = new THREE.Mesh(new THREE.TorusGeometry(0.6, 0.006, 8, 96), this.beltMaterial);
    belt.rotation.x = Math.PI / 2;
    belt.position.set(SPINDLE.x, 0.4, SPINDLE.z);
    mech.add(belt);
    const subPlatter = new THREE.Mesh(new THREE.CylinderGeometry(0.56, 0.56, 0.022, 72), this.pulleyMaterial);
    subPlatter.position.set(SPINDLE.x, 0.398, SPINDLE.z);
    mech.add(subPlatter);

    // 音频电路板与配重块
    const pcb = new THREE.Mesh(new THREE.BoxGeometry(0.66, 0.016, 0.42), this.pcbMaterial);
    pcb.position.set(-0.62, 0.25, 0.52);
    pcb.rotation.y = 0.18;
    pcb.userData.part = 'pcb';
    mech.add(pcb);
    this.pcbMesh = pcb;
    this._pickables.push(pcb);
    const chipMaterial = new THREE.MeshStandardMaterial({ color: 0x0e1214, metalness: 0.4, roughness: 0.5 });
    [
      [-0.75, 0.262, 0.46],
      [-0.56, 0.262, 0.58],
      [-0.66, 0.262, 0.4],
    ].forEach(([x, y, z], i) => {
      const chip = new THREE.Mesh(new THREE.BoxGeometry(i === 1 ? 0.1 : 0.07, 0.026, 0.06), chipMaterial);
      chip.position.set(x, y, z);
      chip.rotation.y = 0.18;
      mech.add(chip);
    });

    const weight = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.12, 26), this.darkMetalMaterial);
    weight.position.set(0.86, 0.27, -0.56);
    mech.add(weight);

    // 减震弹簧脚垫结构
    const springGeometry = new THREE.TorusGeometry(0.035, 0.009, 8, 20);
    [
      [-1.33, -1.02],
      [1.33, -1.02],
      [-1.33, 1.02],
      [1.33, 1.02],
    ].forEach(([x, z]) => {
      for (let i = 0; i < 3; i += 1) {
        const coil = new THREE.Mesh(springGeometry, this.pulleyMaterial);
        coil.rotation.x = Math.PI / 2;
        coil.position.set(x, 0.19 + i * 0.028, z);
        mech.add(coil);
      }
      const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.1, 10), this.pulleyMaterial);
      rod.position.set(x, 0.23, z);
      mech.add(rod);
    });

    // 中心黄铜轴套
    const bushing = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.092, 0.24, 32), this.motorMaterial);
    bushing.position.set(SPINDLE.x, 0.3, SPINDLE.z);
    bushing.userData.part = 'motor';
    mech.add(bushing);

    // 马达安装支架与散热片
    [-0.09, 0.09].forEach((offset) => {
      const bracket = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.15, 0.2), this.darkMetalMaterial);
      bracket.position.set(SPINDLE.x + 0.56 + offset, 0.26, SPINDLE.z + 0.34);
      mech.add(bracket);
    });
    for (let i = 0; i < 5; i += 1) {
      const fin = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.11, 0.16), this.pulleyMaterial);
      fin.position.set(SPINDLE.x + 0.69, 0.27, SPINDLE.z + 0.34 - 0.06 + i * 0.03);
      mech.add(fin);
    }

    // 电源变压器与内部走线
    const transformer = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.1, 0.2), this.darkMetalMaterial);
    transformer.position.set(-0.98, 0.26, 0.18);
    transformer.userData.part = 'pcb';
    mech.add(transformer);
    const cableMaterial = new THREE.MeshStandardMaterial({ color: 0x2a1518, roughness: 0.8, metalness: 0.05 });
    [-0.1, 0, 0.12].forEach((offset, i) => {
      const cable = new THREE.Mesh(new THREE.TorusGeometry(0.12 + i * 0.02, 0.007, 6, 24, Math.PI * 0.85), cableMaterial);
      cable.rotation.set(Math.PI / 2, 0, 0.4 + offset);
      cable.position.set(-0.7, 0.3 + i * 0.012, 0.42 + offset);
      mech.add(cable);
    });

    // 内部金属横梁
    [0.42, -0.42].forEach((z) => {
      const beam = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.02, 0.05), this.darkMetalMaterial);
      beam.position.set(0, 0.408, z);
      mech.add(beam);
    });

    // 电路板指示灯
    const ledColors = [0x51f0a8, 0xffb15a, 0x6fb4ff];
    ledColors.forEach((color, i) => {
      const material = new THREE.MeshStandardMaterial({
        color: 0x101010,
        emissive: color,
        emissiveIntensity: 1.6,
        roughness: 0.4,
      });
      const dot = new THREE.Mesh(new THREE.SphereGeometry(0.008, 8, 8), material);
      dot.position.set(-0.48 + i * 0.03, 0.264, 0.62);
      mech.add(dot);
    });
  }

  /* ---------------- 部件悬停标注与高亮 ---------------- */
  _initParts() {
    this._partMatMap = new Map([
      ['motor', () => [this.motorMaterial, this.pulleyMaterial, this.beltMaterial]],
      ['platter', () => [...this.platterMaterials, this.matMaterial]],
      ['panel', () => [this.deckMaterial]],
      ['feet', () => [this.footMaterial]],
      ['pcb', () => [this.pcbMaterial]],
      ['bearing', () => [this.bearingMaterial]],
      [
        'disc',
        () => {
          const d = this._activeDisc;
          return d ? [d.userData.vinylMaterial, d.userData.topMaterial, d.userData.bottomMaterial] : [];
        },
      ],
      ['cover', () => [this.coverGlassMaterial]],
    ]);
    this._partInfo = {
      motor: { name: '直流驱动马达组', desc: '黄铜皮带轮 · 双轴承减震' },
      platter: { name: '压铸铝转盘 · 橡胶垫', desc: 'CNC 车削 · 频闪测速刻度' },
      panel: { name: '铝合金顶盖面板', desc: '阳极氧化 · 拉丝工艺' },
      feet: { name: '减震脚垫', desc: '丁腈橡胶 · 弹簧悬浮' },
      pcb: { name: '音频电路板', desc: '低噪声供电 · 分立式唱放' },
      bearing: { name: '唱臂轴承座', desc: '双列滚珠 · 低摩擦枢轴' },
      disc: { name: '黑胶唱片', desc: '12 英寸 · 33⅓ RPM' },
      cover: { name: '亚克力防尘罩', desc: '高透光 · 菲涅尔边缘' },
    };
    this._hoverPart = null;
  }

  _applyPartHighlight(key) {
    if (this._hoverPart === key) return;
    const restore = (materials) => {
      materials.forEach((material) => {
        if (!material || material.userData._baseEmissive === undefined || !material.emissive) return;
        material.emissive.setHex(material.userData._baseEmissive);
        material.emissiveIntensity = material.userData._baseEmissiveIntensity;
      });
    };
    if (this._hoverPart && this._partMatMap.has(this._hoverPart)) {
      restore(this._partMatMap.get(this._hoverPart)());
    }
    this._hoverPart = key && this._partMatMap.has(key) ? key : null;
    if (this._hoverPart) {
      this._partMatMap.get(this._hoverPart)().forEach((material) => {
        if (!material || !material.emissive) return;
        if (material.userData._baseEmissive === undefined) {
          material.userData._baseEmissive = material.emissive.getHex();
          material.userData._baseEmissiveIntensity = material.emissiveIntensity ?? 1;
        }
        material.emissive.setHex(0xffb985);
        material.emissiveIntensity = Math.max(0.32, (material.userData._baseEmissiveIntensity || 1) * 0.65);
      });
    }
  }

  /* ---------------- 爆炸拆解控制 ---------------- */
  setExplode(value) {
    this._explodeTarget = clamp(Number(value) || 0, 0, 1);
    if (this._explodeTarget < 0.05) {
      this._applyPartHighlight(null);
      this.onPartHover(null, 0, 0);
    }
  }

  getExplode() {
    return this._explode;
  }

  isExploded() {
    return this._explodeTarget > 0.04 || this._explode > 0.04;
  }

  _applyExplode(e) {
    if (!e && this._explodeApplied === false) return;
    this._explodeApplied = e > 0.0005;
    if (this.root) this.root.position.y = 0.16 * e;
    if (this.panelGroup) this.panelGroup.position.y = 0.34 * e;
    if (this.mechGroup) this.mechGroup.position.y = 0.3 * e;
    if (this.footGroup) this.footGroup.position.y = -0.2 * e;
    if (this.platter) this.platter.position.y = DECK_TOP + 0.62 * e;
    if (this.armGroup) {
      this.armGroup.position.set(PIVOT.x + 0.42 * e, PIVOT_Y + 0.5 * e, PIVOT.z + 0.2 * e);
      this.armGroup.rotation.y = 0.2 * e;
      this.armGroup.rotation.z = 0.05 * e;
    }
    if (this.coverGroup) {
      this.coverGroup.position.set(0, 0.435 + 0.82 * e, -1.16 - 0.5 * e);
    }
    this._coverExplodeTilt = -0.32 * e;
    if (this._axisMaterial) {
      this._axisMaterial.opacity = 0.42 * e;
      this._axisGroup.visible = e > 0.012;
    }
    // 唱片悬浮最高层（仅在静止状态下手动偏移，避免干扰换碟动画）
    if (this._activeDisc && this._discPresent && this._discState === 'idle') {
      this._activeDisc.position.y = DISC_DECK.y + 0.98 * e;
    }
  }

  /* ---------------- 对外设置 ---------------- */
  setBodyStyle(key) {
    const style = BODY_STYLES[key] || BODY_STYLES.walnut;
    this._body = style;
    this._bodyKey = style.key;

    let texture;
    if (style.texture === 'metal') texture = createMetalTexture(style.wood);
    else if (style.texture === 'matte') texture = createMatteTexture(style.wood);
    else texture = createWoodTexture(style.wood);

    if (this._plinthTexture) this._plinthTexture.dispose();
    this._plinthTexture = texture;

    this.plinthMaterial.map = texture;
    this.plinthMaterial.color.set(0xffffff);
    this.plinthMaterial.metalness = style.metalness;
    this.plinthMaterial.roughness = style.roughness;
    this.plinthMaterial.needsUpdate = true;

    this.deckMaterial.color.set(style.deckColor);
    this.deckMaterial.metalness = style.deckMetalness;
    this.deckMaterial.roughness = style.deckRoughness;

    this.accentMaterial.color.set(style.accent);
    this.logoMaterial.color.set(style.accent);
    this.ledMaterial.emissive.set(style.led);
    this.neonMaterials.forEach((material) => material.emissive.set(style.neon));
  }

  setRecordStyle(key, color) {
    const disc = this._activeDisc;
    if (!disc) return;
    this._recordFinish = ['black', 'color', 'metal'].includes(key) ? key : 'black';
    if (typeof color === 'string') this._recordColor = color;
    applyVinylFinish(disc.userData.vinylMaterial, this._recordFinish, this._recordColor);
  }

  setArmType(type) {
    const isS = type === 's';
    this.straightTube.visible = !isS;
    this.sTube.visible = isS;
  }

  setSticker({ style = 'label', color = '#d9a85a', image = null, side } = {}) {
    this._sticker = { style, color, image };
    const disc = this._activeDisc;
    if (!disc) return;
    const ud = disc.userData;
    if (ud.texA) ud.texA.dispose();
    if (ud.texB) ud.texB.dispose();
    ud.texA = createLabelTexture(style, color, image, 'A');
    ud.texB = createLabelTexture(style, color, image, 'B');
    ud.topMaterial.map = ud.texA;
    ud.topMaterial.needsUpdate = true;
    ud.bottomMaterial.map = ud.texB;
    ud.bottomMaterial.needsUpdate = true;
    if (side) this._setDiscSide(disc, side);
  }

  /* ---------------- 一曲一碟：面向外部的唱片接口 ---------------- */
  /* 直接为当前唱盘上的唱片套用一整套外观 */
  setDiscAppearance(record = {}) {
    const disc = this._activeDisc;
    if (!disc) return;
    this._styleDisc(disc, {
      finish: record.finish,
      color: record.color,
      stickerStyle: record.stickerStyle,
      stickerColor: record.stickerColor,
      image: record.image,
    });
    this._recordFinish = ['black', 'color', 'metal'].includes(record.finish) ? record.finish : 'black';
    if (typeof record.color === 'string') this._recordColor = record.color;
    const side = record.side === 'B' ? 'B' : 'A';
    this._discSide = side;
    this._setDiscSide(disc, side);
  }

  /* 拖拽上盘的放置引导光圈 */
  setDropHint(visible) {
    this._dropHint = Boolean(visible);
    if (this.dropRing) this.dropRing.visible = this._dropHint;
  }

  /* 外部锁定 / 恢复相机（拖拽唱片时避免误旋转） */
  setControlsEnabled(enabled) {
    const next = Boolean(enabled);
    this.controls.enabled = next;
    if (next && this._camActive) this._camActive = false;
  }

  /* ---------------- 右侧唱片架 ↔ 3D 空间锚点 ---------------- */
  /* 记录某个曲目条目在视口中的锚点（左缘居中 + 槽位内点），换算在唱盘平面完成 */
  setShelfAnchor(id, point) {
    if (!id) return;
    if (!point || !Number.isFinite(point.x) || !Number.isFinite(point.y)) {
      this._shelfAnchors.delete(id);
      return;
    }
    this._shelfAnchors.set(id, {
      x: point.x,
      y: point.y,
      slotX: Number.isFinite(point.slotX) ? point.slotX : point.x,
    });
  }

  clearShelfAnchors() {
    this._shelfAnchors.clear();
  }

  /* 记录当前唱盘上的曲目 id，退碟时用它找回对应架子条目 */
  setActiveTrack(id) {
    this._activeTrackId = id || null;
  }

  /* 把架子上条目的视口锚点投影到唱盘高度平面：edge = 左缘交接点，slot = 面板内槽位点 */
  _anchorWorld(id, planeY = RECORD_Y, mode = 'edge') {
    const point = id ? this._shelfAnchors.get(id) : null;
    if (!point) return null;
    const x = mode === 'slot' ? point.slotX : point.x;
    const hit = this._pointerToDeckPlane(x, point.y, planeY);
    if (!hit) return null;
    // 安全边界：避免低角度时投影点落到极远处
    const dx = hit.x - SPINDLE.x;
    const dz = hit.z - SPINDLE.z;
    const dist = Math.hypot(dx, dz);
    const maxDist = 6.5;
    if (dist > maxDist) {
      hit.x = SPINDLE.x + (dx / dist) * maxDist;
      hit.z = SPINDLE.z + (dz / dist) * maxDist;
    }
    return hit;
  }

  /* 计算本次换碟的退碟 / 进碟锚点与弧线控制点 */
  _prepareAnchors(meta = {}) {
    const ejectEdge = this._anchorWorld(this._activeTrackId, RECORD_Y, 'edge');
    const ejectSlot = this._anchorWorld(this._activeTrackId, RECORD_Y, 'slot');
    this._ejectAnchor.copy(ejectEdge || DISC_SHELF);
    this._ejectSlot.copy(ejectSlot || this._ejectAnchor);
    this._ejectCtrl.lerpVectors(DISC_LIFT, this._ejectAnchor, 0.5);
    this._ejectCtrl.y = Math.max(DISC_LIFT.y, this._ejectAnchor.y) + 0.42;

    this._insertFromDrop = Number.isFinite(meta.dropClientX) && Number.isFinite(meta.dropClientY);
    if (this._insertFromDrop) {
      // 从松手位置接力：投影到唱盘上方平面，直接对准主轴落下
      const drop = this._pointerToDeckPlane(meta.dropClientX, meta.dropClientY, DISC_ABOVE.y);
      this._insertAnchor.copy(drop || DISC_ABOVE);
      this._insertSlot.copy(this._insertAnchor);
    } else {
      const insertEdge = this._anchorWorld(meta.id, RECORD_Y, 'edge');
      const insertSlot = this._anchorWorld(meta.id, RECORD_Y, 'slot');
      this._insertAnchor.copy(insertEdge || DISC_SHELF);
      this._insertSlot.copy(insertSlot || this._insertAnchor);
    }
    this._insertCtrl.lerpVectors(this._insertAnchor, DISC_ABOVE, 0.55);
    this._insertCtrl.y = Math.max(this._insertAnchor.y, DISC_ABOVE.y) + 0.85;
  }

  /* 当前碟片状态：idle / changing / flipping / dragging / removing / returning */
  discState() {
    return this._discState;
  }

  /* 唱盘上是否有唱片 */
  hasDisc() {
    return Boolean(this._discPresent);
  }

  /* 换碟：完整物理序列 ①准备 → ②退碟 → ③进碟 → ④落针 */
  changeDisc(record, meta = {}) {
    this.setDropHint(false);
    if (!record) return;
    if (this._discState === 'changing' || this._discState === 'flipping' || this._discState === 'removing' || this._discState === 'returning') {
      if (this._discState === 'changing' && (this._discPhase === 'insert' || this._discPhase === 'drop')) {
        this._pendingChange = { record, meta };
        return;
      }
      // 准备 / 退碟阶段被打断：直接改写即将进碟的目标碟片
      this._incomingRecord = { ...record };
      this._incomingMeta = meta;
      this._prepareAnchors(meta);
      if (this._idleDisc) {
        this._styleDisc(this._idleDisc, record);
        this._setDiscSide(this._idleDisc, record.side || 'A');
        this._placeDisc(this._idleDisc, this._insertAnchor, SHELF_SCALE);
        this._setDiscOpacity(this._idleDisc, 0);
        this._idleDisc.rotation.z = 0;
      }
      return;
    }
    this._incomingRecord = { ...record };
    this._incomingMeta = meta;
    this._prepareAnchors(meta);
    this._discState = 'changing';
    this._seqStart = { lift: this._lift, yaw: this._yaw, speed: this._speed };
    if (!this._discPresent) {
      // 唱盘空置：直接进碟
      this._styleDisc(this._idleDisc, record);
      this._setDiscSide(this._idleDisc, record.side || 'A');
      this._placeDisc(this._idleDisc, this._insertAnchor, SHELF_SCALE);
      this._setDiscOpacity(this._idleDisc, 0);
      this._idleDisc.rotation.z = 0;
      this._idleDisc.visible = true;
      this.onSfx('discSlide');
      this.onShelfPull(meta.id || null);
      this._startPhase('insert');
      return;
    }
    this.onSfx('armLift');
    if (this._coverState === 'closed') {
      this.setCoverState('half');
      this.onSfx('coverOpen');
    }
    this._startPhase('prep');
  }

  /* 翻面：抬起 → 空中 180° 翻转 → 落回并落针 */
  flipDisc(meta = {}) {
    if (this._discState !== 'idle' || !this._discPresent) return false;
    const nextSide = this._discSide === 'A' ? 'B' : 'A';
    this._flipFrom = this._discSide;
    this._flipTo = nextSide;
    this._discMeta = meta;
    this._discState = 'flipping';
    this._seqStart = { lift: this._lift, yaw: this._yaw, speed: this._speed };
    this.onSfx('armLift');
    if (this._coverState === 'closed') {
      this.setCoverState('half');
      this.onSfx('coverOpen');
    }
    this._startPhase('prep');
    return true;
  }

  /* 卸下唱片：拖到唱机外侧松手后收回对应唱片架条目 */
  unloadDisc() {
    if (!this._discPresent || this._discState === 'removing') return false;
    this._discState = 'removing';
    this._ejectFrom.copy(this._activeDisc.position);
    this._prepareAnchors({});
    this.onSfx('discOut');
    this._startPhase('remove');
    return true;
  }

  /* 拖拽落空：把碟片平滑放回唱盘 */
  returnDisc() {
    if (!this._activeDisc) return false;
    this._discState = 'returning';
    this._ejectFrom.copy(this._activeDisc.position);
    this._startPhase('return');
    return true;
  }

  setLighting(key) {
    const preset = LIGHT_PRESETS[key] || LIGHT_PRESETS.warm;
    const env = this._env || ENVIRONMENT_PRESETS.studio;
    this._light = preset;
    this._lightKey = preset.key;

    if (this._bgTexture) this._bgTexture.dispose();
    this._bgTexture = createVignetteTexture(preset.bgTop, preset.bgBottom);
    this.scene.background = this._bgTexture;

    this.keyLight.color.set(preset.key);
    this.keyLight.intensity = preset.keyIntensity * env.keyScale;
    this.hemi.color.set(preset.hemiSky);
    this.hemi.groundColor.set(preset.hemiGround);
    this.hemi.intensity = preset.hemiIntensity * (0.85 + env.envScale * 0.15);
    this.rimA.color.set(preset.rimA);
    this.rimA.intensity = preset.rimAIntensity * env.rimWarm;
    this.rimB.color.set(preset.rimB);
    this.rimB.intensity = preset.rimBIntensity * env.rimCool;
    this.fillLight.color.set(preset.key);
    this.fillLight.intensity = preset.keyIntensity * 1.2 * env.keyScale;
    if (this.topLight) this.topLight.intensity = 52 * env.keyScale;
    if (this.coolFill) this.coolFill.intensity = 6 * env.rimCool;
    if (this.warmBounce) this.warmBounce.intensity = 3.6 * env.rimWarm;

    this.floorMaterial.color.set(env.floor);
    this.floorMaterial.roughness = env.floorRoughness;
    this.floorMaterial.metalness = env.floorMetalness;
    if (this.platformMaterial) this.platformMaterial.color.set(env.platform);

    this.glowMaterial.color.set(preset.key);
    this.renderer.toneMappingExposure = preset.exposure * env.exposure;
    this.scene.environmentIntensity = (preset.envIntensity === undefined ? 0.85 : preset.envIntensity) * env.envScale;
  }

  /* 空间氛围预设：暗房展台 / 监听木桌 / 极简光影 */
  setEnvironment(key) {
    const env = ENVIRONMENT_PRESETS[key] || ENVIRONMENT_PRESETS.studio;
    this._env = env;
    this._envKey = env.key;
    if (this.backdropMaterial) {
      if (this._backdropTexture) this._backdropTexture.dispose();
      this._backdropTexture = createBackdropTexture(env);
      this.backdropMaterial.map = this._backdropTexture;
      this.backdropMaterial.needsUpdate = true;
    }
    this.setLighting(this._lightKey || 'warm');
  }

  setNeon(enabled) {
    this._neonEnabled = Boolean(enabled);
    this.neonStripGroup.visible = this._neonEnabled;
  }

  setCoverState(state) {
    const next = COVER_ROTATIONS[state] !== undefined ? state : 'closed';
    this._coverState = next;
    this._coverTarget = COVER_ROTATIONS[next];
    this.coverGroup.visible = next !== 'hidden';
  }

  setRpm(rpm) {
    this._rpm = Number(rpm) || 33.33;
  }

  setPlaying(playing) {
    const next = Boolean(playing);
    if (next === this._playing) return;
    this._playing = next;
    this._cueHold = next;
  }

  setProgress(progress) {
    this._progress = clamp(Number(progress) || 0, 0, 1);
  }

  cueTo(progress) {
    this._progress = clamp(Number(progress) || 0, 0, 1);
    this._cueHold = true;
  }

  setEnergy(energy) {
    if (!energy) return;
    this._energyTarget = clamp(energy.level || 0, 0, 1);
    this._bassTarget = clamp(energy.bass || 0, 0, 1);
  }

  setCamera(name) {
    const key = name === 'reset' ? 'classic' : name;
    const preset = CAMERA_PRESETS[key] || CAMERA_PRESETS.classic;
    this._camFromPos = this.camera.position.clone();
    this._camFromTarget = this.controls.target.clone();
    this._camToPos = new THREE.Vector3().fromArray(preset.pos);
    this._camToTarget = new THREE.Vector3().fromArray(preset.target);
    this._camT = 0;
    this._camActive = true;
    this.controls.enabled = false;
  }

  /* ---------------- 事件 ---------------- */
  _bindEvents() {
    this._onResize = () => this._resize();
    if (typeof ResizeObserver !== 'undefined') {
      this._resizeObserver = new ResizeObserver(this._onResize);
      this._resizeObserver.observe(this.container);
    } else {
      window.addEventListener('resize', this._onResize);
    }

    this._onPointerDown = (event) => {
      if (this._camActive) {
        this._camActive = false;
        this.controls.enabled = true;
      }
      this._pointerDown = { x: event.clientX, y: event.clientY };
      // 按住唱盘上的唱片：准备向外拖出卸碟
      if (event.button === 0 && this._discState === 'idle' && this._discPresent && this._activeDisc && this._explode < 0.05) {
        const target = this._pickAt(event.clientX, event.clientY);
        if (target && target.userData.pick === 'disc') {
          this._drag = { startX: event.clientX, startY: event.clientY, started: false };
          this.controls.enabled = false;
        }
      }
    };

    this._isPickableVisible = (object) => {
      let node = object;
      while (node) {
        if (node.visible === false) return false;
        node = node.parent;
      }
      return true;
    };

    this._pickAt = (clientX, clientY) => {
      if (!this._pickables.length) return null;
      const rect = this.renderer.domElement.getBoundingClientRect();
      if (!rect.width || !rect.height) return null;
      this._raycaster = this._raycaster || new THREE.Raycaster();
      const pointer = new THREE.Vector2(
        ((clientX - rect.left) / rect.width) * 2 - 1,
        -((clientY - rect.top) / rect.height) * 2 + 1
      );
      this._raycaster.setFromCamera(pointer, this.camera);
      const hits = this._raycaster.intersectObjects(this._pickables, false);
      const hit = hits.find((entry) => this._isPickableVisible(entry.object));
      return hit ? hit.object : null;
    };

    this._pointerToDeckPlane = (clientX, clientY, planeY = DISC_DECK.y + 0.16) => {
      const rect = this.renderer.domElement.getBoundingClientRect();
      if (!rect.width || !rect.height) return null;
      this._raycaster = this._raycaster || new THREE.Raycaster();
      const pointer = new THREE.Vector2(
        ((clientX - rect.left) / rect.width) * 2 - 1,
        -((clientY - rect.top) / rect.height) * 2 + 1
      );
      this._raycaster.setFromCamera(pointer, this.camera);
      const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -planeY);
      const hit = new THREE.Vector3();
      return this._raycaster.ray.intersectPlane(plane, hit) ? hit : null;
    };

    this._onPointerUp = (event) => {
      // 窗口兜底触发时：若在 UI 上抬起且没有进行中的碟片拖拽，忽略
      if (!this._drag && !this._pointerDown) return;
      if (!this._drag && event.target !== this.renderer.domElement) {
        this._pointerDown = null;
        return;
      }
      // 唱片拖出：松手判定放置或放回
      if (this._drag) {
        const drag = this._drag;
        this._drag = null;
        this.controls.enabled = true;
        if (drag.started) {
          const dx = this._activeDisc.position.x - SPINDLE.x;
          const dz = this._activeDisc.position.z - SPINDLE.z;
          const removed = Math.hypot(dx, dz) > EJECT_DISTANCE * 0.5;
          this.onDragState({ phase: 'end', removed });
          if (removed) this.unloadDisc();
          else this.returnDisc();
          this._pointerDown = null;
          return;
        }
        if (Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY) > 4) {
          this._pointerDown = null;
          return;
        }
      }

      const start = this._pointerDown;
      this._pointerDown = null;
      if (!start || event.button !== 0) return;
      if (Math.hypot(event.clientX - start.x, event.clientY - start.y) > 4) return;

      const target = this._pickAt(event.clientX, event.clientY);
      if (!target) return;
      if (target.userData.pick === 'disc') {
        // 唱臂归位时双击唱片触发翻面
        const now = performance.now();
        if (this._discState === 'idle' && this._discPresent && !this._playing && this._explode < 0.05 && now - this._lastDiscClick < 320) {
          this._lastDiscClick = 0;
          this.flipDisc({ reason: 'doubleClick' });
        } else {
          this._lastDiscClick = now;
        }
        return;
      }
      if (target === this._armHit) {
        this.onArmClick();
        return;
      }
      if (target.userData.pick === 'cover') {
        if (this._coverState !== 'hidden') this.onCoverClick();
        return;
      }
      const rpm = target.userData.rpm;
      if (rpm !== undefined) {
        this.setRpm(rpm);
        this.onRpmChange(rpm);
      }
    };

    this._onPointerMove = (event) => {
      if (this._drag) {
        const moved = Math.hypot(event.clientX - this._drag.startX, event.clientY - this._drag.startY);
        if (!this._drag.started && moved > 4) {
          this._drag.started = true;
          this._discState = 'dragging';
          this._ejectFrom.copy(this._activeDisc.position);
          this.onDragState({ phase: 'start' });
        }
        if (this._drag.started) {
          const point = this._pointerToDeckPlane(event.clientX, event.clientY);
          if (point) {
            this._activeDisc.position.set(point.x, DISC_DECK.y + 0.16, point.z);
            this._activeDisc.scale.setScalar(1);
            this.onDragState({ phase: 'move' });
          }
        }
        return;
      }
      const target = this._pickAt(event.clientX, event.clientY);
      this.renderer.domElement.style.cursor = target ? 'pointer' : '';
      const partKey = target && target.userData ? target.userData.part : null;
      const showPart = this._explode > 0.12 ? partKey : null;
      this._applyPartHighlight(showPart);
      const info = showPart && this._partInfo ? this._partInfo[showPart] : null;
      this.onPartHover(info ? { key: showPart, ...info } : null, event.clientX, event.clientY);
    };

    this._onWheel = () => {
      if (this._camActive) {
        this._camActive = false;
        this.controls.enabled = true;
      }
    };

    this._onContextLost = (event) => {
      event.preventDefault();
      this.onError('3D 渲染上下文丢失，请刷新页面重试。');
    };

    this._onPointerLeave = () => {
      this._applyPartHighlight(null);
      this.onPartHover(null, 0, 0);
    };

    const canvas = this.renderer.domElement;
    // pointerdown 用捕获阶段：在 OrbitControls 处理之前决定「拖碟」还是「转相机」
    canvas.addEventListener('pointerdown', this._onPointerDown, true);
    canvas.addEventListener('pointerup', this._onPointerUp);
    canvas.addEventListener('pointermove', this._onPointerMove);
    canvas.addEventListener('wheel', this._onWheel, { passive: true, capture: true });
    canvas.addEventListener('webglcontextlost', this._onContextLost, false);
    canvas.addEventListener('pointerleave', this._onPointerLeave);
    // 指针在画布外抬起时兜底释放拖拽，避免相机控制被锁死
    window.addEventListener('pointerup', this._onPointerUp);
    window.addEventListener('pointercancel', this._onPointerUp);
  }

  _resize() {
    const width = Math.max(1, this.container.clientWidth);
    const height = Math.max(1, this.container.clientHeight);
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    this.camera.fov = this.camera.aspect < 1 ? 46 : 38;
    this.camera.updateProjectionMatrix();
  }

  /* ---------------- 碟片状态机（换碟 / 翻面 / 卸碟） ---------------- */
  _discBusy() {
    return (
      this._discState === 'changing' ||
      this._discState === 'flipping' ||
      this._discState === 'removing' ||
      this._discState === 'returning'
    );
  }

  _discPhaseDuration(phase) {
    switch (phase) {
      case 'prep': return 0.55;
      case 'eject': return 0.52;
      case 'insert': return 0.6;
      case 'drop': return 0.4;
      case 'flip': return 0.78;
      case 'remove': return 0.55;
      case 'return': return 0.4;
      default: return 0.4;
    }
  }

  _startPhase(phase) {
    this._discPhase = phase;
    this._phaseT = 0;
    this._phaseDur = this._discPhaseDuration(phase);
  }

  _lerpDisc(disc, from, to, t, fromScale, toScale) {
    if (!disc) return;
    disc.position.lerpVectors(from, to, t);
    disc.scale.setScalar(fromScale + (toScale - fromScale) * t);
  }

  _consumePendingChange() {
    const pending = this._pendingChange;
    if (!pending) return;
    this._pendingChange = null;
    this.changeDisc(pending.record, pending.meta);
  }

  _updateDisc(dt, now) {
    if (this.dropRing) {
      this.dropRing.visible = this._dropHint;
      if (this._dropHint) {
        this.dropRingMaterial.opacity = 0.26 + 0.18 * (0.5 + 0.5 * Math.sin(now * 0.006));
      }
    }

    const state = this._discState;
    if (state === 'idle' || state === 'dragging') return;

    const active = this._activeDisc;
    const idle = this._idleDisc;
    this._phaseT += dt;
    const t = clamp(this._phaseT / Math.max(0.0001, this._phaseDur), 0, 1);
    const phase = this._discPhase;

    if (state === 'changing') {
      if (phase === 'prep') {
        // ① 准备：唱臂抬起归位，唱盘平稳减速停转
        const e = easeInOut(t);
        this._lift = this._seqStart.lift + (0.17 - this._seqStart.lift) * e;
        this._yaw = this._seqStart.yaw + (REST_YAW - this._seqStart.yaw) * e;
        this._speed = this._seqStart.speed * (1 - e);
        if (Math.abs(this._speed) < 0.02) this._speed = 0;
        if (t >= 1) {
          this._styleDisc(idle, this._incomingRecord || {});
          this._setDiscSide(idle, (this._incomingRecord && this._incomingRecord.side) || 'A');
          this._placeDisc(idle, this._insertAnchor, SHELF_SCALE);
          this._setDiscOpacity(idle, 0);
          idle.rotation.z = 0;
          idle.visible = true;
          this.onSfx('discSlide');
          this._startPhase('eject');
        }
      } else if (phase === 'eject') {
        // ② 退碟：沿主轴抬起 → 飞到条目左缘 → 横向滑入槽位并渐隐
        if (t < 0.42) {
          this._lerpDisc(active, DISC_DECK, DISC_LIFT, easeInOut(clamp(t / 0.42, 0, 1)), 1, 1);
        } else {
          const k = clamp((t - 0.42) / 0.58, 0, 1);
          if (k < 0.72) {
            const e = easeInOut(k / 0.72);
            arcPoint(active.position, DISC_LIFT, this._ejectCtrl, this._ejectAnchor, e);
            active.scale.setScalar(1 + (SHELF_SCALE + 0.1 - 1) * e);
            active.userData.spin.rotation.y += dt * 6.5;
            active.rotation.z = Math.sin((k / 0.72) * Math.PI) * 0.14;
          } else {
            // 到达左缘后向面板内部“插入”
            const j = easeInOut((k - 0.72) / 0.28);
            active.position.lerpVectors(this._ejectAnchor, this._ejectSlot, j);
            active.scale.setScalar(SHELF_SCALE + 0.1 + (0.14 - (SHELF_SCALE + 0.1)) * j);
            this._setDiscOpacity(active, 1 - j);
            active.rotation.z *= Math.max(0, 1 - dt * 10);
          }
        }
        if (t >= 1) {
          active.visible = false;
          active.rotation.z = 0;
          this._setDiscOpacity(active, 1);
          this.onShelfReturn(this._activeTrackId);
          this.onShelfPull((this._incomingMeta && this._incomingMeta.id) || null);
          this._startPhase('insert');
        }
      } else if (phase === 'insert') {
        // ③ 进碟：从槽位滑出到条目左缘 → 高位掠过防尘罩 → 对准主轴垂直落下
        if (this._insertFromDrop) {
          // 拖拽松手接力：从松手位置直接对准主轴落下
          this._setDiscOpacity(idle, 1);
          if (t < 0.45) {
            this._lerpDisc(idle, this._insertAnchor, DISC_ABOVE, easeInOut(clamp(t / 0.45, 0, 1)), 1, 1);
          } else {
            this._lerpDisc(idle, DISC_ABOVE, DISC_DECK, easeIn(clamp((t - 0.45) / 0.55, 0, 1)), 1, 1);
          }
          idle.userData.spin.rotation.y += dt * 6;
        } else if (t < 0.2) {
          // 抽出提示：从槽位横向滑出到条目左缘并淡入
          const k = easeInOut(clamp(t / 0.2, 0, 1));
          idle.position.lerpVectors(this._insertSlot, this._insertAnchor, k);
          idle.scale.setScalar(0.14 + (SHELF_SCALE + 0.1 - 0.14) * k);
          this._setDiscOpacity(idle, k);
          idle.userData.spin.rotation.y += dt * 4;
          idle.rotation.z = Math.sin(k * Math.PI) * -0.08;
        } else if (t < 0.52) {
          const k = clamp((t - 0.2) / 0.32, 0, 1);
          const e = easeInOut(k);
          arcPoint(idle.position, this._insertAnchor, this._insertCtrl, DISC_ABOVE, e);
          idle.scale.setScalar(SHELF_SCALE + 0.1 + (1 - SHELF_SCALE - 0.1) * e);
          this._setDiscOpacity(idle, 1);
          idle.userData.spin.rotation.y += dt * 7;
          idle.rotation.z = Math.sin(k * Math.PI) * -0.14;
        } else {
          this._lerpDisc(idle, DISC_ABOVE, DISC_DECK, easeIn(clamp((t - 0.52) / 0.48, 0, 1)), 1, 1);
          idle.rotation.z *= Math.max(0, 1 - dt * 18);
        }
        if (t >= 1) {
          idle.rotation.z = 0;
          this._setDiscOpacity(idle, 1);
          this._activeDisc = idle;
          this._idleDisc = active;
          this.record = this._activeDisc;
          this._discSide = this._activeDisc.userData.side || 'A';
          this._discPresent = true;
          const meta = this._incomingMeta || {};
          this._activeTrackId = meta.id || this._activeTrackId;
          this.onSfx('discDrop');
          this._startPhase('drop');
        }
      } else {
        // ④ 落针：唱盘重新启动，唱臂移出并落针
        const e = easeOut(t);
        this._speed = (this._rpm / 60) * TAU * e;
        this._lift = 0.17 * (1 - e);
        this._yaw = REST_YAW + (yawForProgress(this._progress) - REST_YAW) * e;
        this.platter.rotation.y -= this._speed * dt;
        if (this._activeDisc && this._discPresent) this._activeDisc.userData.spin.rotation.y -= this._speed * dt;
        if (t >= 1) {
          this._discState = 'idle';
          this._discPhase = null;
          this._lift = 0;
          this._yaw = yawForProgress(this._progress);
          const meta = this._incomingMeta || {};
          this._incomingRecord = null;
          this._incomingMeta = null;
          if (this._pendingChange) this._consumePendingChange();
          else this.onDiscSeated(meta);
        }
      }
      return;
    }

    if (state === 'flipping') {
      if (phase === 'prep') {
        const e = easeInOut(t);
        this._lift = this._seqStart.lift + (0.17 - this._seqStart.lift) * e;
        this._yaw = this._seqStart.yaw + (REST_YAW - this._seqStart.yaw) * e;
        this._speed = this._seqStart.speed * (1 - e);
        if (Math.abs(this._speed) < 0.02) this._speed = 0;
        if (t >= 1) {
          this.onSfx('discSlide');
          this._startPhase('flip');
        }
      } else {
        // 抬起 → 空中 180° 翻转 → 落回
        if (t < 0.34) {
          this._lerpDisc(active, DISC_DECK, DISC_LIFT, easeInOut(clamp(t / 0.34, 0, 1)), 1, 1);
        } else if (t < 0.72) {
          active.position.copy(DISC_LIFT);
        } else {
          this._lerpDisc(active, DISC_LIFT, DISC_DECK, easeInOut(clamp((t - 0.72) / 0.28, 0, 1)), 1, 1);
        }
        const base = this._flipFrom === 'B' ? Math.PI : 0;
        const dir = this._flipTo === 'B' ? 1 : -1;
        const rotT = easeInOut(clamp((t - 0.24) / 0.52, 0, 1));
        active.rotation.x = base + Math.PI * dir * rotT;
        if (t >= 1) {
          this._setDiscSide(active, this._flipTo);
          this._discSide = this._flipTo;
          this._discState = 'idle';
          this._discPhase = null;
          this._lift = 0;
          this._yaw = yawForProgress(this._progress);
          this.onSfx('discDrop');
          this.onDiscSeated(this._discMeta || {});
          this._discMeta = null;
        }
      }
      return;
    }

    if (state === 'removing') {
      // 飞向条目左缘，再横向滑入槽位并渐隐归架
      if (t < 0.72) {
        const e = easeInOut(t / 0.72);
        arcPoint(active.position, this._ejectFrom, this._ejectCtrl, this._ejectAnchor, e);
        active.scale.setScalar(1 + (SHELF_SCALE + 0.1 - 1) * e);
        active.rotation.z = Math.sin((t / 0.72) * Math.PI) * 0.12;
        active.userData.spin.rotation.y += dt * 5;
      } else {
        const j = easeInOut((t - 0.72) / 0.28);
        active.position.lerpVectors(this._ejectAnchor, this._ejectSlot, j);
        active.scale.setScalar(SHELF_SCALE + 0.1 + (0.14 - (SHELF_SCALE + 0.1)) * j);
        this._setDiscOpacity(active, 1 - j);
        active.rotation.z *= Math.max(0, 1 - dt * 10);
      }
      this._speed *= Math.max(0, 1 - dt * 6);
      if (t >= 1) {
        const trackId = this._activeTrackId;
        active.visible = false;
        active.rotation.z = 0;
        this._setDiscOpacity(active, 1);
        this._speed = 0;
        this._discState = 'idle';
        this._discPhase = null;
        this._discPresent = false;
        this._activeTrackId = null;
        this.onShelfReturn(trackId || (this._discMeta && this._discMeta.id));
        this.onDiscRemoved(this._discMeta || {});
        this._discMeta = null;
      }
      return;
    }

    if (state === 'returning') {
      this._lerpDisc(active, this._ejectFrom, DISC_DECK, easeInOut(t), 1, 1);
      if (t >= 1) {
        this._discState = 'idle';
        this._discPhase = null;
      }
    }
  }

  /* ---------------- 动画循环 ---------------- */
  _tick = () => {
    if (this._disposed) return;
    this._raf = requestAnimationFrame(this._tick);

    const now = performance.now();
    const dt = Math.min((now - this._lastTime) / 1000, 0.05);
    this._lastTime = now;

    this._energy += (this._energyTarget - this._energy) * Math.min(1, dt * 5);
    this._bass += (this._bassTarget - this._bass) * Math.min(1, dt * 7);

    // 碟片状态机（换碟 / 翻面 / 卸碟）优先接管唱盘与唱臂
    this._updateDisc(dt, now);
    const busy = this._discBusy();

    // 唱盘转速（33⅓ / 45 RPM）
    if (!busy) {
      const targetSpeed = this._playing ? (this._rpm / 60) * TAU : 0;
      const responsiveness = this._playing ? 3.2 : 1.5;
      this._speed += (targetSpeed - this._speed) * Math.min(1, dt * responsiveness);
      if (!this._playing && Math.abs(this._speed) < 0.01) this._speed = 0;
    }
    if (this._speed !== 0) {
      const delta = this._speed * dt;
      this.platter.rotation.y -= delta;
      if (this._discPresent && !busy && this._activeDisc) {
        this._activeDisc.userData.spin.rotation.y -= delta;
      }
    }

    // 唱臂跟随进度 / 归位
    if (!busy) {
      const active = this._playing || this._cueHold;
      const targetYaw = active ? yawForProgress(this._progress) : REST_YAW;
      const yawEase = this._playing ? 5.2 : 6;
      this._yaw += (targetYaw - this._yaw) * Math.min(1, dt * yawEase);
      // 归位或寻迹途中抬臂避让；停稳后落到唱片或托架上
      const traveling = Math.abs(targetYaw - this._yaw) > 0.03;
      const targetLift = traveling ? 0.14 : 0;
      this._lift += (targetLift - this._lift) * Math.min(1, dt * 5);
    }
    this.armYaw.rotation.y = this._yaw;
    this.armLift.rotation.z = this._lift;

    // 防尘罩
    if (this.coverGroup.visible) {
      this._coverRot += (this._coverTarget - this._coverRot) * Math.min(1, dt * 4.5);
      this.coverGroup.rotation.x = this._coverRot + this._coverExplodeTilt;
    }

    // 爆炸拆解：弹簧阻尼过渡，带轻微回弹
    this._explodeVel += (this._explodeTarget - this._explode) * 62 * dt;
    this._explodeVel *= Math.max(0, 1 - 9 * dt);
    this._explode += this._explodeVel * dt;
    if (this._explode < 0) {
      this._explode = 0;
      this._explodeVel = 0;
    } else if (this._explode > 1) {
      this._explode = 1;
      this._explodeVel = 0;
    }
    this._applyExplode(this._explode);

    // 音频能量驱动微光
    const glow = 0.9 + this._energy * 3.2 + this._bass * 1.4;
    this.ledMaterial.emissiveIntensity = 1.2 + this._bass * 5.5;
    this.neonMaterials.forEach((material) => {
      material.emissiveIntensity = this._neonEnabled ? glow : 0;
    });
    const env = this._env || ENVIRONMENT_PRESETS.studio;
    this.rimA.intensity = this._light.rimAIntensity * env.rimWarm * (1 + this._energy * 0.28);
    this.rimB.intensity = this._light.rimBIntensity * env.rimCool * (1 + this._bass * 0.4);

    // 相机缓动
    if (this._camActive) {
      this._camT = Math.min(1, this._camT + dt / 0.85);
      const t = this._camT;
      const eased = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
      this.camera.position.lerpVectors(this._camFromPos, this._camToPos, eased);
      this.controls.target.lerpVectors(this._camFromTarget, this._camToTarget, eased);
      this.camera.lookAt(this.controls.target);
      if (this._camT >= 1) {
        this._camActive = false;
        this.controls.enabled = true;
        this.controls.update();
      }
    } else {
      this.controls.update();
      // 安全边界：观察点与相机都不穿入地面，其余方向完全交给用户
      if (this.controls.target.y < 0.05) this.controls.target.y = 0.05;
      if (this.camera.position.y < 0.12) this.camera.position.y = 0.12;
      this.camera.lookAt(this.controls.target);
    }

    this.renderer.render(this.scene, this.camera);
  };

  /* ---------------- 清理 ---------------- */
  dispose() {
    if (this._disposed) return;
    this._disposed = true;
    cancelAnimationFrame(this._raf);

    if (this._resizeObserver) this._resizeObserver.disconnect();
    else window.removeEventListener('resize', this._onResize);

    const canvas = this.renderer.domElement;
    canvas.removeEventListener('pointerdown', this._onPointerDown, true);
    canvas.removeEventListener('pointerup', this._onPointerUp);
    canvas.removeEventListener('pointermove', this._onPointerMove);
    canvas.removeEventListener('wheel', this._onWheel, true);
    canvas.removeEventListener('webglcontextlost', this._onContextLost);
    canvas.removeEventListener('pointerleave', this._onPointerLeave);
    window.removeEventListener('pointerup', this._onPointerUp);
    window.removeEventListener('pointercancel', this._onPointerUp);

    this.controls.dispose();

    const disposedTextures = new Set();
    const disposeTexture = (texture) => {
      if (texture && texture.isTexture && !disposedTextures.has(texture)) {
        disposedTextures.add(texture);
        texture.dispose();
      }
    };

    this.scene.traverse((object) => {
      if (object.geometry) object.geometry.dispose();
      if (object.material) {
        const materials = Array.isArray(object.material) ? object.material : [object.material];
        materials.forEach((material) => {
          Object.keys(material).forEach((key) => {
            const value = material[key];
            if (value && value.isTexture) disposeTexture(value);
          });
          material.dispose();
        });
      }
    });

    if (this.scene.background && this.scene.background.isTexture) disposeTexture(this.scene.background);
    if (this._envTarget) this._envTarget.dispose();

    this.renderer.dispose();
    if (canvas.parentNode) canvas.parentNode.removeChild(canvas);
  }
}
