/* =========================================================
   groove3D · UI 状态绑定 / 换装控制 / 预设与持久化
   ========================================================= */
import { GrooveAudioEngine, LISTENING_MODES, makeDefaultRecord } from './audio-engine.js';
import { Turntable3D, BODY_STYLES, LIGHT_PRESETS, ENVIRONMENT_PRESETS } from './turntable-3d.js';

window.__groove3dReady = true;

const STORAGE_KEY = 'groove3d.state.v1';
const PRESET_KEY = 'groove3d.presets.v1';
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

const DEFAULT_STATE = {
  theme: 'dark',
  body: 'walnut',
  record: 'black',
  vinylColor: '#0b0b0e',
  arm: 'straight',
  cover: 'half',
  stickerStyle: 'label',
  stickerColor: '#d9a85a',
  stickerImage: null,
  lighting: 'warm',
  environment: 'studio',
  neon: true,
  sfx: true,
  rpm: 33.33,
  listeningMode: 'warm',
  filter: 4200,
  noise: true,
  noiseLevel: 0.5,
  volume: 0.8,
  muted: false,
  lastVolume: 0.8,
  loopMode: 'list',
  consoleCollapsed: false,
  consoleWidth: 336,
  shelfOpen: false,
};

const CONFIG_KEYS = [
  'body',
  'record',
  'vinylColor',
  'arm',
  'cover',
  'stickerStyle',
  'stickerColor',
  'stickerImage',
  'lighting',
  'environment',
  'neon',
  'sfx',
  'rpm',
  'listeningMode',
  'filter',
  'noise',
  'noiseLevel',
];

const VALID = {
  theme: ['dark', 'light'],
  body: Object.keys(BODY_STYLES),
  record: ['black', 'color', 'metal'],
  arm: ['straight', 's'],
  cover: ['closed', 'half', 'open', 'hidden'],
  stickerStyle: ['label', 'minimal', 'retro', 'blank', 'cover'],
  lighting: Object.keys(LIGHT_PRESETS),
  listeningMode: Object.keys(LISTENING_MODES),
  loopMode: ['list', 'one', 'off'],
};

/* ---------------- DOM 工具 ---------------- */
const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));

/* ---------------- 安全存储 ---------------- */
function readStorage(key) {
  try {
    return window.localStorage.getItem(key);
  } catch (error) {
    return null;
  }
}

function writeStorage(key, value) {
  try {
    window.localStorage.setItem(key, value);
    return true;
  } catch (error) {
    return false;
  }
}

/* ---------------- 状态校验 ---------------- */
function sanitizeConfig(source) {
  const out = {};
  if (!source || typeof source !== 'object') return out;

  const has = (value) => value !== undefined && value !== null;

  if (has(source.body) && BODY_STYLES[source.body]) out.body = source.body;
  if (has(source.lighting) && LIGHT_PRESETS[source.lighting]) out.lighting = source.lighting;
  if (has(source.environment) && ENVIRONMENT_PRESETS[source.environment]) out.environment = source.environment;
  if (has(source.listeningMode) && LISTENING_MODES[source.listeningMode]) out.listeningMode = source.listeningMode;
  if (has(source.record) && VALID.record.includes(source.record)) out.record = source.record;
  if (typeof source.vinylColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(source.vinylColor)) {
    out.vinylColor = source.vinylColor;
  }
  if (has(source.arm) && VALID.arm.includes(source.arm)) out.arm = source.arm;
  if (has(source.cover) && VALID.cover.includes(source.cover)) out.cover = source.cover;
  if (has(source.stickerStyle) && VALID.stickerStyle.includes(source.stickerStyle)) out.stickerStyle = source.stickerStyle;
  if (typeof source.stickerColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(source.stickerColor)) {
    out.stickerColor = source.stickerColor;
  }
  if (source.stickerImage === null) {
    out.stickerImage = null;
  } else if (
    typeof source.stickerImage === 'string' &&
    source.stickerImage.startsWith('data:image/') &&
    source.stickerImage.length < 2_000_000
  ) {
    out.stickerImage = source.stickerImage;
  }
  if (typeof source.neon === 'boolean') out.neon = source.neon;
  if (typeof source.noise === 'boolean') out.noise = source.noise;
  if (source.rpm !== undefined) out.rpm = Number(source.rpm) === 45 ? 45 : 33.33;
  if (Number.isFinite(Number(source.filter))) out.filter = clamp(Number(source.filter), 300, 20000);
  if (Number.isFinite(Number(source.noiseLevel))) out.noiseLevel = clamp(Number(source.noiseLevel), 0, 1);

  return out;
}

function hydrateState(raw) {
  const base = { ...DEFAULT_STATE };
  if (!raw || typeof raw !== 'object') return base;

  Object.assign(base, sanitizeConfig(raw));
  if (VALID.theme.includes(raw.theme)) base.theme = raw.theme;
  if (VALID.loopMode.includes(raw.loopMode)) base.loopMode = raw.loopMode;
  if (Number.isFinite(Number(raw.volume))) base.volume = clamp(Number(raw.volume), 0, 1);
  if (Number.isFinite(Number(raw.lastVolume))) base.lastVolume = clamp(Number(raw.lastVolume), 0, 1);
  if (typeof raw.muted === 'boolean') base.muted = raw.muted;
  if (typeof raw.consoleCollapsed === 'boolean') base.consoleCollapsed = raw.consoleCollapsed;
  if (Number.isFinite(Number(raw.consoleWidth))) base.consoleWidth = Number(raw.consoleWidth);
  return base;
}

/* ---------------- 启动状态 ---------------- */
const rawState = readStorage(STORAGE_KEY);
let storedState = null;
if (rawState) {
  try {
    storedState = JSON.parse(rawState);
  } catch (error) {
    storedState = null;
  }
}
let state = hydrateState(storedState);
if (!storedState && window.matchMedia && window.matchMedia('(max-width: 1020px)').matches) {
  state.consoleCollapsed = true;
}
document.documentElement.dataset.theme = state.theme;

/* ---------------- 引擎与场景 ---------------- */
const engine = new GrooveAudioEngine();

const noopScene = {
  setBodyStyle() {},
  setRecordStyle() {},
  setArmType() {},
  setSticker() {},
  setLighting() {},
  setEnvironment() {},
  setNeon() {},
  setCoverState() {},
  setRpm() {},
  setPlaying() {},
  setProgress() {},
  cueTo() {},
  setEnergy() {},
  setCamera() {},
  setDiscAppearance() {},
  setDropHint() {},
  setControlsEnabled() {},
  setShelfAnchor() {},
  clearShelfAnchors() {},
  setActiveTrack() {},
  setExplode() {},
  getExplode() {
    return 0;
  },
  isExploded() {
    return false;
  },
  changeDisc() {},
  flipDisc() {},
  unloadDisc() {},
  discState() {
    return 'idle';
  },
};

const app = $('#app');
const layoutEl = document.querySelector('.layout');
const layoutResizer = $('#layout-resizer');
const stageEl = $('#stage');
const stageLoading = $('#stage-loading');
const stageFallback = $('#stage-fallback');
const playBtn = $('#btn-play');
const miniVinyl = $('#mini-vinyl');
const statusDot = $('#stage-status');
const nowTitle = $('#now-title');
const nowSub = $('#now-sub');
const stageTitle = $('#stage-title');
const stageSub = $('#stage-sub');
const seekInput = $('#seek');
const timeCurrent = $('#time-current');
const timeTotal = $('#time-total');
const volumeInput = $('#volume');
const muteBtn = $('#btn-mute');
const loopBtn = $('#btn-loop');
const loopLabel = $('#loop-label');
const playlistDrawer = $('#playlist-drawer');
const scrim = $('#scrim');
const btnPlaylist = $('#btn-playlist');
const trackList = $('#track-list');
const trackCount = $('#track-count');
const dropOverlay = $('#drop-overlay');
const dropzone = $('#dropzone');
const audioInput = $('#audio-input');
const stickerColorInput = $('#sticker-color');
const stickerInput = $('#sticker-input');
const normalizeSwitch = $('#toggle-noise');
const neonSwitch = $('#toggle-neon');
const noiseSlider = $('#noise-level');
const noiseSliderValue = $('#noise-level-value');
const filterSlider = $('#filter-freq');
const filterSliderValue = $('#filter-value');
const presetListEl = $('#preset-list');
const presetNameInput = $('#preset-name');
const presetInput = $('#preset-input');
const helpDialog = $('#help-dialog');
const renameDialog = $('#rename-dialog');
const renameInput = $('#rename-input');
const toastEl = $('#toast');
const saveBadge = $('#save-badge');
const themeLabel = $('#theme-label');
const consoleLabel = $('#console-label');
const btnConsoleToggle = $('#btn-console-toggle');
const cropDialog = $('#crop-dialog');
const cropStage = $('#crop-stage');
const cropImageEl = $('#crop-image');
const cropZoom = $('#crop-zoom');
const coverSwatch = $('#swatch-cover');
const vinylColorInput = $('#vinyl-color');
const sfxSwitch = $('#toggle-sfx');
const btnFlip = $('#btn-flip');
const btnShelf = $('#btn-shelf');
const shelfEl = $('#record-shelf');
const shelfRail = $('#shelf-rail');
const btnShelfClose = $('#btn-shelf-close');
const btnHud = $('#btn-hud');
const hudLabel = $('#hud-label');
const btnHudRestore = $('#btn-hud-restore');
const transportEl = $('#transport');
const btnTransportToggle = $('#btn-transport-toggle');
const transportToggleLabel = $('#transport-toggle-label');
const explodeSwitch = $('#toggle-explode');
const explodeRange = $('#explode-range');
const explodeValue = $('#explode-value');
const partCallout = $('#part-callout');
const partCalloutName = $('#part-callout-name');
const partCalloutDesc = $('#part-callout-desc');

let sceneApi = noopScene;
let sceneReady = false;
let turntable = null;
let stickerImageEl = null;
let stickerImageSrc = '';
let seeking = false;
let persistTimer = 0;
let toastTimer = 0;
let savedBadgeTimer = 0;
let renameTrackId = null;
let cropState = null;
let drawerOpen = false;
let presets = [];
let dragDepth = 0;
let lastCurrentText = '';

/* 一曲一碟 / 换碟编排状态 */
const recordImageCache = new Map(); // 封面 dataURL -> HTMLImageElement
let recordApplyToken = 0;
let pendingSeat = null; // { index, autoplay }
let shelfDrag = null; // 从封套架 / 歌单拖拽唱片到唱盘
let shelfOpen = false;
let suppressTrackClick = false;
let hudHidden = false;
let transportMin = false;

/* ---------------- Toast / 保存徽标 ---------------- */
function toast(message, tone = 'info', duration = 2800) {
  if (!toastEl) return;
  toastEl.textContent = String(message).slice(0, 180);
  toastEl.classList.toggle('is-error', tone === 'error');
  toastEl.classList.add('is-visible');
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => toastEl.classList.remove('is-visible'), duration);
}

function flashSaved() {
  if (!saveBadge) return;
  saveBadge.textContent = '已保存';
  saveBadge.classList.add('is-active');
  clearTimeout(savedBadgeTimer);
  savedBadgeTimer = window.setTimeout(() => saveBadge.classList.remove('is-active'), 1300);
}

/* ---------------- 持久化 ---------------- */
function schedulePersist() {
  clearTimeout(persistTimer);
  persistTimer = window.setTimeout(persistState, 320);
}

function persistState() {
  const ok = writeStorage(STORAGE_KEY, JSON.stringify(state));
  if (!ok) {
    const fallback = { ...state, stickerImage: null };
    const okFallback = writeStorage(STORAGE_KEY, JSON.stringify(fallback));
    if (okFallback) toast('贴纸图片过大，已仅保存其他设置', 'error');
  }
  flashSaved();
}

function persistPresets() {
  if (!writeStorage(PRESET_KEY, JSON.stringify(presets))) {
    toast('预设保存失败：本机存储空间不足', 'error');
  }
}

function loadPresets() {
  const raw = readStorage(PRESET_KEY);
  if (!raw) {
    presets = [];
    return;
  }
  try {
    const parsed = JSON.parse(raw);
    presets = sanitizePresetList(parsed);
  } catch (error) {
    presets = [];
  }
}

function sanitizePresetList(list) {
  if (!Array.isArray(list)) return [];
  return list
    .filter((item) => item && typeof item.name === 'string' && item.config && typeof item.config === 'object')
    .slice(0, 20)
    .map((item, index) => ({
      id: typeof item.id === 'string' && item.id ? item.id : `preset-${Date.now()}-${index}`,
      name: item.name.slice(0, 20),
      config: sanitizeConfig(item.config),
    }));
}

/* ---------------- 图片处理 ---------------- */
function loadImageElement(src) {
  return new Promise((resolve) => {
    if (!src) {
      resolve(null);
      return;
    }
    const image = new Image();
    let settled = false;
    const finish = (result) => {
      if (settled) return;
      settled = true;
      resolve(result);
    };
    image.onload = () => finish(image);
    image.onerror = () => finish(null);
    image.src = src;
    if (image.complete && image.naturalWidth > 0) finish(image);
  });
}

/* ---------------- 封面贴纸裁剪 ---------------- */
function cropMetrics() {
  if (!cropState) return null;
  const stage = cropState.stage || cropStage.clientWidth || 1;
  const scale = cropState.base * cropState.zoom;
  const width = cropState.image.naturalWidth * scale;
  const height = cropState.image.naturalHeight * scale;
  return { stage, scale, width, height };
}

function clampCropOffset() {
  const metrics = cropMetrics();
  if (!metrics) return;
  const maxX = Math.max(0, (metrics.width - metrics.stage) / 2);
  const maxY = Math.max(0, (metrics.height - metrics.stage) / 2);
  cropState.offsetX = clamp(cropState.offsetX, -maxX, maxX);
  cropState.offsetY = clamp(cropState.offsetY, -maxY, maxY);
}

function applyCropTransform() {
  const metrics = cropMetrics();
  if (!metrics || !cropImageEl) return;
  cropImageEl.style.width = `${metrics.width}px`;
  cropImageEl.style.height = `${metrics.height}px`;
  cropImageEl.style.transform = `translate(calc(-50% + ${cropState.offsetX}px), calc(-50% + ${cropState.offsetY}px))`;
}

function layoutCrop() {
  if (!cropState) return;
  const stage = cropStage.clientWidth || 292;
  cropState.stage = stage;
  cropState.base = stage / Math.min(cropState.image.naturalWidth, cropState.image.naturalHeight);
  clampCropOffset();
  applyCropTransform();
}

function resetCrop() {
  if (!cropState) return;
  cropState.zoom = 1;
  cropState.offsetX = 0;
  cropState.offsetY = 0;
  if (cropZoom) cropZoom.value = '100';
  clampCropOffset();
  applyCropTransform();
}

function closeCrop({ discard = true } = {}) {
  if (cropDialog && cropDialog.open) cropDialog.close();
  if (cropState && cropState.url) URL.revokeObjectURL(cropState.url);
  cropState = null;
  if (discard && cropImageEl) {
    cropImageEl.removeAttribute('src');
    cropImageEl.style.width = '';
    cropImageEl.style.height = '';
    cropImageEl.style.transform = '';
  }
}

async function openCropDialog(file) {
  if (!cropDialog || !cropStage || !cropImageEl) return;
  let image;
  const objectUrl = URL.createObjectURL(file);
  try {
    image = await loadImageElement(objectUrl);
  } catch (error) {
    image = null;
  }
  if (!image || !image.naturalWidth) {
    URL.revokeObjectURL(objectUrl);
    toast('无法读取这张图片', 'error');
    return;
  }
  closeCrop();
  cropState = { image, url: objectUrl, zoom: 1, offsetX: 0, offsetY: 0, stage: 0, base: 1 };
  cropImageEl.src = objectUrl;
  if (cropZoom) cropZoom.value = '100';
  cropDialog.showModal();
  requestAnimationFrame(() => {
    layoutCrop();
    resetCrop();
  });
}

function exportCrop() {
  const metrics = cropMetrics();
  if (!metrics || !cropState) return null;
  const size = 512;
  const ratio = size / metrics.stage;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const g = canvas.getContext('2d');
  g.fillStyle = '#111';
  g.fillRect(0, 0, size, size);
  const left = (metrics.stage - metrics.width) / 2 + cropState.offsetX;
  const top = (metrics.stage - metrics.height) / 2 + cropState.offsetY;
  g.drawImage(
    cropState.image,
    left * ratio,
    top * ratio,
    metrics.width * ratio,
    metrics.height * ratio
  );
  return canvas.toDataURL('image/jpeg', 0.9);
}

function applyCropResult() {
  if (!cropState) return;
  const dataUrl = exportCrop();
  closeCrop({ discard: false });
  if (!dataUrl) {
    toast('裁剪失败，请重试', 'error');
    return;
  }
  state.stickerImage = dataUrl;
  state.stickerStyle = 'cover';
  stickerImageSrc = dataUrl;
  loadImageElement(dataUrl).then((image) => {
    stickerImageEl = image;
    if (image) recordImageCache.set(dataUrl, image);
    commitRecord({ stickerImage: dataUrl, stickerStyle: 'cover' });
    toast('已把封面贴到当前唱片');
  });
}

function syncCoverSwatch() {
  if (!coverSwatch) return;
  const dot = $('.dot-cover', coverSwatch);
  const label = $('.swatch-label', coverSwatch);
  const hasImage = Boolean(state.stickerImage);
  if (dot) dot.style.backgroundImage = hasImage ? `url("${state.stickerImage}")` : '';
  if (label) label.textContent = hasImage ? '我的封面' : '先上传封面';
  coverSwatch.title = hasImage ? '点击使用上传的封面贴纸' : '上传一张图片作为中心贴纸';
}

function bindCropDialog() {
  if (!cropDialog) return;

  const btnCropClose = $('#btn-crop-close');
  const btnCropReset = $('#btn-crop-reset');
  const btnCropApply = $('#btn-crop-apply');

  if (btnCropClose) btnCropClose.addEventListener('click', () => closeCrop());
  if (btnCropReset) btnCropReset.addEventListener('click', resetCrop);
  if (btnCropApply) btnCropApply.addEventListener('click', applyCropResult);
  cropDialog.addEventListener('close', () => closeCrop());
  cropDialog.addEventListener('click', (event) => {
    if (event.target === cropDialog) closeCrop();
  });

  if (cropZoom) {
    cropZoom.addEventListener('input', () => {
      if (!cropState) return;
      cropState.zoom = clamp(Number(cropZoom.value) / 100, 1, 4);
      clampCropOffset();
      applyCropTransform();
    });
  }

  if (cropStage) {
    let drag = null;
    cropStage.addEventListener('pointerdown', (event) => {
      if (!cropState) return;
      drag = { x: event.clientX, y: event.clientY, ox: cropState.offsetX, oy: cropState.offsetY };
      cropStage.classList.add('is-dragging');
      if (cropStage.setPointerCapture) cropStage.setPointerCapture(event.pointerId);
    });
    cropStage.addEventListener('pointermove', (event) => {
      if (!drag || !cropState) return;
      cropState.offsetX = drag.ox + (event.clientX - drag.x);
      cropState.offsetY = drag.oy + (event.clientY - drag.y);
      clampCropOffset();
      applyCropTransform();
    });
    const endDrag = (event) => {
      if (!drag) return;
      drag = null;
      cropStage.classList.remove('is-dragging');
      if (cropStage.hasPointerCapture && cropStage.hasPointerCapture(event.pointerId)) {
        cropStage.releasePointerCapture(event.pointerId);
      }
    };
    cropStage.addEventListener('pointerup', endDrag);
    cropStage.addEventListener('pointercancel', endDrag);
    cropStage.addEventListener(
      'wheel',
      (event) => {
        if (!cropState) return;
        event.preventDefault();
        cropState.zoom = clamp(cropState.zoom * (1 - event.deltaY * 0.0015), 1, 4);
        if (cropZoom) cropZoom.value = String(Math.round(cropState.zoom * 100));
        clampCropOffset();
        applyCropTransform();
      },
      { passive: false }
    );
  }
}

async function refreshStickerImage() {
  const src = state.stickerImage || '';
  if (src === stickerImageSrc) return;
  stickerImageSrc = src;
  stickerImageEl = await loadImageElement(src);
}

/* ---------------- 状态应用 ---------------- */
function applyTheme() {
  document.documentElement.dataset.theme = state.theme;
  if (themeLabel) themeLabel.textContent = state.theme === 'dark' ? '浅色' : '深色';
}

/* ---------------- 左右分栏宽度 ---------------- */
const CONSOLE_MIN = 260;
const CONSOLE_MAX = 560;
const STAGE_MIN = 340;

function resolveConsoleWidth(requested) {
  const total = layoutEl ? layoutEl.getBoundingClientRect().width : 0;
  const maxAllowed = total
    ? Math.max(CONSOLE_MIN, Math.min(CONSOLE_MAX, total - STAGE_MIN - 12))
    : CONSOLE_MAX;
  return Math.round(clamp(Number(requested) || CONSOLE_MIN, CONSOLE_MIN, maxAllowed));
}

function applyConsoleWidth() {
  if (!layoutEl) return;
  const applied = resolveConsoleWidth(state.consoleWidth);
  layoutEl.style.setProperty('--console-w', `${applied}px`);
  if (layoutResizer) layoutResizer.setAttribute('aria-valuenow', String(applied));
}

function applyConsoleState() {
  const collapsed = Boolean(state.consoleCollapsed);
  app.classList.toggle('console-collapsed', collapsed);
  if (btnConsoleToggle) btnConsoleToggle.setAttribute('aria-expanded', String(!collapsed));
  if (consoleLabel) consoleLabel.textContent = collapsed ? '换装' : '收起换装';
  applyConsoleWidth();
}

/* ---------------- 沉浸界面：隐藏 HUD / 播放胶囊 ---------------- */
function setHudHidden(hidden) {
  hudHidden = Boolean(hidden);
  app.classList.toggle('hud-hidden', hudHidden);
  if (btnHud) {
    btnHud.setAttribute('aria-pressed', String(hudHidden));
    btnHud.setAttribute('aria-label', hudHidden ? '显示界面' : '进入纯净视图');
  }
  if (hudLabel) hudLabel.textContent = hudHidden ? '显示界面' : '纯净视图';
  if (!hudHidden) {
    // 恢复界面时同步一次控制台状态
    applyConsoleState();
  }
}

function setTransportMin(min) {
  transportMin = Boolean(min);
  if (!transportEl) return;
  transportEl.classList.toggle('is-min', transportMin);
  if (transportToggleLabel) transportToggleLabel.textContent = transportMin ? '展开' : '收起';
  if (btnTransportToggle) {
    btnTransportToggle.setAttribute('aria-expanded', String(!transportMin));
    btnTransportToggle.setAttribute('aria-label', transportMin ? '展开播放控制' : '收起播放控制');
  }
}

/* ---------------- 爆炸拆解视图 ---------------- */
function syncExplodeUI(value) {
  const percent = Math.round(clamp(Number(value) || 0, 0, 1) * 100);
  if (explodeRange) {
    explodeRange.value = String(percent);
    setRangeFill(explodeRange);
  }
  if (explodeValue) explodeValue.textContent = `${percent}%`;
  if (explodeSwitch) explodeSwitch.setAttribute('aria-checked', String(percent > 4));
}

function setExplodeTarget(value) {
  const level = clamp(Number(value) || 0, 0, 1);
  syncExplodeUI(level);
  if (level > 0.02 && engine.playing) engine.pause();
  if (sceneReady) sceneApi.setExplode(level);
}

function toggleExplode() {
  const current = explodeRange ? Number(explodeRange.value) / 100 : 0;
  setExplodeTarget(current > 0.5 ? 0 : 1);
}

function waitAssemble() {
  return new Promise((resolve) => window.setTimeout(resolve, 780));
}

function togglePlayback() {
  if (sceneReady && sceneApi.isExploded && sceneApi.isExploded()) {
    setExplodeTarget(0);
    window.setTimeout(() => engine.toggle(), 780);
    return;
  }
  engine.toggle();
}

function showPartCallout(info, clientX, clientY) {
  if (!partCallout) return;
  if (!info) {
    partCallout.hidden = true;
    return;
  }
  if (partCalloutName) partCalloutName.textContent = info.name || '';
  if (partCalloutDesc) partCalloutDesc.textContent = info.desc || '';
  partCallout.hidden = false;
  const width = 236;
  const height = 76;
  const left = clamp(clientX + 18, 12, Math.max(12, window.innerWidth - width - 12));
  const top = clamp(clientY + 18, 12, Math.max(12, window.innerHeight - height - 12));
  partCallout.style.left = `${left}px`;
  partCallout.style.top = `${top}px`;
}

function applyAudioState() {
  engine.setVolume(state.muted ? 0 : state.volume);
  engine.setLoopMode(state.loopMode);
  engine.applyListeningMode(state.listeningMode);
  engine.setFilterFreq(state.filter);
  engine.setNoise(state.noise, state.noiseLevel);
}

/* ---------------- 一曲一碟：唱片外观桥接 ----------------
   每首曲目拥有独立唱片外观；工作台控件读写「当前曲目」的唱片，
   切歌 / 换碟时各曲目的外观互不覆盖。 */
function currentRecord() {
  const track = engine.currentTrack;
  return (track && track.record) || makeDefaultRecord(0);
}

/* 把唱片外观镜像到工作台全局 state，供分段按钮 / 取色器同步显示 */
function mirrorRecord(record) {
  if (!record) return;
  state.record = VALID.record.includes(record.finish) ? record.finish : 'black';
  state.vinylColor = record.color || DEFAULT_STATE.vinylColor;
  state.stickerStyle = VALID.stickerStyle.includes(record.stickerStyle) ? record.stickerStyle : 'label';
  state.stickerColor = record.stickerColor || '#d9a85a';
  state.stickerImage = record.stickerImage || null;
}

/* 把唱片外观转成 3D 场景可消费的结构（封面 dataURL 解析为 Image 元素） */
function toSceneRecord(record, imageEl) {
  if (!record) return null;
  return {
    finish: record.finish,
    color: record.color,
    stickerStyle: record.stickerStyle,
    stickerColor: record.stickerColor,
    image: imageEl || null,
    side: record.side === 'B' ? 'B' : 'A',
  };
}

/* 解析唱片封面图（带缓存，避免重复解码） */
function loadRecordImage(src) {
  if (!src) return Promise.resolve(null);
  if (recordImageCache.has(src)) return Promise.resolve(recordImageCache.get(src));
  return loadImageElement(src).then((image) => {
    if (image) recordImageCache.set(src, image);
    return image;
  });
}

function updateMiniVinyl(record) {
  if (!miniVinyl) return;
  const color = (record && record.stickerColor) || state.stickerColor;
  miniVinyl.style.setProperty('--mini-color', color);
}

/* 把当前曲目的唱片外观套用到 3D 唱盘（异步等待封面解码） */
async function applyCurrentRecord() {
  const record = currentRecord();
  mirrorRecord(record);
  const token = ++recordApplyToken;
  const image = await loadRecordImage(record.stickerImage);
  if (token !== recordApplyToken) return;
  stickerImageSrc = record.stickerImage || '';
  stickerImageEl = image;
  if (sceneReady) sceneApi.setDiscAppearance(toSceneRecord(record, image));
  updateMiniVinyl(record);
  syncControls();
}

/* 拖拽取色等连续操作：只做即时预览，不落库 */
function previewRecord(patch) {
  const record = { ...currentRecord(), ...patch };
  mirrorRecord(record);
  if (sceneReady) sceneApi.setDiscAppearance(toSceneRecord(record, stickerImageEl));
  updateMiniVinyl(record);
}

/* 把补丁写入「当前曲目」的唱片并落库 */
function commitRecord(patch) {
  if (!patch || !Object.keys(patch).length) return;
  engine.updateCurrentRecord(patch);
}

function applyVisualState() {
  sceneApi.setBodyStyle(state.body);
  sceneApi.setArmType(state.arm);
  sceneApi.setCoverState(state.cover);
  sceneApi.setLighting(state.lighting);
  sceneApi.setEnvironment(state.environment);
  sceneApi.setNeon(state.neon);
  sceneApi.setRpm(state.rpm);
  applyCurrentRecord();
}

function applyAll() {
  applyTheme();
  applyConsoleState();
  applyAudioState();
  applyVisualState();
  syncControls();
  renderTrackList();
}

/* ---------------- 控件同步 ---------------- */
function formatFilter(value) {
  return `${(value / 1000).toFixed(1)} kHz`;
}

function setRangeFill(input) {
  if (!input) return;
  const min = Number(input.min) || 0;
  const max = Number(input.max) || 100;
  const value = Number(input.value) || 0;
  const percent = max > min ? ((value - min) / (max - min)) * 100 : 0;
  input.style.setProperty('--val', `${clamp(percent, 0, 100)}%`);
}

function updateMuteUI() {
  if (!muteBtn) return;
  const isMuted = Boolean(state.muted);
  muteBtn.classList.toggle('is-muted', isMuted);
  muteBtn.setAttribute('aria-pressed', String(isMuted));
  const label = isMuted ? '取消静音' : '静音';
  muteBtn.setAttribute('aria-label', label);
  muteBtn.setAttribute('title', isMuted ? '点击恢复音量' : '点击静音');
}

function syncControls() {
  const groups = $$('[data-group]');
  groups.forEach((group) => {
    const key = group.dataset.group;
    const current = key === 'rpm' ? String(state.rpm) : state[key];
    group.querySelectorAll('button[data-value]').forEach((button) => {
      button.setAttribute('aria-pressed', String(button.dataset.value === String(current)));
    });
  });

  if (neonSwitch) neonSwitch.setAttribute('aria-checked', String(Boolean(state.neon)));
  if (normalizeSwitch) normalizeSwitch.setAttribute('aria-checked', String(Boolean(state.noise)));
  if (sfxSwitch) sfxSwitch.setAttribute('aria-checked', String(Boolean(state.sfx)));
  if (stickerColorInput) stickerColorInput.value = state.stickerColor;
  if (vinylColorInput) vinylColorInput.value = state.vinylColor;

  if (volumeInput) {
    volumeInput.value = String(Math.round(state.volume * 100));
    setRangeFill(volumeInput);
  }
  updateMuteUI();
  if (noiseSlider) {
    noiseSlider.value = String(Math.round(state.noiseLevel * 100));
    setRangeFill(noiseSlider);
  }
  if (noiseSliderValue) noiseSliderValue.textContent = `${Math.round(state.noiseLevel * 100)}%`;
  if (filterSlider) {
    filterSlider.value = String(state.filter);
    setRangeFill(filterSlider);
  }
  if (filterSliderValue) filterSliderValue.textContent = formatFilter(state.filter);

  if (loopBtn) {
    loopBtn.classList.toggle('is-one', state.loopMode === 'one');
    loopBtn.classList.toggle('is-off', state.loopMode === 'off');
    loopBtn.setAttribute(
      'aria-label',
      `循环模式：${state.loopMode === 'list' ? '列表循环' : state.loopMode === 'one' ? '单曲循环' : '不循环'}`
    );
  }
  if (loopLabel) {
    loopLabel.textContent = state.loopMode === 'list' ? '列表' : state.loopMode === 'one' ? '单曲' : '关闭';
  }

  if (miniVinyl) miniVinyl.style.setProperty('--mini-color', state.stickerColor);
  syncCoverSwatch();
}

/* ---------------- 播放器 UI ---------------- */
function formatTime(seconds) {
  const value = Number(seconds);
  if (!Number.isFinite(value) || value <= 0) return '0:00';
  const total = Math.floor(value);
  const minutes = Math.floor(total / 60);
  const rest = total % 60;
  return `${minutes}:${String(rest).padStart(2, '0')}`;
}

function updateNowPlaying(track) {
  if (!track) {
    if (nowTitle) nowTitle.textContent = '—';
    if (nowSub) nowSub.textContent = '从歌单选择一首开始';
    if (stageTitle) stageTitle.textContent = '等待播放';
    if (stageSub) stageSub.textContent = '拖入音频，或按下播放试听内置合成曲目';
    if (timeTotal) timeTotal.textContent = '0:00';
    return;
  }
  if (nowTitle) nowTitle.textContent = track.name;
  if (nowSub) nowSub.textContent = `${track.kind === 'synth' ? '内置合成' : '本地文件'} · ${formatTime(track.duration)}`;
  if (stageTitle) stageTitle.textContent = track.name;
  if (stageSub) stageSub.textContent = `${track.artist || 'groove3D'} · ${formatTime(track.duration)}`;
  if (timeTotal) timeTotal.textContent = formatTime(track.duration);
}

function handleEngineState() {
  const snapshot = engine.getState();
  const isPlaying = Boolean(snapshot.playing);

  if (playBtn) {
    playBtn.classList.toggle('is-playing', isPlaying);
    playBtn.setAttribute('aria-label', isPlaying ? '暂停' : '播放');
  }
  if (miniVinyl) miniVinyl.classList.toggle('is-spinning', isPlaying);
  if (statusDot) statusDot.classList.toggle('is-playing', isPlaying);
  sceneApi.setPlaying(isPlaying);

  if (snapshot.loopMode !== state.loopMode) {
    state.loopMode = snapshot.loopMode;
    schedulePersist();
  }

  updateNowPlaying(snapshot.track);
  syncControls();
}

/* ---------------- 一曲一碟：换碟编排 ---------------- */
/* 唱盘上当前是否有唱片 */
function deckHasDisc() {
  if (!sceneReady) return true;
  return sceneApi.hasDisc ? sceneApi.hasDisc() : true;
}

/* 把右侧唱片架各条目在视口中的中心同步给 3D 场景，作为出架 / 归架锚点 */
function syncShelfAnchors() {
  if (!sceneReady || !sceneApi.setShelfAnchor) return;
  if (sceneApi.clearShelfAnchors) sceneApi.clearShelfAnchors();
  if (!shelfRail) return;
  const railRect = shelfRail.getBoundingClientRect();
  shelfRail.querySelectorAll('.shelf-card').forEach((card) => {
    const rect = card.getBoundingClientRect();
    // 锚点取卡片左缘垂直居中，作为碟片与架子交接的可视边缘
    const edgeX = rect.left + 2;
    const slotX = rect.left + Math.max(20, rect.width * 0.58);
    const y = rect.top + rect.height / 2;
    const clampX = (value) => (railRect.width ? clamp(value, railRect.left + 4, railRect.right - 4) : value);
    sceneApi.setShelfAnchor(card.dataset.id, {
      x: clampX(edgeX),
      y: railRect.height ? clamp(y, railRect.top + 6, railRect.bottom - 6) : y,
      slotX: clampX(slotX),
    });
  });
}

/* 播放一次唱片架条目的高亮反馈（归架 / 抽出） */
function pulseShelfCard(id, className) {
  if (!shelfRail || !id) return;
  const safeId = window.CSS && window.CSS.escape ? window.CSS.escape(id) : id;
  const card = shelfRail.querySelector(`.shelf-card[data-id="${safeId}"]`);
  if (!card) return;
  card.classList.remove(className);
  void card.offsetWidth;
  card.classList.add(className);
  window.setTimeout(() => card.classList.remove(className), 780);
}

/* 给目标唱片架条目一个“抽出”提示 */
function markShelfPulling(id) {
  if (!shelfRail) return;
  shelfRail.querySelectorAll('.shelf-card').forEach((card) => {
    card.classList.toggle('is-pulling', Boolean(id) && card.dataset.id === id);
  });
}

function waitForShelf() {
  return new Promise((resolve) => window.setTimeout(resolve, 340));
}

/* 把某首曲目送上唱盘：先动画换碟，落针后再切歌播放 */
async function loadTrackToDeck(index, autoplay = true, dropPoint = null) {
  const track = engine.tracks[index];
  if (!track) return;
  const current = engine.currentTrack;
  if (current && current.id === track.id && deckHasDisc()) {
    togglePlayback();
    return;
  }
  const record = track.record || makeDefaultRecord(index);
  const image = await loadRecordImage(record.stickerImage);
  if (!sceneReady) {
    engine.select(index, autoplay);
    return;
  }
  // 处于爆炸拆解时，先合拢整机再换碟，避免悬空穿模
  if (sceneApi.isExploded && sceneApi.isExploded()) {
    setExplodeTarget(0);
    await waitAssemble();
  }
  // 唱片架收起时先展开，等布局稳定后再读取条目坐标
  if (!shelfOpen) {
    setShelf(true);
    await waitForShelf();
  }
  // 目标条目若在长列表里滚出视野，先滚到可见位置
  if (shelfRail) {
    const targetCard = shelfRail.querySelector(`.shelf-card[data-id="${track.id}"]`);
    if (targetCard && targetCard.scrollIntoView) targetCard.scrollIntoView({ block: 'nearest' });
  }
  syncShelfAnchors();
  sceneApi.setProgress(0);
  pendingSeat = { index, autoplay };
  markShelfPulling(track.id);
  const meta = { id: track.id, index, autoplay };
  if (dropPoint) {
    meta.dropClientX = dropPoint.x;
    meta.dropClientY = dropPoint.y;
  }
  sceneApi.changeDisc(toSceneRecord(record, image), meta);
}

function stepTrack(delta) {
  const tracks = engine.tracks;
  if (!tracks.length) return;
  const index = (engine.currentIndex + delta + tracks.length) % tracks.length;
  loadTrackToDeck(index, true);
}

/* 唱片架上的快捷翻面：当前唱盘上的唱片走完整物理翻面，其余只切换该曲目的 A/B 状态 */
function flipShelfTrack(id) {
  if (!id) return;
  const track = engine.getTrackById(id);
  if (!track) return;
  const isCurrent = engine.currentTrack && engine.currentTrack.id === id;
  const idle = !sceneApi.discState || sceneApi.discState() === 'idle';
  if (isCurrent && sceneReady && idle && deckHasDisc()) {
    flipCurrentDisc();
    return;
  }
  const side = engine.flipTrackSide(id);
  if (side) toast(`「${track.name}」已翻到 ${side} 面`);
}

/* 翻面：抬起 → 空中 180° 翻转 → 落回，并切换 SIDE A / B */
function flipCurrentDisc() {
  if (!sceneReady) {
    toast('3D 场景不可用，无法翻面', 'error');
    return;
  }
  // 爆炸拆解状态下先合拢再翻面
  if (sceneApi.isExploded && sceneApi.isExploded()) {
    setExplodeTarget(0);
    window.setTimeout(() => flipCurrentDisc(), 780);
    return;
  }
  if (!engine.currentTrack) {
    toast('先选一首曲目上盘再翻面', 'error');
    return;
  }
  if (sceneApi.discState && sceneApi.discState() !== 'idle') return;
  const track = engine.currentTrack;
  if (engine.playing) engine.pause();
  if (!sceneApi.flipDisc({ reason: 'button', id: track.id })) {
    toast('唱片正在换碟中，稍后再翻面', 'info', 1800);
  }
}

/* ---------------- 一曲一碟：封套卡与唱片架 ---------------- */
function buildSleeve(track, index, compact = false) {
  const record = track.record || makeDefaultRecord(index);
  const sleeve = document.createElement('span');
  sleeve.className = compact ? 'sleeve sleeve-sm' : 'sleeve';

  const disc = document.createElement('span');
  disc.className = 'sleeve-disc';
  disc.style.setProperty('--disc-color', record.color || '#0b0b0e');
  sleeve.appendChild(disc);

  const cover = document.createElement('span');
  cover.className = 'sleeve-cover';
  if (record.stickerImage) cover.style.backgroundImage = `url("${record.stickerImage}")`;
  const side = document.createElement('span');
  side.className = 'sleeve-side';
  side.textContent = record.side === 'B' ? 'B' : 'A';
  cover.appendChild(side);
  sleeve.appendChild(cover);

  return sleeve;
}

function renderShelf() {
  if (!shelfRail) return;
  const tracks = engine.getTracks();
  const current = engine.currentTrack;
  const currentId = current ? current.id : null;

  shelfRail.textContent = '';
  if (!tracks.length) {
    const empty = document.createElement('p');
    empty.className = 'shelf-empty';
    empty.textContent = '唱片架是空的，先导入音频吧。';
    shelfRail.appendChild(empty);
    return;
  }

  tracks.forEach((track, index) => {
    const record = track.record || makeDefaultRecord(index);
    const onDeck = track.id === currentId && deckHasDisc();
    const card = document.createElement('div');
    card.className = 'shelf-card';
    card.dataset.id = track.id;
    card.dataset.index = String(index);
    card.setAttribute('role', 'button');
    card.tabIndex = 0;
    if (onDeck) card.classList.add('is-active');
    card.title = `拖到唱盘，或点击让「${track.name}」上盘`;
    card.appendChild(buildSleeve(track, index, true));

    const info = document.createElement('span');
    info.className = 'shelf-info';

    const label = document.createElement('span');
    label.className = 'shelf-label';
    label.textContent = track.name;
    info.appendChild(label);

    const deck = document.createElement('span');
    deck.className = 'shelf-deck';
    deck.textContent = onDeck ? 'ON DECK' : `${track.kind === 'synth' ? '内置' : '本地'}`;
    if (onDeck) deck.classList.add('is-on');
    info.appendChild(deck);
    card.appendChild(info);

    const flip = document.createElement('button');
    flip.type = 'button';
    flip.className = 'shelf-flip';
    flip.dataset.flip = track.id;
    flip.textContent = record.side === 'B' ? 'B' : 'A';
    flip.title = '切换 A / B 面';
    flip.setAttribute('aria-label', `切换「${track.name}」的 A / B 面`);
    card.appendChild(flip);

    shelfRail.appendChild(card);
  });
}

function setShelf(open) {
  shelfOpen = Boolean(open);
  if (shelfEl) {
    shelfEl.classList.toggle('is-open', shelfOpen);
    shelfEl.setAttribute('aria-hidden', String(!shelfOpen));
  }
  if (btnShelf) btnShelf.setAttribute('aria-expanded', String(shelfOpen));
  if (shelfOpen) renderShelf();
  // 唱片架展开时收起换装工作台，保持画面克制
  if (shelfOpen && !state.consoleCollapsed) {
    state.consoleCollapsed = true;
    applyConsoleState();
    schedulePersist();
  }
  if (state.shelfOpen !== shelfOpen) {
    state.shelfOpen = shelfOpen;
    schedulePersist();
  }
}

/* ---------------- 一曲一碟：从封套拖拽上盘 ---------------- */
function isOverDeck(clientX, clientY) {
  if (!stageEl) return false;
  const rect = stageEl.getBoundingClientRect();
  return clientX >= rect.left && clientX <= rect.right && clientY >= rect.top && clientY <= rect.bottom;
}

function createDragGhost(track, index) {
  const record = track.record || makeDefaultRecord(index);
  const ghost = document.createElement('div');
  ghost.className = 'record-ghost';
  ghost.style.setProperty('--disc-color', record.color || '#0b0b0e');
  ghost.style.setProperty('--label-color', record.stickerColor || '#d9a85a');
  if (record.stickerImage) ghost.style.setProperty('--cover-image', `url("${record.stickerImage}")`);
  document.body.appendChild(ghost);
  return ghost;
}

function moveDragGhost(ghost, x, y) {
  ghost.style.transform = `translate3d(${x}px, ${y}px, 0) translate(-50%, -50%)`;
}

function beginSleeveDrag(event, index) {
  if (event.button !== 0) return;
  const track = engine.tracks[index];
  if (!track) return;

  const pointerId = event.pointerId;
  const startX = event.clientX;
  const startY = event.clientY;
  const originCard = event.target.closest('.shelf-card, .track');
  let ghost = null;
  let active = false;
  let coverOpened = false;

  const onMove = (moveEvent) => {
    if (moveEvent.pointerId !== pointerId) return;
    if (!active && Math.hypot(moveEvent.clientX - startX, moveEvent.clientY - startY) > 6) {
      active = true;
      shelfDrag = { index, id: track.id };
      ghost = createDragGhost(track, index);
      document.body.classList.add('is-sleeve-dragging');
      // 被拖动的条目抬起，唱片架保留在侧边作为来源反馈
      if (originCard) originCard.classList.add('is-dragging');
      if (shelfEl) shelfEl.classList.add('is-item-dragging');
      // 拖拽期间锁定 3D 相机，避免与放置操作冲突
      if (sceneReady) sceneApi.setControlsEnabled(false);
      // 从歌单抽屉拖出时收起抽屉，露出 3D 唱盘
      if (drawerOpen) setDrawer(false);
      syncShelfAnchors();
    }
    if (!active) return;
    moveEvent.preventDefault();
    moveDragGhost(ghost, moveEvent.clientX, moveEvent.clientY);
    const over = isOverDeck(moveEvent.clientX, moveEvent.clientY);
    ghost.classList.toggle('is-over', over);
    if (sceneReady) {
      sceneApi.setDropHint(over);
      // 防尘罩盖着时先掀开，方便唱片放入
      if (over && !coverOpened && state.cover === 'closed') {
        coverOpened = true;
        applyGroupValue('cover', 'half');
      }
    }
  };

  const onUp = (upEvent) => {
    if (upEvent.pointerId !== pointerId) return;
    window.removeEventListener('pointermove', onMove);
    window.removeEventListener('pointerup', onUp);
    window.removeEventListener('pointercancel', onUp);
    if (!active) return;
    const over = isOverDeck(upEvent.clientX, upEvent.clientY);
    document.body.classList.remove('is-sleeve-dragging');
    if (originCard) originCard.classList.remove('is-dragging');
    if (shelfEl) shelfEl.classList.remove('is-item-dragging');
    if (sceneReady) {
      sceneApi.setDropHint(false);
      sceneApi.setControlsEnabled(true);
    }
    if (ghost) {
      if (!over && originCard) {
        // 未落在唱盘：平滑飞回唱片架原位
        const rect = originCard.getBoundingClientRect();
        ghost.style.transition = 'transform .36s cubic-bezier(0.22, 0.8, 0.28, 1), opacity .36s ease';
        ghost.style.opacity = '0.12';
        moveDragGhost(ghost, rect.left + rect.width / 2, rect.top + rect.height / 2);
        window.setTimeout(() => ghost.remove(), 400);
      } else {
        ghost.remove();
      }
    }
    shelfDrag = null;
    suppressTrackClick = true;
    window.setTimeout(() => {
      suppressTrackClick = false;
    }, 0);
    if (over) loadTrackToDeck(index, true, { x: upEvent.clientX, y: upEvent.clientY });
  };

  window.addEventListener('pointermove', onMove, { passive: false });
  window.addEventListener('pointerup', onUp);
  window.addEventListener('pointercancel', onUp);
}

function renderTrackList() {
  if (!trackList) return;
  const tracks = engine.getTracks();
  const current = engine.currentTrack;
  const currentId = current ? current.id : null;

  trackList.textContent = '';
  if (!tracks.length) {
    const empty = document.createElement('li');
    empty.className = 'empty-hint';
    empty.textContent = '歌单是空的，先导入一首本地音频吧。';
    trackList.appendChild(empty);
  }

  tracks.forEach((track, index) => {
    const item = document.createElement('li');
    item.className = 'track';
    item.dataset.id = track.id;
    if (track.id === currentId) item.classList.add('is-active');

    const number = document.createElement('span');
    number.className = 'track-index';
    number.textContent = String(index + 1).padStart(2, '0');
    item.appendChild(number);

    const main = document.createElement('button');
    main.type = 'button';
    main.className = 'track-main';
    main.title = `按住拖到唱盘，或点击让「${track.name}」上盘`;
    main.appendChild(buildSleeve(track, index));

    const meta = document.createElement('span');
    meta.className = 'track-meta';

    const title = document.createElement('span');
    title.className = 'track-title';
    title.textContent = track.name;
    if (track.kind === 'synth') {
      const badge = document.createElement('span');
      badge.className = 'track-badge';
      badge.textContent = '内置';
      title.appendChild(badge);
    }
    meta.appendChild(title);

    const sub = document.createElement('span');
    sub.className = 'track-sub';
    const finishLabel = VALID.record.includes(track.record && track.record.finish) ? track.record.finish : 'black';
    sub.textContent = `${track.artist || '未知来源'} · ${formatTime(track.duration)} · ${
      finishLabel === 'color' ? '彩胶' : finishLabel === 'metal' ? '金属' : '黑胶'
    }`;
    meta.appendChild(sub);
    main.appendChild(meta);

    if (track.id === currentId && deckHasDisc()) {
      const deck = document.createElement('span');
      deck.className = 'track-deck';
      deck.textContent = 'ON DECK';
      main.appendChild(deck);
    }
    item.appendChild(main);

    const actions = document.createElement('div');
    actions.className = 'track-actions';

    const makeAction = (action, label, titleText, disabled = false) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'icon-mini';
      button.dataset.act = action;
      button.title = titleText;
      button.setAttribute('aria-label', titleText);
      button.textContent = label;
      button.disabled = disabled;
      return button;
    };

    const handle = document.createElement('button');
    handle.type = 'button';
    handle.className = 'icon-mini track-drag';
    handle.dataset.act = 'drag';
    handle.title = '按住拖动排序';
    handle.setAttribute('aria-label', '按住拖动排序');
    handle.textContent = '⠿';
    actions.appendChild(handle);

    actions.appendChild(makeAction('rename', '改', '重命名'));
    actions.appendChild(makeAction('delete', '删', '从歌单删除', track.kind !== 'file'));
    item.appendChild(actions);

    trackList.appendChild(item);
  });

  if (trackCount) trackCount.textContent = `${tracks.length} 首曲目`;
  if (shelfOpen) renderShelf();
}

function updateTimeline() {
  if (!seekInput) return;
  const track = engine.currentTrack;
  const duration = track ? track.duration || 0 : 0;
  const position = engine.getPosition();

  if (!seeking) {
    const ratio = duration > 0 ? position / duration : 0;
    seekInput.value = String(Math.round(ratio * 1000));
    setRangeFill(seekInput);
    const text = formatTime(position);
    if (text !== lastCurrentText) {
      lastCurrentText = text;
      if (timeCurrent) timeCurrent.textContent = text;
    }
  }
  if (timeTotal && track) timeTotal.textContent = formatTime(duration);
}

function startFrameLoop() {
  const loop = () => {
    requestAnimationFrame(loop);
    if (!document.hidden) {
      updateTimeline();
      const track = engine.currentTrack;
      const duration = track ? track.duration || 0 : 0;
      sceneApi.setProgress(duration > 0 ? engine.getPosition() / duration : 0);
      sceneApi.setEnergy(engine.getEnergy());
    }
  };
  requestAnimationFrame(loop);
}

/* ---------------- 换装 ---------------- */
function applyGroupValue(key, rawValue) {
  switch (key) {
    case 'body':
      state.body = rawValue;
      sceneApi.setBodyStyle(rawValue);
      break;
    case 'record': {
      // 盘面材质写入当前唱片；切到彩胶时给一个明亮的默认色
      const patch = { finish: rawValue };
      const isDarkColor = /^#(0[0-9a-fA-F]|1[0-9a-fA-F])/i.test(state.vinylColor || '');
      if (rawValue === 'color' && isDarkColor) patch.color = '#2b4bd8';
      if (rawValue === 'metal' && isDarkColor) patch.color = '#b8c0c9';
      state.record = rawValue;
      if (patch.color) state.vinylColor = patch.color;
      commitRecord(patch);
      break;
    }
    case 'arm':
      state.arm = rawValue;
      sceneApi.setArmType(rawValue);
      break;
    case 'cover':
      state.cover = rawValue;
      sceneApi.setCoverState(rawValue);
      engine.playSfx(rawValue === 'closed' ? 'coverClose' : 'coverOpen');
      break;
    case 'stickerStyle':
      state.stickerStyle = rawValue;
      commitRecord({ stickerStyle: rawValue });
      break;
    case 'lighting':
      state.lighting = rawValue;
      sceneApi.setLighting(rawValue);
      break;
    case 'environment':
      state.environment = rawValue;
      sceneApi.setEnvironment(rawValue);
      break;
    case 'rpm':
      state.rpm = Number(rawValue) === 45 ? 45 : 33.33;
      sceneApi.setRpm(state.rpm);
      break;
    case 'listeningMode':
      applyListeningMode(rawValue);
      return;
    default:
      return;
  }
  syncControls();
  schedulePersist();
}

function applyListeningMode(mode) {
  const preset = LISTENING_MODES[mode] || LISTENING_MODES.warm;
  state.listeningMode = preset.key;
  state.filter = preset.filter;
  state.noise = preset.noiseEnabled;
  state.noiseLevel = preset.noiseLevel;
  engine.applyListeningMode(preset.key);
  engine.setFilterFreq(state.filter);
  engine.setNoise(state.noise, state.noiseLevel);
  syncControls();
  schedulePersist();
}

/* ---------------- 预设 ---------------- */
function snapshotConfig() {
  const config = {};
  CONFIG_KEYS.forEach((key) => {
    config[key] = state[key];
  });
  return config;
}

function renderPresets() {
  if (!presetListEl) return;
  presetListEl.textContent = '';
  if (!presets.length) {
    const empty = document.createElement('p');
    empty.className = 'empty-hint';
    empty.textContent = '还没有自定义预设，调好外观后点“保存”。';
    presetListEl.appendChild(empty);
    return;
  }

  presets.forEach((preset) => {
    const row = document.createElement('div');
    row.className = 'preset-chip';

    const applyButton = document.createElement('button');
    applyButton.type = 'button';
    applyButton.className = 'preset-apply';
    applyButton.dataset.id = preset.id;
    applyButton.title = '应用这套搭配';

    const name = document.createElement('span');
    name.textContent = preset.name;
    applyButton.appendChild(name);

    const bodyInfo = document.createElement('em');
    const bodyStyle = BODY_STYLES[preset.config.body];
    bodyInfo.textContent = bodyStyle ? bodyStyle.label : '配置';
    applyButton.appendChild(bodyInfo);
    row.appendChild(applyButton);

    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'preset-remove';
    remove.dataset.remove = preset.id;
    remove.setAttribute('aria-label', `删除预设 ${preset.name}`);
    remove.title = '删除此预设';
    remove.textContent = '×';
    row.appendChild(remove);

    presetListEl.appendChild(row);
  });
}

/* 把配置里的唱片外观补丁推到「当前曲目」的唱片 */
function pushRecordFromConfig(config) {
  const patch = {};
  if ('record' in config) patch.finish = config.record;
  if ('vinylColor' in config) patch.color = config.vinylColor;
  if ('stickerStyle' in config) patch.stickerStyle = config.stickerStyle;
  if ('stickerColor' in config) patch.stickerColor = config.stickerColor;
  if ('stickerImage' in config) patch.stickerImage = config.stickerImage;
  if (Object.keys(patch).length) engine.updateCurrentRecord(patch);
}

async function applyPreset(preset) {
  const config = sanitizeConfig(preset.config);
  Object.assign(state, config);
  pushRecordFromConfig(config);
  if ('stickerImage' in config) await refreshStickerImage();
  applyAll();
  schedulePersist();
  toast(`已应用预设「${preset.name}」`);
}

function savePreset() {
  const name = (presetNameInput && presetNameInput.value.trim()) || `预设 ${presets.length + 1}`;
  const preset = {
    id: `preset-${Date.now()}`,
    name: name.slice(0, 20),
    config: snapshotConfig(),
  };
  presets = [preset, ...presets].slice(0, 20);
  persistPresets();
  renderPresets();
  if (presetNameInput) presetNameInput.value = '';
  toast('已保存当前搭配为预设');
}

/* ---------------- 导入与抽屉 ---------------- */
function setDrawer(open) {
  drawerOpen = Boolean(open);
  if (playlistDrawer) {
    playlistDrawer.classList.toggle('is-open', drawerOpen);
    playlistDrawer.setAttribute('aria-hidden', String(!drawerOpen));
  }
  if (btnPlaylist) btnPlaylist.setAttribute('aria-expanded', String(drawerOpen));
  if (drawerOpen && shelfOpen) setShelf(false);
  if (!scrim) return;
  if (drawerOpen) {
    scrim.hidden = false;
    requestAnimationFrame(() => scrim.classList.add('is-visible'));
  } else {
    scrim.classList.remove('is-visible');
    window.setTimeout(() => {
      if (!drawerOpen) scrim.hidden = true;
    }, 300);
  }
}

function hasFiles(event) {
  if (!event.dataTransfer) return false;
  const types = Array.from(event.dataTransfer.types || []);
  return types.includes('Files');
}

async function handleImport(fileList) {
  const files = Array.from(fileList || []);
  if (!files.length) return;
  toast(`正在导入 ${files.length} 个音频文件…`, 'info', 1800);
  try {
    const { added, failed, persisted } = await engine.importFiles(files);
    renderTrackList();
    if (added.length) {
      const failureNote = failed.length ? `，${failed.length} 首失败` : '';
      const saveNote = persisted === false ? '（本机存储空间不足，本次仅在当前会话可用）' : '，已保存到本机';
      if (!engine.playing) {
        const index = engine.tracks.findIndex((track) => track.id === added[0].id);
        if (index >= 0) engine.select(index, false);
        updateNowPlaying(engine.currentTrack);
        toast(`已导入 ${added.length} 首${failureNote}${saveNote}，按播放键开始`);
      } else {
        toast(`已导入 ${added.length} 首${failureNote}${saveNote}`);
      }
    } else if (failed.length) {
      const first = failed[0];
      toast(`导入失败：${first.name}（${first.message}）`, 'error', 3600);
    } else {
      toast('没有找到可导入的音频文件', 'error');
    }
  } catch (error) {
    toast(`导入失败：${error && error.message ? error.message : '未知错误'}`, 'error');
  }
}

/* ---------------- 对话弹窗 ---------------- */
function openRenameDialog(trackId) {
  const track = engine.tracks.find((item) => item.id === trackId);
  if (!track || !renameDialog || !renameInput) return;
  renameTrackId = trackId;
  renameInput.value = track.name;
  renameDialog.showModal();
  requestAnimationFrame(() => {
    renameInput.focus();
    renameInput.select();
  });
}

/* ---------------- 事件绑定 ---------------- */
function bindUI() {
  // 侧边面板
  const btnTheme = $('#btn-theme');
  if (btnTheme) {
    btnTheme.addEventListener('click', () => {
      state.theme = state.theme === 'dark' ? 'light' : 'dark';
      applyTheme();
      schedulePersist();
    });
  }

  if (btnConsoleToggle) {
    btnConsoleToggle.addEventListener('click', () => {
      state.consoleCollapsed = !state.consoleCollapsed;
      applyConsoleState();
      schedulePersist();
      // 工作台与唱片架互斥，避免多个大浮窗同时铺满四周
      if (!state.consoleCollapsed && shelfOpen) setShelf(false);
    });
  }

  if (btnHud) btnHud.addEventListener('click', () => setHudHidden(!hudHidden));
  if (btnHudRestore) btnHudRestore.addEventListener('click', () => setHudHidden(false));
  if (btnTransportToggle) {
    btnTransportToggle.addEventListener('click', () => setTransportMin(!transportMin));
  }

  // 左右分栏宽度调节
  if (layoutResizer && layoutEl) {
    let resizing = null;
    const endResize = (event) => {
      if (!resizing || (event && event.pointerId !== resizing.pointerId)) return;
      resizing = null;
      app.classList.remove('is-resizing');
      schedulePersist();
    };
    layoutResizer.addEventListener('pointerdown', (event) => {
      if (state.consoleCollapsed) return;
      event.preventDefault();
      resizing = { pointerId: event.pointerId };
      app.classList.add('is-resizing');
      try {
        layoutResizer.setPointerCapture(event.pointerId);
      } catch (error) {
        /* 忽略捕获失败 */
      }
    });
    layoutResizer.addEventListener('pointermove', (event) => {
      if (!resizing || event.pointerId !== resizing.pointerId) return;
      event.preventDefault();
      const rect = layoutEl.getBoundingClientRect();
      state.consoleWidth = resolveConsoleWidth(rect.right - event.clientX);
      applyConsoleWidth();
    });
    layoutResizer.addEventListener('pointerup', endResize);
    layoutResizer.addEventListener('pointercancel', endResize);
    layoutResizer.addEventListener('dblclick', () => {
      state.consoleWidth = DEFAULT_STATE.consoleWidth;
      applyConsoleWidth();
      schedulePersist();
    });
    layoutResizer.addEventListener('keydown', (event) => {
      let delta = 0;
      if (event.key === 'ArrowLeft') delta = 16;
      else if (event.key === 'ArrowRight') delta = -16;
      else return;
      event.preventDefault();
      event.stopPropagation();
      state.consoleWidth = resolveConsoleWidth(state.consoleWidth + delta);
      applyConsoleWidth();
      schedulePersist();
    });
    window.addEventListener('resize', () => applyConsoleWidth());
  }

  const btnHelp = $('#btn-help');
  if (btnHelp && helpDialog) {
    btnHelp.addEventListener('click', () => helpDialog.showModal());
  }
  const btnHelpClose = $('#btn-help-close');
  if (btnHelpClose && helpDialog) {
    btnHelpClose.addEventListener('click', () => helpDialog.close());
  }

  [helpDialog, renameDialog].forEach((dialog) => {
    if (!dialog) return;
    dialog.addEventListener('click', (event) => {
      if (event.target === dialog) dialog.close();
    });
  });

  // 歌单抽屉
  if (btnPlaylist) btnPlaylist.addEventListener('click', () => setDrawer(!drawerOpen));
  const btnDrawerClose = $('#btn-drawer-close');
  if (btnDrawerClose) btnDrawerClose.addEventListener('click', () => setDrawer(false));
  if (scrim) scrim.addEventListener('click', () => setDrawer(false));

  // 换装分组
  $$('[data-group]').forEach((group) => {
    group.addEventListener('click', (event) => {
      const button = event.target.closest('button[data-value]');
      if (!button || !group.contains(button)) return;
      if (button.dataset.value === 'cover' && !state.stickerImage) {
        if (stickerInput) stickerInput.click();
        return;
      }
      applyGroupValue(group.dataset.group, button.dataset.value);
    });
  });

  // 开关
  if (neonSwitch) {
    neonSwitch.addEventListener('click', () => {
      state.neon = !state.neon;
      sceneApi.setNeon(state.neon);
      syncControls();
      schedulePersist();
    });
  }
  if (normalizeSwitch) {
    normalizeSwitch.addEventListener('click', () => {
      state.noise = !state.noise;
      engine.setNoise(state.noise, state.noiseLevel);
      syncControls();
      schedulePersist();
    });
  }

  // 滑杆
  if (noiseSlider) {
    noiseSlider.addEventListener('input', () => {
      state.noiseLevel = clamp(Number(noiseSlider.value) / 100, 0, 1);
      if (!state.noise) state.noise = true;
      engine.setNoise(state.noise, state.noiseLevel);
      setRangeFill(noiseSlider);
      if (noiseSliderValue) noiseSliderValue.textContent = `${Math.round(state.noiseLevel * 100)}%`;
      if (normalizeSwitch) normalizeSwitch.setAttribute('aria-checked', 'true');
      schedulePersist();
    });
  }

  if (filterSlider) {
    filterSlider.addEventListener('input', () => {
      state.filter = clamp(Number(filterSlider.value), 300, 20000);
      engine.setFilterFreq(state.filter);
      setRangeFill(filterSlider);
      if (filterSliderValue) filterSliderValue.textContent = formatFilter(state.filter);
      schedulePersist();
    });
  }

  if (volumeInput) {
    volumeInput.addEventListener('input', () => {
      const value = clamp(Number(volumeInput.value) / 100, 0, 1);
      state.volume = value;
      if (value > 0) {
        state.muted = false;
        state.lastVolume = value;
      } else {
        state.muted = true;
      }
      engine.setVolume(state.muted ? 0 : value);
      setRangeFill(volumeInput);
      updateMuteUI();
      schedulePersist();
    });
  }

  if (muteBtn) {
    muteBtn.addEventListener('click', () => {
      if (state.muted) {
        state.muted = false;
        if (state.volume <= 0) state.volume = state.lastVolume > 0 ? state.lastVolume : 0.8;
      } else {
        state.muted = true;
        if (state.volume > 0) state.lastVolume = state.volume;
      }
      if (volumeInput) {
        volumeInput.value = String(Math.round(state.volume * 100));
        setRangeFill(volumeInput);
      }
      engine.setVolume(state.muted ? 0 : state.volume);
      updateMuteUI();
      schedulePersist();
    });
  }

  // 贴纸主色 / 彩胶颜色：拖动即时预览，松手落库到当前唱片
  if (stickerColorInput) {
    stickerColorInput.addEventListener('input', () => {
      if (/^#[0-9a-fA-F]{6}$/.test(stickerColorInput.value)) {
        previewRecord({ stickerColor: stickerColorInput.value });
        syncControls();
      }
    });
    stickerColorInput.addEventListener('change', () => {
      if (/^#[0-9a-fA-F]{6}$/.test(stickerColorInput.value)) {
        commitRecord({ stickerColor: stickerColorInput.value });
      }
    });
  }
  if (vinylColorInput) {
    vinylColorInput.addEventListener('input', () => {
      if (/^#[0-9a-fA-F]{6}$/.test(vinylColorInput.value)) {
        previewRecord({ color: vinylColorInput.value });
        syncControls();
      }
    });
    vinylColorInput.addEventListener('change', () => {
      if (/^#[0-9a-fA-F]{6}$/.test(vinylColorInput.value)) {
        commitRecord({ color: vinylColorInput.value });
      }
    });
  }
  if (sfxSwitch) {
    sfxSwitch.addEventListener('click', () => {
      state.sfx = !state.sfx;
      engine.setSfx(state.sfx);
      if (state.sfx) engine.playSfx('armDrop');
      syncControls();
      schedulePersist();
    });
  }
  if (btnFlip) {
    btnFlip.addEventListener('click', () => flipCurrentDisc());
  }
  if (explodeSwitch) {
    explodeSwitch.addEventListener('click', () => toggleExplode());
  }
  if (explodeRange) {
    explodeRange.addEventListener('input', () => {
      setExplodeTarget(Number(explodeRange.value) / 100);
    });
  }
  if (btnShelf) {
    btnShelf.addEventListener('click', () => setShelf(!shelfOpen));
  }
  if (btnShelfClose) {
    btnShelfClose.addEventListener('click', () => setShelf(false));
  }
  // 唱片架完成展开 / 窗口尺寸变化后同步锚点坐标
  if (shelfEl) {
    shelfEl.addEventListener('transitionend', (event) => {
      if (event.propertyName === 'transform' && shelfOpen) syncShelfAnchors();
    });
  }
  window.addEventListener('resize', () => {
    if (shelfOpen) syncShelfAnchors();
  });
  // 快捷唱片架：点击上盘 / 按住拖到唱盘 / 条目内翻面
  if (shelfRail) {
    shelfRail.addEventListener('pointerdown', (event) => {
      if (event.target.closest('[data-flip]')) return;
      const card = event.target.closest('.shelf-card');
      if (!card) return;
      const index = Number(card.dataset.index);
      if (Number.isInteger(index)) beginSleeveDrag(event, index);
    });
    shelfRail.addEventListener('click', (event) => {
      if (suppressTrackClick) return;
      const flipBtn = event.target.closest('[data-flip]');
      if (flipBtn) {
        flipShelfTrack(flipBtn.dataset.flip);
        return;
      }
      const card = event.target.closest('.shelf-card');
      if (!card) return;
      const index = Number(card.dataset.index);
      if (Number.isInteger(index)) loadTrackToDeck(index, true);
    });
    shelfRail.addEventListener('keydown', (event) => {
      if (event.key !== 'Enter' && event.key !== ' ') return;
      const card = event.target.closest('.shelf-card');
      if (!card || event.target.closest('[data-flip]')) return;
      event.preventDefault();
      const index = Number(card.dataset.index);
      if (Number.isInteger(index)) loadTrackToDeck(index, true);
    });
  }
  const btnStickerUpload = $('#btn-sticker-upload');
  if (btnStickerUpload && stickerInput) {
    btnStickerUpload.addEventListener('click', () => stickerInput.click());
  }
  if (stickerInput) {
    stickerInput.addEventListener('change', () => {
      const file = stickerInput.files && stickerInput.files[0];
      stickerInput.value = '';
      if (!file) return;
      if (!file.type.startsWith('image/')) {
        toast('请选择图片文件作为贴纸', 'error');
        return;
      }
      openCropDialog(file);
    });
  }
  bindCropDialog();

  // 预设
  const btnSavePreset = $('#btn-save-preset');
  if (btnSavePreset) btnSavePreset.addEventListener('click', savePreset);
  if (presetListEl) {
    presetListEl.addEventListener('click', async (event) => {
      const removeBtn = event.target.closest('button[data-remove]');
      if (removeBtn) {
        presets = presets.filter((preset) => preset.id !== removeBtn.dataset.remove);
        persistPresets();
        renderPresets();
        return;
      }
      const applyBtn = event.target.closest('button[data-id]');
      if (!applyBtn) return;
      const preset = presets.find((item) => item.id === applyBtn.dataset.id);
      if (preset) await applyPreset(preset);
    });
  }

  const btnExport = $('#btn-export');
  if (btnExport) {
    btnExport.addEventListener('click', () => {
      const payload = {
        app: 'groove3D',
        version: 1,
        exportedAt: new Date().toISOString(),
        config: snapshotConfig(),
        presets,
      };
      try {
        const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const anchor = document.createElement('a');
        anchor.href = url;
        anchor.download = 'groove3d-config.json';
        document.body.appendChild(anchor);
        anchor.click();
        anchor.remove();
        window.setTimeout(() => URL.revokeObjectURL(url), 1200);
        toast('已导出当前配置');
      } catch (error) {
        toast('导出失败，请检查浏览器下载权限', 'error');
      }
    });
  }

  const btnImportPreset = $('#btn-import');
  if (btnImportPreset && presetInput) {
    btnImportPreset.addEventListener('click', () => presetInput.click());
  }
  if (presetInput) {
    presetInput.addEventListener('change', async () => {
      const file = presetInput.files && presetInput.files[0];
      presetInput.value = '';
      if (!file) return;
      try {
        const text = await file.text();
        const data = JSON.parse(text);
        const config = data && data.config ? data.config : data && data.state ? data.state : data;
        if (!config || typeof config !== 'object') throw new Error('JSON 结构不正确');
        const next = sanitizeConfig(config);
        Object.assign(state, next);
        pushRecordFromConfig(next);
        if (Array.isArray(data.presets)) {
          presets = sanitizePresetList(data.presets);
          persistPresets();
          renderPresets();
        }
        await refreshStickerImage();
        applyAll();
        persistState();
        toast('已导入配置');
      } catch (error) {
        toast(`导入失败：${error.message || '无法解析 JSON'}`, 'error', 3400);
      }
    });
  }

  // 播放器
  if (playBtn) playBtn.addEventListener('click', () => togglePlayback());
  const btnPrev = $('#btn-prev');
  if (btnPrev) btnPrev.addEventListener('click', () => stepTrack(-1));
  const btnNext = $('#btn-next');
  if (btnNext) btnNext.addEventListener('click', () => stepTrack(1));
  if (loopBtn) {
    loopBtn.addEventListener('click', () => {
      const mode = engine.cycleLoopMode();
      state.loopMode = mode;
      syncControls();
      schedulePersist();
      toast(`循环模式：${mode === 'list' ? '列表循环' : mode === 'one' ? '单曲循环' : '不循环'}`);
    });
  }

  if (seekInput) {
    seekInput.addEventListener('input', () => {
      seeking = true;
      const ratio = clamp(Number(seekInput.value) / 1000, 0, 1);
      setRangeFill(seekInput);
      const track = engine.currentTrack;
      const duration = track ? track.duration || 0 : 0;
      if (timeCurrent) timeCurrent.textContent = formatTime(ratio * duration);
      sceneApi.cueTo(ratio);
    });
    seekInput.addEventListener('change', () => {
      const ratio = clamp(Number(seekInput.value) / 1000, 0, 1);
      const track = engine.currentTrack;
      const duration = track ? track.duration || 0 : 0;
      engine.seek(ratio * duration);
      seeking = false;
      sceneApi.cueTo(ratio);
    });
  }

  // 相机
  $$('.cam-btn').forEach((button) => {
    button.addEventListener('click', () => {
      const name = button.dataset.camera;
      $$('.cam-btn').forEach((item) => item.classList.toggle('is-active', item === button));
      sceneApi.setCamera(name);
      if (!sceneReady) toast('3D 场景不可用，无法切换视角', 'error');
    });
  });

  // 歌单列表
  if (trackList) {
    trackList.addEventListener('click', (event) => {
      if (suppressTrackClick) return;
      const item = event.target.closest('li[data-id]');
      if (!item) return;
      const id = item.dataset.id;
      const actionButton = event.target.closest('button[data-act]');
      if (actionButton) {
        const action = actionButton.dataset.act;
        if (action === 'rename') {
          openRenameDialog(id);
        } else if (action === 'delete') {
          const track = engine.tracks.find((entry) => entry.id === id);
          if (track && track.kind === 'file' && window.confirm(`从歌单中移除「${track.name}」？`)) {
            engine.removeTrack(id);
            renderTrackList();
            updateNowPlaying(engine.currentTrack);
            toast('已从歌单移除');
          }
        }
        return;
      }
      if (event.target.closest('.track-main')) {
        const index = engine.tracks.findIndex((entry) => entry.id === id);
        if (index >= 0) loadTrackToDeck(index, true);
      }
    });

    // 按住封套拖到唱盘
    trackList.addEventListener('pointerdown', (event) => {
      if (event.target.closest('button[data-act]')) return;
      const item = event.target.closest('li[data-id]');
      if (!item) return;
      if (!event.target.closest('.sleeve')) return;
      const index = engine.tracks.findIndex((entry) => entry.id === item.dataset.id);
      if (index >= 0) beginSleeveDrag(event, index);
    });

    // 拖动排序
    let drag = null;
    const itemsOf = () => Array.from(trackList.querySelectorAll('li.track'));
    const updateIndices = () => {
      itemsOf().forEach((el, i) => {
        const number = el.querySelector('.track-index');
        if (number) number.textContent = String(i + 1).padStart(2, '0');
      });
    };

    trackList.addEventListener('pointerdown', (event) => {
      const handle = event.target.closest('.track-drag');
      if (!handle) return;
      const item = handle.closest('li[data-id]');
      if (!item) return;
      event.preventDefault();
      drag = { item, pointerId: event.pointerId, moved: false };
      item.classList.add('is-dragging');
      try {
        handle.setPointerCapture(event.pointerId);
      } catch (error) {
        /* 忽略捕获失败 */
      }
    });

    trackList.addEventListener('pointermove', (event) => {
      if (!drag || event.pointerId !== drag.pointerId) return;
      event.preventDefault();
      drag.moved = true;
      const y = event.clientY;
      const siblings = itemsOf().filter((el) => el !== drag.item);
      let before = null;
      for (const el of siblings) {
        const rect = el.getBoundingClientRect();
        if (y < rect.top + rect.height / 2) {
          before = el;
          break;
        }
      }
      if (before) {
        if (drag.item.nextElementSibling !== before) trackList.insertBefore(drag.item, before);
      } else if (trackList.lastElementChild !== drag.item) {
        trackList.appendChild(drag.item);
      }
      updateIndices();
    });

    const endDrag = (event) => {
      if (!drag || (event && event.pointerId !== drag.pointerId)) return;
      const moved = drag.moved;
      const item = drag.item;
      item.classList.remove('is-dragging');
      drag = null;
      if (!moved) return;
      const order = itemsOf().map((el) => el.dataset.id);
      engine.applyOrder(order);
      renderTrackList();
    };
    trackList.addEventListener('pointerup', endDrag);
    trackList.addEventListener('pointercancel', endDrag);
  }

  // 重命名
  const renameForm = $('#rename-form');
  if (renameForm) {
    renameForm.addEventListener('submit', (event) => {
      event.preventDefault();
      if (!renameTrackId || !renameInput) return;
      if (engine.renameTrack(renameTrackId, renameInput.value)) {
        renameDialog.close();
        renderTrackList();
        updateNowPlaying(engine.currentTrack);
        toast('名称已更新');
      } else {
        toast('名称不能为空', 'error');
      }
    });
  }
  const btnRenameCancel = $('#btn-rename-cancel');
  if (btnRenameCancel && renameDialog) btnRenameCancel.addEventListener('click', () => renameDialog.close());
  const btnRenameClose = $('#btn-rename-close');
  if (btnRenameClose && renameDialog) btnRenameClose.addEventListener('click', () => renameDialog.close());

  // 导入
  const btnImportAudio = $('#btn-import-audio');
  if (btnImportAudio && audioInput) {
    btnImportAudio.addEventListener('click', () => audioInput.click());
  }
  if (audioInput) {
    audioInput.addEventListener('change', () => {
      const files = Array.from(audioInput.files || []);
      audioInput.value = '';
      if (files.length) handleImport(files);
    });
  }

  if (dropzone) {
    dropzone.addEventListener('dragover', (event) => {
      if (!hasFiles(event)) return;
      event.preventDefault();
      dropzone.classList.add('is-dragover');
    });
    dropzone.addEventListener('dragleave', () => dropzone.classList.remove('is-dragover'));
  }

  // 全页面拖拽
  window.addEventListener('dragenter', (event) => {
    if (!hasFiles(event)) return;
    event.preventDefault();
    dragDepth += 1;
    if (dropOverlay) dropOverlay.hidden = false;
  });
  window.addEventListener('dragover', (event) => {
    if (!hasFiles(event)) return;
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy';
  });
  window.addEventListener('dragleave', (event) => {
    if (dragDepth <= 0) return;
    event.preventDefault();
    dragDepth = Math.max(0, dragDepth - 1);
    if (dragDepth === 0) {
      if (dropOverlay) dropOverlay.hidden = true;
      if (dropzone) dropzone.classList.remove('is-dragover');
    }
  });
  window.addEventListener('drop', (event) => {
    if (!hasFiles(event)) return;
    event.preventDefault();
    dragDepth = 0;
    if (dropOverlay) dropOverlay.hidden = true;
    if (dropzone) dropzone.classList.remove('is-dragover');
    if (event.dataTransfer && event.dataTransfer.files.length) {
      handleImport(event.dataTransfer.files);
    }
  });

  // 键盘快捷键
  document.addEventListener('keydown', (event) => {
    const target = event.target;
    const tag = target && target.tagName ? target.tagName : '';
    if (tag === 'INPUT' || tag === 'TEXTAREA' || (target && target.isContentEditable)) return;
    if (helpDialog && helpDialog.open) return;
    if (renameDialog && renameDialog.open) return;

    switch (event.code) {
      case 'Space':
        event.preventDefault();
        togglePlayback();
        break;
      case 'ArrowRight':
        event.preventDefault();
        engine.seek(engine.getPosition() + 5);
        sceneApi.cueTo(engine.currentTrack && engine.currentTrack.duration ? engine.getPosition() / engine.currentTrack.duration : 0);
        break;
      case 'ArrowLeft':
        event.preventDefault();
        engine.seek(engine.getPosition() - 5);
        sceneApi.cueTo(engine.currentTrack && engine.currentTrack.duration ? engine.getPosition() / engine.currentTrack.duration : 0);
        break;
      case 'KeyN':
        stepTrack(1);
        break;
      case 'KeyP':
        stepTrack(-1);
        break;
      case 'KeyF':
        flipCurrentDisc();
        break;
      case 'KeyX':
        toggleExplode();
        break;
      case 'KeyL':
        if (loopBtn) loopBtn.click();
        break;
      case 'KeyC':
        if (btnConsoleToggle) btnConsoleToggle.click();
        break;
      case 'KeyG':
        setDrawer(!drawerOpen);
        break;
      case 'KeyH':
        if (helpDialog) helpDialog.showModal();
        break;
      case 'KeyU':
        setHudHidden(!hudHidden);
        break;
      case 'Digit1':
        $$('.cam-btn').find((button) => button.dataset.camera === 'classic')?.click();
        break;
      case 'Digit2':
        $$('.cam-btn').find((button) => button.dataset.camera === 'top')?.click();
        break;
      case 'Digit3':
        $$('.cam-btn').find((button) => button.dataset.camera === 'stylus')?.click();
        break;
      case 'Escape':
        if (drawerOpen) setDrawer(false);
        else if (hudHidden) setHudHidden(false);
        break;
      default:
        break;
    }
  });
}

/* ---------------- 引擎事件 ---------------- */
function bindEngine() {
  engine.on('state', () => {
    handleEngineState();
  });

  engine.on('track', (snapshot) => {
    renderTrackList();
    if (snapshot && snapshot.track) {
      updateNowPlaying(snapshot.track);
      if (sceneReady) sceneApi.setActiveTrack(snapshot.track.id);
    }
    // 让同步的 state 事件先把播放状态落定，再让唱臂停到外圈沟槽上方
    window.setTimeout(() => sceneApi.cueTo(0), 0);
  });

  // 引擎自动播完一首：由换碟动画接管下一次落针
  engine.on('advance', (payload) => {
    if (!payload || !Number.isInteger(payload.index)) return;
    loadTrackToDeck(payload.index, true);
  });

  // 当前曲目的唱片外观被修改（换色 / 贴纸 / 封面 / 翻面）
  engine.on('record', (payload) => {
    if (!payload || !payload.record) return;
    if (!engine.currentTrack || payload.id !== engine.currentTrack.id) return;
    mirrorRecord(payload.record);
    syncControls();
    loadRecordImage(payload.record.stickerImage).then((image) => {
      if (image) {
        stickerImageEl = image;
        stickerImageSrc = payload.record.stickerImage || '';
      }
      if (sceneReady) sceneApi.setDiscAppearance(toSceneRecord(payload.record, image));
      updateMiniVinyl(payload.record);
    });
  });

  engine.on('tracks', () => {
    renderTrackList();
  });

  engine.on('loading', (payload) => {
    const loading = Boolean(payload && payload.loading);
    if (playBtn) playBtn.classList.toggle('is-loading', loading);
    if (statusDot) statusDot.classList.toggle('is-loading', loading);
    if (loading) toast('正在合成内置曲目，请稍候…', 'info', 1800);
  });

  engine.on('error', (error) => {
    if (playBtn) playBtn.classList.remove('is-loading');
    if (statusDot) statusDot.classList.remove('is-loading');
    toast(`播放出错：${error && error.message ? error.message : '未知错误'}`, 'error', 3600);
  });

  engine.on('ended', () => {
    toast('播放结束');
  });
}

/* ---------------- 场景初始化 ---------------- */
function initScene() {
  try {
    turntable = new Turntable3D(stageEl, {
      onRpmChange: (rpm) => {
        state.rpm = Number(rpm) === 45 ? 45 : 33.33;
        syncControls();
        schedulePersist();
        toast(`转速已切换到 ${state.rpm === 45 ? '45' : '33⅓'} RPM`);
      },
      onArmClick: () => {
        togglePlayback();
      },
      onCoverClick: () => {
        const order = ['closed', 'half', 'open'];
        const index = order.indexOf(state.cover);
        applyGroupValue('cover', order[(index + 1) % order.length]);
      },
      onError: (message) => {
        toast(message || '3D 场景出现异常', 'error', 4000);
      },
      // 换碟完成落针：切换到对应曲目
      onDiscSeated: (meta) => {
        markShelfPulling(null);
        // 翻面完成：持久化 A/B 面，B 面衔接同组下一首
        if (meta && meta.reason === 'flip') {
          const id = meta.id || (engine.currentTrack && engine.currentTrack.id);
          const side = id ? engine.flipTrackSide(id) : null;
          if (side === 'B' && engine.tracks.length > 1) {
            const next = (engine.currentIndex + 1) % engine.tracks.length;
            engine.select(next, true);
            toast('已翻到 B 面，续播同组曲目');
            return;
          }
          engine.seek(0);
          engine.play();
          toast(`已翻到 ${side === 'B' ? 'B' : 'A'} 面`);
          return;
        }
        if (!pendingSeat) return;
        const target = engine.tracks[pendingSeat.index];
        if (!target || (meta && meta.id && meta.id !== target.id)) return; // 有更新的目标在途
        const seat = pendingSeat;
        pendingSeat = null;
        engine.select(seat.index, seat.autoplay);
      },
      onDiscRemoved: () => {
        pendingSeat = null;
        markShelfPulling(null);
        engine.pause();
        renderTrackList();
        if (shelfOpen) renderShelf();
        toast('唱片已卸下，拖入或点击封套重新上盘');
      },
      onSfx: (name) => {
        engine.playSfx(name);
      },
      onShelfReturn: (id) => {
        pulseShelfCard(id, 'is-returned');
      },
      onShelfPull: (id) => {
        markShelfPulling(id);
        pulseShelfCard(id, 'is-pulling');
      },
      onPartHover: (info, x, y) => {
        showPartCallout(info, x, y);
      },
      onDragState: (payload) => {
        const dragging = Boolean(payload && payload.phase !== 'end');
        if (stageEl) stageEl.classList.toggle('is-disc-dragging', dragging);
        // 拖出唱片时高亮「唱片架」入口，提示归位方向
        if (btnShelf) btnShelf.classList.toggle('is-target', dragging);
      },
    });
    sceneApi = turntable;
    sceneReady = true;
  } catch (error) {
    console.error('[groove3D] 3D 场景初始化失败', error);
    sceneApi = noopScene;
    sceneReady = false;
    if (stageFallback) stageFallback.hidden = false;
    stageLoading.classList.add('is-hidden');
    toast('3D 场景初始化失败，仍可使用播放与换装设置', 'error', 4200);
  }
}

/* ---------------- 页面卸载 ---------------- */
window.addEventListener('pagehide', (event) => {
  if (event.persisted) return;
  if (turntable) {
    try {
      turntable.dispose();
    } catch (error) {
      /* 忽略 */
    }
  }
});

/* ---------------- 启动 ---------------- */
async function boot() {
  bindUI();
  bindEngine();
  initScene();
  loadPresets();
  renderPresets();

  if (sceneReady) sceneApi.setRpm(state.rpm);
  engine.setSfx(state.sfx);
  setShelf(Boolean(state.shelfOpen));
  await engine.restoreLibrary();
  if (sceneReady && engine.currentTrack) sceneApi.setActiveTrack(engine.currentTrack.id);
  await refreshStickerImage();
  applyAll();
  syncExplodeUI(0);
  if (sceneReady && stageFallback) stageFallback.hidden = true;
  updateNowPlaying(engine.currentTrack);
  renderTrackList();
  updateTimeline();
  setRangeFill(seekInput);
  startFrameLoop();

  window.setTimeout(() => {
    stageLoading.classList.add('is-hidden');
  }, sceneReady ? 420 : 0);
}

boot().catch((error) => {
  console.error('[groove3D] 初始化异常', error);
  if (stageLoading) stageLoading.classList.add('is-hidden');
  toast(`页面初始化异常：${error && error.message ? error.message : '未知错误'}`, 'error', 5000);
});
