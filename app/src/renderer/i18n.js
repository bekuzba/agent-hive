'use strict';
// Локализация (SPEC §11.2). Словари — design/i18n/*.json (через npm run sync-design → window.I18N).
// Плоские ключи, подстановки {{name}}, множественное число через Intl.PluralRules:
// key_one / key_few / key_many / key_other → key_other → английская строка.
// Работает и в renderer (window.cwI18n), и в Node для тестов (module.exports).
(function (root) {
  const LANGS = ['en', 'ru', 'es', 'zh-CN', 'ja'];

  // Строки, которых нет в design/i18n (сейчас все перенесены дизайнером).
  const EXTRA = {
    // Подсказки Linux (D-21) — временные тексты разработчика; дизайнер переносит в design/i18n и переводит на es/zh-CN/ja.
    en: {
      'sd.reply': 'Claude\'s reply',
      'update.ready': 'Update {{version}} is available. Restart now?',
      'update.restart': 'Restart',
      'update.available': 'Version {{version}} is available',
      'update.download': 'Download',
      'update.later': 'Later',
      'set.checkUpdates': 'Check for updates',
      'set.checkUpdatesHint': 'Looks for a new version on GitHub and tells you about it',
      'set.checkUpdatesHintAuto': 'Downloads new versions in the background and installs them on restart',
      'linux.gotIt': 'Got it',
      'linux.wayland': 'Wayland: a global hotkey may not work, and Hive cannot raise another app\'s window. Shortcuts inside the panel still work.',
      'linux.tools': 'Install wmctrl or xdotool so "Open window" can raise a session\'s terminal (X11).',
      'linux.tray': 'GNOME hides tray icons without the AppIndicator extension. Hive works without the tray.',
      'linux.compositor': 'If the icon has a black square behind it, turn on compositing in your window manager (transparency needs it).',
      'linux.errWayland': 'Wayland does not let apps raise other windows — switch to the terminal yourself.',
      'linux.errTools': 'Install wmctrl or xdotool to open session windows.',
    },
    ru: {
      'sd.reply': 'Ответ Claude',
      'update.ready': 'Доступно обновление {{version}}, перезапустить?',
      'update.restart': 'Перезапустить',
      'update.available': 'Доступна версия {{version}}',
      'update.download': 'Скачать',
      'update.later': 'Позже',
      'set.checkUpdates': 'Проверять обновления',
      'set.checkUpdatesHint': 'Ищет новую версию на GitHub и сообщает о ней',
      'set.checkUpdatesHintAuto': 'Скачивает новые версии в фоне и ставит при перезапуске',
      'linux.gotIt': 'Понятно',
      'linux.wayland': 'Wayland: глобальная горячая клавиша может не сработать, а Hive не может поднять окно другого приложения. Клавиши внутри панели работают.',
      'linux.tools': 'Установите wmctrl или xdotool, чтобы «Открыть окно» поднимало терминал сессии (X11).',
      'linux.tray': 'GNOME скрывает значки в трее без расширения AppIndicator. Hive работает и без трея.',
      'linux.compositor': 'Если за иконкой чёрный квадрат, включите композитинг в оконном менеджере (для прозрачности он нужен).',
      'linux.errWayland': 'Wayland не позволяет приложениям поднимать чужие окна — переключитесь на терминал сами.',
      'linux.errTools': 'Установите wmctrl или xdotool, чтобы открывать окна сессий.',
    },
    es: {
      'sd.reply': 'Respuesta de Claude',
      'update.ready': 'Hay una actualización {{version}}. ¿Reiniciar ahora?',
      'update.restart': 'Reiniciar',
      'update.available': 'Versión {{version}} disponible',
      'update.download': 'Descargar',
      'update.later': 'Más tarde',
      'set.checkUpdates': 'Buscar actualizaciones',
      'set.checkUpdatesHint': 'Busca una versión nueva en GitHub y te avisa',
      'set.checkUpdatesHintAuto': 'Descarga las versiones nuevas en segundo plano y las instala al reiniciar',
      'linux.gotIt': 'Entendido',
      'linux.wayland': 'Wayland: el atajo global puede no funcionar y Hive no puede traer al frente la ventana de otra app. Los atajos dentro del panel sí funcionan.',
      'linux.tools': 'Instala wmctrl o xdotool para que «Abrir ventana» pueda traer al frente el terminal de la sesión (X11).',
      'linux.tray': 'GNOME oculta los iconos de la bandeja sin la extensión AppIndicator. Hive funciona sin la bandeja.',
      'linux.compositor': 'Si detrás del icono aparece un cuadrado negro, activa la composición en tu gestor de ventanas (la transparencia la necesita).',
      'linux.errWayland': 'Wayland no permite que las apps traigan al frente otras ventanas: cambia al terminal tú mismo.',
      'linux.errTools': 'Instala wmctrl o xdotool para abrir las ventanas de las sesiones.',
    },
    'zh-CN': {
      'sd.reply': 'Claude 的回复',
      'update.ready': '有可用更新 {{version}}，现在重启吗？',
      'update.restart': '重启',
      'update.available': '有新版本 {{version}}',
      'update.download': '下载',
      'update.later': '稍后',
      'set.checkUpdates': '检查更新',
      'set.checkUpdatesHint': '在 GitHub 上查找新版本并通知你',
      'set.checkUpdatesHintAuto': '在后台下载新版本，重启时安装',
      'linux.gotIt': '知道了',
      'linux.wayland': 'Wayland：全局快捷键可能无法使用，Hive 也无法把其他应用的窗口置前。面板内的快捷键仍然可用。',
      'linux.tools': '请安装 wmctrl 或 xdotool，这样“打开窗口”才能把会话的终端置前（X11）。',
      'linux.tray': '没有 AppIndicator 扩展时，GNOME 会隐藏托盘图标。没有托盘 Hive 也能正常使用。',
      'linux.compositor': '如果图标后面出现黑色方块，请在窗口管理器中开启合成（透明效果需要它）。',
      'linux.errWayland': 'Wayland 不允许应用把其他窗口置前，请自行切换到终端。',
      'linux.errTools': '请安装 wmctrl 或 xdotool 以打开会话窗口。',
    },
    ja: {
      'sd.reply': 'Claude の返信',
      'update.ready': 'アップデート {{version}} があります。再起動しますか？',
      'update.restart': '再起動',
      'update.available': 'バージョン {{version}} があります',
      'update.download': 'ダウンロード',
      'update.later': '後で',
      'set.checkUpdates': 'アップデートを確認',
      'set.checkUpdatesHint': 'GitHub で新しいバージョンを探して通知します',
      'set.checkUpdatesHintAuto': '新しいバージョンをバックグラウンドでダウンロードし、再起動時にインストールします',
      'linux.gotIt': '了解',
      'linux.wayland': 'Wayland：グローバルショートカットが動作しない場合があり、Hive は他のアプリのウィンドウを前面に出せません。パネル内のショートカットは使えます。',
      'linux.tools': '「ウィンドウを開く」でセッションのターミナルを前面に出すには、wmctrl または xdotool をインストールしてください（X11）。',
      'linux.tray': 'GNOME は AppIndicator 拡張がないとトレイアイコンを隠します。トレイなしでも Hive は動作します。',
      'linux.compositor': 'アイコンの背後に黒い四角が表示される場合は、ウィンドウマネージャーでコンポジットを有効にしてください（透過に必要です）。',
      'linux.errWayland': 'Wayland ではアプリが他のウィンドウを前面に出せません。ご自身でターミナルに切り替えてください。',
      'linux.errTools': 'セッションのウィンドウを開くには wmctrl または xdotool をインストールしてください。',
    },
  };

  // Системная локаль → один из пяти языков, иначе en.
  function matchLocale(loc) {
    const l = String(loc || '').toLowerCase().replace('_', '-');
    if (l.startsWith('ru')) return 'ru';
    if (l.startsWith('es')) return 'es';
    if (l.startsWith('zh')) return 'zh-CN';
    if (l.startsWith('ja')) return 'ja';
    if (l.startsWith('en')) return 'en';
    return null;
  }

  function resolveLang(pref, systemLocales) {
    if (pref && pref !== 'system' && LANGS.includes(pref)) return pref;
    for (const loc of systemLocales || []) {
      const m = matchLocale(loc);
      if (m) return m;
    }
    return 'en';
  }

  function create(dicts, lang) {
    const d = { ...(EXTRA[lang] || {}), ...((dicts && dicts[lang]) || {}) };
    const en = { ...EXTRA.en, ...((dicts && dicts.en) || {}) };
    let rules;
    try { rules = new Intl.PluralRules(lang); } catch { rules = new Intl.PluralRules('en'); }
    const fill = (s, p) => String(s).replace(/\{\{(\w+)\}\}/g, (_, k) => (p && p[k] != null ? String(p[k]) : ''));
    const raw = (key) => (key in d ? d[key] : key in en ? en[key] : null);

    function t(key, params) {
      if (params && typeof params.count === 'number') {
        const form = rules.select(params.count);
        const s = (`${key}_${form}` in d ? d[`${key}_${form}`] : null)
          ?? (`${key}_other` in d ? d[`${key}_other`] : null)
          ?? (`${key}_${new Intl.PluralRules('en').select(params.count)}` in en ? en[`${key}_${new Intl.PluralRules('en').select(params.count)}`] : null)
          ?? en[`${key}_other`] ?? raw(key);
        if (s != null) return fill(s, params);
      }
      const s = raw(key);
      return s == null ? key : fill(s, params);
    }
    return { t, lang, htmlLang: raw('_meta.htmlLang') || lang };
  }

  const api = { LANGS, EXTRA, matchLocale, resolveLang, create };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.cwI18n = api;
})(typeof window !== 'undefined' ? window : globalThis);
