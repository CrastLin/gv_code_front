/**
 * 场景横幅布局与干扰线生成：由 challenge.nonce + challengeId 驱动伪随机，
 * 同一道题每次渲染位置与线条完全一致（重绘/选中态变化不会跳动），换题后自动变化。
 */

const NOISE_COLORS = ['#dc2626', '#2563eb', '#4f46e5', '#0f766e', '#7c3aed', '#b45309', '#be123c'];
const SCENE_WIDTH = 400;
const SCENE_HEIGHT = 180;

/** 内置本地山水城市 SVG 场景（无需外部图片地址即可离线使用，浅色调衬托深色汉字）。 */
const SCENE_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 360" width="800" height="360">
  <defs>
    <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#bfe0f7"/>
      <stop offset="65%" stop-color="#e6f1fa"/>
      <stop offset="100%" stop-color="#f6f2ea"/>
    </linearGradient>
    <linearGradient id="water" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#9fc8e3"/>
      <stop offset="100%" stop-color="#c9e2f2"/>
    </linearGradient>
    <linearGradient id="hill1" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#a8c8c4"/>
      <stop offset="100%" stop-color="#c8dcd8"/>
    </linearGradient>
  </defs>
  <rect width="800" height="360" fill="url(#sky)"/>
  <g fill="#ffffff" opacity="0.72">
    <ellipse cx="140" cy="62" rx="58" ry="16"/>
    <ellipse cx="176" cy="54" rx="36" ry="14"/>
    <ellipse cx="590" cy="50" rx="66" ry="15"/>
    <ellipse cx="636" cy="42" rx="38" ry="12"/>
  </g>
  <path d="M0 210 Q110 120 230 195 T470 178 T800 195 L800 290 L0 290 Z" fill="url(#hill1)" opacity="0.85"/>
  <path d="M0 238 Q150 170 310 228 T620 215 T800 232 L800 300 L0 300 Z" fill="#8fb5b8" opacity="0.45"/>
  <g fill="#7d95ad" opacity="0.72">
    <rect x="58" y="176" width="36" height="104"/>
    <rect x="102" y="152" width="28" height="128"/>
    <rect x="138" y="190" width="44" height="90"/>
    <rect x="205" y="134" width="32" height="146"/>
    <rect x="246" y="166" width="26" height="114"/>
    <rect x="286" y="112" width="38" height="168"/>
    <rect x="334" y="158" width="24" height="122"/>
    <rect x="376" y="126" width="44" height="154"/>
    <rect x="432" y="172" width="30" height="108"/>
    <rect x="474" y="142" width="36" height="138"/>
    <rect x="522" y="186" width="48" height="94"/>
    <rect x="586" y="120" width="30" height="160"/>
    <rect x="624" y="162" width="42" height="118"/>
    <rect x="678" y="138" width="34" height="142"/>
    <rect x="722" y="178" width="40" height="102"/>
  </g>
  <g fill="#5c7691" opacity="0.6">
    <rect x="72" y="198" width="30" height="90"/>
    <rect x="176" y="176" width="34" height="112"/>
    <rect x="262" y="188" width="32" height="100"/>
    <rect x="352" y="170" width="32" height="118"/>
    <rect x="452" y="186" width="34" height="102"/>
    <rect x="552" y="174" width="32" height="114"/>
    <rect x="652" y="192" width="34" height="96"/>
  </g>
  <rect x="0" y="286" width="800" height="74" fill="url(#water)"/>
  <g stroke="#ffffff" stroke-width="2" opacity="0.35">
    <path d="M40 308 H180 M240 322 H420 M500 306 H710 M120 338 H310 M560 334 H760"/>
  </g>
</svg>`;

export const DEFAULT_SCENE_IMAGE = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(SCENE_SVG)}`;

/** mulberry32 伪随机数发生器，种子由字符串哈希得到。 */
export function createSeededRandom(seedText) {
  let state = 2166136261 >>> 0;
  const text = String(seedText || '');
  for (let i = 0; i < text.length; i++) {
    state ^= text.charCodeAt(i);
    state = Math.imul(state, 16777619) >>> 0;
  }
  return function next() {
    state = (state + 0x6D2B79F5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function round1(value) {
  return Math.round(value * 10) / 10;
}

/**
 * 计算场景内字图位置、旋转角度与干扰线。
 * @param {Array<{tileId: string}>} tiles
 * @param {string} seedText 一般为 `${challenge.nonce}:${challenge.challengeId}`
 * @returns {{ items: Array<object>, noisePaths: Array<object>, noiseDots: Array<object> }}
 */
export function buildSceneLayout(tiles, seedText) {
  const list = Array.isArray(tiles) ? tiles : [];
  const n = list.length;
  const rng = createSeededRandom(seedText || 'gv-code-default');
  const pickColor = () => NOISE_COLORS[Math.floor(rng() * NOISE_COLORS.length)];

  if (n === 0) {
    return { items: [], noisePaths: [], noiseDots: [] };
  }

  const cols = n <= 2 ? n : (n <= 4 ? 2 : 3);
  const rows = Math.ceil(n / cols);

  const slots = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      slots.push({
        cx: ((c + 0.5) / cols) * 100,
        cy: ((r + 0.5) / rows) * 100,
      });
    }
  }
  // Fisher-Yates 打乱槽位，让图块随机落位且不互相覆盖。
  for (let i = slots.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [slots[i], slots[j]] = [slots[j], slots[i]];
  }

  const items = list.map((tile, index) => {
    const slot = slots[index % slots.length];
    const jitterX = (rng() - 0.5) * (24 / cols);
    const jitterY = (rng() - 0.5) * (22 / rows);
    const x = Math.min(88, Math.max(12, slot.cx + jitterX));
    const y = Math.min(80, Math.max(20, slot.cy + jitterY));
    const width = (cols >= 3 ? 12.5 : 16) + (rng() - 0.5) * 2.4;
    const rotate = round1(rng() * 46 - 23);
    const charLines = [
      {
        d: `M ${round1(-6 + rng() * 14)} ${round1(18 + rng() * 64)} Q ${round1(30 + rng() * 40)} ${round1(rng() * 100)} ${round1(90 + rng() * 14)} ${round1(18 + rng() * 64)}`,
        stroke: pickColor(),
        width: round1(2.2 + rng() * 1.4),
      },
      {
        d: `M ${round1(12 + rng() * 20)} ${round1(-6 + rng() * 14)} Q ${round1(20 + rng() * 60)} ${round1(35 + rng() * 30)} ${round1(76 + rng() * 20)} ${round1(88 + rng() * 14)}`,
        stroke: pickColor(),
        width: round1(1.8 + rng() * 1.2),
      },
    ];
    return {
      tileId: tile.tileId,
      x: round1(x),
      y: round1(y),
      width: round1(width),
      rotate,
      charLines,
    };
  });

  const noisePaths = Array.from({ length: 6 }, (_, i) => {
    const startLeft = i % 2 === 0;
    const startY = startLeft ? 10 + rng() * 70 : 100 + rng() * 75;
    const endY = startLeft ? 110 + rng() * 65 : 5 + rng() * 65;
    const baseY = (startY + endY) / 2;
    const x1 = 60 + rng() * 100;
    const x2 = 240 + rng() * 100;
    const y1 = Math.max(-15, Math.min(195, startY + (rng() - 0.5) * 140));
    const y2 = Math.max(-15, Math.min(195, endY + (rng() - 0.5) * 140));
    return {
      d: `M -12 ${round1(startY + (rng() - 0.5) * 20)} C ${round1(x1)} ${round1(y1)}, ${round1(x2)} ${round1(y2)}, ${SCENE_WIDTH + 12} ${round1(endY)}`,
      stroke: pickColor(),
      width: round1(1.1 + rng() * 1.2),
      opacity: round1(0.34 + rng() * 0.26 + (baseY > -100 ? 0 : 0)),
    };
  });

  const noiseDots = Array.from({ length: 18 }, () => ({
    cx: round1(rng() * SCENE_WIDTH),
    cy: round1(rng() * SCENE_HEIGHT),
    r: round1(1 + rng() * 1.8),
    fill: pickColor(),
    opacity: round1(0.35 + rng() * 0.3),
  }));

  return { items, noisePaths, noiseDots };
}
