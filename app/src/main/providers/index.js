'use strict';
// Реестр провайдеров (агентов). Новый агент = новый файл в этой папке + строка здесь.
const claude = require('./claude');
const codex = require('./codex');

const REGISTRY = { [claude.id]: claude, [codex.id]: codex };
const DEFAULT_ID = 'claude';

const get = (id) => REGISTRY[id] || REGISTRY[DEFAULT_ID];
const list = () => Object.values(REGISTRY);
const has = (id) => Object.prototype.hasOwnProperty.call(REGISTRY, id);

// Событие/запрос от хука → общий вид (имена инструментов и пр.). Для claude ничего не меняется.
const normalizeEvent = (payload) => {
  const p = payload && typeof payload === 'object' ? get(payload.provider) : null;
  return p && typeof p.normalize === 'function' ? p.normalize(payload) : payload;
};

module.exports = { get, list, has, normalizeEvent, DEFAULT_ID };
