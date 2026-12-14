'use strict';
// Реестр провайдеров (агентов). Новый агент = новый файл в этой папке + строка здесь.
const claude = require('./claude');

const REGISTRY = { [claude.id]: claude };
const DEFAULT_ID = 'claude';

const get = (id) => REGISTRY[id] || REGISTRY[DEFAULT_ID];
const list = () => Object.values(REGISTRY);
const has = (id) => Object.prototype.hasOwnProperty.call(REGISTRY, id);

module.exports = { get, list, has, DEFAULT_ID };
