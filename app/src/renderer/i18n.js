'use strict';
// Локализация (SPEC §11.2). Словари — design/i18n/*.json (через npm run sync-design → window.I18N).
// Плоские ключи, подстановки {{name}}, множественное число через Intl.PluralRules:
// key_one / key_few / key_many / key_other → key_other → английская строка.
// Работает и в renderer (window.cwI18n), и в Node для тестов (module.exports).
(function (root) {
  const LANGS = ['en', 'ru', 'es', 'zh-CN', 'ja'];

  // Строки, которых нет в design/i18n (сейчас все перенесены дизайнером).
  const EXTRA = {   // временно здесь; дизайнер перенесёт в design/i18n
    en: { 'donate.back': "Back", 'donate.sponsors': "GitHub Sponsors", 'donate.usdt': "USDT · Tron network (TRC20)", 'donate.copy': "Copy", 'donate.copied': "Copied", 'donate.warning': "Send only USDT on the TRC20 network — funds sent from other networks will be lost", 'donate.thanks': "GitHub stars and bug reports help too.", 'donate.repo': "Open the repository", 'section.about': 'About', 'about.version': 'Version {{version}}', 'about.repo': 'GitHub', 'about.license': 'License', 'about.donate': 'Support the project ♥' },
    ru: { 'donate.back': "Назад", 'donate.sponsors': "GitHub Sponsors", 'donate.usdt': "USDT · сеть Tron (TRC20)", 'donate.copy': "Скопировать", 'donate.copied': "Скопировано", 'donate.warning': "Отправляйте только USDT в сети TRC20 — из других сетей средства будут потеряны", 'donate.thanks': "Звёзды на GitHub и сообщения об ошибках тоже помогают.", 'donate.repo': "Открыть репозиторий", 'section.about': 'О программе', 'about.version': 'Версия {{version}}', 'about.repo': 'GitHub', 'about.license': 'Лицензия', 'about.donate': 'Поддержать проект ♥' },
    es: { 'donate.back': "Atrás", 'donate.sponsors': "GitHub Sponsors", 'donate.usdt': "USDT · red Tron (TRC20)", 'donate.copy': "Copiar", 'donate.copied': "Copiado", 'donate.warning': "Envía solo USDT por la red TRC20: los fondos enviados desde otras redes se perderán", 'donate.thanks': "Las estrellas en GitHub y los informes de errores también ayudan.", 'donate.repo': "Abrir el repositorio", 'section.about': 'Acerca de', 'about.version': 'Versión {{version}}', 'about.repo': 'GitHub', 'about.license': 'Licencia', 'about.donate': 'Apoyar el proyecto ♥' },
    'zh-CN': { 'donate.back': "返回", 'donate.sponsors': "GitHub Sponsors", 'donate.usdt': "USDT · Tron 网络 (TRC20)", 'donate.copy': "复制", 'donate.copied': "已复制", 'donate.warning': "请仅通过 TRC20 网络发送 USDT——从其他网络发送的资金将会丢失", 'donate.thanks': "GitHub 星标和问题反馈同样有帮助。", 'donate.repo': "打开仓库", 'section.about': '关于', 'about.version': '版本 {{version}}', 'about.repo': 'GitHub', 'about.license': '许可证', 'about.donate': '支持项目 ♥' },
    ja: { 'donate.back': "戻る", 'donate.sponsors': "GitHub Sponsors", 'donate.usdt': "USDT · Tron ネットワーク (TRC20)", 'donate.copy': "コピー", 'donate.copied': "コピーしました", 'donate.warning': "TRC20 ネットワークの USDT のみ送金してください。他のネットワークから送った資金は失われます", 'donate.thanks': "GitHub のスターやバグ報告も助けになります。", 'donate.repo': "リポジトリを開く", 'section.about': 'このアプリについて', 'about.version': 'バージョン {{version}}', 'about.repo': 'GitHub', 'about.license': 'ライセンス', 'about.donate': 'プロジェクトを支援 ♥' },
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
