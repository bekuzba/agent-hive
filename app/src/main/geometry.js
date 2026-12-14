'use strict';
// Геометрия окна (SPEC §3, §11.3): свёрнутое — окно иконки, раскрытое — панель
// в сторону центра экрана, не выходя за workArea.

// Размер иконки: орб и окно вокруг него (окно = орб + 2 × 16 px): облачко-«мысль», метка «готово» не обрезаются и при hover-масштабе 1.06 (B-05).
const ICON_SIZES = {
  s: { orb: 44, window: 76 },
  m: { orb: 52, window: 84 },
  l: { orb: 64, window: 96 },
};
const PANEL_SIZES = {
  compact: { width: 320, height: 420 },
  normal: { width: 360, height: 480 },
  large: { width: 420, height: 600 },
};
const ORB_WINDOW = ICON_SIZES.m.window;
const PANEL = PANEL_SIZES.normal;

const iconSize = (id) => ICON_SIZES[id] || ICON_SIZES.m;
const panelSize = (id) => PANEL_SIZES[id] || PANEL_SIZES.normal;

// orb: {x, y} левый верхний угол окна иконки; workArea: {x, y, width, height}.
// Возвращает bounds панели и угол, к которому она «привязана» (для анимации).
function computeExpandedBounds(orb, workArea, orbWindow = ORB_WINDOW, panel = PANEL) {
  const cx = orb.x + orbWindow / 2;
  const cy = orb.y + orbWindow / 2;
  const midX = workArea.x + workArea.width / 2;
  const midY = workArea.y + workArea.height / 2;
  const right = cx < midX;   // иконка слева — раскрываемся вправо
  const down = cy < midY;    // иконка сверху — раскрываемся вниз
  const w = Math.min(panel.width, workArea.width);
  const h = Math.min(panel.height, workArea.height);
  let x = right ? orb.x : orb.x + orbWindow - w;
  let y = down ? orb.y : orb.y + orbWindow - h;
  x = Math.min(Math.max(x, workArea.x), workArea.x + workArea.width - w);
  y = Math.min(Math.max(y, workArea.y), workArea.y + workArea.height - h);
  return {
    bounds: { x: Math.round(x), y: Math.round(y), width: w, height: h },
    anchor: `${down ? 'top' : 'bottom'}-${right ? 'left' : 'right'}`,
  };
}

// AC-13: панель — отдельное окно рядом с неподвижной иконкой.
const PANEL_GAP = 8;   // между видимым кругом иконки и панелью

const clamp = (v, lo, hi) => Math.min(Math.max(v, lo), Math.max(lo, hi));

// orbWin: {x, y, width, height} окно иконки; orbDiameter — видимый круг в его центре;
// workArea — экран, на котором стоит иконка. Панель открывается в сторону центра экрана:
// вниз, если помещается, иначе вверх, иначе вбок к центру; если и так нет — уменьшается до свободного места.
// Выравнивание (SPEC §11.8): край панели = край окна иконки со стороны центра экрана.
// Возвращает { bounds, side, origin }: side — с какой стороны от иконки панель, origin —
// ближайшая к иконке точка панели (центр анимации).
function computePanelBounds(orbWin, workArea, orbDiameter, panel = PANEL, gap = PANEL_GAP) {
  const cx = orbWin.x + orbWin.width / 2;
  const cy = orbWin.y + orbWin.height / 2;
  const r = orbDiameter / 2;
  const wa = workArea;
  const waR = wa.x + wa.width; const waB = wa.y + wa.height;
  const midX = wa.x + wa.width / 2; const midY = wa.y + wa.height / 2;
  const free = {
    bottom: waB - (cy + r + gap),
    top: cy - r - gap - wa.y,
    right: waR - (cx + r + gap),
    left: cx - r - gap - wa.x,
  };
  const vertFirst = ['bottom', 'top']; // SPEC §11.8: вниз, если помещается, иначе вверх
  const horzFirst = cx < midX ? ['right', 'left'] : ['left', 'right']; // иначе вбок, к центру экрана
  const need = (s) => (s === 'bottom' || s === 'top' ? panel.height : panel.width);
  let side = [...vertFirst, ...horzFirst].find((s) => free[s] >= need(s));
  if (!side) side = [...vertFirst, ...horzFirst].reduce((a, b) => (free[b] > free[a] ? b : a));
  let w = Math.min(panel.width, wa.width);
  let h = Math.min(panel.height, wa.height);
  let x; let y;
  if (side === 'bottom' || side === 'top') {
    h = Math.min(h, Math.max(0, free[side]));
    // край панели совпадает с краем окна иконки со стороны центра экрана; не помещается — двигаем панель
    x = clamp(cx < midX ? orbWin.x : orbWin.x + orbWin.width - w, wa.x, waR - w);
    y = side === 'bottom' ? cy + r + gap : cy - r - gap - h;
  } else {
    w = Math.min(w, Math.max(0, free[side]));
    y = clamp(orbWin.y, wa.y, waB - h);   // при боковом раскрытии совпадают верхние края
    x = side === 'right' ? cx + r + gap : cx - r - gap - w;
  }
  const bounds = { x: Math.round(x), y: Math.round(y), width: Math.round(w), height: Math.round(h) };
  const origin = {
    x: Math.round(clamp(cx - bounds.x, 0, bounds.width)),
    y: Math.round(clamp(cy - bounds.y, 0, bounds.height)),
  };
  return { bounds, side, origin };
}

// Зона «мышь ещё внутри»: круг иконки (+запас), панель и перемычка между ними (зазор).
// Пока курсор идёт по зазору, панель не закрывается.
function zoneContains(pt, orbWin, orbDiameter, panelBounds, margin = 4) {
  const cx = orbWin.x + orbWin.width / 2; const cy = orbWin.y + orbWin.height / 2;
  if (Math.hypot(pt.x - cx, pt.y - cy) <= orbDiameter / 2 + margin) return true;
  if (!panelBounds) return false;
  const p = panelBounds;
  if (pt.x >= p.x && pt.x < p.x + p.width && pt.y >= p.y && pt.y < p.y + p.height) return true;
  // перемычка: полоса шириной с видимую иконку между кругом и панелью
  const r = orbDiameter / 2 + margin;
  const left = Math.min(cx - r, p.x); const right = Math.max(cx + r, p.x + p.width);
  const top = Math.min(cy - r, p.y); const bottom = Math.max(cy + r, p.y + p.height);
  const gapX = cx + r <= p.x || cx - r >= p.x + p.width; // панель сбоку
  if (gapX) {
    const x0 = cx - r >= p.x + p.width ? p.x + p.width : cx + r;
    const x1 = cx - r >= p.x + p.width ? cx - r : p.x;
    return pt.x >= x0 && pt.x <= x1 && pt.y >= Math.max(top, cy - r) && pt.y <= Math.min(bottom, cy + r);
  }
  const y0 = cy - r >= p.y + p.height ? p.y + p.height : cy + r;
  const y1 = cy - r >= p.y + p.height ? cy - r : p.y;
  return pt.y >= y0 && pt.y <= y1 && pt.x >= Math.max(left, cx - r) && pt.x <= Math.min(right, cx + r);
}

// Смена размера иконки: центр остаётся на месте.
function resizeKeepingCenter(pos, oldWindow, newWindow) {
  const d = (newWindow - oldWindow) / 2;
  return { x: Math.round(pos.x - d), y: Math.round(pos.y - d) };
}

// Свой размер панели (тянут мышью за край). Мин. размер — чтобы вёрстка не ломалась.
const PANEL_MIN = { width: 300, height: 360 };

const clampPanelSize = (size, workArea) => {
  if (!size || !Number.isFinite(size.width) || !Number.isFinite(size.height)) return null;
  const maxW = workArea ? Math.max(PANEL_MIN.width, workArea.width) : Infinity;
  const maxH = workArea ? Math.max(PANEL_MIN.height, workArea.height) : Infinity;
  return {
    width: Math.round(Math.min(Math.max(size.width, PANEL_MIN.width), maxW)),
    height: Math.round(Math.min(Math.max(size.height, PANEL_MIN.height), maxH)),
  };
};

// Изменение размера за край/угол. edge: n, s, e, w, ne, nw, se, sw. start — bounds в начале жеста,
// (dx, dy) — смещение курсора. Противоположный край неподвижен; окно не больше workArea.
function resizeBounds(start, edge, dx, dy, workArea, min = PANEL_MIN) {
  let { x, y, width, height } = start;
  const right = x + width; const bottom = y + height;
  const maxW = workArea ? Math.max(min.width, workArea.width) : Infinity;
  const maxH = workArea ? Math.max(min.height, workArea.height) : Infinity;
  if (edge.includes('e')) width = Math.min(Math.max(start.width + dx, min.width), maxW);
  if (edge.includes('w')) { width = Math.min(Math.max(start.width - dx, min.width), maxW); x = right - width; }
  if (edge.includes('s')) height = Math.min(Math.max(start.height + dy, min.height), maxH);
  if (edge.includes('n')) { height = Math.min(Math.max(start.height - dy, min.height), maxH); y = bottom - height; }
  return { x: Math.round(x), y: Math.round(y), width: Math.round(width), height: Math.round(height) };
}

module.exports = { PANEL_MIN, clampPanelSize, resizeBounds, ICON_SIZES, PANEL_SIZES, ORB_WINDOW, PANEL, PANEL_GAP, iconSize, panelSize, computeExpandedBounds, computePanelBounds, zoneContains, resizeKeepingCenter };
