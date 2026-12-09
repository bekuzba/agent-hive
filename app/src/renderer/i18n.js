'use strict';
// Локализация (SPEC §11.2). Словари — design/i18n/*.json (через npm run sync-design → window.I18N).
// Плоские ключи, подстановки {{name}}, множественное число через Intl.PluralRules:
// key_one / key_few / key_many / key_other → key_other → английская строка.
// Работает и в renderer (window.cwI18n), и в Node для тестов (module.exports).
(function (root) {
  const LANGS = ['en', 'ru', 'es', 'zh-CN', 'ja'];

  // Строки, которых нет в design/i18n (сейчас все перенесены дизайнером).
  const EXTRA = {   // временно здесь; дизайнер перенесёт в design/i18n
    en: { 'section.about': 'About', 'about.version': 'Version {{version}}', 'about.repo': 'GitHub', 'about.license': 'License', 'about.donate': 'Support the project ♥' },
    ru: { 'section.about': 'О программе', 'about.version': 'Версия {{version}}', 'about.repo': 'GitHub', 'about.license': 'Лицензия', 'about.donate': 'Поддержать проект ♥' },
    es: { 'section.about': 'Acerca de', 'about.version': 'Versión {{version}}', 'about.repo': 'GitHub', 'about.license': 'Licencia', 'about.donate': 'Apoyar el proyecto ♥' },
    'zh-CN': { 'section.about': '关于', 'about.version': '版本 {{version}}', 'about.repo': 'GitHub', 'about.license': '许可证', 'about.donate': '支持项目 ♥' },
    ja: { 'section.about': 'このアプリについて', 'about.version': 'バージョン {{version}}', 'about.repo': 'GitHub', 'about.license': 'ライセンス', 'about.donate': 'プロジェクトを支援 ♥' },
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
