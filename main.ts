// One Image: A Friendly Robot Trying to Bake Bread
// A tiny flour-dusted kitchen robot proudly hoists a hilariously lopsided
// sourdough loaf overhead like a trophy, standing on a stack of cookbooks
// because the counter (and the loaf) are far too big for it.
// Pure Node: a small signed-distance-field painter renders 1024x1024 and a
// hand-rolled PNG encoder writes /output/entry.png. No network, no assets.

import { deflateSync } from "node:zlib";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const W = 1024;
const H = 1024;
const px = new Float32Array(W * H * 3);

type RGB = [number, number, number];
const hex = (s: string): RGB => [
  parseInt(s.slice(1, 3), 16),
  parseInt(s.slice(3, 5), 16),
  parseInt(s.slice(5, 7), 16),
];
const mix = (a: RGB, b: RGB, t: number): RGB => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
];
const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);

// ---------------------------------------------------------------- painter
type Fill = RGB | ((x: number, y: number) => RGB);
interface Shape {
  d: (x: number, y: number) => number; // signed distance, px, <0 inside
  fill: Fill;
  stroke?: RGB;
  sw?: number; // stroke width, drawn just inside the edge
  box: [number, number, number, number]; // x0,y0,x1,y1
  alpha?: number;
}
const shapes: Shape[] = [];
const add = (s: Shape) => shapes.push(s);

const rot = (x: number, y: number, cx: number, cy: number, deg: number) => {
  const a = (-deg * Math.PI) / 180;
  const dx = x - cx;
  const dy = y - cy;
  return [cx + dx * Math.cos(a) - dy * Math.sin(a), cy + dx * Math.sin(a) + dy * Math.cos(a)] as const;
};

function circle(cx: number, cy: number, r: number, fill: Fill, stroke?: RGB, sw = 5, alpha = 1) {
  add({
    d: (x, y) => Math.hypot(x - cx, y - cy) - r,
    fill, stroke, sw, alpha,
    box: [cx - r - 2, cy - r - 2, cx + r + 2, cy + r + 2],
  });
}
function ellipse(cx: number, cy: number, rx: number, ry: number, fill: Fill, stroke?: RGB, sw = 5, deg = 0, alpha = 1) {
  const R = Math.max(rx, ry) + 3;
  add({
    d: (x, y) => {
      const [lx, ly] = deg ? rot(x, y, cx, cy, deg) : [x, y];
      const q = Math.hypot((lx - cx) / rx, (ly - cy) / ry);
      return (q - 1) * Math.min(rx, ry);
    },
    fill, stroke, sw, alpha,
    box: [cx - R, cy - R, cx + R, cy + R],
  });
}
function rbox(cx: number, cy: number, w: number, h: number, r: number, fill: Fill, stroke?: RGB, sw = 5, deg = 0, alpha = 1) {
  const R = Math.hypot(w, h) / 2 + 3;
  add({
    d: (x, y) => {
      const [lx, ly] = deg ? rot(x, y, cx, cy, deg) : [x, y];
      const qx = Math.abs(lx - cx) - (w / 2 - r);
      const qy = Math.abs(ly - cy) - (h / 2 - r);
      return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
    },
    fill, stroke, sw, alpha,
    box: [cx - R, cy - R, cx + R, cy + R],
  });
}
function capsule(x1: number, y1: number, x2: number, y2: number, r: number, fill: Fill, stroke?: RGB, sw = 4, alpha = 1) {
  add({
    d: (x, y) => {
      const vx = x2 - x1, vy = y2 - y1;
      const t = clamp01(((x - x1) * vx + (y - y1) * vy) / (vx * vx + vy * vy));
      return Math.hypot(x - (x1 + vx * t), y - (y1 + vy * t)) - r;
    },
    fill, stroke, sw, alpha,
    box: [Math.min(x1, x2) - r - 2, Math.min(y1, y2) - r - 2, Math.max(x1, x2) + r + 2, Math.max(y1, y2) + r + 2],
  });
}
// A blobby union of ellipses: [cx, cy, rx, ry, deg][]
function blob(parts: [number, number, number, number, number][], fill: Fill, stroke?: RGB, sw = 6, alpha = 1) {
  let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
  for (const [cx, cy, rx, ry] of parts) {
    const R = Math.max(rx, ry) + 3;
    x0 = Math.min(x0, cx - R); y0 = Math.min(y0, cy - R);
    x1 = Math.max(x1, cx + R); y1 = Math.max(y1, cy + R);
  }
  const one = (p: [number, number, number, number, number], x: number, y: number) => {
    const [cx, cy, rx, ry, deg] = p;
    const [lx, ly] = deg ? rot(x, y, cx, cy, deg) : [x, y];
    return (Math.hypot((lx - cx) / rx, (ly - cy) / ry) - 1) * Math.min(rx, ry);
  };
  add({
    d: (x, y) => Math.min(...parts.map((p) => one(p, x, y))),
    fill, stroke, sw, alpha,
    box: [x0, y0, x1, y1],
  });
}
// Heart from two lobes and a rotated square, via SDF union.
function heart(cx: number, cy: number, s: number, fill: Fill, alpha = 1, stroke?: RGB) {
  blob(
    [
      [cx - s * 0.42, cy - s * 0.28, s * 0.46, s * 0.46, 0],
      [cx + s * 0.42, cy - s * 0.28, s * 0.46, s * 0.46, 0],
    ],
    fill, stroke, 4, alpha,
  );
  rbox(cx, cy + s * 0.18, s * 1.18, s * 1.18, s * 0.18, fill, stroke, 4, 45, alpha);
}

// Stroke-letter font for the chalkboard (unit box, y down).
const GLYPHS: Record<string, number[][][]> = {
  M: [[[0, 1], [0, 0], [0.5, 0.55], [1, 0], [1, 1]]],
  Y: [[[0, 0], [0.5, 0.45], [1, 0]], [[0.5, 0.45], [0.5, 1]]],
  F: [[[1, 0], [0, 0], [0, 1]], [[0, 0.5], [0.7, 0.5]]],
  I: [[[0.5, 0], [0.5, 1]], [[0.1, 0], [0.9, 0]], [[0.1, 1], [0.9, 1]]],
  R: [[[0, 1], [0, 0], [0.62, 0], [0.86, 0.2], [0.86, 0.4], [0.62, 0.56], [0, 0.56]], [[0.52, 0.56], [1, 1]]],
  S: [[[0.9, 0.16], [0.62, 0.02], [0.28, 0.05], [0.12, 0.26], [0.28, 0.45], [0.74, 0.56], [0.9, 0.76], [0.68, 0.97], [0.3, 1], [0.1, 0.86]]],
  T: [[[0, 0], [1, 0]], [[0.5, 0], [0.5, 1]]],
  L: [[[0, 0], [0, 1], [1, 1]]],
  A: [[[0, 1], [0.5, 0], [1, 1]], [[0.24, 0.66], [0.76, 0.66]]],
  U: [[[0, 0], [0, 0.72], [0.22, 0.97], [0.78, 0.97], [1, 0.72], [1, 0]]],
  "!": [[[0.5, 0], [0.5, 0.68]]],
};
function chalkText(text: string, x: number, y: number, w: number, h: number, color: RGB, inner: RGB = hex("#33524a")) {
  let cx = x;
  for (const ch of text) {
    if (ch === "O") {
      ellipse(cx + w / 2, y + h / 2, w / 2, h / 2, color);
      ellipse(cx + w / 2, y + h / 2, w / 2 - 5, h / 2 - 5, inner);
    } else if (ch === "!") {
      capsule(cx + w / 2, y, cx + w / 2, y + h * 0.68, 3.4, color);
      circle(cx + w / 2, y + h * 0.92, 4, color);
    } else if (GLYPHS[ch]) {
      for (const line of GLYPHS[ch]) {
        for (let i = 0; i + 1 < line.length; i++) {
          capsule(
            cx + line[i][0] * w, y + line[i][1] * h,
            cx + line[i + 1][0] * w, y + line[i + 1][1] * h,
            3.4, color,
          );
        }
      }
    }
    cx += w + 9;
  }
}

// ---------------------------------------------------------------- palette
const ink = hex("#4a2f28");
const cream = hex("#fff6e8");
const flourWhite = hex("#ffffff");

// ---------------------------------------------------------------- scene
// Warm kitchen wall, soft vertical light.
rbox(512, 512, 1100, 1100, 1, (_x, y) => mix(hex("#fdeeda"), hex("#f7d9b8"), clamp01(y / H)));
// Subtle wall tiles.
for (let i = 0; i < 8; i++) capsule(0, 120 + i * 96, W, 120 + i * 96, 1.6, hex("#eecfa9"), undefined, 0, 0.5);
for (let i = 0; i < 11; i++) capsule(60 + i * 96, 0, 60 + i * 96, 880, 1.6, hex("#eecfa9"), undefined, 0, 0.35);

// Big arched window behind the loaf, morning glow.
rbox(715, 395, 560, 700, 270, (_x, y) => mix(hex("#dff0ea"), hex("#bfe0d8"), clamp01((y - 60) / 680)), hex("#c98d5a"), 10);
// (window left clear so the loaf silhouette stays readable)
circle(800, 215, 92, hex("#ffe9a8"), undefined, 0, 0.9);
capsule(715, 70, 715, 720, 7, hex("#c98d5a"));
capsule(455, 395, 975, 395, 7, hex("#c98d5a"));
// Little birds outside, two carefree arcs.
capsule(560, 150, 585, 132, 4, hex("#b07a4e"));
capsule(585, 132, 610, 150, 4, hex("#b07a4e"));
capsule(640, 105, 660, 90, 4, hex("#b07a4e"));
capsule(660, 90, 680, 105, 4, hex("#b07a4e"));

// Chalkboard sign, top-left: the proud announcement.
rbox(188, 128, 330, 172, 18, hex("#8a5a3b"), ink, 5, -2);
rbox(188, 128, 302, 144, 12, hex("#33524a"), undefined, 0, -2);
chalkText("MY FIRST", 78, 72, 24, 38, cream);
chalkText("LOAF!", 108, 128, 24, 38, hex("#ffd98a"));
heart(300, 152, 17, hex("#ff9d9d"));

// (top-right corner left clear for the loaf's flag)

// Counter the robot stands on (via cookbooks).
rbox(512, 958, 1100, 150, 8, (_x, y) => mix(hex("#b97e4e"), hex("#8a5a34"), clamp01((y - 888) / 130)), ink, 5);
capsule(0, 892, W, 892, 5, hex("#e0aa72"));
for (const gx of [120, 340, 610, 850]) capsule(gx, 930, gx + 150, 930, 3, hex("#7c4f2c"), undefined, 0, 0.55);
for (const gx of [220, 500, 760]) capsule(gx, 972, gx + 130, 972, 3, hex("#7c4f2c"), undefined, 0, 0.45);

// Stack of cookbooks the tiny robot stands on.
rbox(400, 866, 330, 52, 10, hex("#c65b4e"), ink, 5, -1.5);
rbox(400, 866, 306, 30, 6, cream, undefined, 0, -1.5);
rbox(408, 818, 292, 50, 10, hex("#4e7d8c"), ink, 5, 1.2);
rbox(408, 818, 268, 28, 6, cream, undefined, 0, 1.2);
rbox(398, 772, 252, 48, 10, hex("#e0a83e"), ink, 5, -1);
rbox(398, 772, 228, 26, 6, cream, undefined, 0, -1);
heart(398, 772, 13, hex("#c65b4e"));

// Flour sack, bottom-right, spilling a little.
blob(
  [[862, 838, 86, 66, 0], [862, 786, 62, 34, 0]],
  (_x, y) => mix(hex("#f3e3c2"), hex("#dfc294"), clamp01((y - 750) / 160)),
  ink, 5,
);
rbox(862, 772, 132, 30, 13, hex("#c9a86a"), ink, 4);
ellipse(862, 768, 52, 13, flourWhite);
chalkText("FLOUR", 800, 812, 17, 27, hex("#8a5a34"), hex("#ecd9ae"));
heart(862, 868, 15, hex("#c65b4e"));
ellipse(772, 892, 58, 13, flourWhite, undefined, 0, 0, 0.95);
ellipse(940, 898, 44, 10, flourWhite, undefined, 0, 0, 0.9);

// Rolling pin and mixing bowl, bottom-left.
capsule(96, 884, 262, 852, 21, hex("#e3b47c"), ink, 4);
capsule(66, 892, 100, 884, 10, hex("#a9743f"), ink, 3);
capsule(258, 852, 292, 844, 10, hex("#a9743f"), ink, 3);
blob([[150, 812, 78, 40, 0]], hex("#7fb3b0"), ink, 5);
ellipse(150, 786, 80, 20, hex("#5d918d"), ink, 4);
ellipse(150, 784, 64, 14, flourWhite);
capsule(196, 790, 248, 730, 8, hex("#a9743f"), ink, 3);
circle(252, 726, 13, hex("#c98d5a"), ink, 3);

// ---------------------------------------------------------------- the loaf
// Hilariously lopsided: a huge proud bulge on the right, a sad drooping
// tip on the left that nearly touches the robot's hat.
const crust = (_x: number, y: number) =>
  mix(hex("#f0b45e"), hex("#b96f2e"), clamp01((y - 70) / 300));
blob(
  [
    [605, 238, 238, 124, -9], // main body, sloping down to the left
    [788, 152, 158, 130, 0], // the enormous bulge
    [352, 282, 94, 52, 24], // drooping tip, flopping over the tray edge
    [565, 302, 185, 74, 0], // belly sitting on the tray
  ],
  crust, hex("#7c451c"), 7,
);
// Sag fold where the tip gives up and flops.
capsule(392, 240, 428, 306, 7, hex("#8a5222"), undefined, 0, 0.75);
// Golden highlight on the bulge.
ellipse(760, 140, 108, 66, hex("#ffd98a"), undefined, 0, -18, 0.55);
ellipse(560, 170, 130, 52, hex("#ffcf7d"), undefined, 0, -10, 0.4);
// Sourdough scoring slashes, opening pale.
for (const [sx, sy, len, deg] of [
  [712, 138, 72, -38], [812, 198, 62, -38], [588, 198, 66, -34], [482, 258, 46, -28],
] as const) {
  const a = (deg * Math.PI) / 180;
  capsule(sx - Math.cos(a) * len / 2, sy - Math.sin(a) * len / 2,
          sx + Math.cos(a) * len / 2, sy + Math.sin(a) * len / 2, 10, hex("#8a5222"));
  capsule(sx - Math.cos(a) * len / 2, sy - Math.sin(a) * len / 2,
          sx + Math.cos(a) * len / 2, sy + Math.sin(a) * len / 2, 5.5, hex("#ffe9bd"));
}
// Flour dusting across the top of the loaf.
for (const [fx, fy, fr] of [
  [660, 108, 34], [745, 82, 26], [565, 128, 24], [835, 120, 20], [470, 218, 17], [700, 250, 15],
] as const) ellipse(fx, fy, fr, fr * 0.42, flourWhite, undefined, 0, -8, 0.85);
// A tiny flag planted in the bulge: summit conquered.
capsule(812, 78, 812, 26, 4, ink);
blob([[842, 40, 34, 17, 0]], hex("#e4574e"), ink, 4);
heart(840, 40, 9, cream);

// Steam curls rising as little hearts.
heart(520, 74, 20, hex("#ffb3ab"), 0.95);
heart(640, 44, 15, hex("#ffb3ab"), 0.85);
heart(905, 150, 16, hex("#ffb3ab"), 0.9);
capsule(520, 108, 506, 140, 6, flourWhite, undefined, 0, 0.65);
capsule(640, 72, 628, 100, 5, flourWhite, undefined, 0, 0.55);

// Baking tray under the loaf.
ellipse(600, 352, 318, 36, hex("#c7ccd1"), ink, 5);
ellipse(600, 344, 292, 27, hex("#e6eaed"));
ellipse(600, 350, 250, 17, hex("#f4f6f7"));

// ---------------------------------------------------------------- the robot
const steel = (_x: number, y: number) => mix(hex("#fdfdfd"), hex("#cfd8dc"), clamp01((y - 380) / 420));
const teal = hex("#3f8f8a");

// Arms first (behind body): the right arm hoists the whole tray one-handed
// like a trophy; the left fist pumps the air in celebration.
capsule(302, 648, 234, 414, 27, teal, ink, 5);
capsule(498, 648, 806, 362, 27, teal, ink, 5);
// Elbow joints.
circle(262, 528, 24, hex("#f2b04e"), ink, 4);
circle(668, 486, 24, hex("#f2b04e"), ink, 4);
// Oven-mitt hands: one gripping the tray, one punching the sky.
blob([[224, 382, 40, 36, -12]], hex("#e4574e"), ink, 5);
blob([[812, 350, 40, 34, 12]], hex("#e4574e"), ink, 5);
capsule(202, 364, 246, 398, 4, cream, undefined, 0, 0.8);
capsule(792, 334, 834, 366, 4, cream, undefined, 0, 0.8);

// Little legs and big shoes, planted wide for balance.
capsule(352, 742, 340, 792, 20, teal, ink, 4);
capsule(448, 742, 462, 792, 20, teal, ink, 4);
ellipse(330, 800, 52, 22, hex("#e4574e"), ink, 5, -4);
ellipse(474, 800, 52, 22, hex("#e4574e"), ink, 5, 4);
ellipse(330, 790, 40, 12, hex("#ff8a7a"), undefined, 0, -4, 0.8);
ellipse(474, 790, 40, 12, hex("#ff8a7a"), undefined, 0, 4, 0.8);

// Round body in a flour-dusted apron.
blob([[400, 668, 128, 112, 0]], steel, ink, 6);
blob([[400, 692, 102, 92, 0]], hex("#fffaf0"), ink, 4);
// Apron straps and a heart patch.
capsule(338, 606, 366, 652, 9, hex("#e4574e"));
capsule(462, 606, 434, 652, 9, hex("#e4574e"));
heart(400, 672, 26, hex("#e4574e"));
// Apron pocket with a wheat stalk tucked in.
rbox(400, 742, 104, 58, 14, hex("#ffe9bd"), ink, 4);
capsule(358, 726, 442, 726, 3, hex("#d99a35"), undefined, 0, 0.9);
heart(378, 748, 11, hex("#e4574e"));
capsule(428, 724, 448, 672, 5, hex("#d99a35"));
for (let i = 0; i < 4; i++) {
  ellipse(440 - i * 2, 676 + i * 13, 9, 15, hex("#f2b04e"), ink, 2.5, -28);
  ellipse(456 - i * 2, 676 + i * 13, 9, 15, hex("#f2b04e"), ink, 2.5, 28);
}
// Chest dial, needle pinned at maximum pride.
circle(400, 612, 0.1, steel); // (kept tiny: dial sits on the apron bib instead)
circle(338, 700, 17, cream, ink, 3.5);
capsule(338, 700, 350, 688, 4, hex("#e4574e"));

// Head: big, earnest, dusted in flour.
ellipse(400, 500, 152, 136, steel, ink, 7);
// Ear knobs.
circle(244, 508, 30, hex("#f2b04e"), ink, 5);
circle(556, 508, 30, hex("#f2b04e"), ink, 5);
circle(244, 508, 13, hex("#e4574e"), ink, 3);
circle(556, 508, 13, hex("#e4574e"), ink, 3);
// Face screen.
ellipse(400, 512, 122, 104, hex("#2e3a42"), ink, 5);
ellipse(362, 452, 62, 30, hex("#ffffff"), undefined, 0, -18, 0.14);
// Eyes: huge, shining, gazing up at the loaf.
ellipse(350, 492, 30, 40, cream);
ellipse(452, 492, 30, 40, cream);
circle(360, 476, 17, ink);
circle(462, 476, 17, ink);
circle(366, 468, 6, flourWhite);
circle(468, 468, 6, flourWhite);
circle(352, 486, 3.5, flourWhite);
circle(454, 486, 3.5, flourWhite);
// No eyebrows: the huge shining eyes carry the expression on their own.
// Wide crescent grin (ellipse with its top masked back to face colour).
ellipse(401, 558, 54, 38, hex("#7c2d2d"), ink, 4);
ellipse(401, 522, 64, 32, hex("#2e3a42"));
ellipse(401, 578, 32, 13, hex("#ff8a9a"));
// Rosy cheeks.
ellipse(300, 552, 26, 16, hex("#ff9d8a"), undefined, 0, 0, 0.85);
ellipse(502, 552, 26, 16, hex("#ff9d8a"), undefined, 0, 0, 0.85);
// Flour smudge on the nose tip and one cheek.
ellipse(401, 530, 17, 10, flourWhite, undefined, 0, -6, 0.95);
ellipse(492, 536, 22, 12, flourWhite, undefined, 0, 14, 0.9);
circle(316, 520, 9, flourWhite, undefined, 0, 0.9);
circle(470, 446, 8, flourWhite, undefined, 0, 0.85);

// Chef hat, tilted by the drooping loaf tip, puffing with flour.
blob(
  [[330, 368, 74, 56, -8], [408, 344, 82, 64, 0], [478, 372, 66, 50, 10]],
  (_x, y) => mix(flourWhite, hex("#e8e2d4"), clamp01((y - 280) / 160)),
  ink, 6,
);
rbox(402, 402, 212, 52, 20, cream, ink, 6, -3);
capsule(330, 388, 330, 420, 4, hex("#d8cfba"));
capsule(402, 384, 402, 424, 4, hex("#d8cfba"));
capsule(474, 388, 474, 420, 4, hex("#d8cfba"));
// Flour handprint on the hat band.
circle(452, 404, 13, flourWhite, undefined, 0, 0.95);
circle(434, 392, 6, flourWhite);
circle(448, 388, 6, flourWhite);
circle(462, 390, 6, flourWhite);
// Celebration motion arcs around the raised fist.
capsule(168, 330, 196, 352, 6, hex("#f2b04e"));
capsule(262, 318, 248, 348, 6, hex("#f2b04e"));

// Flour dust everywhere: on the apron, in the air, on the books.
for (const [fx, fy, fr] of [
  [330, 716, 20], [468, 648, 15], [372, 758, 13], [290, 640, 11], [516, 716, 12],
  [212, 430, 10], [612, 560, 9], [176, 620, 12], [700, 660, 10], [250, 300, 9],
  [920, 520, 11], [96, 500, 9], [560, 800, 14], [268, 824, 16],
] as const) ellipse(fx, fy, fr, fr * 0.55, flourWhite, undefined, 0, 0, 0.8);
// Tiny flour footprints marching across the counter.
for (const [fx, fy] of [[600, 884], [652, 896], [706, 884]] as const) {
  ellipse(fx, fy, 17, 8, flourWhite, undefined, 0, -8, 0.85);
}
// Sparkles of pure pride around the loaf.
for (const [sx, sy, ss] of [[300, 210, 17], [945, 300, 15], [880, 60, 13], [210, 330, 12]] as const) {
  capsule(sx - ss, sy, sx + ss, sy, 5, hex("#f2b04e"));
  capsule(sx, sy - ss, sx, sy + ss, 5, hex("#f2b04e"));
  circle(sx, sy, 6, hex("#ffd98a"));
}

// Soft vignette to keep the eye on robot and loaf.
add({
  d: () => -10,
  fill: (x, y) => {
    const t = clamp01((Math.hypot(x - 512, y - 470) - 560) / 420);
    return mix(flourWhite, hex("#8a5a34"), t);
  },
  alpha: 0,
  box: [0, 0, W, H],
});
// (alpha handled per-pixel below via a second pass marker)
shapes[shapes.length - 1].alpha = -1; // vignette sentinel

// ---------------------------------------------------------------- render
for (const s of shapes) {
  const x0 = Math.max(0, Math.floor(s.box[0]));
  const y0 = Math.max(0, Math.floor(s.box[1]));
  const x1 = Math.min(W - 1, Math.ceil(s.box[2]));
  const y1 = Math.min(H - 1, Math.ceil(s.box[3]));
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      let a: number;
      let col: RGB;
      if (s.alpha === -1) {
        // vignette: darken toward the corners
        const t = clamp01((Math.hypot(x - 512, y - 470) - 580) / 460);
        a = t * t * 0.28;
        col = hex("#6b4423");
      } else {
        const d = s.d(x + 0.5, y + 0.5);
        a = clamp01(0.5 - d) * (s.alpha ?? 1);
        if (a <= 0) continue;
        col = s.stroke && d > -(s.sw ?? 5)
          ? s.stroke
          : typeof s.fill === "function"
            ? (s.fill as (x: number, y: number) => RGB)(x, y)
            : s.fill;
      }
      const i = (y * W + x) * 3;
      px[i] += (col[0] - px[i]) * a;
      px[i + 1] += (col[1] - px[i + 1]) * a;
      px[i + 2] += (col[2] - px[i + 2]) * a;
    }
  }
}

// ---------------------------------------------------------------- PNG out
const crcTable = new Int32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  crcTable[n] = c;
}
function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}
const raw = Buffer.alloc(H * (1 + W * 3));
for (let y = 0; y < H; y++) {
  raw[y * (1 + W * 3)] = 0; // filter: none
  for (let x = 0; x < W; x++) {
    const i = (y * W + x) * 3;
    const o = y * (1 + W * 3) + 1 + x * 3;
    raw[o] = Math.round(Math.min(255, Math.max(0, px[i])));
    raw[o + 1] = Math.round(Math.min(255, Math.max(0, px[i + 1])));
    raw[o + 2] = Math.round(Math.min(255, Math.max(0, px[i + 2])));
  }
}
const ihdr = Buffer.alloc(13);
ihdr.writeUInt32BE(W, 0);
ihdr.writeUInt32BE(H, 4);
ihdr[8] = 8; // bit depth
ihdr[9] = 2; // colour type: RGB
const png = Buffer.concat([
  Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
  chunk("IHDR", ihdr),
  chunk("IDAT", deflateSync(raw, { level: 9 })),
  chunk("IEND", Buffer.alloc(0)),
]);

const outDir = process.env.MAKEFUN_OUTPUT_DIR || "/output";
try {
  mkdirSync(outDir, { recursive: true });
  writeFileSync(join(outDir, "entry.png"), png);
} catch {
  mkdirSync("out", { recursive: true });
  writeFileSync(join("out", "entry.png"), png);
}
console.log(`wrote entry.png ${W}x${H} ${png.length} bytes`);
