/* =========================================================
   groove3D · Web Audio 音频引擎
   - 本地音频导入 / 歌单
   - 内置两首纯合成曲目（OfflineAudioContext 渲染，无外链）
   - 黑胶底噪、噼啪声、低通滤波与听感预设
   - 实时频谱能量输出，供 3D 场景微光响应
   ========================================================= */
const TAU = Math.PI * 2;
const clamp = (v, min, max) => Math.min(max, Math.max(min, v));

export const LISTENING_MODES = {
  clean: {
    key: 'clean',
    label: '原声直出',
    filter: 20000,
    noiseEnabled: false,
    noiseLevel: 0.18,
    shelf: 0,
  },
  warm: {
    key: 'warm',
    label: '温暖黑胶',
    filter: 4200,
    noiseEnabled: true,
    noiseLevel: 0.5,
    shelf: 2.4,
  },
  night: {
    key: 'night',
    label: '深夜轻柔',
    filter: 2200,
    noiseEnabled: true,
    noiseLevel: 0.32,
    shelf: 1.4,
  },
};

const SYNTH_SPECS = {
  midnight: {
    key: 'midnight',
    bpm: 84,
    bars: 16,
    title: 'Midnight Groove',
    artist: 'groove3D · 合成',
  },
  neon: {
    key: 'neon',
    bpm: 112,
    bars: 16,
    title: 'Neon Drift',
    artist: 'groove3D · 合成',
  },
};

const TAIL_SECONDS = 1.2;

/* ---------------- 一曲一碟：唱片外观调色板 ----------------
   每首曲目拥有独立的唱片外观（盘面材质 / 彩胶颜色 / 中心贴纸 / 封面 / A-B 面），
   未手动设置时按调色板顺序自动分配，保证相邻曲目互有区分。 */
export const VINYL_PALETTE = [
  { finish: 'black', color: '#0b0b0e' },
  { finish: 'color', color: '#2b4bd8' },
  { finish: 'color', color: '#d0392b' },
  { finish: 'color', color: '#1fa06a' },
  { finish: 'metal', color: '#b8c0c9' },
  { finish: 'color', color: '#8a4bd8' },
  { finish: 'color', color: '#e0b23a' },
  { finish: 'color', color: '#20b7c9' },
  { finish: 'color', color: '#e2609b' },
  { finish: 'black', color: '#141419' },
];

const STICKER_STYLES = ['label', 'minimal', 'retro', 'blank'];
const STICKER_COLORS = ['#d9a85a', '#e3ebf5', '#b8442e', '#7c8a98', '#5ef0ff', '#e0b23a'];

/** 按索引生成一套协调且互有区分的默认唱片外观 */
export function makeDefaultRecord(index = 0) {
  const i = Math.abs(Math.floor(index));
  const swatch = VINYL_PALETTE[i % VINYL_PALETTE.length];
  return {
    finish: swatch.finish,
    color: swatch.color,
    stickerStyle: STICKER_STYLES[i % STICKER_STYLES.length],
    stickerColor: STICKER_COLORS[i % STICKER_COLORS.length],
    stickerImage: null,
    side: 'A',
  };
}

/** 规整外部传入的唱片外观（导入 / 恢复持久化数据时使用） */
export function normalizeRecord(raw, fallbackIndex = 0) {
  const base = makeDefaultRecord(fallbackIndex);
  if (!raw || typeof raw !== 'object') return base;
  const finish = ['black', 'color', 'metal'].includes(raw.finish) ? raw.finish : base.finish;
  return {
    finish,
    color: typeof raw.color === 'string' && /^#[0-9a-fA-F]{6}$/.test(raw.color) ? raw.color : base.color,
    stickerStyle: STICKER_STYLES.includes(raw.stickerStyle) ? raw.stickerStyle : base.stickerStyle,
    stickerColor:
      typeof raw.stickerColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(raw.stickerColor)
        ? raw.stickerColor
        : base.stickerColor,
    stickerImage:
      typeof raw.stickerImage === 'string' && raw.stickerImage.startsWith('data:image/') ? raw.stickerImage : null,
    side: raw.side === 'B' ? 'B' : 'A',
  };
}

/** 内置曲目的默认唱片外观：一黑胶一彩胶，形成明显区分 */
const BUILT_IN_RECORDS = {
  midnight: { finish: 'black', color: '#0b0b0e', stickerStyle: 'label', stickerColor: '#d9a85a', stickerImage: null, side: 'A' },
  neon: { finish: 'color', color: '#2b4bd8', stickerStyle: 'retro', stickerColor: '#b8442e', stickerImage: null, side: 'A' },
};

export const BUILT_IN_TRACKS = Object.values(SYNTH_SPECS).map((spec) => ({
  id: `builtin-${spec.key}`,
  name: spec.title,
  artist: spec.artist,
  kind: 'synth',
  spec: spec.key,
  duration: (spec.bars * 4 * 60) / spec.bpm + TAIL_SECONDS,
  record: normalizeRecord(BUILT_IN_RECORDS[spec.key], 0),
}));

const AUDIO_EXTENSION = /\.(mp3|wav|ogg|oga|m4a|aac|flac|opus|webm|aiff?)$/i;

/* ---------------- 本地曲库持久化（IndexedDB） ----------------
   浏览器的安全策略不允许网页静默写入任意磁盘路径，
   因此这里用 IndexedDB 保存导入音频的原始数据与歌单顺序，
   效果等同“保存到本机”：刷新页面、关闭后再打开都仍然存在。 */
const LIBRARY_DB = 'groove3d.library';
const LIBRARY_VERSION = 1;
const TRACK_STORE = 'tracks';
const META_STORE = 'meta';
const ORDER_KEY = 'order';
const RECORDS_KEY = 'records';

function openLibraryDB() {
  return new Promise((resolve) => {
    if (typeof indexedDB === 'undefined') {
      resolve(null);
      return;
    }
    let request;
    try {
      request = indexedDB.open(LIBRARY_DB, LIBRARY_VERSION);
    } catch (error) {
      resolve(null);
      return;
    }
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(TRACK_STORE)) db.createObjectStore(TRACK_STORE, { keyPath: 'id' });
      if (!db.objectStoreNames.contains(META_STORE)) db.createObjectStore(META_STORE);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => resolve(null);
    request.onblocked = () => resolve(null);
  });
}


/* ---------------- 通用音频工具 ---------------- */
function createWhiteNoiseBuffer(ctx, seconds = 2) {
  const length = Math.floor(ctx.sampleRate * seconds);
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < length; i += 1) data[i] = Math.random() * 2 - 1;
  return buffer;
}

function createCrackleBuffer(ctx, seconds = 6) {
  const sampleRate = ctx.sampleRate;
  const length = Math.floor(sampleRate * seconds);
  const buffer = ctx.createBuffer(1, length, sampleRate);
  const data = buffer.getChannelData(0);
  let index = 0;
  while (index < length) {
    index += Math.floor(sampleRate * (0.015 + Math.random() * 0.12));
    const amplitude = 0.08 + Math.random() * 0.5;
    const decay = 0.0012 + Math.random() * 0.005;
    const popLength = Math.min(length - index, Math.floor(sampleRate * 0.02));
    for (let j = 0; j < popLength; j += 1) {
      if (index + j >= length) break;
      data[index + j] += amplitude * Math.exp(-j * decay * 60) * (Math.random() * 2 - 1);
    }
  }
  return buffer;
}

function decodeAudioData(ctx, arrayBuffer) {
  return new Promise((resolve, reject) => {
    let settled = false;
    const done = (buffer) => {
      if (settled) return;
      settled = true;
      if (buffer && buffer.duration > 0) resolve(buffer);
      else reject(new Error('音频解码失败'));
    };
    const fail = (error) => {
      if (settled) return;
      settled = true;
      reject(error instanceof Error ? error : new Error('音频解码失败'));
    };
    try {
      const maybePromise = ctx.decodeAudioData(arrayBuffer, done, fail);
      if (maybePromise && typeof maybePromise.then === 'function') maybePromise.then(done, fail);
    } catch (error) {
      fail(error);
    }
  });
}

/* =========================================================
   内置合成曲目渲染
   ========================================================= */
function makeInstrumentSet(ctx, master, noiseBuffer, delaySend) {
  const drums = ctx.createGain();
  drums.gain.value = 0.9;
  drums.connect(master);

  const padBus = ctx.createGain();
  padBus.gain.value = 0.8;
  padBus.connect(master);

  const bassBus = ctx.createGain();
  bassBus.gain.value = 0.9;
  bassBus.connect(master);

  const leadBus = ctx.createGain();
  leadBus.gain.value = 0.75;
  leadBus.connect(master);
  if (delaySend) leadBus.connect(delaySend);

  function kick(t, velocity = 1) {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(132, t);
    osc.frequency.exponentialRampToValueAtTime(44, t + 0.13);
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(0.9 * velocity, t + 0.007);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.34);
    osc.connect(gain).connect(drums);
    osc.start(t);
    osc.stop(t + 0.38);
  }

  function snare(t, velocity = 1) {
    const source = ctx.createBufferSource();
    source.buffer = noiseBuffer;
    const highpass = ctx.createBiquadFilter();
    highpass.type = 'highpass';
    highpass.frequency.value = 1500;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(0.52 * velocity, t + 0.004);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.2);
    source.connect(highpass).connect(gain).connect(drums);
    source.start(t, Math.random() * 1.2, 0.24);

    const body = ctx.createOscillator();
    const bodyGain = ctx.createGain();
    body.type = 'triangle';
    body.frequency.setValueAtTime(196, t);
    body.frequency.exponentialRampToValueAtTime(128, t + 0.12);
    bodyGain.gain.setValueAtTime(0.0001, t);
    bodyGain.gain.exponentialRampToValueAtTime(0.28 * velocity, t + 0.005);
    bodyGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.14);
    body.connect(bodyGain).connect(drums);
    body.start(t);
    body.stop(t + 0.18);
  }

  function hat(t, velocity = 0.4, open = false) {
    const source = ctx.createBufferSource();
    source.buffer = noiseBuffer;
    const highpass = ctx.createBiquadFilter();
    highpass.type = 'highpass';
    highpass.frequency.value = open ? 6200 : 8200;
    const gain = ctx.createGain();
    const duration = open ? 0.27 : 0.055;
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(0.3 * velocity, t + 0.003);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + duration);
    source.connect(highpass).connect(gain).connect(drums);
    source.start(t, Math.random() * 1.4, duration + 0.03);
  }

  function bass(t, frequency, duration, velocity = 1) {
    const osc = ctx.createOscillator();
    const sub = ctx.createOscillator();
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.value = frequency;
    sub.type = 'sine';
    sub.frequency.value = frequency / 2;
    filter.type = 'lowpass';
    filter.Q.value = 3;
    filter.frequency.setValueAtTime(1000, t);
    filter.frequency.exponentialRampToValueAtTime(260, t + duration * 0.9);
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(0.36 * velocity, t + 0.012);
    gain.gain.setValueAtTime(0.33 * velocity, t + duration * 0.65);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + duration);
    osc.connect(filter);
    sub.connect(filter);
    filter.connect(gain).connect(bassBus);
    osc.start(t);
    sub.start(t);
    osc.stop(t + duration + 0.05);
    sub.stop(t + duration + 0.05);
  }

  function pad(t, duration, frequencies, velocity = 1) {
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.linearRampToValueAtTime(0.12 * velocity, t + Math.min(0.9, duration * 0.25));
    gain.gain.setValueAtTime(0.12 * velocity, t + duration * 0.62);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + duration);
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 1100;
    filter.Q.value = 0.5;
    filter.connect(gain).connect(padBus);

    frequencies.forEach((frequency, index) => {
      [-7, 0, 7].forEach((detune) => {
        const osc = ctx.createOscillator();
        osc.type = 'sawtooth';
        osc.frequency.value = frequency;
        osc.detune.value = detune + index * 1.5;
        const oscGain = ctx.createGain();
        oscGain.gain.value = 0.26 / frequencies.length;
        osc.connect(oscGain).connect(filter);
        osc.start(t);
        osc.stop(t + duration + 0.05);
      });
    });
  }

  function lead(t, frequency, duration, velocity = 0.6) {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    const vibrato = ctx.createOscillator();
    const vibratoGain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.value = frequency;
    vibrato.type = 'sine';
    vibrato.frequency.value = 5;
    vibratoGain.gain.value = 2.2;
    vibrato.connect(vibratoGain).connect(osc.frequency);
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(0.2 * velocity, t + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + duration);
    osc.connect(gain).connect(leadBus);
    osc.start(t);
    vibrato.start(t);
    osc.stop(t + duration + 0.05);
    vibrato.stop(t + duration + 0.05);
  }

  function stab(t, frequency, duration, velocity = 0.5) {
    const osc = ctx.createOscillator();
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.value = frequency;
    filter.type = 'lowpass';
    filter.Q.value = 6;
    filter.frequency.setValueAtTime(3800, t);
    filter.frequency.exponentialRampToValueAtTime(580, t + duration);
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(0.13 * velocity, t + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + duration);
    osc.connect(filter).connect(gain);
    gain.connect(leadBus);
    if (delaySend) gain.connect(delaySend);
    osc.start(t);
    osc.stop(t + duration + 0.04);
  }

  return { kick, snare, hat, bass, pad, lead, stab };
}

async function renderBuiltIn(specKey) {
  const spec = SYNTH_SPECS[specKey];
  if (!spec) throw new Error('未知的内置曲目');

  const OfflineCtx = window.OfflineAudioContext || window.webkitOfflineAudioContext;
  if (!OfflineCtx) throw new Error('当前浏览器不支持离线音频渲染');

  const sampleRate = 44100;
  const beat = 60 / spec.bpm;
  const barLength = beat * 4;
  const musicLength = spec.bars * barLength;
  const totalLength = musicLength + TAIL_SECONDS;
  const offline = new OfflineCtx(2, Math.ceil(totalLength * sampleRate), sampleRate);

  const master = offline.createGain();
  master.gain.setValueAtTime(0.0001, 0);
  master.gain.exponentialRampToValueAtTime(0.85, 0.04);
  master.gain.setValueAtTime(0.85, totalLength - 0.35);
  master.gain.exponentialRampToValueAtTime(0.0001, totalLength - 0.02);

  const compressor = offline.createDynamicsCompressor();
  compressor.threshold.value = -14;
  compressor.knee.value = 18;
  compressor.ratio.value = 3.2;
  compressor.attack.value = 0.006;
  compressor.release.value = 0.22;
  master.connect(compressor).connect(offline.destination);

  const delay = offline.createDelay(1.5);
  delay.delayTime.value = beat * 0.75;
  const feedback = offline.createGain();
  feedback.gain.value = 0.28;
  const wet = offline.createGain();
  wet.gain.value = 0.35;
  delay.connect(feedback).connect(delay);
  delay.connect(wet).connect(master);

  const noiseBuffer = createWhiteNoiseBuffer(offline, 2);
  const instruments = makeInstrumentSet(offline, master, noiseBuffer, delay);

  if (specKey === 'midnight') {
    const chords = [
      { bass: 55.0, notes: [220.0, 261.63, 329.63, 392.0] },
      { bass: 43.65, notes: [174.61, 261.63, 349.23, 440.0] },
      { bass: 65.41, notes: [130.81, 246.94, 329.63, 392.0] },
      { bass: 49.0, notes: [196.0, 246.94, 293.66, 392.0] },
    ];

    for (let bar = 0; bar < spec.bars; bar += 1) {
      const start = bar * barLength;
      const section = Math.floor(bar / 4) % chords.length;
      const chord = chords[section];

      if (bar % 4 === 0) instruments.pad(start, barLength * 4 * 0.98, chord.notes, 0.9);

      instruments.kick(start, 1);
      instruments.kick(start + beat * 2.5, 0.72);
      if (bar % 4 === 3) instruments.kick(start + beat * 3.6, 0.55);

      instruments.snare(start + beat, 0.8);
      instruments.snare(start + beat * 3, 0.92);
      if (bar % 8 === 7) instruments.snare(start + beat * 3.5, 0.38);

      for (let step = 0; step < 8; step += 1) {
        const swing = step % 2 === 1 ? beat * 0.05 : 0;
        instruments.hat(start + step * beat * 0.5 + swing, step % 2 ? 0.24 : 0.4);
      }
      if (bar % 4 === 2) instruments.hat(start + beat * 3.5, 0.3, true);

      instruments.bass(start, chord.bass, beat * 1.7, 0.9);
      instruments.bass(start + beat * 2.25, chord.bass, beat * 1.2, 0.68);
      if (bar % 4 === 2) instruments.bass(start + beat * 3.5, chord.bass * 1.5, beat * 0.4, 0.5);

      if (bar >= 4 && bar % 2 === 0) {
        const melody = chord.notes.map((note) => note * 2);
        instruments.lead(start + beat * 0.5, melody[bar % melody.length], beat * 1.5, 0.52);
        if (bar % 4 === 2) {
          instruments.lead(start + beat * 2.25, melody[(bar + 1) % melody.length] * 0.75, beat, 0.38);
        }
      }
    }
  } else {
    const chords = [
      { bass: 73.42, notes: [146.83, 174.61, 220.0, 293.66] },
      { bass: 58.27, notes: [116.54, 146.83, 174.61, 233.08] },
      { bass: 87.31, notes: [174.61, 220.0, 261.63, 349.23] },
      { bass: 65.41, notes: [130.81, 164.81, 196.0, 261.63] },
    ];

    for (let bar = 0; bar < spec.bars; bar += 1) {
      const start = bar * barLength;
      const section = Math.floor(bar / 4) % chords.length;
      const chord = chords[section];

      if (bar % 4 === 0) instruments.pad(start, barLength * 4 * 0.96, chord.notes, 0.78);

      for (let step = 0; step < 4; step += 1) {
        instruments.kick(start + step * beat, step === 0 ? 1 : 0.82);
      }
      instruments.snare(start + beat, 0.72);
      instruments.snare(start + beat * 3, 0.85);

      for (let step = 0; step < 16; step += 1) {
        const accent = step % 4 === 0 ? 0.42 : 0.22;
        instruments.hat(start + step * beat * 0.25, accent);
      }
      if (bar % 2 === 1) instruments.hat(start + beat * 3.75, 0.3, true);

      for (let step = 0; step < 8; step += 1) {
        instruments.bass(start + step * beat * 0.5, chord.bass, beat * 0.42, step % 2 ? 0.5 : 0.75);
      }

      const arpNotes = chord.notes.map((note) => note * 2);
      for (let step = 0; step < 16; step += 1) {
        const note = arpNotes[(step + bar) % arpNotes.length] * (step % 8 >= 4 ? 2 : 1);
        instruments.stab(start + step * beat * 0.25, note, beat * 0.22, step % 4 === 0 ? 0.85 : 0.5);
      }
    }
  }

  return offline.startRendering();
}

/* =========================================================
   GrooveAudioEngine
   ========================================================= */
export class GrooveAudioEngine {
  constructor() {
    this.ctx = null;
    this.tracks = BUILT_IN_TRACKS.map((track, index) => ({
      ...track,
      record: normalizeRecord(track.record, index),
    }));
    this.currentIndex = 0;
    this.playing = false;
    this.volume = 0.8;
    this.loopMode = 'list';
    this.listeningMode = 'warm';
    this.filterFreq = LISTENING_MODES.warm.filter;
    this.noiseEnabled = true;
    this.noiseLevel = 0.5;

    this._listeners = new Map();
    this._source = null;
    this._playToken = 0;
    this._startedAt = 0;
    this._offset = 0;
    this._synthBuffers = new Map();
    this._renderJobs = new Map();
    this._fileCounter = 0;
    this._contextPromise = null;
    this._decodeCtx = null;
    this._db = null;
    this._dbReady = false;

    this._trackGain = null;
    this._shelf = null;
    this._lowpass = null;
    this._analyser = null;
    this._freqData = null;
    this._master = null;
    this._noiseGain = null;
    this._crackleGain = null;

    // 拟真机械音效
    this.sfxEnabled = true;
    this._sfxGain = null;
    this._sfxNoise = null;
  }

  /* ---------------- 事件 ---------------- */
  on(event, handler) {
    if (typeof handler !== 'function') return () => {};
    if (!this._listeners.has(event)) this._listeners.set(event, new Set());
    this._listeners.get(event).add(handler);
    return () => {
      const set = this._listeners.get(event);
      if (set) set.delete(handler);
    };
  }

  _emit(event, payload) {
    const set = this._listeners.get(event);
    if (!set) return;
    set.forEach((handler) => {
      try {
        handler(payload);
      } catch (error) {
        console.error('[groove3D audio] listener error', error);
      }
    });
  }

  get currentTrack() {
    return this.tracks[this.currentIndex] || null;
  }

  _trackInfo(track) {
    if (!track) return null;
    return {
      id: track.id,
      name: track.name,
      artist: track.artist,
      kind: track.kind,
      duration: track.duration || 0,
      record: { ...(track.record || makeDefaultRecord(0)) },
    };
  }

  getTracks() {
    return this.tracks.map((track) => this._trackInfo(track));
  }

  getState() {
    const track = this.currentTrack;
    return {
      playing: this.playing,
      index: this.currentIndex,
      track: this._trackInfo(track),
      position: this.getPosition(),
      duration: track ? track.duration || 0 : 0,
      loopMode: this.loopMode,
      volume: this.volume,
      listeningMode: this.listeningMode,
    };
  }

  /* ---------------- 上下文与节点图 ---------------- */
  async ensureContext() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') {
        try {
          await this.ctx.resume();
        } catch (error) {
          /* 允许在后续用户手势中再次尝试 */
        }
      }
      return this.ctx;
    }
    if (this._contextPromise) return this._contextPromise;

    this._contextPromise = new Promise((resolve, reject) => {
      try {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (!AudioCtx) throw new Error('当前浏览器不支持 Web Audio API');

        const ctx = new AudioCtx();

        this._trackGain = ctx.createGain();
        this._trackGain.gain.value = 0.9;

        this._shelf = ctx.createBiquadFilter();
        this._shelf.type = 'lowshelf';
        this._shelf.frequency.value = 190;
        this._shelf.gain.value = (LISTENING_MODES[this.listeningMode] || LISTENING_MODES.warm).shelf;

        this._lowpass = ctx.createBiquadFilter();
        this._lowpass.type = 'lowpass';
        this._lowpass.frequency.value = this.filterFreq;
        this._lowpass.Q.value = 0.4;

        this._analyser = ctx.createAnalyser();
        this._analyser.fftSize = 1024;
        this._analyser.smoothingTimeConstant = 0.82;
        this._freqData = new Uint8Array(this._analyser.frequencyBinCount);

        this._master = ctx.createGain();
        this._master.gain.value = this.volume;

        const compressor = ctx.createDynamicsCompressor();
        compressor.threshold.value = -10;
        compressor.knee.value = 16;
        compressor.ratio.value = 4;
        compressor.attack.value = 0.004;
        compressor.release.value = 0.24;

        this._trackGain.connect(this._shelf);
        this._shelf.connect(this._lowpass);
        this._lowpass.connect(this._analyser);
        this._analyser.connect(this._master);
        this._master.connect(compressor);
        compressor.connect(ctx.destination);

        // 黑胶底噪
        const noiseBuffer = createWhiteNoiseBuffer(ctx, 4);
        const noiseSource = ctx.createBufferSource();
        noiseSource.buffer = noiseBuffer;
        noiseSource.loop = true;
        const noiseHighpass = ctx.createBiquadFilter();
        noiseHighpass.type = 'highpass';
        noiseHighpass.frequency.value = 520;
        const noiseLowpass = ctx.createBiquadFilter();
        noiseLowpass.type = 'lowpass';
        noiseLowpass.frequency.value = 7600;
        this._noiseGain = ctx.createGain();
        this._noiseGain.gain.value = 0;
        noiseSource.connect(noiseHighpass).connect(noiseLowpass).connect(this._noiseGain).connect(this._master);
        noiseSource.start(0);

        // 细微噼啪声
        const crackleBuffer = createCrackleBuffer(ctx, 6);
        const crackleSource = ctx.createBufferSource();
        crackleSource.buffer = crackleBuffer;
        crackleSource.loop = true;
        this._crackleGain = ctx.createGain();
        this._crackleGain.gain.value = 0;
        crackleSource.connect(this._crackleGain).connect(this._master);
        crackleSource.start(0);

        this.ctx = ctx;
        this._applyNoise();
        resolve(ctx);
      } catch (error) {
        this._contextPromise = null;
        reject(error);
      }
    });

    return this._contextPromise;
  }

  _applyNoise() {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const level = this.noiseEnabled ? clamp(this.noiseLevel, 0, 1) : 0;
    if (this._noiseGain) {
      this._noiseGain.gain.setTargetAtTime(level * 0.1, now, 0.08);
    }
    if (this._crackleGain) {
      this._crackleGain.gain.setTargetAtTime(level * 0.5, now, 0.08);
    }
  }

  /* ---------------- 播放控制 ---------------- */
  async _ensureBuffer(track) {
    if (!track) throw new Error('没有可播放的曲目');
    if (track.buffer) return track.buffer;
    if (track.kind === 'file') throw new Error('本地音频数据已失效，请重新导入');

    const cached = this._synthBuffers.get(track.id);
    if (cached) {
      track.buffer = cached;
      return cached;
    }

    if (!this._renderJobs.has(track.id)) {
      const job = (async () => {
        this._emit('loading', { id: track.id, loading: true });
        try {
          const buffer = await renderBuiltIn(track.spec);
          this._synthBuffers.set(track.id, buffer);
          track.buffer = buffer;
          track.duration = buffer.duration;
          this._emit('tracks', this.getTracks());
          return buffer;
        } finally {
          this._emit('loading', { id: track.id, loading: false });
          this._renderJobs.delete(track.id);
        }
      })();
      this._renderJobs.set(track.id, job);
    }
    return this._renderJobs.get(track.id);
  }

  _detachSource() {
    this._playToken += 1;
    if (this._source) {
      const source = this._source;
      this._source = null;
      source.onended = null;
      try {
        source.stop();
      } catch (error) {
        /* 已经结束 */
      }
      try {
        source.disconnect();
      } catch (error) {
        /* 忽略 */
      }
    }
  }

  _startSource(offset) {
    if (!this.ctx) return;
    const track = this.currentTrack;
    if (!track || !track.buffer) return;

    this._detachSource();
    const source = this.ctx.createBufferSource();
    source.buffer = track.buffer;
    source.connect(this._trackGain);

    const token = ++this._playToken;
    source.onended = () => {
      if (token !== this._playToken) return;
      this._handleEnded();
    };

    const safeOffset = clamp(offset, 0, Math.max(0, track.buffer.duration - 0.02));
    source.start(0, safeOffset);
    this._source = source;
    this._startedAt = this.ctx.currentTime;
    this._offset = safeOffset;
    this.playing = true;
  }

  async play(index) {
    try {
      await this.ensureContext();
      if (this.ctx.state === 'suspended') {
        await this.ctx.resume();
      }
      if (typeof index === 'number' && index >= 0 && index < this.tracks.length) {
        if (index !== this.currentIndex) {
          this._detachSource();
          this.currentIndex = index;
          this._offset = 0;
          this._emit('track', this.getState());
        }
      }
      const track = this.currentTrack;
      if (!track) return;
      const buffer = await this._ensureBuffer(track);
      if (!buffer) return;
      if (!this.tracks.includes(track)) return;

      let offset = this._offset;
      if (offset >= buffer.duration - 0.08) offset = 0;
      this._startSource(offset);
      this._emit('state', this.getState());
    } catch (error) {
      this.playing = false;
      this._source = null;
      this._emit('error', error);
      this._emit('state', this.getState());
    }
  }

  pause() {
    if (!this.playing) return;
    this._offset = this.getPosition();
    this._detachSource();
    this.playing = false;
    this._emit('state', this.getState());
  }

  toggle() {
    if (this.playing) {
      this.pause();
      return Promise.resolve();
    }
    return this.play();
  }

  seek(seconds) {
    const track = this.currentTrack;
    const duration = track ? track.duration || 0 : 0;
    const target = clamp(Number(seconds) || 0, 0, Math.max(0, duration - 0.05));
    this._offset = target;
    if (this.playing && this.ctx && track && track.buffer) {
      this._startSource(target);
    }
    this._emit('state', this.getState());
  }

  select(index, autoplay = true) {
    if (index < 0 || index >= this.tracks.length) return;
    const wasPlaying = this.playing;
    this._detachSource();
    this.playing = false;
    this.currentIndex = index;
    this._offset = 0;
    this._emit('track', this.getState());
    this._emit('state', this.getState());
    if (autoplay || wasPlaying) {
      this.play();
    }
  }

  next() {
    if (!this.tracks.length) return;
    const index = (this.currentIndex + 1) % this.tracks.length;
    this.select(index, true);
  }

  prev() {
    if (!this.tracks.length) return;
    if (this.getPosition() > 4) {
      this.seek(0);
      if (!this.playing) this.play();
      return;
    }
    const index = (this.currentIndex - 1 + this.tracks.length) % this.tracks.length;
    this.select(index, true);
  }

  _handleEnded() {
    this._source = null;
    this.playing = false;

    if (this.loopMode === 'one') {
      this._offset = 0;
      this.play();
      return;
    }

    const isLast = this.currentIndex >= this.tracks.length - 1;
    if (this.loopMode === 'off' && isLast) {
      this._offset = 0;
      this._emit('state', this.getState());
      this._emit('ended', this.getState());
      return;
    }

    if (!this.tracks.length) {
      this._emit('state', this.getState());
      return;
    }

    const nextIndex = (this.currentIndex + 1) % this.tracks.length;
    this._offset = 0;
    this._emit('state', this.getState());
    // 交给 UI 层驱动的换碟动画：由 app 决定何时真正切歌播放
    this._emit('advance', { index: nextIndex, track: this.tracks[nextIndex] });
  }

  getPosition() {
    if (!this.playing || !this.ctx) return this._offset;
    const track = this.currentTrack;
    const duration = track ? track.duration || 0 : 0;
    const position = this._offset + Math.max(0, this.ctx.currentTime - this._startedAt);
    return duration ? Math.min(position, duration) : position;
  }

  setVolume(value) {
    this.volume = clamp(Number(value) || 0, 0, 1);
    if (this._master && this.ctx) {
      this._master.gain.setTargetAtTime(this.volume, this.ctx.currentTime, 0.03);
    }
  }

  setLoopMode(mode) {
    this.loopMode = ['list', 'one', 'off'].includes(mode) ? mode : 'list';
    this._emit('state', this.getState());
  }

  cycleLoopMode() {
    const order = ['list', 'one', 'off'];
    const next = order[(order.indexOf(this.loopMode) + 1) % order.length];
    this.setLoopMode(next);
    return next;
  }

  setFilterFreq(value) {
    this.filterFreq = clamp(Number(value) || 20000, 300, 20000);
    if (this._lowpass && this.ctx) {
      this._lowpass.frequency.setTargetAtTime(this.filterFreq, this.ctx.currentTime, 0.06);
    }
  }

  setNoise(enabled, level) {
    if (typeof enabled === 'boolean') this.noiseEnabled = enabled;
    if (typeof level === 'number') this.noiseLevel = clamp(level, 0, 1);
    this._applyNoise();
  }

  applyListeningMode(mode) {
    const preset = LISTENING_MODES[mode] || LISTENING_MODES.warm;
    this.listeningMode = preset.key;
    this.setFilterFreq(preset.filter);
    this.setNoise(preset.noiseEnabled, preset.noiseLevel);
    if (this._shelf && this.ctx) {
      this._shelf.gain.setTargetAtTime(preset.shelf, this.ctx.currentTime, 0.08);
    }
  }

  /* ---------------- 拟真机械音效（Web Audio 合成） ---------------- */
  setSfx(enabled) {
    this.sfxEnabled = Boolean(enabled);
  }

  _ensureSfx() {
    if (!this.ctx) return null;
    if (this._sfxGain) return this._sfxGain;
    try {
      const bus = this.ctx.createGain();
      bus.gain.value = 0.62;
      bus.connect(this._master || this.ctx.destination);
      this._sfxGain = bus;
      this._sfxNoise = createWhiteNoiseBuffer(this.ctx, 1.2);
    } catch (error) {
      return null;
    }
    return this._sfxGain;
  }

  /* 合成细腻克制的物理操作音：抬臂 / 落针 / 防尘罩 / 换碟 */
  playSfx(name) {
    if (!this.sfxEnabled || !name) return;
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running') return;
    const bus = this._ensureSfx();
    if (!bus) return;
    if (!this._sfxNoise) this._sfxNoise = createWhiteNoiseBuffer(ctx, 1.2);
    const noise = this._sfxNoise;
    const t0 = ctx.currentTime + 0.002;

    // 金属轻击：带通噪声短促脉冲
    const tick = (t, freq, q, dur, level) => {
      const source = ctx.createBufferSource();
      source.buffer = noise;
      const band = ctx.createBiquadFilter();
      band.type = 'bandpass';
      band.frequency.value = freq;
      band.Q.value = q;
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.exponentialRampToValueAtTime(level, t + 0.0025);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      source.connect(band).connect(gain).connect(bus);
      source.start(t, Math.random() * 0.5, dur + 0.05);
    };

    // 低频闷响：抬臂落针 / 碟片贴合唱盘的“咚”
    const thud = (t, freq, dur, level) => {
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq * 1.8, t);
      osc.frequency.exponentialRampToValueAtTime(freq, t + dur * 0.55);
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.exponentialRampToValueAtTime(level, t + 0.006);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      osc.connect(gain).connect(bus);
      osc.start(t);
      osc.stop(t + dur + 0.05);
    };

    switch (name) {
      case 'armLift':
        tick(t0, 2400, 1.1, 0.09, 0.15);
        break;
      case 'armDrop':
        tick(t0, 1700, 0.9, 0.06, 0.18);
        thud(t0 + 0.014, 118, 0.13, 0.13);
        break;
      case 'coverOpen':
        tick(t0, 880, 0.8, 0.13, 0.13);
        thud(t0 + 0.05, 150, 0.2, 0.14);
        break;
      case 'coverClose':
        tick(t0, 720, 0.8, 0.12, 0.13);
        thud(t0 + 0.06, 104, 0.2, 0.16);
        break;
      case 'discSlide':
        tick(t0, 620, 1.5, 0.18, 0.09);
        break;
      case 'discDrop':
        thud(t0, 82, 0.26, 0.22);
        tick(t0 + 0.004, 1450, 0.8, 0.05, 0.11);
        break;
      case 'discOut':
        tick(t0, 520, 1.3, 0.2, 0.09);
        break;
      default:
        break;
    }
  }

  /* ---------------- 歌单管理 ---------------- */
  renameTrack(id, name) {
    const track = this.tracks.find((item) => item.id === id);
    if (!track) return false;
    const nextName = String(name || '').trim().slice(0, 60);
    if (!nextName) return false;
    track.name = nextName;
    this._emit('tracks', this.getTracks());
    this._persistTrack(track);
    return true;
  }

  /* ---------------- 一曲一碟：唱片外观 ---------------- */
  getTrackById(id) {
    return this.tracks.find((track) => track.id === id) || null;
  }

  getTrackRecord(id) {
    const track = this.getTrackById(id);
    return track ? { ...(track.record || makeDefaultRecord(0)) } : null;
  }

  /* 把外观补丁合并进指定曲目的唱片，切歌 / 换碟时互不覆盖 */
  setTrackRecord(id, patch) {
    const track = this.getTrackById(id);
    if (!track || !patch || typeof patch !== 'object') return false;
    const index = this.tracks.indexOf(track);
    const merged = normalizeRecord({ ...(track.record || {}), ...patch }, index);
    track.record = merged;
    this._emit('tracks', this.getTracks());
    if (index === this.currentIndex) this._emit('record', { id: track.id, record: { ...merged } });
    this._persistTrack(track);
    this._persistRecords();
    return true;
  }

  /* 更新当前正在使用 / 选中的那张唱片 */
  updateCurrentRecord(patch) {
    const track = this.currentTrack;
    if (!track) return false;
    return this.setTrackRecord(track.id, patch);
  }

  /* 翻面：切换某一曲目的 A / B 面 */
  flipTrackSide(id) {
    const track = this.getTrackById(id || (this.currentTrack && this.currentTrack.id));
    if (!track) return null;
    const nextSide = (track.record && track.record.side) === 'B' ? 'A' : 'B';
    this.setTrackRecord(track.id, { side: nextSide });
    return nextSide;
  }

  /* 按给定的 id 顺序重排歌单（拖动排序用） */
  applyOrder(ids) {
    if (!Array.isArray(ids) || !ids.length) return false;
    const map = new Map(this.tracks.map((track) => [track.id, track]));
    const next = [];
    ids.forEach((id) => {
      const track = map.get(id);
      if (track) {
        next.push(track);
        map.delete(id);
      }
    });
    map.forEach((track) => next.push(track));
    if (next.length !== this.tracks.length) return false;

    const currentId = this.currentTrack ? this.currentTrack.id : null;
    this.tracks = next;
    if (currentId) {
      const index = this.tracks.findIndex((track) => track.id === currentId);
      if (index >= 0) this.currentIndex = index;
    }
    this._emit('tracks', this.getTracks());
    this._emit('state', this.getState());
    this._persistOrder();
    return true;
  }

  /* ---------------- 本地曲库（IndexedDB） ---------------- */
  async _openLibrary() {
    if (this._dbReady) return this._db;
    this._db = await openLibraryDB();
    this._dbReady = true;
    return this._db;
  }

  _runTx(db, stores, mode, work) {
    return new Promise((resolve, reject) => {
      let tx;
      try {
        tx = db.transaction(stores, mode);
      } catch (error) {
        reject(error);
        return;
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
      try {
        work(tx);
      } catch (error) {
        try {
          tx.abort();
        } catch (abortError) {
          /* 忽略 */
        }
        reject(error);
      }
    });
  }

  _readRequest(db, storeName, run) {
    return new Promise((resolve, reject) => {
      let tx;
      try {
        tx = db.transaction(storeName, 'readonly');
      } catch (error) {
        reject(error);
        return;
      }
      const request = run(tx.objectStore(storeName));
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  }

  async _persistTrack(track) {
    if (!track || track.kind !== 'file' || !track.blob) return false;
    const db = await this._openLibrary();
    if (!db) return false;
    try {
      await this._runTx(db, [TRACK_STORE], 'readwrite', (tx) => {
        tx.objectStore(TRACK_STORE).put({
          id: track.id,
          name: track.name,
          artist: track.artist,
          duration: track.duration || 0,
          size: track.size || 0,
          blob: track.blob,
          record: track.record || null,
        });
      });
      return true;
    } catch (error) {
      console.warn('[groove3D] 曲目保存失败', error);
      return false;
    }
  }

  async _deleteTrackRecord(id) {
    const db = await this._openLibrary();
    if (!db) return false;
    try {
      await this._runTx(db, [TRACK_STORE], 'readwrite', (tx) => {
        tx.objectStore(TRACK_STORE).delete(id);
      });
      return true;
    } catch (error) {
      return false;
    }
  }

  async _persistOrder() {
    const db = await this._openLibrary();
    if (!db) return false;
    try {
      await this._runTx(db, [META_STORE], 'readwrite', (tx) => {
        tx.objectStore(META_STORE).put(this.tracks.map((track) => track.id), ORDER_KEY);
      });
      return true;
    } catch (error) {
      return false;
    }
  }

  /* 逐曲唱片外观（含内置曲目）单独存一份，切歌 / 刷新后仍互不覆盖 */
  async _persistRecords() {
    const db = await this._openLibrary();
    if (!db) return false;
    try {
      const map = {};
      this.tracks.forEach((track) => {
        if (track.record) map[track.id] = track.record;
      });
      await this._runTx(db, [META_STORE], 'readwrite', (tx) => {
        tx.objectStore(META_STORE).put(map, RECORDS_KEY);
      });
      return true;
    } catch (error) {
      return false;
    }
  }

  /* 启动时恢复上次保存的曲库与顺序，返回恢复的文件曲目数量 */
  async restoreLibrary() {
    const db = await this._openLibrary();
    if (!db) return 0;

    let records = [];
    let order = null;
    let recordMap = null;
    try {
      records = await this._readRequest(db, TRACK_STORE, (store) => store.getAll());
      order = await this._readRequest(db, META_STORE, (store) => store.get(ORDER_KEY));
      recordMap = await this._readRequest(db, META_STORE, (store) => store.get(RECORDS_KEY));
    } catch (error) {
      return 0;
    }
    const savedRecords = recordMap && typeof recordMap === 'object' ? recordMap : null;
    if ((!records || !records.length) && !order && !savedRecords) return 0;

    const decodeContext = this._decodeCtx || this._getDecodeContext();
    const restored = new Map();
    for (const record of records) {
      if (!record || !record.blob || !decodeContext) continue;
      try {
        const arrayBuffer = await record.blob.arrayBuffer();
        const buffer = await decodeAudioData(decodeContext, arrayBuffer);
        restored.set(record.id, {
          id: record.id,
          name: record.name || '未命名曲目',
          artist: record.artist || '本地文件',
          kind: 'file',
          buffer,
          blob: record.blob,
          duration: buffer.duration || record.duration || 0,
          size: record.size || 0,
          record: normalizeRecord(
            (savedRecords && savedRecords[record.id]) || record.record,
            restored.size
          ),
        });
      } catch (error) {
        /* 跳过无法解码的记录 */
      }
    }

    const applySaved = (track, fallbackIndex) => {
      const saved = savedRecords ? savedRecords[track.id] : null;
      return {
        ...track,
        record: normalizeRecord(saved || track.record, fallbackIndex),
      };
    };

    const builtin = new Map(BUILT_IN_TRACKS.map((track) => [track.id, track]));
    const ids = Array.isArray(order) ? order : [];
    const used = new Set();
    const next = [];
    let counter = 0;
    ids.forEach((id) => {
      if (used.has(id)) return;
      if (builtin.has(id)) {
        next.push(applySaved(builtin.get(id), counter++));
        used.add(id);
      } else if (restored.has(id)) {
        next.push(restored.get(id));
        used.add(id);
      }
    });
    BUILT_IN_TRACKS.forEach((track) => {
      if (!used.has(track.id)) {
        next.push(applySaved(track, counter++));
        used.add(track.id);
      }
    });
    restored.forEach((track, id) => {
      if (!used.has(id)) next.push(track);
    });

    if (!next.length) return 0;
    this.tracks = next;
    if (this.currentIndex >= this.tracks.length) this.currentIndex = 0;
    this._emit('tracks', this.getTracks());
    return restored.size;
  }

  removeTrack(id) {
    const index = this.tracks.findIndex((item) => item.id === id);
    if (index < 0) return false;
    const track = this.tracks[index];
    if (track.kind !== 'file') return false;

    const wasCurrent = index === this.currentIndex;
    if (wasCurrent) {
      this._detachSource();
      this.playing = false;
      this._offset = 0;
    }
    this.tracks.splice(index, 1);
    if (!this.tracks.length) {
      this.currentIndex = 0;
    } else if (wasCurrent) {
      this.currentIndex = Math.min(index, this.tracks.length - 1);
    } else if (index < this.currentIndex) {
      this.currentIndex -= 1;
    }
    this._emit('tracks', this.getTracks());
    this._emit('state', this.getState());
    this._deleteTrackRecord(track.id);
    this._persistOrder();
    return true;
  }

  _getDecodeContext() {
    if (this._decodeCtx) return this._decodeCtx;
    const OfflineCtx = window.OfflineAudioContext || window.webkitOfflineAudioContext;
    if (!OfflineCtx) return null;
    try {
      // 仅用于解码，不启动实时音频上下文，避免导入阶段触发自动播放限制
      this._decodeCtx = new OfflineCtx(1, 1, 44100);
      return this._decodeCtx;
    } catch (error) {
      return null;
    }
  }

  async importFiles(fileList) {
    const files = Array.from(fileList || []);
    const added = [];
    const failed = [];
    const created = [];

    if (!files.length) return { added, failed, persisted: true };

    let decodeContext = this._decodeCtx || this._getDecodeContext();
    if (!decodeContext) {
      await this.ensureContext();
      decodeContext = this.ctx;
    }
    if (!decodeContext) throw new Error('当前浏览器不支持音频解码');

    for (const file of files) {
      try {
        const isAudio = (file.type && file.type.startsWith('audio/')) || AUDIO_EXTENSION.test(file.name || '');
        if (!isAudio) throw new Error('不是受支持的音频文件');
        if (file.size === 0) throw new Error('文件内容为空');
        const arrayBuffer = await file.arrayBuffer();
        const buffer = await decodeAudioData(decodeContext, arrayBuffer);
        this._fileCounter += 1;
        const track = {
          id: `file-${Date.now()}-${this._fileCounter}`,
          name: String(file.name || '未命名曲目').replace(/\.[^.]+$/, '').slice(0, 60) || '未命名曲目',
          artist: '本地文件',
          kind: 'file',
          buffer,
          blob: file,
          duration: buffer.duration,
          size: file.size,
          // 新导入曲目自动分配协调且互有区分的唱片外观
          record: makeDefaultRecord(this.tracks.length),
        };
        this.tracks.push(track);
        created.push(track);
        added.push(this._trackInfo(track));
      } catch (error) {
        failed.push({
          name: file.name || '未知文件',
          message: error && error.message ? error.message : '导入失败',
        });
      }
    }

    if (added.length) {
      this._emit('tracks', this.getTracks());
      await this._persistOrder();
      this._persistRecords();
      let persisted = true;
      for (const track of created) {
        const ok = await this._persistTrack(track);
        if (!ok) persisted = false;
      }
      return { added, failed, persisted };
    }
    return { added, failed, persisted: true };
  }

  /* ---------------- 实时能量 ---------------- */
  getEnergy() {
    if (!this._analyser || !this._freqData || !this.ctx || !this.playing) {
      return { level: 0, bass: 0, mid: 0, treble: 0 };
    }
    const data = this._freqData;
    this._analyser.getByteFrequencyData(data);
    const binHz = this.ctx.sampleRate / this._analyser.fftSize;
    let bass = 0;
    let bassCount = 0;
    let mid = 0;
    let midCount = 0;
    let treble = 0;
    let trebleCount = 0;
    let total = 0;

    for (let i = 0; i < data.length; i += 1) {
      const frequency = i * binHz;
      const value = data[i] / 255;
      total += value;
      if (frequency >= 20 && frequency < 180) {
        bass += value;
        bassCount += 1;
      } else if (frequency < 2200) {
        mid += value;
        midCount += 1;
      } else if (frequency < 12000) {
        treble += value;
        trebleCount += 1;
      }
    }

    const level = total / data.length;
    return {
      level: clamp(level * 2.4, 0, 1),
      bass: clamp((bassCount ? bass / bassCount : 0) * 3, 0, 1),
      mid: clamp((midCount ? mid / midCount : 0) * 2.2, 0, 1),
      treble: clamp((trebleCount ? treble / trebleCount : 0) * 2.4, 0, 1),
    };
  }
}
