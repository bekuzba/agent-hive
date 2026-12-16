'use strict';
const { clipboard, globalShortcut, app, BrowserWindow, ipcMain, screen, dialog, shell, Tray, Menu, nativeImage, Notification, net } = require('electron');
const path = require('path');
const fs = require('fs');

const { paths } = require('./paths');
const config = require('./config');
const providers = require('./providers');
const claudeProvider = providers.get('claude');
const hooks = claudeProvider.hooks;
const codexProvider = providers.get('codex');
const usageInst = require('./usage-installer');
const { HookServer } = require('./server');
const readSessionsAsync = claudeProvider.sessions.discover;
const readLastReply = claudeProvider.transcript.lastReply;
const { WidgetState } = require('./state');
const platform = require('./platform');
const trayMod = require('./tray');
const notify = require('./notify');
const links = require('./links');
const installer = require('./install');
const team = require('./team');
const { presets: teamPresets } = require('./team-presets');
const updaterMod = require('./updater');
const { overallState, untilTomorrow, iconHidden } = require('./overall');
const cwI18n = require('../renderer/i18n');
const I18N = require('./i18n-data.json');
const { computePanelBounds, zoneContains, iconSize, panelSize, resizeKeepingCenter, resizeBounds, clampPanelSize } = require('./geometry');

const IS_MAC = process.platform === 'darwin';
const IS_WIN = process.platform === 'win32';
const IS_LINUX = process.platform === 'linux';
const POLL_MS = 80;
const SESSIONS_POLL_MS = 1500;

// Linux: прозрачные окна требуют ARGB-визуала (и композитора в оконном менеджере).
if (IS_LINUX) app.commandLine.appendSwitch('enable-transparent-visuals');
// Linux: нативный Wayland не даёт окну задавать свою позицию и отдаёт устаревшие координаты курсора — панель сразу
// схлопывалась, перенос иконки не работал. Работаем через X11/XWayland; HIVE_OZONE_PLATFORM=wayland вернёт нативный режим.
if (IS_LINUX) app.commandLine.appendSwitch('ozone-platform', process.env.HIVE_OZONE_PLATFORM || 'x11');

if (!app.requestSingleInstanceLock()) {
  app.quit();
}

const P = paths();
let prefs = config.loadPrefs(P);
let cfg = config.loadConfig(P);
const state = new WidgetState();

// ---------- устойчивость ----------
// Необработанная ошибка в main не должна ни показывать модальный диалог Electron (окна «замирают» до его закрытия),
// ни валить приложение: пишем в crash.log и работаем дальше.
function logCrash(kind, err) {
  try {
    fs.mkdirSync(P.widget, { recursive: true });
    const line = `${new Date().toISOString()} ${kind}: ${err && err.stack ? err.stack : String(err)}\n`;
    fs.appendFileSync(path.join(P.widget, 'crash.log'), line.slice(0, 4000));
  } catch {}
}
process.on('uncaughtException', (e) => logCrash('uncaughtException', e));
process.on('unhandledRejection', (e) => logCrash('unhandledRejection', e));

// Если страница окна зависла или упала — перезагружаем её, а не оставляем мёртвое окно до перезапуска Hive.
function watchRenderer(w, role) {
  let timer = null;
  const reload = (why) => {
    if (!w || w.isDestroyed()) return;
    logCrash('renderer-recover', `${role}: ${why}`);
    try { w.webContents.reload(); } catch {}
    w.webContents.once('did-finish-load', () => {
      lastPushed = ''; pushState();
      if (role === 'panel' && expanded) positionPanel(true, false);
      else if (role === 'orb' && expanded) send('mode', { expanded: true });
    });
  };
  w.webContents.on('render-process-gone', (_e, d) => { if (d && d.reason !== 'clean-exit') reload(`gone: ${d.reason}`); });
  w.on('unresponsive', () => { if (!timer) timer = setTimeout(() => { timer = null; reload('unresponsive'); }, 8000); });
  w.on('responsive', () => { if (timer) { clearTimeout(timer); timer = null; } });
}

// Монитор «залипания» главного цикла: максимальная задержка таймера идёт в diag.json.
const lag = { maxMs: 0, last: Date.now() };
setInterval(() => {
  const now = Date.now();
  const late = now - lag.last - 1000;
  lag.last = now;
  if (late > lag.maxMs) lag.maxMs = late;
  if (late > 2000) logCrash('event-loop-lag', `${late} ms`);
}, 1000).unref();
let server = null;
let win = null;              // окно иконки (всегда на месте)
let pwin = null;             // окно панели (AC-13): рядом с иконкой, показывается при раскрытии
let panelBounds = null;      // текущие границы панели, пока она открыта
let terminals = [];
let claudeFound = null;        // null — ещё не проверяли, true/false — есть ли команда claude
let claudeWatch = null;        // таймер ожидания установки Claude Code
let hooksInfo = { status: 'none', error: null };
let codexInfo = { status: 'none', error: null };
let usageInfo = { status: 'none', error: null };   // statusLine для лимита плана подключён?
let usageData = null;                              // последний rate_limits от Claude Code
let serverError = null;

// Окно
let expanded = false;
let orbPos = null;           // {x, y} свёрнутой иконки
let hoverSince = 0;
let outsideSince = 0;
let hold = false;            // renderer просит не сворачиваться (текст в поле, меню, диалог)
let autoOpened = false;      // раскрыли сами из-за вопроса, мышь ещё не заходила
let mouseEntered = false;
let resizing = null;         // { edge, startCursor, startBounds, timer }
let drag = null;             // { startCursor, startPos, moved }
let modalOpen = false;

let updater = null;   // автообновление (updater.js), создаётся в whenReady
function savePrefs() { config.savePrefs(prefs, P); }
const orbWin = () => iconSize(prefs.iconSize).window;
const orbBounds = () => ({ x: orbPos.x, y: orbPos.y, width: orbWin(), height: orbWin() });

// ---------- позиция ----------

function defaultPos() {
  const wa = screen.getPrimaryDisplay().workArea;
  return { x: wa.x + wa.width - orbWin() - 24, y: wa.y + 24 };
}

function validPos(pos) {
  if (!pos || !Number.isFinite(pos.x) || !Number.isFinite(pos.y)) return false;
  const c = { x: pos.x + orbWin() / 2, y: pos.y + orbWin() / 2 };
  return screen.getAllDisplays().some((d) => {
    const b = d.workArea;
    return c.x >= b.x && c.x < b.x + b.width && c.y >= b.y && c.y < b.y + b.height;
  });
}

function clampToDisplay(pos) {
  const d = screen.getDisplayNearestPoint({ x: Math.round(pos.x + orbWin() / 2), y: Math.round(pos.y + orbWin() / 2) });
  const b = d.workArea;
  return {
    x: Math.round(Math.min(Math.max(pos.x, b.x), b.x + b.width - orbWin())),
    y: Math.round(Math.min(Math.max(pos.y, b.y), b.y + b.height - orbWin())),
  };
}

// ---------- окно ----------

function windowOptions(bounds, { focusable = !IS_WIN } = {}) {
  return {
    ...bounds,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    resizable: false, movable: false, minimizable: false, maximizable: false, fullscreenable: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    hasShadow: false,
    show: false,
    // macOS: NSPanel — не активирует приложение при клике, виден над полноэкранными окнами.
    type: IS_MAC ? 'panel' : undefined,
    // Windows: не берём фокус, пока пользователь не кликнул в поле ввода.
    // Windows: иконка не берёт фокус. Панель всегда focusable: переключение setFocusable(true/false) на прозрачном
    // окне Windows оставляло его в состоянии «наведение работает, клики нет». Без активации её показывает showInactive().
    focusable,
    icon: IS_LINUX ? path.join(__dirname, 'assets', 'icon.png') : undefined,
    acceptFirstMouse: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
      backgroundThrottling: false,
    },
  };
}

function setupWindow(w, role) {
  w.setAlwaysOnTop(true, 'screen-saver');
  w.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  w.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'), { hash: role });
  w.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  w.webContents.on('will-navigate', (e) => e.preventDefault());
  watchRenderer(w, role);
}

function createWindow() {
  orbPos = validPos(prefs.position) ? prefs.position : defaultPos();
  win = new BrowserWindow(windowOptions({ x: orbPos.x, y: orbPos.y, width: orbWin(), height: orbWin() }));
  setupWindow(win, 'orb');
  win.once('ready-to-show', () => { if (!iconHidden(prefs)) win.showInactive(); });
  win.on('closed', () => { win = null; });
  // Окно панели создаём сразу (скрытым): первое раскрытие без задержки на загрузку.
  pwin = new BrowserWindow(windowOptions({ x: orbPos.x, y: orbPos.y, width: 360, height: 480 }, { focusable: true }));
  setupWindow(pwin, 'panel');
  pwin.on('closed', () => { pwin = null; });
  // «По клику»: потеря фокуса панелью (клик вне неё) закрывает. Клик по иконке обрабатывает dragEnd.
  pwin.on('blur', () => setTimeout(() => {
    if (!expanded || prefs.openMode !== 'click' || prefs.pinned || hold || modalOpen || drag || resizing) return;
    if (pwin && pwin.isFocused()) return;
    if (zoneContains(screen.getCursorScreenPoint(), orbBounds(), orbDiameter(), null)) return;
    collapse();
  }, 120));
  // Windows: окна могут перекрыть другие topmost-окна — периодически возвращаем наверх.
  if (IS_WIN) setInterval(() => { if (drag || resizing) return; for (const w of [win, pwin]) if (w && !w.isDestroyed() && w.isVisible()) w.setAlwaysOnTop(true, 'screen-saver'); }, 5000).unref();
}

function send(channel, payload) {
  for (const w of [win, pwin]) if (w && !w.isDestroyed()) w.webContents.send(channel, payload);
}

const orbDiameter = () => iconSize(prefs.iconSize).orb;

// Точка привязки панели: иконка, а если она скрыта — значок в трее (DEV-24).
function anchor() {
  if (iconHidden(prefs) && tray) {
    const b = tray.getBounds();
    if (b && b.width > 0 && b.height > 0) return { bounds: b, diameter: Math.max(b.width, b.height) };
  }
  return { bounds: orbBounds(), diameter: orbDiameter() };
}

// Границы панели рядом с иконкой (AC-13): сторона — к центру экрана, зазор 8 px, внутри workArea.
function computePanel() {
  const a = anchor();
  const ob = a.bounds;
  const d = screen.getDisplayNearestPoint({ x: Math.round(ob.x + ob.width / 2), y: Math.round(ob.y + ob.height / 2) });
  const size = clampPanelSize(prefs.panelCustom, d.workArea) || panelSize(prefs.panelSize);
  return computePanelBounds(ob, d.workArea, a.diameter, size);
}

// Подвинуть окно панели за иконкой (перетаскивание, смена размера). mode=true — сообщить renderer'у
// сторону и точку анимации; animate=false — без повторной анимации появления.
function positionPanel(mode = false, animate = false) {
  if (!pwin || !expanded) return;
  const r = computePanel();
  panelBounds = r.bounds;
  pwin.setBounds(r.bounds);
  if (mode) send('mode', { expanded: true, side: r.side, origin: r.origin, animate });
}

// Глобальное сочетание (DEV-23): открыть/закрыть панель; открытие берёт фокус и включает подсказки клавиш.
let hotkeyActive = '';
let openedByKey = false;
function registerHotkey(acc) {
  if (acc === hotkeyActive) return true;
  if (!acc) { if (hotkeyActive) globalShortcut.unregister(hotkeyActive); hotkeyActive = ''; return true; }
  let ok = false;
  try { ok = globalShortcut.register(acc, () => { if (expanded) collapse(); else expand('hotkey'); }); } catch { ok = false; }
  if (!ok) return false;   // прежнее остаётся зарегистрированным
  if (hotkeyActive) globalShortcut.unregister(hotkeyActive);
  hotkeyActive = acc;
  return true;
}

function expand(reason = 'hover') {
  if (claudeFound === false) refreshClaude();   // пользователь мог установить Claude Code, пока Hive работал
  if (!win || !pwin || expanded) return;
  expanded = true;
  openedByKey = reason === 'hotkey';
  autoOpened = reason === 'question' || openedByKey;
  mouseEntered = reason !== 'question' && !openedByKey;
  outsideSince = 0;
  const r = computePanel();
  panelBounds = r.bounds;
  pwin.setBounds(r.bounds);
  pwin.showInactive();
  // «По клику»: фокус на панель, чтобы клик вне её (blur) закрывал. Автораскрытие по вопросу фокус не крадёт.
  if (openedByKey && IS_MAC) app.focus({ steal: true });
  if ((prefs.openMode === 'click' && reason !== 'question') || openedByKey) {
    pwin.focus();
  }
  send('mode', { expanded: true, side: r.side, origin: r.origin, animate: true, kbd: openedByKey });
  state.setPanelOpen(true); // сбрасывает «готово» (SPEC §11.1)
}

function collapse() {
  if (!win || !expanded) return;
  expanded = false;
  autoOpened = false;
  hold = false;
  resizeEnd();
  hoverSince = 0;
  send('mode', { expanded: false });
  state.setPanelOpen(false);
  // Даём renderer'у проиграть анимацию закрытия, затем прячем окно панели.
  setTimeout(() => {
    if (!pwin || expanded) return;
    pwin.hide();
    panelBounds = null;
  }, 130);
  if (IS_MAC && pwin && pwin.isFocused()) {
    pwin.blur();
    // вернуть фокус прежнему приложению: прячем приложение целиком и сразу возвращаем значок без активации
    if (openedByKey) setTimeout(() => { app.hide(); setTimeout(() => { if (win && !win.isDestroyed() && !iconHidden(prefs)) win.showInactive(); }, 60); }, 20);
  }
  openedByKey = false;
}

function cursorInside() {
  const c = screen.getCursorScreenPoint();
  const a = anchor();
  return zoneContains(c, a.bounds, a.diameter, expanded ? panelBounds : null);
}

function pollMouse() {
  if (!win || win.isDestroyed()) return;
  const now = Date.now();
  if (prefs.hideUntil > 0 && now >= prefs.hideUntil) { prefs.hideUntil = 0; savePrefs(); applyIconVisibility(); pushState(); }
  if (drag) return;
  const inside = cursorInside();
  if (prefs.openMode === 'click') {
    // Наведение ничего не открывает и не закрывает; закрытие — клик по иконке, Esc, blur.
    hoverSince = 0; outsideSince = 0;
    if (expanded && inside) { mouseEntered = true; autoOpened = false; }
    return;
  }
  if (!expanded) {
    if (prefs.dnd) { hoverSince = 0; return; }   // «Не беспокоить»: наведение не открывает (клик — открывает)
    if (inside) {
      if (!hoverSince) { hoverSince = now; if (prefs.expandDelayMs === 0) { hoverSince = 0; expand('hover'); return; } }
      else if (now - hoverSince >= prefs.expandDelayMs) { hoverSince = 0; expand('hover'); }
    } else hoverSince = 0;
    return;
  }
  if (inside) { outsideSince = 0; mouseEntered = true; autoOpened = false; return; }
  if (prefs.pinned || hold || modalOpen || resizing) { outsideSince = 0; return; }
  if (autoOpened && !mouseEntered) return; // раскрылись сами — ждём, пока пользователь посмотрит
  if (!outsideSince) outsideSince = now;
  else if (now - outsideSince >= prefs.collapseDelayMs) { outsideSince = 0; collapse(); }
}

// Изменение размера панели мышью (края и углы рисует renderer). Курсор ведёт main — как при перетаскивании
// иконки: прозрачное окно без рамки нативно не растягивается на Windows.
const RESIZE_EDGES = ['n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw'];
function resizeStart(edge) {
  if (!pwin || !expanded || !panelBounds || !RESIZE_EDGES.includes(edge)) return false;
  resizeEnd();
  const startBounds = { ...panelBounds };
  const d = screen.getDisplayNearestPoint({ x: startBounds.x + 1, y: startBounds.y + 1 });
  resizing = { edge, startCursor: screen.getCursorScreenPoint(), startBounds, workArea: d.workArea, timer: null };
  resizing.startedAt = Date.now();
  resizing.timer = setInterval(() => {
    if (!resizing || !pwin) return;
    if (Date.now() - resizing.startedAt > 60000) { resizeEnd(); return; }
    const c = screen.getCursorScreenPoint();
    const b = resizeBounds(resizing.startBounds, resizing.edge, c.x - resizing.startCursor.x, c.y - resizing.startCursor.y, resizing.workArea);
    panelBounds = b;
    pwin.setBounds(b);
  }, 16);
  return true;
}

function resizeEnd() {
  if (!resizing) return false;
  clearInterval(resizing.timer);
  resizing = null;
  if (panelBounds) {
    prefs.panelCustom = { width: panelBounds.width, height: panelBounds.height };
    savePrefs();
    pushState();
  }
  outsideSince = 0;
  return true;
}

// Перетаскивание иконки (в том числе при открытой панели — она едет следом): renderer сообщает
// mousedown/up, позицию ведёт main по курсору (одинаково на macOS и Windows, не мешает hover/click).
function dragStart() {
  if (!win) return;
  // Потерянный mouseup (смена окна, перехват topmost на Windows) оставлял прежний drag и его таймер живыми.
  if (drag) { clearInterval(drag.timer); drag = null; }
  drag = { startedAt: Date.now(), startCursor: screen.getCursorScreenPoint(), startPos: { ...orbPos }, moved: false, timer: null };
  drag.timer = setInterval(() => {
    if (!drag || !win) return;
    // Предохранитель: mouseup так и не пришёл — сбрасываем перетаскивание, иначе hover и клики «замирают».
    if (!drag.moved && Date.now() - drag.startedAt > 3000) { clearInterval(drag.timer); drag = null; return; }
    if (drag.moved && Date.now() - drag.startedAt > 60000) { clearInterval(drag.timer); drag = null; return; }
    const c = screen.getCursorScreenPoint();
    const dx = c.x - drag.startCursor.x; const dy = c.y - drag.startCursor.y;
    if (!drag.moved && Math.hypot(dx, dy) < 4) return;
    drag.moved = true;
    orbPos = { x: drag.startPos.x + dx, y: drag.startPos.y + dy };
    win.setBounds(orbBounds());
    positionPanel();
  }, 16);
}

function dragEnd() {
  if (!drag) return { moved: false };
  clearInterval(drag.timer);
  const moved = drag.moved;
  drag = null;
  if (moved) {
    orbPos = clampToDisplay(orbPos);
    win.setBounds(orbBounds());
    positionPanel(true, false);
    prefs.position = orbPos;
    savePrefs();
    hoverSince = Date.now() + 400; // не раскрываться сразу после броска
    outsideSince = 0;
  } else if (expanded) {
    collapse();                    // клик по иконке: открыть/закрыть
  } else {
    expand('click');
  }
  return { moved };
}

function resetPosition() {
  prefs.position = null;
  savePrefs();
  orbPos = defaultPos();
  win.setBounds(orbBounds());
  positionPanel(true, false);
}

// Системный сигнал (звук при вопросе, кнопка «Проверить»). Своего файла не добавляем.
function playSound() {
  if (IS_MAC) {
    try { require('child_process').spawn('/usr/bin/afplay', ['/System/Library/Sounds/Glass.aiff'], { stdio: 'ignore', detached: true }).unref(); return; } catch {}
  }
  shell.beep();
}

// ---------- трей (DEV-24) ----------

let tray = null;
let trayState = null;

function mainT() {
  const lang = cwI18n.resolveLang(prefs.language, [app.getLocale(), ...(app.getPreferredSystemLanguages ? app.getPreferredSystemLanguages() : [])]);
  return cwI18n.create(I18N, lang).t;
}

function trayImage(st) {
  const img = nativeImage.createFromPath(trayMod.trayImagePath(st));
  if (IS_MAC) img.setTemplateImage(true);
  return img;
}

function refreshTray() {
  if (!tray) return;
  const st = overallState(state.snapshot()).state;
  if (st === trayState) return;
  trayState = st;
  tray.setImage(trayImage(st));
  if (IS_LINUX) tray.setContextMenu(trayMenu());
}

function applyIconVisibility() {
  if (!win || win.isDestroyed()) return;
  if (iconHidden(prefs)) {
    if (expanded) collapse();
    win.hide();
  } else if (!win.isVisible()) win.showInactive();
}

function setHide(kind) {
  prefs.hideUntil = kind === '1h' ? Date.now() + 3600 * 1000 : kind === 'tomorrow' ? untilTomorrow() : kind === 'forever' ? -1 : 0;
  savePrefs();
  applyIconVisibility();
  pushState();
}

function openPanelFromMenu() {
  if (!expanded) expand('click');
}

function trayMenu() {
  return Menu.buildFromTemplate(trayMod.buildMenuTemplate({
    t: mainT(),
    prefs,
    done: state.snapshot().sessions.filter((s) => s.state === 'done').map((s) => ({ sessionId: s.sessionId, name: s.name, prompt: s.lastPrompt })),
    on: {
      focus: (sid) => focusSession(sid).catch(() => {}),
      open: openPanelFromMenu,
      dnd: () => { prefs.dnd = !prefs.dnd; hoverSince = 0; savePrefs(); pushState(); },
      hide: setHide,
      show: () => setHide('none'),
      settings: () => { openPanelFromMenu(); send('goto-tab', 'settings'); },
      quit: () => app.quit(),
    },
  }));
}

function createTray() {
  try {
    tray = new Tray(trayImage('idle'));
  } catch (e) { tray = null; return; }
  trayState = 'idle';
  tray.setToolTip('Hive');
  tray.on('click', () => { if (expanded) collapse(); else expand('click'); });
  // Linux (SNI/AppIndicator) не шлёт right-click: меню задаётся через setContextMenu и обновляется при смене состояния.
  if (IS_LINUX) {
    tray.setContextMenu(trayMenu());
    setInterval(() => { if (tray) tray.setContextMenu(trayMenu()); }, 5000).unref();
  } else tray.on('right-click', () => tray.popUpContextMenu(trayMenu()));
  refreshTray();
}

// ---------- данные ----------

let pushTimer = null;
let lastPushed = '';
function pushState() {
  if (pushTimer) return;
  pushTimer = setTimeout(() => {
    pushTimer = null;
    const st = buildState();
    // Хуки шлют много событий, не меняющих видимое состояние: одинаковый снимок окнам не отправляем.
    const key = JSON.stringify(st);
    if (key === lastPushed) return;
    lastPushed = key;
    send('state', st);
  }, 60);
}

// fs.existsSync на отключённом сетевом диске Windows блокирует главный поток на секунды, а buildState
// вызывается на каждое событие: результат кешируем, обновляем асинхронно.
const dirExists = new Map();   // path -> { ok, at, busy }
function dirOk(d) {
  const e = dirExists.get(d);
  const now = Date.now();
  if (!e) {
    dirExists.set(d, { ok: true, at: now, busy: true });
    fs.promises.access(d).then(() => true, () => false).then((ok) => { dirExists.set(d, { ok, at: Date.now(), busy: false }); pushState(); });
    return true;
  }
  if (!e.busy && now - e.at > 15000) {
    e.busy = true;
    fs.promises.access(d).then(() => true, () => false).then((ok) => { const changed = ok !== e.ok; dirExists.set(d, { ok, at: Date.now(), busy: false }); if (changed) pushState(); });
  }
  return e.ok;
}

function recentDirs(snapshot) {
  const out = [];
  const add = (d) => { if (d && !out.includes(d) && dirOk(d)) out.push(d); };
  add(prefs.lastDir);
  for (const s of snapshot.sessions) add(s.cwd);
  for (const d of prefs.recentDirs) add(d);
  return out.slice(0, 5);
}

function buildState() {
  const snap = state.snapshot();
  return {
    ...snap,
    hooks: { ...hooksInfo, stats: state.stats },
    codex: codexInfo,
    usage: { status: usageInfo.status, error: usageInfo.error, data: usageInst.liveUsage(usageData) },
    serverError,
    prefs: {
      answerPermissions: prefs.answerPermissions,
      permissionTimeoutSec: prefs.permissionTimeoutSec,
      expandOnQuestion: prefs.expandOnQuestion,
      defaultTerminal: prefs.defaultTerminal && terminals.some((t) => t.id === prefs.defaultTerminal)
        ? prefs.defaultTerminal : (terminals[0] && terminals[0].id) || null,
      openAtLogin: prefs.openAtLogin,
      language: prefs.language || 'system',
      pinned: prefs.pinned,
      collapseDelayMs: prefs.collapseDelayMs,
      expandDelayMs: prefs.expandDelayMs,
      iconSize: prefs.iconSize,
      panelSize: prefs.panelSize,
      panelCustom: prefs.panelCustom,
      openMode: prefs.openMode,
      dnd: prefs.dnd,
      notifyDone: prefs.notifyDone,
      soundOnQuestion: prefs.soundOnQuestion,
      soundDone: prefs.soundDone,
      hotkey: prefs.hotkey,
      checkUpdates: prefs.checkUpdates,
      notifBlocked,
      welcomeSeen: prefs.welcomeSeen,
      usageHintDismissed: prefs.usageHintDismissed,
      hintsDismissed: prefs.hintsDismissed,
    },
    update: updater ? updater.snapshot() : { mode: 'off', status: 'idle', version: null },
    linux: IS_LINUX ? platform.envHints() : null,
    systemLocale: app.getLocale(),
    systemLocales: app.getPreferredSystemLanguages ? app.getPreferredSystemLanguages() : [],
    terminals,
    claude: { installed: claudeFound },
    recentDirs: recentDirs(snap),
    home: require('os').homedir(),
    platform: process.platform,
    version: app.getVersion(),
    links: { usdtTrc20: links.donate.usdtTrc20 },
    now: Date.now(),
  };
}

let tablePending = false;
async function refreshHostLabels() {
  const missing = state.files.filter((f) => !state.hostLabels.has(f.pid) && f.entrypoint !== 'claude-desktop');
  if (!missing.length || tablePending) return;
  tablePending = true;
  try {
    const table = await platform.processTable();
    for (const f of missing) {
      const h = await platform.hostApp(f.pid, table).catch(() => null);
      state.setHostLabel(f.pid, h ? { label: h.label, kind: h.kind } : { label: null, kind: 'terminal' });
    }
  } finally { tablePending = false; }
}

let pollingSessions = false;
async function pollSessions() {
  if (pollingSessions) return;   // предыдущий опрос ещё идёт (медленный диск) — не копим очередь
  pollingSessions = true;
  try { state.setFiles(await readSessionsAsync(P.sessions)); } catch {} finally { pollingSessions = false; }
  refreshHostLabels().catch(() => {});
}

// Диагностика для отчёта об ошибках: ~/.claude/widget/diag.json (без токена).
function writeDiag() {
  try {
    const { writeJson } = require('./fsutil');
    writeJson(path.join(P.widget, 'diag.json'), {
      at: new Date().toISOString(), version: app.getVersion(), platform: process.platform, port: cfg.port,
      serverError, hooks: hooksInfo, stats: state.stats, lag: { maxMs: lag.maxMs }, claudeDir: P.claude,
      sessionFiles: state.files, hookSessions: [...state.hook].map(([id, h]) => ({ id: id.slice(0, 8), busy: h.busy, ended: h.ended, ageSec: Math.round((Date.now() - h.lastEventAt) / 1000) })),
    });
  } catch {}
}

function refreshHooksStatus() {
  const prev = JSON.stringify([hooksInfo, usageInfo, codexInfo]);
  hooksInfo = hooks.status(P);
  codexInfo = codexProvider.hooks.status(P);
  usageInfo = usageInst.status(P);
  try {
    const st = JSON.parse(fs.readFileSync(P.installState, 'utf8'));
    hooksInfo.backup = st.backup || null;
  } catch { hooksInfo.backup = null; }
  if (prev !== JSON.stringify([hooksInfo, usageInfo, codexInfo])) pushState();
}

async function startServer() {
  server = new HookServer({
    token: cfg.token,
    port: cfg.port,
    getTimeoutMs: () => prefs.permissionTimeoutSec * 1000,
    isAnswering: () => prefs.answerPermissions,
    debug: process.env.CLAUDE_WIDGET_DEBUG === '1',
  });
  server.on('debug', (cmd, reply) => debugCommand(cmd).then(reply, (e) => reply({ error: e.message })));
  try {
    const port = await server.listen();
    if (port !== cfg.port) { cfg.port = port; config.saveConfig(cfg, P); }
    config.writeCurlrcs(port, cfg.token, P);
    serverError = null;
  } catch (e) {
    serverError = `HTTP server failed to start: ${e.message}`;
  }
  server.on('event', (ev) => state.handleEvent(providers.normalizeEvent(ev)));
  server.on('usage', (payload) => {
    const u = usageInst.parseUsage(payload);
    if (u) { usageData = u; pushState(); }
  });
  server.on('permission', (p) => {
    state.addPermission({ ...p, payload: providers.normalizeEvent(p.payload) });
    if (prefs.expandOnQuestion && !prefs.dnd) expand('question');
  });
  server.on('permission-end', ({ id }) => state.removeQuestion(id));
}

// «Claude закончил» (DEV-29): системное уведомление, клик выводит окно сессии вперёд.
let notifBlocked = false;         // macOS не разрешает уведомления (неподписанная сборка)
let lastDoneNotification = null;   // для отладки
// Ответ Claude: хук Stop мог не прислать текст — читаем хвост транскрипта (асинхронно, у файла может быть задержка записи).
state.on('reply-needed', async ({ sessionId, transcriptPath }) => {
  for (const delay of [0, 600, 1800]) {
    if (delay) await new Promise((r) => setTimeout(r, delay));
    const text = await readLastReply(transcriptPath, P.claude);
    if (text) { state.setReply(sessionId, text); return; }
  }
});

state.on('finished', (ev) => {
  const ok = notify.shouldNotifyDone({ panelOpen: expanded, dnd: prefs.dnd, notifyDone: prefs.notifyDone, durationMs: ev.durationMs });
  lastDoneNotification = { ok, ...ev };
  // запасной путь, независимый от баннера: звук (по своей настройке), значок «готово», пункты меню трея
  if (prefs.soundDone && notify.shouldNotifyDone({ panelOpen: expanded, dnd: prefs.dnd, notifyDone: true, durationMs: ev.durationMs })) playSound();
  if (!ok) return;
  if (!Notification.isSupported()) { notifBlocked = true; return; }
  const { title, body } = notify.doneContent({ t: mainT(), cwd: ev.cwd, prompt: ev.prompt, durationMs: ev.durationMs });
  const n = new Notification({ title, body, icon: nativeImage.createFromPath(notify.ICON), silent: true });
  n.on('click', () => focusSession(ev.sessionId).catch(() => {}));
  n.on('show', () => { lastDoneNotification.shown = true; });
  n.on('failed', (_e, err) => {
    lastDoneNotification.failed = String(err);
    if (!notifBlocked) { console.warn('[notify] системное уведомление не показано:', String(err)); notifBlocked = true; pushState(); }   // один раз за запуск, пользователю — без ошибок
  });
  n.show();
});

let lastQuestionIds = new Set();
state.on('change', () => {
  pushState();
  refreshTray();
  // Раскрыться при новом вопросе (в т.ч. AskUserQuestion / Notification).
  const ids = new Set(state.questions.keys());
  const fresh = [...ids].some((id) => !lastQuestionIds.has(id));
  lastQuestionIds = ids;
  if (fresh && prefs.soundOnQuestion && !prefs.dnd && !expanded) playSound();   // до раскрытия: «панель уже открыта» — звука нет
  if (fresh && prefs.expandOnQuestion && !prefs.dnd) expand('question');
  if (ids.size === 0 && expanded && autoOpened && !mouseEntered && !prefs.pinned) collapse();
});

// ---------- IPC ----------

let senderWin = null;   // окно, приславшее текущий IPC-вызов (синхронно используется в обработчике)
function handle(channel, fn) {
  ipcMain.handle(channel, async (e, ...args) => {
    const ok = (win && e.sender === win.webContents) || (pwin && e.sender === pwin.webContents);
    if (!ok) throw new Error('forbidden');
    senderWin = BrowserWindow.fromWebContents(e.sender);
    return fn(...args);
  });
}

function teamOpts(o) {
  const scope = o && o.scope === 'user' ? 'user' : 'project';
  return { scope, dir: o && typeof o.dir === 'string' ? o.dir : undefined };
}

function registerIpc() {
  handle('get-state', () => buildState());
  handle('expand', () => expand('click'));
  handle('toggle', () => (expanded ? collapse() : expand('click')));
  handle('collapse', () => collapse());
  handle('drag-start', () => dragStart());
  handle('drag-end', () => dragEnd());
  handle('resize-start', (edge) => resizeStart(edge));
  handle('resize-end', () => resizeEnd());
  handle('set-hold', (v) => { hold = !!v; });
  handle('want-focus', () => {
    const w = senderWin || pwin;
    if (!w) return;
    w.focus();
  });

  handle('respond', (id, action, opt) => {
    if (!server) return false;
    if (action === 'allow' && Number.isInteger(opt)) {
      // DEV-22: выбранный вариант — только из того, что предложил Claude Code
      const q = state.questions.get(id);
      const o = q && Array.isArray(q.options) ? q.options[opt] : null;
      const entry = o ? server.suggestionAt(id, o.index) : undefined;
      if (!entry) return false;
      return server.resolve(id, 'allow', null, 'user', [entry]);
    }
    if (action === 'allow') return server.resolve(id, 'allow');
    if (action === 'deny') return server.resolve(id, 'deny', 'The user denied this request in Hive.');
    if (action === 'terminal') {
      const q = state.questions.get(id);
      if (q && q.kind === 'permission') server.resolve(id, 'passthrough');
      else if (q) state.removeQuestion(id);
      if (q && q.sessionId) focusSession(q.sessionId).catch(() => {});
      return true;
    }
    return false;
  });
  handle('focus-session', (sessionId) => focusSession(sessionId));

  handle('hooks-install', () => {
    try { hooks.install(P); } catch (e) { hooksInfo = { status: 'error', error: e.message }; pushState(); throw e; }
    refreshHooksStatus();
    return hooksInfo;
  });
  handle('hooks-uninstall', () => {
    try { hooks.uninstall(P); } catch (e) { hooksInfo = { status: 'error', error: e.message }; pushState(); throw e; }
    refreshHooksStatus();
    return hooksInfo;
  });

  handle('codex-install', () => {
    try { codexProvider.hooks.install(P); } catch (e) { codexInfo = { status: 'error', error: e.message }; pushState(); throw e; }
    refreshHooksStatus();
    return codexInfo;
  });
  handle('codex-uninstall', () => {
    try { codexProvider.hooks.uninstall(P); } catch (e) { codexInfo = { status: 'error', error: e.message }; pushState(); throw e; }
    refreshHooksStatus();
    return codexInfo;
  });

  handle('usage-install', () => {
    try { usageInst.install(P); } catch (e) { usageInfo = { status: 'error', error: e.message }; pushState(); throw e; }
    refreshHooksStatus();
    return usageInfo;
  });
  handle('usage-uninstall', () => {
    try { usageInst.uninstall(P); } catch (e) { usageInfo = { status: 'error', error: e.message }; pushState(); throw e; }
    usageData = null;
    refreshHooksStatus();
    return usageInfo;
  });

  handle('set-pref', (key, value) => {
    switch (key) {
      case 'answerPermissions':
        prefs.answerPermissions = !!value;
        if (!value && server) server.releaseAll('disabled');
        break;
      case 'permissionTimeoutSec': prefs.permissionTimeoutSec = config.clampTimeout(value); break;
      case 'expandOnQuestion': prefs.expandOnQuestion = !!value; break;
      case 'language':
        if (!['system', 'en', 'ru', 'es', 'zh-CN', 'ja'].includes(value)) return false;
        prefs.language = value;
        break;
      case 'pinned': prefs.pinned = !!value; outsideSince = 0; break;
      case 'dnd': prefs.dnd = !!value; hoverSince = 0; break;
      case 'notifyDone': prefs.notifyDone = !!value; break;
      case 'checkUpdates': prefs.checkUpdates = !!value; if (prefs.checkUpdates && updater) updater.check(); break;
      case 'soundDone': prefs.soundDone = !!value; break;
      case 'soundOnQuestion': prefs.soundOnQuestion = !!value; break;
      case 'welcomeSeen': prefs.welcomeSeen = !!value; break;
      case 'usageHintDismissed': prefs.usageHintDismissed = !!value; break;
      case 'dismissHint':
        if (!config.LINUX_HINTS.includes(value)) return false;
        if (!prefs.hintsDismissed.includes(value)) prefs.hintsDismissed = [...prefs.hintsDismissed, value];
        break;
      case 'openMode':
        if (!config.OPEN_MODES.includes(value)) return false;
        prefs.openMode = value; hoverSince = 0; outsideSince = 0;
        break;
      case 'collapseDelayMs':
        if (!config.COLLAPSE_DELAYS.includes(value)) return false;
        prefs.collapseDelayMs = value;
        break;
      case 'expandDelayMs':
        if (!config.EXPAND_DELAYS.includes(value)) return false;
        prefs.expandDelayMs = value;
        break;
      case 'iconSize': {
        if (!config.ICON_SIZES.includes(value)) return false;
        const before = orbWin();
        prefs.iconSize = value;
        orbPos = clampToDisplay(resizeKeepingCenter(orbPos, before, orbWin()));
        if (prefs.position) prefs.position = orbPos;
        win.setBounds(orbBounds());
        positionPanel(true, false);
        break;
      }
      case 'panelSize':
        if (!config.PANEL_SIZES.includes(value)) return false;
        prefs.panelSize = value;
        prefs.panelCustom = null;   // выбран готовый размер — свой сбрасывается
        positionPanel(true, false);
        break;
      case 'defaultTerminal': if (terminals.some((t) => t.id === value)) prefs.defaultTerminal = value; break;
      case 'openAtLogin':
        prefs.openAtLogin = !!value;
        try { if (IS_LINUX) platform.setAutostart(prefs.openAtLogin); else app.setLoginItemSettings({ openAtLogin: prefs.openAtLogin }); } catch {}
        break;
      default: return false;
    }
    savePrefs();
    pushState();
    return true;
  });

  // Команда агентов (team.js): чтение/проверка/запись файлов Claude Code в выбранной папке или в ~/.claude.
  handle('team-presets', (lang) => teamPresets(lang));
  handle('team-load', (opts) => team.load(teamOpts(opts)));
  handle('team-plan', (cfg, opts) => {
    const r = team.plan(cfg, teamOpts(opts));
    return r.ok ? { ok: true, write: r.write.map((x) => ({ kind: x.kind, name: x.name })), skip: r.skip.map((x) => ({ kind: x.kind, name: x.name })), remove: r.remove.map((x) => ({ kind: x.kind, name: x.name })) } : r;
  });
  handle('team-apply', (cfg, opts) => {
    const r = team.apply(cfg, teamOpts(opts));
    if (!r.ok) return r;
    return { ok: true, written: r.written.length, removed: r.removed.length, skipped: r.skipped.map((x) => ({ kind: x.kind, name: x.name })), instructions: r.instructions, instructionsFile: r.instructionsFile };
  });

  handle('pick-folder', async () => {
    modalOpen = true;
    try {
      const r = await dialog.showOpenDialog({ properties: ['openDirectory', 'createDirectory'] });
      if (r.canceled || !r.filePaths[0]) return null;
      const dir = r.filePaths[0];
      prefs.recentDirs = [dir, ...prefs.recentDirs.filter((d) => d !== dir)].slice(0, 10);
      prefs.lastDir = dir;
      savePrefs();
      pushState();
      return dir;
    } finally { modalOpen = false; }
  });

  handle('launch', async ({ terminal, cwd, prompt }) => {
    if (typeof cwd !== 'string' || !path.isAbsolute(cwd)) throw new Error('[folder] choose a folder');
    const t = terminals.find((x) => x.id === terminal) ? terminal : (prefs.defaultTerminal || (terminals[0] && terminals[0].id));
    if (!t) throw new Error('[noTerminal] no supported terminal found');
    if (!fs.existsSync(cwd)) throw new Error('[folder] folder does not exist');
    const res = await platform.launchTerminal(t, cwd, String(prompt || '').slice(0, 8000));
    // Windows: новое консольное окно забирает фокус — возвращаем панели возможность принимать ввод и держим её сверху.
    if (IS_WIN && pwin && !pwin.isDestroyed() && expanded) { pwin.setAlwaysOnTop(true, 'screen-saver'); pwin.moveTop(); }
    prefs.lastDir = cwd;
    prefs.defaultTerminal = t;
    prefs.recentDirs = [cwd, ...prefs.recentDirs.filter((d) => d !== cwd)].slice(0, 10);
    savePrefs();
    pushState();
    if (res && res.claudePath === null) { setClaudeFound(false); return { ok: true, warning: 'claudeNotFound' }; }
    setClaudeFound(true);
    return { ok: true };
  });

  handle('check-claude', () => refreshClaude());

  // «Установить Claude Code»: терминал показывает официальную команду и ждёт Enter, сам Hive ничего не ставит.
  handle('install-claude', async ({ terminal } = {}) => {
    const t = terminals.find((x) => x.id === terminal) ? terminal : (prefs.defaultTerminal || (terminals[0] && terminals[0].id));
    if (!t) throw new Error('[noTerminal] no supported terminal found');
    const inst = installer.installCommand(installer.shellFor(process.platform, t));
    await platform.launchTerminal(t, require('os').homedir(), '', { install: inst });
    watchClaude();
    return { ok: true };
  });

  handle('reset-position', () => resetPosition());
  handle('open-path', (p) => { if (typeof p === 'string' && path.isAbsolute(p)) shell.openPath(p); });
  handle('open-notif-settings', () => IS_LINUX ? null : shell.openExternal(IS_MAC ? 'x-apple.systempreferences:com.apple.Notifications-Settings.extension' : 'ms-settings:notifications'));
  handle('set-hotkey', (acc) => {
    acc = typeof acc === 'string' ? acc.slice(0, 60) : '';
    if (!registerHotkey(acc)) return { ok: false, error: 'taken', hotkey: prefs.hotkey };
    prefs.hotkey = acc; savePrefs(); pushState();
    return { ok: true, hotkey: acc };
  });
  handle('open-link', (key) => {   // только известные ключи, произвольные адреса не открываем
    const url = key === 'sponsors' ? links.donate.sponsors : ['repo', 'license', 'claudeDocs'].includes(key) ? links[key] : null;
    if (url && /^https:\/\//.test(url)) return shell.openExternal(url);
  });
  handle('update-check', () => updater ? updater.check(true) : 'off');
  handle('update-install', () => updater ? updater.install() : false);
  handle('update-download', () => {   // страницу релиза строит updater из проверенной версии, адрес из renderer не берётся
    const url = updater && updater.downloadUrl();
    if (url && /^https:\/\//.test(url)) return shell.openExternal(url);
  });
  handle('update-dismiss', () => { if (updater) updater.dismiss(); });
  handle('copy-usdt', () => { clipboard.writeText(links.donate.usdtTrc20); return true; });   // адрес берётся из констант, не из renderer
  handle('play-sound', () => playSound());   // «Проверить» играет всегда
  handle('quit', () => app.quit());
}

function setClaudeFound(v) {
  if (claudeFound === v) return;
  claudeFound = v;
  pushState();
}

async function refreshClaude() {
  const p = await Promise.resolve(platform.findClaude()).catch(() => null);
  setClaudeFound(!!p);
  return { installed: !!p };
}

// После запуска установщика раз в несколько секунд проверяем, появился ли claude (до 10 минут).
function watchClaude() {
  if (claudeWatch) clearInterval(claudeWatch);
  const until = Date.now() + 10 * 60 * 1000;
  claudeWatch = setInterval(async () => {
    const r = await refreshClaude();
    if (r.installed || Date.now() > until) { clearInterval(claudeWatch); claudeWatch = null; }
  }, 4000);
  claudeWatch.unref();
}

async function focusSession(sessionId) {
  const f = state.files.find((s) => s.sessionId === sessionId);
  if (!f) throw new Error('[session] session has no pid');
  return platform.activateSession(f.pid);
}

// Отладка (CLAUDE_WIDGET_DEBUG=1): управление окном и снимок без доступа к экрану.
async function debugCommand(cmd) {
  if (cmd.action === 'expand') { expand(cmd.reason || 'click'); if (cmd.pin) hold = true; }
  if (cmd.action === 'collapse') collapse();
  if (cmd.action === 'notify-test') { state.emit('finished', { sessionId: 'x', cwd: '/Users/me/Projects/hive', prompt: 'Добавь тесты для парсера', durationMs: 252000 }); return { sent: true }; }
  if (cmd.action === 'hotkey-fire') { if (expanded) collapse(); else expand('hotkey'); return { registered: hotkeyActive, isReg: hotkeyActive ? globalShortcut.isRegistered(hotkeyActive) : false }; }
  if (cmd.action === 'last-done') return { last: lastDoneNotification };
  if (cmd.action === 'hide') setHide(cmd.kind);
  if (cmd.action === 'tray-click') { if (expanded) collapse(); else expand('click'); }
  if (cmd.action === 'cursor') return { computed: computePanel(), anchor: anchor(), wa: screen.getDisplayNearestPoint({ x: 958, y: 12 }).workArea, cursor: screen.getCursorScreenPoint(), orb: orbBounds(), expandDelayMs: prefs.expandDelayMs, hoverSince, drag: !!drag };
  const target = cmd.target === 'panel' && pwin ? pwin : win;
  if (cmd.action === 'js') return { result: await target.webContents.executeJavaScript(String(cmd.code)) };
  if (cmd.action === 'drag') { // имитация перетаскивания иконки: {x, y} — новый левый верхний угол окна иконки
    orbPos = { x: cmd.x, y: cmd.y }; win.setBounds(orbBounds()); positionPanel(); return { orb: orbBounds(), panel: panelBounds };
  }
  if (cmd.action === 'shot') {
    await new Promise((r) => setTimeout(r, cmd.delay || 400));
    const img = await target.webContents.capturePage();
    fs.writeFileSync(cmd.file, img.toPNG());
  }
  return { tray: trayState, trayBounds: tray ? tray.getBounds() : null, hideUntil: prefs.hideUntil, dnd: prefs.dnd, bounds: win.getBounds(), panel: pwin && pwin.isVisible() ? pwin.getBounds() : null, expanded, focused: win.isFocused(), panelFocused: !!pwin && pwin.isFocused(), visible: win.isVisible(), alwaysOnTop: win.isAlwaysOnTop() };
}

// ---------- жизненный цикл ----------

// Переименование продукта не должно сдвигать userData: фиксируем прежнюю папку (внутренний путь, как и ~/.claude/widget).
app.setPath('userData', path.join(app.getPath('appData'), 'Claude Widget'));

app.whenReady().then(async () => {
  if (IS_WIN) app.setAppUserModelId('io.github.agenthive.hive');   // нужен для уведомлений Windows
  if (IS_MAC && app.dock) app.dock.hide();
  terminals = await platform.detectTerminals().catch(() => []);
  refreshClaude();
  try { prefs.openAtLogin = IS_LINUX ? platform.getAutostart() : app.getLoginItemSettings().openAtLogin; } catch {}
  registerIpc();
  await startServer();
  refreshHooksStatus();
  pollSessions();
  createWindow();
  createTray();
  registerHotkey(prefs.hotkey);
  updater = new updaterMod.Updater({
    mode: updaterMod.updateMode({ platform: process.platform, isPackaged: app.isPackaged }),
    currentVersion: app.getVersion(),
    isEnabled: () => prefs.checkUpdates,
    onChange: pushState,
    fetch: (url, opts) => net.fetch(url, opts),
    autoUpdater: () => require('electron-updater').autoUpdater,
  });
  updater.start();
  setInterval(pollMouse, POLL_MS);
  setInterval(pollSessions, SESSIONS_POLL_MS);
  setInterval(refreshHooksStatus, 5000);
  setInterval(writeDiag, 10000);
  setInterval(() => platform.detectTerminals().then((t) => {
    if (JSON.stringify(t) !== JSON.stringify(terminals)) { terminals = t; pushState(); }
  }).catch(() => {}), 60000);
  screen.on('display-removed', () => { if (!validPos(orbPos)) resetPosition(); });
});

app.on('second-instance', () => expand('click'));
app.on('window-all-closed', () => app.quit());
app.on('will-quit', () => globalShortcut.unregisterAll());
app.on('before-quit', () => {
  // Висящие запросы разрешений отдаём в терминал, чтобы Claude не ждал.
  if (server) server.releaseAll('quit');
});
