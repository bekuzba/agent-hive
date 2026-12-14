'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const os = require('os');
const { ICON_SIZES, PANEL_SIZES, PANEL_GAP, computeExpandedBounds, computePanelBounds, zoneContains, resizeKeepingCenter } = require('../src/main/geometry');
const config = require('../src/main/config');
const { paths } = require('../src/main/paths');

const WA = { x: 0, y: 25, width: 1440, height: 875 };
const inside = (b, wa) => b.x >= wa.x && b.y >= wa.y && b.x + b.width <= wa.x + wa.width && b.y + b.height <= wa.y + wa.height;

test('геометрия: все размеры иконки и панели, все углы экрана — к центру и внутри workArea', () => {
  for (const [iconId, icon] of Object.entries(ICON_SIZES)) {
    const w = icon.window;
    const corners = {
      'top-left': { x: WA.x + 10, y: WA.y + 10 },
      'top-right': { x: WA.x + WA.width - w - 10, y: WA.y + 10 },
      'bottom-left': { x: WA.x + 10, y: WA.y + WA.height - w - 10 },
      'bottom-right': { x: WA.x + WA.width - w - 10, y: WA.y + WA.height - w - 10 },
    };
    for (const [panelId, panel] of Object.entries(PANEL_SIZES)) {
      for (const [anchor, orb] of Object.entries(corners)) {
        const r = computeExpandedBounds(orb, WA, w, panel);
        const msg = `${iconId}/${panelId}/${anchor}`;
        assert.equal(r.anchor, anchor, msg);
        assert.equal(r.bounds.width, panel.width, msg);
        assert.equal(r.bounds.height, panel.height, msg);
        assert.ok(inside(r.bounds, WA), msg);
        // угол панели совпадает с углом окна иконки
        if (anchor.endsWith('left')) assert.equal(r.bounds.x, orb.x, msg); else assert.equal(r.bounds.x + panel.width, orb.x + w, msg);
        if (anchor.startsWith('top')) assert.equal(r.bounds.y, orb.y, msg); else assert.equal(r.bounds.y + panel.height, orb.y + w, msg);
      }
    }
  }
});

test('геометрия: иконка у края, панель не помещается от неё — сдвигается внутрь', () => {
  // иконка выше центра, но так низко, что «Большая» вниз не влезает
  const orb = { x: 100, y: 400 };
  const r = computeExpandedBounds(orb, WA, 80, PANEL_SIZES.large);
  assert.equal(r.anchor, 'top-left');
  assert.equal(r.bounds.y + r.bounds.height, WA.y + WA.height);
  assert.ok(inside(r.bounds, WA));
  // второй монитор с отрицательными координатами
  const wa2 = { x: -1920, y: 0, width: 1920, height: 1050 };
  const r2 = computeExpandedBounds({ x: -80, y: 980 }, wa2, 64, PANEL_SIZES.normal);
  assert.equal(r2.anchor, 'bottom-right');
  assert.ok(inside(r2.bounds, wa2));
  // экран меньше панели — окно ужимается до workArea
  const tiny = { x: 0, y: 0, width: 300, height: 400 };
  const r3 = computeExpandedBounds({ x: 0, y: 0 }, tiny, 64, PANEL_SIZES.large);
  assert.deepEqual(r3.bounds, { x: 0, y: 0, width: 300, height: 400 });
});

test('смена размера иконки сохраняет центр', () => {
  const pos = { x: 1000, y: 100 };
  const c = (p, w) => [p.x + w / 2, p.y + w / 2];
  for (const [a, b] of [[84, 76], [84, 96], [76, 96], [96, 76]]) {
    assert.deepEqual(c(resizeKeepingCenter(pos, a, b), b), c(pos, a));
  }
});

test('настройки панели: значения по умолчанию и защита от мусора в prefs.json', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cw-prefs-'));
  const p = paths(dir);
  fs.mkdirSync(p.widget, { recursive: true });
  let prefs = config.loadPrefs(p);
  assert.equal(prefs.pinned, false);
  assert.equal(prefs.collapseDelayMs, 1000);
  assert.equal(prefs.expandDelayMs, 250);
  assert.equal(prefs.iconSize, 'm');
  assert.equal(prefs.panelSize, 'normal');
  fs.writeFileSync(p.prefs, JSON.stringify({ pinned: 1, collapseDelayMs: 700, expandDelayMs: 'x', iconSize: 'xl', panelSize: 'large' }));
  prefs = config.loadPrefs(p);
  assert.deepEqual([prefs.pinned, prefs.collapseDelayMs, prefs.expandDelayMs, prefs.iconSize, prefs.panelSize], [true, 1000, 250, 'm', 'large']);
  config.savePrefs({ ...prefs, collapseDelayMs: 5000, iconSize: 's' }, p);
  prefs = config.loadPrefs(p);
  assert.equal(prefs.collapseDelayMs, 5000);
  assert.equal(prefs.iconSize, 's');
});

test('B-05: окно иконки вмещает бейдж и метку «готово» с вырезом (без scale при hover)', () => {
  for (const [id, { orb, window: w }] of Object.entries(ICON_SIZES)) {
    // облачко: ~58% ширины головы + своя ширина справа, и вся высота над головой (см. widget.css §32)
    const cloudW = orb >= 64 ? 38 : orb <= 44 ? 28 : 32;
    const cloudH = orb >= 64 ? 33 : orb <= 44 ? 24 : 28;
    const right = orb * 0.58 + cloudW - orb;       // насколько облачко выступает вправо
    const top = cloudH - orb * 0.28;               // насколько выступает вверх
    const pad = (w - orb) / 2;
    assert.ok(right <= pad && top <= pad, `${id}: right ${right}, top ${top}, pad ${pad}`);
  }
});

// ---------- AC-13: панель — отдельное окно рядом с неподвижной иконкой ----------

const overlap = (a, b) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
const circleRect = (ow, d) => ({ x: ow.x + ow.width / 2 - d / 2, y: ow.y + ow.height / 2 - d / 2, width: d, height: d });
const displays = {
  main: { x: 0, y: 25, width: 1440, height: 875 },
  left: { x: -1920, y: 0, width: 1920, height: 1080 },      // отрицательные координаты
  small: { x: 0, y: 0, width: 400, height: 300 },           // экран меньше панели
};

test('AC-13: панель внутри workArea, не перекрывает круг иконки, зазор 8 px — все размеры, сетка позиций, мониторы', () => {
  for (const [dispId, wa] of Object.entries(displays)) {
    for (const [iconId, icon] of Object.entries(ICON_SIZES)) {
      for (const [panelId, panel] of Object.entries(PANEL_SIZES)) {
        for (let i = 0; i <= 6; i++) for (let j = 0; j <= 6; j++) {
          const ow = { x: Math.round(wa.x + (wa.width - icon.window) * i / 6), y: Math.round(wa.y + (wa.height - icon.window) * j / 6), width: icon.window, height: icon.window };
          const r = computePanelBounds(ow, wa, icon.orb, panel);
          const tag = `${dispId}/${iconId}/${panelId}/${i},${j}`;
          assert.ok(inside(r.bounds, wa), `${tag}: вне workArea ${JSON.stringify(r.bounds)}`);
          assert.ok(!overlap(r.bounds, circleRect(ow, icon.orb)), `${tag}: перекрывает иконку`);
          assert.ok(r.bounds.width > 0 && r.bounds.height > 0, `${tag}: пустая`);
          if (dispId !== 'small') {
            assert.equal(r.bounds.width, panel.width, tag); assert.equal(r.bounds.height, panel.height, tag);
            const c = circleRect(ow, icon.orb);
            const gap = { bottom: r.bounds.y - (c.y + c.height), top: c.y - (r.bounds.y + r.bounds.height), right: r.bounds.x - (c.x + c.width), left: c.x - (r.bounds.x + r.bounds.width) }[r.side];
            assert.equal(gap, PANEL_GAP, `${tag}: зазор ${gap} (${r.side})`);
          }
          assert.ok(r.origin.x >= 0 && r.origin.x <= r.bounds.width && r.origin.y >= 0 && r.origin.y <= r.bounds.height, tag);
        }
      }
    }
  }
});

test('AC-13: сторона — к центру экрана (иконка сверху → снизу, снизу → сверху, у середины — сбоку)', () => {
  const m = ICON_SIZES.m; const wa = displays.main;
  const at = (x, y) => computePanelBounds({ x, y, width: m.window, height: m.window }, wa, m.orb, PANEL_SIZES.normal).side;
  assert.equal(at(1352, 49), 'bottom');
  assert.equal(at(10, 800), 'top');
  assert.equal(at(1000, 440), 'left');
  assert.equal(at(300, 440), 'right');
});

test('AC-13: перетаскивание — панель следует за иконкой и не выходит за экран', () => {
  const m = ICON_SIZES.m; const wa = displays.main;
  for (let x = wa.x; x <= wa.x + wa.width - m.window; x += 37) {
    const ow = { x, y: 500, width: m.window, height: m.window };
    const r = computePanelBounds(ow, wa, m.orb, PANEL_SIZES.large);
    assert.ok(inside(r.bounds, wa), `x=${x}`);
    assert.ok(!overlap(r.bounds, circleRect(ow, m.orb)), `x=${x}`);
  }
});

test('AC-13: зона наведения — круг, панель и перемычка (зазор) в любом положении; снаружи — нет', () => {
  const m = ICON_SIZES.m; const wa = displays.main;
  for (const pos of [{ x: 1352, y: 49 }, { x: 10, y: 800 }, { x: 1000, y: 440 }, { x: 300, y: 440 }]) {
    const ow = { x: pos.x, y: pos.y, width: m.window, height: m.window };
    const { bounds, side } = computePanelBounds(ow, wa, m.orb, PANEL_SIZES.normal);
    const cx = ow.x + m.window / 2; const cy = ow.y + m.window / 2;
    // точка в середине зазора, на оси иконки
    const gapPt = side === 'bottom' ? { x: cx, y: cy + m.orb / 2 + 4 + 2 }
      : side === 'top' ? { x: cx, y: cy - m.orb / 2 - 4 - 2 }
      : side === 'right' ? { x: cx + m.orb / 2 + 4 + 2, y: cy }
      : { x: cx - m.orb / 2 - 4 - 2, y: cy };
    // между кругом (+запас) и панелью зазор 8: при запасе 4 остаётся ≥ 4 px — идём по нему
    assert.ok(zoneContains({ x: cx, y: cy }, ow, m.orb, bounds), 'центр иконки');
    assert.ok(zoneContains({ x: bounds.x + 5, y: bounds.y + 5 }, ow, m.orb, bounds), 'внутри панели');
    assert.ok(zoneContains(gapPt, ow, m.orb, bounds), `зазор ${side}`);
    assert.ok(!zoneContains({ x: bounds.x - 30, y: bounds.y - 30 }, ow, m.orb, bounds) || bounds.x - 30 < wa.x, 'далеко снаружи');
  }
  // без панели — только круг
  const ow = { x: 100, y: 100, width: m.window, height: m.window };
  assert.ok(zoneContains({ x: 134, y: 134 }, ow, m.orb, null));
  assert.ok(!zoneContains({ x: 134, y: 200 }, ow, m.orb, null));
});

test('AC-13 (SPEC §11.8): вниз если помещается, иначе вверх; край панели = край окна иконки со стороны центра', () => {
  const m = ICON_SIZES.m; const wa = displays.main; const P = PANEL_SIZES.normal;
  const at = (x, y) => computePanelBounds({ x, y, width: m.window, height: m.window }, wa, m.orb, P);
  // верх слева → вниз, левые края совпадают
  let r = at(20, 40); assert.equal(r.side, 'bottom'); assert.equal(r.bounds.x, 20);
  // верх справа → вниз, правые края совпадают
  r = at(1440 - 20 - m.window, 40); assert.equal(r.side, 'bottom'); assert.equal(r.bounds.x + r.bounds.width, 1440 - 20);
  // низ слева/справа → вверх
  r = at(20, 900 - 20 - m.window); assert.equal(r.side, 'top'); assert.equal(r.bounds.x, 20);
  r = at(1440 - 20 - m.window, 900 - 20 - m.window); assert.equal(r.side, 'top');
  // иконка у середины по высоте, но внизу под ней места хватает → всё равно вниз
  r = at(300, 200); assert.equal(r.side, 'bottom');
  // боковое раскрытие: верхние края совпадают
  r = at(300, 440); assert.equal(r.side, 'right'); assert.equal(r.bounds.y, Math.min(440, wa.y + wa.height - P.height)); // верхние края, если помещается
  // иконку не двигаем: у самого края панель сдвигается, но остаётся внутри экрана
  r = at(1440 - m.window, 40); assert.ok(inside(r.bounds, wa));
});

test('prefs: openMode — по умолчанию hover, неверное значение сбрасывается', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cw-'));
  const p = paths(dir);
  assert.equal(config.loadPrefs(p).openMode, 'hover');
  fs.mkdirSync(path.dirname(p.prefs), { recursive: true });
  fs.writeFileSync(p.prefs, JSON.stringify({ openMode: 'click' }));
  assert.equal(config.loadPrefs(p).openMode, 'click');
  fs.writeFileSync(p.prefs, JSON.stringify({ openMode: 'bogus' }));
  assert.equal(config.loadPrefs(p).openMode, 'hover');
});

test('prefs v2: dnd/hideUntil/notifyDone/soundOnQuestion/welcomeSeen — значения по умолчанию и валидация', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cw-'));
  const p = paths(dir);
  const d = config.loadPrefs(p);
  assert.deepEqual([d.dnd, d.hideUntil, d.notifyDone, d.soundOnQuestion, d.welcomeSeen], [false, 0, true, false, false]);
  fs.mkdirSync(path.dirname(p.prefs), { recursive: true });
  fs.writeFileSync(p.prefs, JSON.stringify({ dnd: 1, hideUntil: -5, notifyDone: false, soundOnQuestion: 1 }));
  const x = config.loadPrefs(p);
  assert.deepEqual([x.dnd, x.hideUntil, x.notifyDone, x.soundOnQuestion], [true, 0, false, true]);
  fs.writeFileSync(p.prefs, JSON.stringify({ hideUntil: -1 }));
  assert.equal(config.loadPrefs(p).hideUntil, -1);
});

test('resizeBounds: противоположный край неподвижен, есть минимум и потолок workArea', () => {
  const { resizeBounds, clampPanelSize, PANEL_MIN } = require('../src/main/geometry');
  const start = { x: 100, y: 100, width: 360, height: 480 };
  assert.deepEqual(resizeBounds(start, 'e', 40, 0, WA), { x: 100, y: 100, width: 400, height: 480 });
  assert.deepEqual(resizeBounds(start, 'w', -40, 0, WA), { x: 60, y: 100, width: 400, height: 480 });
  assert.deepEqual(resizeBounds(start, 'n', 0, -20, WA), { x: 100, y: 80, width: 360, height: 500 });
  assert.deepEqual(resizeBounds(start, 'se', 10, 20, WA), { x: 100, y: 100, width: 370, height: 500 });
  const nw = resizeBounds(start, 'nw', -10, -10, WA);
  assert.deepEqual(nw, { x: 90, y: 90, width: 370, height: 490 });
  // минимум: правый/нижний край остаётся на месте
  const small = resizeBounds(start, 'nw', 1000, 1000, WA);
  assert.equal(small.width, PANEL_MIN.width); assert.equal(small.height, PANEL_MIN.height);
  assert.equal(small.x + small.width, 460); assert.equal(small.y + small.height, 580);
  // потолок
  const big = resizeBounds(start, 'se', 99999, 99999, WA);
  assert.equal(big.width, WA.width); assert.equal(big.height, WA.height);
  assert.equal(clampPanelSize(null, WA), null);
  assert.deepEqual(clampPanelSize({ width: 10, height: 99999 }, WA), { width: PANEL_MIN.width, height: WA.height });
});

test('prefs.panelCustom: проверяется при загрузке, мусор сбрасывается', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hive-pc-'));
  const p = paths(tmp);
  fs.mkdirSync(path.dirname(p.prefs), { recursive: true });
  fs.writeFileSync(p.prefs, JSON.stringify({ panelCustom: { width: 100, height: 500.4 } }));
  assert.deepEqual(config.loadPrefs(p).panelCustom, { width: 300, height: 500 });
  fs.writeFileSync(p.prefs, JSON.stringify({ panelCustom: 'x' }));
  assert.equal(config.loadPrefs(p).panelCustom, null);
});
