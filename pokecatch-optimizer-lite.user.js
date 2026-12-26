// ==UserScript==
// @name         Poke'Catch 队伍优化器（精简稳定版）
// @name:en      Poke'Catch Team Optimizer (Lite & Stable Edition)
// @namespace    pokecatch-helper-zh-lite
// @version      1.20.9-lite.28
// @description  精简稳定全能版：支持 GitHub Pages 联网自动检测更新与一键更新；将进阶仪表盘整合进「🧰 全能挂机与日常助手」6页签统一面板；道具刷取支持「🧬 基格尔德细胞(100)」「👻 花岩怪灵魂(108)+夜晚灵魂之塔抓花岩怪」一键截断循环；清晰超级石中心（中文石名+超级形态+精确开放时间+搜索筛选+单击开打/开刷/排队列）；内置统一优先级总控调度器、地下/孵蛋/伙伴/树果自动化、糖果工厂与方块Boss优化器。
// @author       GrumpyOwl（汉化：mblicx｜精简与挂机稳定增强：Antigravity）
// @license      MIT
// @homepageURL  https://github.com/youfulaai-code/pokecatch-helper
// @updateURL    https://youfulaai-code.github.io/pokecatch-helper/pokecatch-optimizer-lite.user.js
// @downloadURL  https://youfulaai-code.github.io/pokecatch-helper/pokecatch-optimizer-lite.user.js
// @match        https://pokecatch-online.netlify.app/*
// @match        https://pokecatch-online.pages.dev/*
// @match        https://pokecatch-online.app/*
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_xmlhttpRequest
// @grant        unsafeWindow
// @connect      pokecatch-online.pages.dev
// @connect      youfulaai-code.github.io
// @connect      raw.githubusercontent.com
// @connect      cdn.jsdelivr.net
// @run-at       document-idle
// ==/UserScript==

(() => {
  'use strict';
  if (window.__pcopt) return;
  const SAVE_KEY = 'gachamon-save-v1';
  const DAYFILE_KEY = 'pokecatch.dayfile';
  const VERSION = '1.20.9';
  const SCRIPT_VER = '1.20.9-lite.28';
  const UPDATE_SCRIPT_URL = 'https://youfulaai-code.github.io/pokecatch-helper/pokecatch-optimizer-lite.user.js';
  const UPDATE_META_URLS = [
    'https://youfulaai-code.github.io/pokecatch-helper/version.json',
    'https://raw.githubusercontent.com/youfulaai-code/pokecatch-helper/main/version.json',
    'https://cdn.jsdelivr.net/gh/youfulaai-code/pokecatch-helper@main/version.json'
  ];
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const fmt = n => (Math.round(n * 10) / 10).toLocaleString('en-US');
  const SPECIAL_ENCOUNTER_RE = /gift|static|npc-trade|pokeflute|squirt-bottle|roaming|honey-tree|pokemon-ranger|feebas-tile/;
  const ANY_SPAWN_METHOD_RE = /walk|surf|rod/;
  const RARE_ENCOUNTER_RE = /headbutt|rock-smash/;
  const INDOOR_AREA_RE = /cave|tunnel|tower|mansion|silph|power-plant|well|ruins-of-alph-interior|ice-path|whirl|mortar|falls|dragons-den|seafoam|mt-moon|victory-road|-b?\d+f\b|underground|dojo|rocket-hq|house|lab|department|game-corner|pokemon-center|mt-silver-(?!outside)/;
  const stabOf = (types, type) => (types || []).includes(type) ? 1.5 : 1;
  const syncInput = el => el.dispatchEvent(new Event('input', { bubbles: true }));
  const pickHead = () => document.querySelector('#evt-pick-head');
  const cardSize = () => matchMedia('(max-width: 640px)').matches ? 52 : 72;
  const CONTINUE_SELECTOR = '#modal-root.open .modal-actions button, .title-fx .ti-go, #screen-raid.active .wb-rc-foot button[data-wb-go]';
  const findContinueBtn = () => $$(CONTINUE_SELECTOR).find(b => /^(CONTINUE|继续|Continue)$/i.test(b.textContent.trim()));
  const PICKER_VS_RE = /(?:\b(?:vs\.?|contre)|对)\s+(.+)$/i;
  const store = {
    get(key, dflt) {
      try {
        if (typeof GM_getValue === 'function') return GM_getValue(key, dflt);
        const raw = localStorage.getItem('pcopt:' + key);
        return raw == null ? dflt : JSON.parse(raw);
      } catch { return dflt; }
    },
    set(key, val) {
      try {
        if (typeof GM_setValue === 'function') return GM_setValue(key, val);
        localStorage.setItem('pcopt:' + key, JSON.stringify(val));
      } catch { /* quota: keep the cached copy in memory only */ }
    },
  };
  function httpGet(url, ms = 20000) {
    if (typeof GM_xmlhttpRequest === 'function') {
      return new Promise((resolve, reject) => {
        GM_xmlhttpRequest({
          method: 'GET', url, timeout: ms,
          onload: r => (r.status >= 200 && r.status < 300) ? resolve(r.responseText) : reject(new Error('HTTP ' + r.status)),
          onerror: () => reject(new Error('network error')),
          ontimeout: () => reject(new Error('timeout'))
        });
      });
    }
    return fetch(url, { credentials: 'omit' }).then(r => {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.text();
    });
  }
  const LOG_MAX = 400;
  const logs = [];
  function log(level, action, detail) {
    const entry = { at: new Date().toISOString(), level, action, detail };
    logs.push(entry);
    if (logs.length > LOG_MAX) logs.shift();
    const line = '[pcopt] ' + action;
    const fn = level === 'error' ? console.error : level === 'warn' ? console.warn
      : level === 'debug' ? console.debug : console.log;
    if (detail === undefined) fn(line); else fn(line, detail);
  }
  const logError = (action, e) => log('error', action, (e && e.message) || String(e));
  const UNOWN_IDS = [201, ...Array.from({ length: 28 }, (_, i) => 20101 + i)];
  function literalAt(src, start) {
    const open = src[start], close = open === '[' ? ']' : '}';
    let depth = 0, str = null, esc = false;
    for (let j = start; j < src.length; j++) {
      const c = src[j];
      if (str) {
        if (esc) esc = false;
        else if (c === '\\') esc = true;
        else if (c === str) str = null;
        continue;
      }
      if (c === '"' || c === "'" || c === '`') { str = c; continue; }
      if (c === open) depth++;
      else if (c === close) { depth--; if (depth === 0) return src.slice(start, j + 1); }
    }
    throw new Error('unbalanced literal');
  }
  function literalAfter(src, marker, from = 0) {
    const i = src.indexOf(marker, from);
    if (i < 0) throw new Error('marker not found: ' + marker);
    let start = -1;
    if (marker.endsWith('[') || marker.endsWith('{')) start = i + marker.length - 1;
    else for (let j = i + marker.length; j < src.length; j++) {
      if (src[j] === '[' || src[j] === '{') { start = j; break; }
    }
    if (start < 0) throw new Error('no literal after ' + marker);
    return literalAt(src, start);
  }
  function literalsAfter(src, marker) {
    const out = [];
    let from = 0, at;
    while ((at = src.indexOf(marker, from)) >= 0) {
      from = at + marker.length;
      let start = -1;
      for (let j = from; j < src.length; j++) {
        if (src[j] === '[' || src[j] === '{') { start = j; break; }
      }
      if (start < 0) break;
      out.push(literalAt(src, start));
    }
    return out;
  }
  const detectBundleNs = src => ((/([A-Za-z_$][\w$]*)\.POKEDEX=\[/.exec(src) || [])[1]) || 'a';
  // 零 eval / 零 new Function 纯 JS 表达式求值器：彻底兼容手机 Edge / 严格 CSP（禁止 unsafe-eval）环境！
  function cspEval(src, env = {}, fallback = null) {
    const len = src.length;
    let i = 0, steps = 0;
    const isIdStart = c => !!c && ((c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || c === '_' || c === '$' || c.charCodeAt(0) >= 128);
    const isIdPart = c => isIdStart(c) || (c >= '0' && c <= '9');
    const isDigit = c => c >= '0' && c <= '9';
    const BUILTINS = {
      Math, Object, Array, Number, String, Boolean, Date, Set, Map, RegExp,
      Infinity, NaN, undefined, parseInt, parseFloat, isNaN, isFinite, JSON
    };
    function skipWs() {
      if (++steps > 8000000) throw new Error('cspEval guard @' + i);
      while (i < len) {
        const c = src.charCodeAt(i);
        if (c <= 32) { i++; continue; }
        if (c === 47 && src.charCodeAt(i + 1) === 47) { i += 2; while (i < len && src.charCodeAt(i) !== 10) i++; continue; }
        if (c === 47 && src.charCodeAt(i + 1) === 42) { i += 2; while (i < len && !(src.charCodeAt(i) === 42 && src.charCodeAt(i + 1) === 47)) i++; i += 2; continue; }
        break;
      }
    }
    function readString(quote) {
      i++;
      let out = '';
      while (i < len) {
        const c = src[i++];
        if (c === quote) return out;
        if (c === '\\') {
          const e = src[i++];
          if (e === 'n') out += '\n';
          else if (e === 'r') out += '\r';
          else if (e === 't') out += '\t';
          else if (e === 'b') out += '\b';
          else if (e === 'f') out += '\f';
          else if (e === 'v') out += '\v';
          else if (e === '0') out += '\0';
          else if (e === 'x') { out += String.fromCharCode(parseInt(src.slice(i, i + 2), 16)); i += 2; }
          else if (e === 'u') {
            if (src[i] === '{') {
              const end = src.indexOf('}', i + 1);
              out += String.fromCodePoint(parseInt(src.slice(i + 1, end), 16));
              i = end + 1;
            } else {
              out += String.fromCharCode(parseInt(src.slice(i, i + 4), 16));
              i += 4;
            }
          } else if (e === '\n') { /* cont */ }
          else if (e === '\r') { if (src[i] === '\n') i++; }
          else out += e;
        } else out += c;
      }
      throw new Error('unterminated string');
    }
    function readTemplate(scope, dry) {
      i++;
      let out = '';
      while (i < len) {
        const c = src[i++];
        if (c === '`') return out;
        if (c === '\\') {
          const e = src[i++];
          if (e === 'n') out += '\n';
          else if (e === 'r') out += '\r';
          else if (e === 't') out += '\t';
          else if (e === 'u') { out += String.fromCharCode(parseInt(src.slice(i, i + 4), 16)); i += 4; }
          else out += e;
        } else if (c === '$' && src[i] === '{') {
          i++;
          const v = parseExpr(scope, dry);
          skipWs();
          if (src[i] !== '}') throw new Error('expected } in template at ' + i);
          i++;
          if (!dry) out += String(v);
        } else out += c;
      }
      throw new Error('unterminated template');
    }
    function readNumber() {
      const start = i;
      if (src[i] === '0' && (src[i + 1] === 'x' || src[i + 1] === 'X')) {
        i += 2;
        while (i < len && /[0-9a-fA-F]/.test(src[i])) i++;
        return parseInt(src.slice(start, i), 16);
      }
      while (i < len && isDigit(src[i])) i++;
      if (src[i] === '.') { i++; while (i < len && isDigit(src[i])) i++; }
      if (src[i] === 'e' || src[i] === 'E') {
        i++;
        if (src[i] === '+' || src[i] === '-') i++;
        while (i < len && isDigit(src[i])) i++;
      }
      return Number(src.slice(start, i));
    }
    function readIdent() {
      const start = i;
      while (i < len && isIdPart(src[i])) i++;
      return src.slice(start, i);
    }
    function skipBalanced(open, close) {
      let depth = 0;
      while (i < len) {
        const c = src[i];
        if (c === '"' || c === "'") { readString(c); continue; }
        if (c === '`') { readTemplate(null, true); continue; }
        if (c === '/' && src[i + 1] === '/') { i += 2; while (i < len && src[i] !== '\n') i++; continue; }
        if (c === '/' && src[i + 1] === '*') { i += 2; while (i < len && !(src[i] === '*' && src[i + 1] === '/')) i++; i += 2; continue; }
        if (c === open) depth++;
        else if (c === close) { depth--; i++; if (depth === 0) return; continue; }
        i++;
      }
      throw new Error('unbalanced ' + open + close);
    }
    function readRegex() {
      i++;
      let pat = '', inClass = false;
      while (i < len) {
        const c = src[i++];
        if (c === '\\') { pat += c + src[i++]; continue; }
        if (c === '[') inClass = true;
        else if (c === ']') inClass = false;
        else if (c === '/' && !inClass) break;
        pat += c;
      }
      let flags = '';
      while (i < len && /[a-z]/i.test(src[i])) flags += src[i++];
      return new RegExp(pat, flags);
    }
    function lookup(name, scope) {
      if (scope && (name in scope)) return scope[name];
      if (Object.prototype.hasOwnProperty.call(BUILTINS, name)) return BUILTINS[name];
      if (fallback) return fallback(name);
      return undefined;
    }
    function bindPattern(pat, val, out) {
      if (pat.type === 'id') { out[pat.name] = val; return; }
      if (pat.type === 'arr') {
        const arr = Array.isArray(val) ? val : [];
        for (let k = 0; k < pat.items.length; k++) {
          const p = pat.items[k];
          if (!p) continue;
          if (p.type === 'rest') { out[p.name] = arr.slice(k); break; }
          bindPattern(p, arr[k], out);
        }
        return;
      }
      if (pat.type === 'obj') {
        const obj = val || {};
        for (const p of pat.items) bindPattern(p.pat, obj[p.key], out);
      }
    }
    function parseParamPat() {
      skipWs();
      if (src[i] === '.' && src.slice(i, i + 3) === '...') {
        i += 3; skipWs();
        if (!isIdStart(src[i])) throw new Error('not rest param');
        return { type: 'rest', name: readIdent() };
      }
      if (src[i] === '[') {
        i++;
        const items = [];
        for (;;) {
          skipWs();
          if (src[i] === ']') { i++; break; }
          if (src[i] === ',') { items.push(null); i++; continue; }
          items.push(parseParamPat());
          skipWs();
          if (src[i] === '=') { i++; parseAssign(null, true); skipWs(); }
          if (src[i] === ',') { i++; continue; }
          if (src[i] === ']') continue;
          throw new Error('not arr param');
        }
        return { type: 'arr', items };
      }
      if (src[i] === '{') {
        i++;
        const items = [];
        for (;;) {
          skipWs();
          if (src[i] === '}') { i++; break; }
          if (!isIdStart(src[i])) throw new Error('not obj param');
          const key = readIdent();
          skipWs();
          let pat = { type: 'id', name: key };
          if (src[i] === ':') { i++; pat = parseParamPat(); skipWs(); }
          if (src[i] === '=') { i++; parseAssign(null, true); skipWs(); }
          items.push({ key, pat });
          if (src[i] === ',') { i++; continue; }
          if (src[i] === '}') continue;
          throw new Error('not obj param');
        }
        return { type: 'obj', items };
      }
      if (!isIdStart(src[i])) throw new Error('not param');
      return { type: 'id', name: readIdent() };
    }
    function tryArrowParams() {
      const saved = i;
      skipWs();
      if (isIdStart(src[i])) {
        const id = readIdent();
        if (id === 'true' || id === 'false' || id === 'null' || id === 'void' || id === 'typeof' || id === 'new' || id === 'function') {
          i = saved; return null;
        }
        skipWs();
        if (src[i] === '=' && src[i + 1] === '>') { i += 2; return [{ type: 'id', name: id }]; }
        i = saved; return null;
      }
      if (src[i] === '(') {
        try {
          i++;
          const params = [];
          for (;;) {
            skipWs();
            if (src[i] === ')') { i++; break; }
            params.push(parseParamPat());
            skipWs();
            if (src[i] === '=') { i++; parseAssign(null, true); skipWs(); }
            if (src[i] === ',') { i++; continue; }
            if (src[i] === ')') { i++; break; }
            i = saved; return null;
          }
          skipWs();
          if (src[i] === '=' && src[i + 1] === '>') { i += 2; return params; }
        } catch {}
        i = saved; return null;
      }
      return null;
    }
    function makeArrow(params, scope, dry) {
      skipWs();
      if (src[i] === '{') { skipBalanced('{', '}'); return () => undefined; }
      const bodyStart = i;
      parseAssign(scope, true);
      const bodySlice = src.slice(bodyStart, i);
      if (dry) return null;
      return (...args) => {
        const child = Object.create(scope || null);
        for (let k = 0; k < params.length; k++) {
          if (params[k].type === 'rest') { child[params[k].name] = args.slice(k); break; }
          bindPattern(params[k], args[k], child);
        }
        return cspEval(bodySlice, child, fallback);
      };
    }
    function parseObject(scope, dry) {
      i++;
      const obj = dry ? null : {};
      for (;;) {
        skipWs();
        if (src[i] === '}') { i++; return obj; }
        if (src[i] === '.' && src.slice(i, i + 3) === '...') {
          i += 3;
          const val = parseAssign(scope, dry);
          if (!dry && val && typeof val === 'object') Object.assign(obj, val);
        } else {
          let key, isGetter = false;
          if (src[i] === '"' || src[i] === "'") key = readString(src[i]);
          else if (src[i] === '[') {
            i++; key = parseExpr(scope, dry); skipWs();
            if (src[i] !== ']') throw new Error('expected ] in computed key at ' + i);
            i++;
          } else if (isDigit(src[i]) || (src[i] === '.' && isDigit(src[i + 1]))) key = String(readNumber());
          else if (isIdStart(src[i])) {
            key = readIdent(); skipWs();
            if ((key === 'get' || key === 'set') && (isIdStart(src[i]) || src[i] === '"' || src[i] === "'" || src[i] === '[')) {
              isGetter = true;
              if (src[i] === '"' || src[i] === "'") readString(src[i]);
              else if (src[i] === '[') skipBalanced('[', ']');
              else readIdent();
              skipWs(); if (src[i] === '(') skipBalanced('(', ')');
              skipWs(); if (src[i] === '{') skipBalanced('{', '}');
            }
          } else throw new Error('unexpected token in object at ' + i);
          if (!isGetter) {
            skipWs();
            if (src[i] === '(') {
              skipBalanced('(', ')'); skipWs(); if (src[i] === '{') skipBalanced('{', '}');
            } else if (src[i] === ':') {
              i++;
              const val = parseAssign(scope, dry);
              if (!dry) obj[key] = val;
            } else {
              if (!dry) obj[key] = lookup(key, scope);
            }
          }
        }
        skipWs();
        if (src[i] === ',') { i++; continue; }
        if (src[i] === '}') continue;
        throw new Error('expected , or } in object at ' + i);
      }
    }
    function parseArray(scope, dry) {
      i++;
      const arr = dry ? null : [];
      for (;;) {
        skipWs();
        if (src[i] === ']') { i++; return arr; }
        if (src[i] === ',') { if (!dry) arr.push(undefined); i++; continue; }
        if (src[i] === '.' && src.slice(i, i + 3) === '...') {
          i += 3;
          const val = parseAssign(scope, dry);
          if (!dry && val && typeof val[Symbol.iterator] === 'function') for (const item of val) arr.push(item);
        } else {
          const val = parseAssign(scope, dry);
          if (!dry) arr.push(val);
        }
        skipWs();
        if (src[i] === ',') { i++; continue; }
        if (src[i] === ']') continue;
        throw new Error('expected , or ] in array at ' + i);
      }
    }
    function parseArgList(scope, dry) {
      const args = [];
      for (;;) {
        skipWs();
        if (src[i] === ')') { i++; return args; }
        if (src[i] === '.' && src.slice(i, i + 3) === '...') {
          i += 3;
          const v = parseAssign(scope, dry);
          if (!dry && v && typeof v[Symbol.iterator] === 'function') args.push(...v);
        } else args.push(parseAssign(scope, dry));
        skipWs();
        if (src[i] === ',') { i++; continue; }
        if (src[i] === ')') continue;
        throw new Error('expected , or ) in args at ' + i);
      }
    }
    function parseMemberOnly(scope, dry) {
      let val = parsePrimary(scope, dry);
      for (;;) {
        skipWs();
        if (src[i] === '.' && src[i + 1] !== '.') {
          i++; skipWs(); const prop = readIdent();
          if (!dry) val = val == null ? undefined : val[prop];
        } else if (src[i] === '?' && src[i + 1] === '.' && src[i + 2] !== '[' && src[i + 2] !== '(') {
          i += 2; skipWs(); const prop = readIdent();
          if (!dry) val = val == null ? undefined : val[prop];
        } else break;
      }
      return val;
    }
    function parsePrimary(scope, dry) {
      skipWs();
      const arrow = tryArrowParams();
      if (arrow) return makeArrow(arrow, scope, dry);
      const c = src[i];
      if (c === '{') return parseObject(scope, dry);
      if (c === '[') return parseArray(scope, dry);
      if (c === '"' || c === "'") return readString(c);
      if (c === '`') return readTemplate(scope, dry);
      if (c === '/') return readRegex();
      if (isDigit(c) || (c === '.' && isDigit(src[i + 1]))) return readNumber();
      if (c === '(') {
        i++; const v = parseExpr(scope, dry); skipWs();
        if (src[i] !== ')') throw new Error('expected ) at ' + i);
        i++; return v;
      }
      if (isIdStart(c)) {
        const id = readIdent();
        if (id === 'true') return true;
        if (id === 'false') return false;
        if (id === 'null') return null;
        if (id === 'undefined') return undefined;
        if (id === 'function') {
          skipWs(); if (isIdStart(src[i])) readIdent();
          skipWs(); if (src[i] === '(') skipBalanced('(', ')');
          skipWs(); if (src[i] === '{') skipBalanced('{', '}');
          return () => undefined;
        }
        if (id === 'new') {
          skipWs(); const ctor = parseMemberOnly(scope, dry); skipWs();
          const args = src[i] === '(' ? (i++, parseArgList(scope, dry)) : [];
          return dry ? undefined : (typeof ctor === 'function' ? new ctor(...args) : undefined);
        }
        return dry ? undefined : lookup(id, scope);
      }
      throw new Error('unexpected token at ' + i + ': ' + src.slice(i, i + 24));
    }
    function parsePostfix(scope, dry) {
      let val = parsePrimary(scope, dry), thisArg = undefined;
      for (;;) {
        skipWs();
        if (src[i] === '.' && src[i + 1] !== '.') {
          i++; skipWs(); const prop = readIdent();
          thisArg = val; if (!dry) val = val == null ? undefined : val[prop];
        } else if (src[i] === '?' && src[i + 1] === '.') {
          i += 2; skipWs();
          if (src[i] === '[') {
            i++; const k = parseExpr(scope, dry); skipWs();
            if (src[i] !== ']') throw new Error('expected ] at ' + i);
            i++; thisArg = val; if (!dry) val = val == null ? undefined : val[k];
          } else if (src[i] === '(') {
            i++; const args = parseArgList(scope, dry);
            if (!dry) val = typeof val === 'function' ? val.apply(thisArg, args) : undefined;
            thisArg = undefined;
          } else {
            const prop = readIdent();
            thisArg = val; if (!dry) val = val == null ? undefined : val[prop];
          }
        } else if (src[i] === '[') {
          i++; const k = parseExpr(scope, dry); skipWs();
          if (src[i] !== ']') throw new Error('expected ] at ' + i);
          i++; thisArg = val; if (!dry) val = val == null ? undefined : val[k];
        } else if (src[i] === '(') {
          i++; const args = parseArgList(scope, dry);
          if (!dry) val = typeof val === 'function' ? val.apply(thisArg, args) : undefined;
          thisArg = undefined;
        } else break;
      }
      return val;
    }
    function parseUnary(scope, dry) {
      skipWs();
      const c = src[i];
      if (c === '!') { i++; const v = parseUnary(scope, dry); return dry ? undefined : !v; }
      if (c === '-' && src[i + 1] !== '-') { i++; const v = parseUnary(scope, dry); return dry ? undefined : -v; }
      if (c === '+' && src[i + 1] !== '+') { i++; const v = parseUnary(scope, dry); return dry ? undefined : +v; }
      if (c === '~') { i++; const v = parseUnary(scope, dry); return dry ? undefined : ~v; }
      if (src.startsWith('void', i) && !isIdPart(src[i + 4] || '')) { i += 4; parseUnary(scope, dry); return undefined; }
      if (src.startsWith('typeof', i) && !isIdPart(src[i + 6] || '')) { i += 6; const v = parseUnary(scope, dry); return dry ? undefined : typeof v; }
      return parsePostfix(scope, dry);
    }
    function parsePow(scope, dry) {
      let left = parseUnary(scope, dry); skipWs();
      if (src[i] === '*' && src[i + 1] === '*') { i += 2; const right = parsePow(scope, dry); return dry ? undefined : (left ** right); }
      return left;
    }
    function parseMul(scope, dry) {
      let left = parsePow(scope, dry);
      for (;;) {
        skipWs(); const c = src[i];
        if ((c === '*' && src[i + 1] !== '*') || c === '/' || c === '%') {
          i++; const right = parsePow(scope, dry);
          if (!dry) left = c === '*' ? left * right : c === '/' ? left / right : left % right;
        } else break;
      }
      return left;
    }
    function parseAdd(scope, dry) {
      let left = parseMul(scope, dry);
      for (;;) {
        skipWs(); const c = src[i];
        if ((c === '+' && src[i + 1] !== '+') || (c === '-' && src[i + 1] !== '-')) {
          i++; const right = parseMul(scope, dry);
          if (!dry) left = c === '+' ? left + right : left - right;
        } else break;
      }
      return left;
    }
    function parseRel(scope, dry) {
      let left = parseAdd(scope, dry);
      for (;;) {
        skipWs(); const two = src.slice(i, i + 2);
        if (two === '<=' || two === '>=') {
          i += 2; const right = parseAdd(scope, dry);
          if (!dry) left = two === '<=' ? left <= right : left >= right;
        } else if (src[i] === '<' || src[i] === '>') {
          const op = src[i++]; const right = parseAdd(scope, dry);
          if (!dry) left = op === '<' ? left < right : left > right;
        } else break;
      }
      return left;
    }
    function parseEq(scope, dry) {
      let left = parseRel(scope, dry);
      for (;;) {
        skipWs(); const three = src.slice(i, i + 3), two = src.slice(i, i + 2);
        if (three === '===' || three === '!==') {
          i += 3; const right = parseRel(scope, dry);
          if (!dry) left = three === '===' ? left === right : left !== right;
        } else if (two === '==' || two === '!=') {
          i += 2; const right = parseRel(scope, dry);
          if (!dry) left = two === '==' ? left == right : left != right;
        } else break;
      }
      return left;
    }
    function parseAnd(scope, dry) {
      let left = parseEq(scope, dry);
      for (;;) {
        skipWs();
        if (src[i] === '&' && src[i + 1] === '&') {
          i += 2; const right = parseEq(scope, dry || !left);
          if (!dry) left = left && right;
        } else break;
      }
      return left;
    }
    function parseOr(scope, dry) {
      let left = parseAnd(scope, dry);
      for (;;) {
        skipWs(); const two = src.slice(i, i + 2);
        if (two === '||' || two === '??') {
          i += 2; const skipR = dry || (two === '||' ? !!left : left != null);
          const right = parseAnd(scope, skipR);
          if (!dry) left = two === '||' ? (left || right) : (left ?? right);
        } else break;
      }
      return left;
    }
    function parseAssign(scope, dry) {
      let cond = parseOr(scope, dry); skipWs();
      if (src[i] === '?' && src[i + 1] !== '.' && src[i + 1] !== '?') {
        i++; const a = parseAssign(scope, dry || !cond); skipWs();
        if (src[i] !== ':') throw new Error('expected : in ternary at ' + i);
        i++; const b = parseAssign(scope, dry || !!cond);
        return dry ? undefined : (cond ? a : b);
      }
      return cond;
    }
    function parseExpr(scope, dry) {
      let v = parseAssign(scope, dry);
      for (;;) { skipWs(); if (src[i] === ',') { i++; v = parseAssign(scope, dry); } else break; }
      return v;
    }
    return parseExpr(env, false);
  }
  const evalLit = (lit, stub = {}, ns = 'a') => cspEval(lit, ns && ns !== 'a' ? { a: stub, [ns]: stub } : { a: stub });
  const JS_GLOBALS = new Set(['Infinity', 'NaN', 'undefined', 'Math', 'JSON', 'Object', 'Array',
    'String', 'Number', 'Boolean', 'Date', 'Symbol', 'parseInt', 'parseFloat', 'isNaN',
    'isFinite', 'RegExp', 'Map', 'Set', 'BigInt', 'Promise', 'Error', 'console']);
  function evalSandbox(lit, defaults = {}) {
    return cspEval(lit, defaults, k => (...args) => ({ cond: { kind: 'door', key: String(args[0] ?? k) } }));
  }
  const rxId = n => String(n).replace(/[$.*+?^{}()|[\]\\]/g, '\\$&');
  function defLiterals(src, name, open) {
    const out = [];
    const re = new RegExp('(^|[^\\w$.])' + rxId(name) + '\\s*=', 'g');
    let m;
    while ((m = re.exec(src))) {
      let at = m.index + m[0].length;
      while (/\s/.test(src[at])) at++;
      if (src[at] !== open) continue;
      try { out.push(literalAt(src, at)); } catch { /* not a plain literal */ }
    }
    return out;
  }
  function moduleNames(src, module, ns = detectBundleNs(src)) {
    const at = src.indexOf(ns + '.' + module + '={');
    if (at < 0) return null;
    try {
      const table = literalAt(src, src.indexOf('{', at));
      const names = {};
      for (const m of table.matchAll(/([A-Za-z_$][\w$]*):([A-Za-z_$][\w$]*)/g)) names[m[1]] = m[2];
      return names;
    } catch { return null; }
  }
  function bundleUrl() {
    const src = $$('script[src]').map(s => s.src).find(u => /\/bundle\/app\.[0-9a-f]+\.js$/.test(u));
    return src || null;
  }
  function parseMegaStones(src, cfg) {
    const wild = src.indexOf('[{gem:"venusaurite"');
    if (wild < 0) throw new Error('未找到野生 Mega 石表');
    const out = { wild: evalLit(literalAt(src, wild)), spots: [], rank: {}, legendStones: {} };
    const shiny = /(?:[\w$]+)=([\d.]+),[\w$]+=$/.exec(src.slice(Math.max(0, wild - 80), wild));
    out.shiny = shiny ? +shiny[1] : 0.1;
    const spot = src.indexOf('[{gem:"gengarite"');
    if (spot >= 0) {
      out.spots = evalLit(literalAt(src, spot));
      const knobs = /=([\d.]+),[\w$]+=(\d+),[\w$]+=\{FROM:(\d+),STEP:([\d.]+)\}/
        .exec(src.slice(Math.max(0, spot - 600), spot));
      out.spotRate = knobs ? +knobs[1] : 0.01;
      out.spotEvery = knobs ? +knobs[2] : 15;
      out.spotPity = knobs ? { FROM: +knobs[3], STEP: +knobs[4] } : { FROM: 35, STEP: 0.005 };
    }
    const wp = /\{STEP:([\d.]+),FROM:\{([^{}]+)\}\}/.exec(src.slice(wild, wild + 3000));
    if (wp) {
      const table = {};
      for (const pair of wp[2].split(',')) {
        const at = pair.indexOf(':');
        const rate = pair.slice(0, at).trim(), from = pair.slice(at + 1).trim();
        if (at > 0 && /^[\d.]+$/.test(rate) && /^\d+$/.test(from)) table[+rate] = +from;
      }
      if (Object.keys(table).length) out.wildPity = { STEP: +wp[1], FROM: table };
    }
    const rank = /=\{\d+:"gardevoirite",\d+:"salamencite",\d+:"garchompite"[^}]*\}/.exec(src);
    if (rank) out.rank = evalLit(rank[0].slice(1));
    const tower = /=\{key:"metagrossite",floor:\d+,shiny:\d+\}/.exec(src);
    if (tower) {
      out.tower = evalLit(tower[0].slice(1));
      const tail = /=(\d+),[\w$]+=(\d+),[\w$]+=(\d+),/.exec(src.slice(tower.index + tower[0].length));
      if (tail) { out.eggSpecies = +tail[1]; out.hatchSpecies = +tail[2]; out.hatchNeed = +tail[3]; }
    }
    const legend = /=\{\d+:"mewtwonite-x"[^}]*\}/.exec(src);
    if (legend) out.legendStones = evalLit(legend[0].slice(1));
    const push = src.indexOf('="alakazite"');
    if (push >= 0) {
      out.push = { key: 'alakazite', every: 3300 };
      const pity = /[,;({[][\w$]{1,4}=(\d{3,6}),[\w$]{1,4}=\d{3,4};/.exec(src.slice(push, push + 1200));
      if (pity) out.push.every = +pity[1];
    }
    out.rankMax = cfg?.UNDERGROUND?.RANK_MAX ?? 5;
    out.cave = cfg?.UNDERGROUND?.MEGA_STONES || null;
    return out;
  }
  function parseMegaRaids(src) {
    const at = /=\[\{key:"[a-z-]+",mega:\d+,reg:"[a-z]+",chapter:"/.exec(src);
    if (!at) throw new Error('未找到 Mega 首领表');
    const rows = evalLit(literalAt(src, at.index + 1));
    if (!Array.isArray(rows) || !rows.length || !rows.every(r => r && r.key && r.chapter)) throw new Error('Mega 首领表形状不符');
    return rows;
  }
  function parseMegaTuesday(src) {
    const bosses = /"Raid M.ga l.gendaire",[\w$]+=([\[]\d{4,6}(?:,\d{4,6}){1,}\])/.exec(src);
    if (!bosses) throw new Error('未找到传说超级团体战的首领轮换表');
    const A = evalLit(bosses[1]);
    if (!Array.isArray(A) || A.length < 2 || !A.every(id => Number.isInteger(id))) throw new Error('首领轮换表形状不符');
    const wd = /[\w$]+=(\d),[\w$]+=new Intl\.DateTimeFormat\("en-CA",\{timeZone:"Europe\/Paris"/.exec(src);
    if (!wd || !Number.isInteger(+wd[1]) || +wd[1] < 0 || +wd[1] > 6) throw new Error('未找到传说超级团体战是每周哪天');
    const anchor = /Date\.parse\("(\d{4}-\d{2}-\d{2})"\)\)\s*\/\s*\(7\*864e5\)/.exec(src);
    return { bosses: A, weekday: +wd[1], anchor: anchor ? anchor[1] : null };
  }
  function parseFormHours(src) {
    const ex = /\bhourOf:([\w$]+)/.exec(src);
    if (!ex) return null;
    const def = new RegExp(rxId(ex[1]) + '=([\\w$]+)=>((?:\\1===\\d+\\?"(?:day|night)":)+null)').exec(src);
    if (!def) return null;
    const out = {};
    for (const m of def[2].matchAll(/([\w$]+)===(\d+)\?"(day|night)":/g))
      if (m[1] === def[1]) out[+m[2]] = m[3];
    return Object.keys(out).length ? out : null;
  }
  async function parseBundle(url) {
    const t0 = Date.now();
    log('info', 'bundle: fetching', url);
    const src = await httpGet(url, 90000);   // 4 MB+, and it shares the host with the page's own boot traffic
    const NS = detectBundleNs(src);
    const nsDot = NS + '.';
    const nsRx = rxId(NS);
    log('debug', 'bundle: fetched', { bytes: src.length, ns: NS, ms: Date.now() - t0 });
    const table = (label, required, fn) => {
      try {
        const v = fn();
        if (v == null) throw new Error('未找到');
        log('debug', 'bundle: table ok', { label, size: Array.isArray(v) ? v.length : Object.keys(v).length });
        return v;
      } catch (e) {
        log('error', 'bundle: table failed', { label, error: e.message });
        if (required) throw new Error('游戏更新改变了 bundle：' + label + ' — ' + e.message);
        return null;
      }
    };
    const read = (marker, defaults) => () => {
      const lit = literalAfter(src, marker);
      try { return evalLit(lit, defaults, NS); } catch { return evalSandbox(lit, { ...(defaults || {}), [NS]: defaults || {}, a: defaults || {} }); }
    };
    const dex = table('POKEDEX', true, read(nsDot + 'POKEDEX='));
    const moves = table('MOVES', true, read(nsDot + 'MOVES='));
    const chart = table('TYPE_CHART', true, read(nsDot + 'TYPE_CHART='));
    const evo = table('EVOLUTIONS', true, read(nsDot + 'EVOLUTIONS='));
    const enc = table('ENCOUNTERS', true, read(nsDot + 'ENCOUNTERS='));
    for (const lit of literalsAfter(src, 'Object.assign(' + nsDot + 'ENCOUNTERS,')) Object.assign(enc, evalLit(lit, {}, NS));
    const regions = table('REGIONS', true, () => {
      const at = src.indexOf('REGIONS:[{key:');
      if (at < 0) throw new Error('未找到标记');
      const all = evalSandbox(literalAt(src, at + 8));
      const playable = all.filter(r => r && r.key);
      if (playable.length < all.length) log('debug', 'bundle: region placeholders skipped', { skipped: all.length - playable.length });
      return playable;
    });
    const cfg = table('CONFIG', true, read(nsDot + 'CONFIG='));
    for (const knob of ['BOSS_STATUS', 'STATUS_TEAM', 'STATUS_PARA_COST', 'STATUS_SURE', 'ROAMING', 'UNDERGROUND',
      'TEAM_APART', 'STATUS_RESIST', 'SIGNATURE_POWER', 'TASTES', 'NIGHT_DAMAGE', 'SAFARI_DAYS', 'MEGA_RAID'])
      if (cfg[knob] == null) log('warn', 'bundle: knob missing — feature off', { knob });
    const chapters = table('CHAPTERS', true, () => {
      const lit = literalAfter(src, 'CHAPTERS:[').replace(new RegExp('\\b' + nsRx + '\\.UNOWN\\.ids', 'g'), JSON.stringify(UNOWN_IDS));
      try { return evalLit(lit, {}, NS); } catch { return evalSandbox(lit); }
    });
    const leagueTeams = table('LEAGUE_TEAMS', false, read(nsDot + 'LEAGUE_TEAMS=')) || {};
    const megaGems = table('MEGA_GEMS', false, read(nsDot + 'MEGA_GEMS=')) || [];
    const megaStones = table('MEGA_STONES', false, () => parseMegaStones(src, cfg));
    const megaRaids = table('MEGA_RAIDS', false, () => parseMegaRaids(src)) || [];
    const megaTuesday = table('MEGA_RAID_ROTATION', false, () => parseMegaTuesday(src));
    const classPools = table('CLASS_POOLS', false, () => evalLit(literalAfter(src, 'CLASS_POOLS:{'), {}, NS));
    const biomeClasses = table('BIOME_CLASSES', false, () => evalLit(literalAfter(src, 'BIOME_CLASSES:{'), {}, NS));
    const trainerClasses = table('TRAINER_CLASSES', false, () => {
      const out = {};
      for (const k of ['TRAINER_CLASSES', 'TRAINER_CLASSES_JOHTO', 'TRAINER_CLASSES_HOENN',
        'TRAINER_CLASSES_SINNOH', 'TRAINER_CLASSES_UNOVA', 'TRAINER_CLASSES_KALOS', 'TRAINER_CLASSES_TEAMS']) {
        const at = src.indexOf(k + ':[{');
        if (at < 0) throw new Error('未找到 ' + k);
        out[k] = evalLit(literalAt(src, at + k.length + 1), {}, NS);
      }
      return out;
    });
    const habitats = table('HABITATS', false, read(nsDot + 'HABITATS=')) || {};
    const kalos = table('KALOS', false, () => evalSandbox(literalAfter(src, nsDot + 'KALOS='))) || null;
    const formsAnchor = src.indexOf(nsDot + 'FORMS=function(){');
    const formList = table('FORMS', false, () => {
      if (formsAnchor < 0) throw new Error('未找到标记');
      const at = /=\[\{id:\d+,base:/.exec(src.slice(formsAnchor));
      if (!at) throw new Error('未找到形态数组');
      const lit = literalAt(src, formsAnchor + at.index + 1);
      try { return evalLit(lit, { KALOS: kalos, POKEDEX: dex, EVOLUTIONS: evo }, NS); }
      catch (e) {
        log('warn', 'bundle: FORMS spreads unreadable — Kalos forms and Mega missing', e.message);
        return evalSandbox(lit);
      }
    }) || [];
    const formLearn = table('FORMS.LEARN', false, () => {
      const at = new RegExp(nsRx + '\\.FORMS=function\\(\\)\\{const [\\w$]+\\s*=\\s*\\{').exec(src);
      if (!at) throw new Error('未找到标记');
      return evalSandbox(literalAt(src, at.index + at[0].length - 1));
    }) || {};
    const forms = {};
    for (const f of formList) {
      if (!f || f.id == null || f.base == null) continue;
      forms[f.id] = {
        base: f.base, form: f.form, slug: f.slug, types: f.types, stats: f.stats,
        ...(f.mega ? { mega: true } : {}), ...(f.tag ? { tag: f.tag } : {}),
        ...(f.region ? { region: f.region } : {}), ...(f.season ? { season: f.season } : {}),
      };
      if (Array.isArray(f.evo) && f.evo.length) evo[f.id] = f.evo;
    }
    log('debug', 'bundle: table ok', { label: 'FORMS', size: Object.keys(forms).length });
    const formHours = parseFormHours(src);
    log('debug', formHours ? 'bundle: table ok' : 'bundle: FORMS.hourOf absent（昼夜形态第三条不生效）',
      formHours ? { label: 'FORMS.hourOf', size: Object.keys(formHours).length } : undefined);
    const formSingles = table('FORM_SINGLES', false, () => {
      const out = { bases: {}, of: {} };
      for (const f of formList) {
        if (!f?.single || f.base == null) continue;
        out.bases[f.base] = true;
        out.of[f.id] = f.base;
      }
      return out;
    }) || { bases: {}, of: {} };
    for (const m of src.matchAll(new RegExp(nsRx + '\\.EVOLUTIONS\\[(\\d+)\\]\\s*=\\s*\\[', 'g'))) {
      try {
        const lit = literalAt(src, m.index + m[0].length - 1)
          .replace(new RegExp('^\\[\\s*\\.\\.\\.' + nsRx + '\\.EVOLUTIONS\\[\\d+\\]\\s*(?:\\|\\|\\s*\\[\\])?\\s*,?\\s*'), '[');
        const rows = evalLit(lit, {}, NS);
        if (Array.isArray(rows) && rows.length) evo[m[1]] = [...(evo[m[1]] || []), ...rows];
      } catch (e) { log('debug', 'bundle: EVOLUTIONS append skipped', e.message); }
    }
    const daytime = table('DAYTIME', false, () => {
      const at = src.indexOf('[{key:"morning",from:');
      if (at < 0) throw new Error('未找到标记');
      return evalSandbox(literalAt(src, at)).map(p => ({ key: p.key, from: +p.from }));
    }) || [{ key: 'morning', from: 8 }, { key: 'day', from: 10 }, { key: 'night', from: 20 }];
    const baseExp = table('BASE_EXP', false, read(nsDot + 'BASE_EXP=')) || {};
    const itemNames = table('ITEM_NAMES', false, () => {
      const out = read(nsDot + 'ITEM_NAMES=')();
      for (const lit of literalsAfter(src, 'Object.assign(' + nsDot + 'ITEM_NAMES||{},'))
        try { Object.assign(out, evalLit(lit, { CONFIG: { PENSION: { BERRIES: {} }, BUFF_BERRIES: {} } }, NS)); } catch { /* plain pair table only */ }
      return out;
    }) || {};
    const statusMoves = table('STATUS.MOVES', false, () => {
      const marker = nsDot + 'STATUS=function(){';
      const anchor = src.indexOf(marker);
      if (anchor < 0) throw new Error('未找到标记');
      const brace = src.indexOf('{', anchor + marker.length);
      return evalLit(literalAt(src, brace), {}, NS);
    }) || {};
    const scenes = table('SCENES', false, () => {
      const at = src.indexOf(nsDot + 'SCENES=(');
      if (at < 0) throw new Error('未找到标记');
      const ret = src.indexOf('catalog:', at);
      const names = ret < 0 ? null : /catalog:([\w$]+),places:([\w$]+)/.exec(src.slice(ret, ret + 100));
      if (!names) throw new Error('未找到 catalog/places');
      const body = src.slice(at, ret);
      const decl = n => {
        const m = new RegExp('const\\s+' + rxId(n) + '\\s*=\\s*\\{').exec(body);
        if (!m) throw new Error('未找到 ' + n + ' 的声明');
        return body.indexOf('{', m.index);
      };
      const placesAt = decl(names[2]);
      const catAt = body.search(new RegExp('const\\s+' + rxId(names[1]) + '\\s*=\\s*\\{'));
      const placesDecl = body.search(new RegExp('const\\s+' + rxId(names[2]) + '\\s*=\\s*\\{'));
      const scChunk = body.slice(catAt, placesDecl);
      const firstBrace = scChunk.indexOf('{');
      const full = evalLit(literalAt(scChunk, firstBrace), {}, NS) || {};
      const assignRe = new RegExp('(?:^|[;,\\s])' + rxId(names[1]) + '\\s*\\[([^\\]]+)\\]\\s*=\\s*\\{', 'g');
      for (const m of scChunk.matchAll(assignRe)) {
        try {
          const k = evalLit(m[1], {}, NS);
          const v = evalLit(literalAt(scChunk, m.index + m[0].length - 1), {}, NS);
          if (k != null && v) full[k] = v;
        } catch {}
      }
      const oaRe = new RegExp('Object\\.assign\\(\\s*' + rxId(names[1]) + '\\s*,\\s*\\{', 'g');
      for (const m of scChunk.matchAll(oaRe)) {
        try { Object.assign(full, evalLit(literalAt(scChunk, m.index + m[0].length - 1), {}, NS) || {}); } catch {}
      }
      const catalog = {};
      for (const [k, v] of Object.entries(full || {})) if (v && v.src) catalog[k] = v.src;
      if (!catalog[1] || !catalog[50] || Object.keys(catalog).length < 100) throw new Error('catalog 数据不合理');
      const bgAt = body.search(/\{prairie:\d+,forest:\d+/);
      const bg = bgAt < 0 ? {} : evalLit(literalAt(body, bgAt), {}, NS);
      let unova = {};
      if (bgAt > 0) {
        const end = body.lastIndexOf('}', bgAt);
        const start = body.indexOf('{', body.lastIndexOf('const ', end));
        try {
          const litAt = start < 0 ? '' : literalAt(body, start);
          const t = litAt && start + litAt.length - 1 === end ? evalLit(litAt, {}, NS) : null;
          if (t && t['Route 1'] && Object.values(t).some(v => /^unys-/.test(v))) unova = t;
        } catch { /* a different table: Unova keeps the places fallback */ }
      }
      return { catalog, places: evalLit(literalAt(body, placesAt), {}, NS), bg, unova };
    }) || null;
    const badges = table('BADGE_IMG', false, () => {
      const out = {};
      for (const [reg, marker, required] of [['kanto', 'BADGE_IMG:', true], ['johto', 'BADGE_IMG_JOHTO:', true],
        ['hoenn', 'BADGE_IMG_HOENN:', true], ['sinnoh', 'BADGE_IMG_SINNOH:', true], ['unova', 'BADGE_IMG_UNOVA:', true],
        ['kalos', 'BADGE_IMG_KALOS:', false]]) {
        const at = src.indexOf(marker);
        if (at < 0) {
          if (required) throw new Error('未找到标记：' + marker);
          log('warn', 'bundle: badge board missing — names shown in French', { reg });
          continue;
        }
        out[reg] = evalLit(literalAt(src, at + marker.length), {}, NS);
      }
      return out;
    }) || {};
    if (!scenes) log('warn', 'bundle: SCENES missing — farm and overnight scene thumbnails off');
    let legends = null;
    try { legends = parseLegends(src, { CONFIG: cfg, POKEDEX: dex }, NS); } catch (e) { logError('bundle: legends', e); }
    const checks = [
      ['POKEDEX', dex.length > 500],
      ['MOVES', Object.keys(moves).length > 100],
      ['EVOLUTIONS', Object.keys(evo).length > 50],
      ['ENCOUNTERS', Object.keys(enc).length > 20],
      ['REGIONS', regions.length > 1],
      ['CHAPTERS', chapters.length > 10],
      ['CONFIG', cfg && cfg.MAX_LEVEL > 0],
    ];
    const bad = checks.filter(([, ok]) => !ok).map(([label]) => label);
    if (bad.length) throw new Error('游戏更新改变了 bundle：数据不合理 ' + bad.join(', '));
    const learnExceptions = (() => {
      const anchor = src.search(/[A-Za-z_$][\w$]*=\{[0-9]+:\["[a-z-]+"\][^{}]*\},[A-Za-z_$][\w$]*=new Set\(\[[0-9]+\]\),[A-Za-z_$][\w$]*=\{[0-9]+:\["/);
      if (anchor < 0) return null;
      try {
        const first = src.indexOf('{', anchor);
        const protectedMoves = evalLit(literalAt(src, first));
        const setAt = src.indexOf('new Set([', first);
        const borrowParent = evalLit(literalAt(src, setAt + 8));
        const ownMoves = evalLit(literalAt(src, src.indexOf('{', src.indexOf(')', setAt))));
        return { protectedMoves, borrowParent, ownMoves };
      } catch (e) { logError('bundle: learn exceptions', e); return null; }
    })();
    const species = {};
    for (const s of dex) species[s.id] = { id: s.id, name: s.name, types: s.types, stats: s.stats, learn: s.learn, captureRate: s.captureRate, legendary: s.legendary, mythical: s.mythical, baby: s.baby, unique: s.unique };
    for (const [id, f] of Object.entries(forms)) {
      const base = species[f.base];
      if (!base) continue;
      species[id] = {
        id: +id, name: (base.name || '') + (f.form ? ' ' + f.form : ''), key: base.key,
        types: f.types || base.types, stats: f.stats || base.stats,
        learn: [...(base.learn || []), ...(f.mega ? formLearn[id] || [] : [])],
        captureRate: base.captureRate, legendary: base.legendary, mythical: base.mythical,
        baby: base.baby, unique: base.unique, form: f.form, baseId: f.base,
        ...(f.mega ? { mega: true } : {}), ...(f.tag ? { tag: f.tag } : {}),
      };
    }
    log('info', 'bundle: parsed', {
      url: url.split('/').pop(), dex: dex.length, moves: Object.keys(moves).length,
      chapters: chapters.length, regions: regions.length, ms: Date.now() - t0,
      safari: cfg.SAFARI_DAYS ? { zone: cfg.SAFARI_DAYS.zone, types: (cfg.SAFARI_DAYS.types || []).length } : null,
    });
    return {
      version: url,
      species,
      moves,
      chart,
      evo,
      enc,
      chapters,
      scenes,
      badges,
      regions,
      leagueTeams,
      megaGems,
      megaStones,
      megaRaids,
      megaTuesday,
      classPools, biomeClasses, trainerClasses,
      baseExp,
      itemNames,
      statusMoves,
      legends,
      habitats,
      forms,
      formLearn,
      formHours,
      formSingles,
      learnExceptions,
      kalos,
      daytime,
      cfg: {
        LEVEL_GAP: cfg.LEVEL_GAP, CRIT_MULT: cfg.CRIT_MULT, CRIT_CHANCE: cfg.CRIT_CHANCE,
        ENEMY_DAMAGE: cfg.ENEMY_DAMAGE, GYM_DAMAGE: cfg.GYM_DAMAGE, GYM_HP_MULT: cfg.GYM_HP_MULT,
        GYM_TEAM_EXP: cfg.GYM_TEAM_EXP, ENEMY_HP_PER_ALLY: cfg.ENEMY_HP_PER_ALLY,
        HP_LEVEL_SCALE: cfg.HP_LEVEL_SCALE, HP_LEVEL_MAX: cfg.HP_LEVEL_MAX, HP_BOOST: cfg.HP_BOOST,
        SHINY_STAT_BONUS: cfg.SHINY_STAT_BONUS, TYPE_EFF_MAX: cfg.TYPE_EFF_MAX, TYPE_EFF_MIN: cfg.TYPE_EFF_MIN,
        MOVE_BLACKLIST: cfg.MOVE_BLACKLIST || [], MOVE_RECHARGE: cfg.MOVE_RECHARGE || [],
        MOVE_POWER_OVERRIDES: cfg.MOVE_POWER_OVERRIDES || {}, SIGNATURE_POWER: cfg.SIGNATURE_POWER || {},
        MULTI_HIT: cfg.MULTI_HIT || {}, MULTI_HIT_ODDS: cfg.MULTI_HIT_ODDS || [],
        TEAM_APART: cfg.TEAM_APART || [],
        TASTES: cfg.TASTES || null, NIGHT_DAMAGE: cfg.NIGHT_DAMAGE || null,
        MOVE_LEVELS: cfg.MOVE_LEVELS || [], MOVE_FLOOR_FROM: cfg.MOVE_FLOOR_FROM ?? 100,
        MOVE_GAP_MAX: cfg.MOVE_GAP_MAX ?? 20, MOVE_STEP: cfg.MOVE_STEP || [4, 5],
        TIME_EVOLUTIONS: cfg.TIME_EVOLUTIONS || {}, TIER_MIN: cfg.TIER_MIN || {},
        FLIP_EVOLUTIONS: cfg.FLIP_EVOLUTIONS || {}, STAGE_ODDS: cfg.STAGE_ODDS || null,
        TIME_WEIGHTS: cfg.TIME_WEIGHTS || {}, CONDITIONAL_WILD: cfg.CONDITIONAL_WILD || null,
        STATUS_FX: cfg.STATUS_FX || { STAT: { burn: ['atk', .75], poison: ['spa', .75], sleep: ['def', .75], freeze: ['spd', .75] }, DOT_TURNS: 5, PARA_TURNS: 3 },
        STALL_ROUNDS: cfg.STALL_ROUNDS ?? 8, MAX_ROUNDS: cfg.MAX_ROUNDS ?? 200,
        STATUS_MOVE_CHANCE: cfg.STATUS_MOVE_CHANCE ?? .3, FULL_PARA_CHANCE: cfg.FULL_PARA_CHANCE ?? .25,
        THAW_CHANCE: cfg.THAW_CHANCE ?? .2, CONFUSION_SELF_HIT: cfg.CONFUSION_SELF_HIT ?? .33,
        NIGHT_SLEEP: cfg.NIGHT_SLEEP ?? .35, DOUBLE_CHANCE: cfg.DOUBLE_CHANCE ?? .3, TRIPLE: cfg.TRIPLE || null,
        TRAINER_LEVEL_BONUS: cfg.TRAINER_LEVEL_BONUS || [0, 1], TRAINER_EVOLVED_CHANCE: cfg.TRAINER_EVOLVED_CHANCE ?? .75,
        TRAINER_ITEM_EVO_LEVEL: cfg.TRAINER_ITEM_EVO_LEVEL ?? 40,
        TYPE_POWER: cfg.TYPE_POWER || { strong: 3, weak: -3, immune: -5, exposed: -2, resists: 2 },
        XP_WINS_PER_LEVEL: cfg.XP_WINS_PER_LEVEL ?? 15, XP_ACTIVE_BONUS: cfg.XP_ACTIVE_BONUS ?? 1.1,
        XP_SCALE: cfg.XP_SCALE ?? 3, XP_BASE_REF: cfg.XP_BASE_REF ?? 60,
        XP_GROWTH_FROM: cfg.XP_GROWTH_FROM ?? 10, XP_GROWTH_EXTRA: cfg.XP_GROWTH_EXTRA ?? 1,
        CHAPTER_TIME_RATIO: cfg.CHAPTER_TIME_RATIO ?? Math.pow(cfg.PACE?.lastMin / cfg.PACE?.firstMin ?? 10, 1 / ((cfg.PACE?.chapters ?? 14) - 1)),
        REGION_XP: cfg.REGION_XP || {}, baseExp: cfg.baseExp || null,
        EXP_CANDIES: cfg.EXP_CANDIES || {}, EXP_CANDY_MULT: cfg.EXP_CANDY_MULT ?? .6,
        TRADE_FEE: cfg.ONLINE_TRADE?.FEE || [30000, 120000, 450000],
        TRADE_SHINY_FEE: cfg.ONLINE_TRADE?.SHINY_FEE ?? 5,
        ONLINE_TRADE_QUEST: cfg.ONLINE_TRADE?.QUEST || [],
        TRADE_HOURS: cfg.ONLINE_TRADE?.HOURS ?? 6,
        TRADE_POST_CD: cfg.ONLINE_TRADE?.POST_COOLDOWN_MS ?? 6e5,
        TRADE_NO_SHINY: cfg.ONLINE_TRADE?.NO_SHINY || [],
        TRADE_QUEST_SHINY: cfg.ONLINE_TRADE?.QUEST_SHINY ?? true,
        TRADE_SHINY_BASE: cfg.ONLINE_TRADE?.SHINY_BASE ?? false,
        TRADE_TIERS: (cfg.TIERS || []).map(t => t?.key).filter(Boolean),
        LINK_CABLE_PRICE: (cfg.SHOP || []).find(s => s?.id === 'link-cable')?.price ?? 5e5,
        ACC_CURVE: cfg.ACC_CURVE || [40, 150, 80],
        TEAM_SIZE: cfg.TEAM_SIZE, MAX_LEVEL: cfg.MAX_LEVEL, LEAGUE_CAP_MARGIN: cfg.LEAGUE_CAP_MARGIN,
        LEAGUE_DONE_CAP: cfg.LEAGUE_DONE_CAP, LEVEL_CAP_MARGIN: cfg.LEVEL_CAP_MARGIN,
        LEAGUE_BELOW: cfg.LEAGUE_TRAINERS?.below || [6, 5, 4, 3],
        LEGEND_ZONE: cfg.LEGEND_ZONE, ELITE: cfg.ELITE, RANK_STAT: cfg.UNDERGROUND?.RANK_STAT ?? 1,
        UNDERGROUND: cfg.UNDERGROUND || null, ROAMING: cfg.ROAMING || { MIN_LEVEL: 100, CATCH: .04 },
        WEATHER: cfg.WEATHER || null,
        BOSS_STATUS: cfg.BOSS_STATUS || null,
        STATUS_TEAM: cfg.STATUS_TEAM || [1, .5],
        STATUS_PARA_COST: cfg.STATUS_PARA_COST ?? 1,
        STATUS_RESIST: cfg.STATUS_RESIST || null,
        STATUS_SURE: cfg.STATUS_SURE ?? .15,
        CAPTURE_BONUS: cfg.CAPTURE_BONUS, CAPTURE_MAX: cfg.CAPTURE_MAX,
        LEGENDARY_CAPTURE_RATE: cfg.LEGENDARY_CAPTURE_RATE,
        RAID: cfg.RAID || null,
        RAID_PITY: cfg.RAID?.PITY ?? 150,
        BUFF_BERRIES: cfg.BUFF_BERRIES, OFFLINE_MAX_LEVELS: cfg.OFFLINE_MAX_LEVELS,
        BERRY_BADGES: cfg.BERRY_BADGES || null,
        BUFF_MIN: cfg.BUFF_MIN, BUFF_STACK: cfg.BUFF_STACK,
        TOWN_EVENT: cfg.TOWN_EVENT ? { itemWeights: cfg.TOWN_EVENT.itemWeights || null, minMs: cfg.TOWN_EVENT.minMs, pickedMs: cfg.TOWN_EVENT.pickedMs } : null,
        TOWER_SHOP: cfg.TOWER?.SHOP || null,
        SHINY_DEX: cfg.SHINY_DEX || null, HORDE: cfg.HORDE || null, XP_LOW: cfg.XP_LOW || null,
        GYM_TRAINERS: cfg.GYM_TRAINERS || null, LEAGUE_TRAINERS: cfg.LEAGUE_TRAINERS || null,
        MEGA_CHAPTER: cfg.MEGA_CHAPTER || null, MEGA_RAID: cfg.MEGA_RAID || null,
        WILD_EVOLVED_LEVELS: cfg.WILD_EVOLVED_LEVELS ?? null, BOSS_POWER: cfg.BOSS_POWER || null,
        SAFARI_DAYS: cfg.SAFARI_DAYS || null,
        SOULS: cfg.SOULS || null,
        CELLS: cfg.CELLS || null,
        PACE: cfg.PACE || null,
        WORLDBOSS: cfg.WORLDBOSS || null,
        BLOC_BOSS: cfg.BLOC_BOSS || null,
        CANDY_RUN: cfg.CANDY_RUN || null,
        BUFF_TOPUP: cfg.BUFF_TOPUP ?? 5
      }
    };
  }
  function buildLearnAll(data) {
    const { species, moves, evo, cfg } = data;
    const byId = species;
    const movePower = (key, mon) => {
      if (mon === undefined || !mon.learn) {
        const s = cfg.SIGNATURE_POWER?.[key];
        if (s != null) return s;
      }
      if (cfg.MOVE_POWER_OVERRIDES[key] != null) return cfg.MOVE_POWER_OVERRIDES[key];
      const n = moves[key]?.power || 0;
      const o = cfg.MULTI_HIT[key];
      if (o == null) return n;
      if (Array.isArray(o)) return o.reduce((a, b) => a + b, 0);
      if (o === '2-5') return n * cfg.MULTI_HIT_ODDS.reduce((a, l, f) => a + l * (f + 2), 0);
      return n * o;
    };
    const moveAcc = (key, mon) => {
      const n = movePower(key, mon);
      if (n <= 0) return moves[key]?.acc || 100;
      const [o, r, l] = cfg.ACC_CURVE;
      return 100 - (100 - l) * Math.min(1, Math.max(0, (n - o) / (r - o)));
    };
    const Q = { 137: [233], 233: [474] };
    const evolutions = JSON.parse(JSON.stringify(evo));
    for (const [t, list] of Object.entries(Q)) {
      const rest = (evolutions[t] || []).filter(e => !list.includes(e.to));
      if (rest.length) evolutions[t] = rest; else delete evolutions[t];
    }
    const PREVO = {};
    for (const [t, list] of Object.entries(evolutions))
      for (const e of list) PREVO[e.to] ??= { from: +t, ...e };
    for (const [t, list] of Object.entries(Q))
      for (const e of list) PREVO[e] ??= { from: +t, family: true };
    const EXC = data.learnExceptions || {};
    const PROTECTED = EXC.protectedMoves ?? { 379: ['iron-head'], 480: ['mystical-power'], 481: ['mystical-power'], 482: ['mystical-power'], 475: ['psycho-cut'] };
    const BORROWS_PARENT = new Set(EXC.borrowParent ?? [475]);
    const OWN_MOVES = EXC.ownMoves ?? { 475: ['feint', 'fury-cutter', 'false-swipe'] };
    const formBase = sp => sp.baseId ?? sp.id;
    const evoLevel = id => {
      const p = PREVO[id];
      if (!p) return 0;
      return p.level > 1 ? p.level : Math.max(20, evoLevel(p.from) + 10);
    };
    const isRealMove = key => movePower(key) > 0 && cfg.MOVE_POWER_OVERRIDES[key] == null && !cfg.MOVE_BLACKLIST.includes(key);
    const rootSpecies = id => (PREVO[id] && byId[PREVO[id].from]) ? rootSpecies(PREVO[id].from) : id;
    const moveLevels = (cfg.MOVE_LEVELS || []).map(([o, l]) => [o == null ? Infinity : o, l]);
    const levelFloor = key => {
      const n = movePower(key);
      if (n < cfg.MOVE_FLOOR_FROM) return 0;
      const hit = moveLevels.find(([o]) => n <= o);
      return hit ? hit[1] : moveLevels[moveLevels.length - 1][1];
    };
    const learners = {};
    for (const sp of Object.values(byId))
      for (const [, key] of sp.learn) (learners[key] ??= new Set()).add(rootSpecies(formBase(sp)));
    const learnAll = {};
    for (const sp of Object.values(byId)) {
      const weight = key => movePower(key) * (moves[key].cat === 'phys' ? sp.stats.atk : sp.stats.spa);
      const raw = sp.learn;
      const list = raw.filter(l => !OWN_MOVES[sp.id]?.includes(l[1])).map(l => [l[0], l[1], sp.id]);
      const seen = new Set(raw.map(l => l[1]));
      if (!BORROWS_PARENT.has(sp.id))
        for (let id = sp.mega ? formBase(sp) : sp.id, p; (p = PREVO[id]) && byId[p.from]; id = p.from)
          for (const l of byId[p.from].learn)
            if (!seen.has(l[1])) { seen.add(l[1]); list.push([l[0], l[1], p.from]); }
      const orig = new Map(list.map(l => [l, l[0]]));   // level before any re-grading
      for (let i = list.length - 1; i >= 0; i--)
        if (cfg.MOVE_RECHARGE.includes(list[i][1])) list.splice(i, 1);
      for (const l of list) if (l[0] > 0) l[0] = Math.max(l[0], levelFloor(l[1]));
      const byType = {}, dropped = new Set();
      for (const l of list) if (isRealMove(l[1])) (byType[moves[l[1]].type] ??= []).push(l);
      for (const group of Object.values(byType)) {
        const kept = [];
        let best = 0;
        for (const l of group.filter(x => x[0] > 0).sort((a, b) => a[0] - b[0] || weight(a[1]) - weight(b[1]))) {
          if (weight(l[1]) > best) { best = weight(l[1]); kept.push(l); }
          else if (learners[l[1]].size > 1 && !PROTECTED[sp.id]?.includes(l[1])) dropped.add(l[1]);
          else {
            const at = kept.findIndex(k => weight(k[1]) > weight(l[1]));
            const pair = [...kept.slice(at), l];
            const levels = pair.map(k => k[0]).sort((a, b) => a - b);
            const ids = [...pair].sort((a, b) => weight(a[1]) - weight(b[1])).map(k => [k[1], k[2]]);
            pair.forEach((k, i) => { k[0] = levels[i]; [k[1], k[2]] = ids[i]; });
            kept.push(l);
          }
        }
        for (const l of group.filter(x => x[0] === 0).sort((a, b) => weight(a[1]) - weight(b[1]))) {
          const w = weight(l[1]);
          const at = kept.findIndex(k => weight(k[1]) > w);
          const prev = kept[(at < 0 ? kept.length : at) - 1];
          const next = at < 0 ? null : kept[at];
          l[0] = prev && next ? Math.round((prev[0] + next[0]) / 2)
            : prev ? Math.min(100, prev[0] + 5)
            : next ? Math.max(1, next[0] - 5)
            : evoLevel(l[2]);
          kept.splice(at < 0 ? kept.length : at, 0, l);
        }
      }
      for (const l of list) if (l[0] === 0) l[0] = evoLevel(l[2]);
      for (const l of list) l[0] = Math.max(l[0], levelFloor(l[1]));
      const statusMoves = data.statusMoves || {};
      const usable = key => !cfg.MOVE_BLACKLIST.includes(key) && (movePower(key) > 0 || !!statusMoves[key]);
      const kept = list.filter(l => !dropped.has(l[1]));
      const damaging = kept.filter(l => movePower(l[1]) > 0 && usable(l[1]));
      let prev = 0;
      for (const l of [...damaging].sort((a, b) => a[0] - b[0] || orig.get(a) - orig.get(b) || weight(a[1]) - weight(b[1]))) {
        if (prev) l[0] = Math.min(l[0], prev + cfg.MOVE_GAP_MAX);
        prev = l[0];
      }
      for (const type of new Set(damaging.map(l => moves[l[1]].type))) {
        const group = damaging.filter(l => moves[l[1]].type === type && isRealMove(l[1]));
        const levels = group.map(l => l[0]).sort((a, b) => a - b);
        [...group].sort((a, b) => weight(a[1]) - weight(b[1]) || a[0] - b[0]).forEach((l, i) => { l[0] = levels[i]; });
      }
      const spaced = kept.filter(l => usable(l[1]))
        .sort((a, b) => a[0] - b[0] || (movePower(b[1]) > 0) - (movePower(a[1]) > 0) || weight(a[1]) - weight(b[1]));
      const [stepLo, stepHi] = cfg.MOVE_STEP || [4, 5];
      const stepOf = i => stepLo + (Math.imul(sp.id * 64 + i, 2654435761) >>> 16) % (stepHi - stepLo + 1);
      const spread = stepFn => { let p = -Infinity; return spaced.map((l, i) => p = Math.max(l[0], p + stepFn(i))); };
      let graded = [];
      for (const stepFn of [stepOf, ...Array.from({ length: stepLo }, (_, i) => () => stepLo - i)])
        if (Math.max(0, ...graded = spread(stepFn)) <= 100) break;
      spaced.forEach((l, i) => { l[0] = graded[i]; });
      let last = 0;
      spaced.forEach((l, i) => {
        if (movePower(l[1]) > 0) {
          if (last && l[0] > last + cfg.MOVE_GAP_MAX)
            l[0] = Math.max(i ? spaced[i - 1][0] + Math.min(stepLo, l[0] - spaced[i - 1][0]) : 0, last + cfg.MOVE_GAP_MAX);
          last = l[0];
        }
      });
      const merged = kept.sort((a, b) => a[0] - b[0]);
      const borrowed = BORROWS_PARENT.has(sp.id) && PREVO[sp.id] && learnAll[PREVO[sp.id].from];
      if (borrowed) {
        const have = new Set(merged.map(l => l[1]));
        for (const l of borrowed) if (!have.has(l[1])) merged.push([l[0], l[1]]);
        merged.sort((a, b) => a[0] - b[0]);
      }
      learnAll[sp.id] = merged.map(l => [l[0], l[1]]);
    }
    return { learnAll, movePower, moveAcc, PREVO };
  }
  function parseLegends(src, stub = {}, ns = detectBundleNs(src)) {
    const looksLikeZones = v => Array.isArray(v) && v.length > 5 && v.every(z => z && typeof z.id === 'number' && z.region);
    const STUB = new Proxy(function () {}, {
      get: (t, k) => (k === Symbol.unscopables ? undefined : STUB),
      apply: () => STUB,
    });
    const condDefs = new Map();
    const bindConds = (lit, at) => {
      for (const m of lit.matchAll(/[,;[{]cond:([A-Za-z_$][\w$]*)/g)) {
        const name = m[1];
        if (condDefs.has(name)) continue;
        const from = Math.max(0, at - 60000), window = src.slice(from, at);
        const re = new RegExp('[^\\w$]' + rxId(name) + '\\s*=\\s*\\{kind:', 'g');
        let hit, brace = -1;
        while ((hit = re.exec(window))) brace = from + hit.index + hit[0].indexOf('{');
        let value = null;
        if (brace >= 0) { try { value = readRows(literalAt(src, brace), brace); } catch { value = null; } }
        condDefs.set(name, value && typeof value === 'object' && typeof value.kind === 'string' ? value : null);
      }
    };
    const readRows = (lit, at = src.length) => {
      bindConds(lit, at);
      try { return cspEval(lit, { a: stub, [ns]: stub }, k => condDefs.get(k) || STUB); }
      catch { return evalSandbox(lit, { a: stub, [ns]: stub }); }
    };
    const names = moduleNames(src, 'LegendZones', ns);
    let zones = null, via = '';
    const at = src.indexOf('=[{id:145');
    if (at >= 0) {
      try {
        const v = readRows(literalAt(src, at + 1), at + 1);
        if (looksLikeZones(v)) { zones = v; via = 'data'; }
      } catch (e) { log('debug', 'legends: zone literal skipped', e.message); }
    }
    if (!zones && names?.ZONES) {
      for (const lit of defLiterals(src, names.ZONES, '[')) {
        try {
          const v = readRows(lit);
          if (looksLikeZones(v)) { zones = v; via = 'ZONES export'; break; }
        } catch (e) { log('debug', 'legends: ZONES candidate skipped', e.message); }
      }
    }
    if (!zones) {
      log('error', 'legends: zone list not found in the bundle');
      return null;
    }
    // 补全独立定义的世界首领捕获区（如阿尔宙斯 #493 创始之间 {id:493,wb:!0,...}）
    for (const m of src.matchAll(/=\{(id:\d+,wb:!0,[^}]{20,400})\}/g)) {
      try {
        const z = readRows('{' + m[1] + '}', m.index);
        if (z && typeof z.id === 'number' && z.region && !zones.some(x => x.id === z.id)) {
          zones = zones.concat([z]);
        }
      } catch (e) { log('debug', 'legends: wb zone literal skipped', e.message); }
    }
    let roam = [];
    const rat = src.indexOf('=[{roam:!0');
    if (rat >= 0) {
      try {
        const v = readRows(literalAt(src, rat + 1));
        if (Array.isArray(v) && v.length && v.every(z => z && z.roam === true && typeof z.id === 'number' && z.region)) {
          roam = v;
          zones = zones.concat(roam.map(z => ({ ...z, roam: true })));
        } else log('warn', 'legends: roam zone literal has an unexpected shape');
      } catch (e) { log('debug', 'legends: roam zone literal skipped', e.message); }
    } else log('warn', 'legends: roam zone literal not found, its 8 elites are missing from the chart');
    let megas = [];
    const mat = src.indexOf('=[{mega:!0');
    if (mat >= 0) {
      try {
        const v = readRows(literalAt(src, mat + 1));
        if (Array.isArray(v) && v.every(z => z && z.mega === true && typeof z.id === 'number' && z.region)) megas = v;
        else log('warn', 'legends: Mega zone literal has an unexpected shape');
      } catch (e) { log('debug', 'legends: Mega zone literal skipped', e.message); }
    }
    const CONFIG_ELITE_TIERS = ((stub && stub.CONFIG && stub.CONFIG.ELITE && stub.CONFIG.ELITE.TIERS) || [1, 2, 3, 4, 5]).length;
    const isPair = p => Array.isArray(p) && p.length === 2 && p.every(n => typeof n === 'number');
    const looksLikeAdj = v => !!v && typeof v === 'object' && !Array.isArray(v)
      && Object.keys(v).length > 10
      && Object.values(v).every(x => Array.isArray(x) && x.length >= CONFIG_ELITE_TIERS && x.every(isPair));
    const looksLikeChroma = v => !!v && typeof v === 'object' && !Array.isArray(v)
      && Object.keys(v).length > 10 && Object.values(v).every(isPair);
    const readTable = (key, test) => {
      const name = names && names[key];
      if (!name) return null;
      for (const lit of defLiterals(src, name, '{')) {
        try { const v = readRows(lit); if (test(v)) return v; } catch (e) { log('debug', 'legends: ' + key + ' candidate skipped', e.message); }
      }
      return null;
    };
    const eliteAdj = readTable('ELITE_ADJ', looksLikeAdj);
    const eliteChroma = readTable('ELITE_CHROMA', looksLikeChroma);
    if (!eliteAdj) log('warn', 'legends: ELITE_ADJ table not found, elite tiers fall back to the row knobs');
    if (!eliteChroma) log('warn', 'legends: ELITE_CHROMA table not found, the ✦ tier is unmodelled');
    const zonePower = {}, zoneHp = {};
    for (const z of zones) {
      if (typeof z.power === 'number') zonePower[z.id] = z.power;
      if (typeof z.hp === 'number') zoneHp[z.id] = z.hp;
    }
    log('info', 'legends: parsed', {
      zones: zones.length, roam: roam.length, mega: megas.length,
      rowKnobs: Object.keys(zonePower).length, rowHp: Object.keys(zoneHp).length,
      eliteAdj: eliteAdj ? Object.keys(eliteAdj).length : 0,
      eliteChroma: eliteChroma ? Object.keys(eliteChroma).length : 0, via,
    });
    return { zones, megas, zonePower, zoneHp, eliteAdj, eliteChroma };
  }
  let lastRaw = null, lastSave = null, saveReads = 0, uiSavePin;
  function withUiPinnedSave(fn) {
    const prev = uiSavePin;
    uiSavePin = readSave();          // the pass's single storage read
    try { return fn(); } finally { uiSavePin = prev; }
  }
  function readSave() {
    if (uiSavePin !== undefined) return uiSavePin;
    let raw;
    saveReads++;
    try { raw = localStorage.getItem(SAVE_KEY); } catch { return null; }
    if (!raw) return null;
    if (raw === lastRaw) return lastSave;
    let save;
    try { save = JSON.parse(raw); } catch { return null; }
    if (!save) return null;
    if (!Array.isArray(save.mons) && save.mz && Array.isArray(save.mz.m)) {
      save.mons = save.mz.m.map(m => {
        const mon = { uid: m[0], id: m[1], level: m[2], xp: m[3] };
        if (m[7]) Object.assign(mon, m[7]);
        return mon;
      });
    }
    if (!Array.isArray(save.mons)) save.mons = [];
    lastRaw = raw;
    lastSave = save;
    return save;
  }
  let lastDayRaw = null, lastDay = null;
  function dayFile() {
    let raw;
    try { raw = localStorage.getItem(DAYFILE_KEY); } catch { return null; }
    if (!raw) return null;
    if (raw === lastDayRaw) return lastDay;
    let file;
    try { file = JSON.parse(raw); } catch { file = null; }
    lastDayRaw = raw;
    lastDay = file && typeof file === 'object' && !Array.isArray(file) ? file : null;
    return lastDay;
  }
  const monByUid = (save, uid) => save.mons.find(m => m.uid === uid) || null;
  function awayUids(save, opts = {}) {
    const out = new Set();
    for (const p of save.pension?.mons || []) if (p.mon) out.add(p.mon.uid);
    for (const slot of save.under?.slots || []) for (const m of slot.mons || []) out.add(m.uid);
    for (const row of save.mktOut || []) if (row?.mon) out.add(row.mon.uid);
    for (const row of save.worldOuts || []) if (row?.mon) out.add(row.mon.uid);
    if (save.tradeOut?.mon) out.add(save.tradeOut.mon.uid);
    if (save.tradeIn?.mon) out.add(save.tradeIn.mon.uid);
    if (opts.linkStash !== false && save.link?.stash?.team) for (const u of save.link.stash.team) out.add(u);
    return out;
  }
  function regAlias(reg) { return reg === 'kanto2' ? 'johto' : (reg || 'kanto'); }
  function canJoinTeam(save, mon) {
    const link = save.link;
    if (!link) return true;
    const reg = regAlias(mon.reg);
    return link.side === 'from' ? reg !== link.to : reg === link.to;
  }
  function canUseForRegion(save, mon, regionKey) {
    const link = save.link;
    if (!link) return true;
    return (regionKey === link.to) === (regAlias(mon.reg) === link.to);
  }
  function canUseForCandyOrBloc(save, mon) {
    const link = save?.link;
    if (!link) return true;
    return regAlias(mon?.reg) !== link.to;
  }
  function shinyDexProgress(data, save, regionKey) {
    const cfg = data.cfg || {};
    const sd = cfg.SHINY_DEX || {};
    const steps = sd.STEPS || 10;
    const empty = { n: 0, all: 0, step: 0, steps, per: 0, bonus: 0, need: 0 };
    const region = (data.regions || []).find(r => r.key === regionKey && r.dex);
    if (!region || sd.ON !== true) return empty;
    const quest = new Set(cfg.ONLINE_TRADE_QUEST || []);
    const byBase = {};
    for (const [fid, f] of Object.entries(data.forms || {})) (byBase[f.base] = byBase[f.base] || []).push(+fid);
    const ids = [];
    for (const sp of Object.values(data.species)) {
      if (sp.form || legendSp(sp) || quest.has(sp.id)) continue;
      if (sp.id >= region.dex[0] && sp.id <= region.dex[1]) ids.push(sp.id);
    }
    if (!ids.length) return empty;
    const done = save?.dex || {};
    const shiny = id => !!(done[id] && done[id].shiny);
    const n = ids.filter(id => shiny(id) || (byBase[id] || []).some(shiny)).length;
    const all = ids.length;
    const step = Math.min(steps, Math.floor(n * steps / all));
    const per = (sd.MAX || 0) / steps;
    return {
      n, all, step, steps, per, bonus: step * per,
      need: step < steps ? Math.ceil((step + 1) * all / steps) - n : 0,
    };
  }
  const shinyDexCache = new WeakMap();
  function shinyBonusOf(data, save, mon) {
    const cfg = data.cfg || {};
    if (cfg.SHINY_DEX?.ON !== true || !save) return cfg.SHINY_STAT_BONUS || 0;
    const sp = data.species?.[mon.id];
    const form = data.forms?.[mon.id];
    const isMega = !!(sp?.mega || form?.mega);
    const base = isMega ? (megaBaseOf(data, mon.id) ?? mon.id) : (form?.base ?? mon.id);
    const key = isMega ? regionOfSpeciesId(data, base)
      : (form?.region || regionOfSpeciesId(data, base));
    if (!key) return cfg.SHINY_STAT_BONUS || 0;
    let c = shinyDexCache.get(save);
    if (!c || c.data !== data) { c = { data, by: {} }; shinyDexCache.set(save, c); }
    if (!c.by[key]) c.by[key] = shinyDexProgress(data, save, key);
    return c.by[key].bonus;
  }
  function regionOfSpeciesId(data, id) {
    const r = (data.regions || []).find(x => x.dex && id >= x.dex[0] && id <= x.dex[1]);
    return r?.key;
  }
  let simSavePin;
  const saveForSim = () => (simSavePin === undefined ? readSave() : simSavePin);
  function withPinnedSave(save, fn) {
    const prev = simSavePin;
    simSavePin = save || readSave();
    try { return fn(); } finally { simSavePin = prev; }
  }
  function makeEngine(data, chart, learnAll) {
    const { species, moves, cfg } = data;
    const { movePower, moveAcc } = learnAll;
    const typeEff = (atkType, defTypes) => {
      let m = 1;
      for (const t of defTypes) m *= chart[atkType]?.[t] ?? 1;
      return clamp(m, cfg.TYPE_EFF_MIN, cfg.TYPE_EFF_MAX);
    };
    const statCache = new WeakMap();
    const statsOf = mon => {
      const sp = species[mon.id];
      if (!sp) return null;
      const hit = statCache.get(mon);
      if (hit && hit.id === mon.id && hit.lv === mon.level && hit.sh === mon.shiny && hit.sm === mon.statMult
        && hit.rk === mon.rank && hit.ts === mon.taste) return hit.v;
      const lv = mon.level, b = sp.stats;
      const shiny = mon.shiny ? 1 + (mon.owned ? shinyBonusOf(data, saveForSim(), mon) : (cfg.SHINY_STAT_BONUS || 0)) : 1;
      const rank = mon.rank > 0 ? Math.pow(cfg.RANK_STAT ?? 1, Math.min(cfg.UNDERGROUND?.RANK_MAX ?? 5, +mon.rank)) : 1;
      const mult = k => shiny * rank * (mon.statMult && typeof mon.statMult === 'object' ? (mon.statMult[k] ?? 1) : (mon.statMult || 1))
        * (k === 'hp' || !mon.taste ? 1 : gameTasteMult(cfg, mon.taste, k));
      const f = k => Math.floor((Math.floor(2 * b[k] * lv / 100) + 5) * mult(k));
      const v = {
        hp: Math.floor((Math.floor(2 * b.hp * lv / 100) + lv + 10) * mult('hp')),
        atk: f('atk'), def: f('def'), spa: f('spa'), spd: f('spd'), spe: f('spe')
      };
      statCache.set(mon, { id: mon.id, lv: mon.level, sh: mon.shiny, sm: mon.statMult, rk: mon.rank, ts: mon.taste, v });
      return v;
    };
    const tasteSigCache = new WeakMap();
    const tasteSigOf = ts => {
      if (!ts) return '';
      let hit = tasteSigCache.get(ts);
      if (hit !== undefined) return hit;
      const u = ts.up || {};
      hit = (ts.h || '') + ':' + (u.atk || 0) + ',' + (u.def || 0) + ',' + (u.spa || 0) + ',' + (u.spd || 0) + ',' + (u.spe || 0);
      tasteSigCache.set(ts, hit);
      return hit;
    };
    const statSig = mon => {
      const sm = mon.statMult;
      const smStr = sm ? (typeof sm === 'object'
        ? (Math.round((sm.hp ?? 1) * 1000) + ',' + Math.round((sm.atk ?? 1) * 1000) + ',' + Math.round((sm.def ?? 1) * 1000) + ',' + Math.round((sm.spa ?? 1) * 1000) + ',' + Math.round((sm.spd ?? 1) * 1000) + ',' + Math.round((sm.spe ?? 1) * 1000))
        : Math.round(sm * 1000)) : '';
      return smStr + '|' + (mon.rank || 0) + '|' + tasteSigOf(mon.taste);
    };
    const maxHp = mon => {
      const s = statsOf(mon);
      if (!s) return 0;
      const scale = Math.min(cfg.HP_LEVEL_MAX, 1 + cfg.HP_LEVEL_SCALE * mon.level / 100);
      return Math.floor(s.hp * scale * (mon.noHpBoost ? 1 : cfg.HP_BOOST) * (mon.hpMult || 1));
    };
    const moveCache = new Map();
    const compiledCache = new Map();
    const blSet = new Set(cfg.MOVE_BLACKLIST || []);
    const compiledMoves = mon => {
      const ban = mon.ban;
      const banSig = ban?.length ? '|' + ban.join(',') : '';
      const ck = mon.id + '|' + mon.level + banSig;
      let hit = compiledCache.get(ck);
      if (hit) return hit;
      if (compiledCache.size > 8000) compiledCache.clear();
      const sp = species[mon.id];
      const spTypes = sp?.types || [];
      const all = learnAll.learnAll[mon.id] || [];
      const build = useBan => {
        const dmg = [], st = [];
        const banSet = useBan && ban?.length ? new Set(ban) : null;
        for (let i = 0; i < all.length; i++) {
          const lv = all[i][0], key = all[i][1];
          if (lv > mon.level) continue;
          if (banSet && banSet.has(key)) continue;
          const mv = moves[key];
          if (!mv) continue;
          const power = movePower(key, mon);
          if (power > 0) {
            if (blSet.has(key)) continue;
            const acc = moveAcc(key, mon);
            const mh = cfg.MULTI_HIT?.[key];
            const basePow = mh != null ? (moves[key]?.power || 0) : power;
            const minPower = mh == null ? power : (Array.isArray(mh) ? mh[0] : (mh === '2-5' ? 2 * basePow : mh * basePow));
            dmg.push({
              key, name: mv.name, type: mv.type, cat: mv.cat, phys: mv.cat === 'phys',
              power, acc, accFrac: acc / 100, stab: stabOf(spTypes, mv.type),
              minPower, multi: mh ?? null, basePow,
            });
          } else {
            const smInfo = data.statusMoves?.[key];
            if (smInfo) st.push({ key, type: mv.type, status: smInfo[0], acc: mv.acc || smInfo[1] || 70 });
          }
        }
        return { dmg, st };
      };
      hit = build(true);
      if (!hit.dmg.length && ban?.length) hit = build(false);
      compiledCache.set(ck, hit);
      return hit;
    };
    const statFx = (mon, stat) => {
      const fx = mon?.status ? cfg.STATUS_FX?.STAT?.[mon.status] : null;
      return fx && fx[0] === stat ? fx[1] : 1;
    };
    const bestMove = (mon, defTypes, foe) => {
      const banSig = mon.ban?.length ? '|' + mon.ban.join(',') : '';
      const cacheKey = mon.id + '|' + mon.level + '|' + (mon.shiny ? 1 : 0) + '|' + (mon.status || '') + '|' + defTypes.join(',') + '|' + statSig(mon) + banSig
        + (foe ? '|' + foe.id + '|' + foe.level + '|' + (foe.status || '') + '|' + statSig(foe) : '');
      const cached = moveCache.get(cacheKey);
      if (cached !== undefined) return cached;
      if (moveCache.size > 40000) moveCache.clear();
      const sp = species[mon.id];
      if (!sp) return null;
      const st = statsOf(mon);
      const ds = foe ? statsOf(foe) : null;
      const atkP = st.atk * statFx(mon, 'atk'), atkS = st.spa * statFx(mon, 'spa');
      const defP = ds ? Math.max(1, ds.def * statFx(foe, 'def')) : 1;
      const defS = ds ? Math.max(1, ds.spd * statFx(foe, 'spd')) : 1;
      const lvFactor = 2 * mon.level / 5 + 2;
      const list = compiledMoves(mon).dmg;
      let best = null, bestVal = -1;
      for (let i = 0; i < list.length; i++) {
        const m = list[i];
        const atkStat = m.phys ? atkP : atkS;
        const eff = typeEff(m.type, defTypes);
        const val = ds
          ? (lvFactor * m.power * atkStat / (m.phys ? defP : defS) / 50 + 2) * m.accFrac * m.stab * eff
          : m.power * m.accFrac * m.stab * eff * atkStat;
        if (val > bestVal) { bestVal = val; best = m; }
      }
      const out = best ? { key: best.key, name: best.name, type: best.type, cat: best.cat, power: best.power, acc: best.acc } : null;
      moveCache.set(cacheKey, out);
      return out;
    };
    const damage = (att, def, mv, eff) => {
      const A = statsOf(att), D = statsOf(def);
      if (!A || !D) return 0;
      const phys = mv.cat === 'phys';
      const atkStat = phys ? A.atk * statFx(att, 'atk') : A.spa * statFx(att, 'spa');
      const defStat = (phys ? D.def : D.spd) * statFx(def, phys ? 'def' : 'spd');
      const sp = species[att.id];
      const stab = stabOf(sp?.types, mv.type);
      const x = (2 * att.level / 5 + 2) * mv.power * atkStat / Math.max(1, defStat) / 50 + 2;
      const gap = Math.pow(cfg.LEVEL_GAP, att.level - def.level);
      return Math.max(1, Math.floor(x * stab * eff * gap * 0.925));
    };
    const moveDamage = (att, def, mv) => {
      const A = statsOf(att), D = statsOf(def);
      if (!A || !D) return 0;
      const phys = mv.cat === 'phys';
      const atkStat = phys ? A.atk * statFx(att, 'atk') : A.spa * statFx(att, 'spa');
      const defStat = (phys ? D.def : D.spd) * statFx(def, phys ? 'def' : 'spd');
      const sp = species[att.id];
      const stab = stabOf(sp?.types, mv.type);
      const x = (2 * att.level / 5 + 2) * mv.power * atkStat / Math.max(1, defStat) / 50 + 2;
      const gap = Math.pow(cfg.LEVEL_GAP, att.level - def.level);
      return x * stab * typeEff(mv.type, def.types) * gap * (mv.acc / 100) * 0.925;
    };
    const bestDamage = (att, def) => {
      let best = 0;
      for (const [lv, key] of learnAll.learnAll[att.id] || []) {
        if (lv > att.level) continue;
        if (cfg.MOVE_BLACKLIST.includes(key)) continue;
        if (att.ban?.length && att.ban.includes(key)) continue;
        const mv = moves[key];
        if (!mv) continue;
        const power = movePower(key, att);
        if (power <= 0) continue;
        const d = moveDamage(att, def, { key, type: mv.type, cat: mv.cat, power, acc: moveAcc(key, att) });
        if (d > best) best = d;
      }
      return best;
    };
    return { typeEff, statsOf, maxHp, bestMove, damage, movePower, moveAcc, moveDamage, bestDamage, statFx, compiledMoves };
  }
  const regionOf = (data, ch) => data.regions.find(r => r.key === (data.chapters[ch]?.reg || 'kanto')) || null;
  const chaptersOf = (data, key) => data.chapters.map((c, i) => i).filter(i => (data.chapters[i].reg || 'kanto') === key);
  const firstChapterOf = (data, key) => data.chapters.findIndex(c => (c.reg || 'kanto') === key);
  function levelAt(data, ch, lv) {
    return Math.min(data.cfg.MAX_LEVEL ?? 100, lv + (regionOf(data, ch)?.offset || 0));
  }
  function aceOf(data, ch) {
    const c = data.chapters[ch];
    if (!c) return null;
    const region = regionOf(data, ch);
    if (!region || !region.ace) return null;
    if (c.ace != null) return c.ace;
    const before = chaptersOf(data, region.key).filter(i => i < ch && data.chapters[i].ace == null).length;
    return region.ace[0] + region.ace[1] * before + (c.aceUp || 0);
  }
  function bandOf(data, ch) {
    const c = data.chapters[ch];
    if (c.lv) return c.lv;
    const h = aceOf(data, ch);
    if (h == null) return null;
    const region = regionOf(data, ch);
    const first = firstChapterOf(data, region.key);
    const m = ch > first ? aceOf(data, ch - 1) : null;
    return [m ?? (region.base || 0) + 2, h - 1];
  }
  function routeBand(data, ch, index, count) {
    const q = bandOf(data, ch);
    if (!q) return null;
    const [H, Sa] = q, z = (Sa - H) / count;
    const se = Math.round(H + z * index), ya = Math.round(H + z * (index + 1));
    return [se, Math.max(se + 1, ya)];
  }
  function capOf(data, ch) {
    const c = data.chapters[ch];
    if (!c) return data.cfg.MAX_LEVEL;
    const margin = c.capMargin != null ? c.capMargin : (c.league ? (data.cfg.LEAGUE_CAP_MARGIN ?? 3) : 0);
    let q = (aceOf(data, ch) ?? 0) + margin;
    if (c.league && !c.steps.some(st => st.champion)) {
      const region = regionOf(data, ch);
      const league = chaptersOf(data, region.key).filter(i => data.chapters[i].league);
      if (league.length) q = Math.min(q, Math.max(...league.map(i => aceOf(data, i) ?? 0)));
    }
    return q;
  }
  function nextGymOf(data, regionKey, adv) {
    const unlocked = adv?.unlocked || 0;
    const badges = adv?.badges || [];
    const every = (data.regions || []).find(r => r.key === regionKey)?.everyCap;
    const unbeaten = i => !(data.chapters[i]?.steps || []).some(st => st.champion && badges.includes(st.badge));
    return chaptersOf(data, regionKey).find(i =>
      i >= unlocked &&
      (every || (data.chapters[i]?.steps || []).some(st => st.kind === 'gym')) &&
      unbeaten(i)
    ) ?? null;
  }
  const openRegionKeys = save => new Set(['kanto', ...(save?.travel?.to || []), ...(save?.adv?.travel?.to || []),
    save?.link?.to].filter(Boolean));
  function levelCap(data, save) {
    const adv = save?.adv;
    const max = data.cfg.MAX_LEVEL;
    let m = 0;
    const open = openRegionKeys(save);
    const firstChapter = key => firstChapterOf(data, key);
    for (const region of data.regions) {
      if (!region || !region.ace || !region.key) continue;
      if (!open.has(region.key) && !(adv?.unlocked >= firstChapter(region.key))) continue;
      const next = nextGymOf(data, region.key, adv);
      if (next != null) return Math.min(max, capOf(data, next));
      for (const ch of chaptersOf(data, region.key)) if (aceOf(data, ch) != null) m = Math.max(m, capOf(data, ch));
    }
    return Math.min(max, m ? Math.max(m, data.cfg.LEAGUE_DONE_CAP ?? 100) : max);
  }
  function capForRegion(data, save, regionKey) {
    if (!save?.link || !regionKey) return levelCap(data, save);
    return regionCap(data, save.adv, regionKey);
  }
  function chapterInfo(data, chapterIndex, save) {
    const ch = data.chapters[chapterIndex];
    if (!ch) return null;
    return {
      index: chapterIndex, name: ch.name, region: ch.reg || 'kanto', ace: aceOf(data, chapterIndex), steps: ch.steps,
      cap: capForRegion(data, save, ch.reg || 'kanto')
    };
  }
  function leagueChapters(data, chapterIndex) {
    const c = data.chapters[chapterIndex];
    if (!c?.league) return [];
    const region = regionOf(data, chapterIndex);
    if (!region) return [];
    return chaptersOf(data, region.key).filter(i => data.chapters[i].league);
  }
  function leagueInfoOf(data, league) {
    if (!league.length) return null;
    return `联盟：${league.map(i => (data.chapters[i].steps.find(st => st.kind === 'gym')?.leader) || '?').join(' → ')} · 团灭后回到第一个道馆`;
  }
  function leagueEnemies(data, ch) {
    const cfg = data.cfg;
    const c = data.chapters[ch];
    const gym = c.steps.find(st => st.kind === 'gym');
    const teamLevel = capOf(data, ch);      // the level the team reaches by then
    const out = [];
    const region = regionOf(data, ch);
    const sets = data.leagueTeams?.[`${region?.key}:${gym?.leader}`] || [];
    sets.forEach((set, i) => {
      const level = (aceOf(data, ch) ?? 0) - (cfg.LEAGUE_BELOW[i] ?? 0);
      for (const id of set.team || []) {
        out.push({ id, level, weight: 2, kind: 'trainer', source: set.name || gym?.leader || '?', hpMult: 1, damageMult: cfg.ENEMY_DAMAGE.trainer ?? 1, teamLevel, chapter: ch });
      }
    });
    if (gym?.team) {
      const maxLv = Math.max(...gym.team.map(t => t[1]));
      const q = gym.ace ?? aceOf(data, ch);
      const hpMult = cfg.GYM_HP_MULT * (gym.power || 1) * Math.pow(cfg.TEAM_SIZE / Math.max(1, gym.team.length), cfg.GYM_TEAM_EXP);
      for (const [id, lv] of gym.team) {
        out.push({
          id, level: q ? Math.round(lv * q / maxLv) : lv, weight: 3, kind: 'gym',
          source: gym.leader || gym.name, power: gym.power || 1, hpMult,
          damageMult: cfg.GYM_DAMAGE * (gym.power || 1), teamLevel, chapter: ch
        });
      }
    }
    return out;
  }
  function chapterEnemies(data, info, nodes, save) {
    const league = leagueChapters(data, info.index);
    if (league.length) {
      return league.flatMap(ch => leagueEnemies(data, ch));
    }
    if (nodes && nodes.length) return enemiesFromNodes(data, info, nodes, save);
    return enemiesFromChapter(data, info);
  }
  function enemiesFromNodes(data, info, nodes, save) {
    const cfg = data.cfg;
    const out = [];
    for (const node of nodes) {
      if (node.type === 'gym' && node.gym?.team) {
        const gym = node.gym;
        const maxLv = Math.max(...gym.team.map(t => t[1]));
        const q = gym.ace ?? info.ace;
        const hpMult = cfg.GYM_HP_MULT * (gym.power || 1) * Math.pow(cfg.TEAM_SIZE / Math.max(1, gym.team.length), cfg.GYM_TEAM_EXP);
        for (const [id, lv] of gym.team) {
          out.push({
            id, level: q ? Math.round(lv * q / maxLv) : lv, weight: 3, kind: 'gym',
            source: gym.leader || gym.name, power: gym.power || 1, hpMult,
            damageMult: cfg.GYM_DAMAGE * (gym.power || 1)
          });
        }
      } else if (node.type === 'trainer' && node.team) {
        const power = node.gymTrainer ? (cfg.GYM_TRAINERS?.damage ?? .8) : (node.power ?? 1);
        for (const [id, lv] of node.team) {
          out.push({ id, level: lv, weight: 2, kind: 'trainer', source: node.trainer || node.name, power,
            hpMult: power, damageMult: (cfg.ENEMY_DAMAGE.trainer ?? 1) * power });
        }
      } else if ((node.type === 'wild' || node.type === 'trainer') && (node.pool?.length || node.areas)) {
        if (node.type === 'wild' && roamerFree(save, node.roamer)) {
          const rb = roamerBoss(node.roamer, save, data);
          if (rb) {
            out.push({ id: rb.id, level: rb.level, weight: 40, kind: 'wild', source: node.name, hpMult: rb.hpMult, damageMult: rb.damageMult });
            continue;
          }
        }
        const pool = node.pool?.length ? weightedPool(node.pool) : spawnPool(data, node.areas, save, node);
        const band = node.lv;
        const pPower = node.type === 'trainer'
          ? (node.gymTrainer ? (cfg.GYM_TRAINERS?.damage ?? .8) : (node.power ?? 1)) : 1;
        const crew = node.type === 'trainer' ? trainerCrew(data, save?.adv?.chapter ?? 0, node) : null;
        const rest = crew ? Math.max(0, 1 - crew.share) : 1;
        if (rest) for (const p of pool.values()) {
          out.push({
            id: p.id, level: band ? Math.round((band[0] + band[1]) / 2) : 0,
            weight: Math.max(0.2, p.w / 10 * rest), kind: node.type === 'trainer' ? 'trainer' : 'wild', source: node.name,
            power: pPower, hpMult: pPower, damageMult: (cfg.ENEMY_DAMAGE[node.type] ?? 1) * pPower
          });
        }
        if (crew) {
          const each = crew.share / crew.own.length;
          for (const list of crew.own) for (const p of list) {
            out.push({
              id: p.id, level: band ? Math.round((band[0] + band[1]) / 2) : 0,
              weight: Math.max(0.2, p.w / 10 * each), kind: 'trainer', source: node.name,
              power: pPower, hpMult: pPower, damageMult: (cfg.ENEMY_DAMAGE.trainer ?? 1) * pPower
            });
          }
        }
      } else if (node.type === 'static' && node.id != null) {
        const own = !node.zone && !node.elite && !node.legend && !node.raid;
        const teamSize = cfg.TEAM_SIZE ?? 6;
        const power = own ? (node.power ?? 1) : 1;
        const hpMult = own
          ? (1 + (cfg.ENEMY_HP_PER_ALLY ?? .7) * (teamSize - 1)) * (node.hpPower ?? power) : 1;
        out.push({
          id: node.id, level: node.level ?? 100, weight: own ? (node.chapterBoss ? 4 : 3) : 1,
          kind: 'static', source: node.name, power, hpMult,
          damageMult: (cfg.ENEMY_DAMAGE.static ?? 1) * power
        });
      }
    }
    return out;
  }
  function storyStaticLevel(data, info, step) {
    if (step.level != null) return levelAt(data, info.index, step.level);
    const steps = info.steps;
    const routes = steps.filter(s => s.kind === 'route');
    const at = steps.indexOf(step);
    const prev = at < 0 ? null : steps.slice(0, at).filter(s => s.kind === 'route').pop();
    const band = prev && (prev.lv || routeBand(data, info.index, routes.indexOf(prev), routes.length));
    const ace = aceOf(data, info.index);
    if (band) return ace != null ? Math.min(ace, band[1] + 2) : band[1] + 2;
    return ace ?? levelAt(data, info.index, 50);
  }
  function enemiesFromChapter(data, info) {
    const enemies = [];   // {id, level, weight, kind, source}
    const steps = info.steps;
    const cfg = data.cfg;
    for (const step of steps.filter(s => s.kind === 'gym' && s.team)) {
      const team = step.team;
      const maxLv = Math.max(...team.map(t => t[1]));
      const q = step.ace ?? info.ace;
      const hpMult = cfg.GYM_HP_MULT * (step.power || 1) * Math.pow(cfg.TEAM_SIZE / Math.max(1, team.length), cfg.GYM_TEAM_EXP);
      for (const [id, lv] of team.map(t => [t[0], q ? Math.round(t[1] * q / maxLv) : t[1]]))
        enemies.push({
          id, level: lv, weight: 3, kind: 'gym', source: step.name, power: step.power || 1,
          hpMult, damageMult: cfg.GYM_DAMAGE * (step.power || 1), teamSize: team.length
        });
    }
    for (const step of steps.filter(s => s.kind === 'trainer' && s.team)) {
      const team = step.team;
      const maxLv = Math.max(...team.map(t => t[1]));
      const q = info.ace;
      for (const [id, lv] of (step.scale ? team.map(t => [t[0], Math.round(t[1] * q / maxLv)]) : team))
        enemies.push({
          id, level: lv, weight: 2, kind: 'trainer', source: step.trainer || step.name,
          hpMult: 1, damageMult: cfg.ENEMY_DAMAGE.trainer ?? 1
        });
    }
    const routes = steps.filter(s => s.kind === 'route');
    routes.forEach((step, index) => {
      const band = step.lv || routeBand(data, info.index, index, routes.length);
      if (step.trainers > 0) {
        const crew = trainerCrew(data, info.index, { ...step, lv: band, pool: step.pool && !step.wild ? step.pool : null });
        if (crew) {
          const each = crew.share / crew.own.length;
          for (const list of crew.own) for (const p of list) {
            enemies.push({
              id: p.id, level: band ? Math.round((band[0] + band[1]) / 2) : 0,
              weight: Math.max(0.2, p.w / 10 * each), kind: 'trainer', source: step.name,
              hpMult: 1, damageMult: cfg.ENEMY_DAMAGE.trainer ?? 1
            });
          }
        }
      }
      if (!step.wild) return;
      const pool = spawnPool(data, step.areas, null, step, info.index);
      for (const p of pool.values()) {
        const level = band ? Math.min(cfg.MAX_LEVEL, Math.round((band[0] + band[1]) / 2) + wildLevelBump(data, p.id)) : 0;
        enemies.push({
          id: p.id, level, weight: Math.max(0.2, p.w / 10), kind: 'wild', source: step.name,
          hpMult: 1, damageMult: cfg.ENEMY_DAMAGE.wild ?? 1
        });
      }
    });
    for (const step of steps.filter(s => s.kind === 'static' && s.id != null)) {
      const own = !step.zone && !step.elite && !step.legend && !step.raid;
      const teamSize = cfg.TEAM_SIZE ?? 6;
      const power = own ? (step.power ?? 1) : 1;
      const hpMult = own
        ? (1 + (cfg.ENEMY_HP_PER_ALLY ?? .7) * (teamSize - 1)) * (step.hpPower ?? power) : 1;
      enemies.push({
        id: step.id, level: storyStaticLevel(data, info, step),
        weight: own ? (step.chapterBoss ? 4 : 3) : 1, kind: 'static', source: step.name, power, hpMult,
        damageMult: (cfg.ENEMY_DAMAGE.static ?? 1) * power
      });
    }
    return enemies;
  }
  const KIND_WEIGHT = { wild: 1, trainer: 4, gym: 8, static: 8 };
  function regionHas(data, save, targetId) {
    const base = data.forms?.[targetId]?.base
      ?? (targetId > 10000 ? Math.floor(targetId / 100) : targetId);
    const unlocked = save?.adv?.unlocked ?? 0;
    return (data.regions || []).some(r => r.dex
      && unlocked >= firstChapterOf(data, r.key)
      && base >= r.dex[0] && base <= r.dex[1]);
  }
  function hourPhaseIndex(data, at = Date.now()) {
    const phases = data?.daytime || [];
    const from = k => phases.find(p => p.key === k)?.from;
    const h = new Date(at).getHours();
    return (h >= (from('night') ?? 20) || h < (from('morning') ?? 8)) ? 2
      : h >= (from('day') ?? 10) ? 1 : 0;
  }
  function daytimeIndex(data, save, at = Date.now()) {
    const adv = save?.adv;
    const ch = adv?.chapter != null ? data.chapters?.[adv.chapter] : null;
    return (ch?.day && !(adv.unlocked > adv.chapter)) ? 1 : hourPhaseIndex(data, at);
  }
  function daytimeMatches(data, save, key, at = Date.now()) {
    return !key || (key === 'night') === (daytimeIndex(data, save, at) === 2);
  }
  function parentEdge(data, id) {
    let p = data._prevo;
    if (!p) {
      p = {};
      for (const [from, list] of Object.entries(data.evo || {})) for (const e of list) if (e?.to != null) p[e.to] ??= { from: +from, ...e };
      p[233] ??= { from: 137 }; p[474] ??= { from: 233 };
      p[67801] ??= { from: 677 }; p[68101] ??= { from: 680 };
      data._prevo = p;
    }
    return p[id] ?? null;
  }
  function prevoId(data, id) {
    const from = parentEdge(data, id)?.from;
    return from != null && data.species[from] && !data.species[from].baby ? from : null;
  }
  function topPrevo(data, id) {
    let cur = id;
    for (let i = 0; i < 6; i++) { const p = prevoId(data, cur); if (p == null) break; cur = p; }
    return cur === id ? null : cur;
  }
  function daytimePhase(data, save, area, at = Date.now()) {
    return INDOOR_AREA_RE.test(String(area ?? '')) ? 1 : daytimeIndex(data, save, at);
  }
  function indoorNode(data, node) {
    if (!node) return false;
    if (node.type === 'heal' || node.kind === 'heal' || node.bg === 'pokecenter') return true;
    if (typeof node.indoor === 'boolean') return node.indoor;
    const scene = node.bg && (data.scenes || {})[node.bg];
    if (scene && typeof scene.indoor === 'boolean') return scene.indoor;
    return node.type === 'gift' || node.kind === 'gift' || /^(cave|gym|pokecenter)/.test(String(node.bg || ''))
      || !!(node.areas?.length && node.areas.every(a => INDOOR_AREA_RE.test(String(a))));
  }
  function diurnalSpecies(data, id) {
    const z = data.cfg.TIME_WEIGHTS?.[id];
    if (z) return z[2] < Math.max(z[0], z[1]);
    const rules = data.cfg.CONDITIONAL_WILD?.RULES || [];
    return rules.some(r => (r.when || []).every(w => w === 'morning' || w === 'day')
      && (r.add || []).some(x => (x.id ?? x[0]) === id));
  }
  function spawnRowWeight(data, row, phase, indoor) {
    const id = row.id ?? row[0];
    const base = +(row.pct ?? row[3] ?? 0);
    const z = row.phases ?? (Array.isArray(row) ? row[5] : null);
    if (indoor) return z ? Math.max(...z.map(Number)) : base;
    if (Array.isArray(z)) return +(z[phase] ?? base);
    const m = data.cfg.TIME_WEIGHTS?.[id];
    return m ? base * (m[phase] ?? 1) : base;
  }
  const weightedPool = rows => {
    const out = new Map();
    for (const p of rows || []) { const cur = out.get(p.id) || { id: p.id, w: 0 }; out.set(p.id, cur); cur.w += (p.w ?? 1); }
    return out;
  };
  const legendSp = sp => !!(sp?.legendary || sp?.mythical);
  const isMegaSp = (sp, data) => !!(sp?.mega || data?.forms?.[Number(sp?.id || 0)]?.mega);
  const singleOfId = (id, data) => {
    const n = Number(id || 0);
    if (!n) return null;
    const singles = data?.formSingles;
    if (!singles) return null;
    const base = singles.of?.[n] ?? n;
    return singles.bases?.[base] ? Number(base) : null;
  };
  // 1:1 对齐游戏源码 t.Game.beingOf (jn) / speciesOf (zo)：
  // ① 任意 Mega 统一映射为 'mega'（全模式严格最多 1 只 Mega）；
  // ② 同本体单形态家族（代欧奇希斯/洛托姆/骑拉帝纳/谢米/阿尔宙斯/三云/酋雷姆(普/暗黑/焰白)/美洛耶塔/盖诺赛克特/胡帕）映射为 'single:<base>'（全模式互斥）；
  // ③ 精英/精英联盟/周二传说Mega团战(speciesMode=true)映射为 'sp:<id>'（同种普+闪互斥）；
  // ④ 其余非精英模式(speciesMode=false)映射为 'shiny:<id>' / 'mon:<id>'（同种非single宠允许1普+1闪同队）。
  const teamIdentityKey = (item, data, speciesMode = false) => {
    const mon = item?.mon || item;
    const sp = item?.species || data?.species?.[mon?.id];
    const id = Number(sp?.id ?? mon?.id ?? 0);
    if (!id) return null;
    if (isMegaSp(sp || { id }, data)) return 'mega';
    const sb = singleOfId(id, data);
    if (sb != null) return 'single:' + sb;
    if (speciesMode) return 'sp:' + id;
    return (mon?.shiny ? 'shiny:' : 'mon:') + id;
  };
  const teamApartPair = (idA, idB, data) => {
    const pairs = data?.cfg?.TEAM_APART || [];
    if (!pairs.length) return false;
    const a = Number(idA || 0), b = Number(idB || 0);
    return pairs.some(([h, list]) => (a === h && (list || []).includes(b)) || (b === h && (list || []).includes(a)));
  };
  const baseIdOf = (data, id) => {
    const n = Number(id || 0);
    if (!n) return 0;
    if (data?.forms?.[n]?.base != null) return Number(data.forms[n].base);
    if (n >= 70000) return Math.floor((n - 70000) / 10);
    return n > 10000 ? Math.floor(n / 100) : n;
  };
  const isTuesdayMegaBoss = (zone, data) => {
    const id = Number(zone?.id || 0);
    if (!id || zone?.uncatchable) return false;
    const megas = (typeof state !== 'undefined' && state?.legends?.megas) || [];
    return !!(zone?.mega || isMegaSp(data?.species?.[id], data) || megas.some(m => +m.id === id));
  };
  // 源码验证：t.MegaRaid / t.EventTeam 不存在“与首领同本体禁令”，周二传说 Mega 仅受 elite:1 (maxLegends=1 + speciesOf + maxMegas=1 + TEAM_APART) 约束
  const sameBaseAsBoss = () => false;
  const teamApartConflict = (team, data) => {
    const pairs = data?.cfg?.TEAM_APART || [];
    if (!pairs.length) return false;
    const ids = new Set(team.map(c => Number(c?.species?.id ?? c?.mon?.id ?? c?.id ?? 0)));
    return pairs.some(([a, bs]) => ids.has(a) && (bs || []).some(b => ids.has(b)));
  };
  // 统一全模式队伍合法性校验器（严格对齐 app.c66a5bfb29.js t.Game + t.EventTeam）
  function isTeamLegal(team, data, opts = {}) {
    if (!Array.isArray(team) || !team.length) return false;
    const speciesMode = !!opts.species;
    const maxLegends = opts.maxLegends != null ? opts.maxLegends : Infinity;
    const maxMegas = opts.maxMegas != null ? opts.maxMegas : 1;
    if (opts.maxSize != null && team.length > opts.maxSize) return false;
    const seenUid = new Set();
    const seenKey = new Set();
    const ids = [];
    let legN = 0, megaN = 0;
    for (let i = 0; i < team.length; i++) {
      const item = team[i];
      if (!item) return false;
      const mon = item.mon || item;
      const sp = item.species || data?.species?.[mon.id];
      const uid = mon.uid != null ? String(mon.uid) : null;
      if (uid != null) {
        if (seenUid.has(uid)) return false;
        seenUid.add(uid);
      }
      if (isMegaSp(sp || mon, data)) {
        if (++megaN > maxMegas) return false;
      }
      if (legendSp(sp)) {
        if (++legN > maxLegends) return false;
      }
      const key = teamIdentityKey(item, data, speciesMode);
      if (key != null) {
        if (seenKey.has(key)) return false;
        seenKey.add(key);
      }
      const id = Number(sp?.id ?? mon.id ?? 0);
      for (let j = 0; j < ids.length; j++) {
        if (teamApartPair(id, ids[j], data)) return false;
      }
      ids.push(id);
    }
    return true;
  }
  const legendSpecies = (data, id) => legendSp(data.species?.[id]);
  function weatherEncounterMult(data, weather, id) {
    const row = data.cfg.WEATHER?.TYPES?.[weather];
    const types = data.species[id]?.types || [];
    if (!row || !types.length) return 1;
    return types.reduce((m, t) => m * (row.encounters?.[t] ?? 1), 1);
  }
  function poolHistory(data, chapter) {
    const memo = (data._poolSeen ||= new Map());
    if (memo.has(chapter)) return memo.get(chapter);
    const set = new Set();
    const first = Math.max(0, firstChapterOf(data, regionOf(data, chapter)?.key || 'kanto'));
    for (let ch = first; ch <= chapter; ch++) {
      for (const step of data.chapters?.[ch]?.steps || []) {
        const rows = step.pool?.length ? step.pool
          : step.areas?.length ? spawnRows(data, step.areas, null, ch, step.lv) : [];
        for (const r of rows) set.add(r.id);
      }
    }
    memo.set(chapter, set);
    return set;
  }
  function conditionalWild(data, rows, node, chapter, save, at = Date.now()) {
    const sky = gameStepWeather(data, save, node, at);
    let out = rows.map(r => ({ ...r, w: r.w * weatherEncounterMult(data, sky, r.id) }));
    const cw = data.cfg.CONDITIONAL_WILD;
    if (!cw?.RULES || !node?.bg || !out.length) return out;
    const now = new Set([(data.daytime || [])[daytimeIndex(data, save, at)]?.key, sky]);
    const indoor = indoorNode(data, node);
    const cap = node.dex?.[1] ?? regionOf(data, chapter)?.dex?.[1] ?? 151;
    const allowed = poolHistory(data, chapter);
    const total = out.reduce((a, r) => a + r.w, 0);
    const lo = Math.min(...out.map(r => r.min)), hi = Math.max(...out.map(r => r.max));
    for (const rule of cw.RULES) {
      if (rule.area || rule.place) {
        if (!(rule.area ? (node.areas || []).includes(rule.area) : node.name === rule.place)) continue;
      } else if (indoor || (rule.bg && rule.bg !== node.bg)) continue;
      const live = (rule.when || []).every(k => now.has(k));
      if (live && rule.drop) {
        out = out.map(r => rule.drop.includes(r.id) ? { ...r, w: r.w * (cw.DROP ?? .2) } : r);
      }
      for (const [id, share] of rule.add || []) {
        const rolled = rule.evolve ? topStageAt(data, id, Math.round((lo + hi) / 2), chapter) : id;
        if (rolled > cap || legendSpecies(data, rolled) || data.species[rolled]?.baby) continue;
        if (!(rule.only || allowed.has(rolled))) continue;
        const w = total * share * (live ? 1 : (cw.OFF ?? 0));
        if (w > 0) out.push({ id: rolled, min: lo, max: hi, w });
      }
    }
    return out;
  }
  function zoneKeyOf(step) {
    if (!step) return null;
    if (step.habitat) return step.habitat;
    if (step.areas?.length) return `${step.name}|${step.areas.join('+')}`;
    if (step.species?.length) return `${step.name}|species`;
    return null;
  }
  const zoneMatches = (zone, key) => zone === key || (!!key && key.startsWith(zone + '|'));
  function parisDayIndex(at = Date.now()) {
    const f = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit' });
    const c = Object.fromEntries(f.formatToParts(at).map(p => [p.type, p.value]));
    return Date.UTC(+c.year, c.month - 1, +c.day) / 864e5;
  }
  const parisDayStr = at => new Date(parisDayIndex(at) * 864e5).toISOString().slice(0, 10);
  function safariDayTypeOf(data, at = Date.now()) {
    const types = data?.cfg?.SAFARI_DAYS?.types || [];
    if (!types.length) return null;
    const d = parisDayIndex(at);
    return types[((d % types.length) + types.length) % types.length];
  }
  function safariDay(data, step, at = Date.now()) {
    const sd = data?.cfg?.SAFARI_DAYS;
    return sd && zoneMatches(sd.zone, zoneKeyOf(step))
      ? { active: true, type: safariDayTypeOf(data, at) } : { active: false, type: null };
  }
  function safariFilterHabitat(data, hab, type) {
    const keep = id => (data?.species?.[+id]?.types || []).includes(type);
    const out = {};
    for (const [key, table] of Object.entries(hab || {})) {
      out[key] = table && typeof table === 'object' && !Array.isArray(table) && key !== 'lv'
        ? Object.fromEntries(Object.entries(table).filter(([id]) => keep(id)))
        : table;
    }
    return out;
  }
  function safariFilterPool(data, out, type) {
    for (const id of [...out.keys()]) if (!(data?.species?.[id]?.types || []).includes(type)) out.delete(id);
    return out;
  }
  const seasonKeyOf = at => SEASON_KEYS[Math.floor(parisDayIndex(at) / 3) % 4];
  function formSeasonOf(data, id) {
    const own = data.forms?.[id]?.season;
    if (own) return own;
    const bases = (data._seasonalBase ||= new Set(
      Object.values(data.forms || {}).filter(f => f?.season && f.base != null).map(f => f.base)));
    return bases.has(id) ? 'spring' : null;
  }
  function habitatOf(data, node, at = Date.now()) {
    const key = zoneKeyOf(node);
    const hab = key && data.habitats?.[key];
    if (!hab) return null;
    const day = safariDay(data, node, at);
    return day.active ? safariFilterHabitat(data, hab, day.type) : hab;
  }
  function habitatPool(data, hab, node, chapter, save, areaRows, at = Date.now()) {
    const cfg = data.cfg || {};
    const season = seasonKeyOf(at);
    const live = new Set();
    if (!indoorNode(data, node)) {
      live.add((data.daytime || [])[daytimeIndex(data, save, at)]?.key || 'day');
      live.add(season);
      const sky = gameStepWeather(data, save, node, at);
      if (sky) live.add(sky);
    }
    if (live.has('morning')) live.add('day');
    const formSeason = id => (season && formSeasonOf(data, +id)) ? season : null;
    const hours = data.formHours || null;
    const hourPhase = hours && (data.daytime || []).length
      ? (((data.daytime || [])[daytimeIndex(data, save, at)]?.key || 'day') === 'night' ? 'night' : 'day')
      : null;
    const condOn = (cond, id) => live.has(cond)
      || (SEASON_KEYS.includes(cond) && cond === formSeason(id))
      || (!!hourPhase && cond === hourPhase && hours[+id] != null);
    const base = hab.base || {};
    const weight = { ...base };
    const when = {}, drop = new Set(), blocked = new Set();
    const gifts = save?.adv?.gifts || {};
    for (const [cond, table] of Object.entries(hab))
      if (cond.startsWith('quest:') && !gifts[cond.slice(6)] && table)
        for (const key of Object.keys(table)) blocked.add(+key);
    for (const [cond, table] of Object.entries(hab)) {
      if (cond === 'base' || cond === 'lv' || cond === 'allow' || cond.startsWith('quest:')
        || !table || typeof table !== 'object') continue;
      for (const [key, x] of Object.entries(table)) {
        const id = +key, cur = base[id] || 0;
        if (cur > 0) {
          if ((cond === 'night' || cond === 'day') && x === 0) when[id] = [cond === 'night' ? 'day' : 'night'];
        } else if (x > 0) (when[id] ||= []).push(cond);
        if (!condOn(cond, id)) continue;
        if (x === 0) drop.add(id);
        weight[id] = cur > 0 ? weight[id] * x / cur : x;
      }
    }
    const listed = {};
    for (const cond of SEASON_KEYS) for (const [key, x] of Object.entries(hab[cond] || {}))
      if (x > 0) (listed[key] ||= []).push(cond);
    const now = SEASON_KEYS.find(k => live.has(k));
    for (const [key, list] of Object.entries(listed)) {
      when[key] = list;
      const act = now || formSeason(key);
      if (act && !list.includes(act)) drop.add(+key);
    }
    for (const id of drop) weight[id] = 0;
    const cap = regionOf(data, chapter)?.dex?.[1] ?? 151;
    const band = node?.lv || bandOf(data, chapter);
    const plain = areaRows.filter(r => !stageDepth(data, r.id));
    const src = plain.length ? plain : areaRows;
    const lo = src.length ? Math.min(...src.map(r => r.min)) : band?.[0] ?? 2;
    const hi = src.length ? Math.max(...src.map(r => r.max)) : band?.[1] ?? 5;
    const levels = id => {
      const rows = areaRows.filter(r => r.id === id);
      const bump = hab.lv?.[id] ?? stageDepth(data, id) * (cfg.WILD_EVOLVED_LEVELS || 0);
      const top = n => Math.min(cfg.MAX_LEVEL ?? 100, n);
      return rows.length
        ? { min: top(Math.min(...rows.map(r => r.min)) + bump), max: top(Math.max(...rows.map(r => r.max)) + bump) }
        : { min: top(lo + bump), max: top(hi + bump) };
    };
    const allow = hab.allow || [];
    const ok = id => (id <= cap || (UNOWN_IDS.includes(id) && cap >= 201)
      || (!!data.forms?.[id] && baseOfSim(data, id) <= cap))
      && !legendSpecies(data, id) && (!data.species[id]?.baby || allow.includes(id));
    const out = new Map();
    for (const [key, w] of Object.entries(weight)) {
      const id = +key;
      if (!(w > 0) || !ok(id) || blocked.has(id)) continue;
      const row = { id, ...levels(id), w, when: when[key] };
      for (let e = parentEdge(data, row.id);
        e?.level > 1 && data.species[e.from] && !data.species[e.from].baby && levels(row.id).max < e.level;
        e = parentEdge(data, row.id)) Object.assign(row, { id: e.from }, levels(e.from));
      const cur = out.get(row.id);
      if (!cur) { out.set(row.id, row); continue; }
      cur.w += row.w;
      cur.min = Math.min(cur.min, row.min);
      cur.max = Math.max(cur.max, row.max);
      cur.when = cur.when && row.when ? [...new Set([...cur.when, ...row.when])] : undefined;
    }
    return out;
  }
  function spawnRows(data, areas, save, chapter = save?.adv?.chapter ?? 0, lv = null) {
    const rows = [];
    for (const area of areas || []) {
      const table = data.enc?.[area];
      if (!Array.isArray(table)) continue;
      const allStatic = table.every(r => /static/.test(String(r.method ?? r[4] ?? '')));
      const phase = daytimePhase(data, save, area), indoor = INDOOR_AREA_RE.test(String(area));
      for (const row of table) {
        const id = row.id ?? row[0];
        const how = String(row.method ?? row[4] ?? '');
        if ((row.max ?? row[2] ?? 0) >= 100 || !data.species[id]) continue;
        if (SPECIAL_ENCOUNTER_RE.test(how) && !ANY_SPAWN_METHOD_RE.test(how) && !(allStatic && /static/.test(how))) continue;
        if (legendSpecies(data, id) || data.species[id].baby) continue;
        let w = spawnRowWeight(data, row, phase, indoor);
        if (!w) continue;
        const walk = /walk/.test(how);
        if (/rod/.test(how) && !walk && !/surf/.test(how)) w *= .15;
        else if (/surf/.test(how) && !walk) w *= .5;
        else if (RARE_ENCOUNTER_RE.test(how) && !walk) w *= .25;
        const band = lv;
        rows.push({
          id, w,
          min: band ? +band[0] : levelAt(data, chapter, +(row.min ?? row[1] ?? 0)),
          max: band ? +band[1] : levelAt(data, chapter, +(row.max ?? row[2] ?? 0)),
        });
      }
    }
    const seen = new Set(rows.map(r => r.id));
    const extra = [];
    for (const r of rows) {
      const p = topPrevo(data, r.id);
      if (p == null || seen.has(p) || legendSpecies(data, p)) continue;
      seen.add(p); r.w /= 2; extra.push({ ...r, id: p });
    }
    return rows.concat(extra);
  }
  function spawnPool(data, areas, save, node = null, chapter = save?.adv?.chapter ?? 0, at = Date.now()) {
    const rows = spawnRows(data, areas, save, chapter, node?.lv);
    const target = node ? (node.ch == null ? { ...node, ch: chapter } : node) : { areas };
    if (node) {
      const hab = habitatOf(data, node, at);
      if (hab) {
        const pool = habitatPool(data, hab, target, chapter, save, rows, at);
        if (pool.size) return pool;
      }
    }
    const out = new Map();
    for (const r of conditionalWild(data, rows, target, chapter, save, at)) {
      const cur = out.get(r.id) || { id: r.id, w: 0, min: r.min, max: r.max };
      out.set(r.id, cur); cur.w += r.w;
    }
    const day = safariDay(data, node, at);
    return day.active ? safariFilterPool(data, out, day.type) : out;
  }
  function encShare(data, id) {
    if (!data._share) {
      const share = {};
      for (const habitat of Object.values(data.habitats || {})) {
        if (!habitat?.base) continue;
        const groups = [habitat.base];
        for (const [k, v] of Object.entries(habitat))
          if (k !== 'base' && k !== 'lv' && !k.startsWith('quest:') && v) groups.push({ ...habitat.base, ...v });
        for (const g of groups) {
          const total = Object.values(g).reduce((a, b) => a + (typeof b === 'number' ? b : 0), 0);
          if (total <= 0) continue;
          for (const key of Object.keys(g)) {
            const head = baseOfSim(data, +key);
            const n = g[head] ?? 0;
            if (!(n > 0)) continue;
            const pct = 100 * n / total;
            if (pct > (share[head] || 0)) share[head] = pct;
          }
        }
      }
      data._share = share;
    }
    return data._share[id] ?? 0;
  }
  function candyFamily(data, id) {
    if (!data._kids) {
      const kids = {};
      for (const [from, list] of Object.entries(data.evo || {})) for (const e of list)
        if (e?.to != null && data.species[e.to]) (kids[+from] ||= []).push(e.to);
      data._kids = kids;
    }
    let head = id;
    const guard = new Set([id]);
    for (let from = prevoId(data, head); from != null && !guard.has(from); from = prevoId(data, head))
      { guard.add(from); head = from; }
    const out = [];
    const walk = x => {
      out.push(x);
      for (const c of data._kids[x] || [])
        if (data.species[c] && !legendSp(data.species[c]) && !data.species[c].mega) walk(c);
    };
    walk(head);
    return out;
  }
  const bstOf = (data, id) => Object.values(data.species[id]?.stats || {}).reduce((a, b) => a + (b || 0), 0);
  const megaFloorCache = new WeakMap();
  function megaFloorByBase(data) {
    let m = megaFloorCache.get(data);
    if (!m) {
      m = new Map();
      for (const sp of Object.values(data.species)) {
        if (!sp.mega) continue;
        const b = data.forms?.[sp.id]?.base ?? sp.base;
        const bs = b != null ? data.species[b] : null;
        if (bs && !legendSp(bs)) m.set(b, Math.max(m.get(b) || 0, bstOf(data, sp.id) >= 600 ? 2 : 1));
      }
      megaFloorCache.set(data, m);
    }
    return m;
  }
  const megaBaseOf = (data, id) => data.forms?.[id]?.base ?? data.species?.[id]?.base ?? null;
  function tradeTier(data, id, cache = new Map()) {
    if (cache.has(id)) return cache.get(id);
    const sp = data.species[id];
    if (!sp) { cache.set(id, 0); return 0; }
    let o;
    const Fe = baseOfSim(data, id);
    if (Fe != null && Fe !== id && !sp.mega && data.species[Fe]) o = tradeTier(data, Fe, cache);
    else if (sp.unique) o = 4;
    else if (sp.mega) {
      const mb = megaBaseOf(data, id);
      const bs = mb != null ? data.species[mb] : null;
      o = bs && !legendSp(bs)
        ? Math.max(bstOf(data, id) >= 600 ? 2 : 1, Math.min(3, tradeTier(data, mb, cache)))
        : 5;
    } else if (legendSp(sp)) o = 3;
    else {
      o = sp.captureRate <= 45 ? 2 : sp.captureRate <= 120 ? 1 : 0;
      if (sp.baby) {
        const nexts = (data.evo[id] || []).map(e => e.to).filter(to => data.species[to]);
        if (nexts.length) o = Math.min(o, ...nexts.map(to => tradeTier(data, to, cache)));
      }
      if (!sp.baby) {
        let share = encShare(data, id);
        for (let p = prevoId(data, id); p != null; p = prevoId(data, p)) share = Math.max(share, encShare(data, p));
        const lineTier = share >= 15 ? 0 : share >= 5 ? 1 : 2;   // Js
        const best = Math.max(bstOf(data, id), Math.max(...candyFamily(data, id).map(x => bstOf(data, x))) - 100);
        const statTier = best >= 500 ? 2 : best >= 400 ? 1 : 0;  // wn
        o = lineTier + statTier >= 3 ? 2 : lineTier + statTier === 2 ? 1 : 0;
        const d = prevoId(data, id);
        if (d != null) o = Math.max(o, 1, Math.min(2, tradeTier(data, d, cache)));
        o = Math.max(o, data.cfg.TIER_MIN?.[id] ?? 0, megaFloorByBase(data).get(id) ?? 0);
      }
    }
    cache.set(id, o);
    return o;
  }
  const megaCtxCache = new WeakMap();
  function megaTargets(data, save, mon) {
    const gems = data.megaGems || [];
    if (!gems.length || !save || !mon) return [];
    let ctx = megaCtxCache.get(save);
    if (!ctx) {
      ctx = {
        away: awayUids(save),
        owned: new Set((save.mons || []).filter(m => data.species[m.id]?.mega)
          .map(m => `${m.id}:${m.shiny ? 's' : 'g'}`)),
        zoneRegion: Object.fromEntries((data.megas || []).map(z => [z.id, z.region || 'kalos'])),
      };
      megaCtxCache.set(save, ctx);
    }
    if (ctx.away.has(mon.uid)) return [];
    const inv = save.mega?.[mon.shiny ? 's' : 'g'] || {};
    const out = [];
    for (const g of gems) {
      const sp = data.species[g.mega];
      if (!sp?.mega || baseOfSim(data, g.mega) !== mon.id) continue;
      if (!canUseForRegion(save, mon, ctx.zoneRegion[g.mega] || 'kalos')) continue;
      const slot = inv[g.key];
      if (!(Array.isArray(slot) ? Math.max(0, Math.floor(+slot[0] || 0)) : 0)) continue;   // no stone ready
      if (ctx.owned.has(`${g.mega}:${mon.shiny ? 's' : 'g'}`)) continue;                    // already owned
      out.push(g.mega);
    }
    return out;
  }
  const pityRate = (base, dry, from, step) => Math.min(1, base + Math.max(0, (dry || 0) + 2 - from) * step);
  const gemWildFrom = (wp, rate) => (wp?.FROM?.[+rate] != null ? wp.FROM[+rate] : Math.round(1.5 / (rate || 0)));
  function megaStoneSources(data, save) {
    const ms = data.megaStones;
    if (!ms) return [];
    const rows = new Map();
    const row = key => {
      let r = rows.get(key);
      if (!r) {
        const gem = (data.megaGems || []).find(g => g.key === key) || null;
        r = { key, mega: gem?.mega ?? null, base: gem ? baseOfSim(data, gem.mega) : null,
          ready: 0, used: 0, sReady: 0, sUsed: 0, pending: null, tries: 0, cool: 0,
          wild: null, spot: null, raid: null, rank: null, egg: null, tower: null, hatch: null, mine: null, push: null, legend: false };
        rows.set(key, r);
      }
      return r;
    };
    for (const [id, key] of Object.entries(ms.legendStones || {})) {
      const r = row(key);
      r.mega = +id; r.base = baseOfSim(data, +id); r.legend = true;
    }
    for (const w of ms.wild || []) {
      const keys = Array.isArray(w.gem) ? w.gem : [w.gem];
      const tag = w.tag || keys[0];
      for (const key of keys) {
        const r = row(key);
        r.wild = { fam: w.fam || [], rate: w.rate, when: w.when || null, at: w.at || null, tag, keys };
      }
    }
    for (const sp of ms.spots || []) {
      const r = row(sp.gem);
      r.spot = { at: sp.at, when: sp.when || null, team: sp.team || [], rate: ms.spotRate, every: ms.spotEvery };
    }
    for (const rd of data.megaRaids || []) {
      const r = row(rd.key);
      const ch = (data.chapters || []).findIndex(c => (c.reg || 'kanto') === rd.reg && c.name === rd.chapter);
      r.raid = { reg: rd.reg, chapter: rd.chapter, ch: ch < 0 ? null : ch, at: rd.at || [], when: rd.when || null,
        power: rd.power, hp: rd.hp, gem: rd.gem, shiny: !!rd.shiny, trainer: rd.trainer || null };
    }
    for (const [id, key] of Object.entries(ms.rank || {})) {
      const r = row(key);
      r.rank = { species: +id, rankMax: ms.rankMax };
    }
    if (ms.eggSpecies != null) row('kangaskhanite').egg = { species: ms.eggSpecies };
    if (ms.tower) {
      const r = row(ms.tower.key);
      r.tower = { floor: ms.tower.floor, shiny: ms.tower.shiny };
    }
    if (ms.hatchSpecies != null) row('audinite').hatch = { species: ms.hatchSpecies, need: ms.hatchNeed };
    for (const key of (ms.cave && ms.cave.KEYS) || []) {
      const r = row(key);
      r.mine = { rate: ms.cave.RATE };
    }
    if (ms.push) row(ms.push.key).push = { every: ms.push.every, mc: null };
    const inv = save?.mega || {};
    const battles = Math.max(0, Math.floor(+save?.stats?.battles || 0));
    for (const [key, r] of rows) {
      const g = Array.isArray(inv.g?.[key]) ? inv.g[key] : [0, 0];
      const s = Array.isArray(inv.s?.[key]) ? inv.s[key] : [0, 0];
      r.ready = Math.max(0, Math.floor(+g[0] || 0)); r.used = Math.max(0, Math.floor(+g[1] || 0));
      r.sReady = Math.max(0, Math.floor(+s[0] || 0)); r.sUsed = Math.max(0, Math.floor(+s[1] || 0));
      if (key in (inv.wait || {})) r.pending = inv.wait[key] ? true : null;
      r.tries = Math.max(0, Math.floor(+inv.n?.[r.wild?.tag || key] || 0));
      const held = k => {
        const g = Array.isArray(inv.g?.[k]) ? inv.g[k] : null, s = Array.isArray(inv.s?.[k]) ? inv.s[k] : null;
        return (g ? +g[0] + +g[1] > 0 : false) || (s ? +s[0] + +s[1] > 0 : false);
      };
      if (r.wild && ms.wildPity) {
        const tag = r.wild.tag, nd = inv.nd || {};
        const any = (r.wild.keys || [key]).some(held);
        const dry = tag in nd ? Math.max(0, Math.floor(+nd[tag] || 0)) : any ? 0 : r.tries;
        const wp = ms.wildPity;
        r.wild.count = dry;
        r.wild.from = gemWildFrom(wp, r.wild.rate);
        r.wild.step = wp.STEP;
        r.wild.rateNow = pityRate(r.wild.rate, dry, r.wild.from, wp.STEP);
      }
      if (r.spot) {
        const last = Math.max(0, Math.floor(+inv.qb?.[key] || 0));
        r.cool = Math.max(0, r.spot.every - Math.max(0, battles - last));
        const has = Object.prototype.hasOwnProperty.call(inv.qd || {}, key);
        const any = r.ready + r.used > 0 || r.sReady + r.sUsed > 0;
        const n = has ? Math.max(0, Math.floor(+inv.qd[key] || 0))
          : any ? 0 : Math.max(0, Math.floor(+inv.q?.[key] || 0));
        const P = ms.spotPity || { FROM: 35, STEP: 0.005 };
        r.spot.count = n;
        r.spot.visits = Math.max(0, Math.floor(+inv.q?.[key] || 0));
        r.spot.rate = pityRate(ms.spotRate ?? 0.01, n, P.FROM, P.STEP);
      }
      if (r.mine) {
        const und = save?.under || {}, sd = und.stoneDry;
        const any = ((ms.cave && ms.cave.KEYS) || []).some(held);
        const dry = Number.isFinite(sd) ? Math.max(0, Math.floor(sd))
          : any ? 0 : Math.max(0, (+(Array.isArray(und.opened) ? und.opened[4] : 0) || 0) - 1);
        const P = ms.cave && ms.cave.PITY;
        r.mine.count = P ? dry : null;
        r.mine.from = P ? P.FROM : null;
        r.mine.step = P ? P.STEP : null;
        r.mine.rateNow = P ? pityRate(ms.cave.RATE, dry, P.FROM, P.STEP) : null;
      }
      if (r.hatch) {
        const au = Array.isArray(inv.au) ? inv.au : [0, 0];
        r.hatch.n = [Math.max(0, Math.floor(+au[0] || 0)), Math.max(0, Math.floor(+au[1] || 0))];
      }
      if (r.push) {
        const mc = save?.casino?.push?.mc;
        r.push.mc = mc == null ? null : Math.max(0, Math.floor(+mc || 0));
      }
    }
    return [...rows.values()];
  }
  const MEGA_THREAT_RUNS = 200;
  const MEGA_RAID_ZONE_BASE = 9e6;
  const mraidByBoss = (data, id) => (data?.megaRaids || []).find(r => +r.mega === +id) || null;
  function megaRaidZone(rd, save, data, shiny) {
    const MC = data.cfg?.MEGA_CHAPTER || {};
    return { id: rd.mega, level: roamLevel(save, data),
      hp: rd.hp ?? MC.HP, power: rd.power ?? MC.POWER, region: rd.reg,
      ...(shiny ? { shiny: true } : {}),
      uncatchable: true,
      dmgMult: data.cfg?.ENEMY_DAMAGE?.wild ?? 1 };
  }
  function adventureTeam(save) {
    const road = save?.road;
    if (road && road.length) return road;
    if (save?.team && save.team.length) return save.team;
    return save?.link?.stash?.team || [];
  }
  const MRAID_LOOKBACK = 16;                          // the game's j loop stops after 16 slots
  const MRAID_LOOKAHEAD = 24;                         // one weather slot per hour, so 24 = 一天
  const weatherSlotOf = (data, at = Date.now()) => Math.floor(at / (data?.cfg?.WEATHER?.SLOT_MS ?? 36e5));
  function mraidParity(data, key, slot) {
    const ev = data?.cfg?.MEGA_CHAPTER?.EVENT ?? .075;
    let j = 0;
    for (; j < MRAID_LOOKBACK && wHash('mraid:' + key + '|' + (slot - j)) < ev; j++);
    return j % 2 === 1;
  }
  function megaRaidUnlocked(data, save) {
    const kalos = (data?.regions || []).find(r => r.key === 'kalos');
    if (!kalos || kalos.wip) return false;
    const chs = data?.chapters || [];
    const list = chs.map((c, i) => (c.reg || 'kanto') === 'kalos' ? i : -1).filter(i => i >= 0);
    if (!list.length) return false;                   // the game needs a non-empty chapter list
    const league = list.filter(i => chs[i]?.league);
    return (save?.adv?.unlocked ?? -1) > Math.max(...(league.length ? league : list));
  }
  function mraidGemOf(MC, rd, dry, shiny) {
    const base = rd.gem ?? MC.GEM, P = MC.PITY;
    if (rd.gem != null || !P) return base;
    const n = (shiny ? dry?.s : dry?.n) || 0;
    return pityRate(base, n, shiny ? P.SHINY_FROM : P.FROM, shiny ? P.SHINY_STEP : P.STEP);
  }
  const MRAID_NATURAL_WEATHERS = ['rain', 'snow'];
  function mraidRoamCoversSlot(data, save, slot) {
    const X = save?.buffs?.roam;
    if (!X || (X.side === 'from' && save?.link?.side === 'to')) return false;
    const slotMs = data?.cfg?.WEATHER?.SLOT_MS ?? 36e5;
    const t0 = slot * slotMs, t1 = t0 + slotMs;
    const stackMs = (data?.cfg?.BUFF_STACK ?? 8) * (data?.cfg?.BUFF_MIN ?? 60) * 6e4;
    const spans = [[X.at ?? ((X.until || 0) - stackMs), X.until || 0]];
    if (Array.isArray(X.was) && X.was.length >= 2) spans.push(X.was);
    return spans.some(q => q && q[0] < t1 && q[1] > t0);
  }
  function mraidBaseAt(data, save, rd, ch, step, slot) {
    if (mraidParity(data, rd.key, slot)) return true;
    if (rd.when && MRAID_NATURAL_WEATHERS.includes(rd.when) && step && ch >= 0) {
      const slotMs = data?.cfg?.WEATHER?.SLOT_MS ?? 36e5;
      return weatherAt(data, save, { ch, step }, slot * slotMs) === rd.when;
    }
    return false;
  }
  function mraidActiveAt(data, save, rd, ch, step, slot) {
    return mraidBaseAt(data, save, rd, ch, step, slot)
      || (mraidBaseAt(data, save, rd, ch, step, slot - 1) && mraidRoamCoversSlot(data, save, slot - 1));
  }
  function megaRaidBoard(data, save, at = Date.now()) {
    const raids = data?.megaRaids || [];
    if (!raids.length) return [];
    const W = data.cfg?.WEATHER || {}, MC = data.cfg?.MEGA_CHAPTER || {};
    const slotMs = W.SLOT_MS ?? 36e5, slot = weatherSlotOf(data, at);
    const inv = save?.mega || {}, winOf = inv.r || {}, shinyOf = inv.s || {}, dryOf = inv.dry || {};
    const ownedPlain = k => (inv.g?.[k] || []).reduce((a, n) => a + (+n || 0), 0) > 0;
    const roamUntil = +(save?.buffs?.roam?.until || 0);
    const sig = [slot, save?.adv?.unlocked ?? -1, (save?.adv?.badges || []).length, roamUntil,
      Object.keys(winOf).map(k => k + ':' + (+winOf[k] || 0)).sort().join(','),
      Object.keys(shinyOf).filter(k => (shinyOf[k] || []).some(n => (+n || 0) > 0)).sort().join(','),
      Object.keys(dryOf).filter(k => dryOf[k]).map(k => k + ':' + (+dryOf[k]?.n || 0) + '/' + (+dryOf[k]?.s || 0)).sort().join(','),
      Object.keys(winOf).filter(ownedPlain).sort().join(','),
      MC.EVENT ?? .075, JSON.stringify(MC.PITY || null), raids.length].join('#');
    if (state.mraidBoard && state.mraidBoard.sig === sig) return state.mraidBoard.rows;
    const open = megaRaidUnlocked(data, save);
    const chs = data.chapters || [];
    const rows = raids.map(rd => {
      const ch = chs.findIndex(c => (c.reg || 'kanto') === rd.reg && c.name === rd.chapter);
      const step = ch >= 0 ? (chs[ch]?.steps || []).find(s => (s.kind === 'route' || !rd.when) && (rd.at || []).includes(s.name)) : null;
      const unlocked = ch >= 0 && ch <= (save?.adv?.unlocked ?? -1);
      const got = !!rd.shiny && (shinyOf[rd.key] || []).some(n => (+n || 0) > 0);
      const can = open && unlocked && !got;
      const live = can && mraidActiveAt(data, save, rd, ch, step, slot);
      const rowapExt = live && !mraidBaseAt(data, save, rd, ch, step, slot);
      let extraSlots = 0;
      if (live) {
        while (extraSlots < 12 && mraidActiveAt(data, save, rd, ch, step, slot + extraSlots + 1)) extraSlots++;
      }
      let next = null, day = 0, prev = live;
      for (let k = 1; k <= MRAID_LOOKAHEAD; k++) {
        const on = can && mraidActiveAt(data, save, rd, ch, step, slot + k);
        if (on) day++;
        if (on && !prev && next == null) next = (slot + k) * slotMs;
        prev = on;
      }
      const wins = Math.max(0, Math.floor(+winOf[rd.key] || 0));
      const dry = dryOf[rd.key] || { n: wins, s: Math.floor(wins * (MC.SHINY ?? .1)) };
      const side = !!rd.shiny || ownedPlain(rd.key);
      return {
        key: rd.key, mega: rd.mega, reg: rd.reg, chapter: rd.chapter, ch, zone: (rd.at || [])[0] || '',
        when: rd.when || null, power: rd.power ?? MC.POWER, hp: rd.hp ?? MC.HP,
        gem: mraidGemOf(MC, rd, dry, side), gemBase: rd.gem ?? MC.GEM, gemShiny: mraidGemOf(MC, rd, dry, true),
        flat: rd.gem != null || !MC.PITY,
        dry, side, shiny: !!rd.shiny, trainer: rd.trainer || null,
        wins, got, open, unlocked, can, live, rowapExt,
        until: (slot + 1 + extraSlots) * slotMs, next, day,
      };
    }).sort((a, b) => (b.live ? 1 : 0) - (a.live ? 1 : 0)
      || (a.next == null) - (b.next == null) || (a.ch < 0 ? 1e9 : a.ch) - (b.ch < 0 ? 1e9 : b.ch));
    state.mraidBoard = { sig, rows };
    return rows;
  }
  function megaContentOpen(data) {
    const kalos = (data?.regions || []).find(r => r.key === 'kalos');
    return !!kalos && !kalos.wip;
  }
  function megaGemMenuLocked(save) {
    const loc = typeof location === 'undefined' ? null : location;
    if (!loc) return false;
    const local = /^(localhost|127\.0\.0\.1)$/.test(loc.hostname || '');
    const preview = loc.hostname === 'kalos.pokecatch-online.pages.dev'
      || (local && /[?&]kpre\b/.test(loc.search || ''));
    if (local || preview) return false;
    return !openRegionKeys(save).has('kalos');
  }
  function megaRaidLocalHost() {
    const loc = typeof location === 'undefined' ? null : location;
    if (!loc) return false;
    const host = loc.hostname || '';
    return /^(localhost|127\.0\.0\.1|\[::1\])$/.test(host) || host === 'kalos.pokecatch-online.pages.dev';
  }
  const parisWeekday = at => (parisDayIndex(at) + 4) % 7;
  function megaTuesdayInfo(data, save, at = Date.now(), raw = dayFile()) {
    const T = data?.megaTuesday;
    if (!T || !(T.bosses || []).length) return null;
    const MR = data.cfg?.MEGA_RAID || {};
    const local = megaRaidLocalHost();
    const released = megaContentOpen(data);
    const beaten = megaRaidUnlocked(data, save);
    const ignore = !!(save?.megaRaid?.ignoreLock);
    const wd = Number.isInteger(T.weekday) ? T.weekday : 2;
    const n = T.bosses.length;
    const weekIdx = parisDayIndex(at) - ((parisWeekday(at) - wd + 7) % 7);
    const anchorIdx = /^\d{4}-\d{2}-\d{2}$/.test(T.anchor || '') ? Date.parse(T.anchor + 'T00:00:00Z') / 864e5 : null;
    const step = anchorIdx == null ? null : Math.round((weekIdx - anchorIdx) / 7);
    const pickAt = k => step == null ? null : T.bosses[(((step + k) % n) + n) % n];
    let ends = null, cur = at;
    for (let k = 0; k < 9 && ends == null; k++) {
      if (parisWeekday(cur) === wd) ends = parisDayEnds(cur);
      else cur = parisDayEnds(cur);
    }
    const keyAt = k => new Date((weekIdx + 7 * k) * 864e5).toISOString().slice(0, 10);
    const file = freshDayFile(raw, at);
    const bossOf = (node, key) => {
      if (!node || node.week !== key) return null;
      const b = +node.boss;
      return T.bosses.includes(b) ? b : null;
    };
    return {
      local, released, beaten, ignore, on: !!MR.ON || local, rewards: MR.REWARDS || null,
      unlocked: (!!MR.ON || local) && released && (beaten || ignore || local),
      weekday: wd, bosses: T.bosses, anchor: T.anchor || null,
      weekKey: keyAt(0), today: parisWeekday(at) === wd, ends,
      guess: pickAt(0),
      official: bossOf(file?.mega, keyAt(0)),
      nextKey: keyAt(1), nextGuess: pickAt(1), nextOfficial: bossOf(file?.megaNext, keyAt(1)),
    };
  }
  function freshDayFile(f, at = Date.now()) {
    return f && f.v === 1 && f.day === parisDayStr(at) ? f : null;
  }
  function megaTuesdayRow(data, save, id) {
    const rec = save?.elite?.[id] || null;
    const tiers = (data?.cfg?.ELITE?.TIERS || [1, 2, 3, 4, 5]).length;
    const best = Math.max(0, Math.min(tiers, +((rec?.r ? rec.r.t : rec?.t) || 0)));
    const caught = !!rec?.cx?.caught;
    const stage = caught ? 3 : best >= tiers ? 2 : 0;
    const zone = (data?.legends?.megas || []).find(z => z.id === id) || null;
    return { id, best, stage, caught, zone, base: zone?.base ?? null,
      hasBase: zone ? ownsSpecies(save, zone.base) : null,
      next: best < tiers ? best + 1 : stage === 2 ? tiers + 1 : 0 };
  }
  function evolvedBranches(data, save, mon, cap) {
    const out = [];
    const seen = new Set([mon.id]);
    const partyIds = new Set((save.team || []).map(u => monByUid(save, u)?.id).filter(Boolean));
    const flip = data.cfg.FLIP_EVOLUTIONS || {};
    const sky = gameStepWeather(data, save, save?.adv?.nodes?.[save?.adv?.node], Date.now());
    const walk = (id, uid, depth) => {
      if (depth > 4) return;
      const chain = data.evo[id] || [];
      const levelOk = chain.filter(e => e.level != null && !flip[e.to] && e.level <= cap
        && daytimeMatches(data, save, data.cfg.TIME_EVOLUTIONS?.[e.to])
        && (!e.party || partyIds.has(e.party))
        && (!e.weather || e.weather.includes(sky))
        && regionHas(data, save, e.to));
      const picks = levelOk.length > 1 ? [levelOk[[...uid].reduce((d, w) => d * 31 + w.charCodeAt(0) >>> 0, 7) % levelOk.length]] : levelOk;
      for (const e of picks) {
        if (seen.has(e.to) || !data.species[e.to]) continue;
        seen.add(e.to); out.push(e.to);
        walk(e.to, uid, depth + 1);
      }
      for (const e of chain) {
        if (e.item == null || seen.has(e.to) || !data.species[e.to] || flip[e.to]) continue;
        const owned = (save.items?.[e.item] ?? 0) > 0
          || (e.item === 'link-cable' && (save.money ?? 0) >= (data.cfg.LINK_CABLE_PRICE ?? 5e5));
        if (owned && regionHas(data, save, e.to) && daytimeMatches(data, save, data.cfg.TIME_EVOLUTIONS?.[e.to])) {
          seen.add(e.to); out.push(e.to);
          walk(e.to, uid, depth + 1);
        }
      }
      for (const mid of megaTargets(data, save, { ...mon, id })) {
        if (seen.has(mid)) continue;
        seen.add(mid); out.push(mid);
      }
    };
    walk(mon.id, mon.uid, 0);
    out.push(mon.id);
    return out;
  }
  function projectCandidates(eng, data, save, level, opts = {}) {
    return withPinnedSave(save, () => projectCandidatesRaw(eng, data, save, level, opts));
  }
  const fightRankOf = (rank, tier, cfg) => {
    const r = Math.max(0, +rank || 0);
    const t = Math.max(0, Math.floor(+tier || 0));
    return (t > 0 && r > t) ? t + (r - t) * (cfg?.ELITE?.OVER ?? 0) : r;
  };
  function projectCandidatesRaw(eng, data, save, level, opts = {}) {
    const away = awayUids(save, opts);
    const only = opts.only ? new Set(opts.only) : null;
    const usable = m => opts.anyRegion || (opts.region
      ? canUseForRegion(save, m, opts.region) : canJoinTeam(save, m));
    const cands = save.mons.filter(m => !away.has(m.uid) && data.species[m.id]
      && (!only || only.has(m.uid)) && usable(m));
    const branchesOf = opts.branches === false ? (c => [c.id]) : (c => evolvedBranches(data, save, c, level));
    return cands.flatMap(c => branchesOf(c).map(sid => {
      const sp = data.species[sid];
      const effRank = opts.eliteTier > 0 ? fightRankOf(c.rank, opts.eliteTier, data.cfg) : (c.rank || 0);
      const base = { id: sp.id, shiny: c.shiny, status: c.status, types: sp.types, owned: true,
        ...(effRank > 0 ? { rank: effRank } : {}), ...(c.taste ? { taste: c.taste } : {}),
        ...(c.ban?.length ? { ban: c.ban } : {}),
        ...(opts.noHpBoost ? { noHpBoost: true } : {}),
        ...(typeof c.statMult === 'number' && c.statMult !== 1 ? { statMult: c.statMult } : {}),
        ...(c.hpMult ? { hpMult: c.hpMult } : {}) };
      const proj = { ...base, level: opts.realLevel ? (c.level ?? level) : level };
      const hp = eng.maxHp(proj);
      const hpCur = c.hp != null ? Math.min(c.hp, hp) : hp;
      return { mon: c, base, proj, species: sp, hp, hpCur };
    }));
  }
  function scoreCandidates(eng, data, enemies, candidates, level, fullHp = false) {
    return withPinnedSave(null, () => scoreCandidatesRaw(eng, data, enemies, candidates, level, fullHp));
  }
  function scoreCandidatesRaw(eng, data, enemies, candidates, level, fullHp = false) {
    const enemyList = enemies.map(e => {
      const types = data.species[e.id]?.types || [];
      const proj = { id: e.id, level: e.level, types, ...(e.statMult ? { statMult: e.statMult } : {}) };
      return {
        ...e, proj, types,
        hp: eng.maxHp(proj),
        weight: (KIND_WEIGHT[e.kind] || 1) * (e.weight || 1)
      };
    });
    const out = [];
    for (const cand of candidates) {
      const sp = data.species[cand.base?.id ?? cand.id];
      if (!sp) continue;
      const base = cand.base || { id: cand.id, shiny: cand.shiny, status: cand.status, types: sp.types, rank: cand.rank, taste: cand.taste };
      let dmgSum = 0, surviveSum = 0, wSum = 0, bestDmg = 0, bestMoveName = '', bestMoveKey = '', bestEff = 1;
      for (const e of enemyList) {
        const proj = { ...base, level: e.teamLevel ?? level };
        const hp = fullHp ? eng.maxHp(proj) : Math.min(cand.hpCur != null ? cand.hpCur : eng.maxHp(proj), eng.maxHp(proj));
        const mv = eng.bestMove(proj, e.types, e.proj);
        if (!mv) continue;
        const eff = eng.typeEff(mv.type, e.types);
        const dmg = eng.damage(proj, e.proj, mv, eff) * (mv.acc / 100);
        const emv = eng.bestMove(e.proj, proj.types, proj);
        let incoming = 0;
        if (emv) {
          const eeff = eng.typeEff(emv.type, proj.types);
          const mult = e.kind === 'gym'
            ? data.cfg.GYM_DAMAGE * (e.power || 1)
            : (data.cfg.ENEMY_DAMAGE[e.kind] ?? 1) * (e.power || 1);
          incoming = eng.damage(e.proj, proj, emv, eeff) * (emv.acc / 100) * mult;
        }
        const rounds = incoming > 0 ? hp / incoming : 99;
        dmgSum += dmg * e.weight;
        surviveSum += rounds * e.weight;
        wSum += e.weight;
        if (dmg > bestDmg) { bestDmg = dmg; bestMoveName = mv.name; bestMoveKey = mv.key; bestEff = eff; }
      }
      if (!wSum) continue;
      out.push({
        mon: cand.mon || cand, base, proj: { ...base, level }, species: sp, hp: cand.hp,
        dmg: dmgSum, survive: surviveSum,
        avgDmg: dmgSum / wSum, avgRounds: surviveSum / wSum,
        bestDmg, bestMoveName, bestMoveKey, bestEff
      });
    }
    return out;
  }
  function scoreFor(s, preset) {
    if (preset === 'defense') return s.avgRounds;
    if (preset === 'offense') return s.avgDmg;
    return Math.sqrt(Math.max(0, s.avgDmg) * Math.max(0.01, s.avgRounds));
  }
  const rankCandidates = (scored, preset) => scored.sort((a, b) => scoreFor(b, preset) - scoreFor(a, preset)
    || b.mon.level - a.mon.level || (b.hp || 0) - (a.hp || 0));
  function pickVsFoes(scored, enemies, eng, data, preset, size = 6, ruleOpts = {}) {
    const pool = rankCandidates(scored.slice(), preset).slice(0, 60);
    const chosen = [];
    const legOpts = {
      species: !!ruleOpts.species,
      maxLegends: ruleOpts.maxLegends != null ? ruleOpts.maxLegends : Infinity,
      maxMegas: ruleOpts.maxMegas != null ? ruleOpts.maxMegas : 1,
    };
    while (chosen.length < size) {
      let best = null, bestScore = -Infinity;
      for (const cand of pool) {
        if (chosen.includes(cand)) continue;
        const trial = chosen.concat([cand]);
        if (!isTeamLegal(trial, data, legOpts)) continue;
        const sc = evaluateTeam(trial, enemies, eng, data, preset);
        if (sc > bestScore) { bestScore = sc; best = cand; }
      }
      if (!best) break;
      chosen.push(best);
    }
    return chosen;
  }
  function simulate(team, enemy, eng, fullHp = false) {
    const ehp = enemy.hp * enemy.hpMult;
    let remaining = ehp, dealt = 0, rounds = 0, teamHp = 0, incoming = 0;
    for (const c of team) {
      const base = c.base || c.proj;
      const proj = enemy.teamLevel != null ? { ...base, level: enemy.teamLevel } : c.proj;
      const maxHp = eng.maxHp(proj);
      const hpLeft = fullHp ? maxHp : Math.min(c.hpCur != null ? c.hpCur : maxHp, maxHp);
      const mv = eng.bestMove(proj, enemy.types, enemy.proj);
      if (!mv) continue;
      const eff = eng.typeEff(mv.type, enemy.types);
      const dmg = eng.damage(proj, enemy.proj, mv, eff) * (mv.acc / 100);
      const emv = eng.bestMove(enemy.proj, proj.types, proj);
      let inc = 0;
      if (emv) {
        const eeff = eng.typeEff(emv.type, proj.types);
        inc = eng.damage(enemy.proj, proj, emv, eeff) * (emv.acc / 100) * enemy.damageMult;
      }
      teamHp += hpLeft;
      incoming += inc;
      const alive = inc > 0 ? hpLeft / inc : 99;
      const toKill = dmg > 0 ? remaining / dmg : 99;
      const r = Math.min(alive, toKill);
      dealt += r * dmg;
      remaining -= r * dmg;
      rounds += r;
      if (remaining <= 0) break;
    }
    const roundsDie = incoming > 0 ? teamHp / incoming : 99;
    return {
      win: remaining <= 0,
      roundsKill: remaining <= 0 ? rounds : Infinity,
      dmgDealt: dealt, roundsDie, hpLeft: Math.max(0, remaining)
    };
  }
  function fightScore(res, preset) {
    if (preset === 'offense') return res.dmgDealt;
    if (preset === 'defense') return res.roundsDie;
    return res.roundsDie / Math.max(0.5, res.roundsKill);
  }
  function evaluateTeam(team, enemies, eng, data, preset) {
    let score = 0;
    for (const e of enemies) {
      const res = simulate(team, e, eng);
      if (preset === 'offense') score += e.weight * res.dmgDealt / Math.max(1, e.hp);
      else score += e.weight * fightScore(res, preset);
    }
    return score;
  }
  let simRnd = null;
  const rnd = () => (simRnd ? simRnd() : Math.random());
  const mulberry32 = seed => {
    let a = seed >>> 0;
    return () => {
      a = (a + 0x6D2B79F5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  };
  const PHI = 0.6180339887498949;
  let simQ = null;                                   // { i, n, d } while one stratified run is in flight
  const q = () => {
    if (!simQ) return rnd();
    const v = (simQ.i / Math.max(1, simQ.n) + simQ.d * PHI) % 1;
    simQ.d++;
    return v < 0 ? v + 1 : v;
  };
  const qri = (a, b) => a + Math.floor(q() * (b - a + 1));   // 结构层：按量化点铺开，不均等权重不靠运气
  function simPlanSeed(plan) {
    let h = 0x811c9dc5;
    const push = s => {
      for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
    };
    push('v1');
    for (const st of plan || []) {
      if (st.kind !== 'battle') { push('H'); continue; }
      push('#' + st.index + '|' + st.type + '|' + (st.lv ? st.lv.join('-') : '') + '|'
        + (st.pool || []).map(p => (p.id ?? p[0]) + ':' + (p.w ?? p[p.length - 1] ?? 1)).join(',') + '|'
        + (st.fixed || []).map(f => (f.id ?? f[0]) + '@' + (f.level ?? 0)).join(',') + '|'
        + (st.team || []).map(r => r.join('/')).join(',')
        + (st.double ? 'D' : '') + (st.chapterBoss ? 'B' : '') + (st.elite ? 'E' + st.elite : '')
        + (st.event ? 'V' : '') + (st.league ? 'L' : '') + (st.gymTrainer ? 'G' : '')
        + (st.tower ? 'T' : '') + (st.zone ? 'Z' : '') + (st.power ? 'P' + st.power : '') + '|');
    }
    return h >>> 0;
  }
  const ri = (a, b) => a + Math.floor(rnd() * (b - a + 1));      // the game's rand int
  const rpick = list => list[Math.floor(rnd() * list.length)];
  const statusCap = key => {
    const sure = key === 'spore' || key === 'sacred-fire' || key === 'nuzzle' || key === 'zap-cannon' || key === 'inferno' || key === 'dynamic-punch';
    const damaging = (state.data.moves[key]?.power || 0) > 0;
    return sure ? 75 : damaging ? 30 : 75;
  };
  const statusOfMv = key => (state.data.statusMoves?.[key] || [])[0];
  const STATUS_IMMUNE = { burn: ['fire'], poison: ['poison', 'steel'], freeze: ['ice'], paralysis: ['electric'], sleep: [], confusion: [] };
  const effRaw = (atkType, defTypes) => (defTypes || []).reduce((m, t) => m * (state.chart[atkType]?.[t] ?? 1), 1);
  const canStatus = (def, status) => !(STATUS_IMMUNE[status] || []).some(t => (def.types || []).includes(t));
  const psStat = (mon, stat) => {
    const st = state.data.cfg.STATUS_FX?.STAT?.[mon.status];
    return st && st[0] === stat ? st[1] : 1;
  };
  const simStatMon = mon => ({
    id: mon.id, level: mon.level, shiny: mon.shiny, owned: mon.owned, reg: mon.reg,
    rank: mon.rank, taste: mon.taste, statMult: mon.statMult,
  });
  const simStats = mon => {
    const hit = mon._st;
    if (hit && hit.lv === mon.level && hit.id === mon.id) return hit.v;
    const v = state.engine.statsOf(simStatMon(mon));
    mon._st = { lv: mon.level, id: mon.id, v };
    return v;
  };
  const simHp = mon => {
    const hit = mon._hp;
    if (hit && hit.lv === mon.level && hit.id === mon.id) return hit.v;
    const v = Math.floor(state.engine.maxHp({ ...simStatMon(mon), hpMult: mon.hpMult }));
    mon._hp = { lv: mon.level, id: mon.id, v };
    return v;
  };
  const learnOfSim = mon => {
    const all = state.learnAll?.learnAll?.[mon.id] || [];
    const ban = mon.ban;
    if (!Array.isArray(ban) || !ban.length) return all;
    const kept = all.filter(([, key]) => !ban.includes(key));
    return kept.some(([lv, key]) => lv <= mon.level && state.engine.movePower(key, mon) > 0) ? kept : all;
  };
  const hitPowersOf = (key, mon) => {
    const o = state.data.cfg.MULTI_HIT[key];
    const base = state.engine.movePower(key, mon);
    if (o == null) return null;
    if (Array.isArray(o)) return [...o];
    if (o === '2-5') {
      let w = rnd(), hits = 2;
      for (let g = 0; g < (state.data.cfg.MULTI_HIT_ODDS || []).length && (w -= state.data.cfg.MULTI_HIT_ODDS[g]) > 0; g++) hits = g + 3;
      return Array(hits).fill(base);
    }
    return Array(o).fill(base);
  };
  const minPowerOf = (key, mon) => {
    const o = state.data.cfg.MULTI_HIT[key];
    const base = state.engine.movePower(key, mon);
    if (o == null) return base;
    if (Array.isArray(o)) return base * o[0];
    return o === '2-5' ? 2 * base : base * o;
  };
  let simConds = null;
  function simDamage(att, def, mv, eff, crit, roll) {
    const A = simStats(att), D = simStats(def);
    const phys = mv.cat === 'phys';
    const atk = phys ? A.atk * psStat(att, 'atk') : A.spa * psStat(att, 'spa');
    const defv = phys ? D.def * psStat(def, 'def') : D.spd * psStat(def, 'spd');
    const sp = state.data.species[att.id];
    const stab = stabOf(sp?.types, mv.type);
    const mn = mv.typeless ? 1 : gameMnFactor(mv.type, simConds, state.data.cfg);
    const x = (2 * monLevel(att) / 5 + 2) * mv.power * atk / Math.max(1, defv) / 50 + 2;
    const gap = Math.pow(state.data.cfg.LEVEL_GAP, monLevel(att) - monLevel(def));
    return Math.max(1, Math.floor(x * stab * eff * gap * (crit ? state.data.cfg.CRIT_MULT : 1) * roll * mn));
  }
  const monLevel = mon => mon.level;
  function simOhko(att, def, dMult) {
    const list = state.engine.compiledMoves(att).dmg;
    let best = null;
    for (let i = 0; i < list.length; i++) {
      const m = list[i];
      const eff = effRaw(m.type, def.types);
      if (eff === 0) continue;
      const us = simDamage(att, def, m.minPower === m.power ? m : { type: m.type, cat: m.cat, power: m.minPower }, eff, false, .85);
      if (us * dMult < def.hp) continue;
      if (!best || m.acc > best.acc || (m.acc === best.acc && m.power > best.power)) best = m;
    }
    return best ? { key: best.key, type: best.type, cat: best.cat, power: best.power, acc: best.acc } : null;
  }
  function simStatusMove(att, def) {
    let found = null;
    const list = state.engine.compiledMoves(att).st;
    for (let i = 0; i < list.length; i++) {
      const m = list[i];
      if (!canStatus(def, m.status)) continue;
      if (def.types?.length && effRaw(m.type, def.types) === 0) continue;
      found = { key: m.key, status: m.status, chance: Math.min(m.acc || 70, statusCap(m.key)) };
    }
    return found;
  }
  function simGeneric(att, foes) {
    const list = state.engine.compiledMoves(att).dmg;
    if (!list.length) return null;
    const st = simStats(att);
    const atkP = st.atk * psStat(att, 'atk'), atkS = st.spa * psStat(att, 'spa');
    const lvF = 2 * monLevel(att) / 5 + 2;
    let fCount = 0;
    const fTypes = [], fDef = [], fSpd = [];
    for (let i = 0; i < foes.length; i++) {
      const f = foes[i];
      if (f.hp <= 0) continue;
      const d = simStats(f);
      fTypes[fCount] = f.types;
      fDef[fCount] = Math.max(1, d.def * psStat(f, 'def'));
      fSpd[fCount] = Math.max(1, d.spd * psStat(f, 'spd'));
      fCount++;
    }
    let best = null, bestVal = 0;
    for (let i = 0; i < list.length; i++) {
      const m = list[i];
      const atkStat = m.phys ? atkP : atkS;
      const accStab = m.accFrac * m.stab;
      let val = 0;
      for (let j = 0; j < fCount; j++) {
        const eff = effRaw(m.type, fTypes[j]);
        if (eff === 0) continue;
        val += (lvF * m.power * atkStat / (m.phys ? fDef[j] : fSpd[j]) / 50 + 2) * accStab * eff;
      }
      if (val > bestVal) { bestVal = val; best = m; }
    }
    if (!best) return { key: 'struggle', type: 'normal', cat: 'phys', power: state.engine.movePower('struggle', att), acc: 100, typeless: true };
    return { key: best.key, type: best.type, cat: best.cat, power: best.power, acc: best.acc };
  }
  function simInflict(mon, status) {
    if (mon.status || !canStatus(mon, status)) return false;
    mon.status = status;
    mon.bit = 0;
    if (status === 'sleep') mon.sleepLeft = ri(1, 3);
    if (status === 'confusion') mon.confused = ri(2, 5);
    return true;
  }
  const simClear = mon => { delete mon.status; delete mon.bit; delete mon.sleepLeft; delete mon.confused; };
  function simGate(mon) {
    if (mon.status === 'sleep') {
      if (mon.sleepLeft > 0) { mon.sleepLeft--; return true; }
      simClear(mon); return false;
    }
    if (mon.status === 'freeze') {
      if (rnd() >= state.data.cfg.THAW_CHANCE) return true;
      simClear(mon); return false;
    }
    if (mon.status === 'paralysis') {
      mon.bit = (mon.bit || 0) + 1;
      if (rnd() < state.data.cfg.FULL_PARA_CHANCE) return true;
    }
    if (mon.confused) {
      if (--mon.confused <= 0) delete mon.confused;
      else if (rnd() < state.data.cfg.CONFUSION_SELF_HIT) {
        const st = simStats(mon);
        const dmg = Math.max(1, Math.floor((2 * monLevel(mon) / 5 + 2) * 40 * st.atk / Math.max(1, st.def) / 50 + 2));
        mon.hp = Math.max(0, mon.hp - dmg);
        mon._dmg = (mon._dmg || 0) + dmg;
        return true;
      }
    }
    return false;
  }
  function simDot(mon) {
    if (mon.status === 'paralysis') {
      if ((mon.bit || 0) >= (state.data.cfg.STATUS_FX?.PARA_TURNS ?? 3)) simClear(mon);
      return;
    }
    if (mon.status !== 'burn' && mon.status !== 'poison') return;
    const dot = Math.max(1, Math.floor(simHp(mon) / 8));
    mon.hp = Math.max(0, mon.hp - dot);
    mon._dmg = (mon._dmg || 0) + dot;
    mon.bit = (mon.bit || 0) + 1;
    if ((mon.bit || 0) >= (state.data.cfg.STATUS_FX?.DOT_TURNS ?? 5) && mon.hp > 0) simClear(mon);
  }
  function simAct(att, def, foes, dMult) {
    if (simGate(att)) return 0;
    let dealt = 0;
    const ohko = simOhko(att, def, dMult);
    const statusMv = !ohko && simStatusMove(att, def);
    const generic = simGeneric(att, foes);
    if (statusMv && (rnd() < state.data.cfg.STATUS_MOVE_CHANCE || (generic && generic.typeless))) {
      const landed = rnd() * 100 < statusMv.chance * statusResistOf(state.data, def, statusMv.status)
        && simInflict(def, statusMv.status);
      if (landed) { countStatusing(state.data, def, statusMv.status); return 1; }
      return 0;
    }
    const mv = ohko || generic;
    if (!mv) return 0;
    if (rnd() * 100 > mv.acc) return 0;
    const eff = mv.typeless ? 1 : effRaw(mv.type, def.types);
    if (eff === 0) return 0;
    const hits = hitPowersOf(mv.key, att);
    let dmg = 0;
    if (hits) for (const p of hits) dmg += simDamage(att, def, { ...mv, power: p }, eff, rnd() < state.data.cfg.CRIT_CHANCE, .85 + rnd() * .15);
    else dmg = simDamage(att, def, mv, eff, rnd() < state.data.cfg.CRIT_CHANCE, .85 + rnd() * .15);
    def.hp = Math.max(0, def.hp - dmg);
    if (def.hp > 0) {
      if (def.status === 'freeze' && mv.type === 'fire') simClear(def);
      const status = statusOfMv(mv.key);
      if (status && rnd() * 100 < (state.data.statusMoves?.[mv.key]?.[1] || 0) * statusResistOf(state.data, def, status)
        && canStatus(def, status) && simInflict(def, status)) countStatusing(state.data, def, status);
    }
    return dmg;
  }
  function simRiposte(ally, foe) {
    const cfg = state.data.cfg;
    const mv = simGeneric(ally, [foe]);
    if (!mv || mv.power <= 0) return 0;
    if (rnd() * 100 > mv.acc) return 0;
    const eff = mv.typeless ? 1 : effRaw(mv.type, foe.types);
    if (eff === 0) return 0;
    const hits = hitPowersOf(mv.key, ally);
    let dmg = 0;
    if (hits) for (const p of hits) dmg += simDamage(ally, foe, { ...mv, power: p }, eff, rnd() < cfg.CRIT_CHANCE, .85 + rnd() * .15);
    else dmg = simDamage(ally, foe, mv, eff, rnd() < cfg.CRIT_CHANCE, .85 + rnd() * .15);
    dmg = Math.max(1, Math.round(dmg * (cfg.HORDE?.RIPOSTE ?? .5)));
    foe.hp = Math.max(0, foe.hp - dmg);
    return dmg;
  }
  function autoScore(mon, foes) {
    const tp = state.data.cfg.TYPE_POWER;
    const myTypes = state.data.species[mon.id]?.types || [];
    let sum = 0;
    for (const foe of foes) {
      if (foe.hp <= 0) continue;
      const foeTypes = state.data.species[foe.id]?.types || foe.types || [];
      const bm = state.engine.bestMove({ id: mon.id, level: mon.level, shiny: mon.shiny }, foeTypes);
      const off = bm ? effRaw(bm.type, foeTypes) : 1;
      const def = Math.max(...foeTypes.map(t => effRaw(t, myTypes)), 1e-4);
      sum += (off === 0 ? tp.immune : off > 1 ? tp.strong : off < 1 ? tp.weak : 0)
        + (def > 1 ? tp.exposed : def < 1 ? tp.resists : 0)
        + .01 * (Math.log2(Math.max(.125, off)) - Math.log2(Math.max(.125, def)));
    }
    return sum;
  }
  const roamerFree = (save, id) => id != null && !!save?.roam?.at?.[id] && !(save.roam.caught || []).includes(+id);
  function roamLevel(save, data) {
    const cfg = data.cfg || {};
    const levels = (save?.mons || []).map(m => m.level).filter(Number.isFinite);
    return Math.min(cfg.MAX_LEVEL, Math.max(cfg.ROAMING?.MIN_LEVEL ?? 100, ...levels));
  }
  function roamerBoss(id, save, data) {
    const cfg = data.cfg;
    const sp = data.species[id];
    if (!sp) return null;
    const level = roamLevel(save, data);
    return {
      id, mon: { id, level, types: sp.types }, level,
      hpMult: (1 + (cfg.ENEMY_HP_PER_ALLY ?? .7) * ((cfg.TEAM_SIZE ?? 6) - 1)) * (cfg.LEGEND_ZONE?.ROAM_HP ?? 4),
      damageMult: (cfg.ENEMY_DAMAGE?.wild ?? .85) * (cfg.LEGEND_ZONE?.ROAM_POWER ?? .6),
      catch: cfg.ROAMING?.CATCH ?? .04,
    };
  }
  function chapterPlan(data, save) {
    const nodes = save?.adv?.nodes || [];
    const plan = [];
    const at = Date.now();
    const cfg = data.cfg;
    for (const node of nodes) {
      if (node.type === 'heal') { plan.push({ kind: 'heal' }); continue; }
      const conds = { night: gameNight(data, save, at), weather: gameStepWeather(data, save, node, at), indoor: indoorNode(data, node) };
      if (node.type === 'wild' || node.type === 'trainer') {
        plan.push({
          kind: 'battle', type: node.type, name: node.name,
          pool: poolOfNode(node, data, save), lv: node.lv || null,
          team: node.team || null, size: node.size ?? null,
          classes: node.classes || null, bg: node.bg || null, crew: !!node.crew,
          species: node.species || null,
          league: !!node.league, leagueElite: node.leagueElite ?? null, gymTrainer: !!node.gymTrainer,
          event: !!node.event, tower: !!node.tower, zone: !!node.zone,
          way: !!node.way, phenom: node.phenom ?? null, special: !!node.special,
          power: node.gymTrainer ? (cfg.GYM_TRAINERS?.damage ?? .8) : (node.power ?? null),
          hpPower: node.hpPower ?? null, conds,
          roamer: node.type === 'wild' && roamerFree(save, node.roamer) ? node.roamer : null,
          index: plan.length,
        });
        continue;
      }
      if (node.type === 'gym' && node.gym?.team) {
        const gym = node.gym;
        const power = gym.power || 1;
        const hpMult = cfg.GYM_HP_MULT * power * Math.max(1, cfg.TEAM_SIZE / Math.max(1, gym.team.length)) ** cfg.GYM_TEAM_EXP;
        const foes = gym.team.map(([id, lv]) => ({ id, level: lv, hpMult, damageMult: cfg.GYM_DAMAGE * power }));
        plan.push({ kind: 'battle', type: 'gym', name: gym.leader || gym.name, fixed: foes, power, double: !!gym.double, leagueElite: node.leagueElite ?? null, conds, index: plan.length });
        continue;
      }
      if (node.type === 'static' && node.id != null) {
        const elite = node.zone && node.elite ? node.elite : null;
        plan.push({
          kind: 'battle', type: 'static', name: node.name, fixed: [{ id: node.id, level: node.level ?? 100, elite }],
          power: node.power ?? null, hpPower: node.hpPower ?? null,
          event: !!node.event, tower: !!node.tower, elite, zone: !!node.zone, conds, index: plan.length,
          chapterBoss: !!node.chapterBoss,
        });
      }
    }
    return plan;
  }
  function poolOfNode(node, data, save) {
    if (node.pool?.length) return node.pool;
    return [...spawnPool(data, node.areas, save, node).values()];
  }
  function classIndex(data) {
    const T = data.trainerClasses;
    if (!T) return null;
    if (!data._classIndex) {
      const map = new Map();
      for (const list of Object.values(T)) {
        for (const c of list || []) if (c?.sprite && !map.has(c.sprite)) map.set(c.sprite, c);
      }
      data._classIndex = map;
    }
    return data._classIndex;
  }
  function classesOf(data, ch, node) {
    const T = data.trainerClasses, idx = classIndex(data);
    if (!T || !idx) return null;
    const reg = (data.chapters?.[ch] || {}).reg || 'kanto';
    const Y = T['TRAINER_CLASSES_' + reg.toUpperCase()] || T.TRAINER_CLASSES;
    if (!Y) return null;
    const pick = arr => Y.filter(c => arr.includes(c.sprite));
    const pinned = node.classes || [];
    if (pinned.length) return pinned.map(s => idx.get(s)).filter(Boolean);
    const bg = node.bg || '';
    if (bg.startsWith('gym-')) {
      const two = pick(['acetrainer', 'acetrainer-f']);
      return two.length ? two : Y;
    }
    const bio = data.biomeClasses?.[bg] ? pick(data.biomeClasses[bg]) : [];
    return bio.length >= 2 ? bio : Y;
  }
  function classPoolOf(data, cls, node) {
    const P = data.classPools?.[String(cls?.sprite || '').replace(/-f$/, '')];
    if (!P || !node?.lv || node.event || node.gymTrainer || ((node.pool || node.species) && !node.crew)) return null;
    const rows = [];
    for (const e of P) {
      const [id, min] = [].concat(e);
      if (min != null && min > node.lv[1]) continue;
      rows.push({ id, min: node.lv[0], max: node.lv[1], w: 1 });
    }
    return rows.length ? rows : null;
  }
  function trainerCrew(data, ch, node) {
    const Y = classesOf(data, ch, node);
    if (!Y || !Y.length) return null;
    const own = [];
    for (const c of Y) {
      const p = classPoolOf(data, c, node);
      if (p) own.push(p);
    }
    return own.length ? { own, share: own.length / Y.length } : null;
  }
  const rollPool = pool => {
    let total = pool.reduce((a, p) => a + (p.w || p[p.length - 1] || 1), 0);
    let r = q() * total;
    for (const p of pool) {
      r -= (p.w || 1);
      if (r <= 0) return p;
    }
    return pool[pool.length - 1];
  };
  function stageDepth(data, id) {
    const cache = data._stageDepth ??= new Map();
    if (cache.has(id)) return cache.get(id);
    let n = 0, x = id;
    while ((x = prevoId(data, x)) != null) n++;
    cache.set(id, n);
    return n;
  }
  function wildLevelBump(data, id) {
    const step = data.cfg.WILD_EVOLVED_LEVELS ?? 0;
    return step ? stageDepth(data, id) * step : 0;
  }
  const baseOfSim = (data, id) => data.forms?.[id]?.base ?? (id > 10000 ? Math.floor(id / 100) : id);
  function canEvolveMore(data, id) {
    const finals = data._finalEvolves ??= new Set(
      Object.values(data.evo || {}).flat().map(e => +e?.to).filter(t => t && !(data.evo || {})[t]));
    return !finals.has(baseOfSim(data, id));
  }
  function hordeOpen(data, save) {
    const h = data.cfg.HORDE;
    if (!h || !h.REGION) return false;
    const first = firstChapterOf(data, h.REGION);
    return first >= 0 && (save?.adv?.unlocked ?? 0) >= first && openRegionKeys(save).has(h.REGION);
  }
  function statusResistOf(data, mon, status) {
    const sr = data.cfg.STATUS_RESIST;
    if (!sr || !(sr.ON || []).includes(status)) return 1;
    const elite = mon.elite ? (data.cfg.ELITE?.RESIST?.[mon.elite] ?? 1) : 1;
    return elite * Math.max(sr.FLOOR ?? .25, Math.pow(sr.STEP ?? .6, mon.sr || 0));
  }
  function countStatusing(data, mon, status) {
    if ((data.cfg.STATUS_RESIST?.ON || []).includes(status)) mon.sr = (mon.sr || 0) + 1;
  }
  function dexEligible(data, id, chapter) {
    return baseOfSim(data, id) <= (regionOf(data, chapter)?.dex?.[1] ?? 151);
  }
  function stageChain(data, id, level, chapter, itemEvo) {
    const out = [id];
    let cur = id;
    while (out.length < 3) {
      const e = (data.evo[cur] || []).find(x => data.species[x.to] && dexEligible(data, x.to, chapter)
        && (x.level != null ? x.level <= level : !!itemEvo && level >= (data.cfg.TRAINER_ITEM_EVO_LEVEL ?? 40)));
      if (!e) break;
      out.push(e.to); cur = e.to;
    }
    return out;
  }
  function rollStage(data, id, level, chapter, itemEvo = false, reversed = false) {
    const chain = stageChain(data, id, level, chapter, itemEvo);
    if (chain.length < 2) return id;
    const odds = (data.cfg.STAGE_ODDS || [70, 25, 5]).slice(0, chain.length);
    const w = reversed ? [...odds].reverse() : odds;
    const total = w.reduce((a, b) => a + b, 0);
    if (total <= 0) return id;
    let r = q() * total;
    for (let i = 0; i < chain.length; i++) { r -= w[i]; if (r < 0) return chain[i]; }
    return chain[chain.length - 1];
  }
  function dexFixup(data, id, chapter) {
    let cur = id;
    while (!dexEligible(data, cur, chapter) && parentEdge(data, cur)) cur = parentEdge(data, cur).from;
    return cur;
  }
  function topStageAt(data, id, level, chapter) {
    const chain = stageChain(data, id, level, chapter);
    return chain[chain.length - 1];
  }
  function buffMult(data, save, family, now) {
    const b = save?.buffs?.[family];
    if (!b || !(b.until > (now ?? Date.now()))) return 1;
    const row = data.cfg.BUFF_BERRIES?.[b.key];
    if (!row || (b.side === 'from' && save?.link?.side === 'to')) return 1;
    return row.mult ?? 1;
  }
  function rollBattleFoes(step, data, save, cap) {
    const cfg = data.cfg;
    if (step.roamer != null) {
      const rb = roamerBoss(step.roamer, save, data);
      if (rb) {
        return {
          foes: [simFoe(rb.id, rb.level, rb.hpMult, rb.damageMult)], slots: (cfg.TEAM_SIZE ?? 6),
          dmgMult: rb.damageMult, conds: step.conds || null,
          kind: 'wild', index: step.index, xp: true, roamer: rb.id, boss: true,
        };
      }
    }
    const chapter = save?.adv?.chapter ?? 0;
    const regionKey = (data.chapters[chapter] || {}).reg || 'kanto';
    const first = firstChapterOf(data, regionKey);
    const side = step.tower ? null : regionKey;
    if (step.fixed) {
      const slots = foeSlots(data, step.type, step.fixed.length, side, !!step.double);
      const teamSize = cfg.TEAM_SIZE ?? 6;
      const hpFactor = step.type === 'gym' || step.zone || step.elite ? 1
        : (slots >= teamSize ? 1 + (cfg.ENEMY_HP_PER_ALLY ?? .7) * (teamSize - 1) : 1) * (step.hpPower ?? step.power ?? 1);
      const foes = step.fixed.map(f => simFoe(f.id, f.level, (f.hpMult ?? 1) * hpFactor,
        f.damageMult ?? dmgMultOf(step.type, cfg, f.power),
        { elite: f.elite ?? step.elite ?? null, ...(f.elite ?? step.elite ? { rank: f.elite ?? step.elite } : {}) }));
      return {
        foes, slots,
        dmgMult: dmgMultOf(step.type, cfg, step.power ?? 1), kind: step.type, index: step.index,
        conds: step.conds || null,
        xp: !(step.event || step.tower || step.elite),
        chapterBoss: !!step.chapterBoss,
      };
    }
    const pool = (step.pool || []).filter(p => data.species[p.id]);
    if (!pool.length) return null;
    const wildLevel = e => {
      const band = step.lv;
      if (band) return ri(band[0], band[1]);
      return e.level ?? ri(e.min ?? 30, e.max ?? 40);
    };
    if (step.type === 'wild') {
      const e = rollPool(pool);
      let level = Math.min(cfg.MAX_LEVEL, wildLevel(e) + wildLevelBump(data, e.id));
      const id = dexFixup(data, rollStage(data, e.id, level, chapter), chapter);
      if (!step.event && !step.zone && !data.species[id]?.mythical) {
        const rk = (data.chapters[chapter] || {}).reg || 'kanto';
        const rc = regionCap(data, save?.adv || {}, rk);
        if (rc > 0) level = Math.min(level, rc);
      }
      const h = cfg.HORDE;
      const listed = !!(h && (h.ONLY || []).includes(id));
      const hordeOk = !step.roamer && !step.event && !step.tower && !step.zone
        && !step.way && !step.phenom && !step.special && !data.species[id]?.mythical;
      if (h && h.SIZE > 1 && hordeOk && hordeOpen(data, save)
        && (listed || canEvolveMore(data, id) && q() < (h.CHANCE ?? 0) * buffMult(data, save, 'horde'))) {
        const hl = Math.max(2, level - qri(...(h.LEVELS || [2, 4])));
        const foes = Array.from({ length: h.SIZE }, () => simFoe(id, hl, h.HP ?? 1, cfg.ENEMY_DAMAGE.wild ?? 1));
        return { foes, slots: 1, foeSlots: h.SIZE, horde: true, dmgMult: cfg.ENEMY_DAMAGE.wild ?? 1, kind: 'wild', index: step.index, conds: step.conds || null, xp: true };
      }
      const foe = simFoe(id, level, 1, cfg.ENEMY_DAMAGE.wild ?? 1);
      const cn = step.conds;
      if ((cfg.NIGHT_SLEEP ?? 0) > 0 && !step.event && cn?.night && !cn.indoor && diurnalSpecies(data, id)
        && q() < cfg.NIGHT_SLEEP) { foe.status = 'sleep'; foe.sleepLeft = ri(1, 3); }
      return { foes: [foe], slots: 1, dmgMult: cfg.ENEMY_DAMAGE.wild ?? 1, kind: 'wild', index: step.index, conds: step.conds || null, xp: true };
    }
    const trainerHp = step.hpPower ?? step.power ?? 1;
    const trainerDmg = dmgMultOf('trainer', cfg, step.power ?? 1);
    if (step.team?.length) {
      const elite = step.leagueElite || null;
      const foes = step.team.map(([id, lv, rank]) => simFoe(id, Math.min(cfg.MAX_LEVEL, lv), trainerHp,
        trainerDmg, { rank: rank || elite || null, ...(elite ? { elite } : {}) }));
      const slots = foeSlots(data, 'trainer', foes.length, side, false);
      return {
        foes, slots, foeSlots: slots, dmgMult: trainerDmg, kind: 'trainer',
        index: step.index, conds: step.conds || null, xp: true,
        xpMult: leagueXpMult(cfg, step, regionKey),
      };
    }
    const crew = trainerCrew(data, chapter, step);
    const foePool = crew && q() < crew.share ? crew.own[Math.floor(q() * crew.own.length)] : pool;
    const size = step.size ?? (step.gymTrainer ? 1 : step.event ? qri(2, 3)
      : 1 + qri(0, Math.min(2, Math.floor((chapter - first) / 2) + 1)));
    const foes = [];
    for (let i = 0; i < size; i++) {
      const e = rollPool(foePool);
      const level = Math.min(cfg.MAX_LEVEL, cap,
        wildLevel(e) + (step.gymTrainer || step.league ? 0 : qri(cfg.TRAINER_LEVEL_BONUS[0], cfg.TRAINER_LEVEL_BONUS[1])));
      let id = e.id;
      if (step.lv) {
        id = level >= cfg.TRAINER_ITEM_EVO_LEVEL
          ? rollStage(data, id, level, chapter, true, true)
          : (q() < cfg.TRAINER_EVOLVED_CHANCE ? topStageAt(data, id, level, chapter) : id);
      }
      foes.push(simFoe(dexFixup(data, id, chapter), level, trainerHp, trainerDmg));
    }
    const slots = foeSlots(data, 'trainer', foes.length, side, false);
    return {
      foes, slots, foeSlots: slots, dmgMult: trainerDmg, kind: 'trainer',
      index: step.index, conds: step.conds || null, xp: true,
      xpMult: leagueXpMult(cfg, step, regionKey),
    };
  }
  function foeSlots(data, kind, count, regionKey, double) {
    const cfg = data.cfg;
    if (kind === 'static') return cfg.TEAM_SIZE ?? 6;
    if (double && count >= 2) return 2;
    if (kind === 'trainer' && count >= 3 && (cfg.TRIPLE?.REGIONS || []).includes(regionKey)
      && q() < (cfg.TRIPLE?.CHANCE ?? 0)) return 3;
    if (kind === 'trainer' && count >= 2 && q() < (cfg.DOUBLE_CHANCE ?? .3)) return 2;
    return 1;
  }
  const leagueXpMult = (cfg, step, regionKey) =>
    (step.league ? (cfg.LEAGUE_TRAINERS?.xp?.[regionKey] ?? 1) : 1) * (step.leagueElite ? 1.5 : 1);
  const dmgMultOf = (type, cfg, power) => type === 'gym'
    ? cfg.GYM_DAMAGE * (power || 1)
    : (cfg.ENEMY_DAMAGE[type] ?? 1) * (power || 1);
  const simFoe = (id, level, hpMult, damageMult, extra) => ({ id, level, types: state.data.species[id]?.types || [], hpMult: hpMult || 1, _damageMult: damageMult || 1, hp: 0, ...extra });
  function runChapter(mons, plan, cap) {
    const cfg = state.data.cfg;
    const save = saveForSim();
    let cleared = 0, battles = 0, ended = null;
    const trace = [];
    const startLevels = mons.map(m => m.level);
    for (const mon of mons) { mon.hp = mon.hpStart; simClear(mon); }
    for (const step of plan) {
      if (step.kind === 'heal') {
        for (const mon of mons) { mon.hp = simHp(mon); simClear(mon); }
        continue;
      }
      const spec = rollBattleFoes(step, state.data, save, cap);
      if (!spec) continue;
      battles++;
      for (const f of spec.foes) f.hp = simHp(f);
      const res = simBattle(mons, spec);
      trace.push({ i: step.index, won: !!res.won });
      if (res.won) {
        cleared++;
        if (step.type === 'trainer' || step.type === 'gym') {
        }
      } else {
        ended = step;
        break;
      }
    }
    return {
      cleared, battles, ended: ended ? ended.index : null, done: cleared === battles && battles > 0,
      gained: Math.max(...mons.map((m, i) => m.level - startLevels[i])), trace,
    };
  }
  function simSeedRun(base, runs, i, fn) {
    const prevRnd = simRnd, prevQ = simQ;
    simRnd = mulberry32((base + Math.imul(i + 1, 0x9E3779B1)) >>> 0);
    simQ = { i, n: runs, d: 0 };
    try { return fn(); } finally { simRnd = prevRnd; simQ = prevQ; }
  }
  function simulateChapter(cands, plan, cap, runs, onProgress) {
    return withPinnedSave(null, () => {
      const team = cands.map(c => {
        const effRank = c.proj?.rank != null ? c.proj.rank : c.mon.rank;
        return {
          uid: c.mon.uid, id: c.mon.id, level: c.mon.level, xp: c.mon.xp || 0, shiny: c.mon.shiny, owned: true,
          reg: c.mon.reg, rank: effRank, taste: c.mon.taste, statMult: c.mon.statMult, hpMult: c.mon.hpMult,
          ...(c.mon.ban?.length ? { ban: c.mon.ban } : {}),
          hpStart: simHp({
            id: c.mon.id, level: c.mon.level, shiny: c.mon.shiny, owned: true, hpMult: c.mon.hpMult,
            reg: c.mon.reg, rank: effRank, taste: c.mon.taste, statMult: c.mon.statMult,
          }),
        };
      });
      let wins = 0, clearedSum = 0, totalBattles = 0, gainedMax = 0, battlesSum = 0;
      const wipeAt = {};
      const reached = new Map(), beat = new Map();
      const segs = segmentPlans(plan).map(seg => ({ steps: seg.plan.map(s => s.index), cleared: 0 }));
      const base = simPlanSeed(plan);
      for (let i = 0; i < runs; i++) {
        const st = team.map(m => ({ ...m }));
        const res = simSeedRun(base, runs, i, () => runChapter(st, plan, cap));
        totalBattles = Math.max(totalBattles, res.battles);
        clearedSum += res.cleared;
        battlesSum += res.battles;
        gainedMax = Math.max(gainedMax, res.gained || 0);
        if (res.done) wins++;
        else if (res.ended != null) wipeAt[res.ended] = (wipeAt[res.ended] || 0) + 1;
        const won = new Set();
        const seen = new Set();
        for (const t of res.trace) {
          seen.add(t.i);
          reached.set(t.i, (reached.get(t.i) || 0) + 1);
          if (t.won) { beat.set(t.i, (beat.get(t.i) || 0) + 1); won.add(t.i); }
        }
        for (const seg of segs) if (seg.steps.every(k => !seen.has(k) || won.has(k))) seg.cleared++;
        if (onProgress && i % 4 === 0) onProgress(i + 1, runs);
      }
      const rate = wins / Math.max(1, runs);
      const perBattle = [];
      for (const step of plan) {
        if (step.kind !== 'battle') continue;
        const r = reached.get(step.index) || 0;
        const w = beat.get(step.index) || 0;
        const p = r ? w / r : null;
        perBattle.push({
          index: step.index, name: step.name || (step.type === 'gym' ? '道馆' : step.type || '战斗'),
          type: step.type, gym: step.type === 'gym', league: !!step.league, elite: !!step.leagueElite,
          boss: step.type === 'static' && (!!step.chapterBoss || !!step.elite || !!step.zone),
          reached: r, wins: w, rate: p, retry: p > 0 ? 1 / p : null,
        });
      }
      const avgBattles = battlesSum / Math.max(1, runs);
      return {
        wins, runs, rate, avgCleared: clearedSum / Math.max(1, runs), totalBattles, wipeAt, gainedMax,
        avgBattles, perBattle,
        levels: cands.map(c => c.mon.level),
        segments: segs.map((s, i) => ({ no: i + 1, battles: s.steps.length, cleared: s.cleared / Math.max(1, runs) })),
        attempts: rate > 0 ? 1 / rate : null,
        expBattles: rate > 0 ? avgBattles / rate : null,
      };
    });
  }
  const CAP_SIM_RUNS = 60;
  function simulateChapterAtCap(cands, plan, cap, runs) {
    const atCap = cands.map(c => ({ ...c, mon: { ...c.mon, level: cap, xp: 0 } }));
    return simulateChapter(atCap, plan, cap, runs);
  }
  const SAFE_RATE = 0.875;
  const SAFE_PROBE_RUNS = 60;
  const atLevel = (cands, lvl) => cands.map(c => ({ ...c, mon: { ...c.mon, level: lvl, xp: 0 } }));
  function findSafeLevel(cands, plan, cap, runs) {
    const simRuns = runs || SAFE_PROBE_RUNS;
    if (simulateChapter(atLevel(cands, cap), plan, cap, simRuns).rate < SAFE_RATE) return null;
    let lo = 1, hi = cap;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (simulateChapter(atLevel(cands, mid), plan, cap, simRuns).rate >= SAFE_RATE) hi = mid; else lo = mid + 1;
    }
    return lo;
  }
  async function findSafeLevelAsync(cands, plan, cap, runs, onProbe) {
    const simRuns = runs || SAFE_PROBE_RUNS;
    if (onProbe) onProbe(0);
    if (simulateChapter(atLevel(cands, cap), plan, cap, simRuns).rate < SAFE_RATE) return null;
    let lo = 1, hi = cap;
    while (lo < hi) {
      await sleep(0);
      if (onProbe) onProbe(1 - (hi - lo) / Math.max(1, cap - 1));
      const mid = (lo + hi) >> 1;
      if (simulateChapter(atLevel(cands, mid), plan, cap, simRuns).rate >= SAFE_RATE) hi = mid; else lo = mid + 1;
    }
    return lo;
  }
  function simBattle(mons, spec) {
    const prev = simConds;
    simConds = spec.conds || null;
    try { return simBattleRaw(mons, spec); } finally { simConds = prev; }
  }
  function simBattleRaw(mons, spec) {
    const foes = spec.foes;
    const slots = Math.max(1, Math.min(spec.slots || 1, state.data.cfg.TEAM_SIZE ?? 6));
    const foeSlots = Math.max(1, Math.min(spec.foeSlots || Math.min(slots, 3), foes.length));
    for (const m of [...mons, ...foes]) m.sr = 0;
    const order = list => {
      const sc = new Map();
      for (let i = 0; i < list.length; i++) sc.set(list[i], autoScore(list[i], foes));
      return list.slice().sort((a, b) => sc.get(b) - sc.get(a));
    };
    const queue = order(mons.filter(m => m.hp > 0));
    let active = queue.splice(0, slots);
    let foeActive = foes.slice(0, foeSlots);
    let turn = 0, calm = 0;
    const hpFrac = list => list.reduce((a, m) => a + m.hp, 0) / Math.max(1, list.reduce((a, m) => a + simHp(m), 0));
    const xpTarget = spec.xp;
    while (foeActive.some(f => f.hp > 0)) {
      if (!active.some(m => m.hp > 0)) return { won: false, at: spec.index };
      turn++;
      if (calm > state.data.cfg.STALL_ROUNDS || turn > state.data.cfg.MAX_ROUNDS) {
        const stalled = spec.elite || foes.some(f => f.elite);
        if (!stalled && hpFrac(active.filter(m => m.hp > 0)) > hpFrac(foes)) {
          if (xpTarget) for (const f of foes.filter(x => x.hp > 0)) awardXp(f, active, mons, spec.kind, true, spec);
          for (const f of foes) f.hp = 0;
          return { won: true, stalled: true, at: spec.index };
        }
        if (spec.kind === 'gym' || spec.chapterBoss || stalled) return { won: false, at: spec.index };
        return { won: true, fled: true, at: spec.index };   // wild / static / trainer: the game flees and the node passes
      }
      const actors = [
        ...active.filter(m => m.hp > 0).map(m => ({ m, ally: true })),
        ...foeActive.filter(f => f.hp > 0).map(f => ({ m: f, ally: false })),
      ].map(x => ({ ...x, spe: simStats(x.m).spe * (x.m.status === 'paralysis' ? .25 : 1) }))
        .sort((a, b) => b.spe - a.spe || rnd() - .5);
      let lostAlly = false;
      for (const { m: actor, ally } of actors) {
        if (actor.hp <= 0) continue;
        const opposing = (ally ? foeActive : active).filter(x => x.hp > 0);
        if (!opposing.length) break;
        const target = ally
          ? (() => {
            let best = null, bestScore = -1;
            for (const f of opposing) {
              const mv = simGeneric(actor, [f]);
              if (!mv) continue;
              const eff = mv.typeless ? 1 : effRaw(mv.type, f.types);
              const score = Math.max(0, mv.power) * eff / Math.max(1, f.hp) * (.95 + rnd() * .1);
              if (!best || score > bestScore) { best = f; bestScore = score; }
            }
            return best || opposing[0];
          })()
          : rpick(opposing);
        const hitBefore = target.hp;
        const dealt = simAct(actor, target, opposing.map(x => x), ally ? 1 : spec.dmgMult);
        if (dealt) calm = 0;
        const dot = (actor._dmg || 0); actor._dmg = 0;
        if (dot) calm = 0;
        simDot(actor);
        if (actor._dmg) calm = 0;
        if (ally === false && spec.horde && hitBefore > target.hp && target.hp > 0 && actor.hp > 0
          && target.status !== 'sleep' && target.status !== 'freeze') {
          const rip = simRiposte(target, actor);
          if (rip) { calm = 0; spec.riposte = (spec.riposte || 0) + rip; }
        }
        if (target.hp <= 0 && ally) {
          if (xpTarget) awardXp(target, active, mons, spec.kind, false, spec);
          const next = foes.find(f => f.hp > 0 && !foeActive.includes(f));
          if (next) {
            const idx = foeActive.indexOf(target); foeActive[idx < 0 ? 0 : idx] = next;
          }
        }
        if (actor.hp <= 0 && !ally) {
          if (xpTarget) awardXp(actor, active, mons, spec.kind, false, spec);
          const next = foes.find(f => f.hp > 0 && !foeActive.includes(f));
          if (next) {
            const idx = foeActive.indexOf(actor); foeActive[idx < 0 ? 0 : idx] = next;
          }
        }
        if (actor.hp <= 0 && ally || target.hp <= 0 && !ally) lostAlly = true;
      }
      if (lostAlly) {
        const next = queue.find(m => m.hp > 0 && !active.includes(m));
        if (next) {
          const idx = active.findIndex(m => m.hp <= 0); active[idx < 0 ? 0 : idx] = next;
        }
      }
      calm++;
    }
    return { won: foes.every(f => f.hp <= 0), at: spec.index };
  }
  function awardXp(foe, active, mons, kind, stalled, spec) {
    const cfg = state.data.cfg;
    const base = (cfg.baseExp?.[foe.id]) || cfg.XP_BASE_REF;
    const trainerish = kind === 'trainer' || kind === 'gym';
    const share = xpLowFactor(cfg, foe.level) * xpLevelShare(foe.level) / cfg.XP_WINS_PER_LEVEL
      * Math.sqrt(base / cfg.XP_BASE_REF) * (trainerish ? 1.5 : 1)
      * ((spec?.xpMult) ?? 1) * buffMult(state.data, saveForSim(), 'xp');
    const cap = state.events?.cap ?? cfg.MAX_LEVEL;
    for (const mon of mons) {
      if (mon.level >= cap) continue;
      const amount = share * (active.includes(mon) ? cfg.XP_ACTIVE_BONUS : 1);
      mon.xp = (mon.xp || 0) + amount;
      let guard = 0;
      while (mon.level < cap && mon.xp >= xpForNext(mon) && guard++ < 120) {
        mon.xp -= xpForNext(mon);
        const before = simHp(mon);
        mon.level++;
        const after = simHp(mon);
        if (mon.hp > 0) mon.hp = Math.min(after, mon.hp + Math.max(0, after - before));
      }
      const flip = cfg.FLIP_EVOLUTIONS || {};
      let evo = 0;
      while (evo++ < 4) {
        const chain = (state.data.evo[mon.id] || []).filter(e => e.level != null && mon.level >= e.level && !flip[e.to]
          && daytimeMatches(state.data, saveForSim(), state.data.cfg.TIME_EVOLUTIONS?.[e.to])
          && (!e.weather || e.weather.includes(simConds?.weather))
          && (!e.party || mons.some(t => t.id === e.party)));
        const next = chain[0];
        if (!next || !state.data.species[next.to]) break;
        mon.id = next.to;
      }
    }
  }
  const xpLowFactor = (cfg, level) => {
    const low = cfg.XP_LOW;
    return low && level < low.BELOW ? 1 + ((low.MAX ?? 1) - 1) * Math.min(1, (low.BELOW - level) / (low.BELOW - 2)) : 1;
  };
  const xpBe = level => Math.floor(.8 * Math.pow(level, 2.4) + 10);
  function xpGrowth(level) {
    const cfg = state.data.cfg;
    const ratio = cfg.CHAPTER_TIME_RATIO || 1;
    const bands = [{ from: cfg.XP_GROWTH_FROM ?? 10, step: (state.data.regions[0]?.ace || [0, 8])[1] ?? 8 },
      ...state.data.regions.filter(r => r.base != null).map(r => ({ from: r.base, step: (r.ace || [0, 8])[1] ?? 8 }))]
      .sort((a, b) => a.from - b.from);
    let g = 1;
    for (let i = 0; i < bands.length; i++) {
      const to = Math.min(level, bands[i + 1]?.from ?? Infinity);
      if (to > bands[i].from) g *= Math.pow(Math.pow(ratio, 1 / bands[i].step) * (cfg.XP_GROWTH_EXTRA ?? 1), to - bands[i].from);
    }
    return g;
  }
  const xpRankMult = mon => {
    const u = state.data.cfg.UNDERGROUND || {};
    const rank = Math.min(u.RANK_MAX ?? Infinity, Math.max(0, Math.floor(+(mon.rank || 0))));
    return Math.pow(u.RANK_XP ?? 1, rank);
  };
  const xpForNext = mon => Math.floor(xpBe(mon.level) * xpGrowth(mon.level) * (state.data.cfg.XP_SCALE ?? 3) * (state.data.cfg.REGION_XP?.[mon.reg] ?? 1) * xpRankMult(mon));
  function xpLevelShare(level) {   // the game's levelXp: base × the "start" factor
    const cfg = state.data.cfg;
    const ratio = cfg.CHAPTER_TIME_RATIO || 1;
    const bands = [{ from: cfg.XP_GROWTH_FROM ?? 10, step: (state.data.regions[0]?.ace || [0, 8])[1] ?? 8 },
      ...state.data.regions.filter(r => r.base != null).map(r => ({ from: r.base, step: (r.ace || [0, 8])[1] ?? 8 }))]
      .sort((a, b) => a.from - b.from);
    let g = 1;
    for (let i = 0; i < bands.length; i++) {
      const to = Math.min(level, bands[i + 1]?.from ?? Infinity);
      if (to > bands[i].from) g *= Math.pow(Math.pow(ratio, 1 / bands[i].step) * (cfg.XP_GROWTH_EXTRA ?? 1), to - bands[i].from);
    }
    const from = bands.find(b => level >= b.from);
    const back = from && bands.indexOf(from) > 0 ? Math.pow(Math.pow(ratio, 1 / from.step) * (cfg.XP_GROWTH_EXTRA ?? 1), level - from.from) : 1;
    return Math.floor(xpBe(level) * (g / (back || 1)));
  }
  function currentRegion(data, save) {
    if (save?.link?.side === 'from') {
      const from = data.regions.find(r => r.key === save.link.from);
      if (from) return from;
    }
    const open = openRegionKeys(save);
    let u = Math.min(save?.adv?.unlocked ?? 0, data.chapters.length - 1);
    while (u > 0 && !open.has(regionOf(data, u)?.key)) u--;
    return regionOf(data, u) || data.regions[0];
  }
  function monRegion(data, mon) {
    const key = mon?.reg === 'kanto2' ? 'johto' : mon?.reg;
    return (data.regions || []).some(r => r.key === key) ? key : 'kanto';
  }
  const regionXpOf = (data, region) => data.cfg.REGION_XP?.[region?.key] ?? region?.xp ?? 1;
  function candyXpFor(data, save, id) {
    const c = data.cfg.EXP_CANDIES?.[id];
    const kanto = data.regions[0], now = currentRegion(data, save);
    if (!c || !kanto || !now) return 0;
    const ace = (r, badges) => (r.ace?.[0] ?? 0) + (r.ace?.[1] ?? 0) * badges;
    const at = (level, r) => xpBe(level) * xpGrowth(level) * regionXpOf(data, r);
    const den = at(ace(kanto, c.badges || 0), kanto);
    return den ? Math.round((c.xp || 0) * (data.cfg.EXP_CANDY_MULT ?? 1) * at(ace(now, c.badges || 0), now) / den) : 0;
  }
  function candyNeedFor(data, save, mon) {
    const cfg = data.cfg;
    const rank = Math.min(cfg.UNDERGROUND?.RANK_MAX ?? Infinity, Math.max(0, Math.floor(+(mon.rank || 0))));
    const region = currentRegion(data, save);
    return Math.floor(xpBe(mon.level) * xpGrowth(mon.level) * (cfg.XP_SCALE ?? 3)
      * regionXpOf(data, region) * Math.pow(cfg.UNDERGROUND?.RANK_XP ?? 1, rank));
  }
  function regionCap(data, adv, regionKey) {
    const max = data.cfg.MAX_LEVEL;
    const next = nextGymOf(data, regionKey, adv);
    if (next != null) return Math.min(max, capOf(data, next));
    let m = 0;
    for (const ch of chaptersOf(data, regionKey)) if (aceOf(data, ch) != null) m = Math.max(m, capOf(data, ch));
    return Math.min(max, Math.max(m, data.cfg.LEAGUE_DONE_CAP ?? 100));
  }
  function monEffectiveCap(data, save, mon) {
    if (!save?.link) return levelCap(data, save);
    return regionCap(data, save.adv, monRegion(data, mon));
  }
  const CANDY_PREMIUM = 2;
  const CANDY_CLICK = 2;
  const CANDY_ENUM_MAX = 120000;
  const CANDY_PLAN_MS = 2000;
  const perfNow = () => (typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now());
  const CANDY_MODES = ['waste', 'clicks'];
  const candyModeNow = () => (CANDY_MODES.includes(state.candyMode) ? state.candyMode : CANDY_MODES[0]);
  function solveCandies(types, rareCount, M, D, P, weight, rareWeight, byClicks) {
    const L = types.length, last = types[L - 1];
    const rMax = Math.min(rareCount, M);
    const rOf = T => { let r = rMax; while (r > 0 && P[r - 1] <= T) r--; return r; };
    const rc = rareWeight + CANDY_CLICK;
    let zero = null, waste = null, nodes = 0, stopped = false;
    const until = perfNow() + CANDY_PLAN_MS;
    const counts = new Array(L).fill(0);
    const beats = (a, b) => !b || (byClicks
      ? (a.clicks !== b.clicks ? a.clicks < b.clicks
        : a.cost !== b.cost ? a.cost < b.cost : a.waste < b.waste)
      : (a.waste !== b.waste ? a.waste < b.waste
        : a.cost !== b.cost ? a.cost < b.cost : a.clicks < b.clicks));
    const leaf = (rest, cost, clicks) => {
      const ws = weight[last.id] + CANDY_CLICK;
      const seen = new Set();
      for (let r = 0; r <= rMax; r++) {
        const nS = Math.max(0, Math.ceil((P[r] - rest) / last.xp));
        if (seen.has(nS) || nS > last.n) continue;
        seen.add(nS);
        const T = rest + nS * last.xp;
        if (T > D || T < P[rMax]) continue;
        const rr = rOf(T);
        const cand = { cost: cost + nS * ws + rr * rc, clicks: clicks + nS + rr, waste: 0, nS, rr, counts: counts.slice() };
        if (beats(cand, zero)) zero = cand;
      }
      if (zero && !byClicks) return;
      const nW = Math.max(0, Math.ceil((D - rest) / last.xp));
      if (nW > last.n) return;
      const cand = { cost: cost + nW * ws, clicks: clicks + nW, waste: rest + nW * last.xp - D, nS: nW, rr: 0, counts: counts.slice() };
      if (beats(cand, waste)) waste = cand;
    };
    const dfs = (i, rest, cost, clicks) => {
      if (++nodes > CANDY_ENUM_MAX || ((nodes & 1023) === 0 && perfNow() > until)) { stopped = true; return; }
      if (i === L - 1) { counts[i] = 0; leaf(rest, cost, clicks); return; }
      const t = types[i], w = weight[t.id] + CANDY_CLICK;
      const top = Math.min(t.n, Math.floor(Math.max(0, D - rest) / t.xp) + 1);
      for (let x = 0; x <= top; x++) {
        counts[i] = x;
        const r2 = rest + x * t.xp;
        dfs(i + 1, r2, cost + x * w, clicks + x);
        if (stopped) return;
        if (r2 > D) break;                 // more of this candy only adds waste
      }
      counts[i] = 0;
    };
    dfs(0, 0, 0, 0);
    const pick = byClicks && zero && waste ? (beats(zero, waste) ? zero : waste) : (zero || waste);
    if (!pick) return stopped ? null : false;
    const use = {};
    for (let i = 0; i < L - 1; i++) if (pick.counts[i]) use[types[i].id] = pick.counts[i];
    if (pick.nS) use[last.id] = pick.nS;
    return { use, rareUse: pick.rr, waste: pick.waste, partial: stopped };
  }
  function planCandies(data, save, mon, mode) {
    const cfg = data.cfg;
    const byClicks = (mode || candyModeNow()) === 'clicks';
    const cap = monEffectiveCap(data, save, mon);
    const out = {
      capped: true, cap, reachable: false, wasteXp: 0, missingXp: 0, clicks: 0, mode: byClicks ? 'clicks' : 'waste',
      from: { level: mon.level, xp: Math.round(mon.xp || 0) }, to: null,
      steps: [], trace: [], evolutions: [], inventory: {},
    };
    const st = { id: mon.id, level: mon.level, xp: Math.round(mon.xp || 0) };
    const need = level => candyNeedFor(data, save, { ...mon, level });
    const evolve = () => {
      const team = (save.team || []).map(u => monByUid(save, u)).filter(Boolean).concat([{ id: st.id, level: st.level }]);
      for (let guard = 0; guard < 4; guard++) {
        const next = (data.evo[st.id] || []).find(e => e.level != null && st.level >= e.level
          && daytimeMatches(data, save, cfg.TIME_EVOLUTIONS?.[e.to])
          && (!e.party || team.some(t => t.id === e.party)));
        if (!next || !data.species[next.to]) break;
        out.evolutions.push({ from: st.id, to: next.to, level: st.level });
        st.id = next.to;
      }
    };
    const gain = amount => {
      st.xp += amount;
      let guard = 0;
      while (st.level < cap && st.xp >= need(st.level) && guard++ < 200) {
        st.xp -= need(st.level); st.level++; evolve();
      }
      if (st.level >= cap) st.xp = 0;
    };
    let guard = 0;
    while (st.level < cap && st.xp >= need(st.level) && guard++ < 500) { st.xp -= need(st.level); st.level++; evolve(); }
    if (st.level >= cap) { st.xp = 0; out.to = { level: st.level, xp: 0 }; return out; }
    out.capped = false;
    const M = cap - st.level;
    const needs = [];
    let D = -st.xp;
    for (let L = st.level; L < cap; L++) { const n = need(L); needs.push(n); D += n; }
    const P = [D];
    for (let r = 1; r <= M; r++) P.push(P[r - 1] - needs[M - r]);
    const counts = {};
    for (const id of Object.keys(cfg.EXP_CANDIES || {}))
      counts[id] = Math.max(0, Math.floor(+(save.items?.[id] || 0)));
    const rareCount = Math.max(0, Math.floor(+(save.items?.['rare-candy'] || 0)));
    out.inventory = { ...counts, 'rare-candy': rareCount };
    const types = Object.keys(counts)
      .filter(id => counts[id] > 0)
      .map(id => ({ id, xp: candyXpFor(data, save, id), n: counts[id] }))
      .filter(t => t.xp > 0)
      .sort((a, b) => b.xp - a.xp);
    let use = {}, rareUse = 0, waste = 0, missing = 0, reachable = false;
    const totalXp = types.reduce((sum, t) => sum + t.xp * t.n, 0);
    const tiers = Object.keys(cfg.EXP_CANDIES || {}).map(id => ({ id, xp: candyXpFor(data, save, id) }))
      .filter(t => t.xp > 0).sort((a, b) => a.xp - b.xp);
    const xpSmall = tiers[0]?.xp || 1;
    const weight = {};
    tiers.forEach((t, i) => { weight[t.id] = t.xp / xpSmall * Math.pow(CANDY_PREMIUM, i); });
    const rareWeight = needs.reduce((a, b) => a + b, 0) / Math.max(1, needs.length) / xpSmall * Math.pow(CANDY_PREMIUM, tiers.length);
    const greedyPlan = () => {
      use = {}; rareUse = 0; waste = 0; missing = 0; reachable = false;
      let T = 0;
      for (const t of types) {
        const n = Math.min(t.n, Math.floor((D - T) / t.xp));
        if (n > 0) { use[t.id] = n; T += n * t.xp; }
      }
      const pick = types.filter(t => (use[t.id] || 0) < t.n).sort((a, b) => a.xp - b.xp)[0];
      if (T >= D) { waste = T - D; reachable = true; }
      else if (pick && T + pick.xp >= D) { use[pick.id] = (use[pick.id] || 0) + 1; waste = T + pick.xp - D; reachable = true; }
      else missing = D - T;
    };
    const costOf = (u, r) => types.reduce((c, t) => c + (u[t.id] || 0) * (weight[t.id] + CANDY_CLICK), 0)
      + r * (rareWeight + CANDY_CLICK);
    const clicksOf = (u, r) => types.reduce((c, t) => c + (u[t.id] || 0), 0) + r;
    const rank = (w, cost, clicks) => ({ w, cost, clicks });
    const wins = (a, b) => byClicks
      ? (a.clicks !== b.clicks ? a.clicks < b.clicks
        : a.cost !== b.cost ? a.cost < b.cost : a.w < b.w)
      : (a.w !== b.w ? a.w < b.w
        : a.cost !== b.cost ? a.cost < b.cost : a.clicks < b.clicks);
    if (types.length) {
      const sol = solveCandies(types, rareCount, M, D, P, weight, rareWeight, byClicks);
      if (sol === null) {
        greedyPlan();
      } else if (sol) {
        use = sol.use; rareUse = sol.rareUse; waste = sol.waste; reachable = true;
        if (sol.partial) {
          const kept = { use, rareUse, rank: rank(waste, costOf(use, rareUse), clicksOf(use, rareUse)) };
          greedyPlan();
          const greedyWins = reachable && wins(rank(waste, costOf(use, rareUse), clicksOf(use, rareUse)), kept.rank);
          if (!greedyWins) {
            use = kept.use; rareUse = kept.rareUse; waste = kept.rank.w; reachable = true; missing = 0;
          }
        }
      } else {
        use = { ...counts };
        rareUse = rareCount;
        let rr = M;
        while (rr > 0 && P[rr - 1] <= totalXp) rr--;
        missing = rareCount > 0 && rr > rareCount ? D - P[rr - rareCount] : D - totalXp;
      }
    } else if (rareCount >= M) {
      rareUse = M; reachable = true;
    } else {
      rareUse = rareCount;
      missing = rareCount > 0 ? D - P[M - rareCount] : D;
    }
    if (rareUse > rareCount || types.some(t => (use[t.id] || 0) > t.n)) {
      log('warn', 'candy: plan over the bag, greedy fallback', { use, rareUse });
      greedyPlan();
    }
    for (const t of types) {
      const n = use[t.id] || 0;
      if (!n) continue;
      out.steps.push({ id: t.id, count: n });
      for (let i = 0; i < n; i++) { gain(t.xp); out.trace.push({ id: t.id, level: st.level, xp: st.xp }); }
    }
    if (rareUse) {
      out.steps.push({ id: 'rare-candy', count: rareUse });
      for (let i = 0; i < rareUse; i++) {
        gain(need(st.level) - st.xp);
        out.trace.push({ id: 'rare-candy', level: st.level, xp: st.xp });
      }
    }
    out.reachable = reachable;
    out.wasteXp = waste;
    out.missingXp = missing;
    out.clicks = out.steps.reduce((n, s) => n + s.count, 0);
    out.to = { level: st.level, xp: st.xp };
    return out;
  }
  function zoneCounterMove(mon, target, zone, eng, data) {
    const asMove = key => {
      const mv = data.moves[key];
      return mv ? { key, type: mv.type, cat: mv.cat, power: eng.movePower(key, mon), acc: eng.moveAcc(key, mon) } : null;
    };
    if (zone.counter && data.moves[zone.counter]) return asMove(zone.counter);
    const own = data.species[mon.id]?.types || [];
    const targetTypes = data.species[target.id]?.types || target.types || [];
    const learn = state.learnAll?.learnAll?.[mon.id] || [];
    const stab = [...new Set(learn
      .filter(([lv, key]) => lv <= mon.level && !data.cfg.MOVE_BLACKLIST.includes(key) && data.moves[key]
        && eng.movePower(key, mon) > 0 && own.includes(data.moves[key].type)
        && effRaw(data.moves[key].type, targetTypes) !== 0)
      .map(([, key]) => key))]
      .sort((a, b) => eng.movePower(a, mon) - eng.movePower(b, mon));
    if (stab.length) return asMove(stab[(stab.length - 1) >> 1]);
    const key = state.learnAll ? gameCounterKey(mon, target, null, eng, data, state.learnAll, {}) : null;
    return key ? asMove(key) : null;
  }
  // 精确计算首领光环倍率 A（普通队员 C = max(1, lv/100 * 1.15^rank)，闪光队员 C 恒为 1.0；Boss 血量×A、伤害×A²）
  function teamBossAura(team, data) {
    if (!team?.length) return 1;
    const cfg = data?.cfg || {};
    const maxLv = cfg.MAX_LEVEL ?? 100, rankStat = cfg.RANK_STAT ?? 1.15, rankMax = cfg.UNDERGROUND?.RANK_MAX ?? 5;
    const sum = team.reduce((a, c) => {
      const m = c.mon || c;
      const isSh = !!(c.proj?.shiny ?? m.shiny);
      if (isSh) return a + 1;
      const lv = Math.min(c.proj?.level ?? m.level ?? maxLv, maxLv);
      const rk = Math.min(rankMax, Math.floor(c.proj?.rank ?? m.rank ?? 0));
      return a + Math.max(1, (lv / maxLv) * Math.pow(rankStat, rk));
    }, 0);
    return Math.pow(sum / team.length, cfg.LEGEND_ZONE?.AURA || 1);
  }
  function legendBoss(zone, tier, team, eng, data) {
    const cfg = data.cfg;
    const sp = data.species[zone.id];
    if (!sp) return null;
    const level = zone.level || 100;
    const rank = tier ? Math.min(cfg.UNDERGROUND?.RANK_MAX ?? 5, Math.max(0, Math.floor(+tier))) : 0;
    const mon = { id: zone.id, level, types: sp.types, ...(!zone.mch ? { noHpBoost: true } : {}), ...(rank ? { rank } : {}), ...(zone.shiny ? { shiny: true } : {}) };
    const maxHp = eng.maxHp(mon);
    const rankStat = cfg.RANK_STAT ?? 1, rankMax = cfg.UNDERGROUND?.RANK_MAX ?? 5;
    const aura = team.length
      ? Math.pow(team.reduce((a, c) => a + (c.proj.shiny ? 1 : Math.max(1,
          Math.min(c.proj.level, cfg.MAX_LEVEL) / cfg.MAX_LEVEL * Math.pow(rankStat, Math.min(rankMax, Math.floor(c.proj.rank || c.mon?.rank || 0)))))
        , 0) / team.length, cfg.LEGEND_ZONE?.AURA || 1)
      : 1;
    const E = cfg.ELITE || {};
    const eliteHp = tier ? (E.HP?.[tier] ?? 1) : 1;
    const elitePower = tier ? (E.POWER?.[tier] ?? 1) : 1;
    const chroma = tier === 6;                       // the ✦ row: same shape, tier 6 in the game's log
    const adjOf = (tbl, ids) => { for (const i of ids) { const r = tbl && tbl[i]; if (r) return r; } return null; };
    const ids = [zone.formId, zone.id, state.legBoss].filter(x => x != null);
    const adj = tier ? (adjOf(data.legends?.eliteAdj, ids) || [1, 1]) : [1, 1];
    const chr = chroma ? (adjOf(data.legends?.eliteChroma, ids) || [1, 1]) : [1, 1];
    const adjRow = Array.isArray(adj[Math.max(0, (chroma ? 5 : tier) - 1)]) ? adj[Math.max(0, (chroma ? 5 : tier) - 1)] : [1, 1];
    const baseHp = E.BASE?.hp ?? cfg.LEGEND_ZONE?.HP ?? 3;
    const basePower = E.BASE?.power ?? cfg.LEGEND_ZONE?.POWER ?? .5;
    const hpKnob = tier ? baseHp * adjRow[0] * chr[0] * eliteHp : (zone.hp ?? cfg.LEGEND_ZONE?.HP ?? 3) * aura;
    const powerKnob = tier ? basePower * adjRow[1] * chr[1] * elitePower
      : (zone.power ?? cfg.LEGEND_ZONE?.POWER ?? .5) * aura * aura;
    const hp = Math.floor(maxHp * (1 + (cfg.ENEMY_HP_PER_ALLY ?? .7) * (cfg.TEAM_SIZE - 1)) * hpKnob);
    const resist = tier ? (E.RESIST?.[chroma ? 5 : tier] ?? E.RESIST?.[tier] ?? 1) : 1;
    const burst = zone.burst ? data.moves[zone.burst] : null;
    const wxDmg = zone.weather ? (cfg.WEATHER?.TYPES?.[zone.weather]?.damage || null) : null;
    const isNightZone = !!(zone.night || zone.when === 'night' || zone.moon);
    const nightDmg = isNightZone ? (cfg.NIGHT_DAMAGE || null) : null;
    const wxOf = type => {
      const w = (wxDmg && type && wxDmg[type] != null) ? wxDmg[type] : 1;
      const nt = (nightDmg && type && nightDmg[type] != null) ? nightDmg[type] : 1;
      return w * nt;
    };
    const memo = (eng.hitMemo ||= new Map());
    const zoneKey = zone.id + '|' + (zone.dmgMult ?? 1) + '|' + (rank || 0) + '|' + (zone.shiny ? 's' : '') + '|' + (zone.weather || '') + '|' + (isNightZone ? 'n' : '');
    const perZone = memo.get(zoneKey) || memo.set(zoneKey, new WeakMap()).get(zoneKey);
    const statMul = (cat, st) => {
      if (!st) return 1;
      const fx = cfg.STATUS_FX?.STAT?.[st];
      if (!fx) return 1;
      return ((cat === 'phys' && fx[0] === 'atk') || (cat === 'spec' && fx[0] === 'spa')) ? fx[1] : 1;
    };
    const rawHit = target => {
      let v = perZone.get(target);
      if (v == null) { v = rawHitOf(target); perZone.set(target, v); }
      return v;
    };
    const damageTo = (target, aliveN = cfg.TEAM_SIZE, bossStatus = null) => {
      const p = rawHit(target);
      const n = Math.max(1, Math.min(cfg.TEAM_SIZE, aliveN || cfg.TEAM_SIZE));
      const rage = cfg.LEGEND_ZONE?.RAGE ?? 8;
      const dm = zone.dmgMult ?? 1;
      const lz = cfg.LEGEND_ZONE || {};
      const mDmg = p.main * statMul(p.mainCat, bossStatus);
      const cDmg = p.c * statMul(p.cCat, bossStatus);
      const bDmg = p.b * statMul(p.bCat, bossStatus);
      const perRound = mDmg / n * dm + ((rage - 1) / rage) * (lz.COUNTER ?? .3) * cDmg + (n / rage) * (lz.BURST ?? 1) * bDmg;
      return perRound * powerKnob;
    };
    const rawHitOf = target => {
      const targetTypes = data.species[target.id]?.types || target.types || [];
      const mainMv = eng.bestMove(mon, targetTypes, target);
      const main = mainMv ? eng.moveDamage(mon, target, mainMv) * wxOf(mainMv.type) : eng.bestDamage(mon, target);
      const mainCat = mainMv?.cat || 'spec';
      const mainAcc = mainMv?.acc ?? 100;
      const cm = zoneCounterMove(mon, target, zone, eng, data);
      const c = cm ? eng.moveDamage(mon, target, cm) * wxOf(cm.type) : 0;
      const cCat = cm?.cat || mainCat;
      const cAcc = cm?.acc ?? 100;
      const burstImmune = !!(burst && eng.typeEff(burst.type, targetTypes) === 0);
      const bMv = (burst && !burstImmune)
        ? { type: burst.type, cat: burst.cat, power: eng.movePower(zone.burst), acc: eng.moveAcc(zone.burst) }
        : mainMv;
      const b = bMv ? eng.moveDamage(mon, target, bMv) * wxOf(bMv.type) : main;
      const bCat = bMv?.cat || mainCat;
      const bAcc = bMv?.acc ?? 100;
      return { main, mainCat, mainAcc, c, cCat, cAcc, b, bCat, bAcc };
    };
    const bossSt = eng.statsOf(mon);
    const mainBiasCat = (burst?.cat) || ((bossSt?.spa ?? 0) >= (bossSt?.atk ?? 0) ? 'spec' : 'phys');
    // 收集 Boss 实际可用的全部攻击招式（供真实 ir() 全体 AOE 统一择优使用，避免对不同队友同时放不同招式）
    const aoePoolMap = new Map();
    for (const [lv, key] of learnOfSim(mon)) {
      if (lv > level || cfg.MOVE_BLACKLIST.includes(key)) continue;
      const mv = data.moves[key];
      if (!mv) continue;
      const power = eng.movePower(key, mon);
      if (power <= 0) continue;
      const acc = eng.moveAcc(key, mon);
      const stab = (sp.types || []).includes(mv.type) ? 1.5 : 1;
      const effPow = power * stab * wxOf(mv.type) * (acc / 100);
      const sig = mv.type + '|' + mv.cat;
      const prev = aoePoolMap.get(sig);
      if (!prev || effPow > prev.effPow) aoePoolMap.set(sig, { key, type: mv.type, cat: mv.cat, power, acc, effPow });
    }
    const aoePool = [...aoePoolMap.values()];
    return {
      zone, mon, types: sp.types, level, maxHp, hp, resist, powerKnob, damageTo, rawHit,
      wxOf, statMul, spe: bossSt?.spe ?? 100, mainBiasCat, aoePool, aura
    };
  }
  const bossHurt = (cfg, tier) => tier ? (cfg.ELITE?.HURT?.[tier] ?? cfg.BOSS_STATUS?.HURT ?? 60) : (cfg.BOSS_STATUS?.HURT ?? 60);
  const bossResist = tier => tier ? (state.data.cfg.ELITE?.RESIST?.[tier] ?? 1) : 1;
  const statusPlanMemo = new WeakMap();
  function legendStatusPlan(c, boss, tier, eng, data) {
    let per = statusPlanMemo.get(c);
    if (!per) statusPlanMemo.set(c, per = new Map());
    const key = boss.mon.id + '|' + tier + '|' + (boss.mon.shiny ? 's' : '') + '|' + (c.proj?.ban?.join(',') || '');
    let base = per.get(key);
    if (!base) per.set(key, base = legendStatusBase(c, boss, tier, eng, data));
    const tick = boss.hp / bossHurt(data.cfg, tier);
    return {
      land: base.land, dot: tick * base.dotP, para: tick * base.paraP,
      poisonUp: base.poisonUp, burnUp: base.burnUp,
      sm: base.sm, sec: base.sec
    };
  }
  function legendStatusBase(c, boss, tier, eng, data) {
    const cfg = data.cfg;
    if (!cfg.BOSS_STATUS) return { land: {}, dotP: 0, paraP: 0, lockP: 0, poisonUp: 0, burnUp: 0, sm: null, sec: null };
    const canLand = { poison: 0, burn: 0, paralysis: 0, sleep: 0, freeze: 0 };
    const sm = simStatusMove(c.proj, boss.mon);            // the game's cr(): its status move
    const atk = eng.bestMove(c.proj, boss.types, boss.mon);          // the game's Rt(): its attack
    const res = bossResist(tier);
    const smRate = sm ? (cfg.STATUS_MOVE_CHANCE ?? .3) : 0;
    if (sm && sm.status in canLand) canLand[sm.status] += smRate * sm.chance / 100;
    const secRaw = atk && data.statusMoves?.[atk.key];
    let sec = null;
    if (secRaw && secRaw[0] in canLand && canStatus(boss.mon, secRaw[0])) {
      const ch = Math.min(secRaw[1], statusCap(atk.key));
      canLand[secRaw[0]] += (1 - smRate) * (atk.acc / 100) * ch / 100;
      sec = { status: secRaw[0], chance: ch * res };
    }
    for (const k of Object.keys(canLand)) canLand[k] = Math.min(1, canLand[k] * res);
    const dotTurns = cfg.BOSS_STATUS.DOT_TURNS ?? 4;
    const expect = (p, turns) => p > 0 ? turns * p / (turns * p + 1) : 0;
    return {
      land: canLand,
      dotP: expect(canLand.poison + canLand.burn, dotTurns),
      poisonUp: expect(canLand.poison, dotTurns),
      burnUp: expect(canLand.burn, dotTurns),
      paraP: expect(canLand.paralysis, cfg.STATUS_FX?.PARA_TURNS ?? 3),
      lockP: expect(canLand.sleep + canLand.freeze, 1.5),
      sm: sm && sm.status in canLand ? { status: sm.status, acc: sm.chance * res } : null,
      sec,
    };
  }
  function legendParts(c, boss, tier, eng, data) {
    const mv = eng.bestMove(c.proj, boss.types, boss.mon);
    let dps = 0;
    if (mv) dps = eng.damage(c.proj, boss.mon, mv, eng.typeEff(mv.type, boss.types)) * boss.wxOf(mv.type) * (mv.acc / 100);
    const alive = Math.min(400, c.hp / Math.max(1, boss.damageTo(c.proj)));
    const st = legendStatusPlan(c, boss, tier, eng, data);
    // 毒(-25%特攻)/烧(-25%物攻) 减伤收益加权（匹配 STATUS_FX.STAT 真实减伤价值）
    const debuffUp = boss.mainBiasCat === 'spec' ? (st.poisonUp || 0) : (st.burnUp || 0);
    const debuffCredit = debuffUp > 0 ? boss.hp * 0.14 * debuffUp : 0;
    return { value: dps * alive, dps, alive, dot: st.dot + debuffCredit, para: st.para, land: st.land };
  }
  function legendTeamScore(parts, data) {
    const cfg = data.cfg;
    const coef = cfg.STATUS_TEAM || [1, .5];
    const dots = parts.map(p => p.dot).sort((a, b) => b - a);
    let dotCred = 0;
    dots.forEach((d, i) => { dotCred += d * (coef[i] ?? 0); });
    const para = parts.reduce((a, p) => a + p.para, 0);
    return parts.reduce((a, p) => a + p.value, 0) + dotCred - (dotCred > 0 ? (cfg.STATUS_PARA_COST ?? 1) * para : 0);
  }
  function legendStatusRates(plans) {
    let pPoison = 1, pBurn = 1, pPara = 1;
    for (const p of plans) {
      pPoison *= 1 - (p.land.poison || 0);
      pBurn *= 1 - (p.land.burn || 0);
      pPara *= 1 - (p.land.paralysis || 0);
    }
    return { pPoison: 1 - pPoison, pBurn: 1 - pBurn, pDot: 1 - pPoison * pBurn, pPara: 1 - pPara };
  }
  function legendStatusRound(st, rates, tick, cfg, roll) {
    const bs = cfg.BOSS_STATUS;
    if (!bs) return { dot: 0, blunt: 1, status: null };
    if (!roll) {
      return {
        dot: tick * rates.pDot,
        blunt: 1 - (bs.PARA_BLOCK ?? .2) * rates.pPara,
        status: rates.pPoison >= rates.pBurn ? (rates.pPoison > 0.05 ? 'poison' : null) : (rates.pBurn > 0.05 ? 'burn' : null),
        pPoison: rates.pPoison, pBurn: rates.pBurn,
      };
    }
    if (!st.status) {
      if (rnd() < rates.pDot) {
        st.status = rnd() * (rates.pPoison + rates.pBurn) < rates.pPoison ? 'poison' : 'burn';
        st.bit = 0;
      } else if (rnd() < rates.pPara) { st.status = 'paralysis'; st.bit = 0; }
    }
    const active = st.status || null;
    let dot = 0, blunt = 1;
    if (active === 'poison' || active === 'burn') {
      dot = tick;
      st.bit = (st.bit || 0) + 1;
      if (st.bit >= (bs.DOT_TURNS ?? 4)) { delete st.status; delete st.bit; }
    } else if (active === 'paralysis') {
      blunt = 1 - (bs.PARA_BLOCK ?? .2);
      st.bit = (st.bit || 0) + 1;
      if (st.bit >= (cfg.STATUS_FX?.PARA_TURNS ?? 3)) { delete st.status; delete st.bit; }
    }
    return { dot, blunt, status: active };
  }
  function legendPrep(team, boss, tier, eng, data) {
    const cfg = data.cfg;
    const lz = cfg.LEGEND_ZONE || {};
    const dm = boss.zone?.dmgMult ?? 1;
    const pk = boss.powerKnob || 1;
    const staticDmg = boss.zone?.mch ? (cfg.ENEMY_DAMAGE?.wild ?? 0.85) : (cfg.ENEMY_DAMAGE?.static ?? 1);
    const counterK = (lz.COUNTER ?? .3) * pk * staticDmg;
    const burstK = (lz.BURST ?? 1) * pk * staticDmg;
    const aoeK = dm * pk;
    return team.map(c => {
      const mv = eng.bestMove(c.proj, boss.types, boss.mon);
      const wx = mv ? boss.wxOf(mv.type) : 1;
      const eff = mv ? eng.typeEff(mv.type, boss.types) : 0;
      const base = mv ? eng.damage(c.proj, boss.mon, mv, eff) * wx : 0;
      const mh = mv ? (cfg.MULTI_HIT?.[mv.key] ?? null) : null;
      let multiScale = null;
      if (mh != null && base > 0) {
        const totalPow = mv.power || 1;
        if (Array.isArray(mh)) multiScale = mh.map(p => (base / 0.925) * (p / totalPow));
        else if (mh === '2-5') multiScale = { kind: '2-5', perHit: (base / 0.925) * ((data.moves[mv.key]?.power || 0) / totalPow) };
        else if (typeof mh === 'number' && mh > 1) multiScale = { kind: 'fixed', n: mh, perHit: (base / 0.925) / mh };
      }
      const rh = boss.rawHit(c.proj);
      const toRaw = (val, acc) => (val > 0 && acc > 0) ? (val / (0.925 * (acc / 100))) : 0;
      const st = eng.statsOf(c.proj);
      const plan = legendStatusPlan(c, boss, tier, eng, data);
      const targetTypes = data.species[c.proj.id]?.types || c.proj.types || [];
      const aoeByMv = (boss.aoePool || []).map(bmv => {
        const e2 = eng.typeEff(bmv.type, targetTypes);
        if (e2 === 0) return 0;
        const d = eng.damage(boss.mon, c.proj, bmv, e2) * boss.wxOf(bmv.type);
        return (d / 0.925) * aoeK;
      });
      return {
        c, hp: c.hpCur != null ? c.hpCur : c.hp, spe: st?.spe ?? 100,
        base, atkRaw: base / 0.925, atkType: mv?.type || null, multiScale, acc: mv ? mv.acc / 100 : 0, acc100: mv ? mv.acc : 0,
        aoeRaw: toRaw(rh.main, rh.mainAcc) * aoeK, aoeCat: rh.mainCat, aoeAcc: rh.mainAcc, aoeByMv,
        ctrRaw: toRaw(rh.c, rh.cAcc) * counterK, ctrCat: rh.cCat, ctrAcc: rh.cAcc,
        bstRaw: toRaw(rh.b, rh.bAcc) * burstK, bstCat: rh.bCat, bstAcc: rh.bAcc,
        hit: boss.damageTo(c.proj), plan,
      };
    });
  }
  // 零 GC 高速版神兽/精英/超级团战单场战斗模拟（完整对齐 v0.6.332：含睡眠/冰冻 LOCK_MAX+LOCK_CD+FADE、麻痹衰减、RAGE_TEAM、连击与夜间增伤）
  function legendFightOnce(team, boss, tier, eng, data, prep = legendPrep(team, boss, tier, eng, data)) {
    const cfg = data.cfg;
    const bs = cfg.BOSS_STATUS || {};
    const mLen = prep.length;
    if (!mLen) return { win: false, rounds: 0, bossHpLeft: boss.hp, survFrac: 0 };
    const hpArr = new Float64Array(mLen);
    const pityArr = new Uint8Array(mLen);
    const activeIdx = new Int8Array(mLen);
    let maxHpTotal = 0;
    for (let i = 0; i < mLen; i++) {
      hpArr[i] = prep[i].hp;
      activeIdx[i] = i;
      maxHpTotal += prep[i].hp;
    }
    let aliveN = mLen;
    const tick = Math.max(1, Math.floor(boss.hp / bossHurt(cfg, tier)));
    const rageMax = cfg.LEGEND_ZONE?.RAGE ?? 8;
    const rageStep = (cfg.LEGEND_ZONE?.RAGE_TEAM !== false) ? ((cfg.TEAM_SIZE ?? 6) / mLen) : 1;
    const statusMoveChance = cfg.STATUS_MOVE_CHANCE ?? .3;
    const dotTurns = bs.DOT_TURNS ?? 4;
    const defaultParaTurns = cfg.STATUS_FX?.PARA_TURNS ?? 3;
    const paraBlock = bs.PARA_BLOCK ?? .2;
    const lockMax = bs.LOCK_MAX ?? 2;
    const lockCdSet = (bs.LOCK_CD ?? 2) + 1;
    const fadeMap = bs.FADE || { sleep: [2, 1], freeze: [2, 1], paralysis: [3, 2, 1] };
    const fullParaChance = cfg.FULL_PARA_CHANCE ?? .25;
    const thawChance = cfg.THAW_CHANCE ?? .2;
    const critChance = cfg.CRIT_CHANCE ?? (1 / 24);
    const critMult = cfg.CRIT_MULT ?? 1.5;
    const srStep = cfg.STATUS_RESIST?.STEP ?? .6;
    const srFloor = cfg.STATUS_RESIST?.FLOOR ?? .25;
    const mhOdds = cfg.MULTI_HIT_ODDS || [0.35, 0.35, 0.15, 0.15];
    const pool = boss.aoePool;
    const poolLen = pool ? pool.length : 0;
    const orderIdx = new Int8Array(mLen + 1); // -1 = boss, >=0 = prep index
    const orderKey = new Float64Array(mLen + 1);
    let bossHp = boss.hp, rounds = 0, rage = 0;
    let bStatus = null, bBit = 0, bLost = 0, bSleep = 0, bStCap = 99, bLockCd = 0;
    let srHits = 0; // shared STATUS_RESIST counter on boss (sleep/freeze/paralysis)
    let bPityMiss = false;
    const clearLock = () => { bStatus = null; bBit = 0; bLost = 0; bSleep = 0; bStCap = 99; bLockCd = lockCdSet; };
    const tryInflictBoss = (stName, chance100) => {
      if (bStatus) return false;
      const isLock = stName === 'sleep' || stName === 'freeze';
      if (isLock && bLockCd > 0) return false;
      const resists = isLock || stName === 'paralysis';
      const decay = resists ? Math.max(srFloor, Math.pow(srStep, srHits)) : 1;
      if (rnd() * 100 >= chance100 * decay) return false;
      bStatus = stName; bBit = 0; bLost = 0;
      if (resists) {
        srHits++;
        const fArr = fadeMap[stName];
        bStCap = fArr?.length ? fArr[Math.min(srHits, fArr.length) - 1] : (stName === 'paralysis' ? defaultParaTurns : lockMax);
        if (stName === 'sleep') bSleep = 1 + Math.floor(rnd() * bStCap);
      } else {
        bStCap = 99;
      }
      return true;
    };
    const rollOne = (raw, acc100, isBoss, slotIdx) => {
      if (raw <= 0) return 0;
      if (isBoss) {
        if (bPityMiss) bPityMiss = false;
        else if (acc100 < 100 && rnd() * 100 > acc100) { bPityMiss = true; return 0; }
      } else {
        if (pityArr[slotIdx]) pityArr[slotIdx] = 0;
        else if (acc100 < 100 && rnd() * 100 > acc100) { pityArr[slotIdx] = 1; return 0; }
      }
      let d = raw * (0.85 + rnd() * 0.15);
      if (rnd() < critChance) d *= critMult;
      return Math.max(1, Math.round(d));
    };
    const rollAllyAtk = (p, slotIdx) => {
      if (p.atkRaw <= 0) return 0;
      if (pityArr[slotIdx]) pityArr[slotIdx] = 0;
      else if (p.acc100 < 100 && rnd() * 100 > p.acc100) { pityArr[slotIdx] = 1; return 0; }
      const ms = p.multiScale;
      if (!ms) {
        let d = p.atkRaw * (0.85 + rnd() * 0.15);
        if (rnd() < critChance) d *= critMult;
        return Math.max(1, Math.round(d));
      }
      let sum = 0;
      if (Array.isArray(ms)) {
        for (let k = 0; k < ms.length; k++) {
          let d = ms[k] * (0.85 + rnd() * 0.15);
          if (rnd() < critChance) d *= critMult;
          sum += Math.max(1, Math.round(d));
        }
      } else if (ms.kind === '2-5') {
        let w = rnd(), hits = 2;
        for (let g = 0; g < mhOdds.length && (w -= mhOdds[g]) > 0; g++) hits = g + 3;
        for (let k = 0; k < hits; k++) {
          let d = ms.perHit * (0.85 + rnd() * 0.15);
          if (rnd() < critChance) d *= critMult;
          sum += Math.max(1, Math.round(d));
        }
      } else {
        for (let k = 0; k < ms.n; k++) {
          let d = ms.perHit * (0.85 + rnd() * 0.15);
          if (rnd() < critChance) d *= critMult;
          sum += Math.max(1, Math.round(d));
        }
      }
      return sum;
    };
    const removeAliveAt = pos => {
      aliveN--;
      if (pos < aliveN) activeIdx[pos] = activeIdx[aliveN];
    };
    while (bossHp > 0 && aliveN > 0 && rounds < 200) {
      rounds++;
      if (bLockCd > 0) bLockCd--;
      // 无分配插入排序决定速度顺序（Boss + 存活我方，麻痹速 ×0.25）
      const oLen = aliveN + 1;
      orderIdx[0] = -1;
      orderKey[0] = boss.spe * (bStatus === 'paralysis' ? 0.25 : 1) + rnd() * 0.01;
      for (let i = 0; i < aliveN; i++) {
        const si = activeIdx[i];
        orderIdx[i + 1] = si;
        orderKey[i + 1] = prep[si].spe + rnd() * 0.01;
      }
      for (let i = 1; i < oLen; i++) {
        const idx = orderIdx[i], key = orderKey[i];
        let j = i - 1;
        while (j >= 0 && orderKey[j] < key) {
          orderIdx[j + 1] = orderIdx[j];
          orderKey[j + 1] = orderKey[j];
          j--;
        }
        orderIdx[j + 1] = idx;
        orderKey[j + 1] = key;
      }
      for (let oi = 0; oi < oLen; oi++) {
        if (bossHp <= 0 || aliveN <= 0) break;
        const who = orderIdx[oi];
        if (who < 0) {
          // Boss 行动门控（精确对齐 jn()：sleep/freeze LOCK_MAX+FADE，paralysis 25%）
          let skip = false;
          if (bStatus === 'sleep' || bStatus === 'freeze') {
            const cap = lockMax < bStCap ? lockMax : bStCap;
            if (bLost < cap && (bStatus === 'sleep' ? bLost < bSleep : rnd() >= thawChance)) {
              bLost++; skip = true;
            } else {
              clearLock();
            }
          } else if (bStatus === 'paralysis') {
            bBit++;
            if (rnd() < fullParaChance) skip = true;
          }
          if (!skip) {
            const n = aliveN;
            if (poolLen > 0) {
              let bestMi = 0, bestSum = -1;
              for (let mi = 0; mi < poolLen; mi++) {
                const pm = pool[mi];
                const mul = boss.statMul(pm.cat, bStatus) * (pm.acc / 100);
                let s = 0;
                for (let i = 0; i < n; i++) s += prep[activeIdx[i]].aoeByMv[mi];
                if (s * mul > bestSum) { bestSum = s * mul; bestMi = mi; }
              }
              const bm = pool[bestMi];
              const mult = boss.statMul(bm.cat, bStatus);
              for (let i = aliveN - 1; i >= 0; i--) {
                const si = activeIdx[i];
                const raw = prep[si].aoeByMv[bestMi];
                if (raw <= 0) continue;
                const d = rollOne((raw / n) * mult, bm.acc, true, 0);
                hpArr[si] -= d;
                if (hpArr[si] <= 0) removeAliveAt(i);
              }
            } else {
              for (let i = aliveN - 1; i >= 0; i--) {
                const si = activeIdx[i];
                const p = prep[si];
                const mult = boss.statMul(p.aoeCat, bStatus);
                const d = rollOne((p.aoeRaw / n) * mult, p.aoeAcc, true, 0);
                hpArr[si] -= d;
                if (hpArr[si] <= 0) removeAliveAt(i);
              }
            }
          }
          // 回合末异常结算（对齐 Mo()）
          if (bStatus === 'poison' || bStatus === 'burn') {
            bossHp -= tick;
            bBit++;
            if (bBit >= dotTurns) { bStatus = null; bBit = 0; }
          } else if (bStatus === 'paralysis') {
            const pCap = bStCap < 99 ? bStCap : defaultParaTurns;
            if (bBit >= pCap) { bStatus = null; bBit = 0; bStCap = 99; }
          }
        } else {
          if (hpArr[who] <= 0) continue;
          const p = prep[who];
          let hitBoss = false;
          const sm = p.plan.sm;
          if (!bStatus && sm && !(bLockCd > 0 && (sm.status === 'sleep' || sm.status === 'freeze')) && rnd() < statusMoveChance) {
            tryInflictBoss(sm.status, sm.acc);
          } else if (p.atkRaw > 0) {
            const d = rollAllyAtk(p, who);
            if (d > 0) {
              bossHp -= d;
              hitBoss = true;
              if (bStatus === 'freeze' && p.atkType === 'fire') clearLock();
              const sec = p.plan.sec;
              if (!bStatus && sec) tryInflictBoss(sec.status, sec.chance);
            }
          }
          if (bossHp <= 0 || aliveN <= 0) break;
          // 真实 wr()：睡眠/冰冻跳过怒气和反击；麻痹 20% 概率封反击；RAGE_TEAM 按 6/人数 涨怒气
          if (hitBoss && bStatus !== 'sleep' && bStatus !== 'freeze') {
            if (!(bStatus === 'paralysis' && rnd() < paraBlock)) {
              rage = Math.min(rageMax, rage + rageStep);
              if (rage >= rageMax - 1e-9) {
                rage = 0;
                for (let i = aliveN - 1; i >= 0; i--) {
                  const si = activeIdx[i];
                  const tp = prep[si];
                  const mult = boss.statMul(tp.bstCat, bStatus);
                  const d = rollOne(tp.bstRaw * mult, tp.bstAcc, true, 0);
                  hpArr[si] -= d;
                  if (hpArr[si] <= 0) removeAliveAt(i);
                }
              } else {
                const pos = Math.floor(rnd() * aliveN);
                const si = activeIdx[pos];
                const tp = prep[si];
                const mult = boss.statMul(tp.ctrCat, bStatus);
                const d = rollOne(tp.ctrRaw * mult, tp.ctrAcc, true, 0);
                hpArr[si] -= d;
                if (hpArr[si] <= 0) removeAliveAt(pos);
              }
            }
          }
        }
      }
    }
    let hpLeftSum = 0;
    for (let i = 0; i < aliveN; i++) hpLeftSum += Math.max(0, hpArr[activeIdx[i]]);
    return {
      win: bossHp <= 0,
      rounds,
      bossHpLeft: Math.max(0, bossHp),
      survFrac: maxHpTotal > 0 ? hpLeftSum / maxHpTotal : 0,
    };
  }
  // CRN 共随机数神兽/精英批量蒙特卡洛评估（极速低方差：同批队伍面对完全一致的随机种子流）
  function legendEvalCRN(team, zone, tier, eng, data, runs = 40, seedBase = 0x51a7c3) {
    const boss = legendBoss(zone, tier, team, eng, data);
    if (!boss || !team.length) return { winRate: 0, avgWinRounds: 999, avgRounds: 999, avgHpFrac: 1, avgSurvFrac: 0, wins: 0, runs };
    const prep = legendPrep(team, boss, tier, eng, data);
    let wins = 0, winRoundsSum = 0, roundsSum = 0, hpLeftFracSum = 0, survSum = 0;
    const prevRnd = simRnd;
    try {
      for (let i = 0; i < runs; i++) {
        simRnd = mulberry32((seedBase + Math.imul(i + 1, 0x9E3779B1)) >>> 0);
        const r = legendFightOnce(team, boss, tier, eng, data, prep);
        roundsSum += r.rounds;
        if (r.win) { wins++; winRoundsSum += r.rounds; survSum += r.survFrac; }
        else { hpLeftFracSum += r.bossHpLeft / Math.max(1, boss.hp); }
      }
    } finally { simRnd = prevRnd; }
    return {
      winRate: wins / runs,
      avgWinRounds: wins ? winRoundsSum / wins : 999,
      avgRounds: roundsSum / runs,
      avgHpFrac: (runs - wins) ? hpLeftFracSum / (runs - wins) : 0,
      avgSurvFrac: wins ? survSum / wins : 0,
      wins, runs,
    };
  }
  const SEC_PER_ROUND = 2.5;
  const CAPTURE_SEC = 2.5;
  function legendOdds(zone, tier, team, eng, data, save, runs = 200) {
    const boss = legendBoss(zone, tier, team, eng, data);
    if (!boss || !team.length) return null;
    let wins = 0, roundsSum = 0;
    const prep = legendPrep(team, boss, tier, eng, data);
    for (let i = 0; i < runs; i++) {
      const r = legendFightOnce(team, boss, tier, eng, data, prep);
      if (r.win) { wins++; roundsSum += r.rounds; }
    }
    const winChance = wins / runs;
    const rounds = wins ? roundsSum / wins : 0;
    const cfg = data.cfg;
    const sp = data.species[zone.id];
    const buffEntry = save?.buffs?.capture;
    const buff = buffEntry && buffEntry.until > Date.now()
      ? (cfg.BUFF_BERRIES?.[buffEntry.key]?.mult ?? 1) : 1;
    const rate = sp
      ? (legendSp(sp) ? (cfg.LEGENDARY_CAPTURE_RATE ?? 3) : (sp.captureRate ?? 45) * (cfg.CAPTURE_BONUS ?? .6)) / 255
      : 0;
    const pCatch = (zone.mcap || tier === 6)
      ? (cfg.ELITE?.CHROMA?.CATCH ?? 0.01)
      : zone.roam
        ? Math.min((cfg.CAPTURE_MAX ?? .6) * buff, (cfg.ROAMING?.CATCH ?? .04) * buff)
        : Math.min((cfg.CAPTURE_MAX ?? .6) * buff, rate * buff);
    const speed = save?.adv?.speed ?? 1;
    const secPerRound = SEC_PER_ROUND * (4 / Math.max(1, speed));
    const runMs = (rounds * secPerRound + CAPTURE_SEC) * 1000;
    const q = winChance * pCatch;
    const expected = q > 0 ? Math.min(9999, 1 / q) : 9999;
    const fails = q > 0 ? Math.pow(1 - q, 100) : 1;
    const hasAura = !tier && !zone?.mega && !zone?.mcap;
    const aura = hasAura ? teamBossAura(team, data) : 1;
    return {
      winChance, rounds: Math.round(rounds), pCatch, attempts: expected,
      runMs, totalMs: expected * runMs, guaranteed: fails, speed,
      aura: hasAura ? aura : null,
      noCatch: (tier && !zone.mcap && tier !== 6) ? true : zone.uncatchable ? 'mega' : false
    };
  }
  function simulateLegend(team, boss, tier, eng, data) {
    const cfg = data.cfg;
    const alive = legendPrep(team, boss, tier, eng, data);
    const tick = boss.hp / bossHurt(cfg, tier);
    const st = {};
    let bossHp = boss.hp, rounds = 0, dealt = 0;
    while (bossHp > 0 && alive.length && rounds < 200) {
      let dps = 0;
      for (const a of alive) {
        // 含 miss 保底后的真实期望命中率 1 / (2 - acc)
        const effAcc = a.acc > 0 ? (1 / (2 - a.acc)) : 0;
        dps += a.base * effAcc;
      }
      const status = legendStatusRound(st, legendStatusRates(alive.map(a => a.plan)), tick, cfg, false);
      const hit = dps + status.dot;
      bossHp -= hit;
      dealt += hit;
      rounds++;
      // 按毒/烧期望覆盖率计算 Boss 减伤后的真实每回合承伤
      const pP = status.pPoison || 0, pB = status.pBurn || 0;
      const pN = Math.max(0, 1 - pP - pB);
      for (const a of alive) {
        const dNone = boss.damageTo(a.c.proj, alive.length, null);
        const dP = pP > 0 ? boss.damageTo(a.c.proj, alive.length, 'poison') : dNone;
        const dB = pB > 0 ? boss.damageTo(a.c.proj, alive.length, 'burn') : dNone;
        a.hp -= (pN * dNone + pP * dP + pB * dB) * status.blunt;
      }
      for (let i = alive.length - 1; i >= 0; i--) if (alive[i].hp <= 0) alive.splice(i, 1);
    }
    const teamHp = team.reduce((a, c) => a + (c.hpCur != null ? c.hpCur : c.hp), 0);
    const perRound = team.length ? team.reduce((a, c) => a + boss.damageTo(c.proj), 0) / team.length : 0;
    return {
      win: bossHp <= 0,
      roundsKill: bossHp <= 0 ? rounds : Infinity,
      roundsDie: perRound > 0 ? teamHp / perRound : 999,
      hpLeft: Math.max(0, bossHp),
      dealt
    };
  }
  function evaluateLegendTeam(team, zone, tier, eng, data) {
    const boss = legendBoss(zone, tier, team, eng, data);
    if (!boss) return 0;
    const res = simulateLegend(team, boss, tier, eng, data);
    if (state.preset === 'offense') {
      if (!res.win) return res.dealt / Math.max(1, boss.hp);
      // 稳赢前提下优先高生存余量 + 最少击杀回合（避免把 5 回合秒杀队和 19 回合险胜队评成一样）
      const margin = Math.min(2.5, (res.roundsDie || 1) / Math.max(1, res.roundsKill));
      return 100 + margin * 10 + (40 / Math.max(1, res.roundsKill));
    }
    return fightScore(res, state.preset);
  }
  function pickLegendTeam(cands, zone, tier, eng, data, size = 6) {
    const boss = legendBoss(zone, tier, cands.slice(0, 6), eng, data);
    if (!boss) return [];
    const parts = new Map();
    const partOf = c => {
      if (!parts.has(c)) parts.set(c, legendParts(c, boss, tier, eng, data));
      return parts.get(c);
    };
    const pool = cands.slice()
      .sort((a, b) => (partOf(b).value + partOf(b).dot) - (partOf(a).value + partOf(a).dot))
      .slice(0, 80);
    const chosen = [];
    const isEliteMode = !!(tier > 0 || zone?.mega || zone?.mcap || zone?.forceLegCap);
    const legOpts = {
      species: isEliteMode,
      maxLegends: isEliteMode ? (data.cfg.ELITE?.LEGENDS ?? 1) : Infinity,
      maxMegas: 1,
    };
    while (chosen.length < size) {
      let best = null, bestScore = -Infinity;
      for (const cand of pool) {
        if (chosen.includes(cand)) continue;
        const trial = chosen.concat([cand]);
        if (!isTeamLegal(trial, data, legOpts)) continue;
        const sc = legendTeamScore(chosen.map(partOf).concat([partOf(cand)]), data);
        if (sc > bestScore) { bestScore = sc; best = cand; }
      }
      if (!best) break;
      chosen.push(best);
    }
    return chosen;
  }
  function scoreLegendCRN(r, goal = state.optGoal || 'smart') {
    if (!r) return -Infinity;
    const wr = r.winRate || 0;
    const spd = Math.max(0, 200 - (r.avgWinRounds || 200));
    const dmgProg = 1 - (r.avgHpFrac ?? 1);
    const surv = r.avgSurvFrac || 0;
    if (goal === 'win') {
      return wr * 1e6 + (wr >= 0.999 ? spd * 80 + surv * 200 : dmgProg * 1e4 + spd * 4 + surv * 15);
    }
    if (goal === 'speed') {
      return (wr >= 0.94 ? 1e6 : wr * 1e6) + (wr > 0 ? spd * 3500 + wr * 1e4 + surv * 100 : dmgProg * 1e4);
    }
    // 默认 🎯 智能稳速：<98% 全力冲最高胜率；>=98% 稳赢前提下冲最少击杀回合
    if (wr >= 0.98) {
      return 1e6 + spd * 3000 + wr * 1.5e4 + surv * 200;
    }
    return wr * 1e6 + dmgProg * 1e4 + spd * 10 + surv * 25;
  }
  function buildLegendDiversePool(cands, partOf, boss, zone, tier, data, maxPool = 52) {
    const scored = cands.map(c => ({ c, p: partOf(c) }));
    const isAuraBattle = !tier && !zone?.mega && !zone?.mcap;
    const capPool = isAuraBattle ? Math.max(maxPool, 62) : maxPool;
    const picked = new Set();
    const out = [];
    const addTop = (arr, limit) => {
      let n = 0;
      for (let i = 0; i < arr.length && n < limit && out.length < capPool; i++) {
        const c = arr[i].c;
        if (picked.has(c.mon.uid)) continue;
        picked.add(c.mon.uid);
        out.push(c);
        n++;
      }
    };
    addTop(scored.slice().sort((a, b) => (b.p.value + b.p.dot) - (a.p.value + a.p.dot)), 26);
    if (isAuraBattle) {
      // 首领光环战专享：强制为「零光环候选（闪光高阶 + R0克制）」留席，防止全被普通高阶挤出搜索池
      addTop(scored.filter(x => x.c.mon.shiny).sort((a, b) => (b.p.value + b.p.dot) - (a.p.value + a.p.dot)), 10);
      addTop(scored.filter(x => x.c.mon.shiny || !(x.c.mon.rank || 0)).sort((a, b) => (b.p.value + b.p.dot) - (a.p.value + a.p.dot)), 12);
    }
    addTop(scored.filter(x => isMegaSp(x.c.species, data)).sort((a, b) => (b.p.value + b.p.dot) - (a.p.value + a.p.dot)), 10);
    addTop(scored.filter(x => legendSp(x.c.species)).sort((a, b) => (b.p.value + b.p.dot) - (a.p.value + a.p.dot)), 8);
    addTop(scored.slice().sort((a, b) => (b.p.dps * Math.min(12, b.p.alive)) - (a.p.dps * Math.min(12, a.p.alive))), 10);
    addTop(scored.slice().sort((a, b) => (b.p.dot + (b.p.land?.sleep || 0) * boss.hp * 0.2 + (b.p.land?.freeze || 0) * boss.hp * 0.2)
      - (a.p.dot + (a.p.land?.sleep || 0) * boss.hp * 0.2 + (a.p.land?.freeze || 0) * boss.hp * 0.2)), 8);
    addTop(scored.slice().sort((a, b) => b.p.alive - a.p.alive), 8);
    return out;
  }
  function fillLegendSeed(anchor, pool, partOf, legal, data, size = 6, mode = 'bal') {
    const chosen = anchor.slice();
    const usedUids = new Set(chosen.map(c => c.mon.uid));
    while (chosen.length < size) {
      let best = null, bestSc = -Infinity;
      const curParts = chosen.map(partOf);
      for (let i = 0; i < pool.length; i++) {
        const cand = pool[i];
        if (usedUids.has(cand.mon.uid)) continue;
        const next = chosen.concat([cand]);
        if (!legal(next)) continue;
        let sc;
        if (mode === 'speed') {
          const p = partOf(cand);
          sc = p.dps * Math.min(16, p.alive) + p.dot * 0.15;
        } else {
          sc = legendTeamScore(curParts.concat([partOf(cand)]), data);
        }
        if (sc > bestSc) { bestSc = sc; best = cand; }
      }
      if (!best) break;
      chosen.push(best);
      usedUids.add(best.mon.uid);
    }
    return chosen;
  }
  // 优化引擎 2.0：多锚点束搜索 + CRN 真实蒙特卡洛逐级淘汰 + 成对 2-Swap（同步换传说+Mega/双弱位）+ 稳赢竞速双目标
  function refineLegendTeam(team, cands, zone, tier, eng, data, budgetMs = 1500, goal = state.optGoal || 'smart') {
    const boss = legendBoss(zone, tier, team.length ? team : cands.slice(0, 6), eng, data);
    if (!boss || !team.length) return { team, gain: 0, evaluated: 0, crn: null, ms: 0 };
    const started = Date.now();
    const parts = new Map();
    const partOf = c => {
      let v = parts.get(c);
      if (!v) parts.set(c, v = legendParts(c, boss, tier, eng, data));
      return v;
    };
    const pool = buildLegendDiversePool(cands, partOf, boss, zone, tier, data, budgetMs >= 900 ? 52 : 36);
    const isEliteMode = !!(tier > 0 || zone?.mega || zone?.mcap || zone?.forceLegCap);
    const maxLegends = isEliteMode ? (data.cfg.ELITE?.LEGENDS ?? 1) : Infinity;
    const legOpts = { species: isEliteMode, maxLegends, maxMegas: 1 };
    const size = Math.min(data.cfg.TEAM_SIZE ?? 6, Math.max(team.length, 6));
    const keyOf = t => t.map(c => c.mon.uid).sort().join('|');
    const legal = t => isTeamLegal(t, data, legOpts);

    const seedBase = ((zone.id * 2654435761) ^ ((tier + 1) * 0x45d9f3b) ^ (zone.shiny ? 0x9e3779b9 : 0)) >>> 0;
    const quickRuns = budgetMs >= 900 ? 32 : 24;
    const midRuns = budgetMs >= 900 ? 64 : 44;
    const finalRuns = budgetMs >= 900 ? 240 : 120;
    const cache = new Map();
    let evaluated = 0;
    const evalTeam = (t, runs) => {
      const k = keyOf(t);
      const hit = cache.get(k);
      if (hit && hit.runs >= runs) return hit;
      const r = legendEvalCRN(t, zone, tier, eng, data, runs, seedBase);
      r.score = scoreLegendCRN(r, goal);
      evaluated++;
      cache.set(k, r);
      return r;
    };

    // 1. 生成多锚点初始种子（基础贪心 + 顶尖传说锚点 + 顶尖 Mega 锚点 + 极速流 + 异常流）
    const seedTeams = [];
    const seenSeed = new Set();
    const pushSeed = t => {
      if (!t?.length || !legal(t)) return;
      const k = keyOf(t);
      if (seenSeed.has(k)) return;
      seenSeed.add(k);
      seedTeams.push(t);
    };
    pushSeed(team);
    const topLegs = pool.filter(c => legendSp(c.species)).slice(0, maxLegends === Infinity ? 3 : 5);
    const topMegas = pool.filter(c => isMegaSp(c.species, data)).slice(0, 4);
    for (const lg of topLegs) pushSeed(fillLegendSeed([lg], pool, partOf, legal, data, size, 'bal'));
    for (const mg of topMegas) pushSeed(fillLegendSeed([mg], pool, partOf, legal, data, size, 'bal'));
    if (topLegs.length && topMegas.length) {
      for (let li = 0; li < Math.min(3, topLegs.length); li++) {
        for (let mi = 0; mi < Math.min(3, topMegas.length); mi++) {
          const pair = [topLegs[li], topMegas[mi]];
          if (legal(pair)) pushSeed(fillLegendSeed(pair, pool, partOf, legal, data, size, 'bal'));
        }
      }
    }
    pushSeed(fillLegendSeed([], pool, partOf, legal, data, size, 'speed'));
    // 首领光环战（普通传说捕获 / 章节天气超级团战）：额外注入「零光环纯闪/R0 稳态队、零光环极速队、1核心+5零光环混编队」直接 CRN 赛马
    if (!isEliteMode) {
      const zeroAuraPool = pool.filter(c => c.mon.shiny || !(c.mon.rank || 0));
      if (zeroAuraPool.length >= Math.min(size, 4)) {
        pushSeed(fillLegendSeed([], zeroAuraPool, partOf, legal, data, size, 'bal'));
        pushSeed(fillLegendSeed([], zeroAuraPool, partOf, legal, data, size, 'speed'));
        const topNonZero = pool.find(c => !c.mon.shiny && (c.mon.rank || 0) > 0);
        if (topNonZero) pushSeed(fillLegendSeed([topNonZero], zeroAuraPool, partOf, legal, data, size, 'bal'));
      }
    }
    const statusTop = pool.filter(c => {
      const l = partOf(c).land || {};
      return (l.burn || 0) + (l.poison || 0) + (l.sleep || 0) + (l.freeze || 0) > 0.08;
    }).slice(0, 2);
    if (statusTop.length) pushSeed(fillLegendSeed([statusTop[0]], pool, partOf, legal, data, size, 'bal'));

    const baseRes = evalTeam(team, midRuns);
    const rankedSeeds = seedTeams.map(t => ({ team: t, res: evalTeam(t, quickRuns) }))
      .sort((a, b) => b.res.score - a.res.score);
    const finalists = new Map();
    const recordFinalist = (t, r) => {
      const k = keyOf(t);
      const prev = finalists.get(k);
      if (!prev || r.runs > prev.res.runs || (r.runs === prev.res.runs && r.score > prev.res.score)) {
        finalists.set(k, { team: t.slice(), res: r });
      }
    };
    for (const s of rankedSeeds.slice(0, 5)) recordFinalist(s.team, s.res);

    // 2. 多束 1-Swap 爬山（前 2~3 个最优锚点束，遇到接近或反超的候选立刻加倍到 midRuns 验真防噪声）
    const beamCount = budgetMs >= 900 ? 3 : 2;
    const climbDeadline = started + Math.floor(budgetMs * 0.68);
    const beams = rankedSeeds.slice(0, beamCount);
    let globalBest = beams[0]?.team.slice() || team.slice();
    let globalBestRes = evalTeam(globalBest, midRuns);
    recordFinalist(globalBest, globalBestRes);

    for (let bi = 0; bi < beams.length && Date.now() < climbDeadline; bi++) {
      let cur = beams[bi].team.slice();
      let curRes = evalTeam(cur, midRuns);
      let pass = 0;
      while (Date.now() < climbDeadline && pass < 3) {
        pass++;
        let improved = false;
        const swapPool = pool.slice(0, pass === 1 ? pool.length : 30);
        for (let slot = 0; slot < cur.length && Date.now() < climbDeadline; slot++) {
          for (let ci = 0; ci < swapPool.length && Date.now() < climbDeadline; ci++) {
            const cand = swapPool[ci];
            if (cur.some(x => x.mon.uid === cand.mon.uid)) continue;
            const trial = cur.slice();
            trial[slot] = cand;
            if (!legal(trial)) continue;
            const k = keyOf(trial);
            if (cache.has(k)) continue;
            const rQ = evalTeam(trial, quickRuns);
            if (rQ.score >= curRes.score * 0.965 || rQ.winRate >= curRes.winRate - 0.035) {
              const rM = evalTeam(trial, midRuns);
              if (rM.score > curRes.score + 1e-6) {
                cur = trial; curRes = rM; improved = true;
                recordFinalist(cur, curRes);
                if (rM.score > globalBestRes.score + 1e-6) {
                  globalBest = cur.slice(); globalBestRes = rM;
                }
              }
            }
          }
        }
        if (!improved) break;
      }
    }

    // 3. 成对 2-Swap 协同寻优（突破单换局部最优：① 传说+Mega 同步互换；② 最弱 2 槽同步替换）
    const pairDeadline = started + Math.floor(budgetMs * 0.86);
    if (Date.now() < pairDeadline && globalBest.length >= 2) {
      const legSlot = globalBest.findIndex(c => legendSp(c.species));
      const megaSlot = globalBest.findIndex(c => isMegaSp(c.species, data));
      if (legSlot >= 0 && megaSlot >= 0 && legSlot !== megaSlot) {
        for (let li = 0; li < Math.min(4, topLegs.length) && Date.now() < pairDeadline; li++) {
          for (let mi = 0; mi < Math.min(4, topMegas.length) && Date.now() < pairDeadline; mi++) {
            const trial = globalBest.slice();
            trial[legSlot] = topLegs[li];
            trial[megaSlot] = topMegas[mi];
            if (!legal(trial) || cache.has(keyOf(trial))) continue;
            const rQ = evalTeam(trial, quickRuns);
            if (rQ.score >= globalBestRes.score * 0.96) {
              const rM = evalTeam(trial, midRuns);
              recordFinalist(trial, rM);
              if (rM.score > globalBestRes.score + 1e-6) { globalBest = trial; globalBestRes = rM; }
            }
          }
        }
      }
      // 找出当前阵容中单兵贡献最弱的 2 个槽位，尝试池中前 12 名成对替换
      const slotOrder = globalBest.map((c, idx) => ({ idx, sc: partOf(c).value + partOf(c).dot }))
        .sort((a, b) => a.sc - b.sc);
      const sA = slotOrder[0].idx, sB = slotOrder[1].idx;
      const topPairPool = pool.filter(c => !globalBest.some(x => x.mon.uid === c.mon.uid)).slice(0, 12);
      for (let i = 0; i < topPairPool.length && Date.now() < pairDeadline; i++) {
        for (let j = i + 1; j < topPairPool.length && Date.now() < pairDeadline; j++) {
          const trial = globalBest.slice();
          trial[sA] = topPairPool[i];
          trial[sB] = topPairPool[j];
          if (!legal(trial) || cache.has(keyOf(trial))) continue;
          const rQ = evalTeam(trial, quickRuns);
          if (rQ.score >= globalBestRes.score * 0.965) {
            const rM = evalTeam(trial, midRuns);
            recordFinalist(trial, rM);
            if (rM.score > globalBestRes.score + 1e-6) { globalBest = trial; globalBestRes = rM; }
          }
        }
      }
    }

    // 4. 决赛高精度 CRN 终审（前 5 支最强候选各跑 240 场定胜负）
    const topFinals = [...finalists.values()].sort((a, b) => b.res.score - a.res.score).slice(0, 5);
    let winTeam = globalBest, winRes = evalTeam(globalBest, finalRuns);
    for (const f of topFinals) {
      if (Date.now() - started > budgetMs * 1.25) break;
      const rF = evalTeam(f.team, finalRuns);
      if (rF.score > winRes.score + 1e-6) { winTeam = f.team; winRes = rF; }
    }
    const baseFinal = evalTeam(team, finalRuns);
    const gain = baseFinal.winRate > 0.01
      ? (winRes.winRate - baseFinal.winRate) / Math.max(0.05, baseFinal.winRate)
      : (winRes.winRate > 0 ? 1 : 0);
    return { team: winTeam, gain, evaluated, crn: winRes, baseCrn: baseFinal, ms: Date.now() - started };
  }
  const ELITE_ROMAN = ['', 'I', 'II', 'III', 'IV', 'V'];
  const ZH_REGION = { kanto: '关都', johto: '城都', hoenn: '丰缘', sinnoh: '神奥', unova: '合众' , kalos: '卡洛斯'};
  const capText = s => ZH_REGION[s] || (s ? String(s)[0].toUpperCase() + String(s).slice(1) : '');
  const ZH_CHAPTER = {"Badge Roche":"灰色徽章","Boulder Badge":"灰色徽章","Badge Cascade":"蓝色徽章","Cascade Badge":"蓝色徽章","Badge Foudre":"橙色徽章","Thunder Badge":"橙色徽章","Badge Prisme":"彩虹徽章","Rainbow Badge":"彩虹徽章","Badge Âme":"粉红徽章","Soul Badge":"粉红徽章","Badge Marais":"金色徽章","Marsh Badge":"金色徽章","Badge Volcan":"深红徽章","Volcano Badge":"深红徽章","Badge Terre":"绿色徽章","Earth Badge":"绿色徽章","Route Victoire":"冠军之路","Victory Road":"冠军之路","Conseil 4 : Olga":"四天王：科拿","Elite Four: Lorelei":"四天王：科拿","Conseil 4 : Aldo":"四天王：希巴","Elite Four: Bruno":"四天王：希巴","Conseil 4 : Agatha":"四天王：菊子","Elite Four: Agatha":"四天王：菊子","Conseil 4 : Peter":"四天王：阿渡","Elite Four: Lance":"四天王：阿渡","Maître de la Ligue":"联盟冠军","League Champion":"联盟冠军","Badge Zéphyr":"飞翼徽章","Zephyr Badge":"飞翼徽章","Badge Essaim":"昆虫徽章","Hive Badge":"昆虫徽章","Badge Plaine":"平原徽章","Plain Badge":"平原徽章","Badge Brume":"雾徽章","Fog Badge":"雾徽章","Badge Choc":"冲击徽章","Storm Badge":"冲击徽章","Badge Minéral":"钢铁徽章","Mineral Badge":"钢铁徽章","Lac Colère":"愤怒之湖","Lake of Rage":"愤怒之湖","Badge Glacier":"冰河徽章","Glacier Badge":"冰河徽章","Tour Radio":"广播塔","Radio Tower":"广播塔","Badge Lever":"升龙徽章","Rising Badge":"升龙徽章","Conseil 4 : Clément":"四天王：一树","Elite Four: Will":"四天王：一树","Conseil 4 : Koga":"四天王：阿桔","Elite Four: Koga":"四天王：阿桔","Conseil 4 : Marion":"四天王：梨花","Elite Four: Karen":"四天王：梨花","Mont Argenté":"白银山","Mt. Silver":"白银山","Badge Roche (Hoenn)":"原石徽章","Stone Badge":"原石徽章","Badge Poing":"拳头徽章","Knuckle Badge":"拳头徽章","Badge Dynamo":"发电徽章","Dynamo Badge":"发电徽章","Badge Chaleur":"热量徽章","Heat Badge":"热量徽章","Mont Chimnée":"烟囱山","Mt. Chimney":"烟囱山","Badge Balance":"平衡徽章","Balance Badge":"平衡徽章","Badge Plume":"羽毛徽章","Feather Badge":"羽毛徽章","Mont Mémoria":"送神山","Mt. Pyre":"送神山","Badge Esprit":"心灵徽章","Mind Badge":"心灵徽章","La crise":"危机","The Crisis":"危机","Badge Pluie":"雨滴徽章","Rain Badge":"雨滴徽章","Conseil 4 : Damien":"四天王：花月","Elite Four: Sidney":"四天王：花月","Conseil 4 : Spectra":"四天王：芙蓉","Elite Four: Phoebe":"四天王：芙蓉","Conseil 4 : Glacia":"四天王：波妮","Elite Four: Glacia":"四天王：波妮","Conseil 4 : Aragon":"四天王：源治","Elite Four: Drake":"四天王：源治","Badge Charbon":"煤炭徽章","Coal Badge":"煤炭徽章","Badge Forêt":"森林徽章","Forest Badge":"森林徽章","Badge Fantôme":"遗迹徽章","Relic Badge":"遗迹徽章","Badge Pavé":"铺石徽章","Cobble Badge":"铺石徽章","Badge Palustre":"湿地徽章","Fen Badge":"湿地徽章","Badge Mine":"矿山徽章","Mine Badge":"矿山徽章","Les Lacs":"三座湖","The Lakes":"三座湖","Badge Glaçon":"冰河徽章","Icicle Badge":"冰河徽章","QG Galaxie":"银河队基地","Galactic HQ":"银河队基地","Monde Distorsion":"毁坏的世界","Distortion World":"毁坏的世界","Badge Phare":"灯塔徽章","Beacon Badge":"灯塔徽章","Conseil 4 : Aaron":"四天王：阿柳","Elite Four: Aaron":"四天王：阿柳","Conseil 4 : Terry":"四天王：菊野","Elite Four: Bertha":"四天王：菊野","Conseil 4 : Adrien":"四天王：大叶","Elite Four: Flint":"四天王：大叶","Conseil 4 : Lucio":"四天王：悟松","Elite Four: Lucian":"四天王：悟松","Mont Abrupt":"严酷山","Stark Mountain":"严酷山","Badge Triple":"三元徽章","Trio Badge":"三元徽章","Badge Basique":"基础徽章","Basic Badge":"基础徽章","Badge Élytre":"甲虫徽章","Insect Badge":"甲虫徽章","Château Enfoui":"古代城","Relic Castle":"古代城","Badge Volt":"伏特徽章","Bolt Badge":"伏特徽章","Badge Sismique":"震动徽章","Quake Badge":"震动徽章","Badge Jet":"喷射徽章","Jet Badge":"喷射徽章","Badge Stalactite":"冰柱徽章","Freeze Badge":"冰柱徽章","Tour Dragospire":"龙螺旋之塔","Dragonspiral Tower":"龙螺旋之塔","Badge Mythe":"传说徽章","Legend Badge":"传说徽章","Conseil 4 : Anis":"四天王：婉龙","Elite Four: Shauntal":"四天王：婉龙","Conseil 4 : Pieris":"四天王：越橘","Elite Four: Grimsley":"四天王：越橘","Conseil 4 : Percila":"四天王：嘉德丽雅","Elite Four: Caitlin":"四天王：嘉德丽雅","Conseil 4 : Kunz":"四天王：连武","Elite Four: Marshal":"四天王：连武","Palais de N":"N的城堡","N's Castle":"N的城堡","Ghetis":"魁奇思","Ghetsis":"魁奇思","Grotte Cyclopéenne":"巨人洞窟","Giant Chasm":"巨人洞窟","Badge Coléoptère":"虫虫徽章","Bug Badge":"虫虫徽章","Illumis":"密阿雷市","Lumiose City":"密阿雷市","Palais Chaydeuvre":"巴尔法姆香殿","Parfum Palace":"巴尔法姆香殿","Badge Mur":"岩壁徽章","Cliff Badge":"岩壁徽章","Badge Lutte":"战斗徽章","Rumble Badge":"战斗徽章","Badge Végétal":"植物徽章","Plant Badge":"植物徽章","Badge Tension":"电压徽章","Voltage Badge":"电压徽章","Badge Nymphe":"妖精徽章","Fairy Badge":"妖精徽章","Badge Psychisme":"超能徽章","Psychic Badge":"超能徽章","Team Flare":"闪焰队","Badge Iceberg":"冰山徽章","Iceberg Badge":"冰山徽章","Conseil 4 : Malva":"四天王：帕琦拉","Elite Four: Malva":"四天王：帕琦拉","Conseil 4 : Narcisse":"四天王：志米","Elite Four: Siebold":"四天王：志米","Conseil 4 : Thyméo":"四天王：雁铠","Elite Four: Wikstrom":"四天王：雁铠","Conseil 4 : Dracéna":"四天王：朵拉塞娜","Elite Four: Drasna":"四天王：朵拉塞娜","Après la Ligue":"打败联盟后","After the League":"打败联盟后","Maître Sinnoh":"神奥冠军","Sinnoh Champion":"神奥冠军","Roche":"灰色","Boulder":"灰色","Cascade":"蓝色","Foudre":"橙色","Thunder":"橙色","Prisme":"彩虹","Rainbow":"彩虹","Âme":"粉红","Soul":"粉红","Marais":"金色","Marsh":"金色","Volcan":"深红","Volcano":"深红","Terre":"绿色","Earth":"绿色","Maître":"冠军","Champion":"冠军","Zéphyr":"飞翼","Zephyr":"飞翼","Essaim":"昆虫","Hive":"昆虫","Plaine":"平原","Plain":"平原","Brume":"雾","Fog":"雾","Choc":"冲击","Storm":"冲击","Minéral":"钢铁","Mineral":"钢铁","Glacier":"冰河","Lever":"升龙","Rising":"升龙","Maître Johto":"城都冠军","Johto Champion":"城都冠军","Légende":"传说","Legend":"传说","Roche (Hoenn)":"原石","Stone":"原石","Poing":"拳头","Knuckle":"拳头","Dynamo":"发电","Chaleur":"热量","Heat":"热量","Balance":"平衡","Plume":"羽毛","Feather":"羽毛","Maître Hoenn":"丰缘冠军","Hoenn Champion":"丰缘冠军","Esprit":"心灵","Mind":"心灵","Pluie":"下雨","Rain":"下雨","Charbon":"煤炭","Coal":"煤炭","Forêt":"森林","Forest":"森林","Fantôme":"遗迹","Relic":"遗迹","Pavé":"铺石","Cobble":"铺石","Palustre":"湿地","Fen":"湿地","Mine":"矿山","Glaçon":"冰河","Icicle":"冰河","Phare":"灯塔","Beacon":"灯塔","Triple":"三元","Trio":"三元","Basique":"基础","Basic":"基础","Élytre":"甲虫","Insect":"甲虫","Maître Unys":"合众冠军","Unova Champion":"合众冠军","Volt":"伏特","Bolt":"伏特","Sismique":"震动","Quake":"震动","Jet":"喷射","Stalactite":"冰柱","Freeze":"冰柱","Mythe":"传说","Coléoptère":"虫虫","Bug":"虫虫","Mur":"岩壁","Cliff":"岩壁","Lutte":"战斗","Rumble":"战斗","Végétal":"植物","Plant":"植物","Tension":"电压","Voltage":"电压","Nymphe":"妖精","Fairy":"妖精","Psychisme":"超能","Psychic":"超能","Iceberg":"冰山","Maître Kalos":"卡洛斯冠军","Kalos Champion":"卡洛斯冠军"};
  const zhChapterName = n => {
    if (!n) return n;
    const live = window.I18N && window.I18N['zh-Hans'];
    return (live && live[n]) || ZH_CHAPTER[n] || ZH_CHAPTER[englishText(n)] || n;
  };
  const chapLabelAt = i => zhChapterName(state.data?.chapters?.[i]?.name || '');
  const zhBadgeName = b => {
    if (!b) return b;
    const full = zhChapterName('Badge ' + b);
    if (full !== 'Badge ' + b) return full;
    const bare = zhChapterName(b);
    return bare === b ? b : /冠军$/.test(bare) ? bare : bare + '徽章';
  };
  const chapterLocalNo = (data, index) => {
    const reg = (data && data.chapters && data.chapters[index] && data.chapters[index].reg) || 'kanto';
    return chaptersOf(data, reg).indexOf(index) + 1;
  };
  const chapterRegionTag = (data, index) => {
    const ch = data && data.chapters && data.chapters[index];
    if (!ch) return '';
    const local = chapterLocalNo(data, index);
    return local > 0 ? '(' + capText(ch.reg || 'kanto') + '·第' + local + '章)' : '';
  };
  function eliteSpecies(data, id) {
    const sp = data.species?.[id];
    if (sp) return sp;
    const f = data.forms?.[id];
    if (!f) return null;
    const base = data.species?.[f.base];
    const stats = f.stats || base?.stats;
    const types = f.types || base?.types;
    return stats && types ? { id, name: f.form, types, stats } : null;
  }
  function eliteChartRow(data, zone) {
    const sp = eliteSpecies(data, zone.id);
    if (!sp?.stats) return null;
    const lv = zone.level || 100;
    const hpStat = Math.floor(2 * sp.stats.hp * lv / 100) + lv + 10;
    const scale = Math.min(data.cfg.HP_LEVEL_MAX ?? 2.5, 1 + (data.cfg.HP_LEVEL_SCALE ?? 1.5) * lv / 100);
    const maxHp = Math.floor(hpStat * scale * (data.cfg.HP_BOOST ?? 1.1));
    const team = 1 + (data.cfg.ENEMY_HP_PER_ALLY ?? .7) * ((data.cfg.TEAM_SIZE ?? 6) - 1);
    const bossHp = Math.floor(maxHp * team * (zone.hp ?? data.cfg.LEGEND_ZONE?.HP ?? 3) * (data.cfg.ELITE?.HP?.[1] ?? 1));
    const powK = (zone.power ?? data.cfg.LEGEND_ZONE?.POWER ?? .5) * (data.cfg.ELITE?.POWER?.[1] ?? 1.65);
    return { zone, bossHp, powK, score: bossHp * Math.max(sp.stats.atk, sp.stats.spa) * powK, types: sp.types, spe: sp.stats.spe };
  }
  function eliteDeps(zone, byId, forms) {
    const deps = new Map();
    const add = (id, tier) => {
      if (id == null || !byId.has(id)) return;
      deps.set(id, Math.max(deps.get(id) || 0, tier || 0));
    };
    const walk = c => {
      if (!c) return;
      if (Array.isArray(c)) return c.forEach(walk);
      if (c.kind === 'all' || c.kind === 'any') return (c.list || []).forEach(walk);
      if (c.kind === 'elite') add(c.zone, c.tier || 1);
    };
    walk(zone.cond);
    const base = forms?.[zone.id]?.base;
    if (base != null) add(base, 0);
    return deps;
  }
  function eliteGemOf(zone, data) {
    const sp = eliteSpecies(data, zone.id);
    const type = sp?.types?.[0] || 'normal';
    const E = data.cfg.ELITE || {};
    const tiers = E.TIERS || [1, 2, 3, 4, 5];
    const itemAt = t => Object.values(E.ITEMS || {}).some(pair => pair[0] === zone.id && pair[1] === t);
    const count = tiers.filter(t => !itemAt(t) && E.REWARDS?.[t] === 'gem').length;
    return { type, key: type + ':3', count };
  }
  function eliteNeeds(zone, data) {
    const name = id => pokeName(data, id);
    const clause = c => {
      if (!c) return '';
      if (Array.isArray(c)) return c.map(clause).filter(Boolean).join(' + ');
      if (c.kind === 'all') return (c.list || []).map(clause).filter(Boolean).join(' + ');
      if (c.kind === 'any') return (c.list || []).map(clause).filter(Boolean).join(' 或 ');
      if (c.kind === 'owns') return (c.ids || []).map(name).join(' + ') + ' 已捕获';
      if (c.kind === 'league') return capText(c.region) + ' 联盟';
      if (c.kind === 'dex') return capText(zone.region) + ' 图鉴';
      if (c.kind === 'item') return displayItem(c.item);
      if (c.kind === 'items') return (c.need || 1) + ' 枚 ' + displayItem(c.item);
      if (c.kind === 'stat') return '累计' + (c.field === 'ko' ? '击倒 ' + (c.need || 0) + ' 只' : ' ' + (c.field || '指标') + ' ' + (c.need || 0) + ' 次');
      if (c.kind === 'elite') return name(c.zone) + ' 精英 ' + (ELITE_ROMAN[c.tier] || c.tier);
      if (c.kind === 'type') return '图鉴中有' + zhTypes([c.type]) + '属性';
      if (c.kind === 'types') return '图鉴中有' + zhTypes(c.types) + '属性';
      if (c.kind === 'count') return '捕获 ' + c.need + ' 只';
      if (c.kind === 'tally') return c.need + ' ' + (c.field || '胜场');
      return '';
    };
    const text = clause(zone.cond);
    return text ? '需要 ' + text : '仅需基础捕获';
  }
  function eliteEff(data, type, types) {
    let m = 1;
    for (const t of types || []) m *= data.chart?.[type]?.[t] ?? 1;
    return Math.max(data.cfg.TYPE_EFF_MIN ?? 0, Math.min(data.cfg.TYPE_EFF_MAX ?? 4, m));
  }
  const effLabel = v => '×' + (v === .5 ? '½' : v === .25 ? '¼' : v);
  function carryFor(pool, boss, data) {
    const off = p => Math.max(0, ...(p.types || []).map(t => eliteEff(data, t, boss.types)));
    const back = p => Math.max(0, ...(boss.types || []).map(t => eliteEff(data, t, p.types)));
    const t1 = [], t2 = [];
    pool.forEach((p, i) => {
      const o = off(p), b = back(p);
      if (o >= 2) t1.push({ p, i, o, b });
      else if (b <= .5) t2.push({ p, i, o, b });
    });
    const first = list => list.sort((a, b) => a.b - b.b || b.o - a.o || b.p.spe - a.p.spe || a.i - b.i)[0];
    const pick = first(t1) || first(t2);
    if (pick) {
      const hit = (pick.p.types || []).reduce((best, t) => eliteEff(data, t, boss.types) > eliteEff(data, best, boss.types) ? t : best, pick.p.types?.[0]);
      const hits = eliteEff(data, hit, boss.types);
      const backText = pick.b === 0 ? '免疫其伤害' : pick.b < 1 ? '受击 ' + effLabel(pick.b)
        : pick.b === 1 ? '受击 ×1' : '对拼，受击 ' + effLabel(pick.b);
      return t1.length
        ? { kind: 'T1', mon: pick.p.zone.id, from: pick.p.zone.id, hits, back: pick.b, text: `第2回合上 ${pokeName(data, pick.p.zone.id)}：其${zhTypes([hit])}属性打击 ${effLabel(hits)}，${backText}` }
        : { kind: 'T2', mon: pick.p.zone.id, from: pick.p.zone.id, hits, back: pick.b, text: `第2回合上 ${pokeName(data, pick.p.zone.id)}：抗其本系招式，由常规队员输出` };
    }
    const types = Object.keys(data.chart || {})
      .map(t => ({ t, e: eliteEff(data, t, boss.types) }))
      .filter(x => x.e >= 2)
      .sort((a, b) => b.e - a.e)
      .slice(0, 3)
      .map(x => x.t);
    return { kind: 'regular', mon: null, types, text: types.length ? `常规六只：首发 ${zhTypes(types)} 本系` : '常规六只：无属性可打 ×2，堆耐久' };
  }
  const eliteTierChips = t => t >= 6 ? [1, 2, 3, 4, 5].map(() => 'done') : [1, 2, 3, 4, 5].map(i => i <= t ? 'done' : i === t + 1 ? 'next' : 'todo');
  const eliteProgressOf = (save, id) => +(save?.elite?.[id]?.t || 0);
  function gameCanJoinZone(save, mon, zoneRegion, data) {
    const link = save?.link;
    if (!link) return true;
    const norm = key => {
      const k = key === 'kanto2' ? 'johto' : key;
      return data.regions.some(r => r.key === k) ? k : 'kanto';
    };
    const to = norm(link.to);
    return (norm(zoneRegion) === to) === (norm(mon?.reg) === to);
  }
  const gameMovePower = (key, cfg, learn) => cfg.SIGNATURE_POWER?.[key] ?? learn.movePower(key);
  const gameMoveAcc = (key, cfg, learn, data) => {
    const power = gameMovePower(key, cfg, learn);
    if (power <= 0) return data.moves[key]?.acc || 100;
    const [o, r, l] = cfg.ACC_CURVE || [40, 150, 80];
    return 100 - (100 - l) * Math.min(1, Math.max(0, (power - o) / (r - o)));
  };
  function gameTasteEff(T, value) {
    const max = T?.MAX ?? 25;
    const r = Math.min(Math.max(+value || 0, 0), max) / max;
    const lin = T?.LIN ?? .4;
    return (T?.CAP ?? .2) * ((1 - lin) * (1 - (1 - r) ** 2) + lin * r);
  }
  function gameTasteMult(cfg, taste, stat) {
    const T = cfg?.TASTES;
    if (!T || !taste || !['atk', 'def', 'spa', 'spd', 'spe'].includes(stat)) return 1;
    return 1 + gameTasteEff(T, taste.up?.[stat] || 0) - (stat === taste.h ? (T.DIS0 ?? .2) : 0);
  }
  function gameNight(data, save, at = Date.now()) {
    return daytimeIndex(data, save, at) === 2;
  }
  function gameStepWeather(data, save, node, at = Date.now()) {
    if (!node) return null;
    if (node.weather !== undefined) return node.weather;
    if (node.indoor) return null;
    const ch = node.ch ?? save?.adv?.chapter;
    if (node.name !== 'Parc de la pension') {
      const fixed = data.chapters?.[ch]?.weather;
      if (fixed) {
        const slot = Math.floor(at / (data.cfg.WEATHER?.SLOT_MS ?? 3600000));
        return Array.isArray(fixed) ? fixed[slot % fixed.length] : fixed;
      }
    }
    return weatherAt(data, save, { ch, step: node }, at);
  }
  function gameNodeWeather(data, save, at = Date.now()) {
    const adv = save?.adv;
    return gameStepWeather(data, save, adv?.nodes?.[adv.node], at);
  }
  function gameEaFixed(att, def, key, eng, data, learn) {
    const mv = data.moves[key];
    if (!mv) return 0;
    const power = gameMovePower(key, data.cfg, learn);
    if (power <= 0) return 0;
    return eng.moveDamage(att, def, { type: mv.type, cat: mv.cat, power, acc: gameMoveAcc(key, data.cfg, learn, data) }) / 0.925;
  }
  function gameMnFactor(type, conds, cfg) {
    const w = conds?.weather;
    const base = conds?.weatherDamage?.[type]
      ?? (w != null ? cfg?.WEATHER?.TYPES?.[w]?.damage?.[type] : null)
      ?? 1;
    return base * (conds?.night ? (cfg?.NIGHT_DAMAGE?.[type] ?? 1) : 1);
  }
  function gameMnMove(att, def, eng, data, learn, conds) {
    let best = null;
    for (const [lv, key] of learn.learnAll[att.id] || []) {
      if (lv > att.level) continue;
      if (data.cfg.MOVE_BLACKLIST.includes(key)) continue;
      if (gameMovePower(key, data.cfg, learn) <= 0) continue;
      const mv = data.moves[key];
      const value = gameEaFixed(att, def, key, eng, data, learn) * gameMnFactor(mv.type, conds, data.cfg);
      if (!best || value > best.value) best = { key, value, acc: gameMoveAcc(key, data.cfg, learn, data) };
    }
    return best;
  }
  function gameEa(att, def, eng, data, learn) {
    const a = att.id === 132 && def.id !== 132 ? { ...att, id: def.id } : att;
    let best = 0;
    for (const [lv, key] of learn.learnAll[a.id] || []) {
      if (lv > a.level) continue;
      if (data.cfg.MOVE_BLACKLIST.includes(key)) continue;
      if (gameMovePower(key, data.cfg, learn) <= 0) continue;
      const value = gameEaFixed(a, def, key, eng, data, learn);
      if (value > best) best = value;
    }
    return best;
  }
  function gameCounterKey(boss, target, configured, eng, data, learn, conds) {
    if (configured && data.moves[configured]) return configured;
    const best = gameMnMove(boss, target, eng, data, learn, conds);
    const targetTypes = data.species[target.id]?.types || [];
    const bossTypes = data.species[boss.id]?.types || [];
    const list = (learn.learnAll[boss.id] || [])
      .filter(([lv, key]) => lv <= boss.level && !data.cfg.MOVE_BLACKLIST.includes(key) && data.moves[key]
        && gameMovePower(key, data.cfg, learn) > 0 && key !== best?.key
        && effRaw(data.moves[key].type, targetTypes) !== 0)
      .map(([, key]) => key);
    const offType = list.filter(key => !bossTypes.includes(data.moves[key].type));
    const pick = (offType.length ? offType : list).slice()
      .sort((a, b) => gameMovePower(a, data.cfg, learn) - gameMovePower(b, data.cfg, learn))[0];
    return pick || best?.key || null;
  }
  function gameRiposte(boss, target, zone, eng, data, learn, conds) {
    const cfg = data.cfg, lz = cfg.LEGEND_ZONE || {}, team = cfg.TEAM_SIZE ?? 6;
    const counter = gameCounterKey(boss, target, zone.counter, eng, data, learn, conds);
    const best = gameMnMove(boss, target, eng, data, learn, conds);
    const burst = zone.burst || best?.key || null;
    return gameEa(boss, target, eng, data, learn) / team
      + (lz.COUNTER ?? .3) * (counter ? gameEaFixed(boss, target, counter, eng, data, learn) : 0)
      + team / (lz.RAGE ?? 8) * (lz.BURST ?? 1) * (burst ? gameEaFixed(boss, target, burst, eng, data, learn) : 0);
  }
  function gameStatusMove(att, boss, data, learn) {
    let found = null;
    const bossTypes = data.species[boss.id]?.types || [];
    for (const [lv, key] of learn.learnAll[att.id] || []) {
      if (lv > att.level) continue;
      if (gameMovePower(key, data.cfg, learn) > 0) continue;
      const info = data.statusMoves?.[key], mv = data.moves[key];
      if (!info || !mv || !canStatus(boss, info[0])) continue;
      if (effRaw(mv.type, bossTypes) === 0) continue;
      found = { key, status: info[0], chance: Math.min(mv.acc || info[1], gameStatusCap(key, data)) };
    }
    return found;
  }
  const gameStatusCap = (key, data) => ['spore', 'sacred-fire', 'nuzzle', 'zap-cannon', 'inferno', 'dynamic-punch'].includes(key)
    ? 75 : (data.moves[key]?.power ? 30 : 75);
  function gameStatusParts(att, boss, eng, data, learn, conds) {
    const cfg = data.cfg;
    if (!cfg.BOSS_STATUS) return { dot: 0, para: 0 };
    if (!canStatus(boss.mon, 'poison') && !canStatus(boss.mon, 'burn')) return { dot: 0, para: 0 };
    const tier = boss.tier;
    const resist = tier ? (cfg.ELITE?.RESIST?.[tier] ?? 1) : 1;
    const ra = { poison: 0, burn: 0, paralysis: 0 };
    const sm = gameStatusMove(att, boss.mon, data, learn);
    const chance = sm ? (cfg.STATUS_MOVE_CHANCE ?? .3) : 0;
    if (sm && sm.status in ra) ra[sm.status] += chance * sm.chance / 100;
    const atk = gameMnMove(att, boss.mon, eng, data, learn, conds);
    const info = atk ? data.statusMoves?.[atk.key] : null;
    if (info && info[0] in ra && canStatus(boss.mon, info[0]))
      ra[info[0]] += (1 - chance) * (atk.acc / 100) * Math.min(info[1], gameStatusCap(atk.key, data)) / 100;
    const sr = cfg.STATUS_RESIST || { STEP: .6, FLOOR: .25, EDGE_LANDS: 6 };
    const edges = sr.EDGE_LANDS ?? 6;
    let landSum = 0;
    for (let k = 0; k < edges; k++) landSum += Math.max(sr.FLOOR ?? .25, Math.pow(sr.STEP ?? .6, k));
    const paraLand = landSum / Math.max(1, edges);
    const fade = cfg.BOSS_STATUS.FADE?.paralysis;
    const paraTurns = fade?.length
      ? Array.from({ length: edges }, (_, k) => fade[Math.min(k + 1, fade.length) - 1]).reduce((a, b) => a + b, 0) / edges
      : (cfg.STATUS_FX?.PARA_TURNS ?? 3);
    const tick = boss.hp / boss.hurt;
    const share = (p, turns, land) => {
      const on = p * land;
      return turns ? turns * on / (turns * on + 1) : Math.min(1, on / (cfg.STATUS_SURE ?? .15));
    };
    return {
      dot: tick * share(ra.poison + ra.burn, cfg.BOSS_STATUS.DOT_TURNS ?? 4, resist),
      para: tick * share(ra.paralysis, paraTurns, resist * paraLand),
    };
  }
  function gamePart(cand, boss, eng, data, learn, conds) {
    const ea = gameEa(cand.proj, boss.mon, eng, data, learn);
    const na = cand.hp / Math.max(1, gameRiposte(boss.mon, cand.proj, boss.zone, eng, data, learn, conds));
    const st = gameStatusParts(cand.proj, boss, eng, data, learn, conds);
    return {
      uid: cand.mon.uid, id: cand.species.id,
      legend: legendSp(cand.species),
      value: ea * na, dot: st.dot * na, para: st.para * na, cand,
    };
  }
  function gameTeamScore(parts, cfg) {
    const coef = cfg.STATUS_TEAM || [1, .5];
    const dot = parts.map(p => p.dot).sort((a, b) => b - a)
      .reduce((sum, d, i) => sum + d * (coef[i] ?? 0), 0);
    const para = parts.reduce((sum, p) => sum + p.para, 0);
    return parts.reduce((sum, p) => sum + p.value, 0) + dot - (dot > 0 ? (cfg.STATUS_PARA_COST ?? 1) * para : 0);
  }
  function gameCounterTeam(parts, size, legendCap, cfg) {
    const chosen = [], pool = parts.slice();
    while (chosen.length < size && pool.length) {
      let idx = -1, best = -Infinity;
      const legendsFull = chosen.filter(p => p.legend).length >= legendCap;
      pool.forEach((p, i) => {
        if (legendsFull && p.legend) return;
        const score = gameTeamScore([...chosen, p], cfg);
        if (score > best) { best = score; idx = i; }
      });
      if (idx < 0) break;
      chosen.push(pool.splice(idx, 1)[0]);
    }
    return chosen;
  }
  const gameTeamApart = (cfg, a, b) => !!a && !!b && (cfg.TEAM_APART || []).some(([head, list]) =>
    a.id === head && list.includes(b.id) || b.id === head && list.includes(a.id));
  function gameTeamApartLoop(parts, size, legendCap, cfg) {
    let pool = parts.slice();
    for (let pass = 0; pass < 4; pass++) {
      const picked = gameCounterTeam(pool, size, legendCap, cfg);
      const at = picked.findIndex((p, i) => picked.slice(0, i).some(q => gameTeamApart(cfg, p, q)));
      if (at < 0) return picked;
      const drop = picked[at].uid;
      pool = pool.filter(p => p.uid !== drop);
    }
    return [];
  }
  function gameLegendBoss(zone, tier, eng, data) {
    const cfg = data.cfg, sp = data.species[zone.id];
    if (!sp) return null;
    const rank = Math.min(cfg.UNDERGROUND?.RANK_MAX ?? 5, Math.max(0, Math.floor(+tier || 0)));
    const mon = { id: zone.id, level: cfg.MAX_LEVEL, types: sp.types, foe: true, statMult: Math.pow(cfg.RANK_STAT ?? 1, rank) };
    const hpKnob = (zone.hp ?? cfg.LEGEND_ZONE?.HP ?? 3) * (tier ? (cfg.ELITE?.HP?.[tier] ?? 1) : 1);
    const hp = Math.floor(eng.maxHp(mon) * (1 + (cfg.ENEMY_HP_PER_ALLY ?? .7) * ((cfg.TEAM_SIZE ?? 6) - 1)) * hpKnob);
    const hurt = bossHurt(cfg, tier);
    return { mon, hp, hurt, zone, tier };
  }
  function gameLegendPool(save, data, eng, zone) {
    const cfg = data.cfg, pool = [], seen = new Set();
    const away = awayUids(save);
    for (const uid of save.link?.stash?.team || []) away.delete(uid);
    for (const m of save.mons || []) {
      if (away.has(m.uid)) continue;
      const sp = data.species[m.id];
      if (!sp) continue;
      if (!gameCanJoinZone(save, m, zone.region, data)) continue;
      const key = teamIdentityKey({ mon: m, species: sp }, data, true);
      if (key && seen.has(key)) continue;
      if (key) seen.add(key);
      const rank = Math.min(cfg.UNDERGROUND?.RANK_MAX ?? 5, Math.max(0, Math.floor(+m.rank || 0)));
      const mult = (typeof m.statMult === 'number' ? m.statMult : 1) * Math.pow(cfg.RANK_STAT ?? 1, rank);
      const proj = {
        id: sp.id, shiny: m.shiny, status: null, types: sp.types, level: Math.min(+m.level || 1, cfg.MAX_LEVEL),
        statMult: {
          hp: mult,
          atk: mult * gameTasteMult(cfg, m.taste, 'atk'), def: mult * gameTasteMult(cfg, m.taste, 'def'),
          spa: mult * gameTasteMult(cfg, m.taste, 'spa'), spd: mult * gameTasteMult(cfg, m.taste, 'spd'),
          spe: mult * gameTasteMult(cfg, m.taste, 'spe'),
        },
        hpMult: m.hpMult,
      };
      pool.push({
        mon: m, base: { id: sp.id, shiny: m.shiny, status: m.status, types: sp.types },
        proj, species: sp, hp: eng.maxHp(proj),
      });
    }
    return pool;
  }
  function gameLegendTeam(ctx, save) {
    const data = state.data, eng = state.engine, learn = state.learnAll;
    if (!data || !eng || !learn || !ctx?.zone || !(ctx.tier > 0)) return [];
    const boss = gameLegendBoss(ctx.zone, ctx.tier, eng, data);
    if (!boss) return [];
    const pool = gameLegendPool(save, data, eng, ctx.zone);
    if (!pool.length) return [];
    const at = Date.now();
    const conds = {
      night: !!(ctx.zone.night || ctx.zone.when === 'night' || ctx.zone.moon),
      weather: ctx.zone.weather || null,
      weatherDamage: null,
    };
    const cache = new Map();
    const partOf = c => {
      if (!cache.has(c)) cache.set(c, gamePart(c, boss, eng, data, learn, conds));
      return cache.get(c);
    };
    const picked = gameTeamApartLoop(pool.map(partOf), data.cfg.TEAM_SIZE ?? 6, data.cfg.ELITE?.LEGENDS ?? 1, data.cfg);
    return picked.map(p => p.cand);
  }
  const HUNT_GRACE_MS = 4000;
  const HUNT_LOOPS = new Set();
  function loopKeyOf(ch) {
    const c = state.data?.chapters?.[ch];
    return c?.league ? (c.reg && c.reg !== 'kanto' ? 'L:' + c.reg : 'L') : ch;
  }
  const hasLoop = (save, ch) => !!save?.adv?.loops?.includes(loopKeyOf(ch));
  const chapterRowKey = ch => (state.data?.chapters?.[ch]?.league ? 'L' : String(ch));
  function onChapter(save, ch) {
    const cur = save?.adv?.chapter;
    if (cur == null) return false;
    if (cur === ch) return true;
    return !!state.data?.chapters?.[ch]?.league && leagueChapters(state.data, ch).includes(cur);
  }
  const HUNT_RESTART_WINDOW_MS = 12000;      // 10-14 s window, drawn once per restart
  const HUNT_RESTARTS_PER_HOUR = 120;
  const HUNT_REST_MS = 10 * 60 * 1000;
  function tbSafeIsBreaking(now = Date.now()) {
    return typeof state !== 'undefined' && !!(state.tbSafeBreakUntil && state.tbSafeBreakUntil > now);
  }
  function tbSafeHumanDelayMs() {
    if (typeof state === 'undefined' || !state.tbSafeHuman) return 0;
    return Math.round(1800 + Math.random() * 3000);
  }
  async function tbSafeWaitHuman(alive = null) {
    const ms = tbSafeHumanDelayMs();
    if (ms <= 0) return true;
    const end = Date.now() + ms;
    while (Date.now() < end) {
      if (alive && !alive()) return false;
      await sleep(Math.min(200, Math.max(20, end - Date.now())));
    }
    return !alive || !!alive();
  }
  function tbPaceText(pace, now = Date.now()) {
    if (pace?.why === 'safe-break') {
      const left = pace.until ? mmss(Math.max(0, pace.until - now)) : '';
      return { resting: true, status: 'resting (自动作息)', last: '🛡️ 自动作息休眠中' + (left ? '，剩余 ' + left + ' 后恢复' : '') };
    }
    if (pace?.why === 'rest') {
      const left = pace.until ? mmss(Math.max(0, pace.until - now)) : '10:00';
      return { resting: true, status: 'resting (server pacing)', last: '🛡️ 已达每小时节流上限，剩余 ' + left + ' 后恢复' };
    }
    return { resting: false, status: 'waiting', last: (typeof state !== 'undefined' && state.tbSafeHuman) ? '🛡️ 等待温和节流窗口' : '等待服务器限速窗口' };
  }
  const huntPacing = {
    lastRestartAt: 0,
    nextAllowedAt: 0,
    restarts: [],
    restUntil: 0,
    canRestart(now = Date.now(), { manual = false } = {}) {
      if (tbSafeIsBreaking(now)) {
        return { ok: false, why: 'safe-break', until: state.tbSafeBreakUntil };
      }
      if (this.restUntil) {
        if (now < this.restUntil) return { ok: false, why: 'rest', until: this.restUntil };
        this.restUntil = 0;
      }
      this.restarts = this.restarts.filter(t => now - t < 3600000);
      const human = typeof state !== 'undefined' && !!state.tbSafeHuman;
      const cap = human ? Math.max(20, Math.min(HUNT_RESTARTS_PER_HOUR, +state.tbSafeMaxHr || 60)) : HUNT_RESTARTS_PER_HOUR;
      if (this.restarts.length >= cap) {
        const restMs = human ? Math.round((12 + Math.random() * 6) * 60 * 1000) : HUNT_REST_MS;
        this.restUntil = now + restMs;
        return { ok: false, why: 'rest', until: this.restUntil };
      }
      if (!manual && now < this.nextAllowedAt) return { ok: false, why: 'gap', waitMs: Math.ceil(this.nextAllowedAt - now) };
      const gap = human
        ? Math.max(16000, Math.round(3600000 / cap * 0.45)) + Math.round(Math.random() * 8000)
        : HUNT_RESTART_WINDOW_MS + (Math.random() * 4000 - 2000);
      this.lastRestartAt = now;
      this.nextAllowedAt = now + gap;
      this.restarts.push(now);
      return { ok: true, gap };
    },
    state(now = Date.now()) {
      this.restarts = this.restarts.filter(t => now - t < 3600000);
      return {
        lastRestartAt: this.lastRestartAt,
        nextAllowedAt: this.nextAllowedAt,
        restartsLastHour: this.restarts.length,
        resting: this.restUntil > now || tbSafeIsBreaking(now),
        restUntil: Math.max(this.restUntil > now ? this.restUntil : 0, tbSafeIsBreaking(now) ? state.tbSafeBreakUntil : 0),
      };
    },
  };
  function huntPlacement(save, hunt, now = Date.now()) {
    const at = save?.roam?.at?.[hunt?.id];
    if (!at) return { act: 'stop-gone' };
    if (+at.until <= now) return { act: 'stop-timer' };
    if (+at.ch !== hunt.ch) return { act: 'retarget', ch: +at.ch };
    return { act: 'ok', ch: +at.ch };
  }
  function huntDecision(save, hunt, now = Date.now()) {
    const adv = save?.adv;
    if (!adv || !hunt || hunt.id == null) return { act: 'wait', why: 'no save' };
    const roam = save.roam || {};
    const caught = Array.isArray(roam.caught) ? roam.caught : [];
    if (caught.includes(hunt.id) || caught.includes(+hunt.id)) return { act: 'stop-caught' };
    if (adv.event || adv.zone || adv.league || adv.tower) return { act: 'stop-event', why: 'event / zone / league / tower active' };
    const battleRoam = adv.battle?.roam;
    if (battleRoam != null && +battleRoam === +hunt.id) return { act: 'fight' };
    if (hunt.sawFight) {
      if (!hunt.graceAt || now - hunt.graceAt < HUNT_GRACE_MS) return { act: 'wait', why: 'grace' };
      return { act: 'resolve' };
    }
    if (adv.chapter !== hunt.ch) {
      const p = huntPlacement(save, hunt, now);
      return p.act === 'ok' ? { act: 'restart', ch: hunt.ch } : p;
    }
    if (!hunt.sawFight && ((adv.runs ?? 0) > (hunt.lastRuns ?? 0) || (adv.node ?? 0) < (hunt.lastNode ?? 0))) {
      const p = huntPlacement(save, hunt, now);
      return p.act === 'ok' ? { act: 'wait', why: 'stale-pass' } : p;
    }
    return { act: 'wait' };
  }
  function roamList(save, now = Date.now()) {
    const at = save?.roam?.at || {};
    return Object.entries(at)
      .map(([id, r]) => ({ id: +id, ch: +r.ch, until: +r.until }))
      .filter(r => Number.isFinite(r.id) && Number.isFinite(r.ch) && Number.isFinite(r.until))
      .sort((a, b) => (a.until > now ? 0 : 1) - (b.until > now ? 0 : 1) || a.id - b.id);
  }
  const mmss = ms => {
    const s = Math.max(0, Math.floor(ms / 1000));
    return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
  };
  const BATTLE_SETTLE_MS = 400, BATTLE_SETTLE_TRIES = 20, BATTLE_SETTLE_MAX_MS = 8000;
  function navStep({ cont = false, nav = false, battling = false } = {}) {
    if (cont) return 'continue';
    if (nav) return 'nav';
    if (battling) return 'battle';
    return 'idle';
  }
  function restartStep(guard, battling, visible = true) {
    if (guard) return 'stop';
    return battling && visible ? 'wait' : 'go';
  }
  async function settleBattleBeforeRestart(guards, ch, alive = null) {
    const dead = () => !!alive && !alive();
    const t0 = Date.now();
    for (let i = 0; i < BATTLE_SETTLE_TRIES; i++) {
      const save = readSave();
      const guard = guards ? guards(save, ch) : null;
      if (dead()) { state.waiting = null; return { save, guard: null, aborted: true }; }
      const battling = !!save?.adv?.battle && !(guards?.skipTrainer && save.adv.battle.kind === 'trainer');
      if (restartStep(guard, battling, !document.hidden) !== 'wait') { state.waiting = null; return { save, guard }; }
      if (Date.now() - t0 >= BATTLE_SETTLE_MAX_MS) { state.waiting = null; return { save, guard, timedOut: true }; }
      state.waiting = '循环：等待当前战斗结束…';
      await sleep(BATTLE_SETTLE_MS);
    }
    state.waiting = null;
    const save = readSave();
    return { save, guard: guards ? guards(save, ch) : null, timedOut: true };
  }
  async function gotoMapScreen(tries = 30, alive = null) {
    const ready = () => !!document.querySelector('#screen-map.active') && !!document.querySelector('#screen-map .map-body');
    const navBtn = () => document.querySelector('.side-nav [data-screen="map"], #side [data-screen="map"]') || document.querySelector('#chapter-btn');
    const dead = () => !!alive && !alive();
    log('debug', 'hunt: opening the map screen');
    for (let i = 0; i < tries; i++) {
      if (dead()) return false;
      if (ready()) { state.waiting = null; return true; }
      if (state.busy) { await sleep(500); continue; }
      const cont = findContinueBtn();
      const btn = cont ? null : navBtn();
      const step = navStep({ cont: !!cont, nav: !!btn, battling: !btn && !!readSave()?.adv?.battle });
      if (step === 'battle') { state.waiting = '捕捉：等待当前战斗结束…'; await sleep(1000); continue; }
      if (step === 'idle') { await sleep(300); continue; }
      if (dead()) return false;
      (step === 'continue' ? cont : btn).click();
      if (ready()) { state.waiting = null; return true; }
      await sleep(500);
    }
    if (dead()) return false;
    state.waiting = null;
    const ok = ready();
    log(ok ? 'debug' : 'warn', 'hunt: map screen ' + (ok ? 'open' : 'not reachable'));
    return ok;
  }
  async function openChapterRow(ch, alive = null) {
    const rowKey = chapterRowKey(ch);
    const wantReg = state.data ? (state.data.chapters?.[ch]?.reg || 'kanto') : null;
    const wantLoop = String(loopKeyOf(ch));
    const curReg = () => document.querySelector('#map-root .rg.active, .pg-regions .rg.active')?.dataset?.rg || null;
    const rowAt = () => {
      if (wantReg) {
        const cr = curReg();
        if (cr && cr !== wantReg) return null;
      }
      const row = document.querySelector(`.mp-row[data-ch="${rowKey}"]`);
      if (!row) return null;
      if (rowKey === 'L') {
        const sw = row.querySelector('.pg-loop[data-loop]');
        if (sw && sw.dataset.loop && sw.dataset.loop !== wantLoop) return null;
      }
      return row;
    };
    const dead = () => !!alive && !alive();
    // 已在目标地区时立即命中，零延迟！
    let row = rowAt();
    if (row) return row;
    // 若当前地图显示的是别的地区，立即切换地区页签（不再白等 2.4 秒，也绝不误点别的地区的 L 联盟行！）
    if (wantReg && curReg() !== wantReg) {
      const rg = document.querySelector(`#map-root .rg.open[data-rg="${wantReg}"], .pg-regions .rg.open[data-rg="${wantReg}"]`);
      if (rg) {
        log('debug', 'hunt: opening region on the map', { region: wantReg });
        rg.click();
        for (let i = 0; i < 15 && !row; i++) {
          await sleep(120);
          if (dead()) return null;
          row = rowAt();
        }
        if (row) return row;
      }
    }
    // 同地区页面还在渲染：快速轮询等待
    for (let i = 0; i < 12 && !row; i++) {
      await sleep(150);
      if (dead()) return null;
      row = rowAt();
    }
    if (row) return row;
    // 兜底：逐个地区页签尝试
    for (const key of wantReg ? [wantReg] : ['kanto', 'johto', 'hoenn', 'sinnoh', 'unova', 'kalos']) {
      if (dead()) return null;
      const rg = document.querySelector(`.rg.open[data-rg="${key}"]`);
      if (!rg) continue;
      rg.click();
      for (let i = 0; i < 8 && !row; i++) {
        await sleep(150);
        if (dead()) return null;
        row = rowAt();
      }
      if (row) return row;
    }
    return null;
  }
  async function ensureChapterLoop(ch, row, alive = null) {
    const dead = () => !!alive && !alive();
    if (dead()) return { loopSet: null, loopWas: false, clicked: false, aborted: true };
    const save = readSave();
    if (!save?.adv) return { loopSet: null, loopWas: false, clicked: false };
    if (hasLoop(save, ch)) return { loopSet: null, loopWas: true, clicked: false };
    const sw = row?.querySelector('.pg-loop[data-loop]');
    if (!sw) { log('warn', 'hunt: no loop switch on the chapter row', { ch }); return { loopSet: null, loopWas: false, clicked: false }; }
    if (dead()) return { loopSet: null, loopWas: false, clicked: false, aborted: true };
    sw.click();
    HUNT_LOOPS.add(ch);
    for (let i = 0; i < 5; i++) {
      await sleep(120);
      if (dead()) return { loopSet: null, loopWas: false, clicked: true, aborted: true };
      if (hasLoop(readSave(), ch)) {
        log('info', 'hunt: chapter loop on', { ch });
        return { loopSet: ch, loopWas: false, clicked: true };
      }
    }
    HUNT_LOOPS.delete(ch);
    log('warn', 'hunt: the chapter loop did not turn on', { ch });
    return { loopSet: null, loopWas: false, clicked: true };
  }
  const screenKey = () => document.querySelector('[id^="screen-"].active')?.id?.replace('screen-', '') || null;
  function backToScreen(from) {
    if (!from || from === 'map' || from === 'adventure' || state.busy) return;
    if (!/^[a-z-]+$/.test(from)) return;
    const at = screenKey();
    if (at !== 'map' && at !== 'adventure') return;
    const tab = document.querySelector(`.side-nav [data-screen="${from}"], #side [data-screen="${from}"]`);
    if (!tab || tab.classList.contains('locked')) return;
    tab.click();
    log('debug', 'hunt: back to the ' + from + ' screen', { at: screenKey() });
  }
  async function restartChapterViaMap(ch, id, alive = null, guards = null) {
    const dead = () => !!alive && !alive();
    const fromScreen = screenKey();   // where the player sat before this chain started driving the map
    let loop = { loopSet: null, loopWas: false };
    if (dead()) return { ok: false, why: 'aborted', ...loop };
    if (!await gotoMapScreen(30, alive)) return { ok: false, why: dead() ? 'aborted' : 'map', ...loop };
    if (dead()) return { ok: false, why: 'aborted', ...loop };
    let row = await openChapterRow(ch, alive);
    if (dead()) return { ok: false, why: 'aborted', ...loop };
    if (!row) { log('warn', 'hunt: chapter row not on the map', { ch }); return { ok: false, why: 'row', ...loop }; }
    const ensured = await ensureChapterLoop(ch, row, alive);
    loop = { loopSet: ensured.loopSet, loopWas: ensured.loopWas };
    if (dead()) return { ok: false, why: 'aborted', ...loop };
    if (ensured.clicked) row = await openChapterRow(ch, alive);
    if (dead()) return { ok: false, why: 'aborted', ...loop };
    if (!row) { log('warn', 'hunt: chapter row lost after the loop toggle', { ch }); return { ok: false, why: 'row', ...loop }; }
    if (dead()) return { ok: false, why: 'aborted', ...loop };
    row.click();
    let btn = null;
    for (let i = 0; i < 15 && !btn; i++) {
      if (dead()) return { ok: false, why: 'aborted', ...loop };
      // 若本章此刻正刷着超级团战，游戏默认停在 Raid 页签；强制切回「章节」页签，杜绝误入团战或找不到按钮卡死
      const chTab = document.querySelector('.mp-det.ch-det [data-ch-tab="chapter"]');
      if (chTab && !chTab.classList.contains('on')) {
        chTab.click();
        await sleep(160);
      }
      const lg = state.data?.chapters?.[ch]?.league;
      const first = lg ? leagueChapters(state.data, ch)[0] : ch;
      btn = document.querySelector(`.mp-restart[data-restart="${first}"]`)
        || document.querySelector(`.mp-go[data-go="${lg ? 'L' : ch}"]:not([disabled])`);
      if (!btn) await sleep(180);
    }
    if (dead()) return { ok: false, why: 'aborted', ...loop };
    if (!btn) { log('warn', 'hunt: no restart button for the chapter', { ch }); return { ok: false, why: 'button', ...loop }; }
    if (dead()) return { ok: false, why: 'aborted', ...loop };
    // 仅当传入 guards（如游走神兽防误断战斗）时才等当前野战结束；手动一键开刷/快捷切章直接瞬切不卡 8 秒！
    let saved;
    if (guards) {
      const settled = await settleBattleBeforeRestart(guards, ch, alive);
      if (settled.guard) return { ok: false, ...settled.guard, ...loop };
      if (dead()) return { ok: false, why: 'aborted', ...loop };
      saved = settled.save;
    } else {
      saved = readSave();
    }
    if (!saved?.adv) return { ok: false, why: 'map', ...loop };
    if (saved.adv.event || saved.adv.league || saved.adv.tower || (guards && saved.adv.zone)) return { ok: false, why: 'event', ...loop };
    state.waiting = null;
    if (dead()) return { ok: false, why: 'aborted', ...loop };
    log('info', 'hunt: restarting chapter', { ch, id, button: btn.classList.contains('mp-restart') ? 'restart' : 'go' });
    btn.click();
    for (let i = 0; i < 15; i++) {
      if (dead()) return { ok: false, why: 'aborted', ...loop };
      const s = readSave();
      if (onChapter(s, ch) && s.adv.node === 0 && !s.adv.zone) {
        state.waiting = null;
        backToScreen(fromScreen);
        return { ok: true, ch, runs: s.adv.runs ?? 0, ...loop };
      }
      if (i < 14) await sleep(200);
    }
    log('warn', 'hunt: the chapter did not restart', { ch });
    return { ok: false, why: 'verify', ...loop };
  }
  async function dropChapterLoop(ch, alive = null) {
    const dead = () => !!alive && !alive();
    if (ch == null) return false;
    const save = readSave();
    if (!save?.adv) return false;
    if (!hasLoop(save, ch)) {
      HUNT_LOOPS.delete(ch);
      return true;
    }
    for (let i = 0; i < 3; i++) {
      if (dead()) return false;
      if (!await gotoMapScreen(20, alive)) {
        if (!dead()) log('warn', 'hunt: map screen unavailable for loop cleanup', { ch });
        return false;
      }
      if (dead()) return false;
      const row = await openChapterRow(ch, alive);
      if (dead()) return false;
      if (!row) { log('warn', 'hunt: chapter row unavailable for loop cleanup', { ch }); return false; }
      const sw = row.querySelector('.pg-loop[data-loop]');
      if (!sw) break;
      const before = readSave();
      if (!before?.adv) return false;
      if (!hasLoop(before, ch)) {
        HUNT_LOOPS.delete(ch);
        return true;
      }
      if (dead()) return false;
      sw.click();
      for (let k = 0; k < 5; k++) {
        await sleep(120);
        if (dead()) return false;
        if (!hasLoop(readSave(), ch)) {
          HUNT_LOOPS.delete(ch);
          log('info', 'hunt: chapter loop off', { ch });
          return true;
        }
      }
    }
    log('warn', 'hunt: could not turn the hunt loop off', { ch });
    return false;
  }
  async function drainChapterLoops(loops, alive = null) {
    let stuck = null;
    for (const ch of loops) {
      if (alive && !alive()) return null;
      if (!await dropChapterLoop(ch, alive)) {
        if (alive && !alive()) return null;
        stuck = stuck == null ? ch : stuck;
      }
    }
    return stuck;
  }
  class LoopRunner {
    claimLoops(own, save) {
      if (!save?.adv) return;
      for (const old of [...HUNT_LOOPS]) {
        if (old !== own && !hasLoop(save, old)) HUNT_LOOPS.delete(old);
      }
      if (hasLoop(save, own) && HUNT_LOOPS.has(own)) this.loopOn = own;
    }
    otherLoops(own) { return [...HUNT_LOOPS].filter(old => old !== own); }
    ownedLoops() {
      const owned = new Set(HUNT_LOOPS);
      if (this.loopOn != null) owned.add(this.loopOn);
      return owned;
    }
    async drainOwned(loops, gen) {
      return drainChapterLoops(loops, () => gen === this.gen);
    }
    warnLoopStuck(gen) {
      if (gen !== this.gen) return;
      this.last = '循环仍开启 — 请在地图上关闭';
      refreshUi();
    }
    runGuarded(gen, work) {
      return work().finally(() => { if (gen === this.gen) this.working = false; });
    }
  }
  class RoamerHunt extends LoopRunner {
    constructor() {
      super();
      this.id = null;
      this.ch = null;
      this.running = false;
      this.attempts = 0;
      this.sawFight = false;
      this.graceAt = 0;
      this.loopOn = null;
      this.lastRuns = 0;
      this.lastNode = 0;
      this.gen = 0;
      this.status = 'idle';
      this.last = '';
      this.working = false;
      this.timer = null;
    }
    start(id, ch) {
      if (this.running) return;
      const gen = ++this.gen;
      Object.assign(this, {
        id: +id, ch: +ch, running: true, attempts: 0, sawFight: false, graceAt: 0,
        loopOn: null, lastRuns: 0, lastNode: 0,
        status: 'restarting', last: '启动中', working: true
      });
      const own = this.ch;
      this.claimLoops(own, readSave());
      log('info', 'hunt: started', { id: this.id, ch: this.ch });
      refreshUi();
      this.timer = setInterval(() => { this.poll().catch(e => logError('hunt: poll', e)); }, 700);
      this.runGuarded(gen, () => this.drainOwned(this.otherLoops(own), gen)
        .then(stuck => this.restart(this.ch, true, gen).then(() => { if (stuck != null) this.warnLoopStuck(gen); }))
        .catch(e => logError('hunt: start', e)));
    }
    stop(why = 'stopped', status = 'stopped') {
      if (!this.running) return;
      const gen = ++this.gen;
      this.running = false;
      this.working = false;
      if (this.timer) clearInterval(this.timer);
      this.timer = null;
      this.status = status;
      this.last = why;
      const owned = this.ownedLoops();
      this.loopOn = null;
      log('info', 'hunt: stopped', { why, id: this.id, attempts: this.attempts });
      refreshUi();
      if (owned.size) {
        this.drainOwned([...owned], gen)
          .then(stuck => { if (stuck != null) this.warnLoopStuck(gen); })
          .catch(e => logError('hunt: loop cleanup', e));
      }
    }
    async poll() {
      if (!this.running || this.working || state.busy) return;
      const gen = this.gen;
      const save = readSave();
      if (!save?.adv) return;
      const now = Date.now();
      const active = save.adv.battle?.roam != null && +save.adv.battle.roam === this.id;
      if (this.sawFight && !active && !this.graceAt) this.graceAt = now;
      const d = huntDecision(save, this, now);
      switch (d.act) {
        case 'stop-caught':
          this.stop('已捕获！', 'caught'); return;
        case 'stop-gone':
          this.stop('游走神兽已不再出现'); return;
        case 'stop-timer':
          this.stop('出现计时已结束'); return;
        case 'stop-event':
          this.stop('活动 / 神兽区域 / 联盟 / 塔进行中'); return;
        case 'fight':
          if (!this.sawFight) {
            this.sawFight = true;
            this.graceAt = 0;
            this.status = 'fighting';
            this.last = '游走神兽战斗中';
            log('info', 'hunt: roamer fight started', { id: this.id });
            refreshUi();
          }
          break;
        case 'resolve': {
          const pace = huntPacing.canRestart(now);
          if (!pace.ok) { this.paced(pace); break; }
          this.attempts++;
          this.sawFight = false;
          this.graceAt = 0;
          this.status = 'missed';
          this.last = `未捕获（第 ${this.attempts} 次尝试）`;
          log('info', 'hunt: missed, restarting', { id: this.id, attempts: this.attempts });
          refreshUi();
          this.working = true;
          this.runGuarded(gen, () => this.restart(this.ch, false, gen, true).catch(e => logError('hunt: restart', e)));
          break;
        }
        case 'retarget': {
          const pace = huntPacing.canRestart(now);
          if (!pace.ok) { this.paced(pace); break; }
          const retry = this.ch == null;
          const stale = [...this.ownedLoops()].filter(c => c != null && c !== d.ch);
          this.ch = d.ch;
          this.sawFight = false;
          this.graceAt = 0;
          this.status = 'retarget';
          if (!retry) this.last = `游走神兽移至章节 ${d.ch}`;
          log(retry ? 'debug' : 'info', retry ? 'hunt: restart retry, following placement' : 'hunt: roamer moved, following', { id: this.id, ch: d.ch });
          refreshUi();
          this.working = true;
          const go = stale.length
            ? this.drainOwned(stale, gen).then(stuck => this.restart(d.ch, false, gen, true)
              .then(() => { if (stuck != null) this.warnLoopStuck(gen); }))
            : this.restart(d.ch, false, gen, true);
          this.runGuarded(gen, () => go.catch(e => logError('hunt: retarget', e)));
          break;
        }
        case 'restart': {
          const pace = huntPacing.canRestart(now);
          if (!pace.ok) { this.paced(pace); break; }
          this.working = true;
          this.runGuarded(gen, () => this.restart(this.ch, false, gen, true).catch(e => logError('hunt: restart', e)));
          break;
        }
        default:
          if (d.why === 'stale-pass') {
            this.status = 'waiting';
            this.last = '本轮已重启；游走神兽仍在';
            log('info', 'hunt: pass restarted, roamer still on the chapter', { id: this.id, ch: this.ch });
            refreshUi();
          } else if (huntPacing.state(now).resting) {
            this.paced({ why: 'rest' });
          } else if (this.status !== 'waiting') {
            this.status = 'waiting';
            this.last = '等待遭遇游走神兽';
            log('info', 'hunt: waiting for the roamer encounter', { id: this.id, ch: this.ch });
            refreshUi();
          }
      }
      if (!this.working) {
        this.lastRuns = save.adv.runs ?? 0;
        this.lastNode = save.adv.node ?? 0;
      }
    }
    paced(pace) {
      const { resting, status, last } = tbPaceText(pace);
      if (this.status === status && this.last === last) return;
      this.status = status;
      this.last = last;
      log('info', resting ? 'hunt: resting (' + pace.why + ')' : 'hunt: waiting for pacing window', { id: this.id });
      refreshUi();
    }
    async restart(ch, first = false, gen = this.gen, paced = false) {
      if (!this.running || gen !== this.gen) return;
      if (!paced) {
        const pace = huntPacing.canRestart(Date.now(), { manual: first });
        if (!pace.ok) { this.paced(pace); return; }
      }
      if (!first && state?.tbSafeHuman) {
        this.status = 'waiting';
        this.last = '🛡️ 拟人停顿后重启…';
        refreshUi();
        if (!await tbSafeWaitHuman(() => this.running && gen === this.gen)) return;
        if (tbSafeIsBreaking()) { this.paced({ ok: false, why: 'safe-break', until: state.tbSafeBreakUntil }); return; }
      }
      this.status = 'restarting';
      this.last = `正在重启章节 ${ch}`;
      refreshUi();
      const res = await restartChapterViaMap(ch, this.id, () => gen === this.gen, save => {
        const b = save?.adv?.battle;
        if (b && b.roam != null && +b.roam === +this.id) return { why: 'fight' };
        const at = save?.roam?.at?.[this.id];
        if (!at) return { why: 'gone' };
        if (+at.until <= Date.now()) return { why: 'timer' };
        if (+at.ch !== ch) return { why: 'moved', ch: +at.ch };
        return null;
      });
      if (gen !== this.gen) return;
      if (res.loopSet != null) this.loopOn = res.loopSet;
      else if (res.loopWas && HUNT_LOOPS.has(ch)) this.loopOn = ch;
      if (res.ok) {
        this.sawFight = false;
        this.graceAt = 0;
        this.lastRuns = res.runs ?? 0;
        this.lastNode = 0;
        this.status = 'waiting';
        this.last = `章节 ${ch} 已重启${res.loopSet != null || res.loopWas ? ' · 循环已开' : ''}`;
        refreshUi();
        return;
      }
      if (res.why === 'timer') { this.stop('出现计时已结束'); return; }
      if (res.why === 'gone') { this.stop('游走神兽已不再出现'); return; }
      if (res.why === 'event') { this.stop('活动 / 神兽区域 / 联盟 / 塔进行中'); return; }
      if (res.why === 'fight') {
        if (!this.sawFight) {
          this.sawFight = true;
          this.graceAt = 0;
          this.status = 'fighting';
          this.last = '游走神兽战斗中';
          log('info', 'hunt: roamer fight started mid-restart', { id: this.id, ch });
          refreshUi();
        }
        return;
      }
      if (res.why === 'moved' && res.ch != null && res.ch !== ch) {
        this.ch = res.ch;
        this.status = 'retarget';
        this.last = `游走神兽移至章节 ${res.ch}`;
        log('info', 'hunt: roamer moved, following', { id: this.id, ch: res.ch });
        refreshUi();
        const stale = [...this.ownedLoops()].filter(c => c != null && c !== res.ch);
        const go = stale.length
          ? this.drainOwned(stale, gen).then(stuck => this.restart(res.ch, false, gen, true)
            .then(() => { if (stuck != null) this.warnLoopStuck(gen); }))
          : this.restart(res.ch, false, gen, true);
        return go;
      }
      if (res.why === 'button' || res.why === 'row') {
        this.stop('地图上无法进入该章节');
        return;
      }
      this.ch = null;
      this.status = 'waiting';
      this.last = first ? '重启失败；重试中' : '等待重试重启';
      log('warn', 'hunt: restart failed, retrying', { ch, why: res.why });
      refreshUi();
    }
    async dropLoop(ch, gen) {
      if (ch == null || gen !== this.gen) return false;
      const ok = await dropChapterLoop(ch, () => gen === this.gen);
      if (this.loopOn === ch && (ok || gen !== this.gen)) this.loopOn = null;
      return ok;
    }
  }
  const farmKey = t => t.ch + '|' + t.kind + '|' + t.item + (t.kind === 'find' ? '|' + t.once : '');
  function ownsSpecies(save, id) {
    const has = m => m && +m.id === +id;
    if ((save?.mons || []).some(has)) return true;
    if ((save?.pension?.mons || []).some(p => has(p?.mon))) return true;
    return (save?.under?.slots || []).some(slot => (slot.mons || []).some(has));
  }
  function lootBlockedReason(save, cond) {
    if (!cond || typeof cond !== 'object') return null;
    const needs = [];
    if (Array.isArray(cond.owns) && !cond.owns.every(id => ownsSpecies(save, +id)))
      needs.push('拥有 ' + cond.owns.map(id => monRef(+id)).join(', '));
    if (cond.badge && !(save?.adv?.badges || []).includes(cond.badge)) {
      const bn = zhBadgeName(cond.badge);
      needs.push(/徽章$|冠军$/.test(bn) ? bn : '徽章 ' + bn);
    }
    return needs.length ? '需要 ' + needs.join(' · ') : null;
  }
  const shapeLen = v => Array.isArray(v) ? v.length : (v && typeof v === 'object' ? Object.keys(v).length : v == null ? '-' : String(v));
  function farmTargets(data, save) {
    const out = [];
    if (!data?.chapters || !save?.adv) return out;
    const unlocked = Math.min(data.chapters.length - 1, save.adv.unlocked ?? 0);
    for (let ch = 0; ch <= unlocked; ch++) {
      const steps = data.chapters[ch]?.steps;
      if (!Array.isArray(steps)) continue;
      const byItem = new Map();
      const add = (step, item, kind, fields = {}, key = item) => {
        let t = byItem.get(key);
        if (!t) {
          t = { ch, item, kind, p: fields.p, upTo: fields.upTo, once: fields.once, zones: [], steps: [], conds: [] };
          byItem.set(key, t);
        }
        if (!t.zones.includes(step.name)) t.zones.push(step.name);
        t.steps.push(step);
        if (kind === 'loot') t.conds.push(fields.cond ?? null);
      };
      for (const step of steps) {
        for (const [item, entry] of Object.entries(step.loot || {})) {
          if (item.startsWith('egg:')) continue;
          const cond = entry && typeof entry === 'object' ? entry : null;
          add(step, item, 'loot', { p: typeof entry === 'number' ? entry : cond?.p, cond });
        }
        if (step.questFind?.item) {
          const q = step.questFind;
          add(step, q.item, 'quest', { p: q.p, upTo: q.upTo, once: q.until });
        }
        if (step.kind === 'find' && step.item) add(step, step.item, 'find', { once: step.once });
        if (step.candy) add(step, 'rare-candy', 'find', { once: step.candy }, 'candy:' + step.candy);
      }
      for (const t of byItem.values()) {
        if (t.item === 'rare-candy') continue;
        t.phase = t.steps.some(s => s.night || s.day || s.tide);
        t.done = t.kind === 'loot' ? !!save.adv.gifts?.[t.item]
          : t.kind === 'quest' ? ((save.items?.[t.item] || 0) >= t.upTo || !!save.adv.gifts?.[t.once])
            : !!save.adv.gifts?.[t.once];
        if (t.kind === 'loot') {
          const reasons = t.conds.map(c => lootBlockedReason(save, c)).filter(Boolean);
          t.blocked = t.conds.length > 0 && reasons.length === t.conds.length;
          t.why = t.blocked ? reasons[0] : '';
        } else {
          t.blocked = false;
          t.why = '';
        }
        out.push(t);
      }
    }
    // 新增：核心图鉴收集素材一键截断循环（基格尔德细胞 100 枚、花岩怪灵魂 108 个 + 满 108 夜晚抓花岩怪）
    const C = data.cfg?.CELLS;
    if (C?.item) {
      const cReg = C.region || 'kalos';
      const kalosChs = chaptersOf(data, cReg).filter(c => c <= unlocked);
      const cHeld = keyHeld(save, C.item);
      const cNeed = C.need || 100;
      const cDone = cHeld >= cNeed || !!save.dex?.[718];
      if (kalosChs.length && !cDone) {
        // 自动挑卡洛斯截断野怪效率最高的前缀（跳过道馆！例：超能徽章 15号路→16号路→荒废酒店 9野/3训，野训比3.0:1且自动跳过尾部训练家）
        let best = null;
        const firstKalos = kalosChs[0];
        for (const ch of kalosChs) {
          const steps = data.chapters[ch]?.steps || [];
          const trWeight = (ch - firstKalos) <= 1 ? 1.55 : 1.95; // 前两章训练家均1.5只怪，后续章节均2.0只怪
          let wilds = 0, trainers = 0;
          const zList = [];
          for (let i = 0; i < steps.length; i++) {
            const st = steps[i];
            if (st.kind === 'gym') break;
            if (st.kind === 'route') {
              wilds += st.wild || 0;
              trainers += st.trainers || 0;
              if (st.name && !zList.includes(st.name)) zList.push(st.name);
              if (wilds >= 8) {
                const eff = wilds / (wilds + trainers * trWeight + 1.1);
                if (!best || eff > best.eff + 1e-6 || (Math.abs(eff - best.eff) <= 1e-6 && wilds > best.wilds)) {
                  best = { ch, zones: zList.slice(), wilds, trainers, eff };
                }
              }
            } else if (st.kind === 'trainer') trainers += 1;
          }
        }
        if (!best) {
          const ch = kalosChs[0];
          const zList = (data.chapters[ch]?.steps || []).filter(s => s.kind === 'route' && s.name).map(s => s.name);
          best = { ch, zones: [...new Set(zList)], wilds: 10, trainers: 6, eff: 0.5 };
        }
        const owns = C.owns || [716, 717];
        const missOwns = owns.filter(id => !ownsSpecies(save, id)).map(id => pokeName(data, id));
        out.unshift({
          ch: best.ch, item: C.item, kind: 'cell', p: C.rate || 0.05, upTo: cNeed, once: 'zygarde',
          zones: best.zones, steps: (data.chapters[best.ch]?.steps || []).filter(s => best.zones.includes(s.name)),
          conds: [], phase: false, done: false, blocked: missOwns.length > 0,
          why: missOwns.length ? ('需同时拥有 ' + missOwns.join(' 与 ')) : '',
          note: `野生 ${Math.round((C.rate || 0.05) * 100)}% 掉落 · 截断 ${best.wilds} 野/${best.trainers} 训（打完末只野生即跳尾训重启；睡前离线可挂第85章虫虫徽章）`
        });
      }
    }
    const S = data.cfg?.SOULS || { item: 'soul', rate: 0.2, need: 108, region: 'sinnoh', type: 'ghost', once: 'spiritomb' };
    if (S?.item) {
      const sReg = S.region || 'sinnoh';
      const sinnohChs = chaptersOf(data, sReg).filter(c => c <= unlocked);
      const sNeed = S.need || 108;
      const sHeld = itemCount(save, S.item);
      const sCaught = !!save.adv.gifts?.[S.once || 'spiritomb'] || !!save.dex?.[442];
      if (sinnohChs.length && !sCaught) {
        let spiritCh = -1, spiritStep = null, manorCh = -1;
        for (const ch of sinnohChs) {
          const steps = data.chapters[ch]?.steps || [];
          for (const st of steps) {
            if (st.once === (S.once || 'spiritomb')) { spiritCh = ch; spiritStep = st; }
            if (st.name === 'Vieux Château') manorCh = ch;
          }
        }
        const needGhosts = spiritStep?.caught || [];
        const missGhosts = needGhosts.filter(id => !save.dex?.[id]);
        if (sHeld < sNeed) {
          // 优先神奥「铺石徽章」截断 209号路+迷失塔（11战约1.8幽灵，效率约为森之洋馆整章截断的1.7倍）；未解锁则回退森林徽章·森之洋馆
          const usePav = spiritCh >= 0 && (data.chapters[spiritCh]?.steps || []).some(st => st.name === 'Tour Perdue');
          const farmCh = usePav ? spiritCh : (manorCh >= 0 ? manorCh : sinnohChs[0]);
          const farmZones = usePav ? ['Route 209', 'Tour Perdue'] : (manorCh >= 0 ? ['Vieux Château'] : [(data.chapters[farmCh]?.steps || []).find(s => s.kind === 'route')?.name].filter(Boolean));
          out.unshift({
            ch: farmCh, item: S.item, kind: 'soul', p: S.rate || 0.2, upTo: sNeed, once: S.once || 'spiritomb',
            zones: farmZones, steps: (data.chapters[farmCh]?.steps || []).filter(s => farmZones.includes(s.name)),
            conds: [], phase: false, done: false, blocked: missGhosts.length > 0,
            why: missGhosts.length ? (`需先集齐神奥前全部幽灵系（还缺 ${missGhosts.length} 只：${missGhosts.slice(0, 3).map(displayName).join('、')}）`) : '',
            note: usePav ? '神奥幽灵 20% 掉落 · 截断 209号路→迷失塔（自动跳过尾训；夜晚+樱子果提速+73%；睡前离线可挂第50章森林徽章）' : '神奥幽灵 20% 掉落 · 刷至森之洋馆（100%幽灵）后立刻重启'
          });
        } else if (spiritCh >= 0) {
          out.unshift({
            ch: spiritCh, item: S.item, kind: 'spiritomb', p: 1, upTo: sNeed, once: S.once || 'spiritomb',
            zones: ['Tour Sacrée'], steps: (data.chapters[spiritCh]?.steps || []).filter(s => s.name === 'Tour Sacrée'),
            conds: [], phase: true, done: false, blocked: missGhosts.length > 0,
            why: missGhosts.length ? '需先集齐全部幽灵系' : '',
            note: '灵魂已满 108/108！夜晚（20:00 后）进铺石徽章·灵魂之塔直接触发花岩怪'
          });
        }
      }
    }
    return out;
  }
  function loopPlan(data, save, target, now = Date.now()) {
    const nodes = save?.adv?.nodes || [];
    const zoneIdxs = [];
    for (let i = 0; i < nodes.length; i++) {
      const n = nodes[i];
      if (target.kind === 'loot' ? !!(n.loot && n.loot[target.item] != null) : target.zones.includes(n.name)) zoneIdxs.push(i);
    }
    const canYield = target.kind === 'loot'
      ? zoneIdxs.some(i => nodes[i].type === 'item' && !nodes[i].find)
      : target.kind === 'quest'
        ? zoneIdxs.some(i => nodes[i].find?.item === target.item)
        : target.kind === 'gem-spot'
          ? nodes.some(n => n?.find?.gem === target.item)
          : target.kind === 'cell' || target.kind === 'soul' || target.kind === 'spiritomb'
            ? zoneIdxs.length > 0
            : true;
    const both = gemLoopDone(save, target.item);
    const done = target.kind === 'gem' ? both
      : target.kind === 'gem-spot' ? both || gemSpotPending(save, target.item)
        : target.kind === 'cell' ? (keyHeld(save, target.item) >= (target.upTo || 100) || !!save?.dex?.[718])
          : target.kind === 'soul' ? ((save?.items?.[target.item] || 0) >= (target.upTo || 108) || !!save?.adv?.gifts?.[target.once || 'spiritomb'] || !!save?.dex?.[442])
            : target.kind === 'spiritomb' ? (!!save?.adv?.gifts?.[target.once || 'spiritomb'] || !!save?.dex?.[442])
              : target.kind === 'loot' ? !!save?.adv?.gifts?.[target.item]
                : target.kind === 'quest' ? ((save?.items?.[target.item] || 0) >= target.upTo || !!save?.adv?.gifts?.[target.once])
                  : !!save?.adv?.gifts?.[target.once];
    const doneWhy = target.kind === 'gem-spot' && done && !both
      ? '定点已判定到手：走到「？」节点领，或去超级石面板领取'
      : target.kind === 'cell' && done ? '🎉 基格尔德细胞已集齐 100/100！前往卡洛斯「终结洞窟」即可抓基格尔德'
        : target.kind === 'soul' && done ? '🎉 花岩怪灵魂已集齐 108/108！夜晚（20:00后）去神奥「铺石徽章·灵魂之塔」抓花岩怪'
          : target.kind === 'spiritomb' && done ? '🎉 花岩怪已捕获！' : '';
    const weatherOff = (target.kind === 'gem' || target.kind === 'gem-spot') && target.when
      ? !gemWhenHolds(data, save, target, now)
      : target.kind === 'spiritomb' ? !gameNight(data, save, now) : false;
    const cool = target.kind === 'gem-spot' ? gemSpotCool(save, target) : 0;
    const teamOff = target.kind === 'gem-spot' ? !gemTeamOk(data, save, target.needTeam) : false;
    let restartNode = zoneIdxs.length ? zoneIdxs[zoneIdxs.length - 1] + 1 : 0;
    if (zoneIdxs.length && (target.kind === 'cell' || target.kind === 'soul')) {
      const wildZoneIdxs = zoneIdxs.filter(i => nodes[i]?.type === 'wild');
      if (wildZoneIdxs.length) restartNode = wildZoneIdxs[wildZoneIdxs.length - 1] + 1;
    }
    return { zoneIdxs, restartNode,
      canYield, done, doneWhy, weatherOff, cool, teamOff };
  }
  function loopDecision(save, loop, plan, now = Date.now()) {
    const adv = save?.adv;
    const target = loop?.target;
    if (!adv || !target) return { act: 'wait', why: 'no save' };
    if (plan.done) return { act: 'stop-obtained' };
    if (adv.event || adv.zone || adv.league || adv.tower) return { act: 'stop-event', why: 'event / zone / league / tower active' };
    if (adv.paused) return { act: 'wait-paused' };
    if (plan.teamOff) return { act: 'wait-team' };
    if (plan.cool > 0) return { act: 'wait-cooldown', left: plan.cool };
    if (adv.chapter !== target.ch) return { act: 'restart-drift', ch: target.ch };
    if ((!plan.zoneIdxs.length || plan.weatherOff) && target.phase) return { act: 'wait-phase' };
    if (!plan.zoneIdxs.length || !plan.canYield) return { act: 'restart-fruitless' };
    if ((adv.node ?? 0) >= plan.restartNode) return { act: 'restart-zone' };
    return { act: 'wait' };
  }
  class ZoneLooper extends LoopRunner {
    constructor() {
      super();
      this.target = null;
      this.running = false;
      this.attempts = 0;
      this.loopOn = null;
      this.gen = 0;
      this.status = 'idle';
      this.last = '';
      this.working = false;
      this.timer = null;
    }
    start(target) {
      if (this.running || !target) return;
      const gen = ++this.gen;
      Object.assign(this, {
        target, running: true, attempts: 0, loopOn: null,
        status: 'restarting', last: '正在切图启动…', working: true
      });
      if (state.hunt?.running) state.hunt.stop('区域循环器已启动');
      const own = target.ch;
      this.claimLoops(own, readSave());
      log('info', 'loop: started', { ch: own, item: target.item, kind: target.kind });
      refreshUi();
      this.timer = setInterval(() => { this.poll().catch(e => logError('loop: poll', e)); }, 700);
      // 优先立刻进入目标章节（0延迟抢跑），不再先花几秒去别区清旧循环开关
      this.runGuarded(gen, () => this.restart(own, true, gen, false, '正在切图启动…')
        .catch(e => logError('loop: start', e)));
    }
    stop(why = 'stopped', status = 'stopped') {
      if (!this.running) return;
      const gen = ++this.gen;
      this.running = false;
      this.working = false;
      state.waiting = null;
      if (this.timer) clearInterval(this.timer);
      this.timer = null;
      this.status = status;
      this.last = why;
      const owned = this.loopOn != null ? [this.loopOn] : [];
      this.loopOn = null;
      log('info', 'loop: stopped', { why, ch: this.target?.ch, item: this.target?.item, attempts: this.attempts });
      refreshUi();
      if (owned.length) {
        this.drainOwned(owned, gen)
          .then(stuck => { if (stuck != null) this.warnLoopStuck(gen); })
          .catch(e => logError('loop: loop cleanup', e));
      }
    }
    async poll() {
      if (!this.running || this.working || state.busy) return;
      const gen = this.gen;
      const save = readSave();
      if (!save?.adv) return;
      const plan = loopPlan(state.data, save, this.target);
      const d = loopDecision(save, this, plan, Date.now());
      switch (d.act) {
        case 'stop-obtained': {
          const msg = plan.doneWhy || (this.target?.kind === 'gem' ? '超级石两版都已到手！' : '道具已获得！');
          try { tbPlayBeep(); tbAddLog(msg); } catch {}
          this.stop(msg, 'done');
          return;
        }
        case 'stop-event':
          this.stop('活动 / 神兽区域 / 联盟 / 塔进行中');
          return;
        case 'wait-paused':
          this.setWait('冒险已暂停');
          break;
        case 'wait-phase':
          this.setWait(this.target?.kind === 'gem' || this.target?.kind === 'gem-spot'
            ? `等待${this.target.whenText || '天气'}（超级石只在条件成立时掉落）` : '等待夜晚/白天/低潮');
          break;
        case 'wait-team':
          this.setWait(`等待队伍带上 ${(this.target.needTeam || []).map(displayName).join('、')}`
            + '（换队后要重进本章才计入）');
          break;
        case 'wait-cooldown':
          this.setWait(`定点还差 ${d.left} 场战斗（在哪儿打都算，够了再进章掷判定）`);
          break;
        case 'restart-drift':
        case 'restart-zone':
        case 'restart-fruitless': {
          const pace = huntPacing.canRestart();
          if (!pace.ok) { this.paced(pace); break; }
          const reason = d.act === 'restart-drift' ? '章节偏离，正在重启'
            : d.act === 'restart-zone' ? '区域已刷完，正在重启'
              : d.act === 'restart-fruitless' && this.target?.kind === 'gem-spot'
                ? '定点的战斗闸门已开，重启本章掷一次判定'
                : '本轮无掉落，正在重启';
          this.status = 'restarting';
          this.last = reason;
          refreshUi();
          this.working = true;
          this.runGuarded(gen, () => this.restart(d.ch ?? this.target.ch, false, gen, true, reason).catch(e => logError('loop: restart', e)));
          break;
        }
        default:
          if (this.status !== 'waiting' || this.last === '等待重试重启') {
            this.status = 'waiting';
            this.last = '等待进入区域';
            refreshUi();
          }
      }
    }
    setWait(last) {
      if (this.status === 'waiting' && this.last === last) return;
      this.status = 'waiting';
      this.last = last;
      log('info', 'loop: ' + last, { ch: this.target?.ch, item: this.target?.item });
      refreshUi();
    }
    paced(pace) {
      const { resting, status, last } = tbPaceText(pace);
      if (this.status === status && this.last === last) return;
      this.status = status;
      this.last = last;
      log('info', resting ? 'loop: resting (' + pace.why + ')' : 'loop: waiting for pacing window', { ch: this.target?.ch });
      refreshUi();
    }
    async restart(ch, first = false, gen = this.gen, paced = false, reason = null) {
      if (!this.running || gen !== this.gen) return;
      if (!paced) {
        const pace = huntPacing.canRestart(Date.now(), { manual: first });
        if (!pace.ok) { this.paced(pace); return; }
      }
      if (!first && state?.tbSafeHuman) {
        this.status = 'waiting';
        this.last = '🛡️ 拟人停顿后重启…';
        refreshUi();
        if (!await tbSafeWaitHuman(() => this.running && gen === this.gen)) return;
        if (tbSafeIsBreaking()) { this.paced({ ok: false, why: 'safe-break', until: state.tbSafeBreakUntil }); return; }
      }
      this.attempts++;
      this.status = 'restarting';
      this.last = reason || `正在重启章节 ${ch}`;
      refreshUi();
      const guardFn = first ? null : (save => {
        if (save?.adv?.event || save?.adv?.zone || save?.adv?.league || save?.adv?.tower) return { why: 'event' };
        return null;
      });
      if (guardFn && (this.target?.kind === 'cell' || this.target?.kind === 'soul')) guardFn.skipTrainer = true;
      const res = await restartChapterViaMap(ch, null, () => gen === this.gen, guardFn);
      if (gen !== this.gen) return;
      if (res.loopSet != null) this.loopOn = res.loopSet;
      else if (res.loopWas && HUNT_LOOPS.has(ch)) this.loopOn = ch;
      if (res.ok) {
        this.status = 'waiting';
        this.last = `章节 ${ch} 已重启${res.loopSet != null || res.loopWas ? ' · 循环已开' : ''}`;
        refreshUi();
        return;
      }
      if (res.why === 'event') { this.stop('活动 / 神兽区域 / 联盟 / 塔进行中'); return; }
      if (res.why === 'button' || res.why === 'row') { this.stop('地图上无法进入该章节'); return; }
      this.status = 'waiting';
      this.last = first ? '重启失败；重试中' : '等待重试重启';
      log('warn', 'loop: restart failed, retrying', { ch, why: res.why });
      refreshUi();
    }
  }
  const SEASON_KEYS = ['spring', 'summer', 'autumn', 'winter'];
  const weatherCache = new WeakMap();
  function wHash(str) {
    let z = 2166136261;
    for (const c of str) z = Math.imul(z ^ c.charCodeAt(0), 16777619);
    z ^= z >>> 16; z = Math.imul(z, 2246822507);
    z ^= z >>> 13; z = Math.imul(z, 3266489909);
    z ^= z >>> 16;
    return (z >>> 0) / 4294967296;
  }
  function stepClimate(data, step, ch) {
    const W = data?.cfg?.WEATHER;
    if (!W || !step) return null;
    let z = (typeof step.climate === 'string' ? W.CLIMATES?.[step.climate] : step.climate) || W.CLIMATES?.[step.bg];
    if (!z) return null;
    const reg = data.chapters?.[ch]?.reg || 'kanto';
    const off = W.REGION_OFF?.[reg], extra = W.REGION_WEIGHTS?.[reg];
    if (off || extra) {
      z = { ...z };
      for (const k of off || []) delete z[k];
      for (const part of [extra?.all, extra?.[step.bg]])
        for (const [k, m] of Object.entries(part || {})) if (z[k]) z[k] *= m;
    }
    return Object.keys(z).length ? z : null;
  }
  function chapterClimate(data, ch) {
    let z = null;
    for (const s of data?.chapters?.[ch]?.steps || []) {
      if (s.kind !== 'route' || s.indoor) continue;
      const c = stepClimate(data, s, ch);
      if (!c) continue;
      z ||= {};
      for (const [k, v] of Object.entries(c)) z[k] = (z[k] || 0) + v;
    }
    return z && Object.keys(z).length ? z : null;
  }
  function phaseKey(data, ms) {
    return hourPhaseIndex(data, ms) === 2 ? 'night' : 'day';
  }
  const seasonAt = ms => {
    const d = new Date(ms);
    const DAY = 864e5;
    return SEASON_KEYS[Math.floor(Math.floor(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / DAY) / 3) % 4];
  };
  function weatherAt(data, save, target, slotMs) {
    const W = data?.cfg?.WEATHER;
    const ch = target?.ch;
    const stage = target?.stage || target;
    const step = stage?.step;
    if (!W || !step || ch == null) return null;
    for (const [id, r] of Object.entries(save?.roam?.at || {}))
      if (+r.ch === +ch && +r.until > slotMs) {
        const forced = data.cfg.ROAMING?.WEATHER?.[id];
        if (forced) return forced;
      }
    const own = stepClimate(data, step, ch);
    if (!own || step.indoor) return null;
    let byStep = weatherCache.get(data);
    if (!byStep) weatherCache.set(data, byStep = new WeakMap());
    let bySlot = byStep.get(step);
    if (!bySlot) byStep.set(step, bySlot = new Map());
    const slot = Math.floor(slotMs / W.SLOT_MS);
    if (bySlot.has(slot)) return bySlot.get(slot);
    const B = chapterClimate(data, ch) || own;
    const key = 'ch' + ch;
    let run = 0;
    while (run < 64 && wHash(key + '|' + (slot - run)) < W.CHANCE) run++;
    let out = null;
    if (run % 2 === 1) {
      const night = phaseKey(data, slot * W.SLOT_MS) === 'night';
      const avail = Object.entries(B).filter(([k]) => !(night && W.TYPES?.[k]?.daylight));
      if (avail.length) {
        let v = wHash(slot + '|' + key) * avail.reduce((s, [, w]) => s + w, 0);
        let pick = avail[0][0];
        for (const [k, w] of avail) if ((v -= w) <= 0) { pick = k; break; }
        const ok = k => own[k] && !(night && W.TYPES?.[k]?.daylight);
        out = ok(pick) ? pick : (W.TRANSLATE?.[pick] || []).find(ok) || null;
      }
    }
    bySlot.set(slot, out);
    return out;
  }
  function sourceMatches(data, save, target, src, at) {
    const phase = phaseKey(data, at);
    if (src.notPhase && phase === src.notPhase) return false;
    if (src.seasons?.length) return src.seasons.includes(seasonAt(at));
    if (src.phases?.includes(phase)) return true;
    if (!src.weathers?.length) return false;
    const w = weatherAt(data, save, { ch: target.ch, step: src.step }, at);
    return !!w && src.weathers.includes(w);
  }
  function staticMatches(data, save, target, stage, at) {
    if (stage.phase && phaseKey(data, at) !== stage.phase) return false;
    if (stage.seasons && !stage.seasons.includes(seasonAt(at))) return false;
    if (stage.skies) {
      const w = weatherAt(data, save, { ch: target.ch, step: stage.step }, at);
      if (!w || !stage.skies.includes(w)) return false;
    }
    return true;
  }
  function matchStage(data, save, target, at) {
    const stage = target?.stage;
    if (!stage) return null;
    if (stage.sources) {
      for (const src of stage.sources) if (sourceMatches(data, save, target, src, at)) return src;
      return null;
    }
    return staticMatches(data, save, target, stage, at) ? stage : null;
  }
  const slotMatches = (data, save, target, at) => !!matchStage(data, save, target, at);
  const windowOpen = (data, save, target, now = Date.now()) => {
    const W = data?.cfg?.WEATHER;
    return !!W && slotMatches(data, save, target, Math.floor(now / W.SLOT_MS) * W.SLOT_MS);
  };
  function nextWindow(data, save, target, now = Date.now(), count = 72) {
    const W = data?.cfg?.WEATHER;
    if (!W || !target?.stage) return null;
    const ms = W.SLOT_MS, start = Math.floor(now / ms);
    let from = null, src = null;
    for (let s = start; s < start + count; s++) {
      const at = s * ms;
      const hit = matchStage(data, save, target, at);
      if (hit) { if (from == null) { from = at; src = hit; } }
      else if (from != null) return { from, to: at, src };
    }
    return from == null ? null : { from, to: (start + count) * ms, src };
  }
  function pokeStage(target, save) {
    const gifts = save?.adv?.gifts || {};
    if (target?.static && !(target.static.once && gifts[target.static.once])) return target.static;
    const sources = (target?.sources || []).filter(s => s.locks.every(q => gifts[q]));
    return sources.length ? { kind: 'wild', sources } : null;
  }
  function pokeName(data, id) {
    if (id == null) return '';
    if (data?.species?.[id]) return displayName(id);
    const form = data?.forms?.[id];
    if (form) return zhFormOf(displayName(form.base), form.form);
    const u = UNOWN_IDS.indexOf(id);
    if (u > 0) return '未知图腾 ' + 'ABCDEFGHIJKLMNOPQRSTUVWXYZ!?'[u - 1];
    return '#' + id;
  }
  function monRef(id) {
    if (id == null) return '';
    const n = pokeName(state.data, id);
    return '#' + id + (n && n !== '#' + id ? ' ' + n : '');
  }
  const condsText = src => {
    if (!src) return '任意天气';
    if (Array.isArray(src.weathers) || Array.isArray(src.phases)) {
      if (src.seasons?.length) return src.seasons.map(zhCond).join('/');
      const pos = [...(src.phases || []), ...(src.weathers || [])].map(zhCond).join('/');
      const need = src.notPhase === 'day' ? 'night' : src.notPhase === 'night' ? 'day' : null;
      return [pos, need && !src.phases?.includes(need) ? zhCond(need) : null].filter(Boolean).join(' · ') || '任意天气';
    }
    return [src.skies?.map(zhCond).join('/'), src.phase && zhCond(src.phase), src.seasons?.map(zhCond).join('/')].filter(Boolean).join(' · ') || '任意天气';
  };
  const stageConds = stage => {
    if (!stage) return '任意天气';
    const list = stage.sources ? stage.sources.map(condsText) : [condsText(stage)];
    return [...new Set(list)].join(' 或 ') || '任意天气';
  };
  function specialSpawns(data, save, now = Date.now()) {
    const out = [];
    const W = data?.cfg?.WEATHER;
    if (!data?.chapters || !save?.adv || !W) return out;
    const gifts = save.adv.gifts || {};
    const unlocked = Math.min(data.chapters.length - 1, save.adv.unlocked ?? 0);
    const by = new Map();
    const add = (ch, id, step, fields) => {
      const key = ch + '|' + id;
      let e = by.get(key);
      if (!e) { e = { id: +id, ch, zones: [], sources: [], static: null, wildLocked: [] }; by.set(key, e); }
      if (!e.zones.includes(step.name)) e.zones.push(step.name);
      if (fields.static) e.static = fields.static;
      if (fields.wild) e.sources.push(fields.wild);
    };
    for (let ch = 0; ch <= unlocked; ch++) {
      for (const step of data.chapters[ch]?.steps || []) {
        if (step.kind === 'static' && (step.skies || step.night || step.day) && step.id != null) {
          add(ch, step.id, step, { static: {
            step, skies: step.skies || null,
            phase: step.night ? 'night' : step.day ? 'day' : null, seasons: null,
            once: step.once || null, caught: step.caught || null,
            needs: step.needs || null, needN: step.needN || 1, after: step.after || null,
          } });
        }
        const key = zoneKeyOf(step);
        const rawHab = key && data.habitats?.[key];
        if (!rawHab) continue;
        const day = safariDay(data, step);
        const hab = day.active ? safariFilterHabitat(data, rawHab, day.type) : rawHab;
        const base = hab.base || {};
        const quests = Object.entries(hab).filter(([k]) => k.startsWith('quest:')).map(([k, ids]) => ({ key: k.slice(6), ids: ids || {} }));
        const locksOf = id => quests.filter(q => (q.ids[id] || 0) > 0 && !gifts[q.key]).map(q => q.key);
        const groups = new Map();
        const groupOf = id => {
          let g = groups.get(id);
          if (!g) { g = { step, weathers: [], phases: [], seasons: [], notPhase: null, locks: locksOf(id) }; groups.set(id, g); }
          return g;
        };
        for (const [cond, table] of Object.entries(hab)) {
          if (cond === 'base' || cond.startsWith('quest:') || !table || typeof table !== 'object') continue;
          for (const [sid, weight] of Object.entries(table)) {
            const id = +sid;
            if (!(weight > 0) || (base[id] || 0) > 0 || !pokeName(data, id)) continue;
            if (cond === 'day' || cond === 'night') groupOf(id).phases.push(cond);
            else if (W.TYPES?.[cond]) groupOf(id).weathers.push(cond);
            else if (SEASON_KEYS.includes(cond)) groupOf(id).seasons.push(cond);
          }
        }
        for (const cond of ['day', 'night']) {
          const table = hab[cond];
          if (!table) continue;
          for (const [sid, weight] of Object.entries(table)) {
            const g = weight === 0 && groups.get(+sid);
            if (g) g.notPhase = cond;
          }
        }
        for (const [id, g] of groups) {
          if (g.seasons.length) { g.weathers = []; g.phases = []; } // the season entry overwrites the other conds
          add(ch, id, step, { wild: g });
        }
      }
    }
    for (const e of by.values()) {
      if (!pokeName(data, e.id) || save.dex?.[e.id]) continue;
      e.wildLocked = [...new Set(e.sources.flatMap(s => s.locks))];
      e.stage = pokeStage(e, save);
      let why = '';
      if (!e.stage) {
        const locked = e.wildLocked.filter(q => !gifts[q]);
        why = e.static && !locked.length ? '一次性遭遇已消耗，无野生途径'
          : '任务 ' + (locked.join('/') || '?') + ' 未解锁';
      } else if (e.stage === e.static) {
        const missing = (e.static.caught || []).filter(id => !save.dex?.[id]);
        if (missing.length) why = '需要 ' + missing.map(id => monRef(id)).join(', ');
        else if (e.static.needs && (save.items?.[e.static.needs] || 0) < e.static.needN) why = '需要 ' + e.static.needN + ' ' + displayItem(e.static.needs);
        else if (e.static.after && !gifts[e.static.after]) why = '需先完成 ' + e.static.after;
      }
      e.blocked = !!why;
      e.why = why;
      e.window = e.stage ? nextWindow(data, save, e, now) : null;
      e.open = !!e.window && e.window.from <= now;
      out.push(e);
    }
    return out.sort((a, b) => (b.open ? 1 : 0) - (a.open ? 1 : 0)
      || (a.window?.from ?? Infinity) - (b.window?.from ?? Infinity) || a.ch - b.ch || a.id - b.id);
  }
  const pokeKey = t => t.ch + '|' + t.id;
  function pokeDecision(save, poke, now = Date.now()) {
    const adv = save?.adv;
    const t = poke?.target;
    if (!adv || !t) return { act: 'wait', why: 'no save' };
    if (save.dex?.[t.id]) return { act: 'stop-caught' };
    if (adv.event || adv.zone || adv.league || adv.tower) return { act: 'stop-event', why: 'event / zone / league / tower active' };
    if (adv.paused) return { act: 'wait-paused' };
    const battle = adv.battle;
    if (battle && (battle.kind === 'wild' || battle.kind === 'static') && +battle.enemies?.[0]?.id === +t.id)
      return { act: 'fight' };
    if (poke.sawFight) {
      if (!poke.graceAt || now - poke.graceAt < HUNT_GRACE_MS) return { act: 'wait', why: 'grace' };
      return { act: 'resolve-missed' };
    }
    const stage = pokeStage(t, save);
    if (!stage) {
      const burned = !!(t.static?.once && save.adv.gifts?.[t.static.once]);
      const locked = (t.wildLocked || []).filter(q => !save.adv.gifts?.[q]);
      if (!burned || locked.length) return { act: 'stop-locked', why: '任务 ' + (locked.join('/') || '?') + ' 未解锁' };
      return { act: 'stop-burned' };
    }
    const mode = stage === t.static ? 'static' : 'wild';
    if (!poke.hunting) return poke.open ? { act: 'start', mode } : { act: 'wait-window', mode };
    if (adv.chapter !== t.ch) return poke.open ? { act: 'restart-drift', ch: t.ch, mode } : { act: 'watch', mode };
    if (mode === 'static') {
      const hasNode = (adv.nodes || []).some(n => n.type === 'static' && +n.id === +t.id);
      if (!hasNode) return poke.open ? { act: 'restart-fruitless', mode } : { act: 'watch', mode };
      return { act: 'wait', mode };
    }
    return poke.open ? { act: 'wait', mode } : { act: 'watch', mode };
  }
  const hhmm = d => String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
  class PokemonHunter extends LoopRunner {
    constructor() {
      super();
      this.target = null;
      this.running = false;
      this.hunting = false;
      this.resume = null;
      this.open = false;
      this.attempts = 0;
      this.sawFight = false;
      this.graceAt = 0;
      this.loopOn = null;
      this.gen = 0;
      this.status = 'idle';
      this.last = '';
      this.working = false;
      this.timer = null;
      this.window = null;
      this.weather = null;
    }
    start(target) {
      if (this.running || !target) return;
      const gen = ++this.gen;
      Object.assign(this, {
        target, running: true, hunting: false, resume: null, attempts: 0, sawFight: false, graceAt: 0,
        loopOn: null, status: 'watching', last: '观察天气中', working: false,
      });
      this.claimLoops(target.ch, readSave());
      log('info', 'poke: started', { id: target.id, ch: target.ch, mode: target.stage === target.static ? 'static' : 'wild' });
      refreshUi();
      this.timer = setInterval(() => { this.poll().catch(e => logError('poke: poll', e)); }, 700);
      this.poll().catch(e => logError('poke: poll', e));
    }
    stop(why = 'stopped', status = 'stopped') {
      if (!this.running) return;
      const gen = ++this.gen;
      this.running = false;
      this.working = false;
      this.hunting = false;
      this.resume = null;
      if (this.timer) clearInterval(this.timer);
      this.timer = null;
      this.status = status;
      this.last = why;
      const owned = this.ownedLoops();
      this.loopOn = null;
      log('info', 'poke: stopped', { why, id: this.target?.id, attempts: this.attempts });
      refreshUi();
      if (owned.size) {
        this.drainOwned([...owned], gen)
          .then(stuck => { if (stuck != null) this.warnLoopStuck(gen); })
          .catch(e => logError('poke: loop cleanup', e));
      }
    }
    async poll() {
      if (!this.running || this.working || state.busy) return;
      const gen = this.gen;
      const save = readSave();
      if (!save?.adv || !this.target) return;
      const now = Date.now();
      this.target.stage = pokeStage(this.target, save);
      this.open = windowOpen(state.data, save, this.target, now);
      this.window = nextWindow(state.data, save, this.target, now);
      const step = this.window?.src?.step || this.target.stage?.sources?.[0]?.step || this.target.stage?.step;
      this.weather = step ? weatherAt(state.data, save, { ch: this.target.ch, step }, now) : null;
      const active = !!save.adv.battle && (save.adv.battle.kind === 'wild' || save.adv.battle.kind === 'static')
        && +save.adv.battle.enemies?.[0]?.id === +this.target.id;
      if (active && !this.sawFight) {
        this.sawFight = true;
        this.graceAt = 0;
        this.status = 'fighting';
        this.last = '等待捕获结果';
        log('info', 'poke: target battle', { id: this.target.id, kind: save.adv.battle.kind });
        refreshUi();
      }
      if (this.sawFight && !active && !this.graceAt) this.graceAt = now;
      const d = pokeDecision(save, this, now);
      switch (d.act) {
        case 'stop-caught':
          this.stop('已捕获！', 'caught'); return;
        case 'stop-event':
          this.stop('活动 / 神兽区域 / 联盟 / 塔进行中'); return;
        case 'stop-burned':
          this.stop('一次性遭遇已消耗，且无野生途径'); return;
        case 'stop-locked':
          this.stop(d.why || '野生池仍未解锁'); return;
        case 'wait-paused':
          this.setWait('冒险已暂停'); break;
        case 'fight':
          break;
        case 'resolve-missed': {
          if (!this.open) { await this.toWatch(gen); break; }
          const pace = huntPacing.canRestart(now);
          if (!pace.ok) { this.paced(pace); break; }
          this.attempts++;
          this.sawFight = false;
          this.graceAt = 0;
          this.status = 'missed';
          this.last = `未捕获（第 ${this.attempts} 次尝试）`;
          log('info', 'poke: missed, restarting', { id: this.target.id, attempts: this.attempts });
          refreshUi();
          this.working = true;
          this.runGuarded(gen, () => this.restart(this.target.ch, false, gen, true).catch(e => logError('poke: restart', e)));
          break;
        }
        case 'restart-drift':
        case 'restart-fruitless':
        case 'start': {
          const pace = huntPacing.canRestart(now);
          if (!pace.ok) { this.paced(pace); break; }
          if (d.act === 'start') {
            if (state.hunt?.running) state.hunt.stop('宝可梦捕捉器已启动');
            if (state.loop?.running) { this.resume = state.loop.target; state.loop.stop('宝可梦捕捉器已启动'); }
            this.hunting = true;
          }
          this.status = 'restarting';
          this.last = d.act === 'start' ? `出现窗口已开，正在重启章节 ${this.target.ch}`
            : d.act === 'restart-drift' ? '章节偏离，正在重启'
              : '本轮无特殊遭遇，正在重启';
          refreshUi();
          this.working = true;
          this.runGuarded(gen, () => this.restart(this.target.ch, false, gen, true).catch(e => logError('poke: restart', e)));
          break;
        }
        case 'watch':
          await this.toWatch(gen);
          break;
        default:
          if (this.hunting) this.setWait('等待特殊遭遇');
          else this.setWatch(now);
      }
    }
    async toWatch(gen) {
      if (gen !== this.gen) return;
      this.hunting = false;
      this.sawFight = false;
      this.graceAt = 0;
      const owned = this.ownedLoops();
      this.loopOn = null;
      this.setWatch(Date.now());
      if (!owned.size) { this.resumeLoop(gen); return; }
      this.working = true;
      try {
        const stuck = await this.drainOwned([...owned], gen);
        if (gen !== this.gen) return;
        if (stuck != null) this.warnLoopStuck(gen);
        this.resumeLoop(gen);
      } catch (e) { logError('poke: loop cleanup', e); }
      finally { if (gen === this.gen) this.working = false; }
      this.setWatch(Date.now());
    }
    resumeLoop(gen) {
      if (gen !== this.gen) return;
      const t = this.resume;
      this.resume = null;
      if (t && state.loop && !state.loop.running) state.loop.start(t);
    }
    setWatch(now) {
      const t = this.target;
      if (!t) return;
      const cur = this.weather || weatherAt(state.data, readSave(), t, now) || 'clear';
      const w = this.window;
      const conds = w?.src ? condsText(w.src) : stageConds(t.stage);
      const when = w ? hhmm(new Date(w.from)) + '（' + dhm(Math.max(0, w.from - now)) + '后）' : '3天内无出现窗口';
      const text = `观察中 · 当前 ${zhCond(cur)} · 下次 ${conds} ${when}`;
      if (this.status === 'watching' && this.last === text) return;
      this.status = 'watching';
      this.last = text;
      log('info', 'poke: watching the weather', { id: t.id, now: cur, next: w?.from || null });
      refreshUi();
    }
    setWait(text) {
      if (this.status === 'waiting' && this.last === text) return;
      this.status = 'waiting';
      this.last = text;
      log('info', 'poke: ' + text, { id: this.target?.id });
      refreshUi();
    }
    paced(pace) {
      const { resting, status, last } = tbPaceText(pace);
      if (this.status === status && this.last === last) return;
      this.status = status;
      this.last = last;
      log('info', resting ? 'poke: resting (' + pace.why + ')' : 'poke: waiting for pacing window', { id: this.target?.id });
      refreshUi();
    }
    async restart(ch, first = false, gen = this.gen, paced = false) {
      if (!this.running || gen !== this.gen) return;
      if (!paced) {
        const pace = huntPacing.canRestart(Date.now(), { manual: first });
        if (!pace.ok) { this.paced(pace); return; }
      }
      if (!first && state?.tbSafeHuman) {
        this.status = 'waiting';
        this.last = '🛡️ 拟人停顿后重启…';
        refreshUi();
        if (!await tbSafeWaitHuman(() => this.running && gen === this.gen)) return;
        if (tbSafeIsBreaking()) { this.paced({ ok: false, why: 'safe-break', until: state.tbSafeBreakUntil }); return; }
      }
      this.status = 'restarting';
      this.last = `正在重启章节 ${ch}`;
      refreshUi();
      const res = await restartChapterViaMap(ch, this.target.id, () => gen === this.gen, save => {
        if (save?.adv?.event || save?.adv?.zone || save?.adv?.league || save?.adv?.tower) return { why: 'event' };
        const b = save?.adv?.battle;
        if (b && (b.kind === 'wild' || b.kind === 'static') && +b.enemies?.[0]?.id === +this.target.id) return { why: 'fight' };
        return null;
      });
      if (gen !== this.gen) return;
      if (res.loopSet != null) this.loopOn = res.loopSet;
      else if (res.loopWas && HUNT_LOOPS.has(ch)) this.loopOn = ch;
      if (res.ok) {
        this.sawFight = false;
        this.graceAt = 0;
        this.status = this.hunting ? 'waiting' : 'watching';
        this.last = `章节 ${ch} 已重启${res.loopSet != null || res.loopWas ? ' · 循环已开' : ''}`;
        refreshUi();
        return;
      }
      if (res.why === 'event') { this.stop('活动 / 神兽区域 / 联盟 / 塔进行中'); return; }
      if (res.why === 'button' || res.why === 'row') { this.stop('地图上无法进入该章节'); return; }
      if (res.why === 'fight') {
        this.sawFight = true;
        this.graceAt = 0;
        this.status = 'fighting';
        this.last = '等待捕获结果';
        log('info', 'poke: target battle started mid-restart', { id: this.target.id, ch });
        refreshUi();
        return;
      }
      this.status = this.hunting ? 'waiting' : 'watching';
      this.last = first ? '重启失败；重试中' : '等待重试重启';
      log('warn', 'poke: restart failed, retrying', { ch, why: res.why });
      refreshUi();
    }
  }
  async function gotoTeamScreen(tries = 60) {
    const ready = () => !!document.querySelector('#screen-team.active') && document.querySelectorAll('#team-slots .slot').length > 0;
    const navBtn = () => document.querySelector('.side-nav [data-screen="team"], #side [data-screen="team"]')
      || [...document.querySelectorAll('button')].find(b => /^(team\/pc|队伍\/电脑)$/i.test(b.textContent.trim()));
    log('debug', 'team screen: opening');
    for (let i = 0; i < tries; i++) {
      if (ready()) { state.waiting = null; return true; }
      const cont = findContinueBtn();
      const btn = cont ? null : navBtn();
      const step = navStep({ cont: !!cont, nav: !!btn, battling: !btn && !!readSave()?.adv?.battle });
      if (step === 'battle') { state.waiting = '等待当前战斗结束…'; await sleep(1000); continue; }
      if (step === 'idle') { await sleep(300); continue; }
      if (step === 'continue') log('debug', 'team screen: resuming the game');
      (step === 'continue' ? cont : btn).click();
      if (ready()) { state.waiting = null; return true; }
      await sleep(step === 'continue' ? 500 : 600);
    }
    state.waiting = null;
    const ok = ready();
    log(ok ? 'debug' : 'warn', 'team screen: ' + (ok ? 'open' : 'not reachable'));
    return ok;
  }
  const pcCellFor = uid => document.querySelector(`#pc-grid .pc-cell[data-uid="${uid}"]`);
  const searchKey = (id, picker = false) => String(picker ? (state.data?.forms?.[id]?.base ?? id) : id);
  async function waitFor(fn, ms = 1500, step = 40) {
    const t0 = Date.now();
    for (;;) {
      const v = fn();
      if (v || Date.now() - t0 > ms) return v || null;
      await sleep(step);
    }
  }
  async function findPcCell(uid, save) {
    let cell = pcCellFor(uid);
    if (cell) return cell;
    const mon = monByUid(save, uid);
    if (!mon) return null;
    const input = document.querySelector('#pc-search');
    if (!input) return null;
    input.value = searchKey(mon.id);
    syncInput(input);
    return waitFor(() => pcCellFor(uid));
  }
  async function clearPcSearch() {
    const input = document.querySelector('#pc-search');
    if (!input || !input.value) return;
    input.value = '';
    syncInput(input);
    await sleep(350);
  }
  async function clearPcFilters() {
    const active = document.querySelector('#pc-active');
    if (active) {
      let last = -1;
      for (let i = 0; i < 24; i++) {
        const all = active.querySelector('[data-clear="all"]');
        if (all) { all.click(); await sleep(150); break; }
        const pills = active.querySelectorAll('[data-clear]');
        if (!pills.length || pills.length === last) break;   // none left, or a click made no progress
        last = pills.length;
        pills[0].click();
        await sleep(150);
      }
    }
    await clearPcSearch();
  }
  function dragToSlot(cell, slot) {
    const cb = cell.getBoundingClientRect(), sb = slot.getBoundingClientRect();
    const cx = cb.left + cb.width / 2, cy = cb.top + cb.height / 2;
    const tx = sb.left + sb.width / 2, ty = sb.top + sb.height / 2;
    const fire = (type, x, y, target) => target.dispatchEvent(new PointerEvent(type, {
      bubbles: true, cancelable: true, clientX: x, clientY: y,
      pointerId: 1, pointerType: 'mouse', button: 0, buttons: type === 'pointerup' ? 0 : 1, isPrimary: true
    }));
    fire('pointerdown', cx, cy, cell);
    fire('pointermove', cx + 24, cy + 12, cell);
    fire('pointermove', tx, ty, document.body);
    fire('pointerup', tx, ty, document.body);
  }
  const teamContainer = () => {
    const mini = document.querySelector('#team-mini');
    return mini && mini.classList.contains('show') ? mini : document.querySelector('#team-slots');
  };
  async function applyTeam(team) {
    log('info', 'apply: start', { mons: team.length });
    if (!await gotoTeamScreen()) { state.waiting = null; return { ok: false, error: '队伍界面不可用' }; }
    if (!readSave()) return { ok: false, error: '无存档' };
    await clearPcFilters();   // 先清空 PC 筛选（类型/地区/稀有度/闪光等），否则目标精灵被筛掉、按图鉴号也检索不到
    const desired = team.slice(0, 6).map(t => t.mon.uid);
    const slotEls = () => { const c = teamContainer(); return c ? [...c.children] : []; };
    if (slotEls().length < 6) return { ok: false, error: '未找到队伍槽位' };
    let done = 0, same = 0, failed = 0;
    for (let i = 0; i < desired.length; i++) {
      const uid = desired[i];
      if ((readSave().team || [])[i] === uid) { same++; continue; }   // already in the right slot
      let placed = false;
      for (let attempt = 0; attempt < 3 && !placed; attempt++) {
        const cur = readSave();
        const teamUids = (cur.team || []).slice();
        if (teamUids[i] === uid) { placed = true; break; }
        const from = teamUids.indexOf(uid);
        let slots = slotEls();
        if (!slots[i] || !slots[i].getBoundingClientRect().height) {
          window.scrollTo(0, 0); await sleep(300); slots = slotEls();
        }
        if (!slots[i]) break;
        const cell = from >= 0 ? slots[from] : await findPcCell(uid, cur);
        if (!cell) { log('warn', 'apply: mon not found in the PC', { slot: i, uid }); await clearPcSearch(); break; }
        dragToSlot(cell, slots[i]);
        await sleep(550);
        await clearPcSearch();
        const afterTeam = readSave()?.team || [];
        placed = afterTeam[i] === uid;
        // 若因冲突替换（Mega/singleOf/TEAM_APART）被游戏放进了其他槽位 k，立刻把槽位 k 拖回槽位 i
        if (!placed && afterTeam.indexOf(uid) >= 0) {
          const k = afterTeam.indexOf(uid);
          const sNow = slotEls();
          if (sNow[k] && sNow[i]) {
            dragToSlot(sNow[k], sNow[i]);
            await sleep(450);
            placed = (readSave()?.team || [])[i] === uid;
          }
        }
        if (!placed) log('warn', 'apply: drop did not land, retrying', { slot: i, uid, attempt, mini: !!document.querySelector('#team-mini.show') });
      }
      if (placed) done++; else failed++;
    }
    state.waiting = null;
    log('info', 'apply: done', { placed: done, already: same, failed, of: desired.length });
    return { ok: true, done, same, failed };
  }
  function raidContext() {
    const headEl = pickHead();
    const head = headEl?.querySelector('h2');
    if (!head || !state.data?.cfg?.RAID) return null;
    const txt = head.textContent.replace(/\s+/g, ' ').trim();
    if (!/raid/i.test(txt)) return null;
    const m = txt.match(PICKER_VS_RE);
    const id = +(headEl.querySelector('img[data-id]')?.dataset.id || 0) || (m ? speciesIdByName(m[1].trim()) : null);
    if (!id || !state.data.species[id]) return null;
    const slotCount = $$('#evt-team .slot').length;
    const mineSize = state.data.cfg.RAID?.MINE ?? 2;
    const lendHidden = document.querySelector('#evt-lendline')?.hidden !== false;
    const isFete15 = slotCount === mineSize && lendHidden;
    return { id, name: state.data.species[id].name, isFete15 };
  }
  function raidBoss(rc) {
    const cfg = state.data.cfg;
    const raid = cfg.RAID || {};
    const boss = raid.BOSS || { HP: 3.3, POWER: .7, BST_REF: 500, HP_EXP: 1.8, POWER_EXP: 1 };
    const sp = state.data.species[rc.id];
    const mon = { id: rc.id, level: raid.LEVEL ?? 100, shiny: true, types: sp.types };
    const bst = Object.values(sp.stats).reduce((a, b) => a + b, 0);
    const scale = boss.BST_REF / bst;
    const adj = boss.ADJ?.[rc.id] ?? 1;
    const hpPower = (raid.hpPower ?? boss.HP) * Math.pow(scale, boss.HP_EXP) * adj;
    const dmgMult = (raid.power ?? boss.POWER) * Math.pow(scale, boss.POWER_EXP) * adj;
    return { mon, hpPower, dmgMult, maxHp: Math.floor(state.engine.maxHp(mon) * (1 + (cfg.ENEMY_HP_PER_ALLY ?? .7) * ((cfg.RAID?.MINE ?? 2) * (1 + (cfg.RAID?.ALLIES ?? 2)) - 1)) * hpPower) };
  }
  function raidDps(mon, boss) {
    const mv = state.engine.bestMove(mon, boss.mon.types, boss.mon);
    if (!mv) return 0;
    const eff = effRaw(mv.type, boss.mon.types);
    const dmg = state.engine.damage(mon, boss.mon, mv, eff);
    const acc = state.engine.moveAcc(mv.key, mon);
    const out = dmg * (acc / 100);
    if (!Number.isFinite(out)) log('warn', 'raid: dps NaN', { id: mon.id, level: mon.level, mv: mv.key, dmg, acc, eff, hasChart: !!state.chart, hasEngine: !!state.engine });
    return out;
  }
  function annotateRaidSuggestions() {
    const boss = state.raidBoss;
    if (!boss) return;
    document.querySelectorAll('#evt-pick .rp-pk').forEach(card => {
      if (card.querySelector('.pcopt-atk')) return;
      const img = card.querySelector('img[data-id]');
      const id = parseInt(img?.dataset.id, 10);
      if (!id || !state.data.species[id]) return;
      const save = readSave();
      const mine = save.mons.filter(m => m.id === id && canJoinTeam(save, m)).sort((a, b) => b.level - a.level)[0];
      const dps = raidDps({ id, level: Math.min(mine?.level ?? 100, 100), shiny: !!mine?.shiny }, boss);
      const tag = document.createElement('span');
      tag.className = 'pcopt-atk';
      tag.textContent = '攻击 ' + (dps >= 1000 ? (dps / 1000).toFixed(1) + 'k' : Math.round(dps));
      tag.style.cssText = 'position:absolute;left:3px;top:3px;font-size:15px;padding:2px 7px;border-radius:4px;background:color-mix(in srgb,var(--c) 72%,#000c);color:#fff;z-index:2';
      card.style.position = 'relative';
      card.prepend(tag);
    });
    document.querySelectorAll('.modal-root.open .raid-pick').forEach(row => {
      if (row.dataset.pcoptDps) return;
      const mons = [...row.querySelectorAll('.rt-mon')].map(m => {
        const img = m.querySelector('img[data-id]');
        const lvTxt = m.querySelector('.rt-lv')?.textContent || '100';
        const level = parseInt((lvTxt.match(/\d+/) || [100])[0], 10) || 100;
        const id = parseInt(img?.dataset.id, 10);
        return id && state.data.species[id] ? { id, level, shiny: /shiny/.test(img?.src || '') } : null;
      }).filter(Boolean);
      if (!mons.length) return;
      const dps = mons.reduce((a, m) => a + raidDps(m, boss), 0);
      row.dataset.pcoptDps = String(Math.round(dps));
      const tag = document.createElement('span');
      tag.className = 'pcopt-atk';
      tag.textContent = '攻击 ' + (dps >= 1000 ? (dps / 1000).toFixed(1) + 'k' : Math.round(dps));
      tag.style.cssText = 'position:absolute;right:-3px;bottom:-3px;font-size:15px;padding:2px 6px;border-radius:4px;background:color-mix(in srgb,var(--c) 72%,#000c);color:#fff;z-index:2;pointer-events:none';
      const port = row.querySelector('.ra-port') || row;
      port.style.position = 'relative';
      port.appendChild(tag);
    });
  }
  function raidPicks(boss, save, opts = {}) {
    const cfg = state.data.cfg;
    const levelCap = cfg.RAID?.LEVEL ?? 100;
    const size = Math.max(1, cfg.RAID?.MINE ?? 2);
    const maxLegends = opts.maxLegends != null ? opts.maxLegends : (cfg.RAID?.LEGENDS ?? 1);
    const away = awayUids(save);
    const allAvail = (save.mons || []).filter(m => m && !away.has(m.uid) && state.data.species[m.id]);
    const maxLvPool = allAvail.filter(m => (m.level || 0) >= cfg.MAX_LEVEL);
    const basePool = maxLvPool.length >= size ? maxLvPool : allAvail;
    const mine = basePool
      .map(m => {
        try {
          const sp = state.data.species[m.id];
          const proj = { id: m.id, level: Math.min(m.level, levelCap), shiny: m.shiny, rank: m.rank, taste: m.taste, ban: m.ban, types: sp.types };
          const dps = raidDps(proj, boss);
          const incoming = state.engine.bestDamage(boss.mon, proj) / Math.max(1, cfg.TEAM_SIZE) * boss.dmgMult;
          return { mon: m, species: sp, proj, dps, hp: state.engine.maxHp(proj), alive: incoming > 0 ? state.engine.maxHp(proj) / incoming : 999 };
        } catch (e) {
          logError('raid: dps failed for ' + m.id, e);
          return { mon: m, species: state.data.species[m.id], proj: { id: m.id, level: m.level, shiny: m.shiny }, dps: 0, hp: 0, alive: 0 };
        }
      })
      .sort((a, b) => b.dps - a.dps);
    // 严格遵守游戏每日团战规则（RAID.LEGENDS=1、最多1只Mega、singleOf互斥、TEAM_APART互斥、允许非single宠普+闪同队）
    const legOpts = { species: false, maxLegends, maxMegas: 1 };
    const seenKey = new Set();
    const uniq = [];
    for (const x of mine) {
      const k = teamIdentityKey(x, state.data, false);
      const dedup = (k === 'mega' || (k && k.startsWith('single:'))) ? String(x.mon.uid) : k;
      if (dedup && seenKey.has(dedup)) continue;
      if (dedup) seenKey.add(dedup);
      uniq.push(x);
    }
    let bestTeam = [];
    if (size === 2 && uniq.length >= 2) {
      const top = uniq.slice(0, 32);
      let bestScore = -Infinity;
      for (let i = 0; i < top.length; i++) {
        for (let j = i + 1; j < top.length; j++) {
          const pair = [top[i], top[j]];
          if (!isTeamLegal(pair, state.data, legOpts)) continue;
          const totalDps = top[i].dps + top[j].dps;
          const estRounds = boss.maxHp / Math.max(1, totalDps);
          const survA = Math.min(1, top[i].alive / Math.max(1, estRounds * 0.5));
          const survB = Math.min(1, top[j].alive / Math.max(1, estRounds * 0.5));
          const sc = top[i].dps * survA + top[j].dps * survB;
          if (sc > bestScore) { bestScore = sc; bestTeam = pair; }
        }
      }
    }
    if (!bestTeam.length) {
      for (const x of uniq) {
        if (bestTeam.length >= size) break;
        if (isTeamLegal(bestTeam.concat([x]), state.data, legOpts)) bestTeam.push(x);
      }
    }
    const teamDps = bestTeam.reduce((a, t) => a + t.dps, 0);
    const rounds = boss.maxHp / Math.max(1, teamDps);
    const ranked = uniq.slice().sort((a, b) => raidRankScore(b, rounds) - raidRankScore(a, rounds));
    return { ranked, team: bestTeam, dps: teamDps, rounds };
  }
  const raidRankScore = (x, killRounds) => x.dps * Math.min(x.alive, killRounds);
  async function fastestClear(rc) {
    const boss = state.raidBoss;
    const save = readSave();
    const picks = raidPicks(boss, save, { maxLegends: rc?.isFete15 ? Infinity : (state.data?.cfg?.RAID?.LEGENDS ?? 1) });
    const team = picks.team.map(x => ({
      mon: x.mon, dps: x.dps, species: state.data.species[x.mon.id],
      proj: x.proj, base: { id: x.mon.id }, hp: x.hp, alive: x.alive,
    }));
    setScores('raid:' + rc.id, picks.ranked.map(x => ({
      uid: x.mon.uid, id: x.mon.id, level: x.mon.level, shiny: !!x.mon.shiny, rank: x.mon.rank || 0, raw: raidRankScore(x, picks.rounds),
    })));
    state.raidTeam = { key: 'raid:' + rc.id, team };
    const myDps = picks.dps;
    log('debug', 'raid: dps check', { myDps, perMon: team.map(t => [t.mon.id, Math.round(t.dps * 10) / 10]), levels: team.map(t => t.mon.level), alive: team.map(t => Math.round(t.alive * 10) / 10), bossHp: boss.maxHp, hpPower: boss.hpPower, dmgMult: boss.dmgMult });
    state.evtOdds = { key: 'raid:' + rc.id, text: `队伍 DPS ${myDps >= 1000 ? (myDps / 1000).toFixed(1) + 'k' : Math.round(myDps)} · ${displayName(rc.id)} ${Math.round(boss.maxHp / Math.max(1, myDps))} 回合` };
    log('info', 'raid: fastest clear', { boss: displayName(rc.id), picks: team.map(t => displayName(t.mon.id) + ' ' + Math.round(t.dps || 0)) });
    await applyToEventPicker(team);
    const allyDps = [];
    const grpButtons = [...document.querySelectorAll('#screen-raid .rc-grp')];
    for (const grp of grpButtons.slice(1)) {
      grp.click();
      let modal = null;
      for (let i = 0; i < 20; i++) { await sleep(250); modal = document.querySelector('.modal-root.open'); if (modal?.querySelector('.raid-pick')) break; }
      if (!modal) break;
      annotateRaidSuggestions();
      await sleep(300);
      const rows = [...modal.querySelectorAll('.raid-pick')]
        .map(row => ({ row, dps: parseFloat(row.dataset.pcoptDps || '0') }))
        .sort((a, b) => b.dps - a.dps);
      if (!rows.length) break;
      allyDps.push(rows[0].dps);
      log('info', 'raid: ally picked', { dps: rows[0].dps });
      rows[0].row.click();
      await sleep(600);
      modal.querySelector('.dc-x')?.click();
      await sleep(500);
    }
    const slotDps = () => [...document.querySelectorAll('#screen-raid .rc-grp')].slice(1).reduce((sum, grp) =>
      sum + [...grp.querySelectorAll('.rt-mon')].map(m => {
        const img = m.querySelector('img[data-id]');
        const lv = parseInt(((m.querySelector('.rt-lv')?.textContent || '100').match(/\d+/) || [100])[0], 10) || 100;
        const id = parseInt(img?.dataset.id, 10);
        return id && state.data.species[id] ? { id, level: lv, shiny: /shiny/.test(img?.src || '') } : null;
      }).filter(Boolean).reduce((a, mon) => a + raidDps(mon, boss), 0), 0);
    const walkDps = allyDps.reduce((a, b) => a + b, 0);
    const allyTotal = Math.max(walkDps, slotDps());
    const total = myDps + allyTotal;
    state.evtOdds = { key: 'raid:' + rc.id, text: `队伍 DPS ${total >= 1000 ? (total / 1000).toFixed(1) + 'k' : Math.round(total)}（我方 ${Math.round(myDps)} + 队友 ${Math.round(allyTotal)}）· ${displayName(rc.id)} ${Math.round(boss.maxHp / Math.max(1, total))} 回合击破` };
    refreshUi();
  }
  function speciesIdByName(name) {
    const lang = i18n();
    for (const [k, v] of Object.entries(lang?.pokemon || {})) {
      if ((Array.isArray(v) ? v[0] : v) === name) return +k;
    }
    for (const [k, sp] of Object.entries(state.data?.species || {})) {
      if (sp.name === name) return +k;
    }
    return null;
  }
  function eliteTier(txt) {
    if (/(?:[eé]lite|精英)\s*[✦✧]|[✦✧]\s*(?:[eé]lite|精英)/i.test(txt)) return 6;
    const m = txt.match(/(?:elite|élite|精英)\s*([IVX]+|\d+)\b/i);
    if (!m) return 0;
    const roman = { I: 1, V: 5, X: 10 };
    if (/^\d+$/.test(m[1])) return +m[1];
    const s = m[1].toUpperCase();
    let n = 0;
    for (let i = 0; i < s.length; i++) n += roman[s[i]] < roman[s[i + 1]] ? -roman[s[i]] : roman[s[i]];
    return n;
  }
  function pickerContext() {
    const headEl = pickHead();
    const head = headEl?.querySelector('h2');
    if (!head || !state.legends || !state.data) return null;
    const txt = head.textContent.replace(/\s+/g, ' ').trim();
    const m = txt.match(PICKER_VS_RE);
    const id = +(headEl.querySelector('img[data-id]')?.dataset.id || 0) || (m ? speciesIdByName(m[1].trim()) : null);
    if (id == null) return null;
    const zone = state.legends.zones.find(z => z.id === id)
      || (state.legends.megas || []).find(z => z.id === id);
    if (zone) {
      let tier = eliteTier(txt);
      const mcap = !!(zone.mega && tier === 0);
      if (mcap) tier = 1; // 源码实锤：周二传说 Mega「捕获(w=7)」按 elite:1 (Rank 1 + 传说 1/1) 计算
      const forceLegCap = !!(tier || zone.mega || headEl.querySelector('.evt-legends'));
      const zObj = (mcap || forceLegCap) ? { ...zone, ...(mcap ? { mcap: true } : {}), ...(forceLegCap ? { forceLegCap: true } : {}) } : zone;
      return { zone: zObj, tier, mcap, teamKey: 'zone:' + zone.id };
    }
    const rd = mraidByBoss(state.data, id);
    const save = rd && readSave();
    if (!rd || !save) return null;
    return { zone: megaRaidZone(rd, save, state.data), tier: 0,
      teamKey: 'zone:' + (MEGA_RAID_ZONE_BASE + +rd.mega), mraid: rd };
  }
  function undergroundContext() {
    const headEl = pickHead();
    const head = headEl?.querySelector('h2');
    const U = state.data?.cfg?.UNDERGROUND;
    if (!head || !U) return null;
    const txt = head.textContent.replace(/\s+/g, ' ').trim();
    if (!/souterrain|underground|地下通道/i.test(txt)) return null;
    const label = headEl.querySelector('.ug-theme')?.textContent.trim() || '';
    const themes = U.THEMES || [];
    const badges = [...headEl.querySelectorAll('.ug-foes .type[data-type]')].map(el => el.dataset.type);
    const theme = (badges.length ? themes.find(t => (t.types || []).length === badges.length && t.types.every(x => badges.includes(x))) : null)
      || themes.find(t => t.name === label) || themes.find(t => t.key === label) || null;
    const bay = (txt.match(/(?:équipe|equipe|team|队伍)\s*(\d+)/i) || [])[1];
    const bayIdx = bay ? +bay - 1 : null;
    return theme ? { theme, size: U.TEAM ?? 3, bay: bayIdx, eventKey: bayIdx != null ? 'under:' + bayIdx : null } : null;
  }
  function detectEliteLeagueRegion(save) {
    if (state.elRegion && (state.data?.regions || []).some(r => r.key === state.elRegion)) return state.elRegion;
    const regionMap = [['关都', 'kanto'], ['城都', 'johto'], ['丰缘', 'hoenn'], ['神奥', 'sinnoh'], ['合众', 'unova'], ['卡洛斯', 'kalos'],
      ['kanto', 'kanto'], ['johto', 'johto'], ['hoenn', 'hoenn'], ['sinnoh', 'sinnoh'], ['unova', 'unova'], ['kalos', 'kalos']];
    const activeEls = $$('[aria-selected="true"], [aria-pressed="true"], .active, .selected, .on');
    for (const el of activeEls) {
      if (el.closest('#evt-pop, #evt-pop-side, .pcopt-card')) continue;
      const dr = el.dataset?.region || el.dataset?.reg;
      if (dr && (state.data?.regions || []).some(r => r.key === dr)) return dr;
      const t = (el.textContent || '').trim().toLowerCase();
      if (t.length > 0 && t.length <= 40) {
        for (const [kw, key] of regionMap) if (t.includes(kw)) return key;
      }
    }
    const lvReg = save?.adv?.league?.region || save?.adv?.league?.reg;
    if (lvReg && (state.data?.regions || []).some(r => r.key === lvReg)) return lvReg;
    const cur = state.data ? regionOf(state.data, save?.adv?.chapter ?? 0)?.key : null;
    return cur || 'kanto';
  }
  function eliteLeagueContext() {
    const headEl = pickHead();
    const head = headEl?.querySelector('h2');
    if (!head || !state.data) return null;
    const txt = head.textContent.replace(/\s+/g, ' ').trim();
    if (!/精英联盟|elite\s*league|ligue\s*[eé]lite/i.test(txt)) return null;
    const save = readSave();
    const regionKey = detectEliteLeagueRegion(save);
    const cleared = +(save?.eliteLeague?.[regionKey]?.t || 0);
    const tier = state.elTier != null ? state.elTier : Math.min(5, Math.max(1, cleared + 1));
    const eventKey = 'league:' + regionKey;
    return { regionKey, tier, size: state.data.cfg?.TEAM_SIZE ?? 6, eventKey };
  }
  function candyFactoryContext() {
    const headEl = pickHead();
    const head = headEl?.querySelector('h2');
    if (!head || !state.data) return null;
    const txt = head.textContent.replace(/\s+/g, ' ').trim();
    const isCandy = /糖果工厂|fabrique\s*de\s*bonbons|candy\s*factory/i.test(txt)
      || !!headEl.querySelector('.evt-leg img[src*="rare-candy"]');
    if (!isCandy) return null;
    const typeEl = headEl.querySelector('.evt-meta .type[data-type], .type[data-type]');
    const dayType = typeEl?.dataset?.type || readSave()?.candy?.run?.type || '';
    const size = state.data.cfg?.CANDY_RUN?.TEAM ?? 6;
    return { dayType: dayType || 'normal', detected: !!dayType, size, eventKey: 'candy' };
  }
  function blocBossContext() {
    const headEl = pickHead();
    const head = headEl?.querySelector('h2');
    if (!head || !state.data) return null;
    const txt = head.textContent.replace(/\s+/g, ' ').trim();
    const legImg = headEl.querySelector('.evt-leg img')?.getAttribute('src') || '';
    const isBloc = /能量方块|pok[eé]bloc|方块首领|方块\s*boss/i.test(txt)
      || /taste-(?:spicy|sour|dry|bitter|sweet)|mystery-candy/i.test(legImg);
    if (!isBloc) return null;
    const tasteMap = { spicy: 'atk', sour: 'def', dry: 'spa', bitter: 'spd', sweet: 'spe' };
    const tm = legImg.match(/taste-(spicy|sour|dry|bitter|sweet)/i);
    const taste = tm ? tasteMap[tm[1].toLowerCase()] : (/mystery-candy/i.test(legImg) ? 'all' : '');
    let bossId = null;
    const bossImg = document.querySelector('#screen-raid .bb-boss img[src*="pokemon/"], #bloc-root img[src*="pokemon/"], #screen-raid .bb-hero img[src*="pokemon/"]');
    const bm = (bossImg?.getAttribute('src') || '').match(/pokemon\/(?:shiny\/|art\/(?:shiny\/)?still\/)?(\d+)\.png/);
    if (bm && state.data.species[+bm[1]]) bossId = +bm[1];
    if (!bossId) {
      const last = readSave()?.bloc?.last;
      if (last?.day === parisDayStr(Date.now()) && last?.boss && state.data.species[+last.boss]) bossId = +last.boss;
    }
    const size = state.data.cfg?.BLOC_BOSS?.TEAM ?? 10;
    return { bossId, taste, size, eventKey: 'bloc' };
  }
  function eliteLeaguePlan(data, regionKey, tier = 1) {
    const cfg = data.cfg;
    const chs = chaptersOf(data, regionKey).filter(i => data.chapters[i].league);
    const cap = cfg.MAX_LEVEL ?? 100;
    const elHp = cfg.ELITE?.HP?.[tier] ?? 1;
    const elPow = cfg.ELITE?.LEAGUE?.POWER?.[tier] ?? 1;
    const plan = [];
    chs.forEach((ch, idx) => {
      const c = data.chapters[ch];
      const gym = c.steps.find(st => st.kind === 'gym' && st.team?.length);
      if (!gym) return;
      if (c.steps.some(st => st.kind === 'heal')) {
        plan.push({ kind: 'heal', index: 'heal-' + idx });
      }
      const leaderRaw = gym.leader || gym.name || ('#' + (idx + 1));
      const gPow = (gym.power || 1) * elPow;
      const hpMult = cfg.GYM_HP_MULT * gPow * Math.pow((cfg.TEAM_SIZE ?? 6) / Math.max(1, gym.team.length), cfg.GYM_TEAM_EXP) * elHp;
      const dmgMult = cfg.GYM_DAMAGE * gPow;
      plan.push({
        kind: 'battle', type: 'gym', index: idx, elite: tier,
        label: zhChapterName(leaderRaw),
        fixed: gym.team.map(([id]) => ({ id, level: cap, hpMult, damageMult: dmgMult, elite: tier })),
        power: gPow,
      });
    });
    return plan;
  }
  function eliteLeagueFoes(data, regionKey, tier = 1) {
    const plan = eliteLeaguePlan(data, regionKey, tier);
    const out = [];
    for (const step of plan) {
      for (const f of step.fixed || []) {
        out.push({ id: f.id, level: f.level, weight: 3, kind: 'gym', source: step.label, power: step.power || 1, hpMult: f.hpMult, damageMult: f.damageMult });
      }
    }
    return out;
  }
  function summarizeEliteLeagueSim(sim, plan) {
    if (!sim) return '';
    const rows = sim.perBattle || [];
    const battles = plan.filter(st => st.kind === 'battle');
    const parts = battles.map((st, idx) => {
      const r = rows.find(x => x.index === st.index) || rows[idx];
      if (!r || !r.reached) return `${esc(st.label)} —`;
      const pct = Math.round((r.rate ?? r.win ?? 0) * 100);
      return `${esc(st.label)} ${pct}%`;
    });
    return parts.join(' → ');
  }
  function undergroundFoes(theme, data, save) {
    const U = data.cfg.UNDERGROUND;
    const bst = sp => Object.values(sp.stats || {}).reduce((a, b) => a + b, 0);
    const finalOnly = id => !(data.evo[id] || []).some(e => data.species[e.to]);
    const open = data.regions.filter(r => r.dex && (save?.adv?.unlocked ?? 0) >= firstChapterOf(data, r.key));
    const hi = Math.max(151, ...open.map(r => r.dex[1]));
    const pick = (lo, top) => Object.values(data.species)
      .filter(sp => sp.id >= lo && sp.id <= top && !legendSp(sp) && !sp.baby && !sp.unique
        && finalOnly(sp.id) && sp.types.some(t => (theme.types || []).includes(t)))
      .sort((a, b) => bst(b) - bst(a))
      .slice(0, U.GUARD_POOL ?? 10);
    const list = pick(387, 493);
    const guards = list.length ? list : pick(1, hi);
    return guards.map(sp => ({
      id: sp.id, level: data.cfg.MAX_LEVEL, weight: 2, kind: 'static', source: theme.name,
      statMult: U.GUARD_MULT ?? 2, hpMult: 1, damageMult: data.cfg.ENEMY_DAMAGE?.static ?? 1,
    }));
  }
  const UNDERGROUND_REGION = 'sinnoh';
  function undergroundBlocked(save, at = Date.now()) {
    const out = new Set();
    for (const m of save?.candy?.run?.mons || []) if (m?.src) out.add(m.src);
    const used = underDay(save, at)?.used || {};
    for (const [uid, on] of Object.entries(used)) if (on) out.add(uid);
    return out;
  }
  function parisDayEnds(at = Date.now()) {
    const f = new Intl.DateTimeFormat('en-US', {
      timeZone: 'Europe/Paris', hour12: false, year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit',
    });
    const p = Object.fromEntries(f.formatToParts(at).map(x => [x.type, x.value]));
    const offset = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour % 24, +p.minute, +p.second) - at;
    return (parisDayIndex(at) + 1) * 864e5 - offset;
  }
  function undergroundLock(save, uid, bay, at = Date.now()) {
    const key = String(uid);
    if ((save?.candy?.run?.mons || []).some(m => String(m?.src) === key)) {
      return { tag: '糖厂', why: '这只宝可梦正在糖果工厂里跑图，这趟远征期间都派不了。' };
    }
    const slots = save?.under?.slots || [];
    for (let i = 0; i < slots.length; i++) {
      if (i === bay) continue;
      if ((slots[i]?.mons || []).some(m => String(m?.uid) === key)) {
        return { tag: `队 ${i + 1}`, why: `这只宝可梦已经在远征队 ${i + 1} 里，同一只不能同时上两条远征。` };
      }
    }
    const used = underDay(save, at)?.used || {};
    if (used[key] || used[uid]) {
      const left = Math.max(0, parisDayEnds(at) - at);
      return {
        tag: `⏱ ${dhm(left)}`,
        why: '今天已经派出过了，巴黎日切前不能再次派出（还剩 ' + dhm(left) + '）。',
      };
    }
    return null;
  }
  function undergroundLockedRows(save, data, bay, at = Date.now()) {
    if (!save?.mons || !data?.species) return [];
    const away = awayUids(save, { linkStash: false });
    const bays = new Set();
    for (const slot of save.under?.slots || []) for (const m of slot?.mons || []) if (m?.uid != null) bays.add(String(m.uid));
    const out = new Map();
    for (const m of save.mons) {
      const sp = data.species[m.id];
      if (!sp || !canUseForRegion(save, m, UNDERGROUND_REGION)) continue;
      if (away.has(m.uid) && !bays.has(String(m.uid))) continue;
      const lock = undergroundLock(save, m.uid, bay, at);
      if (!lock) continue;
      const cur = out.get(m.id);
      if (!cur || (m.level ?? 0) > (cur.mon.level ?? 0)) out.set(m.id, { mon: m, species: sp, lock });
    }
    return [...out.values()].sort((a, b) => (b.mon.level ?? 0) - (a.mon.level ?? 0));
  }
  const ZH_UG_THEME = { flooded: '水漫坑道', volcanic: '火山坑道', crystal: '水晶坑道', dark: '幽暗坑道', ancient: '远古坑道', galleries: '岩层回廊' };
  const zhUgTheme = th => th ? (ZH_UG_THEME[th.key] || th.name || th.key) : '';
  function underDay(save, at = Date.now()) {
    const under = save?.under;
    if (!under) return null;
    const stamp = under.day ? Date.parse(under.day + 'T00:00:00Z') : NaN;
    return Number.isFinite(stamp) && parisDayIndex(stamp) === parisDayIndex(at)
      ? under : { ...under, sent: 0, used: {} };
  }
  function underQuota(save, at = Date.now()) {
    const U = state.data?.cfg?.UNDERGROUND, today = underDay(save, at);
    if (!U || !today) return null;
    const bought = Math.min(+today.extra || 0, (U.SLOT_BUY || []).length);
    const sent = +today.sent || 0;
    const perDay = (U.PER_DAY ?? 8) + (U.PER_BOUGHT || []).slice(0, bought).reduce((a, n) => a + (+n || 0), 0);
    const best = +today.best || 0;
    return {
      bought, perDay, sent, best, left: Math.max(0, perDay - sent),
      bays: Math.max((U.SLOTS || 0) + bought, (today.slots || []).length),
      slots: today.slots || [], next: today.next || {}, miles: today.miles || {},
      gain: (U.PER_BOUGHT || [])[bought] ?? 0, price: (U.SLOT_BUY || [])[bought] ?? null,
      badge: U.OPEN_BADGE || null, open: (save?.adv?.badges || []).includes(U.OPEN_BADGE),
      starts: [1, ...(U.START_FLOORS || []).filter(f => best >= f)], cap: U.FLOORS ?? 1000,
    };
  }
  function underFloor(floor) {
    const cfg = state.data?.cfg || {}, U = cfg.UNDERGROUND;
    if (!U) return null;
    const f = Math.max(1, Math.floor(+floor || 1)), fr = U.FOE_RANKS, top = U.RANK_MAX ?? 5;
    let band = null;
    if (fr && f >= fr.FROM) {
      const v = (f - fr.FROM) / (fr.EVERY ?? 50);
      band = v >= top ? { low: top, high: top, p: 1 } : { low: Math.floor(v), high: Math.min(top, Math.floor(v) + 1), p: v % 1 };
    }
    const rank = band ? band.low + band.p : 0;
    const every = U.GUARD_EVERY ?? 10, gm = U.GUARD_MULT ?? 2, guard = every > 0 && f % every === 0;
    const deep = fr ? 1 + Math.max(0, f - (fr.FROM + top * (fr.EVERY ?? 50))) * (fr.AFTER || 0) : 1;
    const ef = U.EXTRA_FIGHTS;
    return {
      floor: f, guard, band, deep, rank, camp: U.CAMP ?? .17,
      level: Math.min(100, Math.round((U.LV0 ?? 30) + (f - 1) * (U.STEP ?? .7))),
      statMult: deep,
      extra: ef && f > ef.FROM ? (ef.MAX ?? 0) * Math.min(1, (f - ef.FROM) / Math.max(1, (ef.TO ?? 1) - ef.FROM)) : 0,
      scale: deep * (guard ? gm : 1) * Math.pow(cfg.RANK_STAT ?? 1, rank),
    };
  }
  function underLevelCap() {
    const U = state.data?.cfg?.UNDERGROUND;
    return U ? Math.ceil((100 - (U.LV0 ?? 30)) / (U.STEP ?? .7)) + 1 : null;
  }
  function underWallMs(from, alive) {
    const U = state.data?.cfg?.UNDERGROUND;
    if (!U) return null;
    const base = U.WALL_FROM && +U.WALL_FROM[from] > 0 ? +U.WALL_FROM[from] : (U.WALL_MS ?? 45e3);
    const slow = (U.WALL_SLOW || [1, 1, 1, 1])[Math.max(0, Math.min(3, Math.floor(+alive || 0)))] ?? 1;
    return base * slow;
  }
  function underFloorMs(from, alive) {
    const U = state.data?.cfg?.UNDERGROUND, w = underWallMs(from, alive);
    return w == null ? null : ((U.FLOOR_EXTRA ?? .83) + w / (U.STEP_MS ?? 2800)) * (U.STEP_MS ?? 2800);
  }
  function underMult(from, lm) {
    const U = state.data?.cfg?.UNDERGROUND;
    if (!U) return null;
    const g = +U.LOOT_MULT || 1;
    return ((U.START_BONUS && +U.START_BONUS[from]) || 1) * (+lm === g ? g : 1);
  }
  function underBand(floor) {
    const bands = state.data?.cfg?.UNDERGROUND?.LOOT?.BANDS || [];
    let i = 0;
    bands.forEach((b, n) => { if (+floor >= +b) i = n; });
    return i;
  }
  function underExpect(from, to, mult) {
    const U = state.data?.cfg?.UNDERGROUND, L = U?.LOOT;
    if (!L || !(+to >= +from)) return null;
    const m = +mult || 1, every = U.GUARD_EVERY ?? 10;
    let money = 0, shards = 0, rolls = 0, guards = 0, extra = 0;
    for (let f = +from; f <= +to; f++) {
      const b = underBand(f), guard = every > 0 && f % every === 0;
      money += (L.FIGHT?.[b] || 0) * m;
      rolls += (L.WALL_ROLLS ?? 2) + (guard ? (L.GUARD_ROLLS ?? 2) : 0);
      if (guard) { shards += (L.GUARD_SHARDS?.[b] || 0) * m; guards++; }
      extra += underFloor(f)?.extra || 0;
    }
    return { money, shards, rolls, guards, extra };
  }
  function underTaken(res, floor) {
    const out = { money: 0, shards: 0, items: 0, geodes: 0, plates: 0, fossils: 0 };
    for (const rows of (Array.isArray(res?.loot) ? res.loot : []).slice(0, Math.max(0, Math.floor(+floor || 0)))) {
      for (const x of rows || []) {
        if (!x) continue;
        if (x.k === 'money') out.money += +x.n || 0;
        else if (x.k === 'shards') out.shards += +x.n || 0;
        else if (x.k === 'item') out.items++;
        else if (x.k === 'geode') out.geodes++;
        else if (x.k === 'plate') out.plates++;
        else if (x.k === 'fossil') out.fossils++;
      }
    }
    return out;
  }
  function underProgress(slot, at = Date.now()) {
    const U = state.data?.cfg?.UNDERGROUND;
    if (!slot || !U) return null;
    const step = U.STEP_MS ?? 2800, marks = Array.isArray(slot.res?.at) ? slot.res.at : [];
    const recalled = slot.recalled != null;
    const done = recalled || at >= (slot.end ?? Infinity);
    const ticks = ((recalled ? +slot.recalled : at) - (+slot.start || at)) / step;
    let floor = 0;
    while (floor < marks.length && marks[floor] <= ticks) floor++;
    if (done && !recalled) floor = +slot.res?.floors || 0;
    return {
      floor, done, recalled, goal: +slot.res?.floors || 0,
      next: floor < marks.length ? (+slot.start || at) + marks[floor] * step : null,
      ends: slot.end != null ? +slot.end : null,
    };
  }
  function underUiSig(save, at = Date.now()) {
    const q = underQuota(save, at);
    if (!q || !q.open) return '';
    return [q.left, q.best, q.bays, q.price, itemCount(save, 'event-shard'), q.sent,
      ...q.slots.map((s, i) => {
        const p = underProgress(s, at) || {};
        return [(s.bay == null ? i : s.bay), p.floor, p.goal, p.done ? 1 : '', p.recalled ? 1 : '',
          p.next ? Math.ceil(Math.max(0, p.next - at) / 1e4) : ''].join('~');
      })].join(';');
  }
  function oddsText(o, showShiny = true) {
    if (!o) return '';
    const shiny = (!showShiny || o.sWinChance == null) ? ''
      : ` · 闪光个体（六项能力 +10%）胜率 ${winPct(o.sWinChance)}`
        + (o.sRounds ? `、平均 ${o.sRounds} 回合拿下` : '，模拟里没有拿下');
    if (o.winChance < 0.02) return `胜率 ${winPct(o.winChance)} · 当前队伍还无法取胜` + shiny;
    const auraTag = o.aura != null ? ` · 光环 ×${o.aura.toFixed(2)}${o.aura <= 1.005 ? '(零增幅)' : ''}` : '';
    const head = `胜率 ${winPct(o.winChance)} · ${o.rounds} 回合 ≈ ${fmtTime(o.runMs)}/次` + auraTag;
    if (o.noCatch === 'mega') return head + ' · 首领不可捕捉，胜利只结算掉落' + shiny;
    if (o.noCatch) return head + ' · 胜利即结算，无捕获判定' + shiny;
    return head
      + ` · 捕获 ${(o.pCatch * 100).toFixed(1)}%/次`
      + ` · 约 ${o.attempts < 10 ? o.attempts.toFixed(1) : Math.round(o.attempts)} 次 ≈ ${fmtTime(o.totalMs)}`
      + (o.attempts > (state.data?.cfg?.RAID_PITY ?? 150) * 0.9 ? '（保底）' : '');
  }
  async function clearEventPickerFilters() {
    const shinyBtn = document.querySelector('#evt-shiny');
    if (shinyBtn && (shinyBtn.classList.contains('on') || shinyBtn.classList.contains('active') || shinyBtn.getAttribute('aria-pressed') === 'true')) {
      shinyBtn.click();
      await sleep(120);
    }
    const active = document.querySelector('#evt-active');
    if (active && !active.hidden) {
      let last = -1;
      for (let i = 0; i < 16; i++) {
        const all = active.querySelector('[data-clear="all"]');
        if (all) { all.click(); await sleep(120); break; }
        const pills = active.querySelectorAll('[data-clear]');
        if (!pills.length || pills.length === last) break;
        last = pills.length;
        pills[0].click();
        await sleep(120);
      }
    }
    const input = document.querySelector('#evt-search');
    if (input && input.value) { input.value = ''; syncInput(input); await sleep(120); }
  }
  async function applyToEventPicker(team) {
    const slots = $$('#evt-team .slot');
    if (!slots.length) return 0;
    await clearEventPickerFilters();
    const input = document.querySelector('#evt-search');
    let done = 0;
    for (let i = 0; i < Math.min(team.length, slots.length); i++) {
      const uid = String(team[i].mon.uid);
      const getSlot = idx => $$('#evt-team .slot')[idx];
      let slot = getSlot(i);
      if (!slot) break;
      if (String(slot.dataset.uid || '') === uid) { done++; continue; }
      let placed = false;
      for (let attempt = 0; attempt < 3 && !placed; attempt++) {
        slot = getSlot(i);
        if (!slot) break;
        let cell = $$('#evt-team .slot').find(s => String(s.dataset.uid || '') === uid)
          || document.querySelector(`#evt-pc .pc-cell[data-uid="${uid}"]`);
        if (!cell && input) {
          const mon = monByUid(readSave(), uid);
          input.value = mon ? searchKey(mon.id, true) : '';
          syncInput(input);
          cell = await waitFor(() => document.querySelector(`#evt-pc .pc-cell[data-uid="${uid}"]`), 1500);
        }
        if (!cell) break;
        if (cell.classList.contains('evt-lock')) {
          log('warn', 'applyToEventPicker: mon locked in picker', { slot: i, uid });
          break;
        }
        dragToSlot(cell, slot);
        // 等待该宝可梦进入目标槽位 i，或因旧 Mega/神兽/TEAM_APART 冲突替换进入其他槽位 k
        const landedAt = await tbWaitFor(() => {
          const curSlots = $$('#evt-team .slot');
          if (String(curSlots[i]?.dataset?.uid || '') === uid) return { idx: i };
          const k = curSlots.findIndex(s => String(s.dataset?.uid || '') === uid);
          return k >= 0 ? { idx: k } : null;
        }, 700, 50);
        if (landedAt?.idx === i) {
          placed = true;
        } else if (landedAt && landedAt.idx >= 0 && landedAt.idx !== i) {
          const curSlots = $$('#evt-team .slot');
          if (curSlots[landedAt.idx] && curSlots[i]) {
            dragToSlot(curSlots[landedAt.idx], curSlots[i]);
            placed = !!(await tbWaitFor(() => String($$('#evt-team .slot')[i]?.dataset?.uid || '') === uid, 550, 50));
          }
        }
      }
      if (placed) done++;
    }
    if (input && input.value) { input.value = ''; syncInput(input); }
    return done;
  }
  function worldBossContext() {
    const headEl = pickHead();
    if (!headEl || !state.data) return null;
    const isWb = !!headEl.querySelector('.wb-leg')
      || /équipe de l'attaque|attack team|攻击队伍|世界首领/i.test(headEl.textContent || '');
    if (!isWb) return null;
    const WB = state.data.cfg?.WORLDBOSS || { TEAM: 6, RUN_S: 60, REF: 1300, RUN_EXP: 0.5, MIN_S: 20, MAX_S: 80, DPS: 1 };
    return { size: WB.TEAM ?? 6, cfg: WB };
  }
  function pickWorldBossTeam(save, wb) {
    const data = state.data;
    if (!data || !save) return { picks: [], estDmg: 0, dur: 0, totalH: 0 };
    const cfg = data.cfg || {};
    const WB = wb?.cfg || cfg.WORLDBOSS || { TEAM: 6, RUN_S: 60, REF: 1300, RUN_EXP: 0.5, MIN_S: 20, MAX_S: 80, DPS: 1 };
    const away = awayUids(save);
    // 优先结合实时 DOM 中的 .evt-lock（避免跨日 wb.used 尚未刷新造成误锁或漏锁）
    const domCells = document.querySelector('#evt-pick.open') ? $$('#evt-pc .pc-cell[data-uid]') : [];
    const lockedSet = new Set();
    if (domCells.length && worldBossContext()) {
      for (const el of domCells) if (el.classList.contains('evt-lock')) lockedSet.add(String(el.dataset.uid));
    } else {
      for (const [u, v] of Object.entries(save.wb?.used || {})) if (v) lockedSet.add(String(u));
    }
    const eng = state.engine;
    const shBonus = cfg.SHINY_STAT_BONUS ?? 0.1;
    const rStat = cfg.RANK_STAT ?? cfg.UNDERGROUND?.RANK_STAT ?? 1.15;
    const scored = [];
    withPinnedSave(save, () => {
      for (const m of save.mons || []) {
        if (!m || away.has(m.uid) || lockedSet.has(String(m.uid))) continue;
        const sp = data.species[m.id];
        if (!sp?.stats) continue;
        let h;
        if (eng?.statsOf) {
          const st = eng.statsOf({ id: m.id, level: m.level || 1, shiny: !!m.shiny, rank: m.rank || 0, taste: m.taste, owned: true, types: sp.types });
          h = Math.max(st.atk || 0, st.spa || 0);
        } else {
          const mult = (m.shiny ? 1 + shBonus : 1) * Math.pow(rStat, m.rank || 0);
          const calc = b => Math.floor((Math.floor(2 * b * (m.level || 1) / 100) + 5) * mult);
          h = Math.max(calc(sp.stats.atk || 0), calc(sp.stats.spa || 0));
        }
        scored.push({ mon: m, species: sp, h, name: displayName(m.id) });
      }
    });
    scored.sort((a, b) => b.h - a.h || (b.mon.rank || 0) - (a.mon.rank || 0) || (b.mon.level || 0) - (a.mon.level || 0));
    const maxPicks = wb?.size ?? WB.TEAM ?? 6;
    const legOpts = { species: false, maxLegends: Infinity, maxMegas: 1 };
    const picks = [];
    for (const item of scored) {
      if (picks.length >= maxPicks) break;
      if (!isTeamLegal(picks.concat([item]), data, legOpts)) continue;
      picks.push(item);
    }
    const totalH = picks.reduce((s, x) => s + x.h, 0);
    const dur = totalH ? Math.min(WB.MAX_S ?? 80, Math.max(WB.MIN_S ?? 20, (WB.RUN_S ?? 60) * Math.pow(totalH / (WB.REF ?? 1300), WB.RUN_EXP ?? 0.5))) : 0;
    const estDmg = Math.round(totalH * (WB.DPS ?? 1) * dur);
    return { picks, estDmg, dur, totalH };
  }
  function mountWorldBossBox(wb) {
    const pick = document.querySelector('#evt-pick');
    if (!pick) return;
    const save = readSave();
    const res = pickWorldBossTeam(save, wb);
    const usedCnt = Object.keys(save?.wb?.used || {}).length;
    const names = res.picks.map(x => `${x.name}${x.mon.shiny ? '✨' : ''}${x.mon.rank ? 'R' + x.mon.rank : ''}`).join(' / ');
    const html = `<div style="font-size:12px">👑 <b>世界首领攻击配队</b>（纯按 <code>max(物攻,特攻)×闪光×等阶</code> 算伤，已避开今日已出战 ${usedCnt} 只）：<br>`
      + (res.picks.length ? `推荐 6 人：<b>${esc(names)}</b> · 预计单轮输出约 <b>${res.estDmg.toLocaleString()}</b>（${Math.round(res.dur)} 秒）` : '暂无可用宝可梦') + '</div>';
    mountBlock(pick, 'wb-box', JSON.stringify([usedCnt, res.estDmg, names]), html, () => {}, { after: '#evt-pick-head' });
  }
  async function runWorldBossOptimizer(wb) {
    if (state.busy) return;
    startRun();
    try {
      const res = pickWorldBossTeam(readSave(), wb);
      if (res.picks.length) await applyToEventPicker(res.picks);
      mountWorldBossBox(wb);
    } catch (e) { logError('wb: opt', e); }
    finally { endRun(); }
  }
  async function injectPickerUi() {
    const head = pickHead();
    if (!head) return;
    if (!state.engine) {
      const curUrl = bundleUrl();
      if (state.loadFailUrl && state.loadFailUrl === curUrl && Date.now() - (state.loadFailAt || 0) < 60000) return;
      try { await ensureData(); } catch { return; }
      if (!state.engine) return;
    }
    if (!head.isConnected) return;
    const rc = raidContext();
    if (rc) {
      state.raidBoss = raidBoss(rc);
      mountRaidBox(rc);
      mountHeaderButton('raid', '⚡ 最快通关', '用 DPS 最高的选择填满我的槽位和队友',
        () => runRaidClear(rc), state.raidBusy);
      mountHeaderButton('pickodds', '📊 选中阵容测算',
        `不搜索、不改队伍、不替你选队友：把选择器此刻选中的这几只（含已经填进槽位的队友）模拟 ${PICK_RUNS} 场，估一个拿下率。`
        + '首领血量按满员大厅算，所以队友空着时这个数会偏低。',
        () => runRaidPickOdds(rc), state.raidBusy, head, '[data-pcopt="hdr-raid"]');
      annotateRaidSuggestions();
      markRecommended(); markScores();
      return;
    }
    const ctx = pickerContext();
    if (ctx) {
      mountLegendBox(ctx);
      if (ctx.tier > 0) mountEliteOptButton(ctx);
      mountHeaderButton('legend', '✨ 优化+', '模拟战斗（克制、爆发、异常状态）并优化队伍',
        () => runLegendOptimizer(), state.busy);
      mountHeaderButton('pickodds', '📊 选中阵容测算',
        `不搜索、不改队伍：把选择器此刻选中的这几只按各自当前等级模拟 ${PICK_RUNS} 场，估一个胜率。`
        + '「优化+」算的是它自己推荐的那支队伍，这里算的是你自己挑的这一支。'
        + (ctx.mraid ? '这一场的首领个体是开战时才掷的，所以普通与闪光各给一个胜率。' : ''),
        () => runLegendPickOdds(ctx), state.busy, head, '[data-pcopt="hdr-legend"]');
      markRecommended(); markScores();
      return;
    }
    const ug = undergroundContext();
    if (ug) {
      mountUndergroundBox(ug);
      mountHeaderButton('underground', '⛏ 优化+', '对抗该主题守卫（属性 ×2）的最佳 3 只队伍',
        () => runUndergroundOptimizer(), state.busy);
      markRecommended(); markScores();
      return;
    }
    const el = eliteLeagueContext();
    if (el) {
      mountEliteLeagueBox(el);
      mountHeaderButton('eliteleague', '✨ 优化+', '按精英联盟规则（1 神兽 / 1 Mega / 互斥 / 无回血 5 连战）优化队伍',
        () => runEliteLeagueOptimizer(el), state.busy);
      mountHeaderButton('pickodds', '📊 选中阵容测算',
        `不搜索、不改队伍：把选择器此刻选中的这几只按各自当前等级对精英联盟 5 连战模拟 ${PICK_RUNS} 场，估一个通关率。`,
        () => runEliteLeaguePickOdds(el), state.busy, head, '[data-pcopt="hdr-eliteleague"]');
      markRecommended(); markScores();
      return;
    }
    const cf = candyFactoryContext();
    if (cf) {
      mountCandyFactoryBox(cf);
      mountHeaderButton('candyfactory', '🍬 优化+', '按糖果工厂当日属性高压 6v6 车轮战（每5层回血、60层升阶、不限神兽）优化最优 6 人队并排序站位',
        () => runCandyFactoryOptimizer(cf), state.busy);
      markRecommended(); markScores();
      return;
    }
    const bb = blocBossContext();
    if (bb) {
      mountBlocBossBox(bb);
      mountHeaderButton('blocboss', '🧊 优化+', '按能量方块Boss 150秒持续输出（普通+3倍大招+存活）优化最强 10 人队',
        () => runBlocBossOptimizer(bb), state.busy);
      markRecommended(); markScores();
      return;
    }
    const wb = worldBossContext();
    if (wb) {
      mountWorldBossBox(wb);
      mountHeaderButton('worldboss', '👑 优化+', '按世界首领精确伤害公式（自动避开今日已出战）一键填入最高伤害 6 人队',
        () => runWorldBossOptimizer(wb), state.busy);
      markRecommended(); markScores();
      return;
    }
    state.raidBoss = null;
    markRecommended(); markScores();
  }
  const state = {
    data: null, chart: null, chartSource: '', engine: null, learnAll: null,
    events: null, team: null,
    preset: 'offense', errors: [], busy: false, eligible: 0,
    apiCache: {}, info: {}, legends: null, legBoss: null, legTier: 0, legTeam: null, waiting: null,
    evtOdds: null, loading: null,
    league: false, leagueInfo: null, legOdds: null,
    segments: null, switching: false, selfClick: false, manual: null,
    hunt: null, huntSel: null, loop: null, loopSel: null,
    lastMonUid: null, candy: null, candyClick: null, candyGate: null, candyMode: 'waste',
    farmGen: 0, farmBusy: false, farmStatus: '', dashTab: 'farm', gemSel: null, gemSelKind: '',
    scores: null, scoreSort: false, raidTeam: null, raidBusy: false, mvd: null, tplMsg: '', gemAll: false,
    mraidBoard: null, gemIdx: null, gemSig: '', gemNote: '', gemJump: '', pickOdds: null,
    legMraid: null, legZoneKey: '', gemTue: null,
    retryNote: '',
    fixStrictRules: (() => { try { const v = localStorage.getItem('pcopt-fix-strict'); return v == null ? true : v === '1'; } catch { return true; } })(),
    fixOnlyHighLv: (() => { try { const v = localStorage.getItem('pcopt-fix-highlv'); return v == null ? true : v === '1'; } catch { return true; } })(),
    fixMinLv: 90,
    elRegion: null, elTier: null, elTeam: null, elTeamKey: '', elSim: null, elPickSim: null,
    cfTeam: null, cfKey: '', cfSim: null,
    bbTeam: null, bbKey: '', bbInfo: null,
    legOnlyMaxLv: (() => { try { const v = localStorage.getItem('pcopt-leg-maxlv'); return v == null ? true : v === '1'; } catch { return true; } })(),
    tbAutoDismiss: (() => { try { const v = localStorage.getItem('pcopt-auto-dismiss'); return v == null ? true : v === '1'; } catch { return true; } })(),
    tbOnlyNow: true,
    tbNote: '',
    tbLegQueue: (() => { try { const v = JSON.parse(localStorage.getItem('pcopt-leg-queue') || '[]'); return Array.isArray(v) ? v.map(Number).filter(Boolean) : []; } catch { return []; } })(),
    tbLegRunning: (() => { try { return localStorage.getItem('pcopt-leg-running') === '1'; } catch { return false; } })(),
    tbLegLastOpt: null,
    tbLegOptCache: {},
    tbLegEnteredId: null,
    tbLegBusy: false,
    tbLegSkipUntil: {},
    tbLegOutSince: 0,
    tbLastRazzTipAt: 0,
    tbDexCache: null,
    tbRoamAuto: (() => { try { return localStorage.getItem('pcopt-roam-auto') === '1'; } catch { return false; } })(),
    tbRoamFilter: (() => { try { const v = JSON.parse(localStorage.getItem('pcopt-roam-filter') || '[]'); return Array.isArray(v) ? v.map(Number).filter(Boolean) : []; } catch { return []; } })(),
    tbRoamLastTryAt: 0,
    tbRoamStatus: '',
    // 挂机稳定引擎（融合旧助手：自动回冒险/看门狗/进洞自动补满队/零打扰地下巡检/零打扰伙伴切换/操作日志）
    busySince: 0,
    tbLock: '',
    tbLockSince: 0,
    tbLastUserAt: Date.now(),
    tbAutoReturnAdv: (() => { try { const v = localStorage.getItem('pcopt-auto-ret-adv'); return v == null ? true : v === '1'; } catch { return true; } })(),
    tbIdleReturnSec: (() => { try { const n = +localStorage.getItem('pcopt-idle-ret-sec'); return [30, 60, 120, 180].includes(n) ? n : 60; } catch { return 60; } })(),
    tbLegAutoOpt: (() => { try { const v = localStorage.getItem('pcopt-leg-auto-opt'); return v == null ? true : v === '1'; } catch { return true; } })(),
    tbLegBeep: (() => { try { return localStorage.getItem('pcopt-leg-beep') === '1'; } catch { return false; } })(),
    tbAutoUnder: (() => { try { return localStorage.getItem('pcopt-auto-under') === '1'; } catch { return false; } })(),
    tbLastUnderAt: 0,
    tbAutoBuddy: (() => { try { return localStorage.getItem('pcopt-auto-buddy') === '1'; } catch { return false; } })(),
    tbBuddyMode: (() => { try { const v = localStorage.getItem('pcopt-buddy-mode'); return ['smart', 'max', 'lowest'].includes(v) ? v : 'smart'; } catch { return 'smart'; } })(),
    tbLastBuddyAt: 0,
    tbAutoUnderOpt: (() => { try { const v = localStorage.getItem('pcopt-auto-under-opt'); return v == null ? true : v === '1'; } catch { return true; } })(),
    tbGemWish: (() => { try { const v = JSON.parse(localStorage.getItem('pcopt-gem-wish') || '["dragon:3","ice:3"]'); return Array.isArray(v) ? v.map(String).filter(Boolean) : ['dragon:3', 'ice:3']; } catch { return ['dragon:3', 'ice:3']; } })(),
    tbShopNotifiedAt: '',
    tbBerryMinStock: (() => { try { const n = +localStorage.getItem('pcopt-berry-min'); return [10, 20, 50].includes(n) ? n : 20; } catch { return 20; } })(),
    tbEliteMines: null,
    tbEliteMinesBusy: false,
    tbEliteMinesProg: '',
    tbEliteMinesFilter: '5',
    optGoal: (() => { try { const v = localStorage.getItem('pcopt-opt-goal'); return (v === 'win' || v === 'speed') ? v : 'smart'; } catch { return 'smart'; } })(),
    tbAutoBerryRazz: (() => { try { return localStorage.getItem('pcopt-berry-razz') === '1'; } catch { return false; } })(),
    tbAutoBerryPinap: (() => { try { return localStorage.getItem('pcopt-berry-pinap') === '1'; } catch { return false; } })(),
    tbAutoBerryLansat: (() => { try { return localStorage.getItem('pcopt-berry-lansat') === '1'; } catch { return false; } })(),
    tbAutoBerryStarf: (() => { try { return localStorage.getItem('pcopt-berry-starf') === '1'; } catch { return false; } })(),
    tbAutoBerryRowap: (() => { try { const v = localStorage.getItem('pcopt-berry-rowap'); return v == null ? true : v === '1'; } catch { return true; } })(),
    tbAutoBerryPomeg: (() => { try { const v = localStorage.getItem('pcopt-berry-pomeg'); return v == null ? true : v === '1'; } catch { return true; } })(),
    tbLastBerryAt: {},
    tbAutoHatch: (() => { try { return localStorage.getItem('pcopt-auto-hatch') === '1'; } catch { return false; } })(),
    tbLastHatchAt: 0,
    tbEliteQueue: (() => { try { const v = JSON.parse(localStorage.getItem('pcopt-elite-queue') || '[]'); return Array.isArray(v) ? v.map(String).filter(Boolean) : []; } catch { return []; } })(),
    tbEliteRunning: false,
    tbEliteBusy: false,
    tbEliteActive: null,
    tbEliteOutSince: 0,
    tbEliteSkipUntil: {},
    tbTrainQueue: (() => { try { const v = JSON.parse(localStorage.getItem('pcopt-train-queue') || '[]'); return Array.isArray(v) ? v.map(String).filter(Boolean) : []; } catch { return []; } })(),
    tbAutoTrainSwap: (() => { try { return localStorage.getItem('pcopt-auto-train-swap') === '1'; } catch { return false; } })(),
    tbLastTrainSwapAt: 0,
    tbOrigTitle: typeof document !== 'undefined' ? (document.title || "Poke'Catch") : "Poke'Catch",
    tbWhatIf: null,
    tbBanPresets: (() => { try { const v = JSON.parse(localStorage.getItem('pcopt-ban-presets') || '{}'); return v && typeof v === 'object' ? v : {}; } catch { return {}; } })(),
    // 超级石全自动巡逻（天气超级团战自动开刷 + 野生/定点多目标自动接力）
    tbMegaStopMode: (() => { try { const v = localStorage.getItem('pcopt-mega-stop'); return v === 'both' ? 'both' : 'plain'; } catch { return 'plain'; } })(),
    tbMegaRaidAuto: (() => { try { return localStorage.getItem('pcopt-mraid-auto') === '1'; } catch { return false; } })(),
    tbMegaRaidFilter: (() => { try { const v = JSON.parse(localStorage.getItem('pcopt-mraid-filter') || '[]'); return Array.isArray(v) ? v.map(String).filter(Boolean) : []; } catch { return []; } })(),
    tbMegaRaidBusy: false,
    tbMegaRaidBackCh: null,
    tbMegaRaidSkipUntil: {},
    tbMegaStoneQueue: (() => { try { const v = JSON.parse(localStorage.getItem('pcopt-mstone-queue') || '[]'); return Array.isArray(v) ? v.map(String).filter(Boolean) : []; } catch { return []; } })(),
    tbMegaStoneRunning: false,
    tbMegaStoneCur: '',
    // 每日全自动一条龙日程队列（能量方块Boss 2/2 → 糖果工厂 2/2 → 已确认抽签的每日团体战，每项进场均主动优化配队）
    tbDailyAuto: (() => { try { return localStorage.getItem('pcopt-daily-auto') === '1'; } catch { return false; } })(),
    tbDailyBloc: (() => { try { const v = localStorage.getItem('pcopt-daily-bloc'); return v == null ? true : v === '1'; } catch { return true; } })(),
    tbDailyCandy: (() => { try { const v = localStorage.getItem('pcopt-daily-candy'); return v == null ? true : v === '1'; } catch { return true; } })(),
    tbDailyRaid: (() => { try { const v = localStorage.getItem('pcopt-daily-raid'); return v == null ? true : v === '1'; } catch { return true; } })(),
    tbDailyBusy: false,
    tbDailyActive: null,
    tbDailyBackCh: null,
    tbDailySkipUntil: {},
    // 🎛️ 统一优先级总控调度器（所有挂机项目自由排序与独立启用，高优就绪自动抢占，低优/兜底无缝接力）
    tbSchedRunning: (() => { try { return localStorage.getItem('pcopt-sched-on') === '1'; } catch { return false; } })(),
    tbSchedPreempt: (() => { try { const v = localStorage.getItem('pcopt-sched-preempt'); return v == null ? true : v === '1'; } catch { return true; } })(),
    tbSchedHomeCh: (() => { try { const v = localStorage.getItem('pcopt-sched-home'); return v == null ? 9 : +v; } catch { return 9; } })(),
    tbSchedItems: (() => {
      const def = [
        { id: 'mraid', on: true },
        { id: 'daily', on: true },
        { id: 'roam', on: true },
        { id: 'elite', on: false },
        { id: 'legend', on: true },
        { id: 'mstone', on: true },
        { id: 'home', on: true }
      ];
      try {
        const raw = JSON.parse(localStorage.getItem('pcopt-sched-items') || 'null');
        if (!Array.isArray(raw) || !raw.length) return def;
        const validIds = new Set(def.map(x => x.id));
        const seen = new Set();
        const out = [];
        for (const it of raw) {
          if (it && validIds.has(it.id) && !seen.has(it.id)) {
            seen.add(it.id);
            out.push({ id: it.id, on: !!it.on });
          }
        }
        for (const d of def) if (!seen.has(d.id)) out.push({ ...d });
        return out;
      } catch { return def; }
    })(),
    tbSchedCur: '',
    tbSchedSwitchedAt: 0,
    tbRedGyaraAuto: (() => { try { return localStorage.getItem('pcopt-red-gyara') === '1'; } catch { return false; } })(),
    tbRedGyaraSeenUncaught: false,
    tbRedGyaraBusy: false,
    tbMegaFilter: 'all',
    tbMegaShowDone: false,
    tbMegaSearch: '',
    tbMegaExpand: '',
    tbUpdInfo: (() => { try { const v = JSON.parse(localStorage.getItem('pcopt-upd-cache') || 'null'); return v && v.info ? v.info : null; } catch { return null; } })(),
    tbUpdBusy: false,
    tbUpdStatus: '',
    tbUpdDismiss: (() => { try { return localStorage.getItem('pcopt-upd-dismiss') || ''; } catch { return ''; } })(),
    tbTab: (() => { try { const v = localStorage.getItem('pcopt-tb-tab'); return ['sched', 'daily', 'elite', 'farm', 'mega', 'dex'].includes(v) ? v : 'sched'; } catch { return 'sched'; } })(),
    tbFarmFoldItems: (() => { try { return localStorage.getItem('pcopt-farm-fold-items') === '1'; } catch { return false; } })(),
    tbFarmFoldPoke: (() => { try { const v = localStorage.getItem('pcopt-farm-fold-poke'); return v == null ? true : v === '1'; } catch { return true; } })(),
    // 🛡️ 温和拟人节流 + 自动作息暂停（降频、自然随机停顿、定时休眠，不碰任何游戏检测逻辑）
    tbSafeHuman: (() => { try { const v = localStorage.getItem('pcopt-safe-human'); return v == null ? true : v === '1'; } catch { return true; } })(),
    tbSafeMaxHr: (() => { try { const n = +localStorage.getItem('pcopt-safe-maxhr'); return [45, 60, 80, 120].includes(n) ? n : 60; } catch { return 60; } })(),
    tbSafeRestOn: (() => { try { const v = localStorage.getItem('pcopt-safe-rest-on'); return v == null ? true : v === '1'; } catch { return true; } })(),
    tbSafeWorkMin: (() => { try { const n = +localStorage.getItem('pcopt-safe-workmin'); return [60, 120, 150, 180, 240].includes(n) ? n : 150; } catch { return 150; } })(),
    tbSafeBreakMin: (() => { try { const n = +localStorage.getItem('pcopt-safe-breakmin'); return [15, 25, 35, 45].includes(n) ? n : 25; } catch { return 25; } })(),
    tbSafeWorkMs: 0,
    tbSafeWorkLimitMs: 0,
    tbSafeBreakUntil: 0,
    tbSafeLastTick: 0,
    tbSafeBgJitterMs: 0,
    tbLogs: []
  };
  const startRun = () => { state.busy = true; state.busySince = Date.now(); state.errors = []; refreshUi(); };
  function requireSave() {
    const save = readSave();
    if (!save) { state.errors = ['未找到存档']; state.busy = false; refreshUi(); }
    return save;
  }
  const ZH_SPECIES = {"1":"妙蛙种子","2":"妙蛙草","3":"妙蛙花","4":"小火龙","5":"火恐龙","6":"喷火龙","7":"杰尼龟","8":"卡咪龟","9":"水箭龟","10":"绿毛虫","11":"铁甲蛹","12":"巴大蝶","13":"独角虫","14":"铁壳蛹","15":"大针蜂","16":"波波","17":"比比鸟","18":"大比鸟","19":"小拉达","20":"拉达","21":"烈雀","22":"大嘴雀","23":"阿柏蛇","24":"阿柏怪","25":"皮卡丘","26":"雷丘","27":"穿山鼠","28":"穿山王","29":"尼多兰","30":"尼多娜","31":"尼多后","32":"尼多朗","33":"尼多力诺","34":"尼多王","35":"皮皮","36":"皮可西","37":"六尾","38":"九尾","39":"胖丁","40":"胖可丁","41":"超音蝠","42":"大嘴蝠","43":"走路草","44":"臭臭花","45":"霸王花","46":"派拉斯","47":"派拉斯特","48":"毛球","49":"摩鲁蛾","50":"地鼠","51":"三地鼠","52":"喵喵","53":"猫老大","54":"可达鸭","55":"哥达鸭","56":"猴怪","57":"火暴猴","58":"卡蒂狗","59":"风速狗","60":"蚊香蝌蚪","61":"蚊香君","62":"蚊香泳士","63":"凯西","64":"勇基拉","65":"胡地","66":"腕力","67":"豪力","68":"怪力","69":"喇叭芽","70":"口呆花","71":"大食花","72":"玛瑙水母","73":"毒刺水母","74":"小拳石","75":"隆隆石","76":"隆隆岩","77":"小火马","78":"烈焰马","79":"呆呆兽","80":"呆壳兽","81":"小磁怪","82":"三合一磁怪","83":"大葱鸭","84":"嘟嘟","85":"嘟嘟利","86":"小海狮","87":"白海狮","88":"臭泥","89":"臭臭泥","90":"大舌贝","91":"刺甲贝","92":"鬼斯","93":"鬼斯通","94":"耿鬼","95":"大岩蛇","96":"催眠貘","97":"引梦貘人","98":"大钳蟹","99":"巨钳蟹","100":"霹雳电球","101":"顽皮雷弹","102":"蛋蛋","103":"椰蛋树","104":"卡拉卡拉","105":"嘎啦嘎啦","106":"飞腿郎","107":"快拳郎","108":"大舌头","109":"瓦斯弹","110":"双弹瓦斯","111":"独角犀牛","112":"钻角犀兽","113":"吉利蛋","114":"蔓藤怪","115":"袋兽","116":"墨海马","117":"海刺龙","118":"角金鱼","119":"金鱼王","120":"海星星","121":"宝石海星","122":"魔墙人偶","123":"飞天螳螂","124":"迷唇姐","125":"电击兽","126":"鸭嘴火兽","127":"凯罗斯","128":"肯泰罗","129":"鲤鱼王","130":"暴鲤龙","131":"拉普拉斯","132":"百变怪","133":"伊布","134":"水伊布","135":"雷伊布","136":"火伊布","137":"多边兽","138":"菊石兽","139":"多刺菊石兽","140":"化石盔","141":"镰刀盔","142":"化石翼龙","143":"卡比兽","144":"急冻鸟","145":"闪电鸟","146":"火焰鸟","147":"迷你龙","148":"哈克龙","149":"快龙","150":"超梦","151":"梦幻","152":"菊草叶","153":"月桂叶","154":"大竺葵","155":"火球鼠","156":"火岩鼠","157":"火暴兽","158":"小锯鳄","159":"蓝鳄","160":"大力鳄","161":"尾立","162":"大尾立","163":"咕咕","164":"猫头夜鹰","165":"芭瓢虫","166":"安瓢虫","167":"圆丝蛛","168":"阿利多斯","169":"叉字蝠","170":"灯笼鱼","171":"电灯怪","172":"皮丘","173":"皮宝宝","174":"宝宝丁","175":"波克比","176":"波克基古","177":"天然雀","178":"天然鸟","179":"咩利羊","180":"茸茸羊","181":"电龙","182":"美丽花","183":"玛力露","184":"玛力露丽","185":"树才怪","186":"蚊香蛙皇","187":"毽子草","188":"毽子花","189":"毽子棉","190":"长尾怪手","191":"向日种子","192":"向日花怪","193":"蜻蜻蜓","194":"乌波","195":"沼王","196":"太阳伊布","197":"月亮伊布","198":"黑暗鸦","199":"呆呆王","200":"梦妖","201":"未知图腾","202":"果然翁","203":"麒麟奇","204":"榛果球","205":"佛烈托斯","206":"土龙弟弟","207":"天蝎","208":"大钢蛇","209":"布鲁","210":"布鲁皇","211":"千针鱼","212":"巨钳螳螂","213":"壶壶","214":"赫拉克罗斯","215":"狃拉","216":"熊宝宝","217":"圈圈熊","218":"熔岩虫","219":"熔岩蜗牛","220":"小山猪","221":"长毛猪","222":"太阳珊瑚","223":"铁炮鱼","224":"章鱼桶","225":"信使鸟","226":"巨翅飞鱼","227":"盔甲鸟","228":"戴鲁比","229":"黑鲁加","230":"刺龙王","231":"小小象","232":"顿甲","233":"多边兽２型","234":"惊角鹿","235":"图图犬","236":"无畏小子","237":"战舞郎","238":"迷唇娃","239":"电击怪","240":"鸭嘴宝宝","241":"大奶罐","242":"幸福蛋","243":"雷公","244":"炎帝","245":"水君","246":"幼基拉斯","247":"沙基拉斯","248":"班基拉斯","249":"洛奇亚","250":"凤王","251":"时拉比","252":"木守宫","253":"森林蜥蜴","254":"蜥蜴王","255":"火稚鸡","256":"力壮鸡","257":"火焰鸡","258":"水跃鱼","259":"沼跃鱼","260":"巨沼怪","261":"土狼犬","262":"大狼犬","263":"蛇纹熊","264":"直冲熊","265":"刺尾虫","266":"甲壳茧","267":"狩猎凤蝶","268":"盾甲茧","269":"毒粉蛾","270":"莲叶童子","271":"莲帽小童","272":"乐天河童","273":"橡实果","274":"长鼻叶","275":"狡猾天狗","276":"傲骨燕","277":"大王燕","278":"长翅鸥","279":"大嘴鸥","280":"拉鲁拉丝","281":"奇鲁莉安","282":"沙奈朵","283":"溜溜糖球","284":"雨翅蛾","285":"蘑蘑菇","286":"斗笠菇","287":"懒人獭","288":"过动猿","289":"请假王","290":"土居忍士","291":"铁面忍者","292":"脱壳忍者","293":"咕妞妞","294":"吼爆弹","295":"爆音怪","296":"幕下力士","297":"铁掌力士","298":"露力丽","299":"朝北鼻","300":"向尾喵","301":"优雅猫","302":"勾魂眼","303":"大嘴娃","304":"可可多拉","305":"可多拉","306":"波士可多拉","307":"玛沙那","308":"恰雷姆","309":"落雷兽","310":"雷电兽","311":"正电拍拍","312":"负电拍拍","313":"电萤虫","314":"甜甜萤","315":"毒蔷薇","316":"溶食兽","317":"吞食兽","318":"利牙鱼","319":"巨牙鲨","320":"吼吼鲸","321":"吼鲸王","322":"呆火驼","323":"喷火驼","324":"煤炭龟","325":"跳跳猪","326":"噗噗猪","327":"晃晃斑","328":"大颚蚁","329":"超音波幼虫","330":"沙漠蜻蜓","331":"刺球仙人掌","332":"梦歌仙人掌","333":"青绵鸟","334":"七夕青鸟","335":"猫鼬斩","336":"饭匙蛇","337":"月石","338":"太阳岩","339":"泥泥鳅","340":"鲶鱼王","341":"龙虾小兵","342":"铁螯龙虾","343":"天秤偶","344":"念力土偶","345":"触手百合","346":"摇篮百合","347":"太古羽虫","348":"太古盔甲","349":"丑丑鱼","350":"美纳斯","351":"飘浮泡泡","352":"变隐龙","353":"怨影娃娃","354":"诅咒娃娃","355":"夜巡灵","356":"彷徨夜灵","357":"热带龙","358":"风铃铃","359":"阿勃梭鲁","360":"小果然","361":"雪童子","362":"冰鬼护","363":"海豹球","364":"海魔狮","365":"帝牙海狮","366":"珍珠贝","367":"猎斑鱼","368":"樱花鱼","369":"古空棘鱼","370":"爱心鱼","371":"宝贝龙","372":"甲壳龙","373":"暴飞龙","374":"铁哑铃","375":"金属怪","376":"巨金怪","377":"雷吉洛克","378":"雷吉艾斯","379":"雷吉斯奇鲁","380":"拉帝亚斯","381":"拉帝欧斯","382":"盖欧卡","383":"固拉多","384":"烈空坐","385":"基拉祈","386":"代欧奇希斯","387":"草苗龟","388":"树林龟","389":"土台龟","390":"小火焰猴","391":"猛火猴","392":"烈焰猴","393":"波加曼","394":"波皇子","395":"帝王拿波","396":"姆克儿","397":"姆克鸟","398":"姆克鹰","399":"大牙狸","400":"大尾狸","401":"圆法师","402":"音箱蟀","403":"小猫怪","404":"勒克猫","405":"伦琴猫","406":"含羞苞","407":"罗丝雷朵","408":"头盖龙","409":"战槌龙","410":"盾甲龙","411":"护城龙","412":"结草儿","413":"结草贵妇","414":"绅士蛾","415":"三蜜蜂","416":"蜂女王","417":"帕奇利兹","418":"泳圈鼬","419":"浮潜鼬","420":"樱花宝","421":"樱花儿","422":"无壳海兔","423":"海兔兽","424":"双尾怪手","425":"飘飘球","426":"随风球","427":"卷卷耳","428":"长耳兔","429":"梦妖魔","430":"乌鸦头头","431":"魅力喵","432":"东施喵","433":"铃铛响","434":"臭鼬噗","435":"坦克臭鼬","436":"铜镜怪","437":"青铜钟","438":"盆才怪","439":"魔尼尼","440":"小福蛋","441":"聒噪鸟","442":"花岩怪","443":"圆陆鲨","444":"尖牙陆鲨","445":"烈咬陆鲨","446":"小卡比兽","447":"利欧路","448":"路卡利欧","449":"沙河马","450":"河马兽","451":"钳尾蝎","452":"龙王蝎","453":"不良蛙","454":"毒骷蛙","455":"尖牙笼","456":"荧光鱼","457":"霓虹鱼","458":"小球飞鱼","459":"雪笠怪","460":"暴雪王","461":"玛狃拉","462":"自爆磁怪","463":"大舌舔","464":"超甲狂犀","465":"巨蔓藤","466":"电击魔兽","467":"鸭嘴炎兽","468":"波克基斯","469":"远古巨蜓","470":"叶伊布","471":"冰伊布","472":"天蝎王","473":"象牙猪","474":"多边兽乙型","475":"艾路雷朵","476":"大朝北鼻","477":"黑夜魔灵","478":"雪妖女","479":"洛托姆","480":"由克希","481":"艾姆利多","482":"亚克诺姆","483":"帝牙卢卡","484":"帕路奇亚","485":"席多蓝恩","486":"雷吉奇卡斯","487":"骑拉帝纳","488":"克雷色利亚","489":"霏欧纳","490":"玛纳霏","491":"达克莱伊","492":"谢米","493":"阿尔宙斯","494":"比克提尼","495":"藤藤蛇","496":"青藤蛇","497":"君主蛇","498":"暖暖猪","499":"炒炒猪","500":"炎武王","501":"水水獭","502":"双刃丸","503":"大剑鬼","504":"探探鼠","505":"步哨鼠","506":"小约克","507":"哈约克","508":"长毛狗","509":"扒手猫","510":"酷豹","511":"花椰猴","512":"花椰猿","513":"爆香猴","514":"爆香猿","515":"冷水猴","516":"冷水猿","517":"食梦梦","518":"梦梦蚀","519":"豆豆鸽","520":"咕咕鸽","521":"高傲雉鸡","522":"斑斑马","523":"雷电斑马","524":"石丸子","525":"地幔岩","526":"庞岩怪","527":"滚滚蝙蝠","528":"心蝙蝠","529":"螺钉地鼠","530":"龙头地鼠","531":"差不多娃娃","532":"搬运小匠","533":"铁骨土人","534":"修建老匠","535":"圆蝌蚪","536":"蓝蟾蜍","537":"蟾蜍王","538":"投摔鬼","539":"打击鬼","540":"虫宝包","541":"宝包茧","542":"保姆虫","543":"百足蜈蚣","544":"车轮球","545":"蜈蚣王","546":"木棉球","547":"风妖精","548":"百合根娃娃","549":"裙儿小姐","550":"野蛮鲈鱼","551":"黑眼鳄","552":"混混鳄","553":"流氓鳄","554":"火红不倒翁","555":"达摩狒狒","556":"沙铃仙人掌","557":"石居蟹","558":"岩殿居蟹","559":"滑滑小子","560":"头巾混混","561":"象征鸟","562":"哭哭面具","563":"迭失棺","564":"原盖海龟","565":"肋骨海龟","566":"始祖小鸟","567":"始祖大鸟","568":"破破袋","569":"灰尘山","570":"索罗亚","571":"索罗亚克","572":"泡沫栗鼠","573":"奇诺栗鼠","574":"哥德宝宝","575":"哥德小童","576":"哥德小姐","577":"单卵细胞球","578":"双卵细胞球","579":"人造细胞卵","580":"鸭宝宝","581":"舞天鹅","582":"迷你冰","583":"多多冰","584":"双倍多多冰","585":"四季鹿","586":"萌芽鹿","587":"电飞鼠","588":"盖盖虫","589":"骑士蜗牛","590":"哎呀球菇","591":"败露球菇","592":"轻飘飘","593":"胖嘟嘟","594":"保姆曼波","595":"电电虫","596":"电蜘蛛","597":"种子铁球","598":"坚果哑铃","599":"齿轮儿","600":"齿轮组","601":"齿轮怪","602":"麻麻小鱼","603":"麻麻鳗","604":"麻麻鳗鱼王","605":"小灰怪","606":"大宇怪","607":"烛光灵","608":"灯火幽灵","609":"水晶灯火灵","610":"牙牙","611":"斧牙龙","612":"双斧战龙","613":"喷嚏熊","614":"冻原熊","615":"几何雪花","616":"小嘴蜗","617":"敏捷虫","618":"泥巴鱼","619":"功夫鼬","620":"师父鼬","621":"赤面龙","622":"泥偶小人","623":"泥偶巨人","624":"驹刀小兵","625":"劈斩司令","626":"爆炸头水牛","627":"毛头小鹰","628":"勇士雄鹰","629":"秃鹰丫头","630":"秃鹰娜","631":"熔蚁兽","632":"铁蚁","633":"单首龙","634":"双首暴龙","635":"三首恶龙","636":"燃烧虫","637":"火神蛾","638":"勾帕路翁","639":"代拉基翁","640":"毕力吉翁","641":"龙卷云","642":"雷电云","643":"莱希拉姆","644":"捷克罗姆","645":"土地云","646":"酋雷姆","647":"凯路迪欧","648":"美洛耶塔","649":"盖诺赛克特","650":"哈力栗","651":"胖胖哈力","652":"布里卡隆","653":"火狐狸","654":"长尾火狐","655":"妖火红狐","656":"呱呱泡蛙","657":"呱头蛙","658":"甲贺忍蛙","659":"掘掘兔","660":"掘地兔","661":"小箭雀","662":"火箭雀","663":"烈箭鹰","664":"粉蝶虫","665":"粉蝶蛹","666":"彩粉蝶","667":"小狮狮","668":"火炎狮","669":"花蓓蓓","670":"花叶蒂","671":"花洁夫人","672":"坐骑小羊","673":"坐骑山羊","674":"顽皮熊猫","675":"霸道熊猫","676":"多丽米亚","677":"妙喵","678":"超能妙喵","679":"独剑鞘","680":"双剑鞘","681":"坚盾剑怪","682":"粉香香","683":"芳香精","684":"绵绵泡芙","685":"胖甜妮","686":"好啦鱿","687":"乌贼王","688":"龟脚脚","689":"龟足巨铠","690":"垃垃藻","691":"毒藻龙","692":"铁臂枪虾","693":"钢炮臂虾","694":"伞电蜥","695":"光电伞蜥","696":"宝宝暴龙","697":"怪颚龙","698":"冰雪龙","699":"冰雪巨龙","700":"仙子伊布","701":"摔角鹰人","702":"咚咚鼠","703":"小碎钻","704":"黏黏宝","705":"黏美儿","706":"黏美龙","707":"钥圈儿","708":"小木灵","709":"朽木妖","710":"南瓜精","711":"南瓜怪人","712":"冰宝","713":"冰岩怪","714":"嗡蝠","715":"音波龙","716":"哲尔尼亚斯","717":"伊裴尔塔尔","718":"基格尔德","719":"蒂安希","720":"胡帕","721":"波尔凯尼恩"};
  const ZH_MOVES = {"pound":"拍击","karate-chop":"空手劈","double-slap":"连环巴掌","comet-punch":"连续拳","mega-punch":"百万吨重拳","pay-day":"聚宝功","fire-punch":"火焰拳","ice-punch":"冰冻拳","thunder-punch":"雷电拳","scratch":"抓","vice-grip":"夹住","guillotine":"极落钳","razor-wind":"旋风刀","swords-dance":"剑舞","cut":"居合劈","gust":"起风","wing-attack":"翅膀攻击","whirlwind":"吹飞","fly":"飞翔","bind":"绑紧","slam":"摔打","vine-whip":"藤鞭","stomp":"踩踏","double-kick":"二连踢","mega-kick":"百万吨重踢","jump-kick":"飞踢","sand-attack":"泼沙","headbutt":"头锤","horn-attack":"角撞","fury-attack":"乱击","horn-drill":"角钻","tackle":"撞击","body-slam":"泰山压顶","wrap":"紧束","take-down":"猛撞","thrash":"大闹一番","double-edge":"舍身冲撞","tail-whip":"摇尾巴","poison-sting":"毒针","twineedle":"双针","pin-missile":"飞弹针","leer":"瞪眼","bite":"咬住","growl":"叫声","roar":"吼叫","sing":"唱歌","supersonic":"超音波","sonic-boom":"音爆","disable":"定身法","acid":"溶解液","ember":"火花","flamethrower":"喷射火焰","mist":"白雾","water-gun":"水枪","hydro-pump":"水炮","surf":"冲浪","ice-beam":"冰冻光束","blizzard":"暴风雪","psybeam":"幻象光线","bubble-beam":"泡沫光线","aurora-beam":"极光束","hyper-beam":"破坏光线","peck":"啄","drill-peck":"啄钻","submission":"深渊翻滚","low-kick":"踢倒","counter":"双倍奉还","seismic-toss":"地球上投","strength":"怪力","absorb":"吸取","mega-drain":"超级吸取","leech-seed":"寄生种子","growth":"生长","razor-leaf":"飞叶快刀","solar-beam":"日光束","poison-powder":"毒粉","stun-spore":"麻痹粉","sleep-powder":"催眠粉","petal-dance":"花瓣舞","string-shot":"吐丝","dragon-rage":"龙之怒","fire-spin":"火焰旋涡","thunder-shock":"电击","thunderbolt":"十万伏特","thunder-wave":"电磁波","thunder":"打雷","rock-throw":"落石","earthquake":"地震","fissure":"地裂","dig":"挖洞","toxic":"剧毒","confusion":"念力","psychic":"精神强念","hypnosis":"催眠术","meditate":"瑜伽姿势","agility":"高速移动","quick-attack":"电光一闪","rage":"愤怒","teleport":"瞬间移动","night-shade":"黑夜魔影","mimic":"模仿","screech":"刺耳声","double-team":"影子分身","recover":"自我再生","harden":"变硬","minimize":"变小","smokescreen":"烟幕","confuse-ray":"奇异之光","withdraw":"缩入壳中","defense-curl":"变圆","barrier":"屏障","light-screen":"光墙","haze":"黑雾","reflect":"反射壁","focus-energy":"聚气","bide":"忍耐","metronome":"挥指","mirror-move":"鹦鹉学舌","self-destruct":"玉石俱碎","egg-bomb":"炸蛋","lick":"舌舔","smog":"浊雾","sludge":"污泥攻击","bone-club":"骨棒","fire-blast":"大字爆炎","waterfall":"攀瀑","clamp":"贝壳夹击","swift":"高速星星","skull-bash":"火箭头锤","spike-cannon":"尖刺加农炮","constrict":"缠绕","amnesia":"瞬间失忆","kinesis":"折弯汤匙","soft-boiled":"生蛋","high-jump-kick":"飞膝踢","glare":"大蛇瞪眼","dream-eater":"食梦","poison-gas":"毒瓦斯","barrage":"投球","leech-life":"汲取","lovely-kiss":"恶魔之吻","sky-attack":"神鸟猛击","transform":"变身","bubble":"泡沫","dizzy-punch":"迷昏拳","spore":"蘑菇孢子","flash":"闪光","psywave":"精神波","splash":"跃起","acid-armor":"溶化","crabhammer":"蟹钳锤","explosion":"大爆炸","fury-swipes":"乱抓","bonemerang":"骨头回力镖","rest":"睡觉","rock-slide":"岩崩","hyper-fang":"终结门牙","sharpen":"棱角化","conversion":"纹理","tri-attack":"三重攻击","super-fang":"愤怒门牙","slash":"劈开","substitute":"替身","struggle":"挣扎","sketch":"写生","triple-kick":"三连踢","thief":"小偷","spider-web":"蛛网","mind-reader":"心之眼","nightmare":"恶梦","flame-wheel":"火焰轮","snore":"打鼾","curse":"咒术","flail":"抓狂","conversion-2":"纹理２","aeroblast":"气旋攻击","cotton-spore":"棉孢子","reversal":"绝处逢生","spite":"怨恨","powder-snow":"细雪","protect":"守住","mach-punch":"音速拳","scary-face":"可怕面孔","feint-attack":"出奇一击","sweet-kiss":"天使之吻","belly-drum":"腹鼓","sludge-bomb":"污泥炸弹","mud-slap":"掷泥","octazooka":"章鱼桶炮","spikes":"撒菱","zap-cannon":"电磁炮","foresight":"识破","destiny-bond":"同命","perish-song":"终焉之歌","icy-wind":"冰冻之风","detect":"看穿","bone-rush":"骨棒乱打","lock-on":"锁定","outrage":"逆鳞","sandstorm":"沙暴","giga-drain":"终极吸取","endure":"挺住","charm":"撒娇","rollout":"滚动","false-swipe":"点到为止","swagger":"虚张声势","milk-drink":"喝牛奶","spark":"电光","fury-cutter":"连斩","steel-wing":"钢翼","mean-look":"黑色目光","attract":"迷人","sleep-talk":"梦话","heal-bell":"治愈铃声","return":"报恩","present":"礼物","frustration":"迁怒","safeguard":"神秘守护","pain-split":"分担痛楚","sacred-fire":"神圣之火","magnitude":"震级","dynamic-punch":"爆裂拳","megahorn":"超级角击","dragon-breath":"龙息","baton-pass":"接棒","encore":"再来一次","pursuit":"追打","rapid-spin":"高速旋转","sweet-scent":"甜甜香气","iron-tail":"铁尾","metal-claw":"金属爪","vital-throw":"借力摔","morning-sun":"晨光","synthesis":"光合作用","moonlight":"月光","hidden-power":"觉醒力量","cross-chop":"十字劈","twister":"龙卷风","rain-dance":"求雨","sunny-day":"大晴天","crunch":"咬碎","mirror-coat":"镜面反射","psych-up":"自我暗示","extreme-speed":"神速","ancient-power":"原始之力","shadow-ball":"暗影球","future-sight":"预知未来","rock-smash":"碎岩","whirlpool":"潮旋","beat-up":"围攻","fake-out":"击掌奇袭","uproar":"吵闹","stockpile":"蓄力","spit-up":"喷出","swallow":"吞下","heat-wave":"热风","hail":"冰雹","torment":"无理取闹","flatter":"吹捧","will-o-wisp":"磷火","memento":"临别礼物","facade":"硬撑","focus-punch":"真气拳","smelling-salts":"清醒","follow-me":"看我嘛","nature-power":"自然之力","charge":"充电","taunt":"挑衅","helping-hand":"帮助","trick":"戏法","role-play":"扮演","wish":"祈愿","assist":"借助","ingrain":"扎根","superpower":"蛮力","magic-coat":"魔法反射","recycle":"回收利用","revenge":"报复","brick-break":"劈瓦","yawn":"哈欠","knock-off":"拍落","endeavor":"蛮干","eruption":"喷火","skill-swap":"特性互换","imprison":"封印","refresh":"焕然一新","grudge":"怨念","snatch":"化为己用","secret-power":"秘密之力","dive":"潜水","arm-thrust":"猛推","camouflage":"保护色","tail-glow":"萤火","luster-purge":"洁净光芒","mist-ball":"薄雾球","feather-dance":"羽毛舞","teeter-dance":"摇晃舞","blaze-kick":"火焰踢","mud-sport":"玩泥巴","needle-arm":"尖刺臂","slack-off":"偷懒","hyper-voice":"巨声","poison-fang":"剧毒牙","crush-claw":"撕裂爪","meteor-mash":"彗星拳","astonish":"惊吓","weather-ball":"气象球","aromatherapy":"芳香治疗","fake-tears":"假哭","air-cutter":"空气利刃","overheat":"过热","odor-sleuth":"气味侦测","rock-tomb":"岩石封锁","silver-wind":"银色旋风","metal-sound":"金属音","grass-whistle":"草笛","tickle":"挠痒","cosmic-power":"宇宙力量","water-spout":"喷水","signal-beam":"信号光束","shadow-punch":"暗影拳","extrasensory":"神通力","sky-uppercut":"冲天拳","sand-tomb":"流沙深渊","sheer-cold":"绝对零度","muddy-water":"浊流","bullet-seed":"种子机关枪","aerial-ace":"燕返","icicle-spear":"冰锥","iron-defense":"铁壁","block":"挡路","howl":"长嚎","dragon-claw":"龙爪","bulk-up":"健美","bounce":"弹跳","mud-shot":"泥巴射击","poison-tail":"毒尾","covet":"渴望","magical-leaf":"魔法叶","water-sport":"玩水","calm-mind":"冥想","leaf-blade":"叶刃","dragon-dance":"龙之舞","rock-blast":"岩石爆击","shock-wave":"电击波","water-pulse":"水之波动","doom-desire":"破灭之愿","psycho-boost":"精神突进","roost":"羽栖","gravity":"重力","miracle-eye":"奇迹之眼","wake-up-slap":"唤醒巴掌","hammer-arm":"臂锤","gyro-ball":"陀螺球","healing-wish":"治愈之愿","brine":"盐水","natural-gift":"自然之恩","feint":"佯攻","pluck":"啄食","tailwind":"顺风","acupressure":"点穴","metal-burst":"金属爆炸","u-turn":"急速折返","close-combat":"近身战","payback":"以牙还牙","assurance":"恶意追击","embargo":"查封","fling":"投掷","psycho-shift":"精神转移","trump-card":"王牌","heal-block":"回复封锁","wring-out":"绞紧","power-trick":"力量戏法","gastro-acid":"胃液","lucky-chant":"幸运咒语","me-first":"抢先一步","copycat":"仿效","power-swap":"力量互换","guard-swap":"防守互换","punishment":"惩罚","last-resort":"珍藏","worry-seed":"烦恼种子","sucker-punch":"突袭","toxic-spikes":"毒菱","heart-swap":"心灵互换","aqua-ring":"水流环","magnet-rise":"电磁飘浮","flare-blitz":"闪焰冲锋","force-palm":"发劲","aura-sphere":"波导弹","rock-polish":"岩石打磨","poison-jab":"毒击","dark-pulse":"恶之波动","night-slash":"暗袭要害","aqua-tail":"水流尾","seed-bomb":"种子炸弹","air-slash":"空气之刃","x-scissor":"十字剪","bug-buzz":"虫鸣","dragon-pulse":"龙之波动","dragon-rush":"龙之俯冲","power-gem":"力量宝石","drain-punch":"吸取拳","vacuum-wave":"真空波","focus-blast":"真气弹","energy-ball":"能量球","brave-bird":"勇鸟猛攻","earth-power":"大地之力","switcheroo":"掉包","giga-impact":"终极冲击","nasty-plot":"诡计","bullet-punch":"子弹拳","avalanche":"雪崩","ice-shard":"冰砾","shadow-claw":"暗影爪","thunder-fang":"雷电牙","ice-fang":"冰冻牙","fire-fang":"火焰牙","shadow-sneak":"影子偷袭","mud-bomb":"泥巴炸弹","psycho-cut":"精神利刃","zen-headbutt":"意念头锤","mirror-shot":"镜光射击","flash-cannon":"加农光炮","rock-climb":"攀岩","defog":"清除浓雾","trick-room":"戏法空间","draco-meteor":"流星群","discharge":"放电","lava-plume":"喷烟","leaf-storm":"飞叶风暴","power-whip":"强力鞭打","rock-wrecker":"岩石炮","cross-poison":"十字毒刃","gunk-shot":"垃圾射击","iron-head":"铁头","magnet-bomb":"磁铁炸弹","stone-edge":"尖石攻击","captivate":"诱惑","stealth-rock":"隐形岩","grass-knot":"打草结","chatter":"喋喋不休","judgment":"制裁光砾","bug-bite":"虫咬","charge-beam":"充电光束","wood-hammer":"木槌","aqua-jet":"水流喷射","attack-order":"攻击指令","defend-order":"防御指令","heal-order":"回复指令","head-smash":"双刃头锤","double-hit":"二连击","roar-of-time":"时光咆哮","spacial-rend":"亚空裂斩","lunar-dance":"新月舞","crush-grip":"捏碎","magma-storm":"熔岩风暴","dark-void":"暗黑洞","seed-flare":"种子闪光","ominous-wind":"奇异之风","shadow-force":"暗影潜袭","hone-claws":"磨爪","wide-guard":"广域防守","guard-split":"防守平分","power-split":"力量平分","wonder-room":"奇妙空间","psyshock":"精神冲击","venoshock":"毒液冲击","autotomize":"身体轻量化","rage-powder":"愤怒粉","telekinesis":"意念移物","magic-room":"魔法空间","smack-down":"击落","storm-throw":"山岚摔","flame-burst":"烈焰溅射","sludge-wave":"污泥波","quiver-dance":"蝶舞","heavy-slam":"重磅冲撞","synchronoise":"同步干扰","electro-ball":"电球","soak":"浸水","flame-charge":"蓄能焰袭","coil":"盘蜷","low-sweep":"下盘踢","acid-spray":"酸液炸弹","foul-play":"移花接木","simple-beam":"单纯光束","entrainment":"找伙伴","after-you":"您先请","round":"轮唱","echoed-voice":"回声","chip-away":"逐步击破","clear-smog":"清除之烟","stored-power":"辅助力量","quick-guard":"快速防守","ally-switch":"交换场地","scald":"热水","shell-smash":"破壳","heal-pulse":"治愈波动","hex":"祸不单行","sky-drop":"自由落体","shift-gear":"换档","circle-throw":"巴投","incinerate":"烧净","quash":"延后","acrobatics":"杂技","reflect-type":"镜面属性","retaliate":"报仇","final-gambit":"搏命","bestow":"传递礼物","inferno":"烈火深渊","fire-pledge":"火之誓约","grass-pledge":"草之誓约","volt-switch":"伏特替换","struggle-bug":"虫之抵抗","bulldoze":"重踏","frost-breath":"冰息","dragon-tail":"龙尾","work-up":"自我激励","electroweb":"电网","wild-charge":"疯狂伏特","drill-run":"直冲钻","dual-chop":"二连劈","heart-stamp":"爱心印章","horn-leech":"木角","sacred-sword":"圣剑","razor-shell":"贝壳刃","heat-crash":"高温重压","leaf-tornado":"青草搅拌器","steamroller":"疯狂滚压","cotton-guard":"棉花防守","night-daze":"暗黑爆破","psystrike":"精神击破","tail-slap":"扫尾拍打","hurricane":"暴风","head-charge":"爆炸头突击","gear-grind":"齿轮飞盘","searing-shot":"火焰弹","techno-blast":"高科技光炮","relic-song":"古老之歌","secret-sword":"神秘之剑","glaciate":"冰封世界","bolt-strike":"雷击","blue-flare":"青焰","freeze-shock":"冰冻伏特","ice-burn":"极寒冷焰","snarl":"大声咆哮","icicle-crash":"冰柱坠击","v-create":"Ｖ热焰","fusion-flare":"交错火焰","fusion-bolt":"交错闪电","flying-press":"飞身重压","mat-block":"掀榻榻米","belch":"打嗝","sticky-web":"黏黏网","fell-stinger":"致命针刺","phantom-force":"潜灵奇袭","trick-or-treat":"万圣夜","noble-roar":"战吼","ion-deluge":"等离子浴","parabolic-charge":"抛物面充电","forests-curse":"森林咒术","petal-blizzard":"落英缤纷","freeze-dry":"冷冻干燥","disarming-voice":"魅惑之声","parting-shot":"抛下狠话","topsy-turvy":"颠倒","draining-kiss":"吸取之吻","crafty-shield":"戏法防守","grassy-terrain":"青草场地","misty-terrain":"薄雾场地","electrify":"输电","play-rough":"嬉闹","fairy-wind":"妖精之风","moonblast":"月亮之力","boomburst":"爆音波","fairy-lock":"妖精之锁","kings-shield":"王者盾牌","play-nice":"和睦相处","confide":"密语","diamond-storm":"钻石风暴","steam-eruption":"蒸汽爆炸","hyperspace-hole":"异次元洞","water-shuriken":"飞水手里剑","mystical-fire":"魔法火焰","spiky-shield":"尖刺防守","aromatic-mist":"芳香薄雾","eerie-impulse":"怪异电波","venom-drench":"毒液陷阱","powder":"粉尘","geomancy":"大地掌控","magnetic-flux":"磁场操控","electric-terrain":"电气场地","dazzling-gleam":"魔法闪耀","baby-doll-eyes":"圆瞳","nuzzle":"蹭蹭脸颊","infestation":"纠缠不休","power-up-punch":"增强拳","oblivion-wing":"归天之翼","thousand-arrows":"千箭齐发","thousand-waves":"千波激荡","lands-wrath":"大地神力","origin-pulse":"根源波动","precipice-blades":"断崖之剑","dragon-ascent":"画龙点睛","darkest-lariat":"ＤＤ金勾臂","high-horsepower":"十万马力","solar-blade":"日光刃","leafage":"树叶","toxic-thread":"毒丝","laser-focus":"磨砺","throat-chop":"深渊突刺","lunge":"猛扑","fire-lash":"火焰鞭","power-trip":"嚣张","smart-strike":"修长之角","core-enforcer":"核心惩罚者","aurora-veil":"极光幕","psychic-fangs":"精神之牙","stomping-tantrum":"跺脚","liquidation":"水流裂破","tearful-look":"泪眼汪汪","body-press":"扑击","breaking-swipe":"广域破坏","branch-poke":"木枝突刺","life-dew":"生命水滴","expanding-force":"广域战力","scale-shot":"鳞射","meteor-beam":"流星光束","grassy-glide":"青草滑梯","skitter-smack":"爬击","burning-jealousy":"妒火","lash-out":"泄愤","poltergeist":"灵骚","flip-turn":"快速折返","triple-axel":"三旋击","dual-wingbeat":"双翼","scorching-sands":"热沙大地","mystical-power":"神秘之力","raging-fury":"大愤慨","wave-crash":"波动冲","headlong-rush":"突飞猛扑","bleakwind-storm":"枯叶风暴","wildbolt-storm":"鸣雷风暴","sandsear-storm":"热沙风暴","lunar-blessing":"新月祈祷","take-heart":"勇气填充","tera-blast":"太晶爆发","axe-kick":"下压踢","ice-spinner":"冰旋","raging-bull":"怒牛","snowscape":"雪景","pounce":"虫扑","trailblaze":"起草","chilling-water":"泼冷水","hyper-drill":"强力钻","twin-beam":"双光束","rage-fist":"愤怒之拳","comeuppance":"复仇","alluring-voice":"魅诱之声","temper-flare":"豁出去","supercell-slam":"闪电强袭","psychic-noise":"精神噪音"};
  const ZH_ITEMS = {"master-ball":"大师球","ultra-ball":"高级球","great-ball":"超级球","poke-ball":"精灵球","safari-ball":"狩猎球","net-ball":"捕网球","dive-ball":"潜水球","nest-ball":"巢穴球","repeat-ball":"重复球","timer-ball":"计时球","luxury-ball":"豪华球","premier-ball":"纪念球","dusk-ball":"黑暗球","heal-ball":"治愈球","quick-ball":"先机球","cherish-ball":"贵重球","potion":"伤药","max-potion":"全满药","hyper-potion":"厉害伤药","super-potion":"好伤药","revive":"活力碎片","max-revive":"活力块","energy-powder":"元气粉","energy-root":"元气根","heal-powder":"万能粉","revival-herb":"复活草","elixir":"ＰＰ多项小补剂","max-elixir":"ＰＰ多项全补剂","berry-juice":"树果汁","rare-candy":"神奇糖果","red-shard":"红色碎片","blue-shard":"蓝色碎片","yellow-shard":"黄色碎片","green-shard":"绿色碎片","sun-stone":"日之石","moon-stone":"月之石","fire-stone":"火之石","thunder-stone":"雷之石","water-stone":"水之石","leaf-stone":"叶之石","stardust":"星星沙子","heart-scale":"心之鳞片","honey":"甜甜蜜","root-fossil":"根状化石","claw-fossil":"爪子化石","helix-fossil":"贝壳化石","dome-fossil":"甲壳化石","old-amber":"秘密琥珀","armor-fossil":"盾甲化石","skull-fossil":"头盖化石","rare-bone":"贵重骨头","shiny-stone":"光之石","dusk-stone":"暗之石","dawn-stone":"觉醒之石","oval-stone":"浑圆之石","odd-keystone":"楔石","adamant-orb":"金刚宝珠","lustrous-orb":"白玉宝珠","cheri-berry":"樱子果","chesto-berry":"零余果","pecha-berry":"桃桃果","rawst-berry":"莓莓果","aspear-berry":"利木果","leppa-berry":"苹野果","oran-berry":"橙橙果","persim-berry":"柿仔果","lum-berry":"木子果","sitrus-berry":"文柚果","figy-berry":"勿花果","wiki-berry":"异奇果","mago-berry":"芒芒果","aguav-berry":"乐芭果","iapapa-berry":"芭亚果","razz-berry":"蔓莓果","bluk-berry":"墨莓果","nanab-berry":"蕉香果","wepear-berry":"西梨果","pinap-berry":"凰梨果","pomeg-berry":"榴石果","kelpsy-berry":"藻根果","qualot-berry":"比巴果","hondew-berry":"哈密果","grepa-berry":"萄葡果","tamato-berry":"茄番果","cornn-berry":"玉黍果","magost-berry":"岳竹果","rabuta-berry":"茸丹果","nomel-berry":"檬柠果","spelon-berry":"刺角果","pamtre-berry":"椰木果","watmel-berry":"瓜西果","durin-berry":"金枕果","belue-berry":"靛莓果","occa-berry":"巧可果","passho-berry":"千香果","wacan-berry":"烛木果","rindo-berry":"罗子果","yache-berry":"番荔果","chople-berry":"莲蒲果","kebia-berry":"通通果","shuca-berry":"腰木果","coba-berry":"棱瓜果","payapa-berry":"福禄果","tanga-berry":"扁樱果","charti-berry":"草蚕果","kasib-berry":"佛柑果","haban-berry":"莓榴果","colbur-berry":"刺耳果","babiri-berry":"霹霹果","chilan-berry":"灯浆果","liechi-berry":"枝荔果","ganlon-berry":"龙睛果","salac-berry":"沙鳞果","petaya-berry":"龙火果","apicot-berry":"杏仔果","lansat-berry":"兰萨果","starf-berry":"星桃果","enigma-berry":"谜芝果","micle-berry":"奇秘果","custap-berry":"释陀果","jaboca-berry":"嘉珍果","rowap-berry":"雾莲果","bright-powder":"光粉","white-herb":"白色香草","exp-share":"学习装置","quick-claw":"先制之爪","soothe-bell":"安抚之铃","mental-herb":"心灵香草","kings-rock":"王者之证","silver-powder":"银粉","amulet-coin":"护符金币","soul-dew":"心之水滴","deep-sea-tooth":"深海之牙","deep-sea-scale":"深海鳞片","smoke-ball":"烟雾球","everstone":"不变之石","metal-coat":"金属膜","dragon-scale":"龙之鳞片","light-ball":"电气球","hard-stone":"硬石头","black-glasses":"黑色眼镜","dragon-fang":"龙之牙","up-grade":"升级数据","shell-bell":"贝壳之铃","sea-incense":"海潮薰香","lax-incense":"悠闲薰香","metal-powder":"金属粉","wise-glasses":"博识眼镜","expert-belt":"达人带","life-orb":"生命宝珠","power-herb":"强力香草","toxic-orb":"剧毒宝珠","flame-orb":"火焰宝珠","quick-powder":"速度粉","metronome":"节拍器","iron-ball":"黑色铁球","icy-rock":"冰冷岩石","smooth-rock":"沙沙岩石","heat-rock":"炽热岩石","damp-rock":"潮湿岩石","grip-claw":"紧缠钩爪","shed-shell":"美丽空壳","big-root":"大根茎","flame-plate":"火球石板","splash-plate":"水滴石板","zap-plate":"雷电石板","meadow-plate":"碧绿石板","icicle-plate":"冰柱石板","fist-plate":"拳头石板","toxic-plate":"剧毒石板","earth-plate":"大地石板","sky-plate":"蓝天石板","mind-plate":"神奇石板","insect-plate":"玉虫石板","stone-plate":"岩石石板","spooky-plate":"妖怪石板","draco-plate":"龙之石板","dread-plate":"恶颜石板","iron-plate":"钢铁石板","odd-incense":"奇异薰香","rock-incense":"岩石薰香","full-incense":"饱腹薰香","wave-incense":"涟漪薰香","rose-incense":"花朵薰香","luck-incense":"幸运薰香","pure-incense":"洁净薰香","protector":"护具","electirizer":"电力增幅器","magmarizer":"熔岩增幅器","dubious-disc":"可疑补丁","reaper-cloth":"灵界之布","razor-claw":"锐利之爪","razor-fang":"锐利之牙","explorer-kit":"探险套装","point-card":"点数卡","old-charm":"古代护符","coin-case":"代币盒","old-rod":"破旧钓竿","good-rod":"好钓竿","super-rod":"厉害钓竿","lunar-wing":"新月之羽","ss-ticket":"船票","magma-stone":"火山镇石","secret-potion":"秘传之药","griseous-orb":"白金宝珠","gracidea":"葛拉西蒂亚花","berry-pots":"树果种植盆","squirt-bottle":"杰尼龟喷壶","lure-ball":"诱饵球","level-ball":"等级球","moon-ball":"月亮球","heavy-ball":"沉重球","fast-ball":"速度球","friend-ball":"友友球","love-ball":"甜蜜球","park-ball":"公园球","sport-ball":"竞赛球","rage-candy-bar":"愤怒馒头","red-orb":"朱红色宝珠","blue-orb":"靛蓝色宝珠","jade-orb":"草绿色宝珠","enigma-stone":"谜之水晶","clear-bell":"透明铃铛","red-scale":"红色鳞片","pass":"磁浮列车自由票","machine-part":"机械零件","silver-wing":"银色之羽","rainbow-wing":"虹色之羽","mystery-egg":"神奇蛋","tidal-bell":"海声铃铛","lock-capsule":"上锁的容器","wailmer-pail":"吼吼鲸喷壶","eon-ticket":"无限船票","meteorite":"陨石","devon-scope":"得文侦测镜","silph-scope":"西尔佛检视镜","douse-drive":"水流卡带","shock-drive":"闪电卡带","burn-drive":"火焰卡带","chill-drive":"冰冻卡带","sweet-heart":"心形甜点","prism-scale":"美丽鳞片","eviolite":"进化奇石","float-stone":"轻石","rocky-helmet":"凸凸头盔","air-balloon":"气球","absorb-bulb":"球根","cell-battery":"充电电池","fire-gem":"火之宝石","water-gem":"水之宝石","electric-gem":"电之宝石","grass-gem":"草之宝石","ice-gem":"冰之宝石","fighting-gem":"格斗宝石","poison-gem":"毒之宝石","ground-gem":"地面宝石","flying-gem":"飞行宝石","psychic-gem":"超能力宝石","bug-gem":"虫之宝石","rock-gem":"岩石宝石","ghost-gem":"幽灵宝石","dark-gem":"恶之宝石","steel-gem":"钢之宝石","health-wing":"体力之羽","muscle-wing":"肌力之羽","resist-wing":"抵抗之羽","genius-wing":"智力之羽","clever-wing":"精神之羽","swift-wing":"瞬发之羽","pretty-wing":"美丽之羽","cover-fossil":"背盖化石","plume-fossil":"羽毛化石","pass-orb":"释出之玉","dream-ball":"梦境球","dragon-skull":"龙之骨","comet-shard":"彗星碎片","light-stone":"光明石","dark-stone":"黑暗石","dragon-gem":"龙之宝石","normal-gem":"一般宝石","dna-splicers":"基因之楔","oval-charm":"圆形护符","shiny-charm":"闪耀护符","reveal-glass":"现形镜","pixie-plate":"妖精石板","ability-capsule":"特性胶囊","whipped-dream":"泡沫奶油","sachet":"香袋","snowball":"雪球","gengarite":"耿鬼进化石","gardevoirite":"沙奈朵进化石","ampharosite":"电龙进化石","venusaurite":"妙蛙花进化石","charizardite-x":"喷火龙进化石Ｘ","blastoisinite":"水箭龟进化石","mewtwonite-x":"超梦进化石Ｘ","mewtwonite-y":"超梦进化石Ｙ","blazikenite":"火焰鸡进化石","medichamite":"恰雷姆进化石","houndoominite":"黑鲁加进化石","aggronite":"波士可多拉进化石","banettite":"诅咒娃娃进化石","tyranitarite":"班基拉斯进化石","scizorite":"巨钳螳螂进化石","pinsirite":"凯罗斯进化石","aerodactylite":"化石翼龙进化石","lucarionite":"路卡利欧进化石","abomasite":"暴雪王进化石","kangaskhanite":"袋兽进化石","gyaradosite":"暴鲤龙进化石","absolite":"阿勃梭鲁进化石","charizardite-y":"喷火龙进化石Ｙ","alakazite":"胡地进化石","heracronite":"赫拉克罗斯进化石","mawilite":"大嘴娃进化石","manectite":"雷电兽进化石","garchompite":"烈咬陆鲨进化石","roseli-berry":"洛玫果","kee-berry":"亚开果","maranga-berry":"香罗果","jaw-fossil":"颚之化石","sail-fossil":"鳍之化石","fairy-gem":"妖精宝石","intriguing-stone":"似珍石","looker-ticket":"帅哥券","mega-ring":"超级环","latiasite":"拉帝亚斯进化石","latiosite":"拉帝欧斯进化石","common-stone":"常见石","mega-charm":"超级坠饰","mega-glove":"超级手套","pair-of-tickets":"双人票","mega-bracelet":"超级手镯","mega-pendant":"超级吊坠","mega-glasses":"超级眼镜","mega-anchor":"超级船锚","mega-stickpin":"超级领针","mega-tiara":"超级头冠","mega-anklet":"超级脚镯","swampertite":"巨沼怪进化石","sceptilite":"蜥蜴王进化石","sablenite":"勾魂眼进化石","altarianite":"七夕青鸟进化石","galladite":"艾路雷朵进化石","audinite":"差不多娃娃进化石","metagrossite":"巨金怪进化石","sharpedonite":"巨牙鲨进化石","slowbronite":"呆壳兽进化石","steelixite":"大钢蛇进化石","pidgeotite":"大比鸟进化石","glalitite":"冰鬼护进化石","diancite":"蒂安希进化石","prison-bottle":"惩戒之壶","mega-cuff":"超级护腕","cameruptite":"喷火驼进化石","lopunnite":"长耳兔进化石","salamencite":"暴飞龙进化石","beedrillite":"大针蜂进化石","key-stone":"钥石","meteorite-shard":"陨石碎片","rockium-z--held":"岩石Ｚ","bottle-cap":"银色王冠","gold-bottle-cap":"金色王冠","festival-ticket":"圆庆票","sparkling-stone":"光辉石","adrenaline-orb":"胆怯球","zygarde-cell":"基格尔德细胞","soul":"花岩怪灵魂","axew-fang":"牙牙断牙","ice-stone":"冰之石","beast-ball":"究极球","red-nectar":"朱红色花蜜","yellow-nectar":"金黄色花蜜","pink-nectar":"桃粉色花蜜","purple-nectar":"兰紫色花蜜","rock-memory":"岩石存储碟","dna-splicers--merge":"基因之楔","dna-splicers--split":"基因之楔","ss-ticket--hoenn":"船票","rockium-z--bag":"岩石Ｚ","left-poke-ball":"留下的精灵球","roto-exp-points":"经验碰碰","candy-jar":"糖果罐","clothing-trunk":"换装箱","silver-razz-berry":"银色蔓莓果","golden-razz-berry":"金色蔓莓果","silver-nanab-berry":"银色蕉香果","golden-nanab-berry":"金色蕉香果","silver-pinap-berry":"银色凰梨果","golden-pinap-berry":"金色凰梨果","ss-ticket--letsgo":"船票","chalky-stone":"粉笔石","beach-glass":"海边的玻璃","polished-mud-ball":"光滑泥球","health-candy":"元气糖果","mighty-candy":"力量糖果","tough-candy":"守护糖果","smart-candy":"知识糖果","courage-candy":"心灵糖果","quick-candy":"敏捷糖果","health-candy-l":"元气糖果Ｌ","mighty-candy-l":"力量糖果Ｌ","tough-candy-l":"守护糖果Ｌ","smart-candy-l":"知识糖果Ｌ","courage-candy-l":"心灵糖果Ｌ","quick-candy-l":"敏捷糖果Ｌ","health-candy-xl":"元气糖果ＸＬ","mighty-candy-xl":"力量糖果ＸＬ","tough-candy-xl":"守护糖果ＸＬ","smart-candy-xl":"知识糖果ＸＬ","courage-candy-xl":"心灵糖果ＸＬ","quick-candy-xl":"敏捷糖果ＸＬ","bulbasaur-candy":"妙蛙种子的糖果","charmander-candy":"小火龙的糖果","squirtle-candy":"杰尼龟的糖果","caterpie-candy":"绿毛虫的糖果","weedle-candy":"独角虫的糖果","pidgey-candy":"波波的糖果","rattata-candy":"小拉达的糖果","spearow-candy":"烈雀的糖果","ekans-candy":"阿柏蛇的糖果","pikachu-candy":"皮卡丘的糖果","sandshrew-candy":"穿山鼠的糖果","nidoran-f-candy":"尼多兰的糖果","nidoran-m-candy":"尼多朗的糖果","clefairy-candy":"皮皮的糖果","vulpix-candy":"六尾的糖果","jigglypuff-candy":"胖丁的糖果","zubat-candy":"超音蝠的糖果","oddish-candy":"走路草的糖果","paras-candy":"派拉斯的糖果","venonat-candy":"毛球的糖果","diglett-candy":"地鼠的糖果","meowth-candy":"喵喵的糖果","psyduck-candy":"可达鸭的糖果","mankey-candy":"猴怪的糖果","growlithe-candy":"卡蒂狗的糖果","poliwag-candy":"蚊香蝌蚪的糖果","abra-candy":"凯西的糖果","machop-candy":"腕力的糖果","bellsprout-candy":"喇叭芽的糖果","tentacool-candy":"玛瑙水母的糖果","geodude-candy":"小拳石的糖果","ponyta-candy":"小火马的糖果","slowpoke-candy":"呆呆兽的糖果","magnemite-candy":"小磁怪的糖果","farfetchd-candy":"大葱鸭的糖果","doduo-candy":"嘟嘟的糖果","seel-candy":"小海狮的糖果","grimer-candy":"臭泥的糖果","shellder-candy":"大舌贝的糖果","gastly-candy":"鬼斯的糖果","onix-candy":"大岩蛇的糖果","drowzee-candy":"催眠貘的糖果","krabby-candy":"大钳蟹的糖果","voltorb-candy":"霹雳电球的糖果","exeggcute-candy":"蛋蛋的糖果","cubone-candy":"卡拉卡拉的糖果","hitmonlee-candy":"飞腿郎的糖果","hitmonchan-candy":"快拳郎的糖果","lickitung-candy":"大舌头的糖果","koffing-candy":"瓦斯弹的糖果","rhyhorn-candy":"独角犀牛的糖果","chansey-candy":"吉利蛋的糖果","tangela-candy":"蔓藤怪的糖果","kangaskhan-candy":"袋兽的糖果","horsea-candy":"墨海马的糖果","goldeen-candy":"角金鱼的糖果","staryu-candy":"海星星的糖果","mr-mime-candy":"魔墙人偶的糖果","scyther-candy":"飞天螳螂的糖果","jynx-candy":"迷唇姐的糖果","electabuzz-candy":"电击兽的糖果","pinsir-candy":"凯罗斯的糖果","tauros-candy":"肯泰罗的糖果","magikarp-candy":"鲤鱼王的糖果","lapras-candy":"拉普拉斯的糖果","ditto-candy":"百变怪的糖果","eevee-candy":"伊布的糖果","porygon-candy":"多边兽的糖果","omanyte-candy":"菊石兽的糖果","kabuto-candy":"化石盔的糖果","aerodactyl-candy":"化石翼龙的糖果","snorlax-candy":"卡比兽的糖果","articuno-candy":"急冻鸟的糖果","zapdos-candy":"闪电鸟的糖果","moltres-candy":"火焰鸟的糖果","dratini-candy":"迷你龙的糖果","mewtwo-candy":"超梦的糖果","mew-candy":"梦幻的糖果","meltan-candy":"美录坦的糖果","magmar-candy":"鸭嘴火兽的糖果","pungent-root":"水边香草","fossilized-bird":"化石鸟","fossilized-fish":"化石鱼","fossilized-drake":"化石龙","fossilized-dino":"化石海兽","strawberry-sweet":"草莓糖饰","love-sweet":"爱心糖饰","berry-sweet":"野莓糖饰","clover-sweet":"幸运草糖饰","flower-sweet":"花朵糖饰","star-sweet":"星星糖饰","ribbon-sweet":"蝴蝶结糖饰","sweet-apple":"甜甜苹果","exp-candy-xs":"经验糖果ＸＳ","exp-candy-s":"经验糖果S","exp-candy-m":"经验糖果M","exp-candy-l":"经验糖果Ｌ","exp-candy-xl":"经验糖果XL","dynamax-candy":"极巨糖果","lonely-mint":"怕寂寞薄荷","adamant-mint":"固执薄荷","naughty-mint":"顽皮薄荷","brave-mint":"勇敢薄荷","bold-mint":"大胆薄荷","impish-mint":"淘气薄荷","lax-mint":"乐天薄荷","relaxed-mint":"悠闲薄荷","modest-mint":"内敛薄荷","mild-mint":"慢吞吞薄荷","rash-mint":"马虎薄荷","quiet-mint":"冷静薄荷","calm-mint":"温和薄荷","gentle-mint":"温顺薄荷","careful-mint":"慎重薄荷","sassy-mint":"自大薄荷","timid-mint":"胆小薄荷","hasty-mint":"急躁薄荷","jolly-mint":"爽朗薄荷","naive-mint":"天真薄荷","serious-mint":"认真薄荷","catching-charm":"防晃护符","dynamax-crystal-gem2990":"★Gem2990","dynamax-crystal-gem2891":"★Gem2891","dynamax-crystal-gem2421":"★Gem2421","dynamax-crystal-gem2473":"★Gem2473","dynamax-crystal-gem2216":"★Gem2216","dynamax-crystal-gem2777":"★Gem2777","dynamax-crystal-gem2650":"★Gem2650","dynamax-crystal-gem2286":"★Gem2286","dynamax-crystal-gem2484":"★Gem2484","dynamax-crystal-gem2930":"★Gem2930","armor-pass":"铠甲车票","rotom-bike--sparkling-white":"洛托姆自行车","exp-charm":"经验护符","armorite-ore":"铠甲矿石","mark-charm":"证章护符","iceroot-carrot":"冰萝卜","shaderoot-carrot":"黑萝卜","blank-plate":"净空石板","strange-ball":"奇异球","legend-plate":"传说石板","koraidons-poke-ball":"故勒顿的球","miraidons-poke-ball":"密勒顿的球","tera-orb":"太晶珠","malicious-armor":"咒术之铠","normal-tera-shard":"一般太晶碎块","fire-tera-shard":"火太晶碎块","water-tera-shard":"水太晶碎块","electric-tera-shard":"电太晶碎块","grass-tera-shard":"草太晶碎块","ice-tera-shard":"冰太晶碎块","fighting-tera-shard":"格斗太晶碎块","poison-tera-shard":"毒太晶碎块","ground-tera-shard":"地面太晶碎块","flying-tera-shard":"飞行太晶碎块","psychic-tera-shard":"超能力太晶碎块","bug-tera-shard":"虫太晶碎块","rock-tera-shard":"岩石太晶碎块","ghost-tera-shard":"幽灵太晶碎块","dragon-tera-shard":"龙太晶碎块","dark-tera-shard":"恶太晶碎块","steel-tera-shard":"钢太晶碎块","fairy-tera-shard":"妖精太晶碎块","clear-amulet":"清净坠饰","mirror-herb":"模仿香草","covert-cloak":"密探斗篷","sweet-herba-mystica":"秘传：甜味料","salty-herba-mystica":"秘传：咸味料","sour-herba-mystica":"秘传：酸味料","bitter-herba-mystica":"秘传：苦味料","spicy-herba-mystica":"秘传：辣味料","green-bell-pepper":"青椒片","red-bell-pepper":"红椒片","yellow-bell-pepper":"黄椒片","herbed-sausage":"香草香肠","egg":"水煮蛋片","strawberry":"草莓片","curry-powder":"咖喱粉","venonat-fang":"毛球的牙","slowpoke-claw":"呆呆兽的爪子","voltorb-sparks":"霹雳电球的电力","scyther-claw":"飞天螳螂的爪子","magikarp-scales":"鲤鱼王的鳞片","dratini-scales":"迷你龙的鳞片","dunsparce-scales":"土龙弟弟的鳞片","heracross-claw":"赫拉克罗斯的爪子","sneasel-claw":"狃拉的爪子","teddiursa-claw":"熊宝宝的爪子","houndour-fang":"戴鲁比的牙","larvitar-claw":"幼基拉斯的爪子","wingull-feather":"长翅鸥的羽毛","ralts-dust":"拉鲁拉丝的掉落物","sableye-gem":"勾魂眼的宝石","zangoose-claw":"猫鼬斩的爪子","seviper-fang":"饭匙蛇的牙","luvdisc-scales":"爱心鱼的鳞片","bagon-scales":"宝贝龙的鳞片","starly-feather":"姆克儿的羽毛","shinx-fang":"小猫怪的牙","happiny-dust":"小福蛋的掉落物","gible-scales":"圆陆鲨的鳞片","finneon-scales":"荧光鱼的鳞片","basculin-fang":"野蛮鲈鱼的牙","sandile-claw":"黑眼鳄的爪子","axew-scales":"牙牙的鳞片","rufflet-feather":"毛头小鹰的羽毛","deino-scales":"单首龙的鳞片","fletchling-feather":"小箭雀的羽毛","scatterbug-powder":"粉蝶虫的粉","clauncher-claw":"铁臂枪虾的钳子","oricorio-feather":"花舞鸟的羽毛","rockruff-rock":"岩狗狗的岩石","bounsweet-sweat":"甜竹竹的汗","komala-claw":"树枕尾熊的爪子","chewtle-claw":"咬咬龟的爪子","arrokuda-scales":"刺梭鱼的鳞片","rookidee-feather":"稚山雀的羽毛","hatenna-dust":"迷布莉姆的掉落物","stonjourner-stone":"巨石丁的岩石","dreepy-powder":"多龙梅西亚的粉","nymble-claw":"豆蟋蟀的爪子","frigibax-scales":"凉脊龙的鳞片","tatsugiri-scales":"米立龙的鳞片","cyclizar-scales":"摩托蜥的鳞片","wattrel-feather":"电海燕的羽毛","bombirdier-feather":"下石鸟的羽毛","squawkabilly-feather":"怒鹦哥的羽毛","klawf-claw":"毛崖蟹的钳子","maschiff-fang":"偶叫獒的牙","gimmighoul-coin":"索财灵的硬币","academy-bottle":"校园水壶","polka-dot-bottle":"圆点水壶","striped-bottle":"条纹水壶","diamond-bottle":"菱纹水壶","academy-tablecloth":"校园桌巾","whimsical-tablecloth":"幻彩桌巾","leafy-tablecloth":"大自然桌巾","spooky-tablecloth":"鬼祟桌巾","academy-ball":"校园球","marill-ball":"玛力露球","yarn-ball":"毛线球","cyber-ball":"电竞球","blue-poke-ball-pick":"蓝珠珠三明治签","auspicious-armor":"庆祝之铠","pink-bottle":"粉红水壶","blue-bottle":"蓝色水壶","yellow-bottle":"黄色水壶","steel-bottle-r":"红纹不锈钢水壶","steel-bottle-y":"黄纹不锈钢水壶","steel-bottle-b":"蓝纹不锈钢水壶","silver-bottle":"银钛水壶","exercise-ball":"瑜珈球","plaid-tablecloth-y":"黄色格子桌巾","plaid-tablecloth-b":"蓝色格子桌巾","plaid-tablecloth-r":"红色格子桌巾","bw-grass-tablecloth":"黑白草丛桌巾","battle-tablecloth":"对决桌巾","monstrous-tablecloth":"怪兽桌巾","striped-tablecloth":"条纹桌巾","diamond-tablecloth":"菱纹桌巾","polka-dot-tablecloth":"圆点桌巾","lilac-tablecloth":"紫色桌巾","mint-tablecloth":"浅绿桌巾","peach-tablecloth":"米色桌巾","yellow-tablecloth":"黄色桌巾","blue-tablecloth":"蓝色桌巾","pink-tablecloth":"粉红桌巾","gold-bottle":"金钛水壶","bronze-bottle":"铜钛水壶","green-poke-ball-pick":"绿珠珠三明治签","red-poke-ball-pick":"红珠珠三明治签","glimmering-charm":"晶耀护符","fairy-feather":"妖精之羽","cornerstone-mask":"础石面具","ekans-fang":"阿柏蛇的牙","sandshrew-claw":"穿山鼠的爪子","bellsprout-vine":"喇叭芽的藤蔓","munchlax-fang":"小卡比兽的牙","hoothoot-feather":"咕咕的羽毛","gligar-fang":"天蝎的牙","poochyena-fang":"土狼犬的牙","feebas-scales":"丑丑鱼的鳞片","duskull-fragment":"夜巡灵的碎片","ducklett-feather":"鸭宝宝的羽毛","mienfoo-claw":"功夫鼬的爪子","vullaby-feather":"秃鹰丫头的羽毛","cutiefly-powder":"萌虻的粉","jangmo-o-scales":"心鳞宝的鳞片","poltchageist-powder":"斯魔茶的粉","lastrange-ball":"奇异球","lapoke-ball":"精灵球","lagreat-ball":"超级球","laultra-ball":"高级球","laheavy-ball":"沉重球","laleaden-ball":"超重球","lagigaton-ball":"巨重球","lafeather-ball":"飞羽球","lawing-ball":"飞翼球","lajet-ball":"飞梭球","laorigin-ball":"起源球","black-augurite":"黑奇石","clefablite":"皮可西进化石","victreebelite":"大食花进化石","starminite":"宝石海星进化石","dragoninite":"快龙进化石","meganiumite":"大竺葵进化石","feraligite":"大力鳄进化石","skarmorite":"盔甲鸟进化石","froslassite":"雪妖女进化石","heatranite":"席多蓝恩进化石","darkranite":"达克莱伊进化石","emboarite":"炎武王进化石","excadrite":"龙头地鼠进化石","scolipite":"蜈蚣王进化石","scraftinite":"头巾混混进化石","eelektrossite":"麻麻鳗鱼王进化石","chandelurite":"水晶灯火灵进化石","chesnaughtite":"布里卡隆进化石","delphoxite":"妖火红狐进化石","greninjite":"甲贺忍蛙进化石","pyroarite":"火炎狮进化石","floettite":"花叶蒂进化石","malamarite":"乌贼王进化石","barbaracite":"龟足巨铠进化石","dragalgite":"毒藻龙进化石","hawluchanite":"摔角鹰人进化石","zygardite":"基格尔德进化石","drampanite":"老翁龙进化石","zeraorite":"捷拉奥拉进化石","falinksite":"列阵兵进化石","raichunite-x":"雷丘进化石Ｘ","raichunite-y":"雷丘进化石Ｙ","chimechite":"风铃铃进化石","staraptite":"姆克鹰进化石","golurkite":"泥偶巨人进化石","meowsticite":"超能妙喵进化石","crabominite":"好胜毛蟹进化石","golisopite":"具甲武者进化石","magearnite":"玛机雅娜进化石","scovillainite":"狠辣椒进化石","baxcalibrite":"戟脊龙进化石","tatsugirinite":"米立龙进化石","glimmoranite":"晶光花进化石","nanab":"蕉香果","lansat":"兰萨果","starf":"星桃果","link-cable":"连接电缆","event-shard":"地下碎片","coin":"硬币","exp-candy-big":"经验糖果特大"};
  const ZH_TYPES = {"normal":"一般","fighting":"格斗","flying":"飞行","poison":"毒","ground":"地面","rock":"岩石","bug":"虫","ghost":"幽灵","steel":"钢","fire":"火","water":"水","grass":"草","electric":"电","psychic":"超能力","ice":"冰","dragon":"龙","dark":"恶","fairy":"妖精","stellar":"星晶","unknown":"???","shadow":"暗"};
  const ZH_FORM = {"Origine":"起源形态","Origin":"起源形态","Alternative":"另类形态","Altered":"另类形态","Ciel":"天空形态","Sky":"天空形态","Terre":"大地形态","Land":"大地形态","Attaque":"攻击形态","Attack":"攻击形态","Défense":"防御形态","Defense":"防御形态","Vitesse":"速度形态","Speed":"速度形态","Noir":"暗黑","Black":"暗黑","Blanc":"焰白","White":"焰白","Aquatique":"水流","Douse":"水流","Foudre":"闪电","Shock":"闪电","Burn":"火焰","Chill":"冰冻","Totémique":"化身","Therian":"灵兽形态","Avatar":"化身形态","Incarnate":"化身形态","Chant":"歌声","Pirouette":"舞步","Step":"舞步","Zen":"达摩","Transcend":"达摩","Printemps":"春天","Été":"夏天","Automne":"秋天","Hiver":"冬天","Spring":"春天","Summer":"夏天","Autumn":"秋天","Winter":"冬天","Soleil":"太阳","Lune":"月亮","Héroïque":"英雄","Hero":"英雄","Normal":"一般","Combat":"格斗","Dragon":"龙","Ténèbres":"恶","Fée":"妖精","Acier":"钢","Psy":"超能力","Insecte":"虫","Roche":"岩石","Sol":"地面","Spectre":"幽灵","Glace":"冰","Électrik":"电","Vol":"飞行","Eau":"水","Feu":"火","Plante":"草","Poison":"毒","Forme Solaire":"太阳的样子","Sunny Form":"太阳的样子","Forme Eau de Pluie":"雨水的样子","Rainy Form":"雨水的样子","Forme Blizzard":"雪云的样子","Snowy Form":"雪云的样子","Forme Attaque":"攻击形态","Attack Forme":"攻击形态","Forme Défense":"防御形态","Defense Forme":"防御形态","Forme Vitesse":"速度形态","Speed Forme":"速度形态","Cape Sable":"砂土蓑衣","Sandy Cloak":"砂土蓑衣","Cape Déchet":"垃圾蓑衣","Trash Cloak":"垃圾蓑衣","Mer Orient":"东海","East Sea":"东海","Forme Chaleur":"加热形态","Heat Form":"加热形态","Forme Lavage":"清洗形态","Wash Form":"清洗形态","Forme Froid":"结冰形态","Frost Form":"结冰形态","Forme Hélice":"旋转形态","Fan Form":"旋转形态","Forme Tonte":"切割形态","Mow Form":"切割形态","Forme Originelle":"起源形态","Origin Forme":"起源形态","Forme Céleste":"天空形态","Sky Forme":"天空形态","Fire":"火","Water":"水","Grass":"草","Electric":"电","Ice":"冰","Fighting":"格斗","Ground":"地面","Flying":"飞行","Psychic":"超能力","Bug":"虫","Boulder":"灰色","Ghost":"幽灵","Dark":"恶","Steel":"钢","Forme Été":"夏天的样子","Summer Form":"夏天的样子","Forme Automne":"秋天的样子","Autumn Form":"秋天的样子","Forme Hiver":"冬天的样子","Winter Form":"冬天的样子","Forme Totémique":"灵兽形态","Therian Forme":"灵兽形态","Kyurem Noir":"暗黑酋雷姆","Black Kyurem":"暗黑酋雷姆","Kyurem Blanc":"焰白酋雷姆","White Kyurem":"焰白酋雷姆","Forme Danse":"舞步形态","Pirouette Forme":"舞步形态","Module Aqua":"水流卡带","Douse Drive":"水流卡带","Module Choc":"闪电卡带","Shock Drive":"闪电卡带","Module Pyro":"火焰卡带","Burn Drive":"火焰卡带","Module Cryo":"冰冻卡带","Chill Drive":"冰冻卡带","Méga":"超级","Mega":"超级","Femelle":"雌性的样子","Female":"雌性的样子","Fleur Jaune":"黄花","Yellow Flower":"黄花","Fleur Orange":"橙花","Orange Flower":"橙花","Fleur Bleue":"蓝花","Blue Flower":"蓝花","Fleur Blanche":"白花","White Flower":"白花","Taille Mini":"小尺寸","Small Size":"小尺寸","Taille Maxi":"大尺寸","Large Size":"大尺寸","Taille Ultra":"特大尺寸","Super Size":"特大尺寸","Motif Archipel":"群岛花纹","Archipelago Pattern":"群岛花纹","Motif Continent":"大陆花纹","Continental Pattern":"大陆花纹","Motif Monarchie":"高雅花纹","Elegant Pattern":"高雅花纹","Motif Fantaisie":"幻彩花纹","Fancy Pattern":"幻彩花纹","Motif Verdure":"庭园花纹","Garden Pattern":"庭园花纹","Motif Sécheresse":"荒野花纹","High Plains Pattern":"荒野花纹","Motif Blizzard":"冰雪花纹","Icy Snow Pattern":"冰雪花纹","Motif Jungle":"热带雨林花纹","Jungle Pattern":"热带雨林花纹","Motif Rivage":"大海花纹","Marine Pattern":"大海花纹","Motif Métropole":"摩登花纹","Modern Pattern":"摩登花纹","Motif Cyclone":"骤雨花纹","Monsoon Pattern":"骤雨花纹","Motif Soleil Levant":"大洋花纹","Ocean Pattern":"大洋花纹","Motif Poké Ball":"球球花纹","Poké Ball Pattern":"球球花纹","Motif Banquise":"雪国花纹","Polar Pattern":"雪国花纹","Motif Delta":"大河花纹","River Pattern":"大河花纹","Motif Sable":"沙尘花纹","Sandstorm Pattern":"沙尘花纹","Motif Mangrove":"热带草原花纹","Savanna Pattern":"热带草原花纹","Motif Zénith":"太阳花纹","Sun Pattern":"太阳花纹","Motif Glace":"雪原花纹","Tundra Pattern":"雪原花纹","Coupe Cœur":"心形造型","Heart Trim":"心形造型","Coupe Étoile":"星形造型","Star Trim":"星形造型","Coupe Diamant":"菱形造型","Diamond Trim":"菱形造型","Coupe Demoiselle":"淑女造型","Debutante Trim":"淑女造型","Coupe Madame":"贵妇造型","Matron Trim":"贵妇造型","Coupe Monsieur":"绅士造型","Dandy Trim":"绅士造型","Coupe Reine":"女王造型","La Reine Trim":"女王造型","Coupe Kabuki":"歌舞伎造型","Kabuki Trim":"歌舞伎造型","Coupe Pharaon":"国王造型","Pharaoh Trim":"国王造型","Temps Ensoleillé":"晴天形态","Sunshine Form":"晴天形态","Motif Bleu":"蓝条纹的样子","Blue-Striped Form":"蓝条纹的样子","Mode Transe":"达摩模式","Zen Mode":"达摩模式","Forme Assaut":"刀剑形态","Blade Forme":"刀剑形态","Hoopa Déchaîné":"解放胡帕","Hoopa Unbound":"解放胡帕","Méga X":"超级X","Mega X":"超级X","Méga Y":"超级Y","Mega Y":"超级Y","Primo":"原始回归","Primal":"原始回归","Troizépi":"刺刺耳","Spiky-eared":"刺刺耳","Spiky-Eared":"刺刺耳"};
  const ZH_ZONE = {"Labo du Prof. Chen":"大木博士的研究所","Professor Oak's Lab":"大木博士的研究所","Route 1":"1号道路","Jadielle":"常青市","Viridian City":"常青市","Route 2":"2号道路","Forêt de Jade":"常青森林","Viridian Forest":"常青森林","Argenta":"深灰市","Pewter City":"深灰市","Musée d'Argenta":"深灰博物馆","Pewter Museum":"深灰博物馆","Arène d'Argenta":"深灰道馆","Pewter Gym":"深灰道馆","Route 3":"3号道路","Centre Pokémon (Route 4)":"宝可梦中心（4号道路）","Pokémon Center (Route 4)":"宝可梦中心（4号道路）","Mont Sélénite":"月见山","Mt. Moon":"月见山","Route 4":"4号道路","Azuria":"华蓝市","Cerulean City":"华蓝市","Pont Pépite":"金球大桥","Nugget Bridge":"金球大桥","Arène d'Azuria":"华蓝道馆","Cerulean Gym":"华蓝道馆","Route 5":"5号道路","Route 6":"6号道路","Carmin sur Mer":"枯叶市","Vermilion City":"枯叶市","Océane":"圣特安努号","S.S. Anne":"圣特安努号","Route 11":"11号道路","Grotte Taupiqueur":"地鼠洞穴","Diglett's Cave":"地鼠洞穴","Arène de Carmin":"枯叶道馆","Vermilion Gym":"枯叶道馆","Route 9":"9号道路","Route 10":"10号道路","Grotte":"洞窟","Cave":"洞窟","Lavanville":"紫苑镇","Lavender Town":"紫苑镇","Route 8":"8号道路","Route 7":"7号道路","Céladopole":"玉虹市","Celadon City":"玉虹市","Manoir Céladon":"玉虹公寓","Celadon Mansion":"玉虹公寓","Arène de Céladopole":"玉虹道馆","Celadon Gym":"玉虹道馆","Tour Pokémon":"宝可梦塔","Pokémon Tower":"宝可梦塔","Route 12":"12号道路","Route 12-13":"12-13号道路","Route 14-15":"14-15号道路","Parmanie":"浅红市","Fuchsia City":"浅红市","Parc Safari":"狩猎地带","Safari Zone":"狩猎地带","Arène de Parmanie":"浅红道馆","Fuchsia Gym":"浅红道馆","Piste Cyclable":"自行车道","Cycling Road":"自行车道","Repaire Rocket":"火箭队基地","Rocket Hideout":"火箭队基地","Routes 7-8":"7-8号道路","Safrania":"金黄市","Saffron City":"金黄市","Dojo de Safrania":"格斗道场","Fighting Dojo":"格斗道场","Sylphe SARL":"西尔佛公司","Silph Co.":"西尔佛公司","Sylphe SARL 7e":"西尔佛公司7楼","Silph Co. 7F":"西尔佛公司7楼","Arène de Safrania":"金黄道馆","Saffron Gym":"金黄道馆","Routes 19-20":"19-20号道路","Centrale":"无人发电厂","Power Plant":"无人发电厂","Îles Écume":"双子岛","Seafoam Islands":"双子岛","Cramois'Île":"红莲岛","Cinnabar Island":"红莲岛","Labo de Cramois'Île":"红莲岛研究所","Cinnabar Lab":"红莲岛研究所","Manoir Pokémon":"宝可梦屋","Pokémon Mansion":"宝可梦屋","Arène de Cramois'Île":"红莲道馆","Cinnabar Gym":"红莲道馆","Route 21":"21号道路","Bourg Palette":"真新镇","Pallet Town":"真新镇","Route 22":"22号道路","Arène de Jadielle":"常青道馆","Viridian Gym":"常青道馆","Route 23":"23号道路","Route Victoire":"冠军之路","Victory Road":"冠军之路","Plateau Indigo":"石英高原","Indigo Plateau":"石英高原","Salle":"房间","Hall":"房间","Salle 4":"第4房间","Hall 4":"第4房间","Labo du Prof. Orme":"空木博士的研究所","Professor Elm's Lab":"空木博士的研究所","Bourg Geon":"若叶镇","New Bark Town":"若叶镇","Route 29":"29号道路","Ville Griotte":"吉花市","Cherrygrove City":"吉花市","Routes 30-31":"30-31号道路","Mauville":"桔梗市","Violet City":"桔梗市","Assistant du Prof. Orme":"空木博士的助手","Professor Elm's Aide":"空木博士的助手","Tour Chétiflor":"喇叭芽之塔","Sprout Tower":"喇叭芽之塔","Arène de Mauville":"桔梗道馆","Violet Gym":"桔梗道馆","Route 32":"32号道路","Ruines d'Alpha":"阿露福遗迹","Ruins of Alph":"阿露福遗迹","Caves Jumelles":"连接洞窟","Union Cave":"连接洞窟","Route 33":"33号道路","Écorcia":"桧皮镇","Azalea Town":"桧皮镇","Puits Ramoloss":"呆呆兽之井","Slowpoke Well":"呆呆兽之井","Arène d'Écorcia":"桧皮道馆","Azalea Gym":"桧皮道馆","Bois aux Chênes":"桐树林","Ilex Forest":"桐树林","Route 34":"34号道路","Pension de la Route 34":"34号道路培育屋","Route 34 Day Care":"34号道路培育屋","Doublonville":"满金市","Goldenrod City":"满金市","Maison de Léo":"正辉的家","Bill's House":"正辉的家","Route 35":"35号道路","Arène de Doublonville":"满金道馆","Goldenrod Gym":"满金道馆","Parc Naturel":"自然公园","National Park":"自然公园","Route 36":"36号道路","Route 37":"37号道路","Rosalia":"圆朱市","Ecruteak City":"圆朱市","Tour Cendrée":"烧焦塔","Burned Tower":"烧焦塔","Théâtre de Rosalia":"圆朱歌舞练场","Ecruteak Dance Theater":"圆朱歌舞练场","Arène de Rosalia":"圆朱道馆","Ecruteak Gym":"圆朱道馆","Route 38":"38号道路","Route 39":"39号道路","Oliville":"浅葱市","Olivine City":"浅葱市","Routes 40-41":"40-41号道路","Irisia":"湛蓝市","Cianwood City":"湛蓝市","Maison d'Irisia":"湛蓝市的民宅","Cianwood House":"湛蓝市的民宅","Arène d'Irisia":"湛蓝道馆","Cianwood Gym":"湛蓝道馆","Îles Tourbillon":"漩涡列岛","Whirl Islands":"漩涡列岛","Phare d'Oliville":"浅葱灯塔","Glitter Lighthouse":"浅葱灯塔","Arène d'Oliville":"浅葱道馆","Olivine Gym":"浅葱道馆","Route 42":"42号道路","Mont Creuset":"擂钵山","Mt. Mortar":"擂钵山","Acajou":"卡吉镇","Mahogany Town":"卡吉镇","Route 43":"43号道路","Lac Colère":"愤怒之湖","Lake of Rage":"愤怒之湖","Repaire Rocket B2":"火箭队基地B2","Rocket Hideout B2F":"火箭队基地B2","Arène d'Acajou":"卡吉道馆","Mahogany Gym":"卡吉道馆","Sous-sol":"地下室","Basement":"地下室","Tour Radio":"广播塔","Radio Tower":"广播塔","Tour Radio 5F":"广播塔5楼","Radio Tower 5F":"广播塔5楼","Route 44":"44号道路","Route de Glace":"冰之小径","Ice Path":"冰之小径","Ébènelle":"烟墨市","Blackthorn City":"烟墨市","Routes 45-46":"45-46号道路","Antre du Dragon":"龙之洞","Dragon's Den":"龙之洞","Arène d'Ébènelle":"烟墨道馆","Blackthorn Gym":"烟墨道馆","Route 26":"26号道路","Route 27":"27号道路","Route 28":"28号道路","Mont Argenté":"白银山","Mt. Silver":"白银山","Sommet":"山顶","Summit":"山顶","Sommet du Mont Argenté":"白银山山顶","Mt. Silver Summit":"白银山山顶","Labo du Prof. Seko":"小田卷博士的研究所","Professor Birch's Lab":"小田卷博士的研究所","Bourg-en-Vol":"未白镇","Littleroot Town":"未白镇","Route 101":"101号道路","Rosyères":"古辰镇","Oldale Town":"古辰镇","Routes 102-103":"102-103号道路","Clémenti-Ville":"橙华市","Petalburg City":"橙华市","Route 104":"104号道路","Bois Clémenti":"橙华森林","Petalburg Woods":"橙华森林","Mérouville":"卡那兹市","Rustboro City":"卡那兹市","Arène de Mérouville":"卡那兹道馆","Rustboro Gym":"卡那兹道馆","Route 116":"116号道路","Tunnel Mérazon":"卡绿隧道","Rusturf Tunnel":"卡绿隧道","Routes 105-106":"105-106号道路","Myokara":"武斗镇","Dewford Town":"武斗镇","Grotte Granite":"石之洞窟","Granite Cave":"石之洞窟","Arène de Myokara":"武斗道馆","Dewford Gym":"武斗道馆","Routes 107-108":"107-108号道路","Épave":"弃船","Abandoned Ship":"弃船","Route 109":"109号道路","Poivressel":"凯那市","Slateport City":"凯那市","Musée Océanographique":"海洋博物馆","Oceanic Museum":"海洋博物馆","Route 110":"110号道路","Lavandia":"紫堇市","Mauville City":"紫堇市","Arène de Lavandia":"紫堇道馆","Mauville Gym":"紫堇道馆","Route 117":"117号道路","Vergazon":"绿荫镇","Verdanturf Town":"绿荫镇","Route 112":"112号道路","Chemin Ardent":"火焰小径","Fiery Path":"火焰小径","Route 113":"113号道路","Autéquia":"秋叶镇","Fallarbor Town":"秋叶镇","Sentier Sinuroc":"凹凸山道","Jagged Pass":"凹凸山道","Vermilava":"釜炎镇","Lavaridge Town":"釜炎镇","Arène de Vermilava":"釜炎道馆","Lavaridge Gym":"釜炎道馆","Route 114":"114号道路","Chutes Météore":"流星瀑布","Meteor Falls":"流星瀑布","Mont Chimnée":"烟囱山","Mt. Chimney":"烟囱山","Désert de la Route 111":"111号道路沙漠","Route 111 Desert":"111号道路沙漠","Tour Mirage":"幻影之塔","Mirage Tower":"幻影之塔","New Lavandia":"新紫堇","New Mauville":"新紫堇","Devon SARL":"得文公司","Devon Corporation":"得文公司","Arène de Clémenti-Ville":"橙华道馆","Petalburg Gym":"橙华道馆","Route 118":"118号道路","Route 123":"123号道路","Route 119":"119号道路","Institut Météo":"天气研究所","Weather Institute":"天气研究所","Route 120":"120号道路","Cimetronelle":"茵郁市","Fortree City":"茵郁市","Arène de Cimetronelle":"茵郁道馆","Fortree Gym":"茵郁道馆","Route 121":"121号道路","Nénucrique":"水静市","Lilycove City":"水静市","Route 122":"122号道路","Mont Mémoria":"送神山","Mt. Pyre":"送神山","Sommet du Mont Mémoria":"送神山山顶","Mt. Pyre Summit":"送神山山顶","Planque Aqua":"海洋队基地","Aqua Hideout":"海洋队基地","Route 124":"124号道路","Algatia":"绿岭市","Mossdeep City":"绿岭市","Maison de Pierre Rochard":"大吾的家","Steven's House":"大吾的家","Route 125":"125号道路","Grotte Tréfonds":"浅滩洞穴","Shoal Cave":"浅滩洞穴","Salle de glace":"冰之间","Ice Room":"冰之间","Centre Spatial":"宇宙中心","Space Center":"宇宙中心","Arène d'Algatia":"绿岭道馆","Mossdeep Gym":"绿岭道馆","Planque Magma":"熔岩队基地","Magma Hideout":"熔岩队基地","Route 128":"128号道路","Fonds marins":"海底","Seafloor":"海底","Caverne Fondmer":"海底洞窟","Seafloor Cavern":"海底洞窟","Route 126":"126号道路","Grotte Origine":"觉醒祠堂","Cave of Origin":"觉醒祠堂","Route 127":"127号道路","Routes 129-131":"129-131号道路","Pacifiville":"暮水镇","Pacifidlog Town":"暮水镇","Routes 132-134":"132-134号道路","Atalanopolis":"琉璃市","Sootopolis City":"琉璃市","Arène d'Atalanopolis":"琉璃道馆","Sootopolis Gym":"琉璃道馆","Éternara":"彩幽市","Ever Grande City":"彩幽市","Ligue Pokémon":"宝可梦联盟","Pokémon League":"宝可梦联盟","Lac Vérité":"心齐湖","Lake Verity":"心齐湖","Bonaugure":"双叶镇","Twinleaf Town":"双叶镇","Route 201":"201号道路","Littorella":"真砂镇","Sandgem Town":"真砂镇","Route 202":"202号道路","Féli-Cité":"祝庆市","Jubilife City":"祝庆市","Route 203":"203号道路","Entrée de Charbourg":"黑金闸口","Oreburgh Gate":"黑金闸口","Charbourg":"黑金市","Oreburgh City":"黑金市","Mine de Charbourg":"黑金炭坑","Oreburgh Mine":"黑金炭坑","Musée Minier de Charbourg":"黑金炭坑博物馆","Oreburgh Mining Museum":"黑金炭坑博物馆","Arène de Charbourg":"黑金道馆","Oreburgh Gym":"黑金道馆","Route 204":"204号道路","Floraville":"花苑镇","Floaroma Town":"花苑镇","Pré de Floraville":"花苑花田","Floaroma Meadow":"花苑花田","Route 205 (sud)":"205号道路（南）","Route 205 (south)":"205号道路（南）","Les Éoliennes":"山谷发电厂","Valley Windworks":"山谷发电厂","Forêt Vestigion":"百代森林","Eterna Forest":"百代森林","Vieux Château":"森之洋馆","Old Chateau":"森之洋馆","Télé du Vieux Château":"森之洋馆的电视","Old Chateau TV":"森之洋馆的电视","Route 205 (est)":"205号道路（东）","Route 205 (east)":"205号道路（东）","Vestigion":"百代市","Eterna City":"百代市","Bâtiment Galaxie de Vestigion":"银河百代大楼","Galactic Eterna Building":"银河百代大楼","Arène de Vestigion":"百代道馆","Eterna Gym":"百代道馆","Route 206":"206号道路","Grotte Revêche":"迷幻洞窟","Wayward Cave":"迷幻洞窟","Route 207":"207号道路","Mont Couronné":"天冠山","Mt. Coronet":"天冠山","Route 208":"208号道路","Unionpolis":"家缘市","Hearthome City":"家缘市","Square Paisible":"互动广场","Amity Square":"互动广场","Arène d'Unionpolis":"家缘道馆","Hearthome Gym":"家缘道馆","Route 209":"209号道路","Tour Perdue":"迷失塔","Lost Tower":"迷失塔","Tour Sacrée":"灵魂之塔","Hallowed Tower":"灵魂之塔","Bonville":"随意镇","Solaceon Town":"随意镇","Ruines de Bonville":"随意遗迹","Solaceon Ruins":"随意遗迹","Route 210 (sud)":"210号道路（南）","Route 210 (south)":"210号道路（南）","Route 215":"215号道路","Voilaroc":"帷幕市","Veilstone City":"帷幕市","Arène de Voilaroc":"帷幕道馆","Veilstone Gym":"帷幕道馆","Hangar Galaxie":"银河仓库","Galactic Warehouse":"银河仓库","Route 214":"214号道路","Tunnel du Ruinemaniac":"遗迹迷隧道","Maniac Tunnel":"遗迹迷隧道","Hôtel Grand Lac":"湖畔大饭店","Hotel Grand Lake":"湖畔大饭店","Rive du Lac Courage":"立志湖畔","Valor Lakefront":"立志湖畔","Route 213":"213号道路","Verchamps":"野原市","Pastoria City":"野原市","Grand Marais":"大湿地","Great Marsh":"大湿地","Route 212 (sud)":"212号道路（南）","Route 212 (south)":"212号道路（南）","Jardin Trophée":"自豪的后院","Trophy Garden":"自豪的后院","Route 212 (nord)":"212号道路（北）","Route 212 (north)":"212号道路（北）","Arène de Verchamps":"野原道馆","Pastoria Gym":"野原道馆","Route 210 (nord)":"210号道路（北）","Route 210 (north)":"210号道路（北）","Célestia":"神和镇","Celestic Town":"神和镇","Route 211":"211号道路","Mont Couronné (Route 211)":"天冠山（211号道路）","Mt. Coronet (Route 211)":"天冠山（211号道路）","Route 218":"218号道路","Joliberges":"水脉市","Canalave City":"水脉市","Arène de Joliberges":"水脉道馆","Canalave Gym":"水脉道馆","Rivage de l'Île de Fer":"钢铁岛海岸","Iron Island Shore":"钢铁岛海岸","Île de Fer":"钢铁岛","Iron Island":"钢铁岛","Lac Courage asséché":"干涸的立志湖","Drained Lake Valor":"干涸的立志湖","Mont Couronné (Route 216)":"天冠山（216号道路）","Mt. Coronet (Route 216)":"天冠山（216号道路）","Route 216":"216号道路","Route 217":"217号道路","Frimapic":"雪峰市","Snowpoint City":"雪峰市","Rive du Lac Savoir":"睿智湖畔","Acuity Lakefront":"睿智湖畔","Lac Savoir":"睿智湖","Lake Acuity":"睿智湖","Arène de Frimapic":"雪峰道馆","Snowpoint Gym":"雪峰道馆","QG Galaxie":"银河队基地","Galactic HQ":"银河队基地","Mont Couronné enneigé":"积雪的天冠山","Snowy Mt. Coronet":"积雪的天冠山","Colonnes Lances":"枪之柱","Spear Pillar":"枪之柱","Source Adieu":"送行之泉","Sendoff Spring":"送行之泉","Monde Distorsion":"毁坏的世界","Distortion World":"毁坏的世界","Route 219":"219号道路","Chenal 220":"220号水路","Sea Route 220":"220号水路","Route 221":"221号道路","Route 222":"222号道路","Rivamar":"滨海市","Sunyshore City":"滨海市","Arène de Rivamar":"滨海道馆","Sunyshore Gym":"滨海道馆","Chenal 223":"223号水路","Sea Route 223":"223号水路","Aire de Combat":"战斗区","Fight Area":"战斗区","Route 225":"225号道路","Chenal 226":"226号水路","Sea Route 226":"226号水路","Route 227":"227号道路","Aire de Survie":"生存区","Survival Area":"生存区","Route 228":"228号道路","Mont Abrupt":"严酷山","Stark Mountain":"严酷山","Renouet":"鹿子镇","Nuvema Town":"鹿子镇","Arabelle":"唐草镇","Accumula Town":"唐草镇","Ogoesse":"三曜市","Striaton City":"三曜市","Vestiges du Rêve":"梦的遗址","Dreamyard":"梦的遗址","Arène d'Ogoesse":"三曜道馆","Striaton Gym":"三曜道馆","Veine Souterraine":"泉源洞穴","Wellspring Cave":"泉源洞穴","Route 3 (est)":"3号道路（东）","Route 3 (east)":"3号道路（东）","Maillard":"七宝市","Nacrene City":"七宝市","Musée de Maillard":"七宝博物馆","Nacrene Museum":"七宝博物馆","Arène de Maillard":"七宝道馆","Nacrene Gym":"七宝道馆","Forêt d'Empoigne":"矢车森林","Pinwheel Forest":"矢车森林","Forêt d'Empoigne (est)":"矢车森林（东）","Pinwheel Forest (east)":"矢车森林（东）","Pont Sagiciel":"天箭桥","Skyarrow Bridge":"天箭桥","Volucité":"飞云市","Castelia City":"飞云市","Arène de Volucité":"飞云道馆","Castelia Gym":"飞云道馆","Désert Délassant":"荒野名胜区","Desert Resort":"荒野名胜区","Château Enfoui":"古代城","Relic Castle":"古代城","Route 4 (nord)":"4号道路（北）","Route 4 (north)":"4号道路（北）","Méanville":"雷文市","Nimbasa City":"雷文市","Route 16":"16号道路","Arène de Méanville":"雷文道馆","Nimbasa Gym":"雷文道馆","Pont Yoneuve":"帆巴吊桥","Driftveil Drawbridge":"帆巴吊桥","Port Yoneuve":"帆巴市","Driftveil City":"帆巴市","Hangar Frigorifique":"冷冻仓库","Cold Storage":"冷冻仓库","Arène de Port Yoneuve":"帆巴道馆","Driftveil Gym":"帆巴道馆","Route 6 (nord)":"6号道路（北）","Route 6 (north)":"6号道路（北）","Grotte Électrolithe":"电气石洞穴","Chargestone Cave":"电气石洞穴","Grotte Parsemille":"吹寄洞穴","Mistralton Cave":"吹寄洞穴","Parsemille":"吹寄市","Mistralton City":"吹寄市","Arène de Parsemille":"吹寄道馆","Mistralton Gym":"吹寄道馆","Tour des Cieux":"天堂之塔","Celestial Tower":"天堂之塔","Route 7 (nord)":"7号道路（北）","Route 7 (north)":"7号道路（北）","Mont Foré":"罗斯山","Twist Mountain":"罗斯山","Flocombe":"雪花市","Icirrus City":"雪花市","Arène de Flocombe":"雪花道馆","Icirrus Gym":"雪花道馆","Tourbière Flocombe":"雪花湿地","Moor of Icirrus":"雪花湿地","Tour Dragospire":"龙螺旋之塔","Dragonspiral Tower":"龙螺旋之塔","Route 9 (est)":"9号道路（东）","Route 9 (east)":"9号道路（东）","Janusia":"双龙市","Opelucid City":"双龙市","Arène de Janusia":"双龙道馆","Opelucid Gym":"双龙道馆","Palais de N":"N的城堡","N's Castle":"N的城堡","Pont du Hameau":"村庄桥","Village Bridge":"村庄桥","Route 13":"13号道路","Vaguelone":"涟漪镇","Undella Town":"涟漪镇","Baie Vaguelone":"涟漪湾","Undella Bay":"涟漪湾","Route 14":"14号道路","Entrelasque":"笼目镇","Lacunosa Town":"笼目镇","Route 15":"15号道路","Forêt Blanche":"白森林","White Forest":"白森林","Ville Noire":"黑色市","Black City":"黑色市","Bois des Illusions":"迷幻森林","Lostlorn Forest":"迷幻森林","Grotte Cyclopéenne":"巨人洞窟","Giant Chasm":"巨人洞窟","Badge Roche":"灰色徽章","Boulder Badge":"灰色徽章","Badge Cascade":"蓝色徽章","Cascade Badge":"蓝色徽章","Badge Foudre":"橙色徽章","Thunder Badge":"橙色徽章","Badge Prisme":"彩虹徽章","Rainbow Badge":"彩虹徽章","Badge Âme":"粉红徽章","Soul Badge":"粉红徽章","Badge Marais":"金色徽章","Marsh Badge":"金色徽章","Badge Volcan":"深红徽章","Volcano Badge":"深红徽章","Badge Terre":"绿色徽章","Earth Badge":"绿色徽章","Conseil 4 : Olga":"四天王：科拿","Elite Four: Lorelei":"四天王：科拿","Conseil 4 : Aldo":"四天王：希巴","Elite Four: Bruno":"四天王：希巴","Conseil 4 : Agatha":"四天王：菊子","Elite Four: Agatha":"四天王：菊子","Conseil 4 : Peter":"四天王：阿渡","Elite Four: Lance":"四天王：阿渡","Maître de la Ligue":"联盟冠军","League Champion":"联盟冠军","Badge Zéphyr":"飞翼徽章","Zephyr Badge":"飞翼徽章","Badge Essaim":"昆虫徽章","Hive Badge":"昆虫徽章","Badge Plaine":"平原徽章","Plain Badge":"平原徽章","Badge Brume":"雾徽章","Fog Badge":"雾徽章","Badge Choc":"冲击徽章","Storm Badge":"冲击徽章","Badge Minéral":"钢铁徽章","Mineral Badge":"钢铁徽章","Badge Glacier":"冰河徽章","Glacier Badge":"冰河徽章","Badge Lever":"升龙徽章","Rising Badge":"升龙徽章","Conseil 4 : Clément":"四天王：一树","Elite Four: Will":"四天王：一树","Conseil 4 : Koga":"四天王：阿桔","Elite Four: Koga":"四天王：阿桔","Conseil 4 : Marion":"四天王：梨花","Elite Four: Karen":"四天王：梨花","Badge Roche (Hoenn)":"原石徽章","Stone Badge":"原石徽章","Badge Poing":"拳头徽章","Knuckle Badge":"拳头徽章","Badge Dynamo":"发电徽章","Dynamo Badge":"发电徽章","Badge Chaleur":"热量徽章","Heat Badge":"热量徽章","Badge Balance":"平衡徽章","Balance Badge":"平衡徽章","Badge Plume":"羽毛徽章","Feather Badge":"羽毛徽章","Badge Esprit":"心灵徽章","Mind Badge":"心灵徽章","La crise":"危机","The Crisis":"危机","Badge Pluie":"雨滴徽章","Rain Badge":"雨滴徽章","Conseil 4 : Damien":"四天王：花月","Elite Four: Sidney":"四天王：花月","Conseil 4 : Spectra":"四天王：芙蓉","Elite Four: Phoebe":"四天王：芙蓉","Conseil 4 : Glacia":"四天王：波妮","Elite Four: Glacia":"四天王：波妮","Conseil 4 : Aragon":"四天王：源治","Elite Four: Drake":"四天王：源治","Badge Charbon":"煤炭徽章","Coal Badge":"煤炭徽章","Badge Forêt":"森林徽章","Forest Badge":"森林徽章","Badge Fantôme":"遗迹徽章","Relic Badge":"遗迹徽章","Badge Pavé":"铺石徽章","Cobble Badge":"铺石徽章","Badge Palustre":"湿地徽章","Fen Badge":"湿地徽章","Badge Mine":"矿山徽章","Mine Badge":"矿山徽章","Les Lacs":"三座湖","The Lakes":"三座湖","Badge Glaçon":"冰河徽章","Icicle Badge":"冰河徽章","Badge Phare":"灯塔徽章","Beacon Badge":"灯塔徽章","Conseil 4 : Aaron":"四天王：阿柳","Elite Four: Aaron":"四天王：阿柳","Conseil 4 : Terry":"四天王：菊野","Elite Four: Bertha":"四天王：菊野","Conseil 4 : Adrien":"四天王：大叶","Elite Four: Flint":"四天王：大叶","Conseil 4 : Lucio":"四天王：悟松","Elite Four: Lucian":"四天王：悟松","Badge Triple":"三元徽章","Trio Badge":"三元徽章","Badge Basique":"基础徽章","Basic Badge":"基础徽章","Badge Élytre":"甲虫徽章","Insect Badge":"甲虫徽章","Badge Volt":"伏特徽章","Bolt Badge":"伏特徽章","Badge Sismique":"震动徽章","Quake Badge":"震动徽章","Badge Jet":"喷射徽章","Jet Badge":"喷射徽章","Badge Stalactite":"冰柱徽章","Freeze Badge":"冰柱徽章","Badge Mythe":"传说徽章","Legend Badge":"传说徽章","Conseil 4 : Anis":"四天王：婉龙","Elite Four: Shauntal":"四天王：婉龙","Conseil 4 : Pieris":"四天王：越橘","Elite Four: Grimsley":"四天王：越橘","Conseil 4 : Percila":"四天王：嘉德丽雅","Elite Four: Caitlin":"四天王：嘉德丽雅","Conseil 4 : Kunz":"四天王：连武","Elite Four: Marshal":"四天王：连武","Ghetis":"魁奇思","Ghetsis":"魁奇思","Bourg Croquis":"朝香镇","Vaniville Town":"朝香镇","Quarellis":"名水镇","Aquacorde Town":"名水镇","Forêt de Neuvartault":"白檀森林","Santalune Forest":"白檀森林","Neuvartault":"白檀市","Santalune City":"白檀市","Arène de Neuvartault":"白檀道馆","Santalune Gym":"白檀道馆","Badge Coléoptère":"虫虫徽章","Bug Badge":"虫虫徽章","Illumis":"密阿雷市","Lumiose City":"密阿雷市","Labo Platane":"布拉塔诺博士的研究所","Professor Sycamore's Lab":"布拉塔诺博士的研究所","Illumis (Avenue)":"密阿雷市（大道）","Lumiose City (Boulevard)":"密阿雷市（大道）","Illumis (Tour Prismatique)":"密阿雷市（棱镜塔）","Lumiose City (Prism Tower)":"密阿雷市（棱镜塔）","Fort-Vanitas":"古木镇","Camphrier Town":"古木镇","Palais Chaydeuvre":"巴尔法姆香殿","Parfum Palace":"巴尔法姆香殿","Cave Connecterre":"串连地洞","Connecting Cave":"串连地洞","Roche-sur-Gliffe":"古香镇","Ambrette Town":"古香镇","Grotte Étincelante":"闪耀洞窟","Glittering Cave":"闪耀洞窟","Relifac-le-Haut":"遥香市","Cyllage City":"遥香市","Arène de Relifac-le-Haut":"遥香道馆","Cyllage Gym":"遥香道馆","Badge Mur":"岩壁徽章","Cliff Badge":"岩壁徽章","Cromlac’h":"石香镇","Geosenge Town":"石香镇","Grotte Miroitante":"镜穴","Reflection Cave":"镜穴","Yantreizh":"娑罗市","Shalour City":"娑罗市","Arène de Yantreizh":"娑罗道馆","Shalour Gym":"娑罗道馆","Badge Lutte":"战斗徽章","Rumble Badge":"战斗徽章","Tour Maîtrise":"精练之塔","Tower of Mastery":"精练之塔","Baie Azur":"蔚蓝湾","Azure Bay":"蔚蓝湾","Port Tempères":"比翼市","Coumarine City":"比翼市","Arène de Port Tempères":"比翼道馆","Coumarine Gym":"比翼道馆","Badge Végétal":"植物徽章","Plant Badge":"植物徽章","Route 13 (nord)":"13号道路（北）","Route 13 (north)":"13号道路（北）","Centrale de Kalos":"卡洛斯发电厂","Kalos Power Plant":"卡洛斯发电厂","Arène d'Illumis":"密阿雷道馆","Lumiose Gym":"密阿雷道馆","Badge Tension":"电压徽章","Voltage Badge":"电压徽章","Romant-sous-Bois":"香薰市","Laverre City":"香薰市","Usine de Poké Balls":"精灵球工厂","Poké Ball Factory":"精灵球工厂","Arène de Romant-sous-Bois":"香薰道馆","Laverre Gym":"香薰道馆","Badge Nymphe":"妖精徽章","Fairy Badge":"妖精徽章","Hôtel Désolation":"荒废酒店","Lost Hotel":"荒废酒店","La Frescale":"连理镇","Dendemille Town":"连理镇","Caverne Gelée":"冰结洞窟","Frost Cavern":"冰结洞窟","Route 17":"17号道路","Flusselles":"百刻市","Anistar City":"百刻市","Arène de Flusselles":"百刻道馆","Anistar Gym":"百刻道馆","Badge Psychisme":"超能徽章","Psychic Badge":"超能徽章","Labos Lysandre":"弗拉达利研究所","Lysandre Labs":"弗拉达利研究所","Repaire Team Flare":"闪焰队秘密基地","Team Flare Secret HQ":"闪焰队秘密基地","Repaire Team Flare (fond)":"闪焰队秘密基地（深处）","Team Flare Secret HQ (depths)":"闪焰队秘密基地（深处）","Team Flare":"闪焰队","Route 18":"18号道路","Mozheim":"风絮镇","Couriway Town":"风絮镇","Route 19":"19号道路","Route 19 (ouest)":"19号道路（西）","Route 19 (west)":"19号道路（西）","Auffrac-les-Congères":"映雪市","Snowbelle City":"映雪市","Arène d'Auffrac-les-Congères":"映雪道馆","Snowbelle Gym":"映雪道馆","Badge Iceberg":"冰山徽章","Iceberg Badge":"冰山徽章","Route 20":"20号道路","Village Pokémon":"宝可梦村","Pokémon Village":"宝可梦村","Route Victoire (sommet)":"冠军之路（山顶）","Victory Road (summit)":"冠军之路（山顶）","Conseil 4 : Malva":"四天王：帕琦拉","Elite Four: Malva":"四天王：帕琦拉","Conseil 4 : Narcisse":"四天王：志米","Elite Four: Siebold":"四天王：志米","Conseil 4 : Thyméo":"四天王：雁铠","Elite Four: Wikstrom":"四天王：雁铠","Conseil 4 : Dracéna":"四天王：朵拉塞娜","Elite Four: Drasna":"四天王：朵拉塞娜","Salle du Maître":"冠军之间","Champion's Room":"冠军之间","Batisques":"奇楠市","Kiloude City":"奇楠市","Maison de Combat":"对战屋","Battle Maison":"对战屋","Safari des Amis":"朋友狩猎","Friend Safari":"朋友狩猎","Grotte Coda":"终结洞窟","Terminus Cave":"终结洞窟","Grotte Coda (fond)":"终结洞窟（深处）","Terminus Cave (depths)":"终结洞窟（深处）","Après la Ligue":"打败联盟后","After the League":"打败联盟后","Caverne Azurée":"华蓝洞窟","Cerulean Cave":"华蓝洞窟","Tour Ferraille":"锡之塔","Tin Tower":"锡之塔","Grotte Ardente":"炽热洞窟","Blazing Cave":"炽热洞窟","Île Lointaine":"遥远的孤岛","Faraway Island":"遥远的孤岛","Tour Carillon":"铃铛塔","Bell Tower":"铃铛塔","Ruines du Désert":"沙漠遗迹","Desert Ruins":"沙漠遗迹","Grotte de l'Île":"小岛横穴","Island Cave":"小岛横穴","Tombeau Antique":"古代墓穴","Ancient Tomb":"古代墓穴","Grotte Terra":"大地洞穴","Terra Cave":"大地洞穴","Grotte Marine":"海洋洞穴","Marine Cave":"海洋洞穴","Sommet des Vœux":"许愿山顶","Wishing Summit":"许愿山顶","Île Aurore":"诞生之岛","Birth Island":"诞生之岛","Caverne Savoir":"睿智洞窟","Acuity Cavern":"睿智洞窟","Caverne Courage":"立志洞窟","Valor Cavern":"立志洞窟","Grotte Retour":"归途洞窟","Turnback Cave":"归途洞窟","Cœur du Mont Abrupt":"严酷山深处","Heart of Stark Mountain":"严酷山深处","Temple de Frimapic":"雪峰神殿","Snowpoint Temple":"雪峰神殿","Salle Épreuve":"试练之室","Trial Chamber":"试练之室","Labo P2":"P2实验室","P2 Laboratory":"P2实验室","Île Liberté":"自由庭园岛","Liberty Garden":"自由庭园岛","Théâtre de Méanville":"雷文市音乐剧剧场","Nimbasa City Musical Theater":"雷文市音乐剧剧场","Autel Abondance":"丰饶之祠","Abundant Shrine":"丰饶之祠","Île Pleine Lune":"满月岛","Fullmoon Island":"满月岛","Île Nouvellune":"新月岛","Newmoon Island":"新月岛","Paradis Fleuri":"花之乐园","Flower Paradise":"花之乐园","Pilier Céleste":"天空柱","Sky Pillar":"天空柱","Salle Originelle":"起始之间","Hall of Origin":"起始之间","Île du Sud":"南方孤岛","Southern Island":"南方孤岛","Caverne Vérité":"心齐洞窟","Verity Cavern":"心齐洞窟"};
  const FORM_TYPE = { Normal:'normal', Combat:'fighting', Vol:'flying', Poison:'poison', Sol:'ground', Roche:'rock', Insecte:'bug', Spectre:'ghost', Acier:'steel', Feu:'fire', Eau:'water', Plante:'grass', 'Électrik':'electric', Psy:'psychic', Glace:'ice', Dragon:'dragon', 'Ténèbres':'dark', 'Fée':'fairy' };
  const zhFormName = f => {
    if (!f) return f;
    const tk = FORM_TYPE[f];
    if (tk) return ZH_TYPES[tk] || f;
    const live = window.I18N && window.I18N['zh-Hans'];
    return (live && live[f]) || ZH_FORM[f] || ZH_FORM[englishText(f)] || englishText(f) || f;
  };
  const FORM_AFFIX = {
    'Méga': ['超级', ''], 'Mega': ['超级', ''],
    'Méga X': ['超级', 'X'], 'Mega X': ['超级', 'X'], 'Mega-X': ['超级', 'X'],
    'Méga Y': ['超级', 'Y'], 'Mega Y': ['超级', 'Y'], 'Mega-Y': ['超级', 'Y'],
    'Primo': ['原始', ''], 'Primal': ['原始', ''],
    'Troizépi': ['刺刺耳', ''], 'Spiky-eared': ['刺刺耳', ''], 'Spiky-Eared': ['刺刺耳', ''],
  };
  function zhFormOf(baseZh, form) {
    if (!form) return baseZh || '';
    if (!baseZh) return zhFormName(form);
    const af = FORM_AFFIX[form] || FORM_AFFIX[englishText(form)];
    if (af) return af[0] + baseZh + af[1];
    const label = zhFormName(form);
    if (label && label !== form && label.includes(baseZh)) return label;
    return baseZh + '·' + label;
  }
  const zhZoneName = z => {
    if (!z) return z;
    const live = window.I18N && window.I18N['zh-Hans'];
    return (live && live[z]) || ZH_ZONE[z] || ZH_ZONE[englishText(z)] || englishText(z) || z;
  };
  const ZH_COND = {"sun":"大晴天","rain":"下雨","storm":"雷暴雨","fog":"起雾","snow":"下雪","blizzard":"暴雪","ash":"火山灰","breeze":"微风","gale":"阵风","hail":"冰雹","sand":"沙暴","wind":"刮风","heat":"酷热","cold":"严寒","mist":"薄雾","cloud":"多云","clear":"晴朗","morning":"清晨","day":"白天","night":"夜晚","dawn":"黎明","dusk":"黄昏","spring":"春季","summer":"夏季","autumn":"秋季","winter":"冬季"};
  const ZH_WHY = {"rest":"服务器限速休息中","gap":"重启间隔等待","gone":"目标已消失","timer":"放置计时结束","moved":"目标已移动","event":"特殊事件进行中","battle":"战斗进行中","button":"按钮未找到","row":"章节行未找到","map":"地图不可用","verify":"校验失败","aborted":"已中止"};
  const ZH_LOOP = {"Legend Badge":"传说徽章","Kanto League":"关都联盟","Giant Chasm":"巨大洞穴","Kanto Victory Road":"关都冠军之路","Freeze Badge":"冰冻徽章","Balance Badge":"平衡徽章","Trio Badge":"三元徽章"};
  const ZH_STATUS = {idle:'待机',restarting:'重启中',waiting:'等待中',fighting:'战斗中',missed:'未捕获',retarget:'重新定位',watching:'观察中',caught:'已捕获',stopped:'已停止',done:'完成','resting (server pacing)':'休息中（服务器限速）'};
  const zhStatus = s => ZH_STATUS[s] || s;
  const zhCond = k => ZH_COND[k] || k;
  const zhTypes = arr => (arr || []).map(t => ZH_TYPES[t] || t).join('/');
  const zhWhy = w => ZH_WHY[w] || w;
  const zhLoop = l => ZH_LOOP[l] || l;
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  }
  function i18n() {
    const data = window.I18N_DATA || {};
    return Object.values(data)[0] || null;
  }
  function englishData() {
    return (window.I18N_DATA || {}).en || null;
  }
  const LOAD_TRY_MAX = 4, LOAD_TRY_GAP_MS = 15000;
  const loadTry = { data: { tries: 0, at: Date.now() } };
  const loadBusy = k => k === 'data' ? !!state.loading : loadTry[k].busy;
  const loadDue = (k, now = Date.now()) => !loadBusy(k) && loadTry[k].tries < LOAD_TRY_MAX
    && now - loadTry[k].at >= LOAD_TRY_GAP_MS;
  let retryBusy = false;
  async function retryLoads(force) {
    if (retryBusy) return null;
    if (state.engine) return null;
    if (!force && !loadDue('data')) return null;
    retryBusy = true;
    state.retryNote = '重试中…';
    refreshUi();
    const done = [];
    const run = async (k, have, fn, label) => {
      if (!force) loadTry[k].tries++;
      await fn();
      loadTry[k].at = Date.now();
      done.push(label + (have() ? '已就绪' : '仍未取到'));
    };
    try {
      await run('data', () => !!state.engine, () => ensureData(!!force), '数据表');
    } catch (e) { logError('loads: retry', e); }
    finally { retryBusy = false; }
    state.retryNote = done.length ? done.join(' · ') : '等下一次自动重试';
    log('info', 'loads: retry', state.retryNote);
    refreshUi();
    return state.retryNote;
  }
  const loadsMissing = () => !state.engine;
  function displayName(id) {
    const zh = ZH_SPECIES[id];
    if (zh) return zh;
    const form = state.data?.forms?.[id];
    if (form && ZH_SPECIES[form.base]) return zhFormOf(ZH_SPECIES[form.base], form.form);
    const en = englishData()?.pokemon?.[id];
    const name = Array.isArray(en) ? en[0] : en;
    if (name) return name;
    const lang = i18n();
    const n = lang?.pokemon?.[id];
    return (Array.isArray(n) ? n[0] : n) || state.data?.species?.[id]?.name || ('#' + id);
  }
  function displayMove(key) {
    const zh = ZH_MOVES[key];
    if (zh) return zh;
    const en = englishData()?.moves?.[key];
    const name = Array.isArray(en) ? en[0] : en;
    if (name) return name;
    const lang = i18n();
    const n = lang?.moves?.[key];
    return (Array.isArray(n) ? n[0] : n) || state.data?.moves?.[key]?.name || key;
  }
  function displayItem(id) {
    const zh = ZH_ITEMS[id];
    if (zh) return zh;
    const fr = state.data?.itemNames?.[id];
    const en = englishData()?.items?.[id];
    const map = window.I18N?.en || window.I18n?.en;
    return en || (fr && map?.[fr]) || fr || id;
  }
  const englishText = s => (window.I18N?.en || window.I18n?.en)?.[s] || s;
  const legendZones = () => (state.legends?.zones || []);
  function legendZone() {
    const mr = state.legMraid;
    if (mr && String(mr.id) === String(state.legBoss)) return mr;
    const mega = (state.legends?.megas || []).find(z => String(z.id) === String(state.legBoss));
    if (mega) { state.legBoss = String(mega.id); return state.legMcap ? { ...mega, mcap: true } : mega; }
    const zones = legendZones().filter(z => z.region === state.legRegion);
    if (!zones.length) return null;
    const cur = zones.find(z => String(z.id) === String(state.legBoss)) || zones[0];
    state.legBoss = String(cur.id);
    return cur;
  }
  let legendInfoCache = { key: '', html: '' };
  function legendInfo() {
    const zone = legendZone();
    if (!zone || !state.engine) return '';
    const key = zone.id + '|' + state.legTier + '|' + (lastRaw || '');
    if (legendInfoCache.key === key) return legendInfoCache.html;
    const started = Date.now();
    const save = readSave();
    const cands = save ? projectCandidates(state.engine, state.data, save, state.events?.cap ?? 100, { anyRegion: true, branches: false }) : [];
    const boss = legendBoss(zone, state.legTier, cands, state.engine, state.data);
    if (!boss) return '';
    const dmg = cands.length ? Math.round(cands.reduce((a, c) => a + boss.damageTo(c.proj), 0) / cands.length) : 0;
    const html = `${esc(displayName(zone.id))} · ${zhTypes(boss.types)} · ${Math.round(boss.hp).toLocaleString('en-US')} HP · 每回合 ~${dmg} 伤害`
      + (zone.burst ? ` · ${esc(displayMove(zone.burst))}` : '')
      + (state.legTier ? ` · 精英 ${state.legTier === 6 ? '✦' : state.legTier}` : '');
    legendInfoCache = { key, html };
    log('debug', 'legend info: computed', { ms: Date.now() - started, pool: cands.length });
    return html;
  }
  const fmtTime = ms => {
    if (!isFinite(ms) || ms <= 0) return '—';
    const s = Math.round(ms / 1000);
    if (s < 90) return s + '秒';
    const m = s / 60;
    if (m < 90) return (Math.round(m * 10) / 10) + '分钟';
    return (Math.round(m / 60 * 10) / 10) + '小时';
  };
  function legendOddsLine(showShiny = true) {
    const o = state.legOdds;
    if (!o) return '';
    if (o.key && o.key !== state.legBoss + ':' + state.legTier) return '';
    return oddsText(o, showShiny);
  }
  const copyLabel = m => `${m.shiny ? '✨ ' : ''}${m.rank > 0 ? 'R' + m.rank + ' ' : ''}Lv. ${m.level}`;
  function teamUidsNow(eventKey) {
    const save = readSave();
    const uids = new Set(eventKey ? (save?.eventTeams?.[eventKey] || []).map(String) : []);
    $$('#evt-team .slot').forEach(el => { if (el.dataset.uid) uids.add(String(el.dataset.uid)); });
    return uids;
  }
  function templateOptions() {
    const save = readSave();
    const list = save?.teamSets?.list || [];
    return [0, 1, 2, 3, 4].map(i => {
      const names = (list[i] || []).map(u => monByUid(save, u)).filter(Boolean).map(m => displayName(m.id));
      return `<option value="${i}">模板 ${i + 1}${names.length ? ' · ' + esc(names.slice(0, 3).join(', ')) + (names.length > 3 ? '…' : '') : ' · 空'}</option>`;
    }).join('');
  }
  function pickCards(team, eventKey, key) {
    const inTeam = teamUidsNow(eventKey);
    const m = cardSize();
    const sc = state.scores?.key === key ? state.scores.map : null;
    return `<div class="rp-pks">${team.map(t => {
      const has = inTeam.has(String(t.mon.uid));
      const score = sc?.get(t.mon.uid)?.score;
      const label = copyLabel(t.mon);
      const title = `${displayName(t.species.id)} ${label}：${has ? '已在队伍中' : '点击添加这只'}`;
      return `<button class="rp-pk${has ? ' in' : ''}"${has ? '' : ` data-pcopt-add="${esc(String(t.mon.uid))}"`} title="${esc(title)}"><span class="dc-hero fr-mon" style="--m:${m}">${sprOf(t.species.id, m - 2)}</span><small>${score != null ? '评分 ' + score : ''}</small><span class="mine">${has ? '已在队伍中' : esc(label)}</span></button>`;
    }).join('')}</div>`;
  }
  const bindCards = el => {
    el.onclick = e => {
      const b = e.target.closest('[data-pcopt-add]');
      if (b) { e.preventDefault(); addMonByUid(b.dataset.pcoptAdd).catch(err => logError('add by uid', err)); }
    };
  };
  async function addMonByUid(uid) {
    const save = readSave();
    const mon = save && monByUid(save, uid);
    const slots = $$('#evt-team .slot');
    if (!mon) { showPickHint('电脑里已经没有这只宝可梦了，重新评分后再试。'); return false; }
    if (!slots.length) { showPickHint('队伍槽位还没画出来，稍后再点一次。'); return false; }
    if (slots.some(el => String(el.dataset.uid) === String(uid))) { showPickHint('这只已经在队伍里了。'); return false; }
    const grid = document.querySelector('#evt-pc');
    const input = document.querySelector('#evt-search');
    if (grid && grid.style.display === 'none') { grid.style.display = ''; window.dispatchEvent(new Event('resize')); await waitFor(() => grid.querySelector('.pc-cell'), 800); }
    const find = () => document.querySelector(`#evt-pc .pc-cell[data-uid="${uid}"]`);
    let cell = find();
    if (!cell && input) {
      input.value = searchKey(mon.id, true);
      syncInput(input);
      cell = await waitFor(find);
    }
    let done = false;
    if (cell) {
      const slot = slots.find(el => !el.dataset.uid) || slots[slots.length - 1];
      dragToSlot(cell, slot);
      done = !!(await waitFor(() => $$('#evt-team .slot').some(el => String(el.dataset.uid) === String(uid)), 2000));
    } else {
      log('warn', 'add by uid: the cell is not in the game grid', { uid, id: mon.id });
    }
    if (input && input.value) { input.value = ''; syncInput(input); }
    refreshUi();
    if (!done) {
      const ug = undergroundContext();
      const lock = ug ? undergroundLock(save, uid, ug.bay) : null;
      showPickHint(lock ? '派不出去：' + lock.why : '没能放进队伍：这只当前不可参加，或界面还没刷新，再点一次试试。');
    } else {
      showPickHint(null);
    }
    return done;
  }
  function renderLegendTeam(team = state.legTeam) {
    if (!team) return '<div class="pcopt-mut">运行优化器以获得队伍</div>';
    if (!team.length) return '<div class="pcopt-mut">没有 100 级候选</div>';
    const zone = legendZone();
    const key = state.legZoneKey || (zone ? 'zone:' + zone.id : null);
    return pickCards(team, key, zone ? 'legend:' + zone.id + ':' + state.legTier : null);
  }
  const pickerHost = size => (size <= 2 ? document.querySelector('#evt-pop-side') : document.querySelector('#evt-pop'))
    || pickHead();
  const sprOf = (id, h = 36) => `<div class="sprbox" style="height:${h}px;width:${h}px;flex:0 0 auto"><img src="assets/pokemon/${id}.png" alt="" data-id="${id}" style="width:100%;height:100%;object-fit:contain"></div>`;
  const tsLead = m => m ? `<span class="ts-lead"><div class="sprbox" style="height:32px"><img src="assets/pokemon/${m.id}.png" alt="" data-id="${m.id}" data-k="1" style="width:68px;height:56px;transform:translate(0px, 0px)"></div></span>`
    : '<span class="ts-lead ts-none">+</span>';
  const teamSprites = (uids, save) => (uids || []).slice(0, 6).map(uid => {
    const m = monByUid(save, uid);
    return m ? sprOf(m.id, 34) : '<div class="sprbox" style="height:34px;width:34px"></div>';
  }).join('');
  const pcoptBadge = (label, v) => `<span class="pcopt-badge">${label} ${Math.round(v || 0)}</span>`;
  function segmentRows(activeSet) {
    if (!state.segments?.list?.length) return '<div class="pcopt-mut">暂无分段：先准备分段，即可为每两个宝可梦中心之间的路段各配一支队伍</div>';
    const save = readSave();
    return `<div class="pcopt-segs">${state.segments.list.map(seg => `
      <button type="button" class="pcopt-segrow${seg.slot === activeSet ? ' on' : ''}" data-seg="${seg.slot}" title="切换到模板 ${seg.slot + 1}">
        <b>T${seg.slot + 1}</b>${teamSprites(seg.team, save)}
        <span class="pcopt-mut">${seg.res ? Math.round(seg.res.rate * 100) + '%' : '—'} · ${seg.battles} 场战斗</span>
      </button>`).join('')}</div>`;
  }
  function renderTeam(team = state.team) {
    if (!team) return '<div class="pcopt-mut">运行优化器以获得队伍</div>';
    if (!team.length) return '<div class="pcopt-mut">没有候选</div>';
    return team.map(s => {
      const sp = s.species;
      const lv = s.mon.level < s.proj.level ? `${s.mon.level}→${s.proj.level}` : s.mon.level;
      const tip = s.mon.level < s.proj.level
        ? `当前 Lv. ${s.mon.level} · 评分按章节等级上限 Lv. ${s.proj.level}（= 游戏当前允许的最高等级，胜率仍按 Lv. ${s.mon.level} 起模拟）`
        : `Lv. ${s.mon.level}`;
      return `<div class="pcopt-mon">${sprOf(sp.id)}<div style="flex:1"><b>${esc(displayName(sp.id))}</b>${s.proj.shiny ? ' ✨' : ''} <span class="pcopt-mut" title="${esc(tip)}">Lv. ${lv}</span></div>`
        + `<span title="评分口径：按等级上限 Lv. ${s.proj.level} 投影的单场平均伤害 / 预计可承受回合数，不是当前等级的实测值">${pcoptBadge('攻击', s.avgDmg)}${pcoptBadge('防御', s.avgRounds)}</span></div>`;
    }).join('');
  }
  const SIM_SAMPLE_MIN = 5;
  const SIM_LIST_MAX = 12;
  const simRateText = r => r == null ? '—' : Math.round(r * 100) + '%';
  const simHeatStyle = r => r == null
    ? 'opacity:.35;border:1px dashed var(--line)'
    : `background:hsl(${Math.round(115 * Math.max(0, Math.min(1, r)))}deg 52% ${26 + Math.round(16 * Math.max(0, Math.min(1, r)))}%)`;
  function chapterBreakdown(sim) {
    const rows = sim && sim.perBattle;
    if (!rows || !rows.length) return '';
    const runs = sim.runs || 0;
    const segs = Array.isArray(sim.segments) ? sim.segments : [];
    let seg = -1, left = 0;
    const segOf = rows.map(() => {
      if (left <= 0) { seg++; left = segs[seg] ? segs[seg].battles : rows.length; }
      left--;
      return seg;
    });
    const sampled = rows.filter(r => r.reached >= SIM_SAMPLE_MIN && r.rate != null);
    const thin = rows.length - sampled.length;
    const worst = sampled.slice().sort((a, b) => a.rate - b.rate || b.reached - a.reached).slice(0, 3);
    const allClean = sampled.length > 0 && worst.every(r => r.rate >= 1);
    const heat = rows.map((r, i) =>
      (i && segOf[i] !== segOf[i - 1] ? '<i class="pcopt-hsep"></i>' : '')
      + `<b class="pcopt-hk${r.gym || r.boss || r.league ? ' big' : ''}" style="${simHeatStyle(r.rate)}"`
      + ` title="#${r.index + 1} ${esc(zhZoneName(r.name))}${r.gym ? ' · 道馆' : ''}${r.boss ? ' · 首领' : ''}${r.league ? ' · 联盟' : ''} · 到达 ${r.reached}/${runs}${r.reached >= SIM_SAMPLE_MIN ? ' · 条件胜率 ' + simRateText(r.rate) : ' · 样本不足'}"></b>`).join('');
    const segRows = segs.map((s, i) => `<div class="pcopt-btl">
        <span>第 ${i + 1} 段 · ${s.battles} 场</span>
        <span class="pcopt-mut">整段通过 ${simRateText(s.cleared)} · ${i === 0 ? '接当前血量' : '中心回满'}</span></div>`).join('');
    const worstRows = worst.map(r => `<div class="pcopt-btl">
        <span>#${r.index + 1} ${esc(zhZoneName(r.name))}${r.gym ? '（道馆）' : r.boss ? '（首领）' : r.league ? '（联盟）' : ''}</span>
        <span class="pcopt-mut">${simRateText(r.rate)} · 平均 ${r.retry ? r.retry.toFixed(1) : '—'} 次才过 · 样本 ${r.reached}/${runs}</span></div>`).join('');
    const fullRows = rows.map(r => `<div class="pcopt-btl">
        <span>#${r.index + 1} ${esc(zhZoneName(r.name))}</span>
        <span class="pcopt-mut">${r.reached >= SIM_SAMPLE_MIN ? simRateText(r.rate) + ' · 样本 ' + r.reached + '/' + runs : '未采到（到达 ' + r.reached + '/' + runs + '）'}</span></div>`).join('');
    return `<details class="pcopt-det" data-det="bottleneck"><summary>章节瓶颈<small> ${rows.length} 场 · ${segs.length} 段${thin ? ' · ' + thin + ' 场未采到样本' : ''}</small></summary>
      <div class="pcopt-heat">${heat}</div>
      ${worstRows ? (allClean
        ? `<div class="pcopt-mut" style="margin-top:6px">采到样本的 ${sampled.length} 场全部一把过，这一章没有卡点。</div>`
        : `<div class="pcopt-sub" style="margin-top:6px">最卡的 ${worst.length} 场</div>${worstRows}`)
      : `<div class="pcopt-mut" style="margin-top:6px">最前面几场就没有样本：现在的队伍连开头都过不去，0% 是真实结果而不是模拟故障。</div>`}
      ${segRows ? `<div class="pcopt-sub" style="margin-top:6px">按宝可梦中心分段</div>${segRows}` : ''}
      ${rows.length > SIM_LIST_MAX ? `<div class="pcopt-mut" style="margin-top:6px">场次较多，完整逐场数据见控制台（日志 <code>optimizer: done</code>）。</div>`
      : `<div class="pcopt-sub" style="margin-top:6px">逐场条件胜率</div>${fullRows}`}
    </details>`;
  }
  function segmentPlans(plan) {
    const segs = [];
    let cur = [];
    for (const step of plan) {
      if (step.kind === 'heal') {
        if (cur.length) segs.push({ plan: cur });
        cur = [];
        continue;
      }
      cur.push(step);
    }
    if (cur.length) segs.push({ plan: cur });
    return segs;
  }
  async function prepareSegments() {
    const save = readSave();
    if (!save?.adv || !state.data || !state.engine) return;
    const info = state.events && state.events.index != null ? state.events : chapterInfo(state.data, save.adv.chapter, save);
    if (!info) return;
    const plan = chapterPlan(state.data, save);
    const segs = segmentPlans(plan);
    let lead = 0;
    while (lead < plan.length && plan[lead].kind === 'heal') lead++;
    if (segs.length < 2) { state.errors = ['本章只有一个分段——无需切换']; refreshUi(); return; }
    const count = Math.min(segs.length, 5);
    startRun();
    log('info', 'segments: preparing', { segments: segs.length, prepared: count });
    const out = [];
    try {
      if (!await gotoTeamScreen()) throw new Error('无法进入队伍界面');
      for (let i = 0; i < count; i++) {
        state.progress = { pct: (i + 0.15) / count, label: `分段 ${i + 1}/${count}…` };
        updateProgress();
        const r = await searchChapterTeam(save, info, info.cap, Math.max(6000, Math.round(30000 / count)), segs[i].plan);
        if (r.error) { log('warn', 'segments: search failed', r.error); continue; }
        state.selfClick = true;
        try { document.querySelector(`#team-sets button[data-set="${i}"]`)?.click(); }
        finally { state.selfClick = false; }
        await sleep(500);
        const applied = await applyTeam(r.team);
        await sleep(700);
        out.push({ slot: i, team: r.team.map(t => t.mon.uid), names: r.team.map(t => displayName(t.species.id)), res: r.res, applied: applied.done, battles: segs[i].plan.length });
        log('info', 'segments: prepared', { slot: i, team: r.team.map(t => displayName(t.species.id)), winRate: r.res && r.res.rate });
        state.progress = { pct: (i + 1) / count, label: `分段 ${i + 1}/${count} 就绪` };
        updateProgress();
      }
    } catch (e) {
      logError('segments: prepare', e);
      state.errors = ['分段：' + e.message];
    }
    state.segments = out.length ? { chapter: info.index, at: Date.now(), list: out, total: segs.length, lead } : null;
    store.set('segments', state.segments);
    state.manual = null;
    state.busy = false; state.progress = null;
    refreshUi();
  }
  async function emptyTemplateSlot(slot) {
    state.selfClick = true;
    try { document.querySelector(`#team-sets button[data-set="${slot}"]`)?.click(); }
    finally { state.selfClick = false; }
    await sleep(500);
    const members = () => $$('#team-slots .slot').filter(el => el.dataset.uid);
    let guard = 0;
    while (members().length && guard++ < 12) {
      const member = members()[0], uid = member.dataset.uid;
      const pc = [...document.querySelectorAll('#pc-grid .pc-cell')].find(c => c.getBoundingClientRect().width > 0);
      if (!pc) { log('warn', 'templates: no PC cell to drop on', { slot, uid }); break; }
      dragToSlot(member, pc);
      const gone = await waitFor(() => !members().some(el => el.dataset.uid === uid), 2500);
      if (!gone) { log('warn', 'templates: member stayed in its slot', { slot, uid }); break; }
      await sleep(150);
    }
    const left = members().length;
    if (left) log('warn', 'templates: template not fully emptied', { slot, left });
    return left;
  }
  async function deleteActiveTemplate() {
    if (state.busy) return;
    const save = readSave();
    const slot = save?.teamSets?.on;
    const members = slot != null ? (save.teamSets.list?.[slot] || []).filter(Boolean) : [];
    if (slot == null || !members.length) return;
    if (!confirm(`删除模板 ${slot + 1}？其中的 ${members.length} 只宝可梦将回到电脑。`)) return;
    startRun();
    try {
      const left = await emptyTemplateSlot(slot);
      if (left) state.errors = [`模板 ${slot + 1}：${left} 只宝可梦未能移除`];
      if (state.segments?.list?.some(x => x.slot === slot)) { state.segments = null; store.set('segments', null); }
      log('info', 'templates: deleted', { slot, left });
    } catch (e) {
      logError('templates: delete', e);
      state.errors = ['模板：' + e.message];
    }
    state.busy = false;
    refreshUi();
  }
  async function freeTemplates() {
    if (state.busy) return;
    const save = readSave();
    const filled = (save?.teamSets?.list || []).map((x, i) => (x && x.length ? i : -1)).filter(i => i >= 0);
    if (!filled.length) { log('info', 'templates: every template is already empty'); return; }
    if (!confirm(`清空 ${filled.length} 个已填写的队伍模板？其中的宝可梦将回到电脑。`)) return;
    startRun();
    const summary = [];
    try {
      if (!await gotoTeamScreen()) throw new Error('无法进入队伍界面');
      for (const slot of filled) summary.push({ slot, left: await emptyTemplateSlot(slot) });
      state.segments = null; store.set('segments', null);
      log('info', 'templates: emptied', summary);
    } catch (e) {
      logError('templates: empty', e);
      state.errors = ['模板：' + e.message];
    }
    state.busy = false;
    refreshUi();
  }
  async function switchTemplate(slot) {
    if (state.busy) return;
    let btn = document.querySelector(`#team-sets button[data-set="${slot}"]`);
    if (!btn) {
      if (!await gotoTeamScreen()) { state.errors = ['无法到达队伍界面']; refreshUi(); return; }
      await sleep(400);
      btn = document.querySelector(`#team-sets button[data-set="${slot}"]`);
    }
    if (!btn) { state.errors = ['未找到队伍模板 ' + (slot + 1)]; refreshUi(); return; }
    state.selfClick = true;
    btn.click();
    state.selfClick = false;
    const idx = segmentIndex(readSave());
    state.manual = { idx, slot, at: Date.now() };
    log('info', 'templates: manual switch', { slot, segment: idx });
    refreshUi();
  }
  function segmentIndex(save) {
    const adv = save?.adv;
    if (!state.segments || adv?.chapter !== state.segments.chapter) return null;
    const nodes = adv?.nodes || [];
    const n = adv.node ?? 0;
    const heals = [];
    for (let i = 0; i < nodes.length; i++) if (nodes[i]?.type === 'heal') heals.push(i);
    const count = heals.filter(h => n >= h - 1).length;
    const idx = count - (state.segments.lead || 0);
    return Math.max(0, Math.min(idx, state.segments.list.length - 1));
  }
  const SEGMENT_CLICK_GAP_MS = 5000;
  let lastSegmentClickAt = 0;
  async function switchSegment() {
    if (state.switching) return;
    const save = readSave();
    const idx = segmentIndex(save);
    if (idx == null || !state.segments?.list?.length) return;
    if (state.manual && state.manual.idx === idx) return;
    const target = state.segments.list[Math.min(idx, state.segments.list.length - 1)];
    if (!target) return;
    if (save.teamSets?.on === target.slot) return;
    const btn = document.querySelector(`#team-sets button[data-set="${target.slot}"]`);
    if (!btn) return;
    if (Date.now() - lastSegmentClickAt < SEGMENT_CLICK_GAP_MS) return;
    lastSegmentClickAt = Date.now();
    state.switching = true;
    try {
      state.selfClick = true;
      btn.click();
      await sleep(400);
      state.selfClick = false;
      if (readSave()?.teamSets?.on !== target.slot) {
        log('warn', 'segments: switch did not take', { slot: target.slot, node: save.adv.node });
        return;
      }
      log('info', 'segments: switched to template', { slot: target.slot, node: save.adv.node, segment: idx + 1 });
      refreshUi();
    } finally { state.switching = false; state.selfClick = false; }
  }
  function updateProgress() {
    const bar = document.getElementById('pcopt-simbar');
    if (state.progress) {
      if (!bar) { refreshUi(); return; }
      bar.style.display = 'flex';
      const fill = bar.firstElementChild.firstElementChild;
      fill.style.width = Math.round((state.progress.pct || 0) * 100) + '%';
      bar.lastElementChild.textContent = state.progress.label || '';
    } else if (bar) bar.style.display = 'none';
  }
  function ensureStyle() {
    const id = 'pcopt-style-' + VERSION;
    if (document.getElementById(id)) return;
    const st = document.createElement('style');
    st.id = id;
    st.textContent = `
      .pcopt-block{margin:10px;padding:10px 14px;border-radius:12px;border:2px solid var(--line);
        background:color-mix(in srgb,var(--panel) 92%,transparent);color:var(--text)}
      #evt-pop .pcopt-block,#evt-pop-side .pcopt-block{margin:8px 0 0}
      #evt-pop:has(>.pcopt-block),#evt-pop-side:has(>.pcopt-block){display:flex;flex-wrap:wrap;align-items:flex-start;gap:10px}
      #evt-pop:has(>.pcopt-block)>.rp-side,#evt-pop-side:has(>.pcopt-block)>.rp-side{flex:0 1 auto}
      #evt-pop>.pcopt-block,#evt-pop-side>.pcopt-block{margin:0;padding:0;border:0;background:none;flex:1 1 260px;min-width:0}
      .pcopt-score{position:absolute;left:2px;bottom:2px;z-index:3;font-size:11px;line-height:15px;padding:0 5px;
        border-radius:7px;color:#fff;font-weight:700;pointer-events:none;background:hsl(calc(var(--s,0) * 1.2deg) 60% 32%)}
      #pcopt-pc .pc-cell{cursor:pointer}
      #pcopt-pc .pc-cell.evt-lock{cursor:not-allowed}
      #pcopt-pc .pc-cell.evt-lock:after{content:"";position:absolute;inset:0;border-radius:inherit;pointer-events:none;
        background:color-mix(in srgb,var(--panel) 65%,transparent)}
      .pcopt-lock-tag{position:absolute;right:2px;bottom:2px;z-index:3;font-size:10px;line-height:14px;padding:0 4px;
        border-radius:4px;background:color-mix(in srgb,var(--panel) 80%,transparent);border:1px solid var(--line);color:var(--muted);white-space:nowrap}
      #pcopt-hint{margin:4px 0;font-size:13px;color:var(--muted);border-left:2px solid var(--yellow);padding:2px 0 2px 8px}
      #pcopt-sort.on{border-color:var(--yellow);box-shadow:0 0 0 1px var(--yellow)}
      .pcopt-block .pcopt-row{display:flex;gap:6px;flex-wrap:wrap;align-items:center}
      .pcopt-block .pcopt-mut{color:var(--muted);font-size:13px;line-height:1.5}
      .pcopt-block .pcopt-mon{display:flex;align-items:center;gap:8px;padding:5px 0;border-bottom:1px solid var(--line)}
      .pcopt-block .pcopt-mon:last-child{border-bottom:0}
      .pcopt-block .pcopt-badge{font-size:11px;padding:1px 6px;border-radius:5px;background:color-mix(in srgb,var(--line) 55%,transparent);white-space:nowrap}
      .pcopt-block .pcopt-segrow{display:flex;align-items:center;gap:4px;width:100%;text-align:left;padding:4px 6px;
        border:1px solid var(--line);border-radius:8px;background:transparent;color:inherit;cursor:pointer}
      .pcopt-segs{display:flex;flex-direction:column;gap:4px;margin:6px 0}
      .pcopt-segrow:hover{border-color:var(--c)}
      .pcopt-segrow>b{font-size:12px;min-width:24px}
      .pcopt-block .pcopt-err{color:var(--red)}
      [data-pcopt="candy"]{margin:6px 0;padding:6px 10px}
      [data-pcopt="mvd"]{margin:6px 10px;padding:6px 8px}
      .pcopt-candyrow{display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap}
      .pcopt-candyrow .pcopt-title{margin:0;justify-content:flex-start;gap:8px}
      .pcopt-chips{display:flex;flex-wrap:wrap;align-items:center;gap:4px;margin-top:4px}
      .pcopt-chip{display:inline-flex;align-items:center;gap:2px;padding:0 7px 0 2px;border:1px solid var(--line);
        border-radius:999px;font-size:12px;background:color-mix(in srgb,var(--line) 35%,transparent)}
      .pcopt-chip img{width:24px;height:24px;object-fit:contain;image-rendering:pixelated}
      .pcopt-modes{display:inline-flex;align-items:center;border:1px solid var(--line);border-radius:999px;overflow:hidden}
      .pcopt-seg{border:0;background:transparent;color:inherit;font-size:11px;line-height:1;padding:3px 8px;cursor:pointer;opacity:.6}
      .pcopt-seg+.pcopt-seg{border-left:1px solid var(--line)}
      .pcopt-seg.on{background:color-mix(in srgb,var(--line) 55%,transparent);opacity:1;font-weight:600}
      .pcopt-block .btn.small{font-size:13px;padding:5px 10px}
      .pcopt-block .seg button{font-size:13px;padding:5px 9px}
      .pcopt-block select{font-size:13px;padding:4px 8px;max-width:100%}
      .pcopt-rec{position:absolute;right:2px;top:2px;z-index:3;font-size:10px;line-height:14px;padding:0 4px;
        border-radius:4px;background:#2f6fe4;color:#fff;pointer-events:none}
      .pcopt-rec.both{background:#e0a800;color:#111}
      .pcopt-templates{margin:8px 10px 2px;flex-wrap:wrap}
      .pcopt-poke-timer{margin:8px 10px 2px;color:var(--muted);font-size:13px;line-height:1.5}
      .pcopt-title{font-weight:700;font-size:15px;margin:0 0 6px;display:flex;justify-content:space-between;
        align-items:center;gap:8px;flex-wrap:wrap}
      .pcopt-title small{color:var(--muted);font-weight:400;font-size:11px}
      .pcopt-farm-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(165px,1fr));gap:6px;margin:2px 0 4px}
      .pcopt-farm-btn{display:block;padding:0;overflow:hidden;text-align:left;font:inherit;color:inherit;
        background:var(--panel-2);border:1px solid var(--line);border-radius:9px;cursor:pointer}
      .pcopt-farm-btn:hover{border-color:var(--yellow)}
      .pcopt-farm-btn.on{border-color:var(--yellow);box-shadow:0 0 0 1px var(--yellow)}
      .pcopt-farm-btn:disabled{opacity:.45;cursor:not-allowed}
      .pcopt-farm-art{display:block;height:56px;background:var(--hero,none) center/cover no-repeat;image-rendering:pixelated;
        background-color:color-mix(in srgb,var(--panel) 70%,#000)}
      .pcopt-farm-art{position:relative}
      .pcopt-farm-btn.locked .pcopt-farm-art{height:30px;filter:grayscale(1)}
      .pcopt-farm-btn.locked .pcopt-farm-txt small:last-child{display:none}
      .pcopt-pill{position:absolute;left:5px;top:5px;font-style:normal;font-size:10px;line-height:15px;padding:0 6px;
        border-radius:8px;background:rgba(0,0,0,.65);color:#fff}
      .pcopt-pill.on{background:var(--yellow);color:#111;font-weight:700}
      .pcopt-banner{display:flex;gap:8px;align-items:center;justify-content:space-between;flex-wrap:wrap;margin-bottom:6px}
      .pcopt-banner .pcopt-run{font-size:13px}
      .pcopt-banner .pcopt-run.idle{color:var(--muted)}
      .pcopt-block{box-sizing:border-box;max-width:100%;min-width:0}
      .pcopt-dash{display:grid;grid-template-columns:minmax(0,1fr);gap:0}
      .pcopt-col{min-width:0}
      .pcopt-bcols{display:grid;grid-template-columns:minmax(0,1fr);gap:8px 16px;margin-top:4px}
      @media(min-width:760px){.pcopt-bcols{grid-template-columns:minmax(0,3fr) minmax(0,2fr);align-items:start}}
      .pcopt-bcol{min-width:0}
      .pcopt-sub{font-size:12px;font-weight:700;color:var(--muted);text-transform:uppercase;letter-spacing:.06em;margin:4px 0}
      .pcopt-segrow.on{border-color:var(--yellow);box-shadow:0 0 0 1px var(--yellow)}
      .pcopt-tabs{margin:6px 0 8px;flex-wrap:wrap}
      .pcopt-tabs button[disabled]{opacity:.45;cursor:not-allowed}
      .pcopt-block .rp-pks{flex-wrap:wrap;overflow:visible;padding-bottom:0}
      .pcopt-block details{margin:4px 0;border-top:1px solid var(--line);padding-top:4px}
      .pcopt-block .btn.pcopt-go{margin-left:auto;background:#2f6fed;border-color:#2f6fed;color:#fff;font-weight:700}
      .pcopt-block .btn.pcopt-go:hover{background:#3d7dff;border-color:#3d7dff}
      .pcopt-block .btn.pcopt-go[aria-disabled="true"]{background:var(--panel-2);border-color:var(--line);
        color:var(--muted);opacity:.7;cursor:not-allowed}
      .pcopt-heat{display:flex;flex-wrap:wrap;align-items:flex-end;gap:2px;margin:4px 0 2px}
      .pcopt-hk{display:inline-block;width:10px;height:14px;border-radius:2px;border:1px solid transparent;
        background:var(--line);cursor:default}
      .pcopt-hk.big{width:12px;height:18px;border-color:var(--yellow);margin:0 1px}
      .pcopt-hsep{display:inline-block;width:1px;height:16px;background:var(--muted);opacity:.55;margin:0 3px}
      .pcopt-block details .pcopt-btl{display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap;
        font-size:13px;padding:2px 0;border-bottom:1px solid color-mix(in srgb,var(--line) 45%,transparent)}
      .pcopt-block details .pcopt-btl:last-child{border-bottom:0}
      .pcopt-block details .pcopt-btl button[aria-disabled="true"]{opacity:.55;cursor:not-allowed}
      .pcopt-block details summary small{color:var(--muted);font-weight:400;font-size:11px}
      .pcopt-help{display:inline-block;width:14px;height:14px;line-height:13px;margin-left:5px;
        border:1px solid var(--line);border-radius:50%;background:var(--panel);color:var(--muted);
        font-size:10px;font-weight:700;text-align:center;cursor:help;vertical-align:1px}
      .pcopt-help:hover{border-color:var(--muted);color:var(--text)}
      .pcopt-block summary{cursor:pointer;font-weight:700;font-size:14px;padding:3px 0}
      .pcopt-lock{color:var(--yellow);font-size:12px;margin:4px 0}
      .pcopt-need{color:var(--yellow);font-size:12px;margin:2px 0;padding-left:6px;border-left:2px solid var(--yellow)}
      .pcopt-block .rp-pk .dc-hero{position:relative;overflow:visible}
      .pcopt-shiny{position:absolute;right:3px;top:3px;width:13px;height:13px;pointer-events:none;
        background:linear-gradient(180deg,#fff8cf,#ffd83c 55%,#f5a800);
        clip-path:polygon(50% 0,62% 38%,100% 50%,62% 62%,50% 100%,38% 62%,0 50%,38% 38%);
        filter:drop-shadow(0 1px 1px rgba(0,0,0,.75))}
      .pcopt-shiny-tag{display:inline-block;margin-left:5px;font-style:normal;font-size:11px;font-weight:700;
        color:var(--yellow);border:1px solid var(--yellow);border-radius:8px;padding:0 5px}
      .pcopt-det summary .btn{margin-left:8px;vertical-align:1px}
      .pcopt-det summary .btn:disabled,.pcopt-det summary .btn[aria-disabled="true"]{opacity:.45;cursor:not-allowed}
      #map-root .pg-regions{display:grid;grid-template-rows:repeat(2,auto);grid-auto-flow:column;grid-auto-columns:minmax(130px,1fr)}
      #map-root .pg-regions .rg{width:auto;min-width:0}
      .pcopt-warn{margin:6px 10px 2px;display:flex;flex-direction:column;gap:4px}
      .pcopt-warn-row{display:flex;gap:8px;align-items:center;justify-content:space-between;flex-wrap:wrap;padding:6px 10px;
        border-radius:10px;border:1px solid var(--yellow);background:color-mix(in srgb,var(--yellow) 12%,var(--panel));font-size:13px}
      .pcopt-warn .btn:disabled{opacity:.45;cursor:not-allowed}
      [data-pcopt="level-eta"] .zone-grid{grid-template-columns:repeat(3,minmax(0,1fr))}
      [data-pcopt="level-eta"] .sprbox{width:100%!important;max-width:72px}
      [data-pcopt="level-eta"] .zone-pct{white-space:nowrap;font-size:12px;font-weight:700;color:var(--text)}
      .pcopt-top{position:fixed;right:16px;bottom:16px;z-index:50;width:40px;height:40px;border-radius:50%;
        font-weight:700;font-size:20px;line-height:1;color:var(--text);background:var(--panel);border:2px solid var(--yellow);cursor:pointer;
        box-shadow:0 2px 8px rgba(0,0,0,.4);opacity:0;pointer-events:none;transition:opacity .15s}
      .pcopt-top.show{opacity:1;pointer-events:auto}
      .pcopt-qnav{display:flex;gap:6px}
      .pcopt-qnav .btn:disabled{opacity:.45;cursor:not-allowed}
      .mp-list>h4,.mp-list>.mp-row{scroll-margin-top:calc(var(--topbar-h,0px) + 8px)}
      .pcopt-farm-txt{display:block;padding:5px 7px 6px}
      .pcopt-farm-txt b{display:block;font-size:13px;line-height:1.2}
      .pcopt-farm-txt small{display:block;color:var(--muted);font-size:11px;line-height:1.3}
      .pcopt-tb-tabs{display:flex;flex-wrap:wrap;gap:4px;margin:8px 0 8px}
      .pcopt-tb-tabs button{padding:4px 10px;border-radius:6px;border:1px solid var(--line);background:transparent;color:var(--text);font-size:12px;cursor:pointer;opacity:.82}
      .pcopt-tb-tabs button.on{background:color-mix(in srgb,var(--yellow) 16%,var(--panel));border-color:var(--yellow);color:var(--text);font-weight:700;opacity:1}
      .pcopt-tb-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(270px,1fr));gap:8px}
      .pcopt-tb-card{border:1px solid color-mix(in srgb,var(--line) 80%,transparent);border-radius:8px;padding:8px 10px;background:rgba(15,23,42,.26);display:flex;flex-direction:column;gap:6px}
      .pcopt-tb-h{font-size:12.5px;font-weight:700;display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap}
      .pcopt-tb-opts{display:flex;flex-wrap:wrap;gap:6px 12px;align-items:center;font-size:12px}
      .pcopt-tb-opts label{display:inline-flex;align-items:center;gap:4px;cursor:pointer}
      .pcopt-tb-pill{display:inline-block;padding:1px 6px;border-radius:999px;font-size:11px;border:1px solid color-mix(in srgb,#4ade80 65%,var(--line));color:#4ade80;margin-left:4px;font-weight:600}
      .pcopt-sched-row{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;padding:5px 8px;border:1px solid color-mix(in srgb,var(--line) 75%,transparent);border-radius:6px;background:rgba(15,23,42,.22);font-size:12px}
      .pcopt-sched-row.cur{border-color:#4ade80;background:rgba(34,197,94,.09)}
      .pcopt-sched-row.off{opacity:.55}
      .pcopt-ms-bar{display:flex;flex-wrap:wrap;gap:5px;align-items:center}
      .pcopt-ms-bar button.chip{padding:2px 8px;border-radius:999px;border:1px solid var(--line);background:transparent;color:var(--text);font-size:11.5px;cursor:pointer;opacity:.85}
      .pcopt-ms-bar button.chip.on{background:color-mix(in srgb,var(--yellow) 18%,var(--panel));border-color:var(--yellow);font-weight:700;opacity:1}
      .pcopt-ms-search{padding:3px 8px;border-radius:6px;border:1px solid var(--line);background:rgba(15,23,42,.4);color:var(--text);font-size:12px;min-width:130px;flex:1 1 140px;max-width:220px}
      .pcopt-ms-list{display:grid;grid-template-columns:repeat(auto-fill,minmax(300px,1fr));gap:6px;max-height:460px;overflow:auto;padding-right:2px}
      .pcopt-ms-card{display:flex;flex-direction:column;gap:5px;padding:7px 9px;border:1px solid color-mix(in srgb,var(--line) 80%,transparent);border-radius:8px;background:rgba(15,23,42,.32);font-size:12px}
      .pcopt-ms-card.live{border-color:#4ade80;background:rgba(34,197,94,.09)}
      .pcopt-ms-card.pend{border-color:#facc15;background:rgba(250,204,21,.1)}
      .pcopt-ms-card.lock,.pcopt-ms-card.done{opacity:.66}
      .pcopt-ms-top{display:flex;align-items:center;gap:8px}
      .pcopt-ms-ico{position:relative;width:34px;height:34px;flex:0 0 34px;display:flex;align-items:center;justify-content:center;border-radius:6px;background:rgba(15,23,42,.55);border:1px solid color-mix(in srgb,var(--line) 70%,transparent)}
      .pcopt-ms-ico img{width:28px;height:28px;object-fit:contain}
      .pcopt-ms-main{flex:1;min-width:0}
      .pcopt-ms-title{display:flex;align-items:center;gap:5px;flex-wrap:wrap;font-size:12.5px;line-height:1.25}
      .pcopt-ms-title b{font-weight:700}
      .pcopt-ms-sub{font-size:11.5px;color:var(--muted);line-height:1.35;margin-top:2px}
      .pcopt-ms-acts{display:flex;gap:5px;flex-wrap:wrap;align-items:center}
      .pcopt-ms-acts .btn.small{padding:2px 8px;font-size:11.5px}
      .pcopt-tag{display:inline-block;padding:0 5px;border-radius:4px;font-size:10.5px;line-height:1.5;border:1px solid var(--line);color:var(--muted)}
      .pcopt-tag.ok{border-color:#4ade80;color:#4ade80;background:rgba(34,197,94,.12)}
      .pcopt-tag.wait{border-color:#facc15;color:#fde047;background:rgba(250,204,21,.1)}
      .pcopt-tag.raid{border-color:#fb7185;color:#fda4af;background:rgba(244,63,94,.12)}
      .pcopt-tag.wild{border-color:#38bdf8;color:#7dd3fc;background:rgba(56,189,248,.12)}
      .pcopt-tag.done{border-color:#94a3b8;color:#cbd5e1}
      .pcopt-item-list{display:grid;grid-template-columns:repeat(auto-fill,minmax(290px,1fr));gap:6px}
      .pcopt-prog{height:4px;border-radius:999px;background:rgba(148,163,184,.2);overflow:hidden;margin-top:3px}
      .pcopt-prog>i{display:block;height:100%;background:linear-gradient(90deg,#38bdf8,#4ade80)}
      [data-pcopt="chapter"]{padding:6px 10px;margin:6px 8px}
      [data-pcopt="chapter"]>details.pcopt-det{margin:0;border-top:0;padding-top:0}
      [data-pcopt="chapter"]>details.pcopt-det>summary{display:flex;align-items:center;gap:6px;flex-wrap:wrap;font-size:13px;padding:1px 0;list-style:none}
      [data-pcopt="chapter"] .pcopt-ch-sum-meta{color:var(--muted);font-weight:400;font-size:11.5px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:52vw}
      [data-pcopt="chapter"] .pcopt-ch-rate{font-size:11px;padding:1px 6px;border-radius:999px;border:1px solid color-mix(in srgb,#4ade80 55%,var(--line));color:#4ade80;font-weight:600}
      [data-pcopt="chapter"] .pcopt-ch-qrun{margin-left:auto;padding:2px 8px!important;font-size:11.5px!important;line-height:1.3}
      [data-pcopt="chapter"] [data-team]{display:grid;grid-template-columns:repeat(auto-fill,minmax(210px,1fr));gap:4px 10px}
      [data-pcopt="chapter"] [data-team] .pcopt-mon{padding:3px 6px;border:1px solid color-mix(in srgb,var(--line) 60%,transparent);border-radius:6px;gap:6px;font-size:12px}
      @media(max-width:680px){
        .pcopt-block{margin:6px;padding:7px 9px;border-radius:10px;border-width:1px}
        [data-pcopt="chapter"]{margin:4px 6px;padding:5px 8px}
        [data-pcopt="chapter"] .pcopt-ch-sum-meta{max-width:44vw;font-size:11px}
        [data-pcopt="chapter"] [data-team]{grid-template-columns:repeat(2,minmax(0,1fr));gap:4px}
        [data-pcopt="chapter"] [data-team] .pcopt-mon{padding:3px 4px;gap:4px;font-size:11px;flex-wrap:wrap}
        .pcopt-block .pcopt-mut{font-size:11.5px;line-height:1.4}
        .pcopt-block .btn.small{font-size:11.5px;padding:3px 7px}
        .pcopt-block select{font-size:11.5px;padding:2px 5px}
        .pcopt-tb-grid{grid-template-columns:minmax(0,1fr);gap:6px}
        .pcopt-tb-card{padding:6px 8px}
        .pcopt-tb-tabs button{padding:3px 7px;font-size:11px}
        .pcopt-ms-list,.pcopt-item-list{grid-template-columns:minmax(0,1fr);max-height:none}
      }
    `;
    document.head.appendChild(st);
  }
  function mountBlock(host, key, sig, html, bind, place = {}) {
    if (!host) return null;
    ensureStyle();
    let el = host.querySelector(`[data-pcopt="${key}"]`);
    if (!el) {
      el = document.createElement('div');
      el.className = 'pcopt-block';
      el.dataset.pcopt = key;
      const before = place.before ? host.querySelector(place.before) : null;
      if (before) host.insertBefore(el, before);
      else if (place.after) {
        const at = host.querySelector(place.after);
        if (at) at.insertAdjacentElement('afterend', el); else host.appendChild(el);
      }
      else if (place.prepend) host.prepend(el);
      else host.appendChild(el);
    }
    if (el.dataset.sig !== sig) {
      const open = (state.detOpen ||= {});
      for (const d of el.querySelectorAll('details[data-det]')) open[d.dataset.det] = d.open;
      el.dataset.sig = sig;
      el.innerHTML = html;
      for (const d of el.querySelectorAll('details[data-det]')) if (open[d.dataset.det]) d.open = true;
      bind(el);
    }
    return el;
  }
  const errLine = () => state.errors.length ? `<div class="pcopt-err">${state.errors.map(esc).join('<br>')}</div>` : '';
  function startRoamerHunt(value) {
    if (!state.hunt) state.hunt = new RoamerHunt();
    const save = readSave();
    const id = value == null || value === '' ? null : +value;
    const at = id != null ? save?.roam?.at?.[id] : null;
    let why = null;
    if (!save?.adv) why = '无存档';
    else if (!at) why = '当前没有游走神兽';
    else if (+at.until <= Date.now()) why = '放置计时已结束，等待游戏重新投放';
    else if (save.adv.event || save.adv.zone || save.adv.league || save.adv.tower) why = '活动 / 神兽区域 / 联盟 / 塔进行中';
    if (why) {
      state.hunt.last = '未启动：' + why;
      log('warn', 'hunt: not started', { why, id });
      refreshUi();
      return;
    }
    if (state.loop?.running) state.loop.stop('游走神兽捕捉已启动');
    state.huntSel = id;
    state.hunt.start(id, +at.ch);
  }
  function startZoneLoop(key) {
    if (!state.loop) state.loop = new ZoneLooper();
    const save = readSave();
    const target = key ? farmTargets(state.data, save).find(t => farmKey(t) === key) : null;
    let why = null;
    if (!save?.adv) why = '无存档';
    else if (!target) why = '请先选择道具或收集目标';
    else if (target.done) why = '已集齐/已获得';
    else if (target.blocked) why = target.why;
    if (why) {
      state.loop.last = '未启动：' + why;
      log('warn', 'loop: not started', { why, key });
      refreshUi();
      return why;
    }
    if (state.loop.running) {
      if (farmKey(state.loop.target) === key) return null;
      state.loop.stop('切换刷取目标：' + displayItem(target.item));
    }
    // 手动一键开刷时自动让出冲突的后台自动队列，避免 1.2s 后被自动拉走
    if (state.tbSchedRunning) { state.tbSchedRunning = false; state.tbSchedCur = ''; try { localStorage.setItem('pcopt-sched-on', '0'); } catch {} }
    if (state.tbLegRunning) { state.tbLegRunning = false; try { tbSaveLegRunning(); } catch {} }
    if (state.tbEliteRunning) state.tbEliteRunning = false;
    if (state.tbMegaStoneRunning) { state.tbMegaStoneRunning = false; state.tbMegaStoneCur = ''; }
    if (state.hunt?.running) state.hunt.stop('道具循环器已启动');
    if (state.poke?.running) state.poke.stop('道具循环器已启动');
    state.loopSel = key;
    state.loop.start(target);
    try { tbAddLog('▶ 启动道具循环：' + displayItem(target.item) + '（第 ' + (target.ch + 1) + ' 章 ' + chapLabelAt(target.ch) + '）'); } catch {}
    return null;
  }
  function tbStartItemLoopDirect(key) {
    if (state.loop?.running && farmKey(state.loop.target) === key) {
      state.loop.stop('已手动停止');
      return null;
    }
    return startZoneLoop(key);
  }
  function startGemLoop(key, sec) {
    if (!state.loop) state.loop = new ZoneLooper();
    const save = readSave();
    if (!state.data?.megaStones) return '未启动：游戏数据还没就绪';
    if (!save?.adv) return '未启动：无存档';
    const rows = megaStoneSources(state.data, save);
    const ctx = gemCtx(state.data, save, Date.now(), rows);
    const r = rows.find(x => x.key === key);
    let target;
    if (sec === 'spot') {
      const pick = gemSpotTargetOf(state.data, ctx, r || {});
      if (pick.why) return '未启动：' + pick.why;
      target = pick.target;
    } else {
      if (!r || !r.wild) return '未启动：这块超级石没有野生产途';
      if (gemVerOf(r) === null) return '未启动：这块石头的两版都已到手';
      const rk = gemWildRank(state.data, save, ctx, r);
      const pick = rk?.best || rk?.alt;
      const ch = pick?.ch ?? gemPlaces(ctx, r.wild.at)[0]?.ch;
      if (ch == null) return '未启动：野生落点没对上任何已解锁章节';
      target = gemLoopTarget(state.data, r, ch, pick?.zones || gemPlaces(ctx, r.wild.at).map(h => h.step.name));
    }
    if (state.loop.running) {
      if (farmKey(state.loop.target) === farmKey(target)) return null;   // 已经在挂这一块，再点不重复启动
      state.loop.stop('切换至超级石循环：' + displayItem(r.key));
    }
    if (state.poke?.running) state.poke.stop('超级石循环已启动');
    const why = startGemTarget(target);
    if (!why) try { tbAddLog('▶ 启动超级石循环：' + displayItem(r.key) + '（' + (sec === 'spot' ? '定点' : '野生') + '）'); } catch {}
    return why || null;
  }
  function startGemTarget(target) {
    if (!state.loop) state.loop = new ZoneLooper();
    if (state.hunt?.running) state.hunt.stop('超级石循环已启动');
    state.loopSel = farmKey(target);
    state.loop.start(target);
    return null;
  }
  function gemLoopClick(act, key, sec) {
    if (act === 'gemstop') {
      if (!state.loop?.running) return '循环已经停了。';
      state.loop.stop('已手动停止超级石循环');
      return null;
    }
    const why = startGemLoop(key, sec);
    return why ? why + '。' : null;
  }
  function startPokemonHunt(key) {
    if (!state.poke) state.poke = new PokemonHunter();
    const save = readSave();
    const target = key ? specialSpawns(state.data, save).find(t => pokeKey(t) === key) : null;
    let why = null;
    if (!save?.adv) why = '无存档';
    else if (!state.data?.cfg?.WEATHER) why = 'bundle 中缺少天气表';
    else if (!target) why = '请先选择特殊出现';
    else if (save.dex?.[target.id]) why = '已捕获';
    else if (target.blocked) why = target.why;
    if (why) {
      state.poke.last = '未启动：' + why;
      log('warn', 'poke: not started', { why, key });
      refreshUi();
      return;
    }
    state.pokeSel = key;
    state.poke.start(target);
  }
  function refreshHuntCards(el, save, now) {
    const roam = roamList(save, now);
    for (const b of el?.querySelectorAll('[data-roam]') || []) {
      const r = roam.find(x => String(x.id) === b.dataset.roam);
      if (!r) continue;
      const left = mmss(r.until - now) + (save?.roam?.at?.[r.id]?.x2 ? ' ×2' : '');
      const small = b.querySelector('small');
      if (small) small.textContent = `第 ${r.ch} 章${chapterRegionTag(state.data, r.ch)} · ${left}`;
      b.title = `${displayName(r.id)} · 第 ${r.ch} 章${chapterRegionTag(state.data, r.ch)} ${chapLabelAt(r.ch)} · ${left}`;
    }
  }
  function refreshGemCards(el, save, now) {
    const cards = [...el?.querySelectorAll('[data-det="gems-raid"] [data-gem]') || []];
    if (!cards.length || !state.data) return;
    for (const b of cards) {
      const row = megaRaidBoard(state.data, save || {}, now).find(x => x.key === b.dataset.gem);
      if (!row || !row.can) continue;                     // 门槛没到的卡没有倒计时，也就没什么可刷新的
      const { chip, why } = raidChipOf(row, now);
      const sh = gemChasingShiny(save, row.key);           // 改追闪光版：图标右上角的角标由 cardHtml 画，这里只补文字
      const small = b.querySelector('small');
      if (small) small.textContent = chip;                 // 图标只留倒计时，天气在 title 里
      b.title = `${displayItem(row.key)} · ${displayName(row.mega)}${sh ? ' · ✦ 闪光版' : ''} · ${chip} — ${why}`;
    }
  }
  const itemSrc = item => item === 'coin' ? 'assets/ui/coin-case.png'
    : item === 'link-cable' ? 'assets/ui/link-cable.svg'
      : `assets/items/${item}.png`;
  function farmLabel(t) {
    const chap = chapLabelAt(t.ch);
    const zones = t.zones.map(zhZoneName).join(', ');
    const goal = t.kind === 'cell' ? `×${t.upTo || 100}（野生 ${Math.round((t.p || 0.05) * 100)}%）`
      : t.kind === 'soul' ? `×${t.upTo || 108}（幽灵 ${Math.round((t.p || 0.2) * 100)}%）`
        : t.kind === 'spiritomb' ? '夜晚触发花岩怪'
          : t.kind === 'loot' ? Math.round((t.p || 0) * 100) + '%'
            : t.kind === 'quest' ? '×' + t.upTo : '一次性';
    return `${t.kind === 'spiritomb' ? '花岩怪（灵魂之塔）' : displayItem(t.item)} · 第 ${t.ch + 1} 章${chapterRegionTag(state.data, t.ch)} ${chap} · ${zones} · ${goal}`
      + (t.done ? ' ✓' : '') + (t.blocked ? ' · ' + t.why : '');
  }
  const loopProgress = (t, save) => !t ? ''
    : t.kind === 'gem' ? `${displayItem(t.item)} · 两版集齐才停`
      : t.kind === 'gem-spot' ? `${displayItem(t.item)} · 定点每 ${t.every} 场判定一次，判定到手即停`
        : t.kind === 'cell' ? `${keyHeld(save, t.item)}/${t.upTo || 100} ${displayItem(t.item)}`
          : t.kind === 'soul' ? `${save?.items?.[t.item] || 0}/${t.upTo || 108} ${displayItem(t.item)}`
            : t.kind === 'spiritomb' ? '夜晚进灵魂之塔捕获花岩怪'
              : t.kind === 'quest' ? `${save?.items?.[t.item] || 0}/${t.upTo} ${displayItem(t.item)}`
                : t.kind === 'loot' ? `${Math.round((t.p || 0) * 100)}% ${displayItem(t.item)}`
                  : displayItem(t.item);
  function pokeLabel(t, now) {
    const chap = chapLabelAt(t.ch);
    const zones = t.zones.map(zhZoneName).join(', ');
    const conds = t.window?.src ? condsText(t.window.src) : stageConds(t.stage);
    const w = t.window;
    const when = w
      ? (w.from <= now ? '出现窗口已开放' : hhmm(new Date(w.from)) + '（' + dhm(w.from - now) + '后）')
      : '3天内无出现窗口';
    return `${pokeName(state.data, t.id)} · 第 ${t.ch} 章${chapterRegionTag(state.data, t.ch)}${chap ? ' ' + chap : ''} · ${zones} · ${conds} · ${when}`
      + (t.why ? ' · ' + t.why : '');
  }
  const FARM_SECTIONS = [
    {
      title: '目标刷取',
      hint: '每个目标的最佳章节',
      picks: [
        { key: 'money', label: '金钱', loop: 'Legend Badge', metric: '₽990K/小时', note: '快速循环，终局队伍', berries: ['lansat-berry'] },
        { key: 'exp', label: '经验', loop: 'Kanto League', metric: '72M XP/小时', note: '1 只主力 + 5 只练级', berries: ['pinap-berry'] },
        { key: 'overall', label: '综合', loop: 'Giant Chasm', metric: '₽820K + 35M XP + 20M 糖果/小时', note: '最佳组合', berries: ['lansat-berry', 'pinap-berry'] },
        { key: 'candy', label: '糖果', loop: 'Kanto Victory Road', metric: '23M 糖果 XP/小时', note: '经验糖果' }
      ]
    },
    {
      title: '树果刷取',
      hint: '每小时期望（攻略估算）',
      picks: [
        { key: 'starf', label: '星桃果', loop: 'Giant Chasm', metric: '0.9/小时', note: '8 枚徽章', items: ['starf-berry'] },
        { key: 'nanab', label: '蕉香果 / 谜芝果', loop: 'Freeze Badge', metric: '各 4.4/小时', note: '6 枚徽章', items: ['nanab-berry', 'enigma-berry'] },
        { key: 'golden', label: '金色蔓莓果', loop: 'Balance Badge', metric: '5.3/小时', note: '3 枚徽章', items: ['golden-razz-berry'] },
        { key: 'lansat', label: '兰萨果 / 凰梨果', loop: 'Trio Badge', metric: '各 7.2/小时', note: '最佳具名循环', items: ['lansat-berry', 'pinap-berry'] }
      ]
    }
  ];
  const ZH_BERRY = {
    'razz-berry': '蔓莓果', 'golden-razz-berry': '金色蔓莓果', 'cheri-berry': '樱子果', 'bluk-berry': '墨莓果',
    'nanab-berry': '蕉香果', 'enigma-berry': '谜芝果', 'pinap-berry': '凰梨果', 'lansat-berry': '兰萨果',
    'starf-berry': '星桃果', 'rowap-berry': '雾莲果', 'pomeg-berry': '榴石果', 'belue-berry': '靛莓果'
  };
  const ZH_TIER = { common: '普通', uncommon: '少见', rare: '稀有' };
  const zhBerry = k => ZH_BERRY[k] || state.data?.itemNames?.[k] || k || '';
  const BERRY_EXTRA_GATE = { 'rowap-berry': '需解锁游走宝可梦', 'pomeg-berry': '需解锁群战地区' };
  function berryGain(data, key) {
    const row = data?.cfg?.BUFF_BERRIES?.[key];
    if (!row) return '';
    const m = row.mult ?? 1, stay = data.cfg.ROAMING?.STAY_MIN;
    return {
      capture: `捕获率 ×${m}`,
      rare: row.only ? `野外只出${ZH_TIER[row.only] || row.only}（稀有度更高的刷不到）`
        : `${ZH_TIER[row.tier] || '稀有'}概率 ×${m}`,
      dex: `未收录宝可梦概率 ×${m}`, xp: `经验 ×${m}`, money: `金钱 ×${m}`, shiny: `闪光概率 ×${m}`,
      roam: `游走停留 ×${m}${stay ? '（' + stay + '分钟起）' : ''}`, horde: `群战出现率 ×${m}`
    }[row.family] || '';
  }
  function berrySources(data, key) {
    const cfg = data?.cfg || {}, out = [];
    const town = cfg.TOWN_EVENT?.itemWeights?.[key];
    if (town) {
      const badges = cfg.BERRY_BADGES?.[key] || 0;
      out.push(`小镇事件 · 权重 ${town}${badges ? ` · 需 ${badges} 枚徽章` : ''}`);
    }
    const shop = (cfg.TOWER_SHOP || []).find(s => s?.id === key);
    if (shop) out.push(`对战塔商店 ${shop.price}${shop.minFloor ? ` · ${shop.minFloor} 层起` : ''}${shop.ship ? ` · 需${capText(shop.ship)}` : ''}`);
    const bands = cfg.UNDERGROUND?.LOOT?.BANDS || [];
    for (const r of cfg.UNDERGROUND?.LOOT?.ITEMS || []) {
      if (!r || r.kind !== 'item') continue;
      if (r.id !== key && !(Array.isArray(r.of) && r.of.includes(key))) continue;
      const at = (r.w || []).findIndex(w => w > 0);
      const share = Array.isArray(r.of) ? r.of.length - 1 : 0;
      out.push(`地下远征 ${r.guard ? '守卫层' : '挖墙'} · 约 ${at >= 0 && bands[at] != null ? bands[at] : 1} 层起${share ? ` · 与 ${share} 种同组` : ''}`);
      break;
    }
    if (BERRY_EXTRA_GATE[key]) out.push(BERRY_EXTRA_GATE[key]);
    return out;
  }
  function berryNote(data, keys) {
    return (keys || []).map(k => {
      if (!data?.cfg?.BUFF_BERRIES?.[k]) return zhBerry(k);
      const src = berrySources(data, k);
      return `${zhBerry(k)}：${berryGain(data, k)}${src.length ? '（' + src.join('；') + '）' : ''}`;
    }).filter(Boolean).join('\n');
  }
  const BADGE_SPRITE = {
    boulder: ['frlg', 1], cascade: ['frlg', 2], thunder: ['frlg', 3], rainbow: ['frlg', 4],
    soul: ['frlg', 5], marsh: ['frlg', 6], volcano: ['frlg', 7], earth: ['frlg', 8],
    zephyr: ['gsc', 1], hive: ['gsc', 2], plain: ['gsc', 3], fog: ['gsc', 4],
    mineral: ['gsc', 5], storm: ['gsc', 6], glacier: ['gsc', 7], rising: ['gsc', 8],
    stone: ['rse', 1], knuckle: ['rse', 2], dynamo: ['rse', 3], heat: ['rse', 4],
    balance: ['rse', 5], feather: ['rse', 6], mind: ['rse', 7], rain: ['rse', 8],
    coal: ['dppt', 1], forest: ['dppt', 2], cobble: ['dppt', 3], fen: ['dppt', 4],
    relic: ['dppt', 5], mine: ['dppt', 6], icicle: ['dppt', 7], beacon: ['dppt', 8],
    trio: ['bw', 1], basic: ['bw', 2], insect: ['bw', 3], bolt: ['bw', 4],
    quake: ['bw', 5], jet: ['bw', 6], freeze: ['bw', 7], legend: ['bw', 8]
  };
  const SCENE_SHEET_REGION = { frlg: 'kanto', gsc: 'johto', rse: 'hoenn', dppt: 'sinnoh', bw: 'unova' };
  const SCENE_CHAPTER_ALIAS = {
    'mt-chimney': 'Mont Chimnée', 'galactic-hq': 'QG Galaxie', 'the-lakes': 'Les Lacs',
    'the-crisis': 'La crise', 'radio-tower': 'Tour Radio', 'distortion-world': 'Monde Distorsion'
  };
  const guideSlug = s => String(s || '').normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  const sceneStepSrc = (step, reg) => {
    const scenes = state.data?.scenes;
    if (!scenes || !step) return null;
    const art = k => k == null ? null : scenes.catalog[k] || null;
    if (step.type === 'heal' || step.kind === 'heal' || step.bg === 'pokecenter') return art(50);
    if (step.scene != null) { const p = art(step.scene); if (p) return p; }
    if (reg === 'unova' && scenes.unova?.[step.name || step.zone] != null) {
      const p = art(scenes.unova[step.name || step.zone]);
      if (p) return p;
    }
    return art(scenes.places[step.name || step.zone]) || art(scenes.bg[step.bg] ?? scenes.bg[step.fallback] ?? 1);
  };
  function chapterForLoop(name) {
    const chapters = state.data?.chapters || [];
    if (!chapters.length) return null;
    const regOf = c => c.reg || 'kanto';
    const gymOf = c => (c.steps || []).find(s => s.kind === 'gym' && s.badge && !s.champion);
    const repOf = c => {
      const steps = c.steps || [];
      return [...steps].reverse().find(s => s.kind === 'gym') || [...steps].reverse().find(s => s.kind === 'static')
        || steps.find(s => s.bg === 'cave' && s.kind !== 'heal') || steps[steps.length - 1];
    };
    const nm = String(name || '').trim();
    const badge = /^(.+) badge$/i.exec(nm);
    if (badge) {
      const hit = BADGE_SPRITE[badge[1].toLowerCase()];
      if (!hit) return null;
      const reg = SCENE_SHEET_REGION[hit[0]];
      const fr = Object.entries(state.data?.badges?.[reg] || {}).find(([, n]) => n === hit[1])?.[0];
      const i = chapters.findIndex(c => regOf(c) === reg && !c.league && gymOf(c) && guideSlug(gymOf(c).badge) === guideSlug(fr));
      return i < 0 ? null : { ch: i, step: gymOf(chapters[i]), chapter: chapters[i] };
    }
    const league = /^(.*?)\s*league$/i.exec(nm);
    if (league) {
      const reg = guideSlug(league[1]);
      const hits = chapters.map((c, i) => ({ c, i })).filter(x => x.c.league && regOf(x.c) === reg);
      const h = hits[hits.length - 1];
      return h ? { ch: h.i, step: repOf(h.c), chapter: h.c } : null;
    }
    const pref = /^(Kanto|Johto|Hoenn|Sinnoh|Unova)\s+(.+)$/i.exec(nm);
    const reg = (pref ? pref[1] : '').toLowerCase() || null;
    const slug = guideSlug(pref ? pref[2] : nm);
    const direct = chapters.findIndex(c => (!reg || regOf(c) === reg)
      && (guideSlug(englishText(c.name)) === slug || guideSlug(c.name) === slug));
    if (direct >= 0) return { ch: direct, step: repOf(chapters[direct]), chapter: chapters[direct] };
    let best = null, bestScore = 0;
    for (let i = 0; i < chapters.length; i++) {
      const c = chapters[i];
      if (c.league || (reg && regOf(c) !== reg)) continue;
      for (const s of c.steps || []) {
        let score = 0;
        for (const a of s.areas || []) {
          const seg = guideSlug(String(a).replace(/^[a-z]+:/, ''));
          const bare = seg.replace(/^(kanto|johto|hoenn|sinnoh|unova|unys|bw|rse|dppt|gsc)-/, '');
          score = Math.max(score, seg === slug || bare === slug || bare === slug + '-area' ? 4
            : seg.startsWith(slug + '-') || bare.startsWith(slug + '-') ? 3
            : seg.includes('-' + slug + '-') || seg.endsWith('-' + slug) ? 1 : 0);
        }
        if (score > bestScore) { bestScore = score; best = { ch: i, step: s, chapter: c }; }
      }
    }
    if (best) return best;
    const alias = SCENE_CHAPTER_ALIAS[slug];
    const idx = alias ? chapters.findIndex(c => guideSlug(c.name) === guideSlug(alias)) : -1;
    return idx < 0 ? null : { ch: idx, step: repOf(chapters[idx]), chapter: chapters[idx] };
  }
  function activeFarmPicks(save) {
    const adv = save?.adv;
    const loops = adv?.loops || [];
    if (!state.data || !loops.length || adv?.zone || adv?.event || adv?.league || adv?.tower) return [];
    // 只有「循环开关开启 且 当前人真在这一章里」才算正在快捷刷取；留在别章的旧 🔁 偏好绝不误报、绝不锁死面板！
    return FARM_SECTIONS.flatMap(s => s.picks).filter(p => {
      const h = chapterForLoop(p.loop);
      return h && hasLoop(save, h.ch) && onChapter(save, h.ch);
    });
  }
  function farmPicksHtml(save, hunterBusy = false) {
    const unlocked = save?.adv?.unlocked ?? 0;
    const inOtherMode = !!(save?.adv?.zone || save?.adv?.event || save?.adv?.league || save?.adv?.tower);
    const body = FARM_SECTIONS.map(sec => {
      const rows = sec.picks.map(p => {
        const hit = state.data ? chapterForLoop(p.loop) : null;
        const ch = hit ? hit.ch : null;
        const looped = ch != null && hasLoop(save, ch);
        const on = looped && !inOtherMode && onChapter(save, ch);
        return { p, ch, art: hit ? sceneStepSrc(hit.step, hit.chapter.reg || 'kanto') : null,
          on, looped, locked: !state.data || ch == null || ch > unlocked };
      }).sort((x, y) => x.locked - y.locked);
      const picks = rows.map(({ p, ch, art, on, looped, locked }) => {
        const berries = p.items || p.berries || [];
        const berryLine = state.data ? berries.map(k => `${zhBerry(k)} ${berryGain(state.data, k)}`).filter(s => s.trim()).join('；') : '';
        const why = hunterBusy ? '捕捉器运行中：请先停止'
          : !state.data ? '等待游戏数据'
            : ch == null ? '未在 bundle 中找到章节'
              : ch > unlocked ? `第 ${ch + 1} 章尚未解锁`
                : `${zhLoop(p.loop)} · 第 ${ch + 1} 章 · 点击${on ? '关闭本章循环' : '立即切入刷取'}`;
        const hint = [why, state.data ? berryNote(state.data, berries) : ''].filter(Boolean).join('\n');
        const runs = on ? ` · 已循环 ${save.adv.runs ?? 0} 次` : '';
        const pill = on ? `<i class="pcopt-pill on">正在刷取${runs}</i>`
          : looped ? '<i class="pcopt-pill">已勾循环(点此切入)</i>'
            : locked ? `<i class="pcopt-pill lock">${ch == null ? '无' : '解锁第 ' + (ch + 1) + ' 章'}</i>` : '';
        return `<button class="pcopt-farm-btn${on ? ' on' : ''}${locked ? ' locked' : ''}" data-farm-pick="${esc(p.key)}"${locked || hunterBusy || state.farmBusy ? ' disabled' : ''} title="${esc(hint)}"${art ? ` style="--hero:url('${esc(art)}')"` : ''}>
          <span class="pcopt-farm-art">${pill}</span>
          <span class="pcopt-farm-txt"><b>${esc(p.label)}</b><small>${esc(zhLoop(p.loop))} · ${esc(p.metric)}</small><small>${esc(p.note || '')}</small>${berryLine ? `<small>${esc(berryLine)}</small>` : ''}</span>
        </button>`;
      }).join('');
      return `<div class="pcopt-farm"><div class="pcopt-title" style="margin-top:8px"><span>${esc(sec.title)}</span><span class="pcopt-mut">${esc(sec.hint || '')}</span></div><div class="pcopt-farm-grid">${picks}</div></div>`;
    }).join('');
    return body + (state.farmStatus ? `<div class="pcopt-mut">${esc(state.farmStatus)}</div>` : '');
  }
  async function setFarmLoop(pick) {
    if (state.farmBusy) return;
    const save = readSave();
    if (!save?.adv) { state.farmStatus = '尚无存档'; refreshUi(); return; }
    if (state.hunt?.running || state.loop?.running || state.poke?.running) {
      state.farmStatus = '请先停止运行中的捕捉器或道具循环器';
      refreshUi();
      return;
    }
    const hit = state.data ? chapterForLoop(pick.loop) : null;
    if (!hit) { state.farmStatus = `${zhLoop(pick.loop)}：未在 bundle 中找到章节`; refreshUi(); return; }
    if (hit.ch > (save.adv.unlocked ?? 0)) {
      state.farmStatus = `${zhLoop(pick.loop)}：第 ${hit.ch + 1} 章尚未解锁`;
      refreshUi();
      return;
    }
    const gen = ++state.farmGen;
    const alive = () => gen === state.farmGen;
    const isActiveHere = hasLoop(save, hit.ch) && onChapter(save, hit.ch) && !save.adv.zone && !save.adv.event;
    state.farmBusy = true;
    state.farmStatus = `${pick.label}：${isActiveHere ? '正在关闭循环…' : '正在切入刷取…'}`;
    refreshUi();
    try {
      const cur = readSave();
      if (isActiveHere) {
        const ok = await dropChapterLoop(hit.ch, alive);
        if (alive()) state.farmStatus = ok ? `${pick.label}：已关闭 ${zhLoop(pick.loop)} 的循环` : `${pick.label}：未能自动关掉循环，请手动点一下章节旁的 🔁`;
        return;
      }
      const res = await restartChapterViaMap(hit.ch, null, alive);
      if (!alive()) return;
      const looped = res.loopSet != null || res.loopWas;
      state.farmStatus = res.ok
        ? `${pick.label}：正在刷取 ${zhLoop(pick.loop)}（第 ${hit.ch + 1} 章），循环${looped ? '已开启' : '未开启'}`
        : `${pick.label}：未启动（${zhWhy(res.why)}）${looped ? ' · 循环已开启' : ''}`;
    } catch (e) {
      logError('farm: set loop', e);
      if (alive()) state.farmStatus = `${pick.label}：${e.message}`;
    } finally {
      if (alive()) { state.farmBusy = false; refreshUi(); }
    }
  }
  const GEM_RANK_ROMAN = ['—', 'I', 'II', 'III', 'IV', 'V'];
  const gemPct = r => r == null ? '' : (r * 100).toFixed(r * 100 < 1 ? 1 : 0) + '%';
  const winPct = w => w == null ? '' : w >= .995 ? '100%' : w <= 0 ? '0%'
    : (w * 100 < 10 ? (w * 100).toFixed(1) : String(Math.round(w * 100))) + '%';
  function gemPlace(p) {
    const s = String(p || '');
    if (!s) return '';
    if (!s.includes(':')) return zhZoneName(s);
    const [reg, zone] = s.split(':');
    return (reg ? capText(reg) + '·' : '') + (zone === '*' ? '任意地点' : zhZoneName(zone));
  }
  function gemCond(c) { return c ? ' · ' + zhCond(c) : ''; }
  function chapterShortLabel(data, index) {
    const ch = data?.chapters?.[index];
    if (!ch) return '';
    const local = chapterLocalNo(data, index);
    return capText(ch.reg || 'kanto') + '·' + (local > 0 ? String(local).padStart(2, '0') : '') + chapLabelAt(index);
  }
  function gemSpots(data, ctx, at) {
    const short = new Set(), full = new Set(), zones = new Set();
    for (const p of [].concat(at == null ? [] : at)) {
      const s = String(p || '');
      if (!s) continue;
      const cut = s.indexOf(':');
      const zone = cut < 0 ? s : s.slice(cut + 1);
      const hits = zone === '*' ? [] : gemPlaces(ctx, s);
      if (!hits.length) { const g = gemPlace(s); if (g) { short.add(g); full.add(g); zones.add(g); } continue; }
      if (zone) { const gz = gemPlace(s); if (gz) zones.add(gz); }
      for (const { ch } of hits) {
        const label = chapterShortLabel(data, ch);
        if (!label) continue;
        short.add(label);
        full.add(label + (zone ? '·' + zhZoneName(zone) : ''));
      }
    }
    return { short: [...short], full: [...full], zones: [...zones] };
  }
  const towerTop = save => Math.max(+save?.tower?.top || 0, +save?.tower?.best?.floor || 0);
  const gemHas = (r, shiny) => (shiny ? r.sReady + r.sUsed : r.ready + r.used) > 0;
  const gemVerOf = r => !gemHas(r) ? 'normal' : gemHas(r, true) ? null : 'shiny';
  function gemChasingShiny(save, key) {
    const inv = save?.mega || {};
    const has = bag => { const v = inv[bag]?.[key]; return Array.isArray(v) ? +v[0] + +v[1] > 0 : false; };
    return has('g') && !has('s');
  }
  function gemMilestone(data, save, r, kind, shiny = false) {
    const star = shiny ? '闪光' : '';
    if (kind === 'rank' && r.rank) {
      const need = r.rank.rankMax || data?.cfg?.UNDERGROUND?.RANK_MAX || 5;
      const want = +r.rank.species;
      const bestRank = sh => {
        let n = 0;
        for (const m of [...(save?.mons || []), ...(save?.pension?.mons || []).map(p => p?.mon),
          ...(save?.under?.slots || []).flatMap(s => s?.mons || [])]) {
          if (!m || !!m.shiny !== sh) continue;
          const base = baseOfSim(data, +m.id);
          if ((base == null ? +m.id : +base) !== want) continue;
          n = Math.max(n, +m.rank || 0);
        }
        return n;
      };
      const plain = bestRank(false), shin = bestRank(true), at = shiny ? shin : Math.max(plain, shin);
      return { text: `${star}等阶 ${at}/${need}`, done: at >= need,
        need: at >= need ? '' : `需把${star} ${displayName(r.rank.species)} 升到 ${need} 阶（当前 ${at}）`,
        detail: shiny ? `需一只闪光的 ${displayName(r.rank.species)} 在地下通道升到 ${need} 阶（现在最高 ${shin} 阶）；普通个体的等阶只算普通版`
          : `普通个体最高 ${plain} 阶、闪光个体最高 ${shin} 阶，满 ${need} 阶即送对应那块（Mega 后等阶仍保留）` };
    }
    if (kind === 'tower' && r.tower) {
      const top = towerTop(save), goal = shiny ? r.tower.shiny : r.tower.floor;
      return { text: `累计 ${top}/${goal} 层`, done: top >= goal,
        need: top >= goal ? '' : `需战斗塔累计 ${goal} 层（当前 ${top}）`,
        detail: `普通版累计 ${r.tower.floor} 层、闪光版 ${r.tower.shiny} 层（当前 ${top} 层）· 层数同游戏自己的 a.Tower.top()` };
    }
    if (kind === 'hatch' && r.hatch) {
      const n = r.hatch.n || [0, 0], need = r.hatch.need || 0;
      const at = shiny ? Math.min(n[1], need) : Math.max(Math.min(n[0], need), Math.min(n[1], need));
      return { text: `${star}孵化 ${at}/${need}`, done: at >= need,
        need: at >= need ? '' : `还需${star}孵化 ${Math.max(0, need - at)} 只 ${displayName(r.hatch.species)}`,
        detail: `普通已孵 ${Math.min(n[0], need)}/${need}、闪光已孵 ${Math.min(n[1], need)}/${need}（计数在 ${displayName(r.hatch.species)} 于培育屋孵出来时才走，两版各一套）` };
    }
    if (kind === 'egg' && r.egg) {
      const want = baseOfSim(data, +r.egg.species);
      const held = sh => want != null && (save?.mons || []).some(m => m && m.egg && baseOfSim(data, +m.id) === want && !!m.shiny === sh);
      const got = shiny ? held(true) : held(false) || held(true);
      return { text: got ? `${star}蛋已在身` : shiny ? '待带闪光蛋' : '待带蛋', done: !!got,
        need: got ? '' : `需带一颗${star} ${displayName(r.egg.species)} 的蛋`,
        detail: shiny ? `需一颗闪光的 ${displayName(r.egg.species)} 蛋带在身上，孵化那一刻送闪光版`
          : '身上带一颗这只的蛋，孵化那一刻就掉；蛋不占计数' };
    }
    if (kind === 'mine' && r.mine) return { text: `概率 ${gemPct(r.mine.rateNow || r.mine.rate)}`, done: false, need: '',
      detail: shiny ? '第 5 档晶洞只出还没拿全的石头；普通版已在手 → 开出来必是闪光版' : '第 5 档晶洞只出还没拿全的石头' };
    if (kind === 'push' && r.push) {
      const mc = r.push.mc, due = mc != null && mc >= r.push.every;
      return { text: mc == null ? '投币进度未知' : `投币 ${Math.min(mc, r.push.every)}/${r.push.every}`,
        badge: due ? 'Mega 球在盘' : null, done: !!due,
        need: due ? '' : mc == null ? '本轮还没投过 Mega 球' : `还需投 ${Math.max(0, r.push.every - mc)} 个球`,
        detail: mc == null ? '本轮还没投过币' : `本轮已投 ${mc} 个球，中间槽每 ${r.push.every} 球落一颗 Mega 球` };
    }
    return null;
  }
  const gemGroupOf = r => r.raid ? 'raid' : r.wild ? 'wild' : r.spot ? 'spot' : r.push ? 'push' : r.mine ? 'mine'
    : (r.rank || r.egg || r.tower || r.hatch) ? 'mile' : 'legend';
  function gemSource(data, r, rk) {
    const name = id => displayName(id);
    const bits = [];
    if (r.raid) {
      const ch = r.raid.ch == null ? '' : `第 ${r.raid.ch + 1} 章 `;
      const MC = data.cfg?.MEGA_CHAPTER || {};
      const gemRate = r.raid.gem ?? MC.GEM;
      const shinyRate = r.raid.shiny ? 1 : MC.SHINY;
      bits.push(['raid', `Mega 首领 · ${capText(r.raid.reg)} ${ch}${zhChapterName(r.raid.chapter)}`
        + (r.raid.at?.length ? '（' + r.raid.at.map(zhZoneName).join('/') + '）' : '')
        + gemCond(r.raid.when),
        [
          gemRate == null ? '' : `胜利后 ${gemPct(gemRate)} 掉落${r.raid.shiny ? '，且必是闪光' : ` · 闪光 ${gemPct(shinyRate)}`}`,
          '首领等级同游走神兽',
          r.raid.power == null && MC.POWER == null ? '' : `攻击 ×${r.raid.power ?? MC.POWER} / 生命 ×${r.raid.hp ?? MC.HP}（还会随光环放大）`,
          MC.EVENT ? `${r.raid.when ? '该天气到位后' : '章节到位后'}约 ${(MC.EVENT * 100).toFixed(1)}% 的时段才会刷出` : '',
          r.raid.shiny ? '拿到闪光石后这个首领不再出现' : '',
          r.raid.trainer ? '训练师 ' + ((window.I18N && window.I18N['zh-Hans']?.[r.raid.trainer]) || r.raid.trainer) : '',
        ].filter(Boolean).join(' · ')]);
    }
    if (r.wild) {
      const where = rk?.place || (r.wild.at?.length ? r.wild.at.map(gemPlace).join('、') : '全地区野外');
      bits.push(['wild', `野生 · ${where}${gemCond(r.wild.when)} · ${r.wild.rateNow ? '含保底' : '捕获'} ${gemPct(r.wild.rateNow || r.wild.rate)}/次`,
        `家族：${(r.wild.fam || []).map(name).join('、')}（进化链任一形态捕获都算） · 累计尝试 ${r.tries} 次`
        + (r.wild.count ? ` · 已连续 ${r.wild.count} 次没掉，第 ${r.wild.from} 次起每次 +${gemPct(r.wild.step)}` : '')
        + (rk?.full ? ` · 各章一轮：${rk.full}` : '')]);
    }
    if (r.spot) {
      bits.push(['spot', `定点 · ${gemPlace(r.spot.at)}${gemCond(r.spot.when)} · 含保底 ${gemPct(r.spot.rate)}/次`,
        `队伍需全部在队：${(r.spot.team || []).map(name).join('、')} · 每 ${r.spot.every} 场战斗才判定一次`
        + (r.spot.visits ? ` · 已判定 ${r.spot.visits} 次` : '')
        + (r.cool ? ` · 还需 ${r.cool} 场` : '')]);
    }
    if (r.push) {
      const short = r.push.mc == null ? '' : ` · 还差 ${Math.max(0, r.push.every - r.push.mc)} 球`;
      bits.push(['push', `游戏城 · 推币机 Mega 球${short}`,
        `每投 ${r.push.every} 个球中间槽落下一颗 Mega 球，接到即得`
        + (r.push.mc == null ? '' : ` · 本轮已投 ${r.push.mc} 球`)]);
    }
    if (r.mine) bits.push(['mine', `地下通道 · 开第 5 档晶洞 ${r.mine.rateNow ? '含保底 ' : ''}${gemPct(r.mine.rateNow || r.mine.rate)}/次`,
      '晶洞只出还没拿全的石头'
      + (r.mine.count ? `；已连续 ${r.mine.count} 次没掉石，第 ${r.mine.from} 次起每次 +${gemPct(r.mine.step)}` : '')]);
    if (r.rank) bits.push(['mile', `地下通道 · ${name(r.rank.species)} 提升到等阶${GEM_RANK_ROMAN[Math.min(r.rank.rankMax, 5)]}`,
      '提升等阶是这只宝可梦在地下通道打上去的，Mega 后仍然保留']);
    if (r.egg) bits.push(['mile', `培育屋 · ${name(r.egg.species)} 带蛋孵化`, '蛋在身上一旦孵化就掉']);
    if (r.tower) bits.push(['mile', `战斗塔 · 累计 ${r.tower.floor} 层`, `闪光石需累计 ${r.tower.shiny} 层`]);
    if (r.hatch) {
      const n = r.hatch.n || [0, 0];
      bits.push(['mile', `培育屋 · 孵化 ${r.hatch.need} 只 ${name(r.hatch.species)}`,
        `普通已孵 ${Math.min(n[0], r.hatch.need)}/${r.hatch.need} · 闪光已孵 ${Math.min(n[1], r.hatch.need)}/${r.hatch.need}`]);
    }
    if (r.legend) bits.push(['legend', '传说 Mega · 无固定来源', '随传说形态本身获得，不参与刷取']);
    return bits;
  }
  function megaStonesHtml(save) {
    const data = state.data;
    if (!data?.megaStones) return '';
    const rows = megaStoneSources(data, save || {});
    if (!rows.length) return '';
    const got = r => (r.ready + r.used) > 0;
    const gotS = r => (r.sReady + r.sUsed) > 0;
    const mark = r => r.legend ? '传说' : got(r) && gotS(r) ? '已集齐' : got(r) ? '已得普通' : gotS(r) ? '已得闪光' : '未得';
    const GROUPS = [['raid', 'Mega 章节首领'], ['wild', '野生同行'], ['spot', '定点到访'], ['push', '游戏城推币机'], ['mine', '地下晶洞'], ['mile', '里程碑'], ['legend', '传说 Mega']];
    const order = { '未得': 0, '已得普通': 1, '已得闪光': 1, '已集齐': 2, '传说': 3 };
    const bucket = new Map(GROUPS.map(([k]) => [k, []]));
    for (const r of rows) bucket.get(gemGroupOf(r)).push({ r, src: gemSource(data, r) });
    const missing = rows.filter(r => !r.legend && !got(r) && !gotS(r)).length;
    const body = GROUPS.map(([key, title]) => {
      const list = bucket.get(key);
      if (!list.length) return '';
      const shown = state.gemAll ? list : list.filter(x => order[mark(x.r)] === 0);
      if (!shown.length) return '';
      shown.sort((a, b) => order[mark(a.r)] - order[mark(b.r)] || String(a.r.key).localeCompare(String(b.r.key)));
      return `<div class="pcopt-sub">${title} <span class="pcopt-mut">${shown.length}${state.gemAll ? '/' + list.length : ''}</span></div>`
        + shown.map(({ r, src }) => {
          const where = src.map(([, t]) => t).filter(Boolean).join(' / ') || '未知来源';
          const tip = [where, ...src.map(([, , d]) => d)].filter(Boolean).join('\n');
          return `<div class="pcopt-btl" title="${esc(tip)}">`
            + `<span><img class="pcopt-gem" src="${esc(itemSrc(r.key))}" alt="" style="width:16px;height:16px;object-fit:contain"> `
            + `${esc(displayItem(r.key))}${r.mega ? ' <small class="pcopt-mut">' + esc(displayName(r.mega)) + '</small>' : ''}</span>`
            + `<span class="pcopt-mut">${esc(where)} · ${mark(r)}${r.pending != null ? '（待领取）' : ''}</span></div>`;
        }).join('');
    }).join('');
    const pending = rows.filter(r => r.pending != null).map(r => displayItem(r.key));
    return `<details class="pcopt-det" data-det="mega-stones"><summary>Mega 石来源<small> ${missing ? '还差 ' + missing + ' 块' : '普通与闪光全部拿到 ✓'} · 共 ${rows.filter(r => !r.legend).length} 块</small></summary>
      <div class="pcopt-mut">除地下晶洞只需 Mega 内容开放外，各渠道都还要求通关卡洛斯；同一块石头的普通版和闪光版各算一次。首领胜率要跑模拟，这里不写死——跳到那一章的配队界面按当下队伍现算。</div>
      ${pending.length ? `<div class="pcopt-mut">待领取：${esc(pending.join('、'))}（在游戏的 Mega 面板领取）</div>` : ''}
      ${body || '<div class="pcopt-mut">当前分组没有未获得的石头。</div>'}
      <div class="pcopt-row" style="margin-top:6px"><button class="btn small ghost" data-gem-all>${state.gemAll ? '只看未获得' : '显示已获得'}</button></div>
    </details>`;
  }
  const keyHeld = (save, id) => itemCount(save, id)
    + Math.max(0, Math.floor(+(save?.link?.stash?.items?.[id] || 0)));
  function itemGateZone(item) {
    const hit = c => {
      if (!c || typeof c !== 'object') return null;
      if ((c.kind === 'items' || c.kind === 'item') && c.item === item) return c;
      return (Array.isArray(c.list) ? c.list : []).map(hit).find(Boolean) || null;
    };
    for (const z of state.legends?.zones || []) {
      const clause = hit(z.cond);
      if (clause) return { zone: z, clause };
    }
    return null;
  }
  function cellState(save) {
    const C = state.data?.cfg?.CELLS;
    if (!C?.item || !save?.adv) return null;
    return [keyHeld(save, C.item), (C.owns || []).every(id => ownsSpecies(save, id))];
  }
  function cellsHtml(save) {
    const data = state.data, C = data?.cfg?.CELLS;
    const st = cellState(save);
    if (!C?.item || !st) return '';
    const [held, gated] = st;
    const need = C.need || 100, rate = C.rate || .05, region = C.region || 'kalos';
    const reach = chaptersOf(data, region);
    if (!held && !(reach.length && (save.adv.unlocked ?? 0) >= reach[0])) return '';
    const names = (C.owns || []).map(id => pokeName(data, id));
    const missing = (C.owns || []).filter(id => !ownsSpecies(save, id)).map(id => pokeName(data, id));
    const left = Math.max(0, need - held);
    const gate = itemGateZone(C.item);
    const head = held >= need ? `已集齐 ✓${gate ? ' · ' + esc(pokeName(data, gate.zone.id)) + ' 遭遇已开放' : ''}`
      : !gated ? `${held}/${need} · 还差 ${left} 枚，未拥有 ${esc(missing.join('、'))} 时不会掉落`
        : `${held}/${need} · 约还需 ${Math.ceil(left / rate)} 场野生胜利`;
    const lines = [
      `只在${capText(region)}的普通野生对战胜利后掷一次 ${Math.round(rate * 100)}%：传奇区域、游走神兽，以及活动／爬塔／精英战里的战斗都不算。`,
      names.length ? `需要当前收藏里有 ${esc(names.join(' + '))}：队伍、仓库、培育屋和远征队都算，交换在途期间或放生后就不掉了。` : '',
      gate ? `${need} 枚集齐后，${esc(zhZoneName(gate.zone.zone))}的 ${esc(pokeName(data, gate.zone.id))} 遭遇才会开放${gate.zone.badge ? '（还需 ' + esc(zhBadgeName(gate.zone.badge)) + '）' : ''}。` : ''
    ].filter(Boolean);
    return `<details class="pcopt-det" data-det="cells"><summary>${esc(displayItem(C.item))}<small> ${head}</small></summary>
      ${lines.map(l => `<div class="pcopt-mut">${l}</div>`).join('')}
    </details>`;
  }
  function underExpHtml(save, at = Date.now()) {
    const data = state.data, U = data?.cfg?.UNDERGROUND, q = underQuota(save, at);
    if (!U || !q || !q.open) return '';
    const money = n => '₽' + Math.round(n).toLocaleString('en-US');
    const pct = n => Math.round(n * 100) / 100;
    const rng = x => { const a = Math.floor(x), b = Math.ceil(x); return a === b ? String(a) : a + '–' + b; };
    const themeOf = key => (U.THEMES || []).find(t => t.key === key) || null;
    const byBay = new Map(q.slots.map((s, i) => [s.bay == null ? i : +s.bay, s]));
    const rows = [];
    for (let bay = 0; bay < q.bays; bay++) {
      const slot = byBay.get(bay), th = themeOf(slot ? slot.theme : q.next?.[bay]);
      const label = `槽位 ${bay + 1}${th ? ' · ' + esc(zhUgTheme(th)) : ''}`;
      if (!slot) {
        rows.push(`<div class="pcopt-btl"><span>${label}</span><span class="pcopt-mut">空闲${th ? ' · 属性 ' + esc(zhTypes(th.types)) : ''}</span></div>`);
        continue;
      }
      const p = underProgress(slot, at) || { floor: 0, goal: 0, done: true };
      const from = +slot.from || 1, mult = underMult(from, slot.lm) ?? 1;
      const nxt = underFloor(Math.min(p.floor + 1, q.cap)), taken = underTaken(slot.res, p.floor);
      const soon = underExpect(p.floor + 1, p.goal, mult);
      const state = p.recalled ? '已召回' : p.done ? '已结束' : '进行中';
      const when = p.done ? '待领取' : p.next ? `下一层 ${dhm(Math.max(0, p.next - at))}后` : '推进中';
      const who = (slot.mons || []).map(m => m ? `${esc(displayName(m.id))} Lv.${m.level ?? '?'}` : '').filter(Boolean).join('、') || '—';
      const tip = [
        `队伍：${who}`,
        nxt ? `第 ${nxt.floor} 层：Lv.${nxt.level} · 称号 ${GEM_RANK_ROMAN[Math.min(nxt.band ? Math.round(nxt.rank) : 0, 5)]} · 全属性 ×${pct(nxt.scale)}${nxt.guard ? '（守卫层）' : ''}` : '',
        `已推进 ${p.floor} 层到手：${money(taken.money)} · 碎片 ${taken.shards}`
          + (taken.items || taken.geodes || taken.plates || taken.fossils
            ? ` · 道具 ${taken.items} · 晶洞 ${taken.geodes} · 石板 ${taken.plates} · 化石 ${taken.fossils}` : ''),
        soon ? `剩下 ${Math.max(0, p.goal - p.floor)} 层保底 ${money(Math.floor(soon.money))} 起`
          + (soon.guards ? ` · 守卫碎片 ${rng(soon.shards)} 枚` : '')
          + ` · ${soon.rolls} 次掷骰（道具/晶洞/化石/石板都在里面）` : ''
      ].filter(Boolean).join('\n');
      rows.push(`<div class="pcopt-btl" title="${esc(tip)}"><span>${label}</span>`
        + `<span class="pcopt-mut">${state} · ${p.floor}/${p.goal} 层 · ${when} · 起跑 ${from} 层 ×${pct(mult)}</span></div>`);
    }
    const capFloor = underLevelCap(), fr = U.FOE_RANKS || {}, bands = U.LOOT?.BANDS || [];
    const miles = (U.MILESTONES || []).map(m => `${m.floor} 层 ${q.miles[m.floor] ? '✓' : '未达'}`).join(' · ');
    const starts = (U.START_FLOORS || []).map(f => {
      const m = underMult(f, U.LOOT_MULT);
      return `第 ${f} 层起跑 ${fmtTime(underFloorMs(f, 3))}/层 · 掉落 ×${pct(m)}${q.starts.includes(f) ? '' : '（需最深 ' + f + ' 层）'}`;
    }).join(' / ');
    const lines = [
      `每天 ${q.perDay} 次远征，今天已派 ${q.sent} 次、还能派 ${q.left} 次；每次 ${U.TEAM ?? 3} 只，`
        + '同一只当天不能再派，糖果工厂 run 里的也不能。整场远征按存档里的时钟推进，跟游戏在线与否无关。',
      `敌人从 Lv.${underFloor(1)?.level ?? 30} 起、每层 +${U.STEP ?? .7}，到第 ${capFloor ?? 101} 层封顶；`
        + `第 ${fr.FROM ?? 100} 层起进 ${GEM_RANK_ROMAN[1]}–${GEM_RANK_ROMAN[U.RANK_MAX ?? 5]} 称号阶梯（每 ${fr.EVERY ?? 50} 层进一档、每档全属性 ×${U.RANK_STAT ?? 1.15}），`
        + `第 ${fr.FROM + (U.RANK_MAX ?? 5) * (fr.EVERY ?? 50)} 层之后还要再叠每层 ×${1 + (fr.AFTER || 0)}。`,
      `每 ${U.GUARD_EVERY ?? 10} 层一名守卫：全属性再 ×${U.GUARD_MULT ?? 2}，掉落的金钱与碎片 ×${U.LOOT?.GUARD_MULT ?? 3} 并多掷 ${U.LOOT?.GUARD_ROLLS ?? 2} 次；`
        + `每层 ${Math.round((U.CAMP ?? .17) * 100)}% 扎营回血，第 ${(U.EXTRA_FIGHTS || {}).FROM ?? 250} 层起最多再加 ${(U.EXTRA_FIGHTS || {}).MAX ?? 2} 场额外遭遇。`,
      `单层时间 = 起始深度的挖墙时间 × 存活减速（3 只存活 1.0×、2 只 ${(U.WALL_SLOW || [])[2] ?? 1.2}×、只剩 1 只 ${(U.WALL_SLOW || [])[1] ?? 1.8}×）：`
        + (starts ? ' ' + starts : ''),
      bands.length ? `掉落按层数分档（${bands.join('/')} 层），档越深金钱与碎片越高；石板只在 Mega 内容开放时掷得出，且偏向本主题属性 ×${U.LOOT?.PLATE_THEME ?? 4}。` : '',
      miles ? `里程碑（按本次远征到达的层数发放）：${miles}；最深纪录 ${q.best} 层，已解锁起始深度 ${q.starts.join(' / ')}。` : '',
      q.price != null ? `槽位 ${q.bays} 个，下一个 ${money(q.price)} 枚${esc(displayItem('event-shard'))}（背包 ${itemCount(save, 'event-shard')}），买一个每天多 ${q.gain} 次。`
        : `槽位 ${q.bays} 个已全部开出来，每天 ${q.perDay} 次。`
    ].filter(Boolean);
    return `<details class="pcopt-det" data-det="expedition"><summary>地下通道远征<small> 还能派 ${q.left}/${q.perDay} 次 · ${q.slots.length}/${q.bays} 槽在挖 · 最深 ${q.best} 层</small></summary>
      ${rows.join('')}
      ${lines.map(l => `<div class="pcopt-mut">${l}</div>`).join('')}
    </details>`;
  }
  const GEM_LEVEL_ORDER = { now: 0, wait: 1, lock: 2 };
  const GEM_SECTIONS = [['raid', '超级团体战'], ['wild', '野生同行'], ['spot', '定点到访'], ['other', '其它']];
  const GEM_SECTION_OF = { raid: 'raid', wild: 'wild', spot: 'spot', push: 'other', mine: 'other', mile: 'other' };
  const GEM_JUMP = {
    push: ['casino', '游戏城'], mine: ['underground', '地下通道'], rank: ['underground', '地下通道'],
    egg: ['pension', '培育屋'], hatch: ['pension', '培育屋'], tower: ['raid', '活动'], legend: ['gems', '超级石'],
  };
  const GEM_PLACE_OF = { push: '游戏城', mine: '地下通道', rank: '地下通道', egg: '培育屋', tower: '战斗塔', hatch: '培育屋', legend: '超级石面板' };
  const GEM_JUMP_LABEL = { push: '推币机', mine: '晶洞', rank: '地下等阶', egg: '带蛋孵化', tower: '战斗塔', hatch: '孵化计数', legend: '传说形态' };
  const GEM_CH_LABEL = { raid: '首领', wild: '野生', spot: '定点', mile: '里程碑', legend: '传说形态', ...GEM_JUMP_LABEL };
  function gemCondBlock(list) {
    const miss = (list || []).filter(x => x && x.need);
    if (!miss.length) return '';
    return miss.map(x => `<div class="pcopt-need">未达 · ${esc(x.label)}：${esc(x.need)}</div>`).join('');
  }
  const GEM_MENU_SCREENS = ['casino', 'underground', 'pension', 'raid', 'gems'];
  function gemCtx(data, save, now, rows) {
    const unlocked = save?.adv?.unlocked ?? -1;
    if (state.gemIdx?.data !== data || state.gemIdx?.unlocked !== unlocked) {
      const byName = new Map(), byRegion = new Map();
      const chs = data.chapters || [];
      for (let ch = 0; ch <= Math.min(unlocked, chs.length - 1); ch++) {
        const reg = chs[ch]?.reg || 'kanto';
        for (const step of chs[ch]?.steps || []) {
          const hit = { ch, step, reg };
          if (!byName.has(step.name)) byName.set(step.name, []);
          byName.get(step.name).push(hit);
          if (!byRegion.has(reg)) byRegion.set(reg, []);
          byRegion.get(reg).push(hit);
        }
      }
      state.gemIdx = { data, unlocked, byName, byRegion };
    }
    const team = new Set();
    for (const uid of adventureTeam(save)) {
      const m = monByUid(save, uid);
      if (m?.id != null) {
        team.add(+m.id);
        const base = baseOfSim(data, +m.id);
        if (base != null) team.add(+base);
      }
    }
    const slotMs = data.cfg?.WEATHER?.SLOT_MS ?? 36e5;
    const slot = Math.floor(now / slotMs);
    const menu = {};
    for (const s of GEM_MENU_SCREENS) menu[s] = navLock(s);
    return { now, unlocked, slot, team, byName: state.gemIdx.byName, byRegion: state.gemIdx.byRegion, menu,
      slotEnd: (slot + 1) * slotMs,
      stones: rows ? new Map([].concat(rows).map(x => [x.key, x])) : null,
      open: megaContentOpen(data), gate: megaRaidUnlocked(data, save),
      regions: openRegionKeys(save), board: new Map(megaRaidBoard(data, save, now).map(r => [r.key, r])) };
  }
  function gemPlaces(ctx, at) {
    const out = [];
    for (const p of [].concat(at == null ? [] : at)) {
      const s = String(p || '');
      const cut = s.indexOf(':');
      const reg = cut < 0 ? null : s.slice(0, cut);
      const zone = cut < 0 ? s : s.slice(cut + 1);
      let hits = zone === '*' ? ctx.byRegion.get(reg) : ctx.byName.get(zone);
      if (hits && zone !== '*' && reg) hits = hits.filter(h => h.reg === reg);
      if (hits) out.push(...hits);
    }
    return out;
  }
  function gemCondNow(ctx, data, save, when, at) {
    if (!when) return true;
    if (when === 'day' || when === 'night') return phaseKey(data, ctx.now) === when;
    if (SEASON_KEYS.includes(when)) return seasonAt(ctx.now) === when;
    if (!data.cfg?.WEATHER?.TYPES?.[when]) return true;
    const places = gemPlaces(ctx, at);
    if (!places.length) return true;
    return places.some(({ ch, step }) => ch <= ctx.unlocked
      && weatherAt(data, save, { ch, step }, ctx.now) === when);
  }
  function raidChipOf(row, now) {
    const cond = row.when ? '需' + zhCond(row.when) : '';
    const pre = cond ? cond + '：' : '';
    if (row.live) return { chip: `开放 ${mmss(Math.max(0, row.until - now))}`, need: '',
      why: pre + `窗口已开放，下一段 ${hhmm(new Date(row.until))} 天气一切换首领即离场。` };
    if (row.next == null) return { chip: '今日无开放窗口', need: cond || '今天没有开放时段',
      why: pre + '未来 24 段（一天）没有开放时段，章节已到位也没用。' };
    const left = `${dhm(Math.max(0, row.next - now))}后开放`;
    return { chip: left, need: cond ? cond + '，' + left : left,
      why: pre + `一天里约 ${(row.day / 24 * 100).toFixed(0)}% 的时段开着，下一段 ${hhmm(new Date(row.next))}。` };
  }
  const WILD_RANK_SLOTS = 48;                     // 天气取样窗口：48 个整点槽 = 两天，跨昼夜各一轮
  const WILD_RANK_NODES = 8;                      // 每章最多抽几个节点测天气，其余用均值折算
  const wildShareCache = new WeakMap();           // data -> Map('ch|节点|家族' -> 权重占比)
  function gemAtMatch(at, reg, zone) {
    if (!at || !at.length) return true;
    return at.some(p => p === zone || p === reg + ':' + zone || p === reg + ':*');
  }
  function gemFamShare(data, save, ch, step, fam, at = Date.now()) {
    let by = wildShareCache.get(data);
    if (!by) wildShareCache.set(data, by = new Map());
    const key = ch + '|' + step.name + '|' + [...fam].sort((a, b) => a - b).join('.')
      + '|' + Math.floor(at / 6e4);
    const hit = by.get(key);
    if (hit != null) return hit;
    let share = 0;
    const pool = step.pool?.length ? weightedPool(step.pool) : spawnPool(data, step.areas, save, step, ch, at);
    let all = 0, want = 0;
    for (const p of (pool.values ? [...pool.values()] : pool)) {
      if (!p || !(p.w > 0)) continue;
      all += p.w;
      const base = baseOfSim(data, +p.id);
      if (fam.has(+p.id) || (base != null && fam.has(+base))) want += p.w;
    }
    share = all > 0 ? want / all : 0;
    by.set(key, share);
    return share;
  }
  function gemPhaseShare(data, when, now) {
    const base = new Date(now); base.setHours(0, 0, 0, 0);
    let hit = 0;
    for (let h = 0; h < 24; h++) if (phaseKey(data, base.getTime() + h * 36e5) === when) hit++;
    return hit / 24;
  }
  function gemCondShare(data, save, ctx, ch, step, when, slot, SLOT) {
    if (!when) return 1;
    if (SEASON_KEYS.includes(when)) return seasonAt(ctx.now) === when ? 1 : 0;
    if (when === 'day' || when === 'night') return gemPhaseShare(data, when, ctx.now);
    if (!data.cfg?.WEATHER?.TYPES?.[when]) return 1;
    let hit = 0;
    for (let i = 0; i < WILD_RANK_SLOTS; i++) {
      if (weatherAt(data, save, { ch, step }, (slot + i) * SLOT) === when) hit++;
    }
    return hit / WILD_RANK_SLOTS;
  }
  function gemWildRank(data, save, ctx, r) {
    const w = r.wild;
    if (!w) return null;
    const fam = new Set((w.fam || []).map(Number).filter(Boolean));
    if (!fam.size) return null;
    const missing = Math.max(1, (w.keys || [r.key]).filter(k => {
      const s = ctx.stones ? ctx.stones.get(k) : (k === r.key ? r : null);
      return !(s && gemHas(s) && gemHas(s, true));
    }).length);
    const SLOT = data.cfg?.WEATHER?.SLOT_MS ?? 36e5;
    const slot = ctx.slot ?? Math.floor(ctx.now / SLOT);
    const cacheKey = r.key + '|' + (gemHas(r) ? 'N' : '-') + (gemHas(r, true) ? 'S' : '-') + '|' + missing
      + '|' + (w.count || 0);
    let box = state.gemRank && state.gemRank.data === data && state.gemRank.slot === slot ? state.gemRank.by : null;
    if (!box) state.gemRank = { data, slot, by: box = new Map() };
    const done = box.get(cacheKey);
    if (done) return done;
    const open = Math.min(ctx.unlocked, (data.chapters || []).length - 1);
    const list = [], warm = [];
    for (let ch = 0; ch <= open; ch++) {
      const steps = data.chapters[ch]?.steps || [];
      const reg = data.chapters[ch]?.reg || 'kanto';
      const hits = [];
      for (let i = 0; i < steps.length; i++) {
        const st = steps[i];
        if (!st || !st.name || !gemAtMatch(w.at, reg, st.name)) continue;
        if (!(st.kind === 'route' || st.areas || st.pool)) continue;
        if (st.wild != null && !(+st.wild > 0)) continue;
        hits.push({ i, st });
      }
      if (!hits.length) continue;
      let share = 0, last = -1; const picked = [];
      for (const h of hits) {
        const s = gemFamShare(data, save, ch, h.st, fam, ctx.now);
        if (!(s > 0)) continue;
        share += s; picked.push(h); if (h.i > last) last = h.i;
      }
      if (last < 0 || share <= 0) continue;
      let cond = 1;
      if (w.when && data.cfg?.WEATHER?.TYPES?.[w.when]) {
        const sample = picked.slice(0, WILD_RANK_NODES);
        cond = sample.reduce((a, h) => a + gemCondShare(data, save, ctx, ch, h.st, w.when, slot, SLOT), 0) / sample.length;
      } else if (w.when) cond = gemCondShare(data, save, ctx, ch, picked[0].st, w.when, slot, SLOT);
      const per = ((w.rateNow || w.rate) ?? 0) / missing;
      const row = { ch, share, cond, nodes: last + 1, per, score: share * cond * per / (last + 1),
        warmScore: share * per / (last + 1), zones: [...new Set(picked.map(h => h.st.name))] };
      if (cond > 0) list.push(row);
      warm.push(row);
    }
    list.sort((a, b) => b.score - a.score || a.ch - b.ch);
    warm.sort((a, b) => b.warmScore - a.warmScore || a.ch - b.ch);
    const best = list[0] || null;
    const alt = best ? null : (warm[0] || null);
    const shown = best ? list : warm;
    const label = c => chapterShortLabel(data, c.ch);
    const each = c => `${label(c)}·${c.zones.map(zhZoneName).join('/')}`;
    const word = best ? '一轮' : '条件成立时一轮';
    const out = {
      list, best, alt, missing,
      place: (best || alt) ? label(best || alt) + (shown.length > 1 ? ' 等' : '') : '',
      text: shown.map(c => `${label(c)} ${word}约 ${gemPct(best ? c.score : c.warmScore)}`).join('、'),
      full: shown.map(c => `${each(c)}（${word} ${gemPct(best ? c.score : c.warmScore)}）`).join('、'),
    };
    box.set(cacheKey, out);
    return out;
  }
  function gemChannels(data, r, ctx, save) {
    const out = [];
    const sh = gemVerOf(r) === 'shiny';
    const add = (key, level, chip, why, eta, sub, need, rank, act, coolOnly) => out.push(
      { key, sub: sub || null, level, chip, why, act: act || '', eta: eta || null, shiny: sh,
        need: need || '', rank: rank || null, coolOnly: !!coolOnly });
    const menuWhy = kind => { const s = (GEM_JUMP[kind] || [])[0]; return !ctx.menu || !s ? '' : ctx.menu[s] || ''; };
    const lockedNeed = (ml, gate, word) => ml ? `${word}菜单还没解锁` : !gate ? '需先打通卡洛斯，Mega 内容才开放' : '';
    if (r.legend) add('legend', 'lock', '无来源', '传说 Mega 的石头跟着形态本身走，不参与刷取。', null, null, '无固定来源：随传说形态本身获得');
    if (r.raid) {
      const row = ctx.board.get(r.key);
      if (!ctx.gate) add('raid', 'lock', '未开放', 'Mega 内容门槛未到：需卡洛斯已发布并打通。', null, null, '需先打通卡洛斯，Mega 内容才开放');
      else if (!row || row.ch == null || row.ch < 0) add('raid', 'lock', '章节待核对', `bundle 里没对上「${zhChapterName(r.raid.chapter)}」这一章。`, null, null, '这一章在 bundle 里没对上，跳不到配队页');
      else if (!row.unlocked) add('raid', 'lock', '章节未解锁', `首领站在第 ${row.ch + 1} 章，冒险还没推进到。`, null, null, `需把冒险推进到第 ${row.ch + 1} 章`);
      else if (row.got) add('raid', 'lock', '闪石已得', '闪光石到手后游戏不再放这个首领。');
      else {
        const t = raidChipOf(row, ctx.now);
        add('raid', row.live ? 'now' : 'wait', t.chip, t.why, row.live ? row.until : row.next, null, t.need, null,
          `首领就在第 ${row.ch + 1} 章${chapLabelAt(row.ch)}，进章节详情点那颗配队按钮开打。`);
      }
    }
    if (r.wild) {
      const fam = r.wild.fam || [];
      const reach = !fam.length || fam.some(id => {
        const reg = regionOfSpeciesId(data, +id);
        return !reg || ctx.regions.has(reg) || ctx.unlocked >= firstChapterOf(data, reg);
      });
      const active = reach && gemCondNow(ctx, data, save, r.wild.when, r.wild.at);
      const rk = gemWildRank(data, save, ctx, r);
      const spots = rk?.place || gemSpots(data, ctx, r.wild.at).full.join('、') || (r.wild.at?.length ? '对应地点' : '全地区野外');
      const famLine = fam.map(displayName).join('、') || '未知';
      const wRate = r.wild.rateNow || r.wild.rate;
      add('wild', !reach ? 'lock' : active ? 'now' : 'wait',
        !reach ? '未推进到' : active ? `野外 ${gemPct(wRate)}` : `需${zhCond(r.wild.when)}`,
        !reach ? `家族 ${famLine} 还没进图鉴进度。`
          : active ? `在 ${spots}捕获，${r.wild.rateNow ? '含保底 ' : ''}${gemPct(wRate)} 掉石，家族任一形态都算`
            + (r.wild.count ? `（已连续 ${r.wild.count} 次没掉，第 ${r.wild.from} 次起每次 +${gemPct(r.wild.step)}）` : '') + '。'
            + (sh ? '普通版已在手，这条渠道下一颗必发闪光版。' : '')
            : `要在 ${spots}遇到 ${zhCond(r.wild.when)}。`,
        !reach ? null : ctx.slotEnd, null,
        !reach ? `需家族任一成员（${famLine}）进入图鉴进度`
          : active || !r.wild.when ? '' : '需' + zhCond(r.wild.when), rk,
          `去 ${spots} 刷这一族的野生宠，每抓到一只判定一次。`);
    }
    if (r.spot) {
      const places = gemPlaces(ctx, r.spot.at);
      const reach = !places.length || places.some(p => p.ch <= ctx.unlocked);
      const teamIds = (r.spot.team || []).map(Number).filter(Boolean);
      const teamNames = teamIds.map(displayName).join('＋');
      const withTeam = !teamIds.length || teamIds.every(id => ctx.team.has(id));
      const cond = gemCondNow(ctx, data, save, r.spot.when, r.spot.at);
      const level = !ctx.gate || !reach ? 'lock' : withTeam && cond && !r.cool ? 'now' : 'wait';
      const teamWord = teamIds.length > 1 ? '同时带上' : '带';
      const chip = level === 'now' ? `定点 ${gemPct(r.spot.rate)}`
        : !ctx.gate ? '未开放' : !reach ? '未推进到' : !withTeam ? (teamNames ? '携带' + teamNames : '需带指定宝可梦')
          : !cond ? `需${zhCond(r.spot.when)}` : `还差 ${r.cool} 场`;
      const need = level === 'now' ? ''
        : !ctx.gate ? '需先打通卡洛斯，Mega 内容才开放' : !reach ? '需把冒险推进到这一章'
          : !withTeam ? (teamNames ? `队伍需${teamWord} ${teamNames}` : '队伍需带指定宝可梦')
            : !cond ? '需' + zhCond(r.spot.when) : `还需打 ${r.cool} 场战斗`;
      const spots = gemSpots(data, ctx, r.spot.at).full.join('、') || gemPlace(r.spot.at);
      add('spot', level, chip,
        `${spots}的「？」，队伍需${teamWord} ${(r.spot.team || []).map(displayName).join('、') || '指定宝可梦'}`
        + `，每 ${r.spot.every} 场战斗判定一次`
        + (r.spot.visits ? `，已判定 ${r.spot.visits} 次，含保底 ${gemPct(r.spot.rate)}` : '')
        + (sh ? '，普通版已在手 → 下一次判定给闪光版' : '')
        + `；判定在进章那一刻做，换队伍（含切模板）后要重启本章才计入`
        + (r.cool ? `，还差 ${r.cool} 场` : '') + '。',
        level === 'lock' ? null : ctx.slotEnd, null, need, null,
          `去${spots}，队伍里${teamIds.length > 1 ? '必须' + teamWord : teamWord} ${(r.spot.team || []).map(displayName).join('、') || '指定宝可梦'}，打这里的战斗。`,
          level === 'wait' && withTeam && cond && r.cool > 0);
    }
    if (r.push) {
      const ml = menuWhy('push');
      const ms = gemMilestone(data, save, r, 'push', sh);
      const due = r.push.mc != null && r.push.mc >= r.push.every;
      add('push', ml || !ctx.gate ? 'lock' : 'now', ml ? '游戏城未开放' : !ctx.gate ? '未开放'
        : due ? 'Mega 球在盘' : `还差 ${r.push.mc == null ? '?' : Math.max(0, r.push.every - r.push.mc)} 球`,
        (ml ? ml + ' ' : '') + `游戏城推币机：每投 ${r.push.every} 个球中间槽落下一颗 Mega 球，接到即得${sh ? '闪光版' : ''}`
        + (r.push.mc == null ? '' : `，本轮已投 ${r.push.mc} 球`) + '。',
        null, null, lockedNeed(ml, ctx.gate, '游戏城') || (due ? '' : ms?.need || ''), null,
        due ? 'Mega 球已经停在盘上，去游戏城接住它。' : '去游戏城继续投球，球从中间槽落下来就接住。');
    }
    if (r.mine) {
      const ml = menuWhy('mine');
      const mRate = r.mine.rateNow || r.mine.rate;
      add('mine', ml || !ctx.open ? 'lock' : 'now', ml ? '地下通道未开放' : !ctx.open ? '未开放' : `晶洞 ${gemPct(mRate)}`,
        (ml ? ml + ' ' : '') + '地下通道第 5 档晶洞开得出还没拿全的石头，这条只要 Mega 内容开放、不需要通关卡洛斯'
        + (r.mine.rateNow ? `，含保底 ${gemPct(r.mine.rateNow)}/次` : '')
        + (r.mine.count ? `（已连续 ${r.mine.count} 次没掉，第 ${r.mine.from} 次起每次 +${gemPct(r.mine.step)}）` : '') + '。'
        + (sh ? '普通版已在手 → 开出来必是闪光版。' : ''),
        null, null, ml ? '地下通道菜单还没解锁' : !ctx.open ? '需 Mega 内容开放（卡洛斯已发布）' : '', null,
        '去地下通道挑第 5 档晶洞开，开一次判定一次。');
    }
    if (r.rank) {
      const ml = menuWhy('rank');
      const ms = gemMilestone(data, save, r, 'rank', sh);
      add('mile', ml || !ctx.gate ? 'lock' : 'now', ml ? '地下通道未开放' : !ctx.gate ? '未开放' : ms?.text || '等阶里程碑',
        (ml ? ml + ' ' : '') + `${displayName(r.rank.species)} 在地下通道提升到等阶${GEM_RANK_ROMAN[Math.min(r.rank.rankMax, 5)]}即送${sh ? '闪光版' : ''}（Mega 后等阶仍保留）。`,
        null, 'rank', lockedNeed(ml, ctx.gate, '地下通道') || ms?.need || '', null,
        `带 ${displayName(r.rank.species)} 下地下通道一路往上打，打够了就结算。`);
    }
    if (r.egg) {
      const ml = menuWhy('egg');
      const ms = gemMilestone(data, save, r, 'egg', sh);
      add('mile', ml || !ctx.gate ? 'lock' : 'now', ml ? '培育屋未开放' : !ctx.gate ? '未开放' : ms?.text || '带蛋孵化',
        (ml ? ml + ' ' : '') + `${displayName(r.egg.species)} 带蛋在身上一孵化就掉${sh ? '（要的是闪光蛋）' : ''}。`,
        null, 'egg', lockedNeed(ml, ctx.gate, '培育屋') || ms?.need || '', null,
        `把 ${displayName(r.egg.species)} 的蛋带在身上走路，孵出来那一下判定。`);
    }
    if (r.tower) {
      const ml = menuWhy('tower');
      const ms = gemMilestone(data, save, r, 'tower', sh);
      add('mile', ml || !ctx.gate ? 'lock' : 'now', ml ? '活动页未开放' : !ctx.gate ? '未开放' : ms?.text || `战斗塔 ${r.tower.floor} 层`,
        (ml ? ml + ' ' : '') + `战斗塔累计 ${r.tower.floor} 层给普通版，闪光石要累计 ${r.tower.shiny} 层。`,
        null, 'tower', lockedNeed(ml, ctx.gate, '活动页') || ms?.need || '', null,
        '去打战斗塔，层数够了就来领。');
    }
    if (r.hatch) {
      const ml = menuWhy('hatch');
      const ms = gemMilestone(data, save, r, 'hatch', sh);
      add('mile', ml || !ctx.gate ? 'lock' : 'now', ml ? '培育屋未开放' : !ctx.gate ? '未开放'
        : ms?.text || `孵化 ${Math.max(0, (r.hatch.need || 0) - (r.hatch.n || [0, 0])[0])} 只`,
        (ml ? ml + ' ' : '') + `${displayName(r.hatch.species)} 孵化 ${r.hatch.need} 只：普通已孵 ${Math.min((r.hatch.n || [])[0] || 0, r.hatch.need || 0)}/${r.hatch.need}、闪光已孵 ${Math.min((r.hatch.n || [])[1] || 0, r.hatch.need || 0)}/${r.hatch.need}。`,
        null, 'hatch', lockedNeed(ml, ctx.gate, '培育屋') || ms?.need || '', null,
        `继续在培育屋孵 ${displayName(r.hatch.species)}，孵够数即得。`);
    }
    return out;
  }
  function gemStateOf(data, r, ctx, save) {
    const done = (r.ready + r.used) > 0 && (r.sReady + r.sUsed) > 0;
    if (r.pending != null) return { level: 'now', chip: '待领取', why: '游戏已经判定到手，去 Mega 面板领取。', channels: [] };
    const channels = gemChannels(data, r, ctx, save);
    if (done && !channels.some(c => c.level === 'now')) {
      return { level: 'lock', chip: '已集齐', why: '普通版和闪光版都在手上，这条渠道不再出货。', channels };
    }
    const best = channels.slice().sort((a, b) => (GEM_LEVEL_ORDER[a.level] ?? 9) - (GEM_LEVEL_ORDER[b.level] ?? 9))[0];
    return best || { level: 'lock', chip: r.legend ? '无来源' : '无渠道', why: 'bundle 里没找到这块石头的来源。', channels };
  }
  const navBtn = (screen, root) => (root || document).querySelector(
    `#tabs [data-screen="${screen}"], .side-nav [data-screen="${screen}"], #side [data-screen="${screen}"]`);
  function navLock(screen, root) {
    const btn = navBtn(screen, root);
    if (!btn) return null;
    if (btn.hidden) return '侧栏里还没有这个入口。';
    if (btn.classList.contains('locked') || btn.getAttribute('aria-disabled') === 'true') {
      return '游戏里这个菜单还锁着：' + (btn.dataset.why || '尚未到解锁条件');
    }
    return '';
  }
  function gemGoto(screen, root) {
    const why = navLock(screen, root);
    if (why === null) return '侧栏里没找到这个入口，手动过去看看。';
    if (why) return why;
    navBtn(screen, root).click();
    return null;
  }
  function gemFarmTarget(data, ctx, r, st) {
    if (r.pending != null) return { kind: 'menu', screen: 'gems', label: '超级石面板（待领取）' };
    const kind = st && (st.sub || st.key);
    if (kind === 'raid') {
      const row = ctx.board && ctx.board.get(r.key);
      if (!row || row.ch == null || row.ch < 0) {
        return { kind: 'none', why: '这一位首领的章节还没在 bundle 里对上，跳不到配队页。' };
      }
      if (st.level === 'lock') return { kind: 'none', why: st.need || st.why || '这一场开不出来。' };
      if (!row.live) {
        return { kind: 'none', why: '首领不在场时章节详情里没有那颗配队按钮：' + (st.why || '这一场还没开放。') };
      }
      return { kind: 'team', ch: row.ch, zoneId: MEGA_RAID_ZONE_BASE + row.mega,
        label: `第 ${row.ch + 1} 章${chapterRegionTag(data, row.ch)} ${chapLabelAt(row.ch)} 的配队页` };
    }
    if (!st || (st.level !== 'now' && !(kind === 'spot' && st.coolOnly))) {
      return { kind: 'none', why: (st && (st.need || st.chip || st.why)) || '这一条渠道的条件还没到位。' };
    }
    if (kind === 'wild') {
      const best = st.rank && (st.rank.best || st.rank.alt);
      const places = gemPlaces(ctx, r.wild && r.wild.at);
      const ch = best ? best.ch : places[0]?.ch;
      if (ch == null) return { kind: 'map', label: '进度页' };
      const t = gemLoopTarget(data, r, ch, best ? best.zones : places.map(h => h.step.name));
      const key = farmKey(t);
      if (state.loop?.running && farmKey(state.loop.target) === key) {
        return { kind: 'gemstop', ch, label: '停下这一轮的超级石野生循环' };
      }
      if (state.loop?.running) return { kind: 'none', why: '道具循环器正在跑别的目标，先停下来再挂超级石。' };
      return { kind: 'gemloop', ch, loop: t, gemKey: r.key,
        label: `第 ${ch + 1} 章${chapterRegionTag(data, ch)} ${chapLabelAt(ch)} 的野生循环` };
    }
    if (kind === 'spot') {
      const pick = gemSpotTargetOf(data, ctx, r);
      if (pick.why) return { kind: 'none', why: pick.why + '。' };
      const t = pick.target;
      if (state.loop?.running && farmKey(state.loop.target) === farmKey(t)) {
        return { kind: 'gemstop', ch: t.ch, label: '停下这一轮的定点循环' };
      }
      if (state.loop?.running) return { kind: 'none', why: '循环器正在跑别的目标，先停下来再挂定点。' };
      return { kind: 'gemloop', ch: t.ch, loop: t, gemKey: r.key, every: t.every, cool: r.cool || 0,
        label: `第 ${t.ch + 1} 章${chapterRegionTag(data, t.ch)} ${chapLabelAt(t.ch)} 的定点循环` };
    }
    const [screen, label] = GEM_JUMP[kind] || [];
    if (!screen) return { kind: 'none', why: '这一条渠道没有对应的游戏界面。' };
    if (ctx.menu && ctx.menu[screen]) return { kind: 'none', why: ctx.menu[screen] };
    return { kind: 'menu', screen, label: label || screen };
  }
  function gemLoopTarget(data, r, ch, zones) {
    const all = data?.chapters?.[ch]?.steps || [];
    let list = [...new Set(zones || [])];
    if (!list.length) list = all.filter(s => s && (s.kind === 'route' || s.areas || s.pool)
      && (s.wild == null || +s.wild > 0)).map(s => s.name);
    const steps = all.filter(s => s && list.includes(s.name));
    const when = r.wild?.when || null;
    return { ch, item: r.key, kind: 'gem', zones: list, steps, when,
      whenText: when ? zhCond(when) : '', phase: !!when, done: false };
  }
  function gemLoopDone(save, item) {
    const inv = save?.mega || {};
    const owned = (bag) => { const v = inv?.[bag]?.[item]; return Array.isArray(v) ? +v[0] + +v[1] > 0 : false; };
    return owned('g') && owned('s');
  }
  function gemWhenHolds(data, save, target, now = Date.now()) {
    const when = target?.when;
    if (!when) return true;
    if (when === 'day' || when === 'night') return phaseKey(data, now) === when;
    if (SEASON_KEYS.includes(when)) return seasonAt(now) === when;
    if (!data?.cfg?.WEATHER?.TYPES?.[when]) return true;
    return (target.steps || []).some(s => weatherAt(data, save, { ch: target.ch, step: s }, now) === when);
  }
  function gemSpotLoopTarget(data, ctx, r) {
    const hits = gemPlaces(ctx, r.spot && r.spot.at);
    if (!hits.length) return null;
    const ch = hits[0].ch;
    const list = [...new Set(hits.filter(h => h.ch === ch).map(h => h.step.name))];
    const all = data?.chapters?.[ch]?.steps || [];
    const when = r.spot.when || null;
    return { ch, item: r.key, kind: 'gem-spot', zones: list, steps: all.filter(s => s && list.includes(s.name)),
      when, whenText: when ? zhCond(when) : '', phase: !!when, every: +r.spot.every || 0,
      needTeam: (r.spot.team || []).map(Number).filter(Boolean), done: false };
  }
  function gemSpotTargetOf(data, ctx, r) {
    if (!r.spot) return { why: '这块超级石没有定点产途' };
    if (gemVerOf(r) === null) return { why: '这块石头的两版都已到手' };
    const t = gemSpotLoopTarget(data, ctx, r);
    if (!t) return { why: '定点落点没对上任何已解锁章节' };
    if (!(t.every > 0)) return { why: 'bundle 里没读到定点的战斗间隔，挂循环只会白重启章节' };
    return { target: t };
  }
  function gemSpotPending(save, item) {
    const w = save?.mega?.wait;
    return !!w && typeof w === 'object' && Object.prototype.hasOwnProperty.call(w, item);
  }
  function gemSpotCool(save, target) {
    const every = +target?.every || 0;
    const last = +(save?.mega?.qb || {})[target.item];
    if (every <= 0 || !Number.isFinite(last)) return 0;
    const battles = Math.max(0, Math.floor(+save?.stats?.battles || 0));
    return Math.max(0, every - Math.max(0, battles - Math.floor(last)));
  }
  function gemTeamOk(data, save, need) {
    if (!need || !need.length) return true;
    const have = new Set();
    for (const uid of adventureTeam(save)) {
      const m = monByUid(save, uid);
      if (m?.id == null) continue;
      have.add(+m.id);
      const base = baseOfSim(data, +m.id);
      if (base != null) have.add(+base);
    }
    return need.every(id => have.has(+id));
  }
  async function gemFarmJump(kind, btn) {
    if (state.busy) return '脚本正在驱动界面（优化器或捕捉循环在跑），先等它停下来再跳。';
    if (kind === 'menu') return gemGoto(btn.dataset.screen);
    if (!await gotoMapScreen(20)) return '进度页打不开：冒险界面上有战斗或弹窗还没结束，手动过去看看。';
    if (kind === 'map') return null;
    const ch = +btn.dataset.ch;
    const row = await openChapterRow(ch);
    if (!row) return `进度页里没找到第 ${ch + 1} 章那一行，手动过去看看。`;
    row.click();                                       // 展开这一章的详情面板
    if (kind === 'chapter') return null;
    const teamSel = `.mp-det.ch-det [data-lz-team="${+btn.dataset.zone}"]`;
    const findTeam = () => document.querySelector(teamSel);
    let t = null;
    for (let i = 0; i < 8 && !(t = findTeam()); i++) await sleep(300);
    if (!t) {
      document.querySelector('.mp-det.ch-det [data-ch-tab="raid"]')?.click();
      for (let i = 0; i < 6 && !(t = findTeam()); i++) await sleep(300);
    }
    if (!t) return '章节详情里没出现这一场的配队按钮（首领刚离场，或窗口正好关了），手动过去看看。';
    t.click();
    return null;
  }
  function megaGemsHtml(save, now = Date.now()) {
    const data = state.data;
    if (!data?.megaStones) return '<div class="pcopt-mut">游戏数据里还没有 Mega 石表</div>';
    if (megaGemMenuLocked(save)) {
      state.gemSig = 'menu-lock#' + (state.gemSel || '');
      return `<div class="pcopt-lock">游戏的超级石菜单还锁着（"Plus loin dans l'aventure"）：存档里还没解锁卡洛斯，这里跟着一起锁定。</div>`;
    }
    const rows = megaStoneSources(data, save || {});
    if (!rows.length) return '<div class="pcopt-mut">游戏数据里还没有 Mega 石表</div>';
    const ctx = gemCtx(data, save, now, rows);
    const doneOf = r => (r.ready + r.used) > 0 && (r.sReady + r.sUsed) > 0;
    const shown = rows.filter(r => !doneOf(r) && !r.legend);
    const hidden = rows.filter(doneOf).length;
    const legends = rows.filter(r => r.legend).length;
    const pending = rows.filter(r => r.pending != null).map(r => displayItem(r.key));
    const markOf = l => l === 'now' ? '●' : l === 'wait' ? '○' : '×';
    const entries = [];
    for (const r of shown) for (const c of gemChannels(data, r, ctx, save)) {
      const sec = GEM_SECTION_OF[c.key];
      if (sec) entries.push({ r, c, sec });
    }
    const bySec = { raid: [], wild: [], spot: [], other: [] };
    entries.forEach(e => bySec[e.sec].push(e));
    Object.values(bySec).forEach(list => list.sort((a, b) =>
      (GEM_LEVEL_ORDER[a.c.level] ?? 9) - (GEM_LEVEL_ORDER[b.c.level] ?? 9)
      || String(a.r.key).localeCompare(String(b.r.key))));
    const tue = megaTuesdayInfo(data, save || {}, now);
    if (state.gemTue != null && !(tue?.bosses || []).some(id => String(id) === state.gemTue)) state.gemTue = null;
    if (state.gemTue == null && !entries.some(e => e.r.key === state.gemSel && (e.c.sub || e.c.key) === state.gemSelKind)) {
      state.gemSel = null; state.gemSelKind = '';
    }
    const m = cardSize();
    const art = (r, sh) => `<span class="dc-hero fr-mon" style="--m:${m}"><img src="${esc(itemSrc(r.key))}" alt="" style="width:100%;height:100%;object-fit:contain">`
      + (sh ? '<i class="pcopt-shiny" aria-hidden="true"></i>' : '') + '</span>';
    const nameOf = r => `${displayItem(r.key)} · ${r.mega ? displayName(r.mega) : '传说形态'}`;
    entries.forEach(e => { e.plan = gemFarmTarget(data, ctx, e.r, e.c); });
    const jumpTag = e => e.sec + '|' + e.r.key;
    const jumpData = e => {
      const p = e.plan;
      return p.kind === 'none' ? ` data-jwhy="${esc(p.why || '这一条渠道现在跳不过去。')}"`
        : ` data-jkind="${esc(p.kind)}" data-jtag="${esc(jumpTag(e))}"`
          + (p.ch == null ? '' : ` data-jch="${p.ch}"`)
          + (p.zoneId == null ? '' : ` data-jzone="${p.zoneId}"`)
          + (p.screen == null ? '' : ` data-jscreen="${esc(p.screen)}"`);
    };
    const cardHtml = (e) => {
      const { r, c, sec } = e;
      const kind = c.sub || c.key;
      const row = sec === 'raid' ? ctx.board.get(r.key) : null;
      const ms = sec === 'other' ? gemMilestone(data, save, r, kind, c.shiny) : null;
      const body = sec === 'raid' ? c.chip
        : sec === 'other' && ms?.text && c.level !== 'lock' ? ms.text + (ms.badge ? ' · ' + ms.badge : '') : c.chip;
      const mine = sec === 'raid'
        ? row && row.ch >= 0 ? `第 ${row.ch + 1} 章${chapterRegionTag(data, row.ch)} ${chapLabelAt(row.ch)}`
          : r.raid.chapter ? zhChapterName(r.raid.chapter) : '章节待核对'
        : sec === 'other' ? GEM_PLACE_OF[kind] || '对应界面'
          : sec === 'wild'
            ? c.rank?.place || gemSpots(data, ctx, r.wild.at).zones.join('、') || (r.wild.at?.length ? '对应地点' : '全地区野外')
            : gemSpots(data, ctx, r.spot.at).short.join('、') || '对应地点';
      const btned = sec === 'wild' || sec === 'spot';
      const tip = nameOf(r) + (c.shiny ? ' · ✦ 闪光版' : '')
        + (sec === 'other' ? ' · ' + (GEM_JUMP_LABEL[kind] || kind) : '')
        + ' · ' + c.chip + (ms?.detail ? ' · ' + ms.detail : '')
        + (sec === 'wild' && c.rank?.full ? ' · 各章一轮：' + c.rank.full : '')
        + (btned || c.level === 'lock' ? '' : ' · 双击跳转')
        + (c.why ? ' — ' + c.why : '');
      return `<button class="rp-pk${state.gemSel === r.key && state.gemSelKind === kind ? ' in' : ''}${c.level === 'lock' || c.level === 'wait' ? ' miss' : ''}"`
        + ` data-gem="${esc(r.key)}" data-gemkind="${esc(kind)}"`
        + (btned || c.level === 'lock' ? '' : jumpData(e))
        + `${c.level === 'lock' ? ' disabled' : ''} title="${esc(tip)}">`
        + art(r, c.shiny) + `<small>${esc(body)}</small><span class="mine">${esc(mine)}</span></button>`;
    };
    const secGo = (key, list, label) => {
      const hit = list.find(e => state.gemSel === e.r.key && (e.c.sub || e.c.key) === state.gemSelKind);
      const p = hit ? hit.plan : null;
      const busy = !!hit && state.gemJump === jumpTag(hit);
      const dead = !hit || busy || p.kind === 'none';
      const text = busy ? '跳转中…' : p && p.kind === 'gemstop' ? '停止循环 ■'
        : p && p.kind === 'gemloop' ? '挂上循环 ⟳' : '跳转 ›';
      const why = !hit ? `先点一张「${label}」里的卡片。`
        : busy ? '上一步跳转还在走，等一下。' : (p.why || '这一条渠道现在跳不过去。');
      const tip = !p ? '' : p.kind === 'gemloop'
        ? key === 'spot'
          ? `挂上${p.label}：每打满 ${p.every} 场战斗才掷一次定点判定，没掷够就留在原地打（那个计数是全局的），掷得出才重启章节；`
            + '判定到手（或两版集齐）自动停，随时可点「停止循环」'
            + (p.cool > 0 ? `；当前还差 ${p.cool} 场` : '')
          : `挂上${p.label}：跑完可能掉石的节点就重启章节，直到两版都到手自动停；只要普通版随时点「停止循环」`
        : p.kind === 'gemstop' ? `停下这一轮的${key === 'spot' ? '定点' : '超级石野生'}循环（已到手的不丢）`
          : dead ? '' : `跳到 ${p.label}`;
      return `<button class="btn small pcopt-go" data-gofarm="${esc(dead ? 'none' : p.kind)}"`
        + ` data-jtag="${esc(hit ? jumpTag(hit) : key + '|')}"`
        + (hit ? ` data-gemkey="${esc(hit.r.key)}" data-loosec="${esc(key)}"` : '')
        + (p && p.ch != null ? ` data-ch="${p.ch}"` : '')
        + (p && p.zoneId != null ? ` data-zone="${p.zoneId}"` : '')
        + (p && p.screen ? ` data-screen="${esc(p.screen)}"` : '')
        + (dead ? ` aria-disabled="true" data-why="${esc(why)}"` : ` title="${esc(tip)}"`) + `>${text}</button>`;
    };
    const stopNote = kind => state.loop && !state.loop.running && state.loop.target?.kind === kind && state.loop.last
      ? ` · 循环已停：${zhStatus(state.loop.status)}｜${state.loop.last}（${displayItem(state.loop.target.item)}）` : '';
    const sections = GEM_SECTIONS.map(([key, label]) => {
      const list = bySec[key];
      if (!list.length) return '';
      const t = { now: 0, wait: 0, lock: 0 };
      list.forEach(e => { t[e.c.level] = (t[e.c.level] || 0) + 1; });
      const btned = key === 'wild' || key === 'spot';
      const stop = key === 'wild' ? stopNote('gem') : key === 'spot' ? stopNote('gem-spot') : '';
      return `<details class="pcopt-det" data-det="gems-${key}"><summary>${label}<small> ${t.now} 可刷 · ${t.wait} 不满足条件 · ${t.lock} 未解锁`
        + (btned ? '' : ' · 双击卡片跳转') + (btned ? esc(stop) : '') + `</small>${btned ? secGo(key, list, label) : ''}</summary>`
        + `<div class="rp-pks">${list.map(cardHtml).join('')}</div></details>`;
    }).join('');
    const bestOf = new Map();
    entries.forEach(e => {
      const prev = bestOf.get(e.r.key);
      if (prev == null || GEM_LEVEL_ORDER[e.c.level] < GEM_LEVEL_ORDER[prev]) bestOf.set(e.r.key, e.c.level);
    });
    const tally = { now: 0, wait: 0, lock: 0 };
    bestOf.forEach(l => { tally[l] = (tally[l] || 0) + 1; });
    const tueSig = !tue ? 'none'
      : ['#tp', tue.weekKey, tue.guess || '', tue.nextGuess || '', tue.official ?? '', tue.nextOfficial ?? '',
        tue.today ? 'T' : '', tue.unlocked ? 'u' : '',
        tue.ends == null ? '-' : Math.floor(tue.ends / 6e4), 'sel' + (state.gemTue || ''),
        ...tue.bosses.map(id => { const r = megaTuesdayRow(data, save || {}, id); return id + ':' + r.best + (r.caught ? 'c' : '') + (r.hasBase ? '' : 'x'); })].join('');
    state.gemSig = entries.map(e => e.sec[0] + e.r.key + (e.c.sub || '')
      + (e.c.level === 'now' ? 'N' : e.c.level === 'wait' ? 'W' : 'L')
      + (e.c.eta ? Math.floor(e.c.eta / 6e4) : '')
      + (e.r.ready + e.r.used) + '.' + (e.r.sReady + e.r.sUsed) + (e.r.pending != null ? 'P' : '')
      + (e.r.cool ? '-' + e.r.cool : '')
      + (gemVerOf(e.r) === 'shiny' ? 'S' : '')
      + (e.r.raid ? 'w' + (ctx.board.get(e.r.key)?.wins || 0) : '')
      + (e.r.push ? 'b' + Math.min(e.r.push.mc || 0, e.r.push.every) : '')
      + (e.r.hatch ? 'n' + (e.r.hatch.n || []).join('/') : '')).join(',')
      + '#' + (state.gemSel || '') + '#' + (state.gemSelKind || '') + '#' + (state.gemNote || '')
      + '#' + (state.gemJump || '')
      + '#' + (state.loop?.running ? 'lp' + farmKey(state.loop.target)
        : (state.loop?.target?.kind === 'gem' || state.loop?.target?.kind === 'gem-spot')
          && state.loop.last ? 'lpstop' + farmKey(state.loop.target) + state.loop.status + state.loop.last : '')
      + '#' + (ctx.gate ? 'g' : '-') + '#' + ctx.unlocked
      + '#' + GEM_MENU_SCREENS.map(s => ctx.menu[s] == null ? '?' : ctx.menu[s] ? 'L' : 'O').join('')
      + '#team' + [...ctx.team].sort((a, b) => a - b).join('.')
      + '#' + tueSig;
    const pickRow = state.gemTue == null ? (shown.find(r => r.key === state.gemSel) || null) : null;
    const pickChannels = pickRow ? gemChannels(data, pickRow, ctx, save) : [];
    const pick = pickRow ? {
      r: pickRow, channels: pickChannels,
      st: gemStateOf(data, pickRow, ctx, save),
      sel: pickChannels.find(c => (c.sub || c.key) === state.gemSelKind) || null,
    } : null;
    const detail = state.gemTue != null
      ? gemTueDetailHtml(data, save || {}, ctx, now, tue, +state.gemTue)
      : pick ? (() => {
        const r0 = pick.r, sel = pick.sel || pick.st, ver = gemVerOf(r0);
        const labelOf = c => GEM_CH_LABEL[c.sub || c.key] || c.key;
        const byKey = new Map(pick.channels.map(c => [c.key + '|' + (c.sub || ''), c]));
        const src = gemSource(data, r0, sel.rank);
        const lines = src.map(([group, text, det]) => {
          const st = byKey.get(group + '|') || byKey.get(group + '|rank') || byKey.get(group + '|egg')
            || byKey.get(group + '|tower') || byKey.get(group + '|hatch') || sel;
          return `<div class="pcopt-mut">${markOf(st.level)} ${esc(text)}${det ? '：' + esc(det) : ''}</div>`;
        });
        return `<div class="pcopt-row" style="margin-top:6px;align-items:center"><b>${esc(displayItem(r0.key))}</b>`
          + (ver === 'shiny' ? '<i class="pcopt-shiny-tag">✦ 闪光版</i>' : '')
          + ` <span class="pcopt-mut">${r0.mega ? displayName(r0.mega) : '传说形态'}`
          + ` · 普通${r0.ready ? '在手 ' + r0.ready : r0.used ? '已用掉' : '未得'}`
          + ` · 闪光${r0.sReady || r0.sUsed ? '已得' : '未得'}</span></div>`
          + `<div class="pcopt-mut">${sel.level === 'now' ? `现在就能刷（${labelOf(sel)}）：${esc(sel.act || sel.why || '')}`
            : sel.level === 'wait' ? `渠道已通，条件没到位（${labelOf(sel)}）——还差什么见下面黄色那一行。`
              : `门槛或进度未到（${labelOf(sel)}）——还差什么见下面黄色那一行。`}</div>`
          + gemCondBlock(pick.channels.map(c => ({ label: labelOf(c), need: c.need })))
          + lines.join('')
          + `<div class="pcopt-mut">版本：这条渠道每次出货只给还缺的那一版——普通版一到手，下一颗就是闪光版；`
          + '两版齐后这块石头整块离开页签。</div>';
    })() : '';   // 没选中任何一张卡 ⇒ 底部不再有任何模块（原来那句「当前没有可点的石头」也一并去掉）
    return `<div class="pcopt-row" style="align-items:baseline"><span class="pcopt-mut">在列 ${shown.length} 块 · 现在可刷 ${tally.now} · 不满足条件 ${tally.wait} · 未解锁 ${tally.lock}`
      + (hidden ? ` · 已集齐 ${hidden} 块（不再显示）` : '')
      + (legends ? ` · 传说形态 ${legends} 块无固定来源` : '') + '</span></div>'
      + (pending.length ? `<div class="pcopt-row" style="margin-top:4px"><span class="pcopt-mut">待领取：${esc(pending.join('、'))}</span>`
        + `<button class="btn small ghost" data-goto="gems">超级石面板 ›</button></div>` : '')
      + (state.gemNote ? `<div class="pcopt-lock">${esc(state.gemNote)}</div>` : '')
      + '<div class="pcopt-mut" style="margin-top:4px">动作分两处：「野生同行」「定点到访」的标题右边各有一颗循环按钮'
      + '（先点中这一节里的一张卡才亮，折叠着也在；野生等天气与节点，定点等战斗间隔的闸门）；'
      + '「超级团体战」「其它」「传说超级团体战」这三节双击卡片跳转。灰卡双击不会跳，只把原因写在这里。</div>'
      + (GEM_MENU_SCREENS.some(s => ctx.menu[s])
        ? '<div class="pcopt-mut" style="margin-top:2px">游戏侧还没开放的菜单，这里对应的渠道会连解锁条件一起置灰（点灰按钮、双击灰卡片都会把原因写在上面），菜单放开后自动恢复。</div>' : '')
      + sections
      + mraidTuesdayHtml(data, save || {}, ctx, now, tue)
      + detail;
  }
  function tuesdayView(data, save, info, now) {
    const tiers = data.cfg?.ELITE?.TIERS || [1, 2, 3, 4, 5];
    const rows = info.bosses.map(id => megaTuesdayRow(data, save, id));
    const zhReward = { capture: '捕获本体', shiny: '闪光本体', gem: '至尊宝石', frame: '训练师边框' };
    const rail = tiers.map(t => `${ELITE_ROMAN[t]} ${zhReward[info.rewards?.[t]] || info.rewards?.[t] || '—'}`).join(' · ')
      + ' · ✦ 闪光本体';
    const gemsOf = id => {
      const ty = eliteSpecies(data, id)?.types || [];
      return ty.length
        ? `Ⅰ/Ⅱ/Ⅳ 给至尊${zhTypes([ty[0]])}属性宝石、Ⅴ 给至尊${zhTypes([ty[1] || ty[0]])}属性宝石，Ⅲ 给训练师边框`
        : '宝石属性待核对';
    };
    const levelOf = (r) => !info.unlocked ? 'lock'
      : r.hasBase === false ? 'lock'
        : !r.next ? 'done'
          : !info.today ? 'wait'
            : 'now';
    const gateMiss = [!info.on ? '游戏侧这条玩法还没开' : '', !info.released ? '卡洛斯尚未发布' : '',
      !(info.beaten || info.ignore) ? '需先通关卡洛斯（或存档放行）' : ''].filter(Boolean);
    const paris = new Intl.DateTimeFormat('zh-CN', { timeZone: 'Europe/Paris', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
    const clock = info.ends == null ? '日切时间待核对' : paris.format(info.ends);
    const remain = info.ends == null ? '—' : dhm(Math.max(0, info.ends - now));
    const whyOf = (r, level) => level === 'now'
      ? `今天是周二，${displayName(r.id)} 的下一场是${r.next > tiers.length ? '✦ 闪光' : '精英 ' + ELITE_ROMAN[r.next]}，打完这段就到下个周二才再开。`
      : level === 'lock' && !info.unlocked
        ? '门槛未到：' + gateMiss.join(' · ')
        : level === 'lock'
          ? `游戏要求先抓到 ${displayName(r.base)}（拥有${displayName(r.base)}），否则这个分区开不出精英战。`
          : level === 'done'
            ? `这一只已经收工：精英五阶全通、✦ 闪光本体也到手，游戏里这一行只剩 ✓，周二窗口开着也不再排它。`
            : !info.today ? '游戏里这条只有周二能进，轮到周二再刷。'
              : '本轮窗口已过，下个周二再排。';
    const chipOf = (r, level) => level === 'lock' ? (r.hasBase === false ? '未拥有' : '未开启')
      : level === 'done' ? '✓ 已收工'
        : level === 'now' ? `下一场 ${r.next > tiers.length ? '✦' : '精英 ' + ELITE_ROMAN[r.next]}`
          : r.stage === 3 ? '✦ 已捕获'
            : r.best >= tiers.length ? '五阶已通'
              : r.best ? `精英 ${ELITE_ROMAN[r.best]} 已通` : '未开打';
    const needOf = (r, level) => level === 'now' || level === 'done' ? ''
      : level === 'lock' && !info.unlocked ? gateMiss.join(' · ')
        : level === 'lock' ? `未拥有 ${displayName(r.base)}，需先抓到本体`
          : !info.today ? '今天（巴黎日历）不是周二'
            : '本轮窗口已过，下个周二再排';
    const pickKey = info.today ? info.weekKey : info.nextKey;
    const offBoss = info.today ? info.official : info.nextOfficial;
    const pickBoss = offBoss != null ? offBoss : (info.today ? info.guess : info.nextGuess);
    const pickMark = offBoss != null ? '官方' : '推算';
    const pickWord = info.today ? '本周' : '下周';
    const windowLine = info.ends == null
      ? '周二窗口按游戏自己的巴黎日切算，这次没推出时刻。'
      : `${info.today ? `本周窗口（${info.weekKey} 起）` : `下个窗口（${info.nextKey} 起）`}到 ${clock} 巴黎日切收，还剩 ${remain}。`;
    return { tiers, rows, rail, gemsOf, levelOf, whyOf, chipOf, needOf, pickKey, pickWord, pickBoss, pickMark,
      official: offBoss != null, gateMiss, windowLine };
  }
  function mraidTuesdayHtml(data, save, ctx, now, info) {
    if (!info) {
      return '<details class="pcopt-det" data-det="gems-tuesday"><summary>传说超级团体战<small> 轮换表未取到</small></summary>'
        + '<div class="pcopt-mut">游戏数据里没读到传说超级团体战的轮换表，这一节先空着。</div></details>';
    }
    const v = tuesdayView(data, save, info, now);
    const m = cardSize();
    const lockWhy = ctx && ctx.menu ? ctx.menu.raid : '';
    const t = { now: 0, wait: 0, lock: 0, done: 0 };
    v.rows.forEach(r => { t[v.levelOf(r)]++; });
    const cards = v.rows.map(r => {
      const level = v.levelOf(r);
      const chip = v.chipOf(r, level);
      const picked = v.pickBoss === r.id;
      const can = !lockWhy && (level === 'now' || level === 'done');
      const title = `${displayName(r.id)} · ${zhZoneName(r.zone?.zone || '')} · ${chip} · ${v.gemsOf(r.id)}`
        + (picked ? ` · ${v.pickMark}${v.pickWord}` : '')
        + (can ? ' · 双击跳转' : '') + ' — 点卡片在下方看门槛、进度与奖励轨道';
      return `<button class="rp-pk tues${state.gemTue === String(r.id) ? ' in' : ''}${level === 'now' || level === 'done' ? '' : ' miss'}"`
        + ` data-mrtue="${r.id}"`
        + (can ? ` data-jkind="menu" data-jtag="tuesday|${r.id}" data-jscreen="raid"`
          : ` data-jwhy="${esc(lockWhy || v.needOf(r, level) || '这一场现在开不出。')}"`)
        + ` title="${esc(title)}">`
        + `<span class="dc-hero fr-mon" style="--m:${m}">${sprOf(r.id, m - 2)}</span>`
        + `<small>${esc(chip)}${picked ? ` · ${v.pickMark}${v.pickWord}` : ''}</small><span class="mine">${esc(zhZoneName(r.zone?.zone || '对应分区'))}</span></button>`;
    }).join('');
    return `<details class="pcopt-det" data-det="gems-tuesday"><summary>传说超级团体战<small> ${t.now} 可打 · ${t.wait} 不满足条件 · ${t.lock} 未解锁${t.done ? ` · ${t.done} 已收工` : ''} · 双击卡片跳转</small></summary>`
      + `<div class="rp-pks">${cards}</div>`
      + `</details>`;
  }
  function gemTueDetailHtml(data, save, ctx, now, info, id) {
    const v = tuesdayView(data, save, info, now);
    const r = v.rows.find(x => x.id === id);
    if (!r) return '';
    const level = v.levelOf(r);
    const chip = v.chipOf(r, level);
    const picked = v.pickBoss === r.id;
    const prog = [r.best ? (r.best >= v.tiers.length ? '精英五阶已通' : `精英 ${ELITE_ROMAN[r.best]} 已通`) : '精英战未开打',
      r.caught ? '✦ 闪光本体已捕获' : ''].filter(Boolean).join(' · ');
    return `<div class="pcopt-row" style="margin-top:6px;align-items:center"><b>${esc(displayName(r.id))}</b>`
      + ` <span class="pcopt-mut">${esc(zhZoneName(r.zone?.zone || '对应分区'))} · ${esc(chip)}`
      + `${picked ? ` · ${v.pickMark}${v.pickWord}` : ''}</span></div>`
      + `<div class="pcopt-mut">${level === 'now' || level === 'done' ? esc(v.whyOf(r, level))
        : `${level === 'lock' ? '门槛未到' : '窗口未到'}（${esc(chip)}）——还差什么见下面黄色那一行。`}</div>`
      + gemCondBlock([
          { label: '玩法门槛', need: !info.unlocked ? v.gateMiss.join(' · ') : '' },
          { label: '本体', need: info.unlocked && r.hasBase === false ? `未拥有 ${displayName(r.base)}，需先抓到本体` : '' },
          { label: '窗口', need: level === 'wait' ? v.needOf(r, level) : '' },
        ])
      + `<div class="pcopt-mut">进度：${esc(prog)}；${esc(v.gemsOf(r.id))}。</div>`
      + `<div class="pcopt-mut">窗口：${esc(v.windowLine)}</div>`
      + '<div class="pcopt-mut">打法：先攻捕获（每个球 1% 收服率，每胜一场给一颗球），之后按精英战那一套——'
      + `Lv ${data.cfg?.MAX_LEVEL ?? 100}、每档一个等阶、抗异常状态、次数不限；五阶通了再打 ✦ 闪光本体。`
      + '队伍限制按游戏自己的说明：只能带一只传说的宝可梦和一只超级进化。</div>'
      + `<div class="pcopt-mut">奖励轨道（每只一致）：${esc(v.rail)}。</div>`
      + `<div class="pcopt-lock">${v.official
        ? `本周首领由服务器下发，汉化版不联网——能读到的是游戏自己每天缓存的那份日切文件，里面官方写好的预告是 ${esc(v.pickKey)} 起那一周的 <b>${esc(displayName(v.pickBoss))}</b>，与游戏内「活动」页那条一致（轮换表 ${info.bosses.length} 只、锚点周 ${esc(info.anchor || '锚点周')} 只在读不到时用来推算）。游戏里实际是谁以服务器为准，本节只看不打。`
        : `本周首领由服务器下发，这次没读到游戏缓存的当日日切文件（离线、或游戏今天还没抓过），只按游戏数据里的 ${info.bosses.length} 只轮换表与 ${esc(info.anchor || '锚点周')} 那一周<b>推算</b>：${esc(v.pickKey)} 起那一周推算轮到 ${esc(v.pickBoss ? displayName(v.pickBoss) : '未知')}。游戏里实际是谁以服务器为准，请以游戏内「活动」页的预告为准，本节只看不打。`}</div>`;
  }
  // v1.20.9-lite.16：原「进阶仪表盘」已彻底整合进「🧰 全能挂机与日常助手」统一6页签面板，这里仅清理可能残留的旧节点
  function mountDashboard(host = document.querySelector('#screen-map')) {
    const old = host?.querySelector?.('[data-pcopt="dashboard"]');
    if (old) old.remove();
  }
  function mountTemplates() {
    const adv = document.querySelector('#screen-adventure .adv-main');
    const save = readSave();
    const sets = save?.teamSets;
    if (!adv || !sets || !Array.isArray(sets.list)) return;
    let el = adv.querySelector('[data-pcopt="templates"]');
    if (!el) {
      el = document.createElement('div');
      el.dataset.pcopt = 'templates';
      el.className = 'pcopt-templates seg team-sets';
      const arena = adv.querySelector('#arena');
      if (arena) adv.insertBefore(el, arena); else adv.appendChild(el);
    }
    const source = document.querySelector('#team-sets');
    const sourceHtml = source && source.children.length ? source.innerHTML : '';
    const setInner = i => {
      const uids = (sets.list[i] || []).slice(0, 6);
      const owned = uids.map(u => monByUid(save, u)).filter(Boolean);
      const six = [];
      for (let k = 0; k < 6; k++) {
        const m = k < uids.length ? monByUid(save, uids[k]) : null;
        six.push(m ? `<span>${sprOf(m.id, 36)}</span>` : '<span class="gone"></span>');
      }
      const avg = owned.length ? Math.round(owned.reduce((a, m) => a + m.level, 0) / owned.length) : 0;
      return (owned.length ? tsLead(monByUid(save, uids[0])) + (i + 1) : tsLead(null))
        + `<span class="bag-tip ts-tip" role="tooltip"><b>队伍${i + 1}${sets.on === i ? ' · 使用中' : ''}</b>`
        + `<span class="ts-six">${six.join('')}</span>`
        + (owned.length ? `<small>平均等级<b>${avg}</b></small>` : '<small>空</small>') + '</span>';
    };
    const fallback = [0, 1, 2, 3, 4].map(i => `<button type="button" data-set="${i}" class="${sets.on === i ? 'on' : ''}${(sets.list[i] || []).length ? '' : ' ts-empty'}" aria-pressed="${sets.on === i}">${setInner(i)}</button>`).join('');
    const liveSig = (sets.list || []).map(x => (x || []).join('.')).join('|') + '|' + (sets.on ?? '');
    const sig = (sourceHtml || ('fallback:' + liveSig)) + '||' + liveSig;
    if (el.dataset.sig !== sig) {
      el.dataset.sig = sig;
      el.innerHTML = sourceHtml || fallback;
    }
    el.querySelectorAll('button[data-set]').forEach(b => {
      const i = +b.dataset.set;
      const on = i === sets.on;
      b.classList.toggle('on', on);
      b.classList.toggle('ts-empty', !(sets.list[i] || []).length);
      b.setAttribute('aria-pressed', String(on));
      const html = setInner(i);
      if (b.innerHTML !== html) b.innerHTML = html;
      b.onclick = e => { e.preventDefault(); e.stopPropagation(); switchTemplate(i); };
    });
  }
  function mountPokeTimer() {
    const adv = document.querySelector('#screen-adventure .adv-main');
    if (!adv) return;
    let el = adv.querySelector('[data-pcopt="poke-timer"]');
    const hunt = state.poke;
    if (!hunt?.running) { if (el) el.remove(); return; }
    if (!el) {
      el = document.createElement('div');
      el.dataset.pcopt = 'poke-timer';
      el.className = 'pcopt-poke-timer';
      const anchor = adv.querySelector('[data-pcopt="templates"]') || adv.querySelector('#arena');
      if (anchor) adv.insertBefore(el, anchor); else adv.appendChild(el);
    }
    const now = Date.now();
    const w = hunt.window;
    const line = '宝可梦捕捉器 · ' + pokeName(state.data, hunt.target?.id) + ' · '
      + (hunt.open && w ? `出现窗口已开放 · ${mmss(w.to - now)} 后关闭`
        : w ? `${mmss(w.from - now)} 后开放 · ${hhmm(new Date(w.from))}`
          : '3天内无出现窗口');
    if (el.textContent !== line) el.textContent = line;
  }
  function mountChapter() {
    const host = document.querySelector('#screen-team');
    if (!host || !state.data) return;
    const cap = state.events?.cap ?? state.data.cfg?.MAX_LEVEL ?? 100;
    const sim = state.sim;
    const save = readSave();
    const activeSet = save?.teamSets?.on ?? 0;
    const lvList = sim && Array.isArray(sim.levels) && sim.levels.length ? sim.levels : null;
    const lvLo = lvList ? Math.min(...lvList) : null, lvHi = lvList ? Math.max(...lvList) : null;
    const lvTag = lvList ? (lvHi === lvLo ? String(lvLo) : lvLo + '–' + lvHi) : null;
    const pct = r => Math.round(r * 100) + '%';
    const fullSim = sim && sim.full;
    const capDiff = fullSim && sim ? Math.round((fullSim.rate - sim.rate) * 100) : 0;
    const capNote = Math.abs(capDiff) < 10 ? '与当前基本一致'
      : capDiff > 0 ? `练满 +${capDiff} 点，卡的是练级` : `比当前 ${capDiff} 点（满级不会更差，属模拟波动）`;
    const safeLv = sim && sim.safe != null ? sim.safe : null;
    const safeNote = safeLv ? `稳过线 Lv. ${safeLv}` : sim ? `上限内无稳过线（满级 < ${Math.round(SAFE_RATE * 100)}%）` : '';
    const caliber = sim ? [
      `选人口径：按等级上限 Lv. ${cap} 做评分投影（= 游戏当前允许的最高等级），只是选人的尺子，不是练级建议。`,
      `胜率口径：按队伍当前 ${lvTag ? 'Lv. ' + lvTag : '等级'} 从章头一路打到章末的 Monte-Carlo 模拟，途中吃经验会升级（钳制在 Lv. ${cap}）。`,
      fullSim
        ? `两个口径：当前 ${pct(sim.rate)}（${sim.runs || 0} 局）· 满级 Lv. ${cap} ${pct(fullSim.rate)}（${fullSim.runs || CAP_SIM_RUNS} 局，同一支队伍、同一条路线，开局即为上限）—— ${capNote}。`
        : `两个口径：队伍已在等级上限 Lv. ${cap}，满级口径与当前口径同值，不再重复模拟。`,
      `稳过口径：把全队拉到同一等级、用同一批种子局重跑，找到一把过率 ≥ ${Math.round(SAFE_RATE * 100)}% 的最低等级 —— ${safeNote}。`,
      `遭遇口径：每局的遭遇组合按权重均摊（不是随机重掷），战斗判定才用随机数；同一章节的两次计算结果一致，不同队伍的差值只来自队伍本身。`,
      `怎么读：两个数差距大 = 卡的是练级而不是配队；差距小或相同 = 现有等级已经能打通这一章。`,
    ].join('\n') : `口径：等级上限 Lv. ${cap}（下一个未通道馆的王牌等级）`;
    const byIdx = new Map(((sim && sim.perBattle) || []).map(r => [r.index, r]));
    const tplLive = sim && sim.source && sim.source.kind === 'template' ? templateCandidates(save, sim.source.slot) : null;
    if (tplLive && state.team) {
      const badge = new Map(state.team.map(t => [t.mon.uid, t]));
      tplLive.cands.forEach(c => {
        const hit = badge.get(c.mon.uid);
        if (hit) { c.avgDmg = hit.avgDmg; c.avgRounds = hit.avgRounds; }
      });
    }
    const tplSig = tplLive ? tplLive.cands.map(c => c.mon.uid + ':' + c.mon.level).join(',') : null;
    const tplDrift = !!tplLive && Array.isArray(sim.source.uids)
      && sim.source.uids.join(',') !== tplLive.cands.map(c => c.mon.uid).join(',');
    const wipeNote = sim && Object.keys(sim.wipeAt || {}).length
      ? ' · 最常翻车：' + Object.entries(sim.wipeAt).sort((a, b) => b[1] - a[1]).slice(0, 2)
        .map(([i, n]) => '#' + (+i + 1) + (byIdx.has(+i) ? ' ' + zhZoneName(byIdx.get(+i).name) : '') + '×' + n).join('，')
      : '';
    const chShort = state.events ? `${capText(state.events.region)}·${zhChapterName(state.events.name)} (Lv.${cap})` : '';
    const rateChip = sim ? `<span class="pcopt-ch-rate">${pct(sim.rate)}</span>` : '';
    const html = `
      <details class="pcopt-det" data-det="chapter">
        <summary>
          <span>⚡ 章节优化器</span>
          ${chShort ? `<span class="pcopt-ch-sum-meta">${esc(chShort)}</span>` : ''}
          ${rateChip}
          <button type="button" class="btn small pcopt-ch-qrun" data-act="run-quick" ${state.busy ? 'disabled' : ''}>${state.busy ? '计算中…' : '模拟'}</button>
        </summary>
        <div class="pcopt-bcols" style="margin-top:6px">
          <div class="pcopt-bcol">
            <div class="pcopt-sub">结果<span class="pcopt-help" title="${esc(caliber)}">?</span></div>
      ${sim ? `<div class="pcopt-mut">${sim.source && sim.source.kind === 'template'
        ? `模板 ${sim.source.slot + 1} 模拟${sim.source.dropped && sim.source.dropped.length ? ' · 未上场：' + esc(sim.source.dropped.join('、')) : ''}`
        : '章节模拟'} · 当前${lvTag ? ' Lv. ' + lvTag : ''}：一把过 ${pct(sim.rate)}${sim.attempts ? ' · 期望重开 ≈ ' + sim.attempts.toFixed(1) + ' 次' + (sim.expBattles ? '（约 ' + Math.round(sim.expBattles) + ' 场战斗）' : '') : ' · 本轮 ' + (sim.runs || 0) + ' 局无一通关'} · 平均推进 ${(sim.avgCleared || 0).toFixed(2)}/${sim.battles} 场 · ${(sim.ms / 1000).toFixed(1)}秒模拟 ${sim.source ? (sim.source.size || sim.teamSize || 6) + ' 只模板队伍' : sim.evaluated + ' 支队伍'}${wipeNote}${tplDrift ? ' · 模板已改动：列表是当前队伍，数字来自上次模拟' : ''}</div>
            <div class="pcopt-mut" style="font-size:11.5px;opacity:.85">${fullSim
              ? `满级 Lv. ${cap}：一把过 ${pct(fullSim.rate)}（${fullSim.runs || CAP_SIM_RUNS} 局）· ${capNote} · ${safeNote}`
              : `满级 Lv. ${cap}：与当前同值${sim.safe != null ? ' · ' + safeNote : ''}`}</div>` : ''}
            ${state.roamer ? `<div class="pcopt-mut">游走首领：${esc(displayName(state.roamer.id))} · Lv.${state.roamer.level} · 捕获 ${(state.roamer.catch * 100).toFixed(1)}%</div>` : ''}
            <div data-team>${tplLive ? renderTeam(tplLive.cands) : renderTeam()}</div>
            ${sim ? chapterBreakdown(sim) : ''}
            <div class="pcopt-row" style="margin-top:5px;gap:8px;font-size:11.5px;flex-wrap:wrap">
              <label style="display:inline-flex;align-items:center;gap:4px;cursor:pointer" title="全模式已内置硬校验（始终遵守：全队最多 1 Mega、同本体多形态 singleOf 互斥、TEAM_APART 互斥、精英/每日团战限 1 神兽、精英同种普闪互斥）；勾选时扩大候选搜索池到 44 只以更充分寻优">
                <input type="checkbox" data-act="fix-strict" ${state.fixStrictRules ? 'checked' : ''}> 深度规则寻优
              </label>
              <label style="display:inline-flex;align-items:center;gap:4px;cursor:pointer" title="仅从当前等级接近满级的现成主力中筛选，不再把 Lv.38/43 未练宠塞进推荐队">
                <input type="checkbox" data-act="fix-highlv" ${state.fixOnlyHighLv ? 'checked' : ''}> 仅用主力(≥Lv.${Math.min(cap, state.fixMinLv)})
              </label>
            </div>
            <div class="pcopt-row" style="margin-top:5px">
              <button class="btn small" data-act="run" ${state.busy ? 'disabled' : ''}>${state.busy ? '计算中…' : '模拟'}</button>
              <div id="pcopt-simbar" style="display:none;flex:1 1 120px;align-items:center;gap:6px"><div style="flex:1;height:8px;border-radius:4px;background:var(--line);overflow:hidden"><div style="height:100%;width:0%;background:var(--c);transition:width .15s"></div></div><span class="pcopt-mut" style="font-size:11px;white-space:nowrap"></span></div>
              <button class="btn small ghost" data-act="apply" ${state.team && state.team.length && !state.busy ? '' : 'disabled'}>应用到队伍</button>
            </div>
          </div>
          <div class="pcopt-bcol">
            <details class="pcopt-det" data-det="chapter-tpl" style="margin:0;border-top:0;padding-top:0">
              <summary style="font-size:12px;color:var(--muted)">📂 模板 / 分段管理 <small>（当前 模板 ${activeSet + 1}）</small></summary>
              <div class="pcopt-row" style="margin-top:5px">
                <label class="pcopt-mut">基础队伍 <select data-act="baseset">${[0, 1, 2, 3, 4].map(i => `<option value="${i}"${i === activeSet ? ' selected' : ''}>模板 ${i + 1}</option>`).join('')}</select></label>
                <button class="btn small ghost" data-act="basego" ${state.team && state.team.length && !state.busy ? '' : 'disabled'}>应用基础队伍</button>
                <button class="btn small" data-act="simset" ${state.busy ? 'disabled' : ''}
                  title="不搜索、不改队伍：把「基础队伍」下拉框选中的这支队伍直接从章头模拟一次">${state.busy ? '计算中…' : '模拟选中模板'}</button>
              </div>
              <div class="pcopt-row" style="margin-top:5px">
                <button class="btn small ghost" data-act="segments" ${state.busy ? 'disabled' : ''}>准备分段</button>
                <button class="btn small ghost" data-act="free" ${state.busy ? 'disabled' : ''}>清空模板</button>
              </div>
              ${segmentRows(activeSet)}
            </details>
          </div>
        </div>
        ${state.waiting ? `<div class="pcopt-mut">${esc(state.waiting)}</div>` : ''}
        ${errLine()}
      </details>`;
    const sig = JSON.stringify([state.busy, activeSet,
      state.team && state.team.map(t => t.mon.uid + ':' + t.hpCur).join(','),
      tplSig,
      sim && [sim.rate, sim.avgCleared, sim.evaluated, sim.ms, sim.full && sim.full.rate,
        sim.safe, sim.source && [sim.source.kind, sim.source.slot, sim.source.size, (sim.source.dropped || []).join('、')].join(':')], state.errors, state.waiting, state.events?.index, cap,
      state.roamer && state.roamer.id,
      state.segments && state.segments.list.map(s => s.slot + ':' + s.team.join('/')).join(','), state.segments && state.segments.total,
      state.fixStrictRules, state.fixOnlyHighLv]);
    mountBlock(host, 'chapter', sig, html, el => {
      const bRun = el.querySelector('[data-act="run"]');
      if (bRun) bRun.onclick = () => runOptimizer();
      const qRun = el.querySelector('[data-act="run-quick"]');
      if (qRun) qRun.onclick = ev => {
        ev.preventDefault(); ev.stopPropagation();
        const det = el.querySelector('details[data-det="chapter"]');
        if (det) { det.open = true; (state.detOpen ||= {}).chapter = true; }
        runOptimizer();
      };
      const cbStrict = el.querySelector('[data-act="fix-strict"]');
      if (cbStrict) cbStrict.onchange = () => {
        state.fixStrictRules = cbStrict.checked;
        try { localStorage.setItem('pcopt-fix-strict', cbStrict.checked ? '1' : '0'); } catch {}
        refreshUi();
      };
      const cbHighLv = el.querySelector('[data-act="fix-highlv"]');
      if (cbHighLv) cbHighLv.onchange = () => {
        state.fixOnlyHighLv = cbHighLv.checked;
        try { localStorage.setItem('pcopt-fix-highlv', cbHighLv.checked ? '1' : '0'); } catch {}
        refreshUi();
      };
      const bApply = el.querySelector('[data-act="apply"]');
      if (bApply) bApply.onclick = () => applyTeamFromPanel();
      const bSegs = el.querySelector('[data-act="segments"]');
      if (bSegs) bSegs.onclick = () => prepareSegments();
      const bFree = el.querySelector('[data-act="free"]');
      if (bFree) bFree.onclick = () => freeTemplates();
      el.querySelectorAll('[data-seg]').forEach(b => b.onclick = () => switchTemplate(+b.dataset.seg));
      const go = el.querySelector('[data-act="basego"]');
      if (go) go.onclick = async () => {
        const slot = +(el.querySelector('[data-act="baseset"]')?.value ?? 0);
        await switchTemplate(slot);
        await sleep(400);
        await applyTeamFromPanel(state.team);
      };
      const test = el.querySelector('[data-act="simset"]');
      if (test) test.onclick = () => runTemplateTest(+(el.querySelector('[data-act="baseset"]')?.value ?? activeSet));
    }, { before: '.pc-sticky' });
  }
  function mountFreeAll() {
    const sets = document.querySelector('#team-sets');
    const save = readSave();
    if (!sets || !save?.teamSets) return;
    let del = document.querySelector('[data-pcopt="free-one"]');
    if (!del) {
      del = document.createElement('button');
      del.type = 'button';
      del.className = 'btn small ghost';
      del.dataset.pcopt = 'free-one';
      del.style.cssText = 'margin:6px 4px';
      del.onclick = e => { e.preventDefault(); deleteActiveTemplate(); };
      sets.insertAdjacentElement('afterend', del);
    }
    const on = save.teamSets.on;
    const filled = on != null && (save.teamSets.list?.[on] || []).filter(Boolean).length > 0;
    const label = on != null ? `删除 T${on + 1}` : '删除';
    if (del.textContent !== label) del.textContent = label;
    const title = filled ? `将模板 ${on + 1} 的宝可梦送回电脑` : '请先选择一个已填写的模板';
    if (del.title !== title) del.title = title;
    const off = !filled || !!state.busy;
    if (del.disabled !== off) del.disabled = off;
    if (document.querySelector('[data-pcopt="free-all"]')) return;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn small ghost';
    btn.dataset.pcopt = 'free-all';
    btn.textContent = '清空模板';
    btn.title = '将所有队伍模板中的宝可梦送回电脑';
    btn.style.cssText = 'margin:6px 4px';
    btn.onclick = e => { e.preventDefault(); freeTemplates(); };
    sets.insertAdjacentElement('afterend', btn);
  }
  const PICK_RUNS = 200;
  function pickRosterCands(uids, level, extraOpts = {}) {
    const save = readSave();
    if (!save || !state.engine || !state.data || !uids.length) return { save, cands: [] };
    const cands = projectCandidates(state.engine, state.data, save, level,
      { anyRegion: true, branches: false, only: uids, realLevel: true, linkStash: false, ...extraOpts });
    const got = new Set(cands.map(c => String(c.mon.uid)));
    return { save, cands, left: uids.filter(u => !got.has(u))
      .map(u => { const m = monByUid(save, u); return m ? displayName(m.id) : '已不在电脑里'; }) };
  }
  function runLegendPickOdds(ctx) {
    if (state.busy || !state.data || !state.engine) return;
    const live = pickerContext();
    if (!live || live.zone.id !== ctx.zone.id || live.tier !== ctx.tier) {
      log('info', 'pick odds: picker changed, skip', { was: ctx.zone.id, now: live?.zone.id ?? null });
      return;
    }
    const uids = pickerTeamUids(ctx.teamKey).map(String);
    const cap = state.data.cfg?.MAX_LEVEL ?? 100;
    const effTier = (ctx.zone?.mega && !ctx.tier) ? 1 : (+ctx.tier || 0);
    const { save, cands: raw, left = [] } = pickRosterCands(
      uids, effTier ? cap : (ctx.zone.level ?? cap),
      { eliteTier: effTier, noHpBoost: !ctx.zone?.mch }
    );
    const cands = raw.map(c => ({ ...c, hpCur: c.hp }));
    const o = cands.length ? legendOdds(ctx.zone, ctx.tier, cands, state.engine, state.data, save, PICK_RUNS) : null;
    const so = cands.length && ctx.mraid
      ? legendOdds({ ...ctx.zone, shiny: true }, ctx.tier, cands, state.engine, state.data, save, PICK_RUNS) : null;
    state.pickOdds = {
      key: 'legend:' + ctx.zone.id + ':' + ctx.tier, at: Date.now(), runs: PICK_RUNS, uids, left,
      win: o ? o.winChance : null, rounds: o ? Math.round(o.rounds) : null,
      sWin: so ? so.winChance : null, sRounds: so ? Math.round(so.rounds) : null,
      lv: cands.map(c => c.mon.level),
    };
    log('info', 'pick odds: legend', { boss: displayName(ctx.zone.id), tier: ctx.tier,
      picked: cands.length, win: state.pickOdds.win, sWin: state.pickOdds.sWin });
    refreshUi();
  }
  function raidFighter(proj, hp, boss) {
    const cfg = state.data.cfg;
    return { dps: raidDps(proj, boss), hp,
      hit: state.engine.bestDamage(boss.mon, proj) / Math.max(1, cfg.TEAM_SIZE) * boss.dmgMult };
  }
  function raidAllyMons() {
    return [...document.querySelectorAll('#screen-raid .rc-grp')].slice(1).flatMap(grp =>
      [...grp.querySelectorAll('.rt-mon')].map(m => {
        const img = m.querySelector('img[data-id]');
        const lvTxt = m.querySelector('.rt-lv')?.textContent || '100';
        const level = parseInt((lvTxt.match(/\d+/) || [100])[0], 10) || 100;
        const id = parseInt(img?.dataset.id, 10);
        return id && state.data.species[id] ? { id, level, shiny: /shiny/.test(img?.src || '') } : null;
      }).filter(Boolean));
  }
  function raidFightOnce(slots, bossHp) {
    const alive = slots.map(s => ({ ...s }));
    let hp = bossHp, rounds = 0;
    while (hp > 0 && alive.length && rounds < 400) {
      let out = 0;
      for (const a of alive) out += a.dps * (0.85 + rnd() * 0.15) * (rnd() < 1 / 24 ? 1.5 : 1);
      hp -= out;
      rounds++;
      for (const a of alive) a.hp -= a.hit * (0.85 + rnd() * 0.15);
      for (let i = alive.length - 1; i >= 0; i--) if (alive[i].hp <= 0) alive.splice(i, 1);
    }
    return { win: hp <= 0, rounds };
  }
  function runRaidPickOdds(rc) {
    const boss = state.raidBoss;
    if (state.raidBusy || !boss || !state.engine || !state.data) return;
    const uids = pickerTeamUids(null).map(String);
    const cap = state.data.cfg?.RAID?.LEVEL ?? 100;
    const { cands, left = [] } = pickRosterCands(uids, cap);
    const mine = cands.map(c => raidFighter(c.proj, c.hp, boss));
    const allies = raidAllyMons().map(m => raidFighter(
      { id: m.id, level: m.level, shiny: m.shiny, types: state.data.species[m.id].types },
      state.engine.maxHp({ id: m.id, level: m.level, shiny: m.shiny, types: state.data.species[m.id].types }), boss));
    const slots = mine.concat(allies);
    let win = 0, roundsSum = 0;
    for (let i = 0; i < PICK_RUNS; i++) {
      const f = raidFightOnce(slots, boss.maxHp);
      if (f.win) { win++; roundsSum += f.rounds; }
    }
    state.pickOdds = {
      key: 'raid:' + rc.id, at: Date.now(), runs: PICK_RUNS, uids, left,
      win: slots.length ? win / PICK_RUNS : null,
      rounds: slots.length && win ? Math.round(roundsSum / win) : null,
      lv: cands.map(c => c.mon.level), mine: mine.length, allies: allies.length,
    };
    log('info', 'raid odds: picked roster', { boss: displayName(rc.id), mine: mine.length,
      allies: allies.length, win: state.pickOdds.win });
    refreshUi();
  }
  function pickOddsLine(key, nowUids, extra = '') {
    const o = state.pickOdds;
    if (!o || o.key !== key) return '';
    const moved = (nowUids || []).map(String).join(',') !== o.uids.join(',');
    const lo = o.lv.length ? Math.min(...o.lv) : null, hi = o.lv.length ? Math.max(...o.lv) : null;
    const head = `${hhmm(new Date(o.at))} 按选中的 ${o.uids.length} 只（Lv ${lo == null ? '-' : lo === hi ? lo : lo + '–' + hi}）`
      + `跑 ${o.runs} 场` + extra;
    const left = o.left && o.left.length
      ? ` · ${esc(o.left.join('、'))} 当时上不了场（在别人队伍里或已外出）` : '';
    if (o.win == null) return `<div class="pcopt-mut">${head}：这支阵容模拟不出来${left}。</div>`;
    const shiny = o.sWin == null ? ''
      : ` · 闪光个体（六项能力 +10%）胜率 <b>${winPct(o.sWin)}</b>、平均 ${o.sRounds} 回合拿下`;
    return `<div class="pcopt-mut">${head}：胜率 <b>${winPct(o.win)}</b>`
      + (o.rounds ? `、平均 ${o.rounds} 回合拿下` : '') + shiny
      + (moved ? ' · 之后换过人选，这是旧阵容的数，点按钮重测' : '') + left + '</div>';
  }
  function mountLegendBox(ctx) {
    state.legBoss = ctx.zone.id;
    state.legTier = ctx.tier;
    state.legMcap = !!ctx.mcap;
    state.legRegion = ctx.zone.region;
    state.legMraid = ctx.mraid ? ctx.zone : null;
    state.legZoneKey = ctx.teamKey;
    const key = 'legend:' + ctx.zone.id + ':' + ctx.tier;
    const team = state.legTeamKey === ctx.zone.id + ':' + ctx.tier ? state.legTeam : null;
    const pickCarriesShiny = !!(state.pickOdds && state.pickOdds.key === key && state.pickOdds.sWin != null);
    const html = `
      <div class="rp-side"><h4>优化器${state.busy ? '<span class="rt-n">计算中…</span>' : ''}</h4>
        <div data-team>${renderLegendTeam(team)}</div>
        <div class="pcopt-mut">${legendInfo()}</div>
        <div class="pcopt-mut">${legendOddsLine(!pickCarriesShiny)}</div>
        ${pickOddsLine(key, pickerTeamUids(ctx.teamKey))}
        <div class="pcopt-row" style="margin-top:4px;gap:8px;flex-wrap:wrap;align-items:center">
          <select data-act="opt-goal" ${state.busy ? 'disabled' : ''} title="优化器 2.0 寻优策略：智能稳速（<98%冲胜率、≥98%冲回合最速）、极限冲胜（专攻精英II~V）、极速清场（速刷抓捕）" style="padding:2px 6px;border-radius:4px;font-size:12px">
            <option value="smart"${(state.optGoal || 'smart') === 'smart' ? ' selected' : ''}>🎯 智能稳速</option>
            <option value="win"${state.optGoal === 'win' ? ' selected' : ''}>🏆 极限冲胜</option>
            <option value="speed"${state.optGoal === 'speed' ? ' selected' : ''}>⚡ 极速清场</option>
          </select>
          <select data-act="tpl" ${state.busy ? 'disabled' : ''} title="将选择器当前队伍复制到队伍模板">
            <option value="">应用到模板…</option>${templateOptions()}
          </select>
          <label style="display:inline-flex;align-items:center;gap:4px;font-size:12px;cursor:pointer" title="取消勾选后将全箱宝可梦按 Lv.100 投影参与「优化+」筛选，找出值得喂糖拉满的低级胚子（测算实际胜率时仍按当前真实等级算）">
            <input type="checkbox" data-act="leg-maxlv" ${state.legOnlyMaxLv !== false ? 'checked' : ''}> 仅用 Lv.100
          </label>
          <button class="btn small ghost" data-act="leg-whatif" ${state.busy ? 'disabled' : ''} title="用你当前背包真实宝石和能量方块库存，测算队内每只 +1阶 或喂满单向+20%口味的胜率增量">📈 升阶/方块收益</button>
          ${state.tplMsg ? `<span class="${/^错误/.test(state.tplMsg) ? 'pcopt-err' : 'pcopt-mut'}">${esc(state.tplMsg)}</span>` : ''}
        </div>
        ${state.legMeta && state.legMeta.key === ctx.zone.id + ':' + ctx.tier ? `<div class="pcopt-mut" style="font-size:11px;opacity:.85">⚡ 优化引擎 2.0：${state.legMeta.ms}ms 评估 ${state.legMeta.evaluated} 支组合（多锚点束搜索+成对2-Swap+CRN 240场验真）</div>` : ''}
        ${renderWhatIfHtml(key)}
        ${errLine()}
      </div>`;
    const sig = JSON.stringify([key, state.busy, state.legOnlyMaxLv !== false, state.optGoal || 'smart',
      state.legMeta && state.legMeta.key === ctx.zone.id + ':' + ctx.tier ? [state.legMeta.evaluated, state.legMeta.ms] : null,
      team && team.map(t => t.mon.uid).join(','),
      [...teamUidsNow(ctx.teamKey)].join(','),
      state.legOdds && state.legOdds.key === ctx.zone.id + ':' + ctx.tier && [state.legOdds.winChance, state.legOdds.rounds, state.legOdds.pCatch, state.legOdds.attempts, state.legOdds.sWinChance, state.legOdds.sRounds],
      state.pickOdds && state.pickOdds.key === key && [state.pickOdds.win, state.pickOdds.rounds, state.pickOdds.sWin, state.pickOdds.sRounds, state.pickOdds.at],
      state.tbWhatIf?.key === key ? state.tbWhatIf.at : 0,
      state.scores?.key === key ? state.scores.at : null, state.tplMsg,
      (readSave()?.teamSets?.list || []).map(x => (x || []).join('.')).join('|'), state.errors]);
    mountBlock(pickerHost(6), 'legend', sig, html, el => {
      bindCards(el);
      const selGoal = el.querySelector('[data-act="opt-goal"]');
      if (selGoal) selGoal.onchange = () => {
        state.optGoal = selGoal.value;
        try { localStorage.setItem('pcopt-opt-goal', state.optGoal); } catch {}
        refreshUi();
      };
      const cbLeg = el.querySelector('[data-act="leg-maxlv"]');
      if (cbLeg) cbLeg.onchange = () => {
        state.legOnlyMaxLv = cbLeg.checked;
        try { localStorage.setItem('pcopt-leg-maxlv', cbLeg.checked ? '1' : '0'); } catch {}
        refreshUi();
      };
      const bWi = el.querySelector('[data-act="leg-whatif"]');
      if (bWi) bWi.onclick = () => runWhatIfSim('legend', ctx);
      const tpl = el.querySelector('[data-act="tpl"]');
      if (tpl) tpl.onchange = () => {
        const slot = tpl.value === '' ? null : +tpl.value;
        tpl.value = '';
        if (slot != null) applyTeamToTemplate(slot, pickerTeamUids(ctx.teamKey)).catch(e => logError('template', e));
      };
    }, { after: '.rp-side' });
  }
  function mountEliteOptButton(ctx, head = pickHead()) {
    if (!head) return;
    const sum = head.querySelector('.map-sum');
    if (!sum) return;
    const mine = head.querySelector('[data-pcopt="elite-opt"]');
    if (head.querySelector('#evt-opt') || !(ctx?.tier > 0)) { mine?.remove(); return; }
    if (mine) return;
    const lang = document.documentElement.lang;
    const map = window.I18N?.[lang] || window.I18n?.[lang] || {};
    const btn = document.createElement('button');
    btn.className = 'btn small gold';
    btn.dataset.pcopt = 'elite-opt';
    btn.textContent = '优化';
    btn.onclick = async () => {
      if (state.busy) return;
      btn.disabled = true;
      log('info', 'elite ui: optimize clicked', { boss: ctx.zone.id, tier: ctx.tier });
      try {
        await ensureData();
        const live = pickerContext();
        if (!live || live.zone.id !== ctx.zone.id || live.tier !== ctx.tier) {
          log('info', 'elite ui: picker changed, skip', { boss: live?.zone.id ?? null, tier: live?.tier ?? null });
          return;
        }
        const save = readSave();
        if (!save) return;
        const team = gameLegendTeam(ctx, save);
        if (!team.length) { log('warn', 'elite ui: no team picked', { boss: ctx.zone.id, tier: ctx.tier }); return; }
        const uids = team.map(c => String(c.mon.uid));
        const current = (save.eventTeams?.['zone:' + ctx.zone.id] || []).map(String);
        if (uids.join(',') === current.join(',')) {
          log('info', 'elite ui: already the strongest team', { boss: ctx.zone.id, tier: ctx.tier });
          return;
        }
        await applyTeamFromPanel(team, true);
      } finally {
        btn.disabled = false;
      }
    };
    const x = sum.querySelector('.evt-x');
    if (x) sum.insertBefore(btn, x); else sum.appendChild(btn);
  }
  const CANDY_CLICK_MS = 2500;
  function setCandyMode(mode, uid) {
    if (!CANDY_MODES.includes(mode) || state.busy) return;
    if (state.candyMode === mode) return;
    const replan = !!(state.candy && String(state.candy.uid) === String(uid) && state.candy.plan);
    state.candyMode = mode;
    store.set('candyMode', mode);
    state.candy = null;
    log('info', 'candy: goal', { mode, replan });
    refreshUi();
    if (replan) runCandyPlan(uid).catch(e => logError('candy: goal replan', e));
  }
  function mountCandyOptimizer(root = document.querySelector('.dexcard-modal'), ctx = null) {
    const candies = root?.querySelector('.dc-candies');
    const host = candies?.closest('.dc-sec.dc-xp');
    if (!host) return;
    const save = ctx?.save || readSave();
    const data = ctx?.data || state.data;
    const uid = ctx?.uid !== undefined ? ctx.uid : state.lastMonUid;
    const click = state.candyClick;
    if (click && String(click.uid) === String(uid) && Date.now() - click.at <= CANDY_CLICK_MS) {
      state.candyClick = null;
      state.candyGate = { uid, root };
    }
    const gate = state.candyGate;
    const running = !!(state.busy && state.candy && String(state.candy.uid) === String(uid));
    const live = running || !!(gate && gate.root === root && String(gate.uid) === String(uid));
    const mon = save && uid != null ? monByUid(save, uid) : null;
    if (state.candy && String(state.candy.uid) !== String(uid)) state.candy = null;
    const mine = live && String(state.candy?.uid) === String(uid) ? state.candy : null;
    const plan = mine?.plan || null, done = mine?.done || null;
    const cap = mon && data ? monEffectiveCap(data, save, mon) : null;
    const capped = !!(mon && cap != null && mon.level >= cap);
    const lang = document.documentElement.lang;
    const map = window.I18N?.[lang] || window.I18n?.[lang] || {};
    const T = s => map[s] || s;
    const why = !live ? '从队伍或电脑中打开这只宝可梦，即可规划它的糖果'
      : !mon ? '打开队伍中一只宝可梦的详情页'
        : capped ? `等级上限 Lv. ${cap}：需要下一个徽章` : '';
    const cappedPlan = !!plan && plan.capped;
    const msg = done ? `<div class="${done.ok ? 'pcopt-mut' : 'pcopt-err'}">${esc(done.text)}</div>` : '';
    const chips = plan && !cappedPlan ? `<div class="pcopt-chips">${plan.steps.map(st => {
      const name = displayItem(st.id);
      return `<span class="pcopt-chip" title="${esc(name)} · 每个 +${fmt(candyXpFor(data, save, st.id))} XP"><img src="${itemSrc(st.id)}" alt="${esc(name)}"><b>×${st.count}</b></span>`;
    }).join('')}${plan.evolutions.length ? `<span class="pcopt-mut" title="${esc(plan.evolutions.map(e => displayName(e.from) + ' → ' + displayName(e.to) + ' (Lv. ' + e.level + ')').join(', '))}">↗ ${plan.evolutions.length} 次进化</span>` : ''}</div>` : '';
    const summary = !plan ? (live && mon ? 'Lv. ' + mon.level : '')
      : cappedPlan ? `已达最高等级 · 上限 ${plan.cap}`
        : `Lv. ${plan.from.level} → ${plan.to.level} · 上限 ${plan.cap}${plan.wasteXp ? ' · 浪费 ' + fmt(plan.wasteXp) + ' XP' : ''}${plan.clicks ? ' · ' + fmt(plan.clicks) + ' 次投喂' : ''}`;
    const mode = candyModeNow();
    const modeSegs = live && mon && !capped ? `<span class="pcopt-modes">`
      + `<button class="pcopt-seg${mode === 'waste' ? ' on' : ''}" data-act="mode" data-mode="waste" title="经验一点不浪费，并优先保住稀有糖与高级糖；代价是可能要吃大量小糖，投喂次数多">省浪费</button>`
      + `<button class="pcopt-seg${mode === 'clicks' ? ' on' : ''}" data-act="mode" data-mode="clicks" title="少按按钮：优先吃单颗效率高的糖（含稀有糖），代价是可能浪费少量经验、花掉稀有糖">省点击</button>`
      + `</span>` : '';
    const buttons = plan && !done
      ? `<button class="btn small gold" data-act="apply" ${state.busy || !plan.reachable || !plan.trace.length ? 'disabled' : ''}>应用</button>
         <button class="btn small ghost" data-act="cancel" ${state.busy ? 'disabled' : ''}>取消</button>`
      : plan
        ? `<button class="btn small ghost" data-act="cancel">关闭</button>`
        : `<button class="btn small" data-act="plan" ${!live || !mon || capped || state.busy ? 'disabled' : ''} title="${esc(why)}">优化糖果</button>`;
    const html = `
      <div class="pcopt-candyrow"><span class="pcopt-title"><span>🍬 糖果</span><small>${esc(summary)}</small>${modeSegs}</span>
        <span class="pcopt-row">${buttons}</span></div>
      ${plan && !plan.reachable && !cappedPlan ? `<div class="pcopt-err">缺少 XP：${fmt(plan.missingXp)}</div>` : ''}
      ${chips}${msg}`;
    const sig = JSON.stringify([uid, mon?.id, mon?.level, mon?.xp, state.busy, live, mode,
      plan && [plan.capped, plan.reachable, plan.from.level, plan.to?.level, plan.to?.xp, plan.wasteXp,
        plan.missingXp, plan.clicks, plan.steps.map(s => s.id + s.count).join(',')],
      done && [done.ok, done.text]]);
    mountBlock(host, 'candy', sig, html, el => {
      const planBtn = el.querySelector('[data-act="plan"]');
      if (planBtn) planBtn.onclick = () => {
        planBtn.disabled = true;
        runCandyPlan(uid).catch(e => logError('candy: plan', e));
      };
      el.querySelectorAll('[data-act="mode"]').forEach(seg => {
        seg.onclick = () => setCandyMode(seg.dataset.mode, uid);
      });
      const cancelBtn = el.querySelector('[data-act="cancel"]');
      if (cancelBtn) cancelBtn.onclick = () => { state.candy = null; refreshUi(); };
      const applyBtn = el.querySelector('[data-act="apply"]');
      if (applyBtn) applyBtn.onclick = () => {
        const current = String(state.candy?.uid) === String(uid) ? state.candy.plan : null;
        if (!current) return;
        applyBtn.disabled = true;
        applyCandyPlan(current, uid).catch(e => logError('candy: apply', e));
      };
    }, { before: '.dc-candies' });
  }
  function mountRaidBox(rc) {
    const boss = state.raidBoss;
    const key = 'raid:' + rc.id;
    const saved = state.evtOdds?.key === key ? state.evtOdds.text : '';
    const picks = state.raidTeam?.key === key ? state.raidTeam.team : null;
    const po = state.pickOdds && state.pickOdds.key === key ? state.pickOdds : null;
    const odds = po ? pickOddsLine(key, pickerTeamUids(null),
      ` · 我方 ${po.mine} 只 + 队友 ${po.allies} 只`
      + (po.allies ? '' : '（首领血量按满员大厅算，槽里没队友时这个数明显偏低）')) : '';
    const html = `
      <div class="rp-side"><h4>优化器${state.raidBusy ? '<span class="rt-n">计算中…</span>' : ''}</h4>
        ${picks && picks.length ? pickCards(picks, null, key) : ''}
        <div class="pcopt-mut">${esc(displayName(rc.id))} · ${boss ? boss.maxHp.toLocaleString('en-US') + ' HP' : ''} · ${esc(zhTypes(state.data.species[rc.id]?.types))}</div>
        <div class="pcopt-mut">${esc(saved) || '点击“最快通关”以填满队伍和队友'}</div>
        ${odds}
        ${errLine()}
      </div>`;
    const sig = JSON.stringify([key, state.raidBusy, saved, picks && picks.map(t => t.mon.uid).join(','), [...teamUidsNow(null)].join(','), po && [po.win, po.rounds, po.at, po.allies], state.scores?.key === key ? state.scores.at : null, state.errors]);
    mountBlock(pickerHost(state.data?.cfg?.RAID?.MINE ?? 2), 'raid', sig, html, bindCards, { after: '.rp-side' });
  }
  async function runRaidClear(rc) {
    if (state.raidBusy) return;
    state.raidBusy = true;
    const key = 'raid:' + rc.id;
    state.evtOdds = { key, text: '计算中…' };
    refreshUi();
    log('info', 'raid ui: fastest clear clicked', { boss: displayName(rc.id) });
    try {
      await fastestClear(rc);
    } catch (e) {
      logError('raid: fastest clear', e);
      state.evtOdds = { key, text: '错误：' + e.message };
    }
    state.raidBusy = false;
    refreshUi();
  }
  function mountHeaderButton(key, label, title, run, busy = false, head = pickHead(), anchor = '#evt-opt, [data-pcopt="elite-opt"]') {
    const sum = head?.querySelector('.map-sum');
    if (!sum) return null;
    let btn = sum.querySelector(`[data-pcopt="hdr-${key}"]`);
    if (!btn) {
      btn = document.createElement('button');
      btn.className = 'btn small';
      btn.dataset.pcopt = 'hdr-' + key;
      btn.onclick = e => { e.preventDefault(); run(); };
      const at = sum.querySelector(anchor) || sum.querySelector('#evt-opt, [data-pcopt="elite-opt"]');
      if (at) at.insertAdjacentElement('afterend', btn);
      else sum.insertBefore(btn, sum.querySelector('.evt-x'));
    }
    if (btn.textContent !== label) btn.textContent = label;
    if (btn.title !== title) btn.title = title;
    if (btn.disabled !== !!busy) btn.disabled = !!busy;
    return btn;
  }
  let legendGameSetCache = { key: '', set: new Set() };
  function legendGameSet(ctx) {
    const key = ctx.zone.id + '|' + ctx.tier + '|' + (lastRaw || '');
    if (legendGameSetCache.key === key) return legendGameSetCache.set;
    let set = new Set();
    try {
      const cands = legendCandidates(ctx.zone, ctx.tier);
      set = new Set(pickLegendTeam(cands, ctx.zone, ctx.tier, state.engine, state.data, 6).map(c => c.mon.uid));
    } catch (e) { logError('recommended: game set', e); }
    legendGameSetCache = { key, set };
    return set;
  }
  function markRecommended() {
    const grid = document.querySelector('#evt-pc');
    if (!grid) return;
    const legend = raidContext() ? null : pickerContext();
    const ug = legend ? null : undergroundContext();
    let team = legend ? state.legTeam : (ug ? state.ugTeam : null);
    if (legend && state.legTeamKey !== legend.zone.id + ':' + legend.tier) team = null;
    if (ug && state.ugTeamKey !== ug.theme.key) team = null;
    if (!team || !team.length) { grid.querySelectorAll('.pcopt-rec').forEach(e => e.remove()); return; }
    const uids = new Set(team.map(c => c.mon.uid));
    const gameSet = legend && state.engine ? legendGameSet(legend) : new Set();
    for (const cell of grid.querySelectorAll('.pc-cell[data-uid]')) {
      const uid = cell.dataset.uid;
      const want = uids.has(uid);
      let tag = cell.querySelector('.pcopt-rec');
      if (!want) { if (tag) tag.remove(); continue; }
      const both = legend ? gameSet.has(uid) : cell.classList.contains('eff-up');
      if (!tag) {
        tag = document.createElement('span');
        tag.className = 'pcopt-rec';
        tag.dataset.uid = uid;
        tag.textContent = '▲';
        cell.style.position = 'relative';
        cell.appendChild(tag);
      }
      tag.classList.toggle('both', both);
      tag.title = both ? '我的选择 · 游戏也推荐' : '我的优化器选择';
    }
  }
  function setScores(key, rows) {
    const best = rows.reduce((m, r) => Math.max(m, r.raw), 0);
    const map = new Map();
    for (const r of rows) {
      const score = best > 0 ? Math.max(0, Math.round(100 * r.raw / best)) : 0;
      const prev = map.get(r.uid);
      if (!prev || r.raw > prev.raw) map.set(r.uid, { ...r, score });
    }
    state.scores = { key, map, at: Date.now() };
    state.scoreSort = false;
  }
  function currentPickerKey() {
    const rc = raidContext();
    if (rc) return 'raid:' + rc.id;
    const ctx = pickerContext();
    if (ctx) return 'legend:' + ctx.zone.id + ':' + ctx.tier;
    const ug = undergroundContext();
    return ug ? 'under:' + ug.theme.key : null;
  }
  function markScores() {
    const grid = document.querySelector('#evt-pc');
    const key = currentPickerKey();
    const sc = key && state.scores?.key === key ? state.scores : null;
    if (!grid) { mountScoreSort(null, null); return; }
    for (const cell of grid.querySelectorAll('.pc-cell[data-uid]')) {
      const r = sc?.map.get(cell.dataset.uid);
      let chip = cell.querySelector('.pcopt-score');
      if (!r) { if (chip) chip.remove(); continue; }
      if (!chip) {
        chip = document.createElement('span');
        chip.className = 'pcopt-score';
        cell.style.position = 'relative';
        cell.appendChild(chip);
      }
      const text = String(r.score);
      if (chip.textContent !== text) { chip.textContent = text; chip.style.setProperty('--s', r.score); chip.title = '优化器评分（最佳 = 100）'; }
    }
    mountScoreSort(sc, grid);
  }
  function mountScoreSort(sc, grid) {
    const filters = document.querySelector('#evt-pick .pc-filters');
    let btn = filters ? filters.querySelector('#pcopt-sort') : null;
    if (!sc || !filters) {
      if (btn) btn.remove();
      renderScoreGrid(null, grid);
      if (!sc) state.scoreSort = false;
      return;
    }
    if (!btn) {
      btn = document.createElement('button');
      btn.id = 'pcopt-sort';
      btn.className = 'chip btn small ghost';
      btn.textContent = '评分 ↓';
      btn.title = '按优化器评分排序电脑';
      btn.onclick = e => { e.preventDefault(); state.scoreSort = !state.scoreSort; refreshUi(); };
      const after = filters.querySelector('#evt-shiny');
      if (after) after.insertAdjacentElement('afterend', btn); else filters.appendChild(btn);
    }
    btn.classList.toggle('on', !!state.scoreSort);
    renderScoreGrid(state.scoreSort ? sc : null, grid);
  }
  function showPickHint(text) {
    const pc = document.querySelector('#evt-pc');
    if (!pc) return;
    const el = document.getElementById('pcopt-hint');
    if (!text) { if (el) el.remove(); return; }
    if (!el) {
      const hint = document.createElement('div');
      hint.id = 'pcopt-hint';
      pc.insertAdjacentElement('beforebegin', hint);
    }
    document.getElementById('pcopt-hint').textContent = text;
  }
  function lockedScoreRows(sc, rows, inTeam, ctx = undergroundContext(), save = readSave(), at = Date.now()) {
    if (!ctx?.theme || 'under:' + ctx.theme.key !== sc.key || !save) return [];
    const shown = new Set(rows.map(r => r.id));
    return undergroundLockedRows(save, state.data, ctx.bay, at)
      .filter(x => !shown.has(x.species.id) && !inTeam.has(String(x.mon.uid)))
      .slice(0, 60);
  }
  function renderScoreGrid(sc, grid) {
    let ov = document.getElementById('pcopt-pc');
    if (!sc) {
      if (ov) { ov.remove(); if (grid) grid.style.display = ''; window.dispatchEvent(new Event('resize')); }
      showPickHint(null);
      return;
    }
    const inTeam = new Set($$('#evt-team .slot').map(el => el.dataset.uid).filter(Boolean));
    const perSpecies = new Map();
    for (const r of sc.map.values()) {
      if (inTeam.has(r.uid)) continue;
      const cur = perSpecies.get(r.id);
      if (!cur || r.raw > cur.raw) perSpecies.set(r.id, r);
    }
    const rows = [...perSpecies.values()].sort((a, b) => b.raw - a.raw).slice(0, 150);
    const locked = sc.key.startsWith('under:') ? lockedScoreRows(sc, rows, inTeam) : [];
    const sig = sc.key + '|' + sc.at + '|' + rows.map(r => r.uid).join(',')
      + '|' + locked.map(x => x.mon.uid + '~' + x.lock.tag).join(',');
    if (!ov) {
      ov = document.createElement('div');
      ov.id = 'pcopt-pc';
      ov.className = grid.className;
      ov.onclick = e => {
        const lock = e.target.closest('[data-pcopt-lock]');
        if (lock) { showPickHint(lock.dataset.pcoptLock); return; }
        const cellEl = e.target.closest('[data-pcopt-add]');
        if (cellEl) addMonByUid(cellEl.dataset.pcoptAdd).catch(err => logError('add by uid', err));
      };
      grid.insertAdjacentElement('afterend', ov);
    }
    grid.style.display = 'none';
    if (ov.dataset.sig === sig) return;
    ov.dataset.sig = sig;
    const cells = (rows.length ? rows.map(r => `<div class="pc-cell" data-pcopt-add="${esc(String(r.uid))}" style="position:relative" title="${esc(displayName(r.id))} ${copyLabel(r)}：评分 ${r.score}">${sprOf(r.id, 64)}<span class="lvl">${r.shiny ? '✨' : ''}${r.rank > 0 ? 'R' + r.rank + ' ' : ''}${r.level}</span><span class="pcopt-score" style="--s:${r.score}">${r.score}</span></div>`).join('') : '')
      + locked.map(x => `<div class="pc-cell evt-lock" data-pcopt-lock="${esc(x.lock.why)}" style="position:relative" title="${esc(displayName(x.species.id))} ${copyLabel(x.mon)}：${esc(x.lock.why)}">${sprOf(x.species.id, 64)}<span class="lvl">${x.mon.shiny ? '✨' : ''}${x.mon.rank > 0 ? 'R' + x.mon.rank + ' ' : ''}${x.mon.level ?? ''}</span><span class="pcopt-lock-tag">${esc(x.lock.tag)}</span></div>`).join('');
    ov.innerHTML = cells || '<p class="pg-empty">暂无评分</p>';
  }
  function gameAttackValue(eng, data, att, defMon, key) {
    const mv = data.moves[key];
    const power = eng.movePower(key, att);
    if (!mv || !(power > 0)) return 0;
    const A = eng.statsOf(att), D = eng.statsOf(defMon);
    if (!A || !D) return 0;
    const phys = mv.cat === 'phys';
    const stab = stabOf(data.species[att.id]?.types, mv.type);
    return ((2 * att.level / 5 + 2) * power * (phys ? A.atk : A.spa) / Math.max(1, phys ? D.def : D.spd) / 50 + 2)
      * (eng.moveAcc(key, att) / 100) * stab * eng.typeEff(mv.type, defMon.types);
  }
  function banContext(proj, learnedKeys, zone, tier, eng, data) {
    const boss = legendBoss(zone, tier, [], eng, data);
    if (!boss) return null;
    const order = [];
    for (const [lv, key] of state.learnAll?.learnAll?.[proj.id] || []) {
      if (lv <= proj.level && learnedKeys.has(key) && !order.includes(key)) order.push(key);
    }
    const attacks = order.filter(k => eng.movePower(k) > 0);
    const statuses = order.filter(k => {
      const mv = data.moves[k];
      return mv && !(eng.movePower(k) > 0) && statusOfMv(k) && canStatus(boss.mon, statusOfMv(k))
        && effRaw(mv.type, boss.types) !== 0;
    });
    const atkValue = {};
    for (const k of attacks) atkValue[k] = gameAttackValue(eng, data, proj, boss.mon, k);
    const alive = Math.min(400, eng.maxHp(proj) / Math.max(1, boss.damageTo(proj)));
    return { proj, boss, tier, eng, data, attacks, statuses, atkValue, alive };
  }
  function banEval(ctx, banned) {
    const { eng, data, proj, boss, tier } = ctx, cfg = data.cfg;
    let atkKey = null, best = -1;
    for (const k of ctx.attacks) if (!banned.has(k) && ctx.atkValue[k] > best) { best = ctx.atkValue[k]; atkKey = k; }
    let smKey = null;
    for (const k of ctx.statuses) if (!banned.has(k)) smKey = k;
    const u = smKey ? (cfg.STATUS_MOVE_CHANCE ?? .3) : 0;
    let dmg = 0, acc = 0;
    if (atkKey) {
      const m = data.moves[atkKey];
      acc = eng.moveAcc(atkKey) / 100;
      dmg = eng.damage(proj, boss.mon, { key: atkKey, type: m.type, cat: m.cat, power: eng.movePower(atkKey), acc: acc * 100 },
        eng.typeEff(m.type, boss.types)) * acc;
    }
    let dot = 0, para = 0;
    if (cfg.BOSS_STATUS && (canStatus(boss.mon, 'poison') || canStatus(boss.mon, 'burn'))) {
      const land = { poison: 0, burn: 0, paralysis: 0 };
      if (smKey) {
        const st = statusOfMv(smKey);
        if (st in land) land[st] += u * Math.min(data.moves[smKey].acc || 70, statusCap(smKey)) / 100;
      }
      const sec = atkKey && data.statusMoves?.[atkKey];
      if (sec && sec[0] in land && canStatus(boss.mon, sec[0])) land[sec[0]] += (1 - u) * acc * Math.min(sec[1], statusCap(atkKey)) / 100;
      for (const k of Object.keys(land)) land[k] = Math.min(1, land[k] * bossResist(tier));
      const expect = (p, turns) => p > 0 ? turns * p / (turns * p + 1) : 0;
      const tick = boss.hp / bossHurt(cfg, tier);
      dot = tick * expect(land.poison + land.burn, cfg.BOSS_STATUS.DOT_TURNS ?? 4);
      para = tick * expect(land.paralysis, cfg.STATUS_FX?.PARA_TURNS ?? 3);
    }
    const value = ctx.alive * (dmg * (1 - u) + dot - (dot > 0 ? (cfg.STATUS_PARA_COST ?? 1) * para : 0));
    return { value, atkKey, smKey };
  }
  function optimizeBans(ctx, current) {
    const { attacks, statuses, atkValue } = ctx;
    let best = null;
    for (const m of attacks) {
      const banA = attacks.filter(k => k !== m && (atkValue[k] > atkValue[m]
        || (atkValue[k] === atkValue[m] && attacks.indexOf(k) < attacks.indexOf(m))));
      for (const sm of [null, ...statuses]) {
        const banS = sm == null ? statuses.slice() : statuses.filter(k => statuses.indexOf(k) > statuses.indexOf(sm));
        const banned = new Set([...banA, ...banS]);
        const r = banEval(ctx, banned);
        if (r.atkKey !== m || (r.smKey || null) !== sm) continue;
        if (!best || r.value > best.value * (1 + 1e-9) || (Math.abs(r.value - best.value) <= best.value * 1e-9 && banned.size < best.banned.size)) {
          best = { ...r, banned };
        }
      }
    }
    return best && { ...best, before: banEval(ctx, current) };
  }
  const drawerRows = aside => [...aside.querySelectorAll('.mvd-row.done')].map(el => ({ key: el.dataset.k, banned: el.classList.contains('ban') }));
  async function setDrawerBans(aside, wanted) {
    for (const phase of ['unban', 'ban']) {
      for (const { key } of drawerRows(aside)) {
        const row = [...aside.querySelectorAll('.mvd-row.done')].find(el => el.dataset.k === key);
        if (!row) continue;
        const isBanned = row.classList.contains('ban'), want = wanted.has(key);
        if (isBanned === want || (phase === 'unban') !== isBanned) continue;
        row.querySelector('.mvd-mv')?.click();
        await sleep(90);
      }
    }
    return drawerRows(aside).filter(r => r.banned).map(r => r.key);
  }
  const mvName = key => displayMove(key);
  async function runBanOptimizer(aside, zoneId) {
    const mvd = state.mvd || (state.mvd = {});
    mvd.busy = true; mvd.msg = '计算中…'; refreshUi();
    try {
      await ensureData();
      const data = state.data, eng = state.engine;
      const save = readSave();
      const mon = save && monByUid(save, state.lastMonUid);
      const zone = state.legends?.zones?.find(z => String(z.id) === String(zoneId));
      if (!mon || !zone || !data.species[mon.id]) throw new Error('请从队伍或电脑的宝可梦打开招式列表，并选择一只神兽');
      const rows = drawerRows(aside);
      const learned = new Set(rows.map(r => r.key).filter(k => data.moves[k]));
      const level = Math.min(mon.level, data.cfg.MAX_LEVEL);
      const proj = { id: mon.id, shiny: mon.shiny, types: data.species[mon.id].types, level,
        ...(mon.rank > 0 ? { rank: mon.rank } : {}), ...(mon.taste ? { taste: mon.taste } : {}),
        ...(typeof mon.statMult === 'number' && mon.statMult !== 1 ? { statMult: mon.statMult } : {}),
        ...(mon.hpMult ? { hpMult: mon.hpMult } : {}) };
      const tier = data.cfg.ELITE ? 5 : 0;
      const ctx = banContext(proj, learned, zone, tier, eng, data);
      if (!ctx || !ctx.attacks.length) throw new Error('没有可优化的攻击招式');
      const current = new Set(rows.filter(r => r.banned).map(r => r.key));
      const best = optimizeBans(ctx, current);
      if (!best) throw new Error('未找到有效的禁用组合');
      mvd.prev = { uid: mon.uid, ban: [...current] };
      const now = await setDrawerBans(aside, best.banned);
      const gain = best.before.value > 0 ? Math.round((best.value / best.before.value - 1) * 100) : null;
      mvd.msg = `${displayName(zone.id)}：${mvName(best.atkKey)}${best.smKey ? ' + ' + mvName(best.smKey) : ''}`
        + ` · 已禁用 ${now.length} 个${gain != null ? ' · ' + (gain >= 0 ? '+' : '') + gain + '% 收益' : ''}`;
      log('info', 'bans: optimised', { mon: displayName(mon.id), boss: displayName(zone.id), attack: best.atkKey, status: best.smKey, banned: now, gain });
    } catch (e) {
      logError('bans: optimise', e);
      mvd.msg = '错误：' + e.message;
    }
    mvd.busy = false;
    refreshUi();
  }
  async function restoreBans(aside) {
    const mvd = state.mvd;
    if (!mvd?.prev) return;
    mvd.busy = true; refreshUi();
    await setDrawerBans(aside, new Set(mvd.prev.ban));
    mvd.msg = '已恢复之前的禁用'; mvd.prev = null; mvd.busy = false;
    refreshUi();
  }
  function mountMoveBans() {
    const aside = document.querySelector('.mvd-root aside.mvd.own');
    if (!aside || !state.data || !state.engine || !state.legends?.zones?.length) return;
    const mvd = state.mvd || (state.mvd = {});
    const save = readSave();
    const mon = save && state.lastMonUid != null ? monByUid(save, state.lastMonUid) : null;
    const known = new Set((state.learnAll?.learnAll?.[mon?.id] || []).map(([, k]) => k));
    const rows = drawerRows(aside);
    const ok = !!mon && rows.length > 0 && rows.every(r => known.has(r.key));
    const zones = state.legends.zones.filter(z => state.data.species[z.id]);
    if (!mvd.zone || !zones.some(z => String(z.id) === String(mvd.zone))) mvd.zone = String(store.get('mvdZone', null) ?? state.legBoss ?? zones[0]?.id);
    if (!zones.some(z => String(z.id) === String(mvd.zone))) mvd.zone = String(zones[0].id);
    const options = zones.map(z => `<option value="${z.id}"${String(z.id) === String(mvd.zone) ? ' selected' : ''}>${esc(displayName(z.id))}</option>`).join('');
    const uidKey = mon ? String(mon.uid) : '';
    const presets = uidKey ? (state.tbBanPresets?.[uidKey] || {}) : {};
    const presetNames = Object.keys(presets);
    const presetOpts = presetNames.map(n => `<option value="${esc(n)}">${esc(n)} (${presets[n].length}禁)</option>`).join('');
    const savePresets = () => { try { localStorage.setItem('pcopt-ban-presets', JSON.stringify(state.tbBanPresets)); } catch {} };
    const html = `
      <div class="pcopt-row" style="flex-wrap:wrap;gap:6px">
        <span class="pcopt-mut">⚔ 禁用招式对抗</span>
        <select data-act="zone" ${mvd.busy ? 'disabled' : ''}>${options}</select>
        <button class="btn small" data-act="ban" ${!ok || mvd.busy ? 'disabled' : ''} title="${ok ? '禁用部分招式，让游戏的自动选择对抗该神兽（精英）时最优' : '请从队伍或电脑的宝可梦打开此列表'}">优化禁用</button>
        ${mvd.prev && mvd.prev.uid === mon?.uid ? `<button class="btn small ghost" data-act="undo" ${mvd.busy ? 'disabled' : ''}>撤销</button>` : ''}
      </div>
      ${ok ? `<div class="pcopt-row" style="flex-wrap:wrap;gap:6px;margin-top:4px;font-size:12px">
        <span class="pcopt-mut">💾 预设</span>
        <button class="btn small ghost" data-act="psave" ${mvd.busy ? 'disabled' : ''} title="把当前这只宝可梦的禁招勾选状态存为命名方案">存当前</button>
        ${presetNames.length ? `<select data-act="psel" ${mvd.busy ? 'disabled' : ''} style="max-width:130px">${presetOpts}</select>
        <button class="btn small ghost" data-act="papply" ${mvd.busy ? 'disabled' : ''}>一键套用</button>
        <button class="btn small ghost" data-act="pdel" ${mvd.busy ? 'disabled' : ''} title="删除选中预设">删</button>` : '<span class="pcopt-mut">暂无预设（可存「通用」「打急冻鸟」等）</span>'}
      </div>` : ''}
      ${mvd.msg ? `<div class="${/^错误/.test(mvd.msg) ? 'pcopt-err' : 'pcopt-mut'}">${esc(mvd.msg)}</div>` : ''}`;
    const sig = JSON.stringify([mvd.zone, ok, mvd.busy, mvd.msg, !!mvd.prev, zones.length, mon?.uid, presetNames.join('|')]);
    mountBlock(aside, 'mvd', sig, html, el => {
      el.querySelector('[data-act="zone"]').onchange = e => { mvd.zone = e.target.value; store.set('mvdZone', mvd.zone); mvd.msg = ''; refreshUi(); };
      el.querySelector('[data-act="ban"]').onclick = () => runBanOptimizer(aside, mvd.zone);
      const undo = el.querySelector('[data-act="undo"]');
      if (undo) undo.onclick = () => restoreBans(aside);
      const pSave = el.querySelector('[data-act="psave"]');
      if (pSave) pSave.onclick = () => {
        const curBanned = drawerRows(aside).filter(r => r.banned).map(r => r.key);
        const defName = displayName(+mvd.zone) || ('方案' + (presetNames.length + 1));
        const name = (window.prompt('输入该禁招预设名称（如 通用 / 急冻鸟 / 关都精英）：', defName) || '').trim();
        if (!name) return;
        (state.tbBanPresets[uidKey] ||= {})[name] = curBanned;
        savePresets();
        mvd.msg = '已保存禁招预设「' + name + '」（' + curBanned.length + ' 招禁用）';
        refreshUi();
      };
      const pApply = el.querySelector('[data-act="papply"]');
      if (pApply) pApply.onclick = async () => {
        const name = el.querySelector('[data-act="psel"]')?.value;
        const list = presets[name];
        if (!Array.isArray(list)) return;
        mvd.busy = true; refreshUi();
        try {
          mvd.prev = { uid: mon.uid, ban: drawerRows(aside).filter(r => r.banned).map(r => r.key) };
          await setDrawerBans(aside, new Set(list));
          mvd.msg = '已一键套用禁招预设「' + name + '」（' + list.length + ' 禁）';
        } catch (e) { mvd.msg = '错误：' + (e?.message || e); }
        mvd.busy = false; refreshUi();
      };
      const pDel = el.querySelector('[data-act="pdel"]');
      if (pDel) pDel.onclick = () => {
        const name = el.querySelector('[data-act="psel"]')?.value;
        if (!name || !state.tbBanPresets[uidKey]) return;
        delete state.tbBanPresets[uidKey][name];
        savePresets();
        mvd.msg = '已删除禁招预设「' + name + '」';
        refreshUi();
      };
    }, { before: '.mvd-road' });
  }
  function pickerTeamUids(eventKey) {
    const dom = $$('#evt-team .slot').map(el => el.dataset.uid).filter(Boolean);
    if (dom.length) return dom;
    return (readSave()?.eventTeams?.[eventKey] || []).map(String);
  }
  async function applyTeamToTemplate(slot, uids) {
    if (state.busy || !uids.length) return;
    state.busy = true; state.errors = []; state.tplMsg = '计算中…'; refreshUi();
    const prev = document.querySelector('[id^="screen-"].active')?.id?.replace('screen-', '') || null;
    try {
      if (!await gotoTeamScreen()) throw new Error('无法进入队伍界面');
      state.selfClick = true;
      try { document.querySelector(`#team-sets button[data-set="${slot}"]`)?.click(); }
      finally { state.selfClick = false; }
      await sleep(500);
      const res = await applyTeam(uids.map(uid => ({ mon: { uid } })));
      if (!res.ok) throw new Error(res.error || '应用失败');
      const left = (readSave()?.teamSets?.list?.[slot] || []).filter(Boolean);
      state.tplMsg = `模板 ${slot + 1}：${left.length} 只宝可梦` + (left.length === uids.length ? '' : `（需要 ${uids.length} 只）`);
      log('info', 'template: applied', { slot, wanted: uids.length, now: left.length });
    } catch (e) {
      logError('template: apply', e);
      state.tplMsg = '错误：' + e.message;
    }
    if (prev && prev !== 'team') document.querySelector(`.side-nav [data-screen="${prev}"], #side [data-screen="${prev}"]`)?.click();
    state.busy = false;
    refreshUi();
  }
  function cleanupLegacy() {
    document.getElementById('pcopt-panel')?.remove();
    document.getElementById('pcopt-team-ui')?.remove();
    const oldRow = document.getElementById('pcopt-evt');
    if (oldRow && !oldRow.closest('[data-pcopt]')) oldRow.remove();
    document.querySelectorAll('#evt-pick-head .pcopt-row:not(.pcopt-block):not([data-pcopt])').forEach(el => {
      if (!el.closest('[data-pcopt]')) el.remove();
    });
  }
  function reorderLegendChapters(list = document.querySelector('#screen-map .mp-list')) {
    if (!list) return;
    const zones = [...list.querySelectorAll(':scope > [data-ch^="Z"], :scope > .mp-row.lz-lock')];
    let bar = list.querySelector(':scope > .pcopt-qnav');
    if (!zones.length) { bar?.remove(); return; }
    const heading = [...list.querySelectorAll(':scope > h4')].find(h => /l[ée]gend|神兽|传说/i.test(h.textContent))
      || Object.assign(document.createElement('h4'), { textContent: '神兽' });
    if (!bar) bar = quickNavBar(list);
    bar.querySelector('[data-qnav="league"]').disabled = !list.querySelector(':scope > .mp-row[data-ch="L"]');
    if (list.firstElementChild === bar && bar.nextElementSibling === heading
      && zones.every((z, i) => list.children[i + 2] === z)) return;
    list.insertBefore(bar, list.firstElementChild);
    bar.after(heading);
    let after = heading;
    for (const z of zones) { after.after(z); after = z; }
  }
  const DITTO_ID = 132;
  function layingLeft(pen, now = Date.now()) {
    if (!pen || !Array.isArray(pen.mons) || !pen.mons.some(m => m?.mon?.id === DITTO_ID)
      || !pen.mons.some(m => m?.mon && m.mon.id !== DITTO_ID)) return null;   // eggGoal outlives the last partner
    const goal = +pen.eggGoal;
    if (!(goal > 0)) return null;
    const since = Math.max(0, now - (+pen.tick || now));
    return Math.max(0, goal - (+pen.egg || 0) - since);
  }
  function daycareEggRow(tile) {
    return [...(tile ? tile.querySelectorAll('.pen-row') : [])]
      .find(r => !r.matches('.myrte, .off, .warn, .pen-xp') && !r.querySelector('.xp-tag:not(.pcopt-lay)')) || null;
  }
  let layRow = null, layText = '';
  function mountDaycare() {
    const scr = document.querySelector('#screen-pension');
    if (!scr) { layRow = null; return; }
    const pen = readSave()?.pension;
    const dit = pen?.mons?.find(m => m?.mon?.id === DITTO_ID);
    const tile = dit ? scr.querySelector(`.pen-res[data-uid="${String(dit.mon.uid).replace(/"/g, '\\"')}"]`) : null;
    const row = daycareEggRow(tile);
    const n = row ? row.querySelector('.n') : null;
    scr.querySelectorAll('.pcopt-lay').forEach(el => { if (el.parentElement !== row) el.remove(); });
    layRow = null;
    if (!n) return;
    const cap = /^\s*(\d+)\s*\/\s*(\d+)/.exec(scr.querySelector('#pen-egg-n')?.textContent || '');
    const left = cap && +cap[1] >= +cap[2] ? null : layingLeft(pen);
    let el = row.querySelector('.pcopt-lay');
    if (left == null) { el?.remove(); return; }
    const text = left <= 0 ? '即将' : dhm(left);
    if (!el) {
      el = document.createElement('b');
      el.className = 'xp-tag pcopt-lay';
      el.style.color = 'var(--yellow)';   // the egg gauge is yellow; the family tag is green
      row.insertBefore(el, n);
    }
    if (el.textContent !== text) el.textContent = text;
    layRow = row; layText = text;
  }
  function reassertLayTag() {
    const n = layRow?.isConnected ? layRow.querySelector('.n') : null;
    if (!n) { layRow = null; return; }             // row gone (or rewritten out of shape): the next pass re-finds it
    if (layRow.querySelector('.pcopt-lay')) return;  // intact: touch nothing, so this cannot feed the observer
    const el = document.createElement('b');
    el.className = 'xp-tag pcopt-lay';
    el.style.color = 'var(--yellow)';
    el.textContent = layText;
    layRow.insertBefore(el, n);
  }
  const BUFF_BERRY = { 'lansat-berry': 'money', 'pinap-berry': 'xp' };
  const berryFamily = k => state.data?.cfg?.BUFF_BERRIES?.[k]?.family ?? BUFF_BERRY[k] ?? null;
  const berryStack = () => state.data?.cfg?.BUFF_STACK ?? 8;
  const berryMinMs = () => (state.data?.cfg?.BUFF_MIN ?? 60) * 60000;
  function berryPlan(save, picks, now = Date.now()) {
    const minMs = berryMinMs(), stack = berryStack();
    const keys = [...new Set((picks || []).flatMap(p => p.berries || []))];
    return keys.map(k => [k, berryFamily(k)]).filter(([, family]) => family).map(([k, family]) => {
      const buff = save?.buffs?.[family];
      const left = buff && buff.key === k ? Math.max(0, buff.until - now) : 0;
      const stock = +save?.items?.[k] || 0;
      const room = left > (stack - 1) * minMs ? 0 : Math.floor(((stack - 1) * minMs - left) / minMs) + 1;
      return { key: k, family, name: zhBerry(k), gain: berryGain(state.data, k), left, stock, eat: Math.min(room, stock), active: left > 0 };
    }).filter(r => !r.active);
  }
  async function topUpBerry(key) {
    if (state.berryBusy) return;
    state.berryBusy = true; refreshUi();
    try {
      const n = (berryPlan(readSave(), FARM_SECTIONS.flatMap(s => s.picks).filter(p => p.berries?.includes(key)))
        .find(r => r.key === key) || {}).eat || 0;
      log('info', 'berry: top up', { key, n });
      for (let i = 0; i < n; i++) {
        const cell = document.querySelector(`#bag-panel .bag-cell[data-k="${key}"]`);
        if (!cell) { log('warn', 'berry: no Consumables cell', { key }); break; }
        cell.click();
        await sleep(200);
      }
    } finally { state.berryBusy = false; refreshUi(); }
  }
  function mountBerryWarn(adv, save, picks) {
    let el = adv?.querySelector('[data-pcopt="berry-warn"]');
    const rows = adv && picks.length ? berryPlan(save, picks) : [];
    if (!rows.length) { el?.remove(); return; }
    if (!el) {
      el = document.createElement('div');
      el.dataset.pcopt = 'berry-warn';
      el.className = 'pcopt-warn';
      el.addEventListener('click', e => {
        const b = e.target.closest('[data-berry-max]');
        if (b && !b.disabled) topUpBerry(b.dataset.berryMax).catch(err => logError('berry: top up', err));
      });
      const tpl = adv.querySelector('[data-pcopt="templates"]');
      if (tpl) tpl.insertAdjacentElement('afterend', el); else adv.insertBefore(el, adv.querySelector('#arena'));
    }
    const html = rows.map(r => `<div class="pcopt-warn-row"><span>⚠ <b>${esc(r.name)}</b> 增益未生效${r.gain ? '（' + esc(r.gain) + '）' : ''}${r.stock ? '' : ' · 背包中没有'}</span>`
      + `<button type="button" class="btn small" data-berry-max="${esc(r.key)}"${r.eat && !state.berryBusy ? '' : ' disabled'}>补满（${berryStack()}小时）${r.eat ? ' · ' + r.eat + ' 颗' : ''}</button></div>`).join('');
    if (el.dataset.sig !== html) { el.dataset.sig = html; el.innerHTML = html; }
  }
  function xpTotal(data, save, mon) {
    let t = mon.xp || 0;
    for (let l = 1; l < mon.level; l++) t += candyNeedFor(data, save, { ...mon, level: l });
    return t;
  }
  function xpToCap(data, save, mon, cap) {
    let t = -(mon.xp || 0);
    for (let l = mon.level; l < cap; l++) t += candyNeedFor(data, save, { ...mon, level: l });
    return Math.max(0, t);
  }
  function xpRate(samples, minSpanMs = 120000) {
    if (!samples || samples.length < 2) return null;
    const a = samples[0], b = samples[samples.length - 1];
    if (b.t - a.t < minSpanMs || b.total <= a.total) return null;
    return (b.total - a.total) / (b.t - a.t);
  }
  function dhm(ms) {
    const m = Math.max(0, Math.ceil(ms / 60000)), d = Math.floor(m / 1440), h = Math.floor(m % 1440 / 60);
    return d ? `${d}天${h}时${m % 60}分` : h ? `${h}时${m % 60}分` : `${m}分钟`;
  }
  function mountLevelEta(panel, save, picks) {
    let el = panel?.querySelector('[data-pcopt="level-eta"]');
    const data = state.data;
    if (!panel || !data || !save || !picks.length) { el?.remove(); return; }
    const now = Date.now();
    const mons = (save.team || []).map(u => monByUid(save, u)).filter(Boolean);
    const seen = (state.xpSamples ||= new Map());
    for (const m of mons) {
      const list = seen.get(m.uid) || [];
      const last = list[list.length - 1];
      if (!last || now - last.t >= 20000) list.push({ t: now, total: xpTotal(data, save, m) });
      while (list.length > 1 && now - list[0].t > 900000) list.shift();
      seen.set(m.uid, list);
    }
    const chips = mons.map(m => {
      const cap = monEffectiveCap(data, save, m);
      const name = displayName(m.id);
      const rate = xpRate(seen.get(m.uid));
      const text = m.level >= cap ? '满级' : rate ? dhm(xpToCap(data, save, m, cap) / rate) : '…';
      const title = `${name} · Lv ${m.level} → ${cap}` + (rate ? ` · ${Math.round(rate * 3600000).toLocaleString('en-US')} XP/小时` : ' · 正在测算经验速率');
      return `<div class="zone-cell" data-id="${m.id}" title="${esc(title)}">${sprOf(m.id, 72)}<span class="zone-pct">${esc(text)}</span></div>`;
    }).join('');
    const html = `<div class="zone-box"><div class="zone-head"><b>距满级时间</b><span class="muted">${esc(picks.map(p => p.label).join(', '))} 刷取</span></div>`
      + (chips ? `<div class="zone-grid">${chips}</div>` : '<p class="muted zone-empty">场上没有队伍</p>') + '</div>';
    if (!el) {
      el = document.createElement('div');
      el.dataset.pcopt = 'level-eta';
    }
    if (panel.firstElementChild !== el) panel.prepend(el);   // on top of Consumables
    if (el.dataset.sig !== html) { el.dataset.sig = html; el.innerHTML = html; }
  }
  function mountFarmArena() {
    const screen = document.querySelector('#screen-adventure');
    if (!screen) return;
    const save = readSave();
    const picks = state.data && save ? activeFarmPicks(save) : [];
    mountBerryWarn(screen.querySelector('.adv-main'), save, picks);
    mountLevelEta(screen.querySelector('.zone-panel'), save, picks);
  }
  function mountScrollTop() {
    let b = document.querySelector('[data-pcopt="scroll-top"]');
    if (!b) {
      ensureStyle();
      b = document.createElement('button');
      b.type = 'button';
      b.dataset.pcopt = 'scroll-top';
      b.className = 'pcopt-top';
      b.title = '回到顶部';
      b.setAttribute('aria-label', '回到顶部');
      b.textContent = '^';
      b.onclick = () => window.scrollTo({ top: 0, behavior: 'smooth' });
      document.body.appendChild(b);
    }
    const show = !!document.querySelector('#screen-map.active') && window.scrollY > 300;
    if (b.classList.contains('show') !== show) b.classList.toggle('show', show);
  }
  function quickNavBar(list) {
    const bar = document.createElement('div');
    bar.className = 'pcopt-qnav';
    bar.innerHTML = '<button type="button" class="btn small ghost" data-qnav="gyms">🏅 道馆</button>'
      + '<button type="button" class="btn small ghost" data-qnav="league">🏆 联盟</button>';
    bar.addEventListener('click', e => {
      const b = e.target.closest('[data-qnav]');
      if (!b || b.disabled) return;
      const el = b.dataset.qnav === 'league'
        ? (r => r?.previousElementSibling?.matches('h4') ? r.previousElementSibling : r)(list.querySelector(':scope > .mp-row[data-ch="L"]'))
        : list.querySelector(':scope > h4.pg-h');
      el?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
    return bar;
  }
  const UI_REFRESH_MIN_MS = 200;
  let lastRefreshAt = 0;
  const uiDue = (lastAt, now) => now - lastAt >= UI_REFRESH_MIN_MS;
  function refreshUi() {
    lastRefreshAt = Date.now();
    try {
      retryLoads(false);   // a boot fetch that lost the first-load race is asked for again from here
      withUiPinnedSave(() => {
        cleanupLegacy();
        reorderLegendChapters();
        mountTemplates();
        mountDaycare();
        mountFarmArena();
        mountScrollTop();
        mountDailyBar();
        mountDashboard();
        mountToolbox();
        mountPokeTimer();
        mountChapter();
        mountFreeAll();
        mountCandyOptimizer();
        mountMoveBans();
        if (!document.querySelector('.dexcard-modal') && !state.busy) {
          state.candyGate = null;
          state.candy = null;
          state.candyClick = null;
        }
        if (pickHead()) injectPickerUi().catch(e => logError('picker ui: inject', e));
        else { state.raidBoss = null; markRecommended(); markScores(); }
      });
    } catch (e) { logError('ui: refresh', e); }
  }
  const dataLooksValid = d => !!d && d.species && Object.keys(d.species).length > 100
    && d.moves && Object.keys(d.moves).length > 50
    && Array.isArray(d.chapters) && d.chapters.length > 10;
  async function ensureData(force = false) {
    if (state.engine) return;
    if (state.loading) return state.loading;      // one fetch, however many callers
    const preUrl = bundleUrl();
    if (!force && preUrl && state.loadFailUrl === preUrl && Date.now() - (state.loadFailAt || 0) < 60000) return;
    state.loading = (async () => {
      let url = bundleUrl();
      if (!url) {
        log('info', 'data: waiting for the game bundle…');
        for (let waited = 0; !url && waited < 30000; waited += 250) { await sleep(250); url = bundleUrl(); }
      }
      if (!url) { state.errors = ['游戏 bundle 尚未加载']; log('warn', 'data: the game bundle is not on the page yet'); return; }
      const cacheKey = 'bundle:v42';
      const cached = store.get(cacheKey, null);
      let data = null;
      if (cached && cached.url === url) {
        if (dataLooksValid(cached.data)) { data = cached.data; log('info', 'data: cache hit', url.split('/').pop()); }
        else log('warn', 'data: the cached tables are invalid, parsing the bundle again');
      }
      if (!data) {
        state.busy = true; refreshUi();
        try {
          data = await parseBundle(url);
          state.loadFailUrl = ''; state.loadFailAt = 0;
          store.set(cacheKey, { url, data });
          log('info', 'data: tables cached', url.split('/').pop());
        } catch (e) {
          state.loadFailUrl = url; state.loadFailAt = Date.now();
          log(loadTry.data.tries < LOAD_TRY_MAX ? 'warn' : 'error', 'data: bundle parse failed',
            (e && e.message) || String(e));
          state.errors = ['bundle解析失败：' + e.message];
          return;
        } finally {
          state.busy = false;
        }
      }
      state.data = data;
      try {
        state.learnAll = buildLearnAll(data);
      } catch (e) {
        logError('data: learnsets', e);
        state.learnAll = null;
        state.errors = state.errors.concat(['学习表错误：' + e.message]);
      }
      state.errors = state.errors.filter(e => !e.startsWith('bundle') && e !== '游戏 bundle 尚未加载');
      if (data.legends) state.legends = data.legends;
      else if (!state.legends) state.errors = state.errors.concat(['未在 bundle 中找到神兽区域']);
      if (!state.chart && data.chart) {
        state.chart = data.chart;
        state.chartSource = 'game';
        log('info', 'data: type chart loaded from game bundle');
      }
      state.engine = makeEngine(data, state.chart, state.learnAll);
      log('info', 'data: engine ready', {
        species: Object.keys(data.species).length, legends: data.legends?.zones?.length ?? 0,
        chart: state.chartSource,
      });
      refreshChapter();
    })();
    try { await state.loading; } finally { state.loading = null; }
  }
  function refreshChapter() {
    const save = readSave();
    if (!save || !save.adv || !state.data) return;
    const info = chapterInfo(state.data, save.adv.chapter, save);
    if (!info) return;
    state.events = info;
    const league = leagueChapters(state.data, info.index);
    state.league = league.length > 0;
    state.leagueInfo = leagueInfoOf(state.data, league);
    const roamNode = (save.adv.nodes || []).find(n => n.type === 'wild' && roamerFree(save, n.roamer));
    state.roamer = roamNode?.roamer != null ? roamerBoss(roamNode.roamer, save, state.data) : null;
    const away = awayUids(save);
    state.eligible = save.mons.filter(m => !away.has(m.uid) && state.data.species[m.id] && canJoinTeam(save, m)).length;
  }
  async function searchChapterTeam(save, info, cap, budgetMs, planOverride = null) {
    const plan = planOverride || chapterPlan(state.data, save);
    if (!plan.some(p => p.kind === 'battle')) return { error: '本章没有战斗' };
    const eliteTier = save.adv?.league ? (+save.adv.league.tier || 1) : 0;
    let cands = projectCandidates(state.engine, state.data, save, cap, { branches: false, ...(eliteTier ? { eliteTier } : {}) });
    if (!cands.length) return { error: '电脑中未找到候选宝可梦' };
    if (state.fixOnlyHighLv) {
      const minLv = Math.min(cap, state.fixMinLv || 90);
      const high = cands.filter(c => (c.mon.level || 0) >= minLv);
      if (high.length >= 6) cands = high;
    }
    const foes = chapterEnemies(state.data, info, save.adv.nodes, save);
    const scored = scoreCandidates(state.engine, state.data, foes, cands, cap, state.league);
    const preset = state.preset;
    rankCandidates(scored, preset);
    const pool = scored.slice(0, state.fixStrictRules ? 44 : 30);
    const byUid = new Map(pool.map(c => [c.mon.uid, c]));
    let lastYield = Date.now();
    const yieldIfNeeded = async () => {
      const now = Date.now();
      if (now - lastYield >= 14) { await sleep(0); lastYield = Date.now(); }
    };
    const evalCache = new Map();
    const key = team => team.map(c => c.mon.uid).sort().join('|');
    const score = res => (res.rate * 1e6) + res.avgCleared * 10 - (res.avgBattles || 0) * 0.05;
    let evaluated = 0;
    const evalTeam = async (team, runs) => {
      const k = key(team);
      const hit = evalCache.get(k);
      if (hit && hit.runs >= runs) return hit;
      const res = simulateChapter(team, plan, cap, runs);
      evaluated++;
      evalCache.set(k, res);
      await yieldIfNeeded();
      return res;
    };
    const started = Date.now();
    const deadline = started + budgetMs;
    const inEliteLeague = !!save.adv?.league;
    const maxLegends = inEliteLeague ? (state.data.cfg?.ELITE?.LEGENDS ?? 1) : Infinity;
    const legOpts = { species: inEliteLeague, maxLegends, maxMegas: 1 };
    log('debug', 'search v2: start', { budgetMs, cands: pool.length, inEliteLeague, maxLegends, maxMegas: 1, onlyHighLv: state.fixOnlyHighLv, planBattles: plan.filter(p => p.kind === 'battle').length });
    const distinct = team => isTeamLegal(team, state.data, legOpts);
    const fillFrom = (anchor, orderedPool) => {
      const out = anchor.slice();
      for (const c of orderedPool) {
        if (out.length >= 6) break;
        if (out.some(x => x.mon.uid === c.mon.uid)) continue;
        const next = out.concat([c]);
        if (distinct(next)) out.push(c);
      }
      return out;
    };
    // 多锚点初始种子（综合 + 纯输出 + 纯生存 + 前 2 Mega 锚点）
    const seeds = [];
    const seenSeeds = new Set();
    const pushSeed = t => { if (t.length && distinct(t) && !seenSeeds.has(key(t))) { seenSeeds.add(key(t)); seeds.push(t); } };
    pushSeed(fillFrom([], pool));
    pushSeed(fillFrom([], pool.slice().sort((a, b) => b.avgDmg - a.avgDmg)));
    pushSeed(fillFrom([], pool.slice().sort((a, b) => b.avgRounds - a.avgRounds)));
    for (const mg of pool.filter(c => isMegaSp(c.species, state.data)).slice(0, 2)) pushSeed(fillFrom([mg], pool));

    let best = seeds[0] || [];
    let bestRes = await evalTeam(best.map(c => byUid.get(c.mon.uid) || c), 20);
    const topSet = new Map([[key(best), { team: best.slice(), res: bestRes }]]);
    for (let si = 1; si < seeds.length && Date.now() < deadline; si++) {
      const r = await evalTeam(seeds[si], 20);
      topSet.set(key(seeds[si]), { team: seeds[si].slice(), res: r });
      if (score(r) > score(bestRes) + 1e-9) { best = seeds[si]; bestRes = r; }
    }
    const climbEnd = started + Math.floor(budgetMs * 0.72);
    let pass = 0;
    while (Date.now() < climbEnd && pass < 3) {
      pass++;
      let improved = false;
      for (let slot = 0; slot < best.length && Date.now() < climbEnd; slot++) {
        for (const cand of pool) {
          if (Date.now() >= climbEnd) break;
          if (best.some(x => x.mon.uid === cand.mon.uid)) continue;
          const trial = best.slice();
          trial[slot] = cand;
          const k = key(trial);
          if (evalCache.has(k) || !distinct(trial)) continue;
          const res = await evalTeam(trial, 16);
          if (res.rate >= bestRes.rate - 0.05 && score(res) >= score(bestRes) * 0.96) {
            const rMid = await evalTeam(trial, 36);
            topSet.set(k, { team: trial.slice(), res: rMid });
            if (score(rMid) > score(bestRes) + 1e-9) {
              best = trial; bestRes = rMid; improved = true;
            }
          }
          state.progress = { pct: Math.min(.84, (Date.now() - started) / budgetMs), label: `2.0 引擎已评估 ${evaluated} 支队伍…` };
          updateProgress();
        }
      }
      if (!improved) break;
    }
    const finalRounds = Math.max(48, Math.min(100, Math.floor((budgetMs / 2) / 35)));
    const finalists = [...topSet.values()].sort((a, b) => score(b.res) - score(a.res)).slice(0, 5).map(x => x.team);
    let winner = best, winnerRes = await evalTeam(best, finalRounds);
    for (let fi = 0; fi < finalists.length; fi++) {
      const t = finalists[fi];
      if (Date.now() > deadline + budgetMs / 4) break;
      if (key(t) === key(winner)) continue;
      const res = await evalTeam(t, finalRounds);
      if (score(res) > score(winnerRes) + 1e-9) { winner = t; winnerRes = res; }
      state.progress = { pct: Math.min(.99, .85 + .14 * (fi + 1) / finalists.length), label: `最终高精度校验（${finalRounds} 场）…` };
      updateProgress();
    }
    log('debug', 'search v2: done', { evaluated, ms: Date.now() - started, rate: winnerRes.rate, cleared: winnerRes.avgCleared });
    return { team: winner, res: winnerRes, plan, evaluated };
  }
  function templateCandidates(save, slot) {
    const data = state.data, eng = state.engine;
    const away = awayUids(save);
    const byUid = new Map((save.mons || []).map(m => [m.uid, m]));
    const list = save.teamSets?.list?.[slot] || [];
    const cands = [], dropped = [];
    for (const uid of list) {
      if (uid == null || uid === 0 || uid === '') continue;
      const m = byUid.get(uid) || byUid.get(+uid);
      if (!m) { dropped.push('空位（已放生）'); continue; }
      const sp = data.species[m.id];
      const name = displayName(m.id);
      if (!sp) { dropped.push(name + '（无图鉴数据）'); continue; }
      if (away.has(m.uid)) { dropped.push(name + '（在外）'); continue; }
      if (!canJoinTeam(save, m)) { dropped.push(name + '（连接地区限制）'); continue; }
      const leagueTier = save.adv?.league ? (+save.adv.league.tier || 1) : 0;
      const effRank = leagueTier > 0 ? fightRankOf(m.rank, leagueTier, data.cfg) : (m.rank || 0);
      const base = { id: sp.id, shiny: m.shiny, status: m.status, types: sp.types, owned: true,
        ...(effRank > 0 ? { rank: effRank } : {}), ...(m.taste ? { taste: m.taste } : {}),
        ...(m.ban?.length ? { ban: m.ban } : {}),
        ...(typeof m.statMult === 'number' && m.statMult !== 1 ? { statMult: m.statMult } : {}),
        ...(m.hpMult ? { hpMult: m.hpMult } : {}) };
      const proj = { ...base, level: m.level };
      const hp = eng.maxHp(proj);
      cands.push({ mon: m, base, proj, species: sp, hp, hpCur: m.hp != null ? Math.min(m.hp, hp) : hp });
    }
    return { cands, dropped };
  }
  async function runTemplateTest(slot) {
    if (state.busy) return;
    startRun();
    const started = Date.now();
    const tag = '模板 ' + (slot + 1);
    const step = (pct, label) => { state.progress = { pct, label: `${tag} · ${label}` }; updateProgress(); };
    try {
      await sleep(0);                                   // let "计算中…" paint before the heavy part
      await ensureData();
      if (!state.data) { state.busy = false; refreshUi(); return; }
      const save = requireSave();
      if (!save) return;
      const info = chapterInfo(state.data, save.adv.chapter, save);
      if (!info) { state.errors = ['未找到章节']; state.busy = false; refreshUi(); return; }
      state.events = info;
      const league = leagueChapters(state.data, info.index);
      state.league = league.length > 0;
      state.leagueInfo = leagueInfoOf(state.data, league);
      const built = templateCandidates(save, slot);
      if (!built.cands.length) {
        state.errors = ['模板 ' + (slot + 1) + ' 没有能在本章上场的队伍'];
        state.busy = false; refreshUi(); return;
      }
      const plan = chapterPlan(state.data, save);
      if (!plan.some(p => p.kind === 'battle')) {
        state.errors = ['本章没有战斗，无法模拟'];
        state.busy = false; refreshUi(); return;
      }
      const runs = state.sim && state.sim.runs ? state.sim.runs : CAP_SIM_RUNS;
      step(.06, '当前等级…');
      await sleep(0);
      const res = simulateChapter(built.cands, plan, info.cap, runs);
      step(.34, '满级口径…');
      await sleep(0);
      const fullSim = built.cands.some(c => c.mon.level < info.cap)
        ? simulateChapterAtCap(built.cands, plan, info.cap, Math.max(res.runs, CAP_SIM_RUNS)) : null;
      step(.42, '稳过线…');
      await sleep(0);
      const safeLevel = fullSim
        ? (fullSim.rate >= SAFE_RATE
            ? await findSafeLevelAsync(built.cands, plan, info.cap, undefined, p => step(.42 + .34 * Math.min(1, p), '稳过线…'))
            : null)
        : (res.rate >= SAFE_RATE ? info.cap : null);
      step(.8, '解析评分…');
      await sleep(0);
      try {
        const foes = chapterEnemies(state.data, info, save.adv.nodes, save);
        const scored = new Map(scoreCandidates(state.engine, state.data, foes, built.cands, info.cap, state.league)
          .map(s => [s.mon.uid, s]));
        built.cands.forEach(c => {
          const hit = scored.get(c.mon.uid);
          if (hit) { c.avgDmg = hit.avgDmg; c.avgRounds = hit.avgRounds; }
        });
      } catch (e) { logError('template: badge score', e); }
      step(.96, '渲染…');
      await sleep(0);
      state.team = built.cands;
      state.sim = {
        rate: res.rate, avgCleared: res.avgCleared, battles: res.totalBattles,
        wipeAt: res.wipeAt, ms: Date.now() - started, evaluated: 1,
        perBattle: res.perBattle, segments: res.segments,
        attempts: res.attempts, expBattles: res.expBattles, avgBattles: res.avgBattles, runs: res.runs,
        cap: info.cap, levels: built.cands.map(c => c.mon.level),
        full: fullSim ? {
          rate: fullSim.rate, runs: fullSim.runs, attempts: fullSim.attempts,
          expBattles: fullSim.expBattles, avgBattles: fullSim.avgBattles,
        } : null,
        safe: safeLevel, plan,
        source: { kind: 'template', slot, dropped: built.dropped, size: built.cands.length,
          uids: built.cands.map(c => c.mon.uid) },
      };
      log('info', 'template: simulate', {
        slot, chapter: info.index, runs: res.runs, winRate: +(res.rate * 100).toFixed(1) + '%',
        winRateAtCap: fullSim ? +(fullSim.rate * 100).toFixed(1) + '%' : null, safeLevel,
        dropped: built.dropped, ms: state.sim.ms,
      });
    } catch (e) {
      logError('template: simulate failed', e);
      state.errors = ['模板模拟错误：' + e.message];
    }
    state.progress = null;
    state.busy = false;
    refreshUi();
  }
  async function runOptimizer() {
    startRun();
    log('info', 'optimizer: start', { preset: state.preset });
    try {
      await ensureData();
      if (!state.data) { state.busy = false; refreshUi(); return; }
      const save = requireSave();
      if (!save) return;
      const info = chapterInfo(state.data, save.adv.chapter, save);
      if (!info) { state.errors = ['未找到章节']; state.busy = false; refreshUi(); return; }
      state.events = info;
      const league = leagueChapters(state.data, info.index);
      state.league = league.length > 0;
      state.leagueInfo = leagueInfoOf(state.data, league);
      const started = Date.now();
      const out = await searchChapterTeam(save, info, info.cap, 15000);
      state.progress = null;
      if (out.error) { state.errors = [out.error]; state.busy = false; refreshUi(); return; }
      state.team = out.team;
      state.progress = { pct: .9, label: '满级口径…' }; updateProgress();
      await sleep(0);
      const fullSim = out.team.some(t => t.mon.level < info.cap)
        ? simulateChapterAtCap(out.team, out.plan, info.cap, Math.max(out.res.runs, CAP_SIM_RUNS))
        : null;
      const safeLevel = fullSim
        ? (fullSim.rate >= SAFE_RATE
            ? await findSafeLevelAsync(out.team, out.plan, info.cap, undefined, p => {
                state.progress = { pct: .9 + .1 * Math.min(1, p), label: '稳过线…' }; updateProgress();
              })
            : null)
        : (out.res.rate >= SAFE_RATE ? info.cap : null);
      state.sim = {
        rate: out.res.rate, avgCleared: out.res.avgCleared, battles: out.res.totalBattles,
        wipeAt: out.res.wipeAt, ms: Date.now() - started, evaluated: out.evaluated,
        perBattle: out.res.perBattle, segments: out.res.segments,
        attempts: out.res.attempts, expBattles: out.res.expBattles, avgBattles: out.res.avgBattles,
        runs: out.res.runs,
        cap: info.cap, levels: out.team.map(t => t.mon.level),
        full: fullSim ? {
          rate: fullSim.rate, runs: fullSim.runs, attempts: fullSim.attempts,
          expBattles: fullSim.expBattles, avgBattles: fullSim.avgBattles,
        } : null,
        safe: safeLevel,
        plan: out.plan,
      };
      log('info', 'optimizer: done', {
        chapter: info.index, name: info.name, cap: info.cap, league: state.league,
        winRate: +(out.res.rate * 100).toFixed(1) + '%', cleared: out.res.avgCleared,
        winRateAtCap: state.sim.full ? +(state.sim.full.rate * 100).toFixed(1) + '%' : null,
        capRuns: state.sim.full && state.sim.full.runs,
        safeLevel: state.sim.safe,
        of: out.res.totalBattles, evaluated: out.evaluated, ms: state.sim.ms,
        runs: out.res.runs, attempts: out.res.attempts && +out.res.attempts.toFixed(2),
        avgBattles: +out.res.avgBattles.toFixed(2), expBattles: out.res.expBattles && Math.round(out.res.expBattles),
        bottleneck: (out.res.perBattle || []).filter(r => r.reached >= 5 && r.rate != null)
          .sort((a, b) => a.rate - b.rate).slice(0, 5)
          .map(r => `#${r.index + 1} ${r.name} ${Math.round(r.rate * 100)}%(n=${r.reached})`),
        perBattle: out.res.perBattle,
        team: state.team.map(t => displayName(t.species.id)),
      });
    } catch (e) {
      logError('optimizer: failed', e);
      state.errors = ['优化器错误：' + e.message];
    }
    state.progress = null;
    state.busy = false;
    refreshUi();
  }
  async function runUndergroundOptimizer() {
    startRun();
    log('info', 'underground optimizer v2: start');
    try {
      await ensureData();
      const ctx = undergroundContext();
      if (!ctx) { state.errors = ['无法识别地下世界选择器']; state.busy = false; refreshUi(); return; }
      const save = requireSave();
      if (!save) return;
      const foes = undergroundFoes(ctx.theme, state.data, save);
      if (!foes.length) { state.errors = ['该主题没有守卫宝可梦']; state.busy = false; refreshUi(); return; }
      const cap = state.data.cfg.MAX_LEVEL;
      const blocked = new Set([...undergroundBlocked(save)].map(String));
      // 同步排除已被其他地下通道槽位占用的宝可梦（与游戏 EventTeam lock 完全一致）
      for (const [k, arr] of Object.entries(save.eventTeams || {})) {
        if (k.startsWith('under:') && (ctx.bay == null || k !== 'under:' + ctx.bay)) {
          for (const u of arr || []) if (u) blocked.add(String(u));
        }
      }
      const rawCands = projectCandidates(state.engine, state.data, save, cap,
        { branches: false, region: UNDERGROUND_REGION, linkStash: false, realLevel: true })
        .filter(c => !blocked.has(String(c.mon.uid)))
        .map(c => ({ ...c, hpCur: c.hp }));
      const maxLvCands = rawCands.filter(c => (c.mon.level || 0) >= cap);
      const cands = maxLvCands.length >= ctx.size ? maxLvCands : rawCands;
      const opt = optimizeUndergroundTeam(save, ctx.theme, cands, ctx.size, 950);
      state.ugTeam = opt.team || [];
      state.ugTeamKey = ctx.theme.key;
      state.ugPlan = opt.plan || null;
      setScores('under:' + ctx.theme.key, (opt.scored || []).map(c => ({
        uid: c.mon.uid, id: c.species.id, level: c.mon.level, shiny: !!c.mon.shiny, rank: c.mon.rank || 0, raw: scoreFor(c, state.preset),
      })));
      if (!state.ugTeam.length) state.errors = [cands.length
        ? '同侧候选里没能撑过该主题的 100 级队伍（可用 ' + cands.length + ' 只）'
        : '没有可派往地下通道的 100 级候选（须与神奥同侧，且今天未派出、不在糖果工厂里）'];
      log('info', 'underground optimizer v2: done', {
        theme: ctx.theme.name, guards: foes.length, pool: cands.length, evaluated: opt.evaluated, ms: opt.ms,
        start: opt.plan?.bestStart, avgFloor: opt.plan ? Math.round(opt.plan.avgFloor) : 0,
        team: state.ugTeam.map(t => displayName(t.species.id)),
      });
    } catch (e) {
      logError('underground optimizer: failed', e);
      state.errors = ['地下世界优化器错误：' + e.message];
    }
    state.busy = false;
    refreshUi();
  }
  function mountUndergroundBox(ctx) {
    const save = readSave();
    const foes = state.data ? undergroundFoes(ctx.theme, state.data, save) : [];
    const team = state.ugTeamKey === ctx.theme.key ? state.ugTeam : null;
    const m = cardSize();
    const rows = team && team.length ? pickCards(team, ctx.eventKey, 'under:' + ctx.theme.key) : '';
    const linkNote = save?.link ? `（连接 ${esc(capText(save.link.to))}：${save.link.side === 'to' ? '身在该侧，神奥侧才可派' : '已返回，神奥侧可派'}）` : '';
    const plan = state.ugTeamKey === ctx.theme.key ? state.ugPlan : null;
    const eqNote = plan?.eqShards ? ` · 约 <b>${Math.round(plan.realShards || 0)}</b> 真碎片 + 晶洞折算 ≈ <b>${Math.round(plan.eqShards).toLocaleString()}</b> 碎片等值` : '';
    const planLine = plan
      ? `<div class="pcopt-mut" style="color:#f5c518">⛏️ 推荐起跑：<b>${plan.bestStart} 层</b>（倍率 ×${plan.bonus}）· 预计打 <b>${plan.avgGuards.toFixed(1)}</b> 守卫冲至约 <b>${Math.round(plan.avgFloor)} 层</b>${eqNote}${plan.bestStart < 100 && plan.maxUnlocked >= 100 ? '（自动避开 100 层守卫暴毙）' : ''}</div>`
      : '';
    const html = `
      <div class="rp-side"><h4>优化器${state.busy ? '<span class="rt-n">计算中…</span>' : ''}</h4>
        ${rows || '<div class="pcopt-mut">运行优化器以获得队伍</div>'}
        ${planLine}
        <div class="pcopt-mut">${esc(zhUgTheme(ctx.theme))}（${esc(zhTypes(ctx.theme.types))}）· ${foes.length} 只守卫（属性 ×${state.data?.cfg?.UNDERGROUND?.GUARD_MULT ?? 2}）· 真实 Lv.${state.data?.cfg?.MAX_LEVEL ?? 100} 优先 · ${ctx.size} 只队伍 · 与神奥同侧${linkNote}</div>
        ${errLine()}
      </div>`;
    const sig = JSON.stringify([ctx.theme.key, state.busy, team && team.map(t => t.mon.uid).join(','),
      plan && `${plan.bestStart}:${Math.round(plan.avgFloor)}`,
      [...teamUidsNow(ctx.eventKey)].join(','), state.scores?.key === 'under:' + ctx.theme.key ? state.scores.at : null, state.errors]);
    mountBlock(pickerHost(ctx.size), 'underground', sig, html, bindCards, { after: '.rp-side' });
  }
  // 糖果工厂（Fabrique de Bonbons）敌人池 + 真实 1v1 车轮战推层模拟 + 最优 6 人队优化器
  function candyFactoryPool(dayType, data, save) {
    const doneRegs = (data.regions || []).filter(r => r.dex && (save?.adv?.badges || []).some(b =>
      (r.key === 'kanto' && b === 'Maître') || (r.key === 'johto' && b === 'Maître Johto')
      || (r.key === 'hoenn' && b === 'Maître Hoenn') || (r.key === 'sinnoh' && b === 'Maître Sinnoh')
      || (r.key === 'unova' && b === 'Maître Unys') || (r.key === 'kalos' && b === 'Maître Kalos')));
    const maxDex = Math.max(151, ...doneRegs.map(r => r.dex[1]));
    const evos = data.evo || {};
    const check = limit => {
      const base = Object.values(data.species).filter(s => s && s.id <= limit && !s.legendary && !s.mythical && !s.baby && (s.types || []).includes(dayType));
      const finals = base.filter(s => !(evos[s.id] || []).some(e => e.to <= limit));
      return finals.length >= 6 ? finals : base;
    };
    let pool = check(maxDex);
    for (const step of [151, 251, 386, 493, 649, 721]) {
      if (pool.length) break;
      if (step > maxDex) pool = check(step);
    }
    return pool;
  }
  // 精确计算糖果工厂达到 clearedFloor 时的里程碑收益（100% 对齐 app.c66a5bfb29.js t.CandyRun：每 5 层结算，神奇糖果在 10/20/30/50/70/90… 层发放）
  function candyRunRewardOf(clearedFloor, data, save) {
    const CR = data?.cfg?.CANDY_RUN || {};
    const step = CR.STEP ?? 5;
    const sbAt = CR.SB_AT ?? 10, sbEvery = CR.SB_EVERY ?? 10, sbSlow = CR.SB_SLOW ?? 30, sbSlowEvery = CR.SB_SLOW_EVERY ?? 20, sbN = CR.SB_N ?? 5;
    const rankFrom = CR.RANK_FROM ?? 60, rankEvery = CR.RANK_EVERY ?? 5, rankMax = data?.cfg?.UNDERGROUND?.RANK_MAX ?? 5;
    const overPay = CR.OVER_PAY ?? 0.21;
    const overFloor = rankFrom + (rankMax - 1) * rankEvery;
    const k1 = CR.K ?? 1, k2 = CR.K2 ?? 1;
    const curveEnd = CR.CURVE?.[1]?.[0] ?? 56;
    const sizes = CR.SIZES || [[90, 'exp-candy-xl'], [Infinity, 'exp-candy-big']];
    const lvAt = f => f >= curveEnd ? 100 : 80 + (f - 1) * 20 / Math.max(1, curveEnd - 1);
    const isSB = f => f >= sbAt && (f <= sbSlow ? (f - sbAt) % sbEvery === 0 : (f - sbSlow) % sbSlowEvery === 0);
    const xpXl = Math.max(1, candyXpFor(data, save, 'exp-candy-xl') || 50000);
    const xpBig = Math.max(1, candyXpFor(data, save, 'exp-candy-big') || 200000);
    const xpById = id => id === 'exp-candy-big' ? xpBig : xpXl;
    const kanto = data?.regions?.[0];
    const xpNext = lv => {
      try {
        const be = xpBe(lv), gr = xpGrowth(lv);
        return Math.max(1000, Math.round(be * gr * (kanto ? regionXpOf(data, kanto) : 1)));
      } catch { return Math.round(10000 * Math.pow(lv / 50, 2.5)); }
    };
    let rare = 0, xl = 0, big = 0, totalExp = 0;
    const maxPayFloor = Math.floor(Math.max(0, clearedFloor) / step) * step;
    for (let f = step; f <= maxPayFloor; f += step) {
      const lv = Math.min(99, Math.round(lvAt(f)));
      const itemId = (sizes.find(([lim]) => lv < lim) || [Infinity, 'exp-candy-big'])[1];
      const ft = f > curveEnd ? k2 : k1;
      const mult = f > overFloor ? Math.pow(1 + overPay, (f - overFloor) / step) : 1;
      const eachXp = xpById(itemId);
      const cnt = Math.max(1, Math.round(ft * xpNext(lv) * mult / eachXp));
      if (itemId === 'exp-candy-big') big += cnt; else xl += cnt;
      totalExp += cnt * eachXp;
      if (isSB(f)) rare += sbN;
    }
    return { rare, xl, big, expM: totalExp / 1e6, payFloor: maxPayFloor };
  }
  function simCandyFactoryFloor(team, dayType, data, save, trials = 12, seedBase = 1337) {
    if (!team?.length || !state.engine) return { avgFloor: 0, minFloor: 0, maxFloor: 0, avgRare: 0, avgExpM: 0, p50: 0, p70: 0, rewardScore: 0 };
    const pool = candyFactoryPool(dayType, data, save);
    if (!pool.length) return { avgFloor: 0, minFloor: 0, maxFloor: 0, avgRare: 0, avgExpM: 0, p50: 0, p70: 0, rewardScore: 0 };
    const eng = state.engine;
    const CR = data.cfg?.CANDY_RUN || {};
    const rankFrom = CR.RANK_FROM ?? 60, rankEvery = CR.RANK_EVERY ?? 5, overAfter = CR.OVER_AFTER ?? 0.04, campEvery = CR.CAMP ?? 5;
    const rankMax = data.cfg?.UNDERGROUND?.RANK_MAX ?? 5;
    const levelAtF = f => f >= 56 ? 100 : Math.min(100, Math.floor(80 + (f - 1) * 20 / 55));
    const rankAtF = f => f < rankFrom ? 0 : Math.min(rankMax, 1 + Math.floor((f - rankFrom) / rankEvery));
    const multAtF = f => 1 + overAfter * Math.max(0, f - (rankFrom + (rankMax - 1) * rankEvery));
    const allies = team.map(c => {
      const m = c.mon || c;
      const sp = data.species[m.id] || c.species;
      const proj = { id: m.id, level: Math.min(100, m.level || 100), rank: m.rank || 0, shiny: !!m.shiny, owned: true, reg: m.reg, taste: m.taste, ban: m.ban, types: sp?.types || [] };
      return { uid: m.uid, proj, maxHp: eng.maxHp(proj), spe: eng.statsOf(proj).spe };
    });
    const duelCache = new Map();
    const getDuel = (a, fSp, lv, rk, sm) => {
      const key = a.uid + '|' + fSp.id + '|' + lv + '|' + rk + '|' + Math.round(sm * 100);
      let hit = duelCache.get(key);
      if (hit) return hit;
      const foeProj = { id: fSp.id, level: lv, rank: rk, statMult: sm, types: fSp.types || [] };
      const fHp = eng.maxHp(foeProj);
      const fSpe = eng.statsOf(foeProj).spe;
      const mvA = eng.bestMove(a.proj, foeProj.types, foeProj);
      const effA = mvA ? eng.typeEff(mvA.type, foeProj.types) : 1;
      const dmgA = mvA ? Math.max(1, eng.damage(a.proj, foeProj, mvA, effA) * ((mvA.acc || 100) / 100)) : 1;
      const mvF = eng.bestMove(foeProj, a.proj.types, a.proj);
      const effF = mvF ? eng.typeEff(mvF.type, a.proj.types) : 1;
      const dmgF = mvF ? Math.max(1, eng.damage(foeProj, a.proj, mvF, effF) * ((mvF.acc || 100) / 100)) : 1;
      hit = { fHp, fSpe, dmgA, dmgF };
      duelCache.set(key, hit);
      return hit;
    };
    const floors = [];
    for (let t = 0; t < trials; t++) {
      let seed = (seedBase + Math.imul(t + 1, 2654435761) + dayType.charCodeAt(0) * 97) >>> 0;
      const rng = () => { seed = (seed + 0x6D2B79F5) >>> 0; let z = seed; z = Math.imul(z ^ (z >>> 15), z | 1); z ^= z + Math.imul(z ^ (z >>> 7), z | 61); return ((z ^ (z >>> 14)) >>> 0) / 4294967296; };
      let startF = allies.every(a => a.proj.level >= 90) ? 51 : 1;
      const runFrom = sf => {
        const hps = allies.map(a => a.maxHp);
        let aliveIdx = 0, lastCleared = sf - 1;
        for (let f = sf; f <= 165; f++) {
          if (f % campEvery === 0) {
            for (let i = 0; i < allies.length; i++) hps[i] = allies[i].maxHp;
            aliveIdx = 0;
            lastCleared = f;
            continue;
          }
          const lv = levelAtF(f), rk = rankAtF(f), sm = multAtF(f);
          let wonFloor = true, floorTurns = 0;
          for (let k = 0; k < 6; k++) {
            const fSp = pool[Math.floor(rng() * pool.length)];
            let fHp = -1, fMaxHp = 1;
            while (aliveIdx < allies.length) {
              const a = allies[aliveIdx];
              const d = getDuel(a, fSp, lv, rk, sm);
              if (fHp < 0) { fHp = d.fHp; fMaxHp = d.fHp; }
              const turnsA = Math.ceil(fHp / d.dmgA);
              const turnsF = Math.ceil(hps[aliveIdx] / d.dmgF);
              const segTurns = Math.min(turnsA, turnsF);
              // 僵局/回合上限判定（对齐游戏规则：存活总残血比 × 存活数/6 > 敌方残血比才过层，平局算负）
              if (floorTurns + segTurns > 120) {
                const allyAlive = allies.length - aliveIdx;
                const allyHpSum = hps.slice(aliveIdx).reduce((s, v) => s + Math.max(0, v), 0);
                const allyMaxSum = allies.slice(aliveIdx).reduce((s, x) => s + x.maxHp, 0);
                const allyScore = (allyHpSum / Math.max(1, allyMaxSum)) * (allyAlive / 6);
                const foeRem = Math.max(0, 6 - k - 1) + (fHp / Math.max(1, fMaxHp));
                const foeScore = foeRem / 6;
                wonFloor = allyScore > foeScore;
                fHp = wonFloor ? 0 : fHp;
                break;
              }
              floorTurns += segTurns;
              if (a.spe >= d.fSpe) {
                if (turnsA <= turnsF) { hps[aliveIdx] = Math.max(0, hps[aliveIdx] - (turnsA - 1) * d.dmgF); fHp = 0; break; }
                fHp = Math.max(0, fHp - turnsF * d.dmgA); hps[aliveIdx] = 0; aliveIdx++;
              } else {
                if (turnsA < turnsF) { hps[aliveIdx] = Math.max(0, hps[aliveIdx] - turnsA * d.dmgF); fHp = 0; break; }
                fHp = Math.max(0, fHp - (turnsF - 1) * d.dmgA); hps[aliveIdx] = 0; aliveIdx++;
              }
            }
            if (fHp > 0 || !wonFloor) { wonFloor = false; break; }
          }
          if (!wonFloor) break;
          lastCleared = f;
        }
        return lastCleared;
      };
      let cleared = runFrom(startF);
      if (startF > 1 && cleared < startF) cleared = runFrom(1);
      floors.push(cleared);
    }
    const avgFloor = floors.reduce((a, b) => a + b, 0) / floors.length;
    let rareSum = 0, expSum = 0, c50 = 0, c70 = 0, c90 = 0;
    for (const fl of floors) {
      const rw = candyRunRewardOf(fl, data, save);
      rareSum += rw.rare;
      expSum += rw.expM;
      if (fl >= 50) c50++;
      if (fl >= 70) c70++;
      if (fl >= 90) c90++;
    }
    const avgRare = rareSum / floors.length;
    const avgExpM = expSum / floors.length;
    // 综合里程碑奖励期望分：神奇糖果(10/20/30/50/70/90层)为核心权重 + 经验糖总经验 + 层数破冰
    const rewardScore = avgRare * 1e6 + avgExpM * 1e4 + avgFloor * 50;
    return {
      avgFloor, minFloor: Math.min(...floors), maxFloor: Math.max(...floors),
      avgRare, avgExpM, p50: c50 / floors.length, p70: c70 / floors.length, p90: c90 / floors.length,
      rewardScore,
    };
  }
  function pickCandyFactoryTeam(dayType, save, size = 6) {
    if (!state.data || !state.engine || !save) return null;
    const pool = candyFactoryPool(dayType, state.data, save);
    if (!pool.length) return null;
    const eng = state.engine;
    const cap = state.data.cfg?.MAX_LEVEL ?? 100;
    const away = awayUids(save);
    const rawCands = projectCandidates(eng, state.data, save, cap,
      { anyRegion: true, branches: false, realLevel: true, linkStash: false })
      .filter(c => !away.has(c.mon.uid) && canUseForCandyOrBloc(save, c.mon))
      .map(c => ({ ...c, hpCur: c.hp }));
    const maxLv = rawCands.filter(c => (c.mon.level || 0) >= cap);
    const cands = maxLv.length >= size ? maxLv : rawCands;
    if (!cands.length) return null;
    const foes = pool.slice().sort((a, b) => bstOf(state.data, b.id) - bstOf(state.data, a.id)).slice(0, 14).map(s => {
      const proj = { id: s.id, level: 100, rank: 5, statMult: 1.2, types: s.types || [] };
      return { proj, hp: eng.maxHp(proj), spe: eng.statsOf(proj).spe };
    });
    const scored = cands.map(c => {
      const aSpe = eng.statsOf(c.proj).spe;
      let killsSum = 0, speedSum = 0;
      for (const f of foes) {
        const mvA = eng.bestMove(c.proj, f.proj.types, f.proj);
        const effA = mvA ? eng.typeEff(mvA.type, f.proj.types) : 1;
        const dmgA = mvA ? Math.max(1, eng.damage(c.proj, f.proj, mvA, effA) * ((mvA.acc || 100) / 100)) : 1;
        const mvF = eng.bestMove(f.proj, c.proj.types, c.proj);
        const effF = mvF ? eng.typeEff(mvF.type, c.proj.types) : 1;
        const dmgF = mvF ? Math.max(1, eng.damage(f.proj, c.proj, mvF, effF) * ((mvF.acc || 100) / 100)) : 1;
        const turnsToKill = Math.max(1, Math.ceil(f.hp / dmgA));
        const hitsTaken = aSpe >= f.spe ? Math.max(0, turnsToKill - 1) : turnsToKill;
        const lossFrac = (hitsTaken * dmgF) / Math.max(1, c.hp);
        killsSum += Math.min(12, 1 / Math.max(0.08, lossFrac));
        speedSum += 1 / turnsToKill;
      }
      const avgKills = killsSum / foes.length;
      const avgSpd = speedSum / foes.length;
      const cfRaw = avgKills * (0.7 + 0.6 * avgSpd);
      return { ...c, cfRaw, avgKills };
    }).sort((a, b) => b.cfRaw - a.cfRaw);
    const legOpts = { species: false, maxLegends: Infinity, maxMegas: 1 };
    const legal = t => isTeamLegal(t, state.data, legOpts);
    let best = [];
    for (const c of scored) {
      if (best.length >= size) break;
      if (legal(best.concat([c]))) best.push(c);
    }
    // 2.0 升级：基于 CRN 里程碑奖励期望（神奇糖果 + 经验糖总值）做 1-Swap 寻优，优先稳过 50/70/90 关键发糖层
    const swapPool = scored.slice(0, 26);
    const keyOf = t => t.map(c => c.mon.uid).sort().join('|');
    const seen = new Set([keyOf(best)]);
    let bestSim = simCandyFactoryFloor(best, dayType, state.data, save, 10);
    const deadline = Date.now() + 450;
    for (let slot = best.length - 1; slot >= 0 && Date.now() < deadline; slot--) {
      for (const cand of swapPool) {
        if (Date.now() >= deadline) break;
        if (best.some(x => x.mon.uid === cand.mon.uid)) continue;
        const trial = best.slice();
        trial[slot] = cand;
        const k = keyOf(trial);
        if (seen.has(k) || !legal(trial)) continue;
        seen.add(k);
        trial.sort((a, b) => b.cfRaw - a.cfRaw);
        const s = simCandyFactoryFloor(trial, dayType, state.data, save, 10);
        if ((s.rewardScore || 0) > (bestSim.rewardScore || 0) + 1) {
          best = trial; bestSim = s;
        }
      }
    }
    bestSim = simCandyFactoryFloor(best, dayType, state.data, save, 16);
    return { team: best, scored, sim: bestSim, dayType, poolSize: pool.length };
  }
  async function runCandyFactoryOptimizer(ctxArg) {
    startRun();
    try {
      await ensureData();
      const ctx = ctxArg || candyFactoryContext();
      if (!ctx) { state.errors = ['无法识别糖果工厂选择器']; state.busy = false; refreshUi(); return; }
      const save = requireSave();
      if (!save) return;
      const res = pickCandyFactoryTeam(ctx.dayType, save, ctx.size);
      if (!res || !res.team.length) {
        state.errors = ['电脑中未找到可用候选宝可梦'];
      } else {
        state.cfTeam = res.team;
        state.cfKey = ctx.dayType;
        state.cfSim = res.sim;
        setScores('candy:' + ctx.dayType, res.scored.map(c => ({
          uid: c.mon.uid, id: c.species.id, level: c.mon.level, shiny: !!c.mon.shiny, rank: c.mon.rank || 0, raw: c.cfRaw,
        })));
      }
    } catch (e) {
      logError('candy factory optimizer: failed', e);
      state.errors = ['糖果工厂优化器错误：' + e.message];
    }
    state.busy = false;
    refreshUi();
  }
  function mountCandyFactoryBox(ctx) {
    const team = state.cfKey === ctx.dayType ? state.cfTeam : null;
    const sim = state.cfKey === ctx.dayType ? state.cfSim : null;
    const typeZh = (typeof ZH_TYPES !== 'undefined' && ZH_TYPES[ctx.dayType]) || ctx.dayType;
    const rows = team && team.length ? pickCards(team, ctx.eventKey, 'candy:' + ctx.dayType) : '';
    const simLine = sim
      ? `<div class="pcopt-mut" style="color:#4ade80">🍬 预计推至 <b>第 ${Math.round(sim.avgFloor)} 层</b>（${sim.minFloor}–${sim.maxFloor} 层）· 约得 <b>${(sim.avgRare || 0).toFixed(1)}</b> 神奇糖 + <b>${(sim.avgExpM || 0).toFixed(1)}M</b> 经验糖（过50层 ${Math.round((sim.p50 || 0) * 100)}% / 过70层 ${Math.round((sim.p70 || 0) * 100)}%）</div>`
      : '';
    const html = `
      <div class="rp-side"><h4>糖果工厂优化器${state.busy ? '<span class="rt-n">计算中…</span>' : ''}</h4>
        ${rows || '<div class="pcopt-mut">点右上角「🍬 优化+」按今日属性算出最优 6 人队</div>'}
        ${simLine}
        <div class="pcopt-row" style="margin-top:4px">
          <button type="button" class="btn small" data-cf-apply ${team && team.length && !state.busy ? '' : 'disabled'}>⚡ 一键填入 6 人</button>
          <span class="pcopt-mut" style="font-size:11.5px">今日属性：<b>${esc(typeZh)}</b> · 不限神兽 · 每5层满血</span>
        </div>
        ${errLine()}
      </div>`;
    const sig = JSON.stringify([ctx.dayType, state.busy, team && team.map(t => t.mon.uid).join(','),
      sim && Math.round(sim.avgFloor), [...teamUidsNow(ctx.eventKey)].join(','),
      state.scores?.key === 'candy:' + ctx.dayType ? state.scores.at : null, state.errors]);
    mountBlock(pickerHost(ctx.size), 'candyfactory', sig, html, el => {
      bindCards(el);
      const bApp = el.querySelector('[data-cf-apply]');
      if (bApp) bApp.onclick = async () => {
        if (!state.cfTeam?.length) return;
        await applyToEventPicker(state.cfTeam);
        refreshUi();
      };
    }, { after: '.rp-side' });
  }
  // 能量方块 Boss 精确 150s 实时事件流模拟器（100% 对齐 app.c66a5bfb29.js t.BlocBoss：含 BOSS 专属技能池、SPREAD AOE×0.5、逐阶升档、速度味加速）
  function simBlocBossExact(team, bossId, taste, data, eng, runs = 4) {
    const BB = data?.cfg?.BLOC_BOSS || {};
    const spBoss = data?.species?.[bossId];
    if (!team?.length || !spBoss) return { step: 0, dmg: 0, pct: 0, got: 0, rb: 0 };
    const isMulti = taste === (BB.MULTI?.TASTE || 'all');
    const steps = isMulti ? (BB.MULTI?.STEPS || BB.STEPS || []) : (BB.STEPS || []);
    if (!steps.length) return { step: 0, dmg: 0, pct: 0, got: 0, rb: 0 };
    const rankStat = data.cfg?.UNDERGROUND?.RANK_STAT ?? data.cfg?.RANK_STAT ?? 1.15;
    const likeBonus = BB.LIKE ?? 0.2;
    const bRef = BB.BST ?? 560;
    const bossBst = Object.values(spBoss.stats || {}).reduce((a, b) => a + b, 0) || bRef;
    const bstScale = bRef / bossBst;
    const hpK = BB.HP_K ?? 200;
    const buildBossStep = idx => {
      const st = steps[Math.min(idx, steps.length - 1)] || { lv: 100 };
      const lv = st.lv || 100;
      const rk = st.r || 0;
      const mult = Math.pow(rankStat, rk) * bstScale;
      const likeM = k => (!isMulti && taste === k) ? (1 + likeBonus) : 1;
      const calcS = k => Math.floor((Math.floor(2 * (spBoss.stats[k] || 50) * lv / 100) + 5) * mult * likeM(k));
      const baseHp = Math.floor((Math.floor(2 * (spBoss.stats.hp || 80) * lv / 100) + lv + 10) * mult);
      return {
        level: lv, rank: rk, types: spBoss.types || [],
        stats: { atk: calcS('atk'), def: calcS('def'), spa: calcS('spa'), spd: calcS('spd'), spe: calcS('spe') },
        hp: Math.round(baseHp * hpK * (st.hp ?? 1)),
      };
    };
    const bossSteps = steps.map((_, i) => buildBossStep(i));
    const dmgFormula = (lv, pow, a, d) => Math.floor(Math.floor(Math.floor(2 * lv / 5 + 2) * pow * a / Math.max(1, d)) / 50) + 2;
    const moveKeys = (BB.MOVES?.[bossId] || ['body-slam']).filter(k => data.moves[k]);
    const spreadSet = new Set(BB.SPREAD || ['earthquake', 'heat-wave', 'hyper-voice', 'water-spout']);
    const bossMoves = moveKeys.map(k => {
      const mv = data.moves[k];
      return {
        key: k, type: mv.type, cat: mv.cat, power: eng.movePower(k),
        spread: spreadSet.has(k), stab: (spBoss.types || []).includes(mv.type) ? 1.5 : 1,
      };
    });
    const dur = BB.RIPOSTE_S ?? 150, hitS = BB.HIT_S ?? 1.1, spS = BB.SPECIAL_S ?? 12, spX = BB.SPECIAL_X ?? 3;
    const spreadX = BB.SPREAD_X ?? 0.5, teamK = BB.TEAM_K ?? 1, bossK = BB.BOSS_K ?? 1;
    const bossDt = (BB.BOSS_S ?? 5) / (taste === 'spe' ? (1 + likeBonus) : 1);
    const nTeam = team.length;
    const allyMeta = team.map(c => {
      const st = eng.statsOf(c.proj);
      const mv = eng.bestMove(c.proj, spBoss.types || [], { id: bossId, level: 100, types: spBoss.types || [] }) || { key: 'tackle', type: 'normal', cat: 'phys', power: 40 };
      const cat = mv.cat === 'spec' ? 'spa' : 'atk';
      const eff = Math.max(0.25, eng.typeEff(mv.type, spBoss.types || []));
      const stab = (c.species?.types || []).includes(mv.type) ? 1.5 : 1;
      return {
        lv: Math.min(100, c.proj.level || 100), pow: mv.power, atk: st[cat], cat, stabEff: stab * eff,
        def: st.def, spd: st.spd, maxHp: c.hp, types: c.species?.types || [],
      };
    });
    let stepSum = 0, dmgSum = 0, pctSum = 0;
    for (let r = 0; r < runs; r++) {
      let s = (0x9e3779b1 + bossId * 131 + r * 65537) >>> 0;
      const rng = () => { s = (s + 0x6D2B79F5) >>> 0; let z = s; z = Math.imul(z ^ (z >>> 15), z | 1); z ^= z + Math.imul(z ^ (z >>> 7), z | 61); return ((z ^ (z >>> 14)) >>> 0) / 4294967296; };
      let T = 0, D = bossSteps[0], de = D.hp, totalDmg = 0;
      const hps = allyMeta.map(a => a.maxHp);
      const alive = allyMeta.map(() => true);
      const hitT = allyMeta.map((_, i) => 0.3 + i * hitS / nTeam);
      const spT = allyMeta.map((_, i) => spS * (0.35 + 0.65 * i / nTeam));
      let bT = bossDt, mIdx = Math.floor(rng() * bossMoves.length);
      for (let ev = 0; ev < 8000; ev++) {
        let aliveCnt = 0;
        let W = bT, who = -1, kind = 0; // 0=boss, 1=hit, 2=sp
        for (let i = 0; i < nTeam; i++) {
          if (!alive[i]) continue;
          aliveCnt++;
          if (spT[i] < W) { W = spT[i]; who = i; kind = 2; }
          if (hitT[i] < W) { W = hitT[i]; who = i; kind = 1; }
        }
        if (!aliveCnt || W >= dur) break;
        if (kind === 1 || kind === 2) {
          const a = allyMeta[who];
          const bDef = a.cat === 'atk' ? D.stats.def : D.stats.spd;
          const crit = rng() < (1 / 16) ? 1.5 : 1;
          const mult = kind === 2 ? spX : 1;
          const ft = Math.round(dmgFormula(a.lv, a.pow, a.atk, bDef) * a.stabEff * (0.85 + 0.15 * rng()) * crit * mult * teamK);
          totalDmg += ft;
          let rem = ft;
          while (rem >= de && T < bossSteps.length - 1) {
            rem -= de; T++; D = bossSteps[T]; de = D.hp;
          }
          de = Math.max(0, de - rem);
          if (kind === 1) hitT[who] = W + hitS * (0.92 + 0.16 * rng());
          else { spT[who] = W + spS; if (hitT[who] < W + 1) hitT[who] = W + 1; }
        } else {
          const bm = bossMoves[mIdx++ % bossMoves.length];
          const bAtk = bm.cat === 'spec' ? D.stats.spa : D.stats.atk;
          const hitOne = idx => {
            const a = allyMeta[idx];
            const eff = effRaw(bm.type, a.types);
            if (eff === 0) return;
            const dVal = Math.round(dmgFormula(D.level, bm.power, bAtk, bm.cat === 'spec' ? a.spd : a.def) * bm.stab * eff * (0.85 + 0.15 * rng()) * (bm.spread ? spreadX : 1) * bossK);
            hps[idx] = Math.max(0, hps[idx] - dVal);
            if (hps[idx] <= 0) alive[idx] = false;
          };
          if (bm.spread) {
            for (let i = 0; i < nTeam; i++) if (alive[i]) hitOne(i);
          } else {
            let pick = Math.floor(rng() * aliveCnt);
            for (let i = 0; i < nTeam; i++) {
              if (!alive[i]) continue;
              if (pick-- === 0) { hitOne(i); break; }
            }
          }
          bT = W + bossDt;
        }
      }
      stepSum += T; dmgSum += totalDmg; pctSum += 1 - de / Math.max(1, D.hp);
    }
    const avgStep = stepSum / runs;
    const sInt = Math.floor(avgStep);
    let got = 0, rb = 0;
    for (let i = 1; i <= sInt && i < steps.length; i++) { got += steps[i].g || 0; rb += steps[i].rb || 0; }
    return { step: avgStep, dmg: Math.round(dmgSum / runs), pct: pctSum / runs, got, rb };
  }
  // 能量方块 Boss（10人 150s 持续输出 + 3倍大招）优化器 2.0：单兵初筛 + 真实 150s 事件流 1-Swap 寻优
  function pickBlocBossTeam(bossId, taste, save, size = 10) {
    if (!state.data || !state.engine || !save) return null;
    const eng = state.engine;
    const cap = state.data.cfg?.MAX_LEVEL ?? 100;
    const away = awayUids(save);
    const rawCands = projectCandidates(eng, state.data, save, cap,
      { anyRegion: true, branches: false, realLevel: true, linkStash: false })
      .filter(c => !away.has(c.mon.uid) && canUseForCandyOrBloc(save, c.mon))
      .map(c => ({ ...c, hpCur: c.hp }));
    const maxLv = rawCands.filter(c => (c.mon.level || 0) >= cap);
    const cands = maxLv.length >= size ? maxLv : rawCands;
    if (!cands.length) return null;
    const BB = state.data.cfg?.BLOC_BOSS || {};
    const exactBoss = bossId && state.data.species[bossId] ? bossId : null;
    const bossIds = exactBoss ? [exactBoss] : (BB.BOSSES || [143, 217, 463, 306, 473]).filter(id => state.data.species[id]);
    const foes = bossIds.map(id => {
      const sp = state.data.species[id];
      const proj = { id, level: 100, rank: 4, types: sp?.types || [] };
      return { id, proj, sp };
    });
    const dur = BB.RIPOSTE_S ?? 150, hitS = BB.HIT_S ?? 1.1, spS = BB.SPECIAL_S ?? 12, spX = BB.SPECIAL_X ?? 3, bossS = BB.BOSS_S ?? 5;
    const spreadSet = new Set(BB.SPREAD || ['earthquake', 'heat-wave', 'hyper-voice', 'water-spout']);
    const scored = cands.map(c => {
      let totalDmg = 0, spBurstSum = 0;
      for (const f of foes) {
        const mvA = eng.bestMove(c.proj, f.proj.types, f.proj);
        const effA = mvA ? Math.max(0.25, eng.typeEff(mvA.type, f.proj.types)) : 1;
        const hitD = mvA ? eng.damage(c.proj, f.proj, mvA, effA) : 1;
        const dps = hitD / hitS + (hitD * spX) / spS;
        const mvs = (BB.MOVES?.[f.id] || []).filter(k => state.data.moves[k]);
        let incPerBossHit = 0;
        if (mvs.length) {
          for (const k of mvs) {
            const mv = state.data.moves[k];
            const eff = effRaw(mv.type, c.species.types);
            if (eff === 0) continue;
            const d = eng.damage(f.proj, c.proj, { type: mv.type, cat: mv.cat, power: eng.movePower(k) }, eff);
            incPerBossHit += d * (spreadSet.has(k) ? (BB.SPREAD_X ?? 0.5) : (1 / size));
          }
          incPerBossHit /= mvs.length;
        } else {
          const mvF = eng.bestMove(f.proj, c.proj.types, c.proj);
          const effF = mvF ? eng.typeEff(mvF.type, c.proj.types) : 1;
          incPerBossHit = mvF ? eng.damage(f.proj, c.proj, mvF, effF) * 0.25 : 40;
        }
        const survSec = Math.min(dur, incPerBossHit > 0 ? (c.hp / incPerBossHit) * bossS : dur);
        totalDmg += dps * survSec;
        // 大招单发爆发价值（1–3 号位在 150s 满活时各多放 1 次 3 倍大招：13 次 vs 12 次）
        spBurstSum += hitD * spX * (survSec >= dur * 0.92 ? 1.0 : (survSec / dur) * 0.5);
      }
      return { ...c, bbRaw: totalDmg / foes.length, spBurst: spBurstSum / foes.length };
    }).sort((a, b) => b.bbRaw - a.bbRaw);
    const legOpts = { species: false, maxLegends: Infinity, maxMegas: 1 };
    const legal = t => isTeamLegal(t, state.data, legOpts);
    const orderTop3Burst = t => t.slice().sort((a, b) => (b.spBurst || b.bbRaw || 0) - (a.spBurst || a.bbRaw || 0));
    let best = [];
    for (const c of scored) {
      if (best.length >= size) break;
      if (legal(best.concat([c]))) best.push(c);
    }
    best = orderTop3Burst(best);
    let sim = null;
    if (exactBoss && best.length) {
      const swapPool = scored.slice(0, 28);
      const keyOf = t => t.map(c => c.mon.uid).sort().join('|');
      const seen = new Set([keyOf(best)]);
      const scOf = r => r.step * 1e9 + r.dmg;
      let bestR = simBlocBossExact(best, exactBoss, taste || 'atk', state.data, eng, 4);
      const deadline = Date.now() + 450;
      for (let slot = best.length - 1; slot >= Math.max(0, best.length - 6) && Date.now() < deadline; slot--) {
        for (const cand of swapPool) {
          if (Date.now() >= deadline) break;
          if (best.some(x => x.mon.uid === cand.mon.uid)) continue;
          const trial = orderTop3Burst(best.map((x, idx) => idx === slot ? cand : x));
          const k = keyOf(trial);
          if (seen.has(k) || !legal(trial)) continue;
          seen.add(k);
          const r = simBlocBossExact(trial, exactBoss, taste || 'atk', state.data, eng, 4);
          if (scOf(r) > scOf(bestR) + 1) { best = trial; bestR = r; }
        }
      }
      // 终审比对「爆发 Top3 居 1–3 号位」与原顺序，实测保留总伤/阶数严格更高的站位
      const ordered = orderTop3Burst(best);
      const simOrd = simBlocBossExact(ordered, exactBoss, taste || 'atk', state.data, eng, 8);
      const simRaw = simBlocBossExact(best, exactBoss, taste || 'atk', state.data, eng, 8);
      if (scOf(simOrd) >= scOf(simRaw)) { best = ordered; sim = simOrd; }
      else { sim = simRaw; }
    }
    return { team: best, scored, sim, bossId: exactBoss, top3Ordered: true };
  }
  async function runBlocBossOptimizer(ctxArg) {
    startRun();
    try {
      await ensureData();
      const ctx = ctxArg || blocBossContext();
      if (!ctx) { state.errors = ['无法识别能量方块Boss选择器']; state.busy = false; refreshUi(); return; }
      const save = requireSave();
      if (!save) return;
      const res = pickBlocBossTeam(ctx.bossId, ctx.taste, save, ctx.size);
      if (!res || !res.team.length) {
        state.errors = ['电脑中未找到可用候选宝可梦'];
      } else {
        state.bbTeam = res.team;
        state.bbKey = String(ctx.bossId || 'all') + ':' + ctx.taste;
        state.bbInfo = { bossId: ctx.bossId, taste: ctx.taste, sim: res.sim || null };
        setScores('bloc:' + state.bbKey, res.scored.map(c => ({
          uid: c.mon.uid, id: c.species.id, level: c.mon.level, shiny: !!c.mon.shiny, rank: c.mon.rank || 0, raw: c.bbRaw,
        })));
      }
    } catch (e) {
      logError('bloc boss optimizer: failed', e);
      state.errors = ['方块Boss优化器错误：' + e.message];
    }
    state.busy = false;
    refreshUi();
  }
  function mountBlocBossBox(ctx) {
    const key = String(ctx.bossId || 'all') + ':' + ctx.taste;
    const team = state.bbKey === key ? state.bbTeam : null;
    const sim = state.bbKey === key ? state.bbInfo?.sim : null;
    const rows = team && team.length ? pickCards(team, ctx.eventKey, 'bloc:' + key) : '';
    const bossLbl = ctx.bossId ? displayName(ctx.bossId) : '当日Boss（综合高DPS池）';
    const simLine = sim
      ? `<div class="pcopt-mut" style="color:#4ade80">🧊 150s 精确推演：预计推进 <b>第 ${sim.step.toFixed(1)} 阶</b> · 总伤 <b>${sim.dmg.toLocaleString()}</b>${sim.got || sim.rb ? `（约得 ${sim.got} 单色${sim.rb ? ' + ' + sim.rb + ' 彩虹' : ''}方块）` : ''}</div>`
      : '';
    const html = `
      <div class="rp-side"><h4>方块Boss优化器 2.0${state.busy ? '<span class="rt-n">计算中…</span>' : ''}</h4>
        ${rows || '<div class="pcopt-mut">点右上角「🧊 优化+」用 150s 精确模拟器算出最优 10 人队</div>'}
        ${simLine}
        <div class="pcopt-row" style="margin-top:4px">
          <button type="button" class="btn small" data-bb-apply ${team && team.length && !state.busy ? '' : 'disabled'}>⚡ 一键填入 10 人</button>
          <span class="pcopt-mut" style="font-size:11.5px">目标：<b>${esc(bossLbl)}</b> · 1–3号位已锁3大爆发(13次大招) · 不限神兽</span>
        </div>
        ${errLine()}
      </div>`;
    const sig = JSON.stringify([key, state.busy, team && team.map(t => t.mon.uid).join(','),
      sim && `${sim.step.toFixed(1)}:${sim.dmg}`,
      [...teamUidsNow(ctx.eventKey)].join(','), state.scores?.key === 'bloc:' + key ? state.scores.at : null, state.errors]);
    mountBlock(pickerHost(ctx.size), 'blocboss', sig, html, el => {
      bindCards(el);
      const bApp = el.querySelector('[data-bb-apply]');
      if (bApp) bApp.onclick = async () => {
        if (!state.bbTeam?.length) return;
        await applyToEventPicker(state.bbTeam);
        refreshUi();
      };
    }, { after: '.rp-side' });
  }
  async function runEliteLeagueOptimizer(ctxArg) {
    startRun();
    try {
      await ensureData();
      const ctx = ctxArg || eliteLeagueContext();
      if (!ctx) { state.errors = ['无法识别精英联盟选择器']; state.busy = false; refreshUi(); return; }
      const save = requireSave();
      if (!save) return;
      const started = Date.now();
      const cap = state.data.cfg?.MAX_LEVEL ?? 100;
      const plan = eliteLeaguePlan(state.data, ctx.regionKey, ctx.tier);
      const foes = eliteLeagueFoes(state.data, ctx.regionKey, ctx.tier);
      if (!plan.length || !foes.length) { state.errors = ['未找到该地区的精英联盟阵容数据']; state.busy = false; refreshUi(); return; }
      let cands = projectCandidates(state.engine, state.data, save, cap, { region: ctx.regionKey, branches: false, linkStash: false, eliteTier: ctx.tier });
      if (!cands.length) { state.errors = ['电脑中未找到候选宝可梦']; state.busy = false; refreshUi(); return; }
      if (state.fixOnlyHighLv) {
        const minLv = Math.min(cap, state.fixMinLv || 90);
        const high = cands.filter(c => (c.mon.level || 0) >= minLv);
        if (high.length >= ctx.size) cands = high;
      }
      const scored = scoreCandidates(state.engine, state.data, foes, cands, cap, true);
      rankCandidates(scored, state.preset);
      // 多样性候选池（Top 50：兼顾综合、全部 Mega、前 8 传说、高输出、高续航）
      const pool = [];
      const seenPool = new Set();
      const addPool = (arr, limit) => {
        let n = 0;
        for (const c of arr) {
          if (n >= limit || pool.length >= 50) break;
          if (seenPool.has(c.mon.uid)) continue;
          seenPool.add(c.mon.uid); pool.push(c); n++;
        }
      };
      addPool(scored, 28);
      addPool(scored.filter(c => isMegaSp(c.species, state.data)), 10);
      addPool(scored.filter(c => legendSp(c.species)), 8);
      addPool(scored.slice().sort((a, b) => b.avgDmg - a.avgDmg), 8);
      addPool(scored.slice().sort((a, b) => b.avgRounds - a.avgRounds), 8);

      const legOpts = { species: true, maxLegends: state.data.cfg?.ELITE?.LEGENDS ?? 1, maxMegas: 1 };
      const legal = team => isTeamLegal(team, state.data, legOpts);
      const scoreRes = r => (r.rate * 1e6) + r.avgCleared * 1000 - (r.avgBattles || 0) * 0.1;
      const keyOf = t => t.map(c => c.mon.uid).sort().join('|');
      let lastYield = Date.now();
      const yieldIfNeeded = async () => {
        const now = Date.now();
        if (now - lastYield >= 14) { await sleep(0); lastYield = Date.now(); }
      };
      const evalCache = new Map();
      let evaluated = 0;
      const simEval = async (t, runs) => {
        const k = keyOf(t);
        const hit = evalCache.get(k);
        if (hit && hit.runs >= runs) return hit;
        const r = simulateChapter(
          state.fixOnlyHighLv ? t : t.map(c => ({ ...c, mon: { ...c.mon, level: cap } })),
          plan, cap, runs
        );
        evaluated++;
        evalCache.set(k, r);
        await yieldIfNeeded();
        return r;
      };
      const fillSeed = (anchor, ordered) => {
        const out = anchor.slice();
        for (const c of ordered) {
          if (out.length >= ctx.size) break;
          if (out.some(x => x.mon.uid === c.mon.uid)) continue;
          if (legal(out.concat([c]))) out.push(c);
        }
        return out;
      };
      // 1. 多锚点起点（前 4 传说 × 前 3 Mega + 综合/纯攻/纯坦）
      const seedTeams = [];
      const seenSeed = new Set();
      const pushSeed = t => { if (t.length && legal(t) && !seenSeed.has(keyOf(t))) { seenSeed.add(keyOf(t)); seedTeams.push(t); } };
      pushSeed(fillSeed([], pool));
      pushSeed(fillSeed([], pool.slice().sort((a, b) => b.avgDmg - a.avgDmg)));
      pushSeed(fillSeed([], pool.slice().sort((a, b) => b.avgRounds - a.avgRounds)));
      const topLegs = pool.filter(c => legendSp(c.species)).slice(0, 4);
      const topMegas = pool.filter(c => isMegaSp(c.species, state.data)).slice(0, 3);
      for (const lg of topLegs) pushSeed(fillSeed([lg], pool));
      for (const mg of topMegas) pushSeed(fillSeed([mg], pool));
      for (let li = 0; li < Math.min(3, topLegs.length); li++) {
        for (let mi = 0; mi < Math.min(2, topMegas.length); mi++) {
          const p = [topLegs[li], topMegas[mi]];
          if (legal(p)) pushSeed(fillSeed(p, pool));
        }
      }

      const seedScored = [];
      for (const st of seedTeams) seedScored.push({ team: st, res: await simEval(st, 20) });
      seedScored.sort((a, b) => scoreRes(b.res) - scoreRes(a.res));
      const finalists = new Map();
      const rec = (t, r) => {
        const k = keyOf(t), prev = finalists.get(k);
        if (!prev || r.runs > prev.res.runs || (r.runs === prev.res.runs && scoreRes(r) > scoreRes(prev.res))) {
          finalists.set(k, { team: t.slice(), res: r });
        }
      };
      for (const s of seedScored.slice(0, 4)) rec(s.team, s.res);

      // 2. 双束 1-Swap 爬山（20 场初筛 + 48 场验真防噪声；首束已满 100% 时直接进入决赛提速）
      const climbEnd = started + 2400;
      let globalBest = seedScored[0]?.team.slice() || [];
      let globalBestRes = await simEval(globalBest, 48);
      rec(globalBest, globalBestRes);
      for (let bi = 0; bi < Math.min(2, seedScored.length) && Date.now() < climbEnd; bi++) {
        if (bi > 0 && globalBestRes.rate >= 0.999) break;
        let cur = seedScored[bi].team.slice();
        let curRes = await simEval(cur, 48);
        let pass = 0;
        while (Date.now() < climbEnd && pass < 3) {
          pass++;
          let improved = false;
          for (let slot = 0; slot < cur.length && Date.now() < climbEnd; slot++) {
            for (const cand of pool) {
              if (Date.now() >= climbEnd) break;
              if (cur.some(x => x.mon.uid === cand.mon.uid)) continue;
              const trial = cur.slice();
              trial[slot] = cand;
              const k = keyOf(trial);
              if (evalCache.has(k) || !legal(trial)) continue;
              const rQ = await simEval(trial, 20);
              if (rQ.rate >= curRes.rate - 0.06 && scoreRes(rQ) >= scoreRes(curRes) * 0.94) {
                const rM = await simEval(trial, 48);
                rec(trial, rM);
                if (scoreRes(rM) > scoreRes(curRes) + 1e-6) {
                  cur = trial; curRes = rM; improved = true;
                  if (scoreRes(rM) > scoreRes(globalBestRes) + 1e-6) { globalBest = cur.slice(); globalBestRes = rM; }
                }
              }
            }
          }
          if (!improved || curRes.rate >= 0.999) break;
        }
      }

      // 3. 成对 2-Swap（同步互换传说 + Mega；未满 100% 时全力冲破局部最优）
      const pairEnd = started + 3100;
      const legSlot = globalBest.findIndex(c => legendSp(c.species));
      const megaSlot = globalBest.findIndex(c => isMegaSp(c.species, state.data));
      if (globalBestRes.rate < 0.999 && legSlot >= 0 && megaSlot >= 0 && legSlot !== megaSlot) {
        for (let li = 0; li < Math.min(4, topLegs.length) && Date.now() < pairEnd; li++) {
          for (let mi = 0; mi < Math.min(3, topMegas.length) && Date.now() < pairEnd; mi++) {
            const trial = globalBest.slice();
            trial[legSlot] = topLegs[li];
            trial[megaSlot] = topMegas[mi];
            const k = keyOf(trial);
            if (evalCache.has(k) || !legal(trial)) continue;
            const rQ = await simEval(trial, 20);
            if (rQ.rate >= globalBestRes.rate - 0.05) {
              const rM = await simEval(trial, 48);
              rec(trial, rM);
              if (scoreRes(rM) > scoreRes(globalBestRes) + 1e-6) { globalBest = trial; globalBestRes = rM; }
            }
          }
        }
      }

      // 4. Top 决赛 120~160 场高精度定胜负（已 100% 稳过则 120 场速验 Top 3，拉锯关 160 场精验 Top 5）
      const finalRuns = globalBestRes.rate >= 0.98 ? 120 : 160;
      const topLimit = globalBestRes.rate >= 0.98 ? 3 : 5;
      const topList = [...finalists.values()].sort((a, b) => scoreRes(b.res) - scoreRes(a.res)).slice(0, topLimit);
      let winner = globalBest, winnerRes = await simEval(globalBest, finalRuns);
      for (const item of topList) {
        if (keyOf(item.team) === keyOf(winner)) continue;
        if (winnerRes.rate >= 0.999 && Date.now() - started > 3200) break;
        const r = await simEval(item.team, finalRuns);
        if (scoreRes(r) > scoreRes(winnerRes) + 1e-6) { winner = item.team; winnerRes = r; }
      }
      const tKey = ctx.regionKey + ':' + ctx.tier;
      state.elTeam = winner;
      state.elTeamKey = tKey;
      state.elSim = { ...winnerRes, runs: finalRuns, plan, projected: !state.fixOnlyHighLv, evaluated, ms: Date.now() - started, at: Date.now() };
      setScores('eliteLeague:' + tKey, scored.map(c => ({
        uid: c.mon.uid, id: c.species.id, level: c.mon.level, shiny: !!c.mon.shiny, rank: c.mon.rank || 0, raw: scoreFor(c, state.preset),
      })));
      log('info', 'elite league optimizer v2: done', { region: ctx.regionKey, tier: ctx.tier, rate: winnerRes.rate, evaluated, ms: Date.now() - started, team: winner.map(t => displayName(t.species.id)) });
    } catch (e) {
      logError('elite league optimizer: failed', e);
      state.errors = ['精英联盟优化器错误：' + e.message];
    }
    state.busy = false;
    refreshUi();
  }
  async function runEliteLeaguePickOdds(ctxArg) {
    startRun();
    try {
      await ensureData();
      const ctx = ctxArg || eliteLeagueContext();
      if (!ctx) { state.errors = ['无法识别精英联盟选择器']; state.busy = false; refreshUi(); return; }
      const uids = pickerTeamUids(ctx.eventKey);
      if (!uids.length) { state.errors = ['请先把宝可梦拖进上方的精英联盟队伍槽位']; state.busy = false; refreshUi(); return; }
      const cap = state.data.cfg?.MAX_LEVEL ?? 100;
      const plan = eliteLeaguePlan(state.data, ctx.regionKey, ctx.tier);
      const { cands, left } = pickRosterCands(uids, cap, { eliteTier: ctx.tier });
      if (!cands.length) { state.errors = ['选中的宝可梦无法参战']; state.busy = false; refreshUi(); return; }
      const sim = simulateChapter(cands, plan, cap, PICK_RUNS);
      state.elPickSim = { ...sim, runs: PICK_RUNS, plan, key: ctx.regionKey + ':' + ctx.tier, count: cands.length, left: left || [], at: Date.now() };
      state.errors = [];
    } catch (e) {
      logError('elite league pick odds: failed', e);
      state.errors = ['精英联盟测算错误：' + e.message];
    }
    state.busy = false;
    refreshUi();
  }
  function mountEliteLeagueBox(ctx) {
    const tKey = ctx.regionKey + ':' + ctx.tier;
    const plan = state.data ? eliteLeaguePlan(state.data, ctx.regionKey, ctx.tier) : [];
    const team = state.elTeamKey === tKey ? state.elTeam : null;
    const sim = state.elTeamKey === tKey ? state.elSim : null;
    const psim = state.elPickSim?.key === tKey ? state.elPickSim : null;
    const rows = team && team.length ? pickCards(team, ctx.eventKey, 'eliteLeague:' + tKey) : '';
    const regOpts = (state.data?.regions || []).map(r =>
      `<option value="${esc(r.key)}" ${r.key === ctx.regionKey ? 'selected' : ''}>${esc(capText(r.key))}</option>`).join('');
    const tierOpts = [1, 2, 3, 4, 5].map(t =>
      `<option value="${t}" ${t === ctx.tier ? 'selected' : ''}>精英 ${ELITE_ROMAN[t]}</option>`).join('');
    const simLine = sim
      ? `<div class="pcopt-mut">优化 2.0 结果（${sim.runs || 160} 场${sim.projected ? ' · 按 Lv.100 投影' : ''}${sim.evaluated ? ` · ${sim.ms || 0}ms 评估 ${sim.evaluated} 队` : ''}）：通关率 <b>${Math.round((sim.rate || 0) * 1000) / 10}%</b> · 平均推进 ${(sim.avgCleared || 0).toFixed(2)}/${plan.length} 场 · ${summarizeEliteLeagueSim(sim, sim.plan || plan)}</div>`
      : '';
    const pickLine = psim
      ? `<div class="pcopt-mut">当前选中 ${psim.count} 只（${psim.runs || PICK_RUNS} 场估算）：通关率 <b>${Math.round((psim.rate || 0) * 1000) / 10}%</b> · 平均推进 ${(psim.avgCleared || 0).toFixed(2)}/${plan.length} 场 · ${summarizeEliteLeagueSim(psim, psim.plan || plan)}</div>`
      : '';
    const html = `
      <div class="rp-side"><h4>精英联盟优化器${state.busy ? '<span class="rt-n">计算中…</span>' : ''}</h4>
        <div class="pcopt-row" style="gap:8px;flex-wrap:wrap;margin-bottom:6px;align-items:center">
          <select data-act="el-reg" style="padding:2px 6px;border-radius:4px">${regOpts}</select>
          <select data-act="el-tier" style="padding:2px 6px;border-radius:4px">${tierOpts}</select>
          <label style="display:inline-flex;align-items:center;gap:4px;font-size:12px;cursor:pointer" title="取消勾选后会将全箱宝可梦按 Lv.100 投影参与筛选，方便找出值得喂糖拉满的低级胚子">
            <input type="checkbox" data-act="el-highlv" ${state.fixOnlyHighLv ? 'checked' : ''}> 仅用现成主力(Lv.≥${state.fixMinLv || 90})
          </label>
          <button class="btn small" data-act="el-opt" ${state.busy ? 'disabled' : ''}>✨ 优化+</button>
          <button class="btn small ghost" data-act="el-odds" ${state.busy ? 'disabled' : ''}>📊 选中阵容测算</button>
          <button class="btn small ghost" data-act="el-whatif" ${state.busy ? 'disabled' : ''} title="用你当前背包真实宝石和能量方块库存，测算队内每只 +1阶 或喂满单向+20%口味的胜率增量">📈 升阶/方块收益</button>
        </div>
        ${rows || '<div class="pcopt-mut">点「✨ 优化+」自动按 1 神兽 / 1 Mega / 互斥规则计算 5 连战最优队；或先拖入队伍再点「📊 选中阵容测算」。</div>'}
        ${simLine}
        ${pickLine}
        ${renderWhatIfHtml('eliteLeague:' + tKey)}
        <div class="pcopt-mut">${esc(capText(ctx.regionKey))} · 精英 ${ELITE_ROMAN[ctx.tier]} · Lv.${state.data?.cfg?.MAX_LEVEL ?? 100} 无回血 ${plan.length} 连战（${plan.map(p => esc(p.label)).join(' → ')}）· 抗异常状态</div>
        ${errLine()}
      </div>`;
    const sig = JSON.stringify([tKey, state.busy, state.fixOnlyHighLv, state.fixStrictRules,
      team && team.map(t => t.mon.uid).join(','),
      sim?.at || 0, psim?.at || 0, state.tbWhatIf?.key === 'eliteLeague:' + tKey ? state.tbWhatIf.at : 0,
      [...teamUidsNow(ctx.eventKey)].join(','), state.scores?.key === 'eliteLeague:' + tKey ? state.scores.at : null, state.errors]);
    mountBlock(pickerHost(ctx.size), 'eliteleague', sig, html, el => {
      bindCards(el);
      const rs = el.querySelector('[data-act="el-reg"]');
      if (rs) rs.onchange = () => { state.elRegion = rs.value; refreshUi(); };
      const ts = el.querySelector('[data-act="el-tier"]');
      if (ts) ts.onchange = () => { state.elTier = +ts.value; refreshUi(); };
      const cb = el.querySelector('[data-act="el-highlv"]');
      if (cb) cb.onchange = () => {
        state.fixOnlyHighLv = cb.checked;
        try { localStorage.setItem('pcopt-fix-highlv', cb.checked ? '1' : '0'); } catch {}
        refreshUi();
      };
      const bo = el.querySelector('[data-act="el-opt"]');
      if (bo) bo.onclick = () => runEliteLeagueOptimizer(ctx);
      const bd = el.querySelector('[data-act="el-odds"]');
      if (bd) bd.onclick = () => runEliteLeaguePickOdds(ctx);
      const bw = el.querySelector('[data-act="el-whatif"]');
      if (bw) bw.onclick = () => runWhatIfSim('eliteLeague', ctx);
    }, { after: '.rp-side' });
  }
  async function runLegendOptimizer() {
    startRun();
    log('info', 'legend optimizer: start', { region: state.legRegion, boss: state.legBoss, tier: state.legTier });
    try {
      await ensureData();
      const zone = legendZone();
      if (!zone) { state.errors = ['未找到首领区域']; state.busy = false; refreshUi(); return; }
      const save = requireSave();
      if (!save) return;
      await sleep(0);                                   // let "working…" paint before the heavy part
      const cands = legendCandidates(zone, state.legTier);
      const greedy = pickLegendTeam(cands, zone, state.legTier, state.engine, state.data);
      await sleep(0);
      const refined = refineLegendTeam(greedy, cands, zone, state.legTier, state.engine, state.data, 1600, state.optGoal || 'smart');
      state.legTeam = refined.team;
      state.legMeta = { key: zone.id + ':' + state.legTier, evaluated: refined.evaluated || 0, ms: refined.ms || 0 };
      if (cands.length) {
        const sb = legendBoss(zone, state.legTier, refined.team.length ? refined.team : cands.slice(0, 6), state.engine, state.data);
        if (sb) {
          setScores('legend:' + zone.id + ':' + state.legTier, cands.map(c => {
            const p = legendParts(c, sb, state.legTier, state.engine, state.data);
            return { uid: c.mon.uid, id: c.species.id, level: c.mon.level, shiny: !!c.mon.shiny, rank: c.mon.rank || 0, raw: p.value + p.dot };
          }));
        }
      }
      await sleep(0);
      state.legTeamKey = zone.id + ':' + state.legTier;
      log(refined.gain > 0.001 ? 'info' : 'debug', 'legend refine v2: ' + (refined.gain > 0.001 ? '+' + Math.round(refined.gain * 100) + '%' : 'unchanged'), { gain: refined.gain, evaluated: refined.evaluated, ms: refined.ms });
      state.legOdds = state.legTeam.length
        ? legendOdds(zone, state.legTier, state.legTeam, state.engine, state.data, save, 240)
        : null;
      if (state.legOdds) state.legOdds.key = zone.id + ':' + state.legTier;
      if (state.legOdds && state.legMraid) {
        const so = legendOdds({ ...zone, shiny: true }, state.legTier, state.legTeam, state.engine, state.data, save, 200);
        if (so) { state.legOdds.sWinChance = so.winChance; state.legOdds.sRounds = so.rounds; }
      }
      if (!state.legTeam.length) state.errors = ['电脑中没有 100 级候选宝可梦'];
      log('info', 'legend optimizer: done', {
        boss: displayName(zone.id), tier: state.legTier,
        team: state.legTeam.map(t => displayName(t.species.id)),
        odds: state.legOdds && { win: state.legOdds.winChance, rounds: state.legOdds.rounds, catch: state.legOdds.pCatch },
      });
    } catch (e) {
      logError('legend optimizer: failed', e);
      state.errors = ['神兽优化器错误：' + e.message];
    }
    state.busy = false;
    refreshUi();
  }
  function legendCandidates(zone, tier) {
    const save = readSave();
    if (!save || !state.engine) return [];
    const effTier = (zone?.mega && !tier) ? 1 : (+tier || 0);
    const level = effTier ? state.data.cfg.MAX_LEVEL : (zone.level ?? state.data.cfg.MAX_LEVEL);
    const onlyMax = state.legOnlyMaxLv !== false;
    return projectCandidates(state.engine, state.data, save, level, {
      ...(zone?.region ? { region: zone.region } : { anyRegion: true }), branches: false, eliteTier: effTier, noHpBoost: !zone?.mch
    })
      .filter(c => !onlyMax || c.mon.level >= state.data.cfg.MAX_LEVEL)
      .map(c => ({ ...c, hpCur: c.hp }));
  }
  async function runCandyPlan(uid) {
    if (state.busy) return;
    try {
      await ensureData();
      const save = readSave();
      const mon = save && monByUid(save, uid);
      if (!state.data || !mon) { log('warn', 'candy: no mon for this popup', { uid }); return; }
      const plan = planCandies(state.data, save, mon);
      state.candy = { uid, plan, done: null };
      log('info', 'candy: plan', {
        mon: displayName(mon.id), level: mon.level, cap: plan.cap, capped: plan.capped,
        reachable: plan.reachable, wasteXp: plan.wasteXp, missingXp: plan.missingXp,
        mode: plan.mode, clicks: plan.clicks, steps: plan.steps,
      });
    } finally {
      refreshUi();
    }
  }
  const itemCount = (save, id) => Math.max(0, Math.floor(+(save?.items?.[id] || 0)));
  function candyButton(candies, id) {
    const btns = [...candies.querySelectorAll('.dc-candy')];
    const hit = btns.find(b => (b.querySelector('img')?.getAttribute('src') || '').includes(id));
    if (hit) return hit;
    const order = [...Object.keys(state.data?.cfg?.EXP_CANDIES || {}), 'rare-candy'];
    return btns[order.indexOf(id)] || null;
  }
  async function applyCandyPlan(plan, uid) {
    if (state.busy || !plan?.trace?.length) return { ok: false, applied: 0, error: '没有可应用的计划' };
    const summary = { ok: false, applied: 0, level: null, error: null };
    state.busy = true;
    state.candy = { uid, plan, done: null };
    refreshUi();
    log('info', 'candy: apply start', { uid, steps: plan.trace.length, wasteXp: plan.wasteXp });
    try {
      const startSave = readSave();
      const start = startSave && monByUid(startSave, uid);
      if (!start) summary.error = '找不到宝可梦：无法应用计划';
      else if (plan.from && (start.level !== plan.from.level || Math.round(start.xp || 0) !== Math.round(plan.from.xp))) {
        summary.error = `宝可梦在计划计算后发生了变化（当前 Lv. ${start.level}、${Math.round(start.xp || 0)} XP，计划为 Lv. ${plan.from.level}、${plan.from.xp} XP）`;
      }
      for (let i = 0; i < plan.trace.length && !summary.error; i++) {
        const step = plan.trace[i];
        let save = readSave();
        let mon = save && monByUid(save, uid);
        if (!mon) { summary.error = '弹窗已关闭：找不到宝可梦'; break; }
        if (mon.level >= plan.cap) break;     // the game is capped: nothing left to spend
        let candies = document.querySelector('.dexcard-modal .dc-candies');
        if (!candies) { await sleep(600); candies = document.querySelector('.dexcard-modal .dc-candies'); }
        if (!candies) { summary.error = '弹窗已关闭'; break; }
        if (state.lastMonUid != null && String(state.lastMonUid) !== String(uid)) {
          summary.error = '已打开另一只宝可梦'; break;
        }
        const btn = candyButton(candies, step.id);
        if (!btn) { summary.error = displayItem(step.id) + ' 未找到'; break; }
        if (btn.disabled) { summary.error = btn.title || displayItem(step.id) + ' 已禁用'; break; }
        const before = itemCount(save, step.id);
        btn.click();
        await sleep(500);
        const after = readSave();
        const got = after && monByUid(after, uid);
        if (!got || itemCount(after, step.id) !== before - 1) {
          summary.error = `第 ${i + 1} 步不同步（${displayItem(step.id)}）：${before} → ${itemCount(after, step.id)}`;
          break;
        }
        if (got.level !== step.level || Math.round(got.xp || 0) !== Math.round(step.xp)) {
          summary.error = `第 ${i + 1} 步不同步：预期 Lv. ${step.level}（${Math.round(step.xp)} XP），游戏为 Lv. ${got.level}（${Math.round(got.xp || 0)} XP）`;
          break;
        }
        summary.applied = i + 1;
      }
      summary.ok = !summary.error;
      const end = readSave();
      summary.level = (end && monByUid(end, uid)?.level) ?? null;
    } finally {
      state.busy = false;
      state.candy = {
        uid, plan,
        done: {
          ok: summary.ok,
          text: summary.error
            ? `已应用 ${summary.applied} 颗糖果 · ${summary.error}`
            : `计划已应用：${summary.applied} 颗糖果 · Lv. ${summary.level} · 上限 ${plan.cap}`,
        },
      };
      log(summary.ok ? 'info' : 'warn', 'candy: apply ' + (summary.ok ? 'done' : 'stopped'),
        { uid, applied: summary.applied, level: summary.level, wasteXp: plan.wasteXp, error: summary.error });
      refreshUi();
    }
    return summary;
  }
  async function applyTeamFromPanel(team, picker = false) {
    team = team || state.team;
    if (!team || !team.length) return;
    state.busy = true; refreshUi();
    log('info', 'panel: apply team', { mons: team.length, picker });
    const res = picker ? { ok: true, done: await applyToEventPicker(team) } : await applyTeam(team);
    state.busy = false;
    state.waiting = null;
    if (!res.ok) { log('error', 'panel: apply failed', res.error); state.errors = ['应用失败：' + res.error]; }
    else if (res.failed) { state.errors = [`应用完成：放入 ${res.done ?? 0} 只，${res.failed} 只未能放入（控制台有明细）`]; log('warn', 'panel: apply partial', res); }
    else log('info', 'panel: apply done', { placed: res.done ?? 0, picker });
    refreshUi();
  }

  /* ===== 12. 挂机稳定中心 & 助手工具箱（精简融合版） ===== */
  const TB_GEM_TIERS = ['常见', '少见', '稀有', '传说', '至尊'];
  const tbNowTime = () => {
    const d = new Date(), p = n => String(n).padStart(2, '0');
    return p(d.getHours()) + ':' + p(d.getMinutes()) + ':' + p(d.getSeconds());
  };
  function tbAddLog(msg) {
    const line = '[' + tbNowTime() + '] ' + msg;
    state.tbLogs.unshift(line);
    if (state.tbLogs.length > 16) state.tbLogs.length = 16;
    state.tbNote = msg;
    log('info', 'tb: ' + msg);
  }
  const tbIsCaught = (save, id) => {
    const n = +id;
    if (save?.dex?.[n] || (save?.mons || []).some(m => +m.id === n)) return true;
    if (n > 0 && n <= 999) {
      for (const k of Object.keys(save?.dex || {})) {
        if (save.dex[k] && Math.floor(+k / 100) === n) return true;
      }
    }
    return false;
  };
  const tbSaveQueue = () => { try { localStorage.setItem('pcopt-leg-queue', JSON.stringify(state.tbLegQueue)); } catch {} };
  const tbSaveLegRunning = () => { try { localStorage.setItem('pcopt-leg-running', state.tbLegRunning ? '1' : '0'); } catch {} };
  const tbVisible = el => !!(el && el.offsetParent !== null && el.getBoundingClientRect().width > 0);
  const tbClickable = el => tbVisible(el) && !el.disabled;
  const tbOnAdv = () => !!document.querySelector('#screen-adventure.active');
  const tbIdleMs = () => Date.now() - (state.tbLastUserAt || 0);

  async function tbWaitFor(fn, timeoutMs = 3000, stepMs = 100) {
    const end = Date.now() + timeoutMs;
    while (Date.now() < end) {
      try { const v = fn(); if (v) return v; } catch {}
      await sleep(stepMs);
    }
    return null;
  }

  function tbPlayBeep() {
    if (!state.tbLegBeep) return;
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      const ctx = new AC(), osc = ctx.createOscillator(), g = ctx.createGain();
      osc.type = 'sine'; osc.frequency.value = 880;
      g.gain.setValueAtTime(0.06, ctx.currentTime);
      g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.25);
      osc.connect(g); g.connect(ctx.destination);
      osc.start(); osc.stop(ctx.currentTime + 0.26);
      setTimeout(() => { try { ctx.close(); } catch {} }, 400);
    } catch {}
  }

  function tbCloseDialog(rootEl) {
    const dcClose = (rootEl && rootEl.querySelector('.dc-x')) || document.querySelector('#modal-root.open button.dc-x, .dexcard.mon-card button.dc-x');
    if (dcClose && tbClickable(dcClose)) { dcClose.click(); return true; }
    if (rootEl) {
      for (const b of rootEl.querySelectorAll('button')) {
        if (!tbClickable(b)) continue;
        const t = (b.textContent || '').trim(), aria = (b.getAttribute('aria-label') || '').toLowerCase();
        if (t === '×' || t === '✕' || t === 'X' || aria.includes('close') || aria.includes('关闭') || aria.includes('fermer') || b.classList.contains('close')) {
          b.click(); return true;
        }
      }
    }
    const mr = document.querySelector('#modal-root.open');
    if (mr) { mr.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true })); return true; }
    return false;
  }

  async function tbGoAdventure() {
    const stuck = document.querySelector('#modal-root.open .mon-card');
    if (stuck) { tbCloseDialog(stuck); await sleep(120); }
    const trigger = document.querySelector('#side-chapter') || document.querySelector('#tabs button[data-screen="adventure"]');
    if (trigger) {
      trigger.click();
      return !!(await tbWaitFor(tbOnAdv, 2500, 100));
    }
    return tbOnAdv();
  }

  // 全局异步操作互斥锁（自带超时防死锁保护，杜绝多任务互抢屏幕）
  async function tbWithLock(label, fn, timeoutMs = 30000) {
    if (state.tbLock || state.busy) return false;
    state.tbLock = label;
    state.tbLockSince = Date.now();
    let timer = null;
    try {
      await Promise.race([
        Promise.resolve().then(fn),
        new Promise((_, rej) => { timer = setTimeout(() => rej(new Error('操作超时(' + Math.round(timeoutMs / 1000) + 's)')), timeoutMs); })
      ]);
      return true;
    } catch (e) {
      tbAddLog('⚠️ ' + label + '失败：' + (e?.message || e));
      return false;
    } finally {
      if (timer) clearTimeout(timer);
      state.tbLock = '';
      state.tbLockSince = 0;
      refreshUi();
    }
  }

  const tbHasGoldenRazz = (save) => {
    const now = Date.now();
    for (const b of Object.values(save?.buffs || {})) {
      if (b && b.until > now && /golden-razz/i.test(String(b.key || ''))) return true;
    }
    const stack = document.querySelector('#buff-stack');
    if (stack && /golden-razz|金色蔓莓|framby dor/i.test(((stack.innerHTML || '') + ' ' + (stack.textContent || '')).toLowerCase())) return true;
    return false;
  };

  // 全场景安全弹窗 + 过场动画 + 战斗页 15s 残留资料卡自愈
  function tbTryDismissPopups() {
    if (!state.tbAutoDismiss || state.busy || state.tbLock) return false;
    const fx = document.querySelector('.rc-fx');
    if (fx && tbVisible(fx)) {
      const tap = fx.querySelector('.rc-tap');
      if (tap && tbVisible(tap)) {
        fx.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, pointerId: 1 }));
        fx.click();
        tbAddLog('自动跳过进化/过场动画');
        return true;
      }
    }
    const modalRoot = document.querySelector('#modal-root.open');
    if (modalRoot && tbVisible(modalRoot)) {
      const txt = (modalRoot.textContent || '').trim();
      const SAFE_RE = /^(继续|明白了|知道了|收到|领取|收下|太棒了[!！]?|太好了[!！]?|好耶[!！]?|确定|关闭|continue|continuer|super\s*!?|awesome!?|great!?|claim|ok|close)$/i;
      const DANGER_RE = /删除|移除|放生|取回|收回|放弃|退出|停止|重抽|解绑|进化|evolve|évoluer|remove|delete|release|quit|abandon|reroll|reprendre|supprimer/i;
      const sensitive = !!modalRoot.querySelector('.fr-card, .fr-head, [data-fr-del], [data-fr-remove]')
        || /删除好友|移除好友|放生|取回超级石|登录|账号|密码|错误|重连|remove friend|delete friend|sign in|login|error|reload/i.test(txt);
      if (!sensitive) {
        const soloBtn = modalRoot.querySelector('.modal-actions.solo > button');
        if (soloBtn && tbClickable(soloBtn)) {
          const bt = (soloBtn.textContent || '').trim();
          if (SAFE_RE.test(bt) && !DANGER_RE.test(bt)) { soloBtn.click(); tbAddLog('关闭通知弹窗「' + bt + '」'); return true; }
        }
        for (const b of modalRoot.querySelectorAll('.modal-actions button, .dexcard button')) {
          if (!tbClickable(b)) continue;
          const bt = (b.textContent || '').trim();
          if (DANGER_RE.test(bt)) continue;
          if (/^(继续|明白了|太棒了[!！]?|太好了[!！]?|好耶[!！]?|continue|continuer|super\s*!?|awesome!?|great!?)$/i.test(bt)) {
            b.click(); tbAddLog('关闭弹窗「' + bt + '」'); return true;
          }
        }
      }
    }
    // 战斗页用户空闲 >= 15s 时，清理残留宝可梦资料卡遮罩
    if (tbOnAdv() && tbIdleMs() >= 15000) {
      const stuckMon = document.querySelector('#modal-root.open .mon-card');
      if (stuckMon && tbVisible(stuckMon)) {
        tbCloseDialog(stuckMon);
        tbAddLog('自动清理战斗页残留资料卡');
        return true;
      }
    }
    // 兜底清理「欢迎回来 / 新宝可梦」通用弹窗
    for (const box of document.querySelectorAll('[role="dialog"], .modal, .overlay, .dexcard.mon-card')) {
      if (!tbVisible(box) || box.closest('[data-pcopt]')) continue;
      if (/^(chroma|candy|tower|pc-assistant)-root$/.test(box.id || '')) continue;
      if (box.classList.contains('mon-card') && !tbOnAdv()) continue;
      const text = (box.textContent || '').trim();
      if (!/欢迎回来|welcome back|bon retour|新宝可梦|新的宝可梦|new pok|nouveau pok/i.test(text) && !box.classList.contains('dexcard')) continue;
      for (const b of box.querySelectorAll('button')) {
        if (!tbClickable(b)) continue;
        const bt = (b.textContent || '').trim();
        if (/^(继续|确定|好的|明白了|continue|ok|continuer)$/i.test(bt)) {
          b.click(); tbAddLog('自动确认「' + bt + '」'); return true;
        }
      }
    }
    return false;
  }

  function tbGemReadable(gems) {
    const out = {};
    for (const [k, v] of Object.entries(gems || {})) {
      if (!v) continue;
      const [type, lv] = k.split(':');
      const tZh = (typeof ZH_TYPES !== 'undefined' && ZH_TYPES[type]) || type;
      const tierZh = TB_GEM_TIERS[+lv] || ('档' + lv);
      out[tierZh] = out[tierZh] || {};
      out[tierZh][tZh] = v;
    }
    return out;
  }

  function buildFullBoxSnapshot(save = readSave(), data = state.data) {
    if (!save) return null;
    const dexMap = save.dex || {};
    const byUid = Object.fromEntries((save.mons || []).map(m => [String(m.uid), m]));
    const fmt = m => ({ id: m.id, lv: m.level, r: m.rank || 0, sh: m.shiny ? 1 : 0 });
    const isLeg = id => !!data?.species?.[id]?.legendary || !!data?.species?.[id]?.mythical;
    const team = (save.team || []).map(u => byUid[String(u)]).filter(Boolean).map(fmt);
    const ranked = (save.mons || []).filter(m => (m.rank || 0) > 0).sort((a, b) => (b.rank || 0) - (a.rank || 0) || b.level - a.level).map(fmt);
    const megas = (save.mons || []).filter(m => isMegaSp(data?.species?.[m.id] || { id: m.id }, data)).map(fmt);
    const shinies = (save.mons || []).filter(m => !!m.shiny).map(fmt);
    const top = (save.mons || [])
      .filter(m => m.level >= 75 || (m.rank || 0) > 0 || m.shiny || m.id >= 70000 || isLeg(m.id))
      .sort((a, b) => (b.rank || 0) - (a.rank || 0) || b.level - a.level || a.id - b.id)
      .slice(0, 260).map(fmt);
    const missingDexByRegion = {}, missingLegendaries = [];
    let dexTotal = 0, dexCount = 0;
    if (data?.regions && data?.species) {
      for (const r of data.regions) {
        if (!r.dex) continue;
        const miss = []; let have = 0, total = 0;
        for (let id = r.dex[0]; id <= r.dex[1]; id++) {
          if (!data.species[id]) continue;
          total++; dexTotal++;
          if (dexMap[id]) { have++; dexCount++; }
          else {
            const label = displayName(id);
            miss.push(id + ':' + label);
            if (isLeg(id)) missingLegendaries.push(id + ':' + label);
          }
        }
        missingDexByRegion[r.key] = { zh: capText(r.key), have, total, missing: miss };
      }
    }
    const megaReady = {}, megaUsed = {};
    for (const bag of ['g', 's']) {
      for (const [k, v] of Object.entries(save.mega?.[bag] || {})) {
        if (Array.isArray(v)) {
          if (+v[0] > 0) megaReady[bag + ':' + k] = +v[0];
          if (+v[1] > 0) megaUsed[bag + ':' + k] = +v[1];
        }
      }
    }
    const keepItems = {};
    for (const [k, v] of Object.entries(save.items || {})) {
      if (v > 0 && /candy|razz|splicer|orb|stone|glass|gracidea|drive|bell|ticket|cell|taste|shard/i.test(k)) keepItems[k] = v;
    }
    const url = bundleUrl();
    const rawGems = save.under?.gems || save.gems || {};
    return {
      bundle: url ? url.split('/').pop() : '',
      exportedAt: new Date().toISOString(),
      dexCount: data?.regions ? dexCount : Object.keys(dexMap).filter(k => dexMap[k]).length,
      dexTotal,
      lv100Count: (save.mons || []).filter(m => m.level >= 100).length,
      shinyCount: shinies.length,
      team, ranked, megas, shinies, top,
      missingDexByRegion, missingLegendaries,
      gems: rawGems, gemsReadable: tbGemReadable(rawGems),
      elite: save.elite || {}, eliteLeague: save.eliteLeague || {},
      megaStones: { ready: megaReady, used: megaUsed },
      underground: { best: save.under?.best || 0, slots: (save.under?.slots || []).length, shards: save.items?.['event-shard'] || 0, sentToday: save.under?.sent || 0 },
      items: keepItems,
    };
  }

  function computeMissingDexPlan(save = readSave(), data = state.data, onlyNow = true, at = Date.now()) {
    if (!save || !data?.regions || !data?.chapters) return { regions: [], items: [], totalMissing: 0 };
    const dexMap = save.dex || {}, unlocked = save.adv?.unlocked ?? 0;
    const formCaught = new Set();
    for (const k of Object.keys(dexMap)) {
      if (!dexMap[k]) continue;
      const n = +k;
      if (n > 1000 && n < 70000) formCaught.add(Math.floor(n / 100));
    }
    const regions = [], missSet = new Set();
    for (const r of data.regions) {
      if (!r.dex) continue;
      let have = 0, total = 0;
      for (let id = r.dex[0]; id <= r.dex[1]; id++) {
        if (!data.species[id]) continue;
        total++;
        if (dexMap[id] || formCaught.has(id)) have++; else missSet.add(id);
      }
      regions.push({ key: r.key, zh: capText(r.key), have, total, miss: total - have });
    }
    const bestSpot = new Map();
    const curPhase = typeof daytimePhase === 'function' ? daytimePhase(data, at) : null;
    for (let ch = 0; ch < data.chapters.length; ch++) {
      if (ch > unlocked) continue;
      const c = data.chapters[ch], reg = regionOf(data, ch);
      for (const st of c?.steps || []) {
        if (!st?.wild || !st.areas?.length) continue;
        try {
          const pool = spawnPool(data, st.areas, save, { ...st, ch }, ch, at);
          let totalW = 0;
          for (const row of pool.values()) totalW += row.w || 0;
          if (totalW <= 0) continue;
          for (const row of pool.values()) {
            const id = Number(row.id);
            if (!missSet.has(id)) continue;
            const share = (row.w || 0) / totalW;
            const prev = bestSpot.get(id);
            if (!prev || share > prev.share) {
              bestSpot.set(id, {
                id, name: displayName(id), regZh: reg ? capText(reg.key) : '',
                ch, chapLabel: zhChapterName(c.name || ''), zone: zhZoneName(st.name || st.areas[0] || ''),
                share, cond: curPhase || '',
              });
            }
          }
        } catch {}
      }
    }
    const items = [];
    for (const id of [...missSet].sort((a, b) => a - b)) {
      const sp = data.species[id], spot = bestSpot.get(id) || null;
      if (onlyNow && !spot) continue;
      items.push({ id, name: displayName(id), legend: legendSp(sp), spot });
    }
    items.sort((a, b) => (b.spot?.share || 0) - (a.spot?.share || 0) || a.id - b.id);
    return { regions, items, totalMissing: missSet.size };
  }

  async function tbCopyText(text, okMsg) {
    try { await navigator.clipboard.writeText(text); tbAddLog(okMsg); }
    catch {
      const ta = document.createElement('textarea');
      ta.value = text; ta.style.cssText = 'position:fixed;left:-9999px';
      document.body.appendChild(ta); ta.select();
      try { document.execCommand('copy'); tbAddLog(okMsg); } catch { tbAddLog('复制失败，请点下载 JSON'); }
      ta.remove();
    }
    refreshUi();
  }

  function tbDownloadJson(obj, filename) {
    const blob = new Blob([JSON.stringify(obj, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = filename;
    document.body.appendChild(a); a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
    tbAddLog('已下载 ' + filename);
    refreshUi();
  }

  // 与游戏本体一致的巴黎时间 8 天月相周期（full=[0,1], new=[4,5]）
  function tbMoonPhase(now = Date.now()) {
    try {
      const fmtP = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit' });
      const parts = Object.fromEntries(fmtP.formatToParts(now - 288e5).map(x => [x.type, x.value]));
      const day = ((Math.floor(Date.UTC(+parts.year, +parts.month - 1, +parts.day) / 864e5) % 8) + 8) % 8;
      return (day === 0 || day === 1) ? 'full' : (day === 4 || day === 5) ? 'new' : day < 4 ? 'wane' : 'wax';
    } catch { return 'wax'; }
  }

  // 纯内存预判传说洞窟当前是否处于开放窗口（避免为夜间/新月/未开门洞窟每90s切去进度页打断挂机）
  function tbLegendZoneOpenNow(zone, save, now = Date.now()) {
    if (!zone) return { ok: false, why: '未知洞窟' };
    if (zone.wb) return { ok: false, why: '世界Boss请从活动页进入' };
    const isNight = gameNight(state.data, save, now);
    if (zone.when === 'day' && isNight) return { ok: false, why: '仅白天开放(08:00–19:59)' };
    if (zone.when === 'night' && !isNight) return { ok: false, why: '仅夜晚开放(20:00–07:59)' };
    if (zone.moon) {
      if (!isNight) return { ok: false, why: (zone.moon === 'new' ? '新月' : '满月') + '夜晚限定' };
      const ph = tbMoonPhase(now);
      if (ph !== zone.moon) return { ok: false, why: '当前非' + (zone.moon === 'new' ? '新月🌑' : '满月🌕') };
    }
    const doorKey = (zone.cond?.kind === 'door' && zone.cond.key)
      || ({ 377: 'regirock', 378: 'regice', 379: 'registeel', 486: 'regigigas', 645: 'landorus', 647: 'keldeo' })[+zone.id];
    if (doorKey && !save?.zoneDoors?.[doorKey]) {
      return { ok: false, why: '谜题门尚未开启' };
    }
    return { ok: true, why: '' };
  }

  // 针对指定传说/超级团战 Boss 自动搜索「稳赢+最速」6人最优队（已接入 2.0 多锚点束搜索 + CRN 2-Swap，带 5 分钟缓存）
  function tbPickFastStableLegendTeam(zone, save, tier = 0) {
    if (!zone || !save || !state.engine || !state.data) return null;
    const away = awayUids(save);
    const cacheSig = zone.id + ':' + tier + ':' + (zone.shiny ? 1 : 0) + ':' + (save.mons || []).length + ':' + away.size + ':' + (save.under?.gemsSpent || 0);
    const cached = state.tbLegOptCache?.[cacheSig];
    if (cached && Date.now() - cached.at < 300e3) return cached;
    const cands = legendCandidates(zone, tier);
    if (!cands.length) return null;
    const greedy = pickLegendTeam(cands, zone, tier, state.engine, state.data);
    const refined = refineLegendTeam(greedy, cands, zone, tier, state.engine, state.data, 480, 'smart');
    const bestTeam = refined.team?.length ? refined.team : greedy;
    const crn = refined.crn || legendEvalCRN(bestTeam, zone, tier, state.engine, state.data, 120);
    const avgR = crn.winRate > 0 ? crn.avgWinRounds : crn.avgRounds;
    const res = {
      at: Date.now(),
      team: bestTeam,
      uids: bestTeam.map(c => String(c.mon.uid)),
      names: bestTeam.map(c => displayName(c.species.id)),
      win: crn.winRate ?? 0,
      rounds: Math.round(avgR || 0),
      secPerTry: Math.round((avgR || 0) * 3)
    };
    (state.tbLegOptCache ||= {})[cacheSig] = res;
    return res;
  }

  async function tbOptimizeQueueHead() {
    const save = readSave();
    if (!save || !state.legends?.zones?.length || !state.engine) { tbAddLog('数据未就绪'); refreshUi(); return; }
    const nextId = state.tbLegQueue.find(id => !tbIsCaught(save, id)) || +(document.querySelector('[data-tb="qsel"]')?.value || 0);
    if (!nextId) { tbAddLog('队列和下拉中均无未捕获传说'); refreshUi(); return; }
    const zone = state.legends.zones.find(z => +z.id === +nextId);
    if (!zone) { tbAddLog('未找到传说区域 #' + nextId); refreshUi(); return; }
    const opt = tbPickFastStableLegendTeam(zone, save, 0);
    if (!opt) { tbAddLog('暂无可用候选队伍'); refreshUi(); return; }
    state.tbLegLastOpt = { id: nextId, name: displayName(nextId), team: opt.names, win: opt.win, rounds: opt.rounds };
    tbAddLog('✨ 已为 ' + displayName(nextId) + ' 算出稳速最优队（胜率 ' + Math.round(opt.win * 100) + '% · ' + opt.rounds + '回合 ≈ ' + opt.secPerTry + '秒/次）');
    refreshUi();
  }

  // 检查指定传说洞窟的预设队伍是否满 6 人且全部可用（避免 3 人队/含地下通道外出宠进洞翻车）
  function tbLegendTeamNeedsFill(save, zoneId) {
    const arr = save?.eventTeams?.['zone:' + zoneId] || [];
    if (arr.length < 6) return true;
    const avail = new Set((save?.mons || []).map(m => String(m.uid)));
    const away = awayUids(save);
    return arr.some(u => !avail.has(String(u)) || away.has(String(u)));
  }

  // 强化版进入传说洞窟（纯内存窗口预检 + 针对每只神兽自动配稳速最优6人队 + 防误折叠/防遮罩吞点击 + 进洞二次校验）
  async function tbEnterLegendZone(zoneId) {
    const zone = (state.legends?.zones || []).find(z => +z.id === +zoneId);
    if (!zone) return false;
    const save0 = readSave();
    const zName = displayName(zone.id);
    // 1. 纯内存昼夜/月相/谜题门预检：未开放直接冷却跳过，绝不切去进度页打断挂机
    const openChk = tbLegendZoneOpenNow(zone, save0);
    if (!openChk.ok) {
      state.tbLegSkipUntil[+zoneId] = Date.now() + 300e3;
      tbAddLog('⏸ 跳过「' + zName + '」（' + openChk.why + '，5分钟后复检）');
      return false;
    }
    // 2. 进洞前先在内存中针对这只 Boss 算出「稳赢+最速」6人最优队，检查是否打得过 & 是否需要换队
    let optPlan = null;
    if (state.tbLegAutoOpt && state.engine) {
      optPlan = tbPickFastStableLegendTeam(zone, save0, 0);
      if (optPlan && optPlan.win < 0.25) {
        state.tbLegSkipUntil[+zoneId] = Date.now() + 600e3;
        tbAddLog('⚠️ 跳过「' + zName + '」（最优队胜率仅 ' + Math.round(optPlan.win * 100) + '%，防空转 10 分钟后重试）');
        return false;
      }
      if (optPlan) {
        state.tbLegLastOpt = { id: +zoneId, name: zName, team: optPlan.names, win: optPlan.win, rounds: optPlan.rounds };
      }
    }
    const curArr = (save0?.eventTeams?.['zone:' + zoneId] || []).map(String);
    const sameSet = (a, b) => a.length === b.length && a.length > 0 && a.every(u => b.includes(u));
    const needUpdateTeam = state.tbLegAutoOpt && (tbLegendTeamNeedsFill(save0, zoneId) || (optPlan && !sameSet(curArr, optPlan.uids)));

    state.tbLegBusy = true;
    let entered = false;
    try {
      await tbWithLock('进入传说洞窟 ' + zName, async () => {
        if (!await gotoMapScreen(12)) return;
        await tbWaitFor(() => document.querySelector('#screen-map button.mp-row, #map-root .pg-regions'), 2500, 100);
        // 严格优先匹配地区按钮 [data-rg]，避免误点名称含地区字的普通按钮
        const regZh = capText(zone.region);
        let rBtn = document.querySelector('#map-root .pg-regions button[data-rg="' + zone.region + '"], #screen-map [data-rg="' + zone.region + '"]');
        if (!rBtn) {
          const regBtns = $$('#map-root .pg-regions button, #screen-map [data-region]').filter(b => !b.closest('[data-pcopt], .pcopt-det, .pcopt-card'));
          rBtn = regBtns.find(b => b.dataset?.region === zone.region || (b.textContent || '').includes(regZh)) || null;
        }
        if (rBtn && !rBtn.classList.contains('active')) { rBtn.click(); await sleep(280); }

        let targetRow = await tbWaitFor(() => document.querySelector('#screen-map button.mp-row[data-ch="Z' + zoneId + '"]'), 1800, 100);
        const isRowBlocked = el => !el || !tbVisible(el) || el.disabled || el.classList.contains('lz-closed') || el.classList.contains('lz-seal') || el.classList.contains('lz-done') || el.classList.contains('lz-lock');
        if (isRowBlocked(targetRow)) targetRow = null;
        if (!targetRow) {
          const rows = $$('#screen-map button.mp-row[data-ch^="Z"]').filter(el => !el.closest('[data-pcopt]') && !isRowBlocked(el));
          targetRow = rows.find(el => (el.textContent || '').includes(zName)) || null;
        }
        if (!targetRow) {
          state.tbLegSkipUntil[+zoneId] = Date.now() + 180e3;
          tbAddLog('跳过「' + zName + '」（未解锁/已捕获/未开放，3分钟后重试）');
          return;
        }
        // 关键防折叠修复：若行已经展开且详情按钮已在 DOM，不再重复点击（否则会把它折叠收起！）
        const alreadyOpen = targetRow.classList.contains('sel') && !!document.querySelector('#screen-map button.mp-go[data-zone="' + zoneId + '"]');
        if (!alreadyOpen) {
          targetRow.click();
          await tbWaitFor(() => document.querySelector('#screen-map button.mp-go[data-zone="' + zoneId + '"], #screen-map button[data-lz-team="' + zoneId + '"]'), 1800, 80);
        }

        // 进洞前自动针对该 Boss 替换为「稳赢+最速」6 人最优队
        if (needUpdateTeam) {
          const editBtn = document.querySelector('#screen-map button[data-lz-team="' + zoneId + '"]');
          if (editBtn && tbClickable(editBtn)) {
            editBtn.click();
            const pickReady = await tbWaitFor(() => document.querySelector('#evt-pick.open #evt-team .slot, #evt-pop #evt-opt'), 2400, 80);
            if (pickReady) {
              let applied = 0;
              if (optPlan?.team?.length) {
                applied = await applyToEventPicker(optPlan.team);
              }
              if (applied < 6) {
                const optBtn = document.querySelector('#evt-pick.open #evt-opt, #evt-pop #evt-opt');
                if (optBtn && tbClickable(optBtn)) { optBtn.click(); await sleep(350); }
              }
              tbAddLog('✨ 已为「' + zName + '」自动配好稳速队' + (optPlan ? ('（胜率 ' + Math.round(optPlan.win * 100) + '% · ' + optPlan.rounds + '回合 ≈ ' + optPlan.secPerTry + '秒/次）') : ''));
              const closeBtn = document.querySelector('#evt-pick.open [data-evt-close], #evt-pop [data-evt-close], #evt-pop .dc-x');
              if (closeBtn) closeBtn.click();
              else document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
              // 必须确认选人窗遮罩完全消失后再点挑战，防止点击被遮罩吞掉
              await tbWaitFor(() => !document.querySelector('#evt-pick.open'), 1800, 80);
              await sleep(160);
            }
          }
        }

        let matchBtn = await tbWaitFor(() => document.querySelector('#screen-map button.mp-go[data-zone="' + zoneId + '"]:not([disabled])'), 1800, 100);
        if (matchBtn && (!tbClickable(matchBtn) || /铭文|inscription/i.test(matchBtn.textContent || ''))) matchBtn = null;
        if (!matchBtn) {
          state.tbLegSkipUntil[+zoneId] = Date.now() + 120e3;
          tbAddLog('跳过「' + zName + '」（挑战按钮不可用，2分钟后重试）');
          return;
        }
        matchBtn.click();
        // 严格二次校验：必须确认真的切回冒险页且 save.adv.zone.id === zoneId 才算进洞成功！
        const okIn = await tbWaitFor(() => tbOnAdv() && +(readSave()?.adv?.zone?.id || 0) === +zoneId, 3200, 120);
        if (!okIn) {
          state.tbLegSkipUntil[+zoneId] = Date.now() + 90e3;
          tbAddLog('⚠️ 点击挑战「' + zName + '」后未进入洞窟，90s 后重试');
          return;
        }
        state.tbLegEnteredId = +zoneId;
        state.tbLegOutSince = 0;
        delete state.tbLegSkipUntil[+zoneId];
        tbAddLog('✅ 已进入传说洞窟：' + zName + (optPlan ? ('（胜率 ' + Math.round(optPlan.win * 100) + '% · ~' + optPlan.rounds + '回合）') : ''));
        entered = true;
      }, 30000);
      return entered;
    } finally {
      state.tbLegBusy = false;
    }
  }

  const tbGemLabel = key => {
    const [type, lv] = String(key || '').split(':');
    const tZh = (typeof ZH_TYPES !== 'undefined' && ZH_TYPES[type]) || type;
    const tierZh = TB_GEM_TIERS[+lv] || ('档' + lv);
    return tZh + '·' + tierZh;
  };
  const tbJumpScreen = screen => {
    const b = document.querySelector('#tabs button[data-screen="' + screen + '"]');
    if (b) b.click();
  };

  // 1. 地下商店 3 小时刷新雷达（命中 :3 传说宝石或心愿单立刻告警）
  function tbCheckUnderShop(save) {
    const offer = save?.under?.offer;
    if (!offer || !Array.isArray(offer.ids) || !offer.ids.length) return [];
    const wish = new Set(state.tbGemWish || []);
    const hits = offer.ids.filter(id => wish.has(id) || /:3$|:4$/.test(id));
    if (hits.length && offer.at && state.tbShopNotifiedAt !== offer.at) {
      state.tbShopNotifiedAt = offer.at;
      tbAddLog('💎 地下商店命中：' + hits.map(tbGemLabel).join(' / ') + '（快去地下商店买！）');
      tbPlayBeep();
    }
    return hits;
  }

  // 1b. v0.6.33 常见宝石拆地下碎片统计（常见5 / 少见10 / 稀有20 / 传说50）
  function tbIdleGemShards(save, data = state.data) {
    const gems = save?.under?.gems || {};
    const rates = data?.cfg?.UNDERGROUND?.GEM_SHARDS || [5, 10, 20, 50];
    let commonCount = 0;
    for (const [k, v] of Object.entries(gems)) {
      if (k.endsWith(':0') && +v > 0) commonCount += Math.floor(+v);
    }
    return { commonCount, commonShards: commonCount * (rates[0] ?? 5), rate: rates[0] ?? 5 };
  }

  // 2. 冒险页原地智能自动续树果（零切屏 + 安全库存保护线 + 60s 防连点 + v0.6.33 雾莲果延团战2h & 榴石果野生超级石×5）
  function tbAutoEatBerries(save) {
    if (!tbOnAdv() || !save || !state.data) return false;
    const now = Date.now();
    const minStock = Math.max(5, state.tbBerryMinStock || 20);
    const tryEat = (itemKey, buffKey, label, minLeftMs = 600e3) => {
      const qty = +(save.items?.[itemKey] || 0);
      if (qty <= minStock) return false;
      const until = +(save.buffs?.[buffKey]?.until || 0);
      if (until - now >= minLeftMs) return false;
      if (now - (state.tbLastBerryAt?.[itemKey] || 0) < 60000) return false;
      const btn = document.querySelector('#screen-adventure button.bag-cell.berry[data-k="' + itemKey + '"]');
      if (!tbClickable(btn)) return false;
      state.tbLastBerryAt[itemKey] = now;
      btn.click();
      tbAddLog('🍓 自动续果：' + label + '（余 ' + Math.max(0, qty - 1) + '）');
      return true;
    };
    const adv = save.adv || {};
    const inMraid = !!adv.zone?.mch;
    const inWildGemLoop = !!(state.loop?.running && state.loop.target?.kind === 'gem');
    const inNormalLeg = !!(adv.zone && !adv.zone.elite && !adv.zone.chroma && !adv.zone.mch);
    const inRedGyara = !!(adv.chapter === 20 && !adv.zone && !adv.event && !adv.tower && !adv.league && !adv.gifts?.['red-gyarados']);
    const inNoXp = !!(adv.event || adv.tower || adv.league || adv.zone?.elite || adv.zone?.chroma || adv.zone?.mch);
    const inNormalAdv = !inNoXp && !adv.zone;
    // v0.6.33：正在打章节超级团战且目标未出货 → 吃 1 颗雾莲果将团战窗口从 1h 延长至 2h！
    if (state.tbAutoBerryRowap && inMraid && !tbMegaStoneDone(save, adv.zone.mch, state.tbMegaStopMode)) {
      const slot = weatherSlotOf(state.data, now);
      if (!mraidRoamCoversSlot(state.data, save, slot) && tryEat('rowap-berry', 'roam', '雾莲果(超级团战延2h)', 1800e3)) return true;
    }
    // v0.6.33：正在循环刷野生超级石 → 补吃榴石果，群战 5 只全部独立判定超级石掉率（效率×5）！
    if (state.tbAutoBerryPomeg && inWildGemLoop && inNormalAdv && tryEat('pomeg-berry', 'horde', '榴石果(群战超级石×5)')) return true;
    if (state.tbAutoBerryRazz && (inNormalLeg || inRedGyara) && tryEat('golden-razz-berry', 'capture', '金色蔓莓果')) return true;
    if (state.tbAutoBerryPinap && !inNoXp) {
      const cap = state.data.cfg?.MAX_LEVEL ?? 100;
      const byUid = new Map((save.mons || []).map(m => [String(m.uid), m]));
      const hasTrainee = (save.team || []).some(u => { const m = byUid.get(String(u)); return m && (m.level || 0) < cap; });
      if (hasTrainee && tryEat('pinap-berry', 'xp', '凰梨果')) return true;
    }
    if (state.tbAutoBerryLansat && inNormalAdv && tryEat('lansat-berry', 'money', '兰萨果')) return true;
    if (state.tbAutoBerryStarf && inNormalAdv && tryEat('starf-berry', 'shiny', '星桃果')) return true;
    return false;
  }

  // 3. 每日/每周必做状态条 + 地下商店宝石雷达（纯读内存、零切屏、点芯片直达对应页）
  function mountDailyBar(host = document.querySelector('#screen-map')) {
    if (!host || !state.data) return;
    const save = readSave();
    if (!save) return;
    const now = Date.now();
    const todayStr = parisDayStr(now);
    const q = underQuota(save, now);
    const shards = +(save.items?.['event-shard'] || 0);
    const geodes = (save.under?.geodes || []).reduce((a, n) => a + (+n || 0), 0);
    const ugReady = (q?.slots || []).filter(s => s && s.end <= now).length;
    const shopHits = tbCheckUnderShop(save);
    const blocQ = tbBlocQuota(save, now);
    const candyQ = tbCandyQuota(save, now);
    const raidSt = tbDailyRaidStatus(save, now);
    const eggs = save.pension?.eggs || [];
    const eggsReady = eggs.filter(e => e && e.hatchAt && e.hatchAt <= now).length;
    const eggsMax = save.pension?.open?.eggs || 4;
    const cap = state.data.cfg?.MAX_LEVEL ?? 100;
    const byUid = new Map((save.mons || []).map(m => [String(m.uid), m]));
    const teamMons = (save.team || []).map(u => byUid.get(String(u))).filter(Boolean);
    const hasTrainee = teamMons.some(m => (m.level || 0) < cap);
    const curBuddy = save.buddy?.uid ? byUid.get(String(save.buddy.uid)) : null;
    const buddyMissing = hasTrainee && (!curBuddy || (curBuddy.level || 0) >= cap || !teamMons.some(m => String(m.uid) === String(curBuddy.uid)));
    const parisWday = new Intl.DateTimeFormat('en-US', { timeZone: 'Europe/Paris', weekday: 'short' }).format(now);
    const isTue = parisWday === 'Tue';
    const isSat = parisWday === 'Sat';
    const wbLive = !!(save.wb?.live && !save.wb?.fight?.fallAt);
    const liveMraids = (megaRaidBoard(state.data, save, now) || [])
      .filter(r => r.live && r.open && r.unlocked && r.can && !tbMegaStoneDone(save, r.key, state.tbMegaStopMode));
    const chip = (screen, text, tone = 'mut', tip = '') => {
      const colors = {
        ok: 'border-color:#22c55e;color:#4ade80',
        warn: 'border-color:#f59e0b;color:#fbbf24;font-weight:600',
        hot: 'border-color:#f43f5e;color:#fb7185;font-weight:700',
        gold: 'border-color:#eab308;color:#fde047;font-weight:700;background:rgba(234,179,8,.12)',
        mut: 'border-color:var(--line);opacity:.85'
      };
      return '<button type="button" data-daily-go="' + screen + '" title="' + esc(tip) + '" style="display:inline-flex;align-items:center;gap:4px;padding:2px 8px;border:1px solid;border-radius:999px;font-size:11.5px;background:transparent;cursor:pointer;' + (colors[tone] || colors.mut) + '">' + text + '</button>';
    };
    const parts = [];
    const shInfo = tbIdleGemShards(save, state.data);
    if (q) {
      const ugTone = ugReady ? 'hot' : (q.left > 0 && q.slots.length < q.bays ? 'warn' : 'ok');
      const priceNote = q.price ? ('/' + q.price) : '';
      parts.push(chip('underground', '⛏ 地下 ' + q.sent + '/' + q.perDay + (ugReady ? ' · 可领' + ugReady : '') + ' · 碎片 ' + shards + priceNote + (geodes ? ' · 晶洞' + geodes : ''), ugTone, '点击直达地下通道'));
    }
    if (shInfo.commonCount > 0 && shards < 1000 && shards + shInfo.commonShards >= 1000) {
      parts.push(chip('underground', '💎 常见宝石可拆 +' + shInfo.commonShards + '碎片（破1000买传说！）', 'gold', 'v0.6.33：常见宝石每颗可打碎得 5 碎片，你当前 ' + shInfo.commonCount + ' 颗常见宝石拆掉即可凑满 1000 碎片在商店买传说宝石！'));
    } else if (shInfo.commonCount >= 10) {
      parts.push(chip('underground', '💎 常见宝石' + shInfo.commonCount + '颗(可拆+' + shInfo.commonShards + '碎片)', 'mut', 'v0.6.33 宝石打碎功能：闲置常见宝石每颗可拆 5 碎片'));
    }
    if (shopHits.length) {
      parts.push(chip('underground', '💎 商店命中: ' + esc(shopHits.map(tbGemLabel).join('/')), 'gold', '地下商店 3 小时刷新出现心愿/传说宝石，快去购买！'));
    }
    if (liveMraids.length) {
      parts.push(chip('map', '🔥 超级团战: ' + esc(liveMraids.map(r => displayItem(r.key).replace(/进化石$/, '石')).slice(0, 2).join('/')), 'gold', '当前天气窗口正在开放未齐超级石的超级团战'));
    }
    parts.push(chip('raid', '🧊 方块 ' + blocQ.done + '/' + blocQ.perDay + (blocQ.left === 0 ? ' ✓' : ''), blocQ.left === 0 ? 'ok' : 'warn', '每日能量方块Boss（打~2分半，每次掉约20单色+4彩虹方块）'));
    parts.push(chip('raid', '🍬 糖果 ' + candyQ.done + '/' + candyQ.perDay + (candyQ.running ? ' 进行中' : (candyQ.left === 0 ? ' ✓' : '')), candyQ.running ? 'gold' : (candyQ.left === 0 ? 'ok' : 'warn'), '每日糖果工厂（每次约20神奇糖+90经验糖）'));
    const raidLbl = raidSt.done ? ('⚔ 团战(' + capText(raidSt.reg) + ') ✓')
      : raidSt.drawn ? ('⚔ 团战(' + capText(raidSt.reg) + ' ' + raidSt.pity + '/150)')
      : '🎲 团战待手动抽签';
    parts.push(chip('raid', raidLbl, raidSt.done ? 'ok' : (raidSt.drawn ? 'warn' : 'mut'), raidSt.drawn ? '已确认今日团战地区，可由日常队列自动刷到出闪' : '请先手动去活动页抽签/重抽确认今日地区'));
    parts.push(chip('pension', eggsReady ? ('🥚 ' + eggsReady + ' 蛋可孵！') : ('🥚 孵蛋 ' + eggs.length + '/' + eggsMax), eggsReady ? 'hot' : (eggs.length < eggsMax ? 'warn' : 'ok'), '点击直达培育屋'));
    if (buddyMissing) {
      parts.push(chip('team', '❤️ 队内练级未设伙伴(+30%XP)', 'hot', '当前冒险队有未满级成员，但未设伙伴或伙伴已满100级'));
    }
    if (isTue) parts.push(chip('raid', '⚡ 周二传说Mega团战日', 'gold', '每周二开放传说超级石团战'));
    if (wbLive || isSat) parts.push(chip('raid', wbLive ? '👑 阿尔宙斯世界首领开启中！' : '👑 周六世界首领日', wbLive ? 'gold' : 'warn', '世界首领活动'));
    const html = '<div style="display:flex;flex-wrap:wrap;gap:6px;align-items:center;padding:6px 8px;margin-bottom:6px;border:1px solid var(--line);border-radius:8px;background:rgba(15,23,42,.35)"><span style="font-size:11.5px;font-weight:600;opacity:.8">📋 日常雷达</span>' + parts.join('') + '</div>';
    const sig = JSON.stringify([q?.sent, q?.perDay, q?.slots?.length, ugReady, shards, shInfo.commonCount, geodes, shopHits.join(','), liveMraids.map(r => r.key + (r.rowapExt ? ':2h' : '')).join(','), blocQ.done, blocQ.perDay, candyQ.done, candyQ.perDay, candyQ.running, raidSt.drawn, raidSt.reg, raidSt.done, raidSt.pity, eggsReady, eggs.length, eggsMax, buddyMissing, isTue, isSat, wbLive]);
    mountBlock(host, 'dailybar', sig, html, el => {
      el.querySelectorAll('[data-daily-go]').forEach(b => b.onclick = () => tbJumpScreen(b.dataset.dailyGo));
    }, { prepend: true });
  }

  // 地下通道真实 1v1 车轮战模拟器 2.0：支持 360 层深层（含 FOE_RANKS + EXTRA_FIGHTS 250~400 + 预编译 1v1 缓存 + CRN 确定性种子，速度提升 4×）
  function tbBestUndergroundStart(save, teamCands, theme, runs = 20, fastOnlyStarts = null) {
    const data = state.data, eng = state.engine;
    const U = data?.cfg?.UNDERGROUND || {};
    const bestEver = +(save?.under?.best || 0);
    const allStarts = [1, ...(U.START_FLOORS || [25, 50, 75, 100, 150]).filter(f => bestEver >= f)];
    const starts = fastOnlyStarts?.length ? fastOnlyStarts.filter(f => allStarts.includes(f)) : allStarts;
    if (!starts.length) starts.push(allStarts[allStarts.length - 1] || 1);
    const maxUnlocked = allStarts[allStarts.length - 1] || 1;
    const sBonus = U.START_BONUS || { 50: 1.05, 75: 1.1, 100: 1.15, 150: 1.3 };
    if (!data || !eng || !theme || !teamCands?.length) {
      return { bestStart: 1, avgFloor: 1, avgGuards: 0, bonus: 1, score: 0, maxUnlocked, table: [] };
    }
    const types = theme.types || [];
    const finalOnly = id => !(data.evo[id] || []).some(e => data.species[e.to]);
    const openRegs = (data.regions || []).filter(r => r.dex && (save?.adv?.unlocked ?? 0) >= firstChapterOf(data, r.key));
    const hi = Math.max(151, ...openRegs.map(r => r.dex[1]));
    const wildPool = Object.values(data.species).filter(sp => sp.id >= 1 && sp.id <= hi && !legendSp(sp) && !sp.baby && !sp.unique
      && finalOnly(sp.id) && (sp.types || []).some(t => types.includes(t)));
    const guardPool = wildPool.filter(sp => sp.id >= 387 && sp.id <= 493)
      .sort((a, b) => bstOf(data, b.id) - bstOf(data, a.id)).slice(0, U.GUARD_POOL ?? 10);
    const wPool = wildPool.length ? wildPool : guardPool;
    const gPool = guardPool.length ? guardPool : wPool;
    if (!gPool.length) return { bestStart: 1, avgFloor: 1, avgGuards: 0, bonus: 1, score: 0, maxUnlocked, table: [] };

    const lvAt = f => Math.min(data.cfg.MAX_LEVEL ?? 100, Math.round((U.LV0 ?? 30) + (f - 1) * (U.STEP ?? 0.7)));
    const fr = U.FOE_RANKS;
    const rankMax = U.RANK_MAX ?? 5;
    const rankAt = (f, isGuard, rng) => {
      if (!fr || f < fr.FROM) return 0;
      const x = (f - fr.FROM) / fr.EVERY;
      if (x >= rankMax) return rankMax;
      const hiR = Math.floor(x) + 1;
      return isGuard ? hiR : (rng() < (x % 1) ? hiR : (hiR - 1));
    };
    const smAt = f => fr ? 1 + Math.max(0, f - (fr.FROM + rankMax * fr.EVERY)) * (fr.AFTER || 0) : 1;
    const exF = U.EXTRA_FIGHTS;
    const extraFightsAt = f => (!exF || f < exF.FROM) ? 0 : Math.min(exF.MAX ?? 2, Math.floor((f - exF.FROM) / Math.max(1, (exF.TO - exF.FROM) / Math.max(1, exF.MAX ?? 2)) + 1));
    const dmgMult = data.cfg.ENEMY_DAMAGE?.trainer ?? 0.9;
    const guardMult = U.GUARD_MULT ?? 2;
    const campRate = U.CAMP ?? 0.17;
    const BANDS = U.LOOT?.BANDS || [1, 25, 50, 75, 100, 150, 200];
    const LOOT = U.LOOT || {};
    const lootMult = +(U.LOOT_MULT ?? 1.2);
    const wallRolls = +(LOOT.WALL_ROLLS ?? 2), guardRolls = +(LOOT.GUARD_ROLLS ?? 2);
    const wallShardsArr = LOOT.SHARDS || [1, 1, 1, 1, 2, 2, 2];
    const guardShardsArr = LOOT.GUARD_SHARDS || [1, 1, 1, 1, 2, 3, 3];
    const gemPrices = U.GEM_PRICE || [100, 170, 340, 1000, 5000];
    const gemShatter = U.GEM_SHARDS || [5, 10, 20, 50];
    // 晶洞碎片等值权重：常见按拆碎 5 碎片计，少见/稀有/传说按地下商店价计，至尊按高养成价值 2500 折算
    const GEODE_EQ = [gemShatter[0] ?? 5, gemPrices[1] ?? 170, gemPrices[2] ?? 340, gemPrices[3] ?? 1000, Math.min(2500, gemPrices[4] ?? 2500)];
    const lootItems = Array.isArray(LOOT.ITEMS) ? LOOT.ITEMS : [];
    const bandWallReal = [], bandWallGeoEq = [], bandGuardReal = [], bandGuardGeoEq = [];
    for (let bi = 0; bi < BANDS.length; bi++) {
      let totW = 0, totG = 0, shW = 0, geoW = 0, geoG = 0;
      for (const it of lootItems) {
        const w = +(it.w?.[bi] || 0);
        if (w <= 0) continue;
        totW += w;
        if (it.guard) totG += w;
        if (it.kind === 'shards') shW += w;
        else if (it.kind === 'geode') {
          const v = GEODE_EQ[it.tier ?? 0] || 0;
          geoW += w * v;
          if (it.guard) geoG += w * v;
        }
      }
      bandWallReal.push(totW > 0 ? wallRolls * (shW / totW) * (wallShardsArr[bi] ?? 1) : 0.05);
      bandWallGeoEq.push(totW > 0 ? wallRolls * (geoW / totW) : 2);
      bandGuardReal.push(guardShardsArr[bi] ?? 1);
      bandGuardGeoEq.push(totG > 0 ? guardRolls * (geoG / totG) : ([2, 6, 14, 24, 65, 155, 195][bi] ?? 150));
    }
    const maxFloorSim = Math.max(280, Math.min(400, bestEver + 90));

    const baseFighters = teamCands.map(c => {
      const m = c.mon || c;
      const sp = data.species[m.id];
      const proj = {
        id: m.id, level: m.level || 100, shiny: !!m.shiny, owned: true, reg: m.reg, types: sp?.types || [],
        ...(m.rank > 0 ? { rank: m.rank } : {}), ...(m.taste ? { taste: m.taste } : {}),
        ...(m.ban?.length ? { ban: m.ban } : {}),
      };
      const maxHp = eng.maxHp(proj);
      const spe = eng.statsOf(proj)?.spe ?? 100;
      return { uid: m.uid, proj, maxHp, spe };
    });

    const matchMemo = new Map();
    const getMatch = (a, foeSp, fLv, fRank, smKey, fStatMult) => {
      const k = a.uid + '|' + foeSp.id + '|' + fLv + '|' + fRank + '|' + smKey;
      let hit = matchMemo.get(k);
      if (hit) return hit;
      const foe = { id: foeSp.id, level: fLv, types: foeSp.types, ...(fRank ? { rank: fRank } : {}), statMult: fStatMult };
      const fHp = eng.maxHp(foe);
      const fSpe = eng.statsOf(foe)?.spe ?? 80;
      const mv = eng.bestMove(a.proj, foe.types, foe);
      const aDmg = mv ? eng.damage(a.proj, foe, mv, eng.typeEff(mv.type, foe.types)) * ((mv.acc || 100) / 100) : 0;
      const fmv = eng.bestMove(foe, a.proj.types, a.proj);
      const fDmg = fmv ? eng.damage(foe, a.proj, fmv, eng.typeEff(fmv.type, a.proj.types)) * ((fmv.acc || 100) / 100) * dmgMult : 0;
      hit = { fHp, fSpe, aDmg: Math.max(0.5, aDmg), fDmg: Math.max(0.5, fDmg) };
      matchMemo.set(k, hit);
      return hit;
    };

    const fight1v1Fast = (hps, foeSp, fLv, fRank, fStatMult, rng) => {
      const smKey = Math.round(fStatMult * 100);
      let aliveIdx = 0;
      while (aliveIdx < baseFighters.length && hps[aliveIdx] <= 0) aliveIdx++;
      if (aliveIdx >= baseFighters.length) return false;
      let fHp = -1;
      while (aliveIdx < baseFighters.length) {
        const a = baseFighters[aliveIdx];
        const m = getMatch(a, foeSp, fLv, fRank, smKey, fStatMult);
        if (fHp < 0) fHp = m.fHp;
        const jitter = 0.92 + rng() * 0.16;
        const aD = m.aDmg * jitter, fD = m.fDmg * (2 - jitter);
        const tKill = Math.ceil(fHp / aD);
        const tDie = Math.ceil(hps[aliveIdx] / fD);
        const allyFirst = a.spe > m.fSpe || (a.spe === m.fSpe && rng() < 0.5);
        if (allyFirst) {
          if (tKill <= tDie) { hps[aliveIdx] = Math.max(0, hps[aliveIdx] - (tKill - 1) * fD); return true; }
          fHp = Math.max(0, fHp - tDie * aD); hps[aliveIdx] = 0; aliveIdx++;
        } else {
          if (tKill < tDie) { hps[aliveIdx] = Math.max(0, hps[aliveIdx] - tKill * fD); return true; }
          fHp = Math.max(0, fHp - (tDie - 1) * aD); hps[aliveIdx] = 0; aliveIdx++;
        }
      }
      return false;
    };

    const themeSeed = (theme.key || 'u').split('').reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 17);
    const table = [];
    for (const sf of starts) {
      const bonus = sBonus[sf] || 1;
      const effMult = bonus * lootMult;
      let fSum = 0, gSum = 0, realSum = 0, geoSum = 0;
      for (let r = 0; r < runs; r++) {
        const rng = mulberry32((themeSeed + sf * 7919 + Math.imul(r + 1, 0x9E3779B1)) >>> 0);
        const hps = baseFighters.map(b => b.maxHp);
        let lastF = sf - 1, guards = 0, runReal = 0, runGeo = 0;
        for (let f = sf; f <= maxFloorSim; f++) {
          const flv = lvAt(f), fsm = smAt(f);
          const nFights = 1 + extraFightsAt(f);
          let okFloor = true;
          for (let fi = 0; fi < nFights; fi++) {
            const wf = wPool[Math.floor(rng() * wPool.length)];
            if (!fight1v1Fast(hps, wf, flv, rankAt(f, false, rng), fsm, rng)) { okFloor = false; break; }
          }
          if (!okFloor) break;
          let b = 0;
          for (let bi = BANDS.length - 1; bi >= 0; bi--) if (f >= BANDS[bi]) { b = bi; break; }
          runReal += bandWallReal[b] * effMult;
          runGeo += bandWallGeoEq[b] * effMult;
          if (rng() < campRate) for (let i = 0; i < hps.length; i++) hps[i] = baseFighters[i].maxHp;
          if (f % 10 === 0) {
            for (let i = 0; i < hps.length; i++) hps[i] = baseFighters[i].maxHp;
            const gf = gPool[Math.floor(rng() * gPool.length)];
            if (!fight1v1Fast(hps, gf, flv, rankAt(f, true, rng), fsm * guardMult, rng)) break;
            guards++;
            runReal += bandGuardReal[b] * effMult;
            runGeo += bandGuardGeoEq[b] * effMult;
          }
          lastF = f;
        }
        fSum += lastF; gSum += guards; realSum += runReal; geoSum += runGeo;
      }
      const realShards = realSum / runs;
      const geodeEq = geoSum / runs;
      const eqShards = realShards + geodeEq;
      table.push({ sf, bonus, avgFloor: fSum / runs, avgGuards: gSum / runs, realShards, geodeEq, eqShards, score: eqShards });
    }
    const safe = table.filter(x => x.avgGuards >= 1.0);
    const poolRes = safe.length ? safe : table;
    const maxScore = Math.max(...poolRes.map(x => x.score));
    const best = poolRes
      .filter(x => x.score >= maxScore * 0.94)
      .sort((a, b) => b.sf - a.sf || b.score - a.score)[0] || table[0];
    return {
      bestStart: best.sf, avgFloor: best.avgFloor, avgGuards: best.avgGuards,
      bonus: best.bonus, realShards: best.realShards, geodeEq: best.geodeEq, eqShards: best.eqShards,
      score: best.score, maxUnlocked, table,
    };
  }

  // 地下通道优化器 2.0：直接基于真实 360 层守卫车轮战模拟器做 1-Swap + 2-Swap 寻优 + 全 3! 站位排列优化
  function optimizeUndergroundTeam(save, theme, cands, size = 3, budgetMs = 800) {
    const started = Date.now();
    const foes = undergroundFoes(theme, state.data, save);
    if (!cands.length || !foes.length) return { team: [], scored: [], plan: null, evaluated: 0, ms: 0 };
    const cap = state.data.cfg?.MAX_LEVEL ?? 100;
    const scored = scoreCandidates(state.engine, state.data, foes, cands, cap, true);
    rankCandidates(scored, state.preset);
    const strict = state.fixStrictRules !== false;
    const pool = [];
    const seenP = new Set();
    const addP = (arr, limit) => {
      let n = 0;
      for (const c of arr) {
        if (n >= limit || pool.length >= 28) break;
        if (seenP.has(c.mon.uid)) continue;
        seenP.add(c.mon.uid); pool.push(c); n++;
      }
    };
    addP(scored, 18);
    addP(scored.filter(c => isMegaSp(c.species, state.data)), 5);
    addP(scored.filter(c => (c.mon.rank || 0) >= 2 || c.mon.shiny), 8);
    const legOpts = { species: false, maxLegends: Infinity, maxMegas: 1 };
    const legal = t => isTeamLegal(t, state.data, legOpts);
    const keySet = t => t.map(c => c.mon.uid).sort().join('|');
    const bestEver = +(save?.under?.best || 0);
    const U = state.data.cfg?.UNDERGROUND || {};
    const allStarts = [1, ...(U.START_FLOORS || [25, 50, 75, 100, 150]).filter(f => bestEver >= f)];
    // 快速寻优只测最高的 2 个起跑层（如 100 和 150），终审时再跑全起跑层表
    const probeStarts = allStarts.slice(-2);
    const evalScore = p => (p.score || 0) * 100 + (p.avgFloor || 0);
    const seen = new Set();
    let evaluated = 0;
    const fillUgSeed = ordered => {
      const t = [];
      for (const c of ordered) {
        if (t.length >= size) break;
        if (legal(t.concat([c]))) t.push(c);
      }
      return t;
    };
    const seedList = [
      fillUgSeed(pool),
      fillUgSeed(pool.slice().sort((a, b) => ((b.mon.rank || 0) * 120 + (b.mon.shiny ? 25 : 0) + b.avgDmg * 0.1) - ((a.mon.rank || 0) * 120 + (a.mon.shiny ? 25 : 0) + a.avgDmg * 0.1))),
      fillUgSeed(pool.slice().sort((a, b) => (b.avgRounds * (1 + (b.mon.rank || 0) * 0.25)) - (a.avgRounds * (1 + (a.mon.rank || 0) * 0.25)))),
    ].filter(t => t.length);
    let best = seedList[0] || [];
    if (!best.length) return { team: [], scored, plan: null, evaluated: 0, ms: Date.now() - started };
    seen.add(keySet(best));
    let bestPlan = tbBestUndergroundStart(save, best, theme, 14, probeStarts);
    evaluated++;
    for (let si = 1; si < seedList.length; si++) {
      const k = keySet(seedList[si]);
      if (seen.has(k)) continue;
      seen.add(k);
      const p = tbBestUndergroundStart(save, seedList[si], theme, 14, probeStarts);
      evaluated++;
      if (evalScore(p) > evalScore(bestPlan) + 1e-6) { best = seedList[si]; bestPlan = p; }
    }
    const deadline = started + budgetMs;
    // 1-Swap 爬山
    let pass = 0;
    while (Date.now() < deadline && pass < 2) {
      pass++;
      let improved = false;
      for (let slot = 0; slot < best.length && Date.now() < deadline; slot++) {
        for (const cand of pool) {
          if (Date.now() >= deadline) break;
          if (best.some(x => x.mon.uid === cand.mon.uid)) continue;
          const trial = best.slice();
          trial[slot] = cand;
          const k = keySet(trial);
          if (seen.has(k) || !legal(trial)) continue;
          seen.add(k);
          trial.sort((a, b) => scoreFor(b, state.preset) - scoreFor(a, state.preset));
          const p = tbBestUndergroundStart(save, trial, theme, 14, probeStarts);
          evaluated++;
          if (evalScore(p) > evalScore(bestPlan) + 1e-6) { best = trial; bestPlan = p; improved = true; }
        }
      }
      if (!improved) break;
    }
    // 对最终 3 人队穷举全部 3! = 6 种出场站位排列，找到最优 1-2-3 顺序！
    if (best.length === 3 && Date.now() < deadline + 200) {
      const perms = [
        [best[0], best[1], best[2]], [best[0], best[2], best[1]],
        [best[1], best[0], best[2]], [best[1], best[2], best[0]],
        [best[2], best[0], best[1]], [best[2], best[1], best[0]],
      ];
      let bestOrd = best, bestOrdPlan = tbBestUndergroundStart(save, best, theme, 24);
      evaluated++;
      for (let pi = 1; pi < perms.length; pi++) {
        const p = tbBestUndergroundStart(save, perms[pi], theme, 24);
        evaluated++;
        if (evalScore(p) > evalScore(bestOrdPlan) + 1e-6) { bestOrd = perms[pi]; bestOrdPlan = p; }
      }
      best = bestOrd;
      bestPlan = bestOrdPlan;
    } else {
      bestPlan = tbBestUndergroundStart(save, best, theme, 24);
    }
    return { team: best, scored, plan: bestPlan, evaluated, ms: Date.now() - started };
  }

  // 为地下通道指定槽位算出「零冲突、未出勤、真实满级优先」的最强 3 人队（接入 2.0 真实模拟 + 站位优化）
  function tbPickUndergroundTeam(save, theme, bayIdx) {
    if (!save || !theme || !state.data || !state.engine) return [];
    const U = state.data.cfg?.UNDERGROUND || {};
    const size = U.TEAM ?? 3;
    const cap = state.data.cfg?.MAX_LEVEL ?? 100;
    const blocked = new Set([...undergroundBlocked(save), ...awayUids(save)]);
    for (const u of save.team || []) if (u) blocked.add(String(u));
    for (const [k, arr] of Object.entries(save.eventTeams || {})) {
      if (k.startsWith('under:') && k !== 'under:' + bayIdx) {
        for (const u of arr || []) if (u) blocked.add(String(u));
      }
    }
    const rawCands = projectCandidates(state.engine, state.data, save, cap,
      { branches: false, region: UNDERGROUND_REGION, linkStash: false, realLevel: true })
      .filter(c => !blocked.has(String(c.mon.uid)))
      .map(c => ({ ...c, hpCur: c.hp }));
    if (!rawCands.length) return [];
    const maxLv = rawCands.filter(c => (c.mon.level || 0) >= cap);
    const cands = maxLv.length >= size ? maxLv : rawCands;
    return optimizeUndergroundTeam(save, theme, cands, size, 340).team || [];
  }

  // 多坑协同防内耗统筹：多个空闲地下槽同时发车时，比较「锚点分摊(每坑先保底1只最优克制主力再各自寻优)」与「贪心顺次」，取全槽合计碎片等值(eqShards)最高者
  function tbPlanUndergroundBays(save, bayThemes) {
    const out = new Map();
    if (!save || !Array.isArray(bayThemes) || !bayThemes.length || !state.data || !state.engine) return out;
    const U = state.data.cfg?.UNDERGROUND || {};
    const size = U.TEAM ?? 3;
    const cap = state.data.cfg?.MAX_LEVEL ?? 100;
    const baseBlocked = new Set([...undergroundBlocked(save), ...awayUids(save)].map(String));
    for (const u of save.team || []) if (u) baseBlocked.add(String(u));
    const idleSet = new Set(bayThemes.map(b => b.bayIdx));
    for (const [k, arr] of Object.entries(save.eventTeams || {})) {
      if (k.startsWith('under:') && !idleSet.has(+k.slice(6))) {
        for (const u of arr || []) if (u) baseBlocked.add(String(u));
      }
    }
    const rawAll = projectCandidates(state.engine, state.data, save, cap,
      { branches: false, region: UNDERGROUND_REGION, linkStash: false, realLevel: true })
      .filter(c => !baseBlocked.has(String(c.mon.uid)))
      .map(c => ({ ...c, hpCur: c.hp }));
    const maxLvAll = rawAll.filter(c => (c.mon.level || 0) >= cap);
    const allCands = maxLvAll.length >= size * bayThemes.length ? maxLvAll : rawAll;
    if (allCands.length < size) return out;

    const runPlan = (order, reserveAnchors) => {
      const used = new Set();
      const anchors = new Map();
      if (reserveAnchors && order.length >= 2) {
        // 先轮转给每个空闲槽保留 1 只该主题最优主力，避免 1 号槽把全部高阶核心一次吃干抹净
        const pickedAnchorUids = new Set();
        for (const b of order) {
          const foes = undergroundFoes(b.theme, state.data, save);
          const sc = scoreCandidates(state.engine, state.data, foes, allCands.filter(c => !pickedAnchorUids.has(String(c.mon.uid))), cap, true);
          rankCandidates(sc, state.preset);
          if (sc[0]) { anchors.set(b.bayIdx, sc[0]); pickedAnchorUids.add(String(sc[0].mon.uid)); }
        }
      }
      const resMap = new Map();
      let totalEq = 0;
      for (const b of order) {
        const myAnchor = anchors.get(b.bayIdx);
        const otherAnchors = new Set([...anchors.entries()].filter(([idx]) => idx !== b.bayIdx).map(([, c]) => String(c.mon.uid)));
        const avail = allCands.filter(c => {
          const u = String(c.mon.uid);
          if (used.has(u)) return false;
          if (otherAnchors.has(u)) return false;
          return true;
        });
        const opt = optimizeUndergroundTeam(save, b.theme, avail, size, bayThemes.length >= 3 ? 220 : 280);
        // 若锚点预留使某槽不足3人，退化放开其他未用池补齐
        let team = opt.team || [];
        let plan = opt.plan || null;
        if (team.length < size) {
          const opt2 = optimizeUndergroundTeam(save, b.theme, allCands.filter(c => !used.has(String(c.mon.uid))), size, 220);
          team = opt2.team || []; plan = opt2.plan || null;
        }
        for (const m of team) used.add(String(m.mon.uid));
        totalEq += plan?.eqShards || plan?.score || 0;
        resMap.set(b.bayIdx, { bayIdx: b.bayIdx, theme: b.theme, team, plan });
      }
      return { resMap, totalEq };
    };

    if (bayThemes.length === 1) {
      const p = runPlan(bayThemes, false);
      return p.resMap;
    }
    const planGreedy = runPlan(bayThemes, false);
    const planSpread = runPlan(bayThemes, true);
    return planSpread.totalEq >= planGreedy.totalEq ? planSpread.resMap : planGreedy.resMap;
  }

  // 零打扰智能地下通道巡检 + 真·全自动配队（多槽协同防内耗）+ 按队伍真实实力自动切换最优防暴毙起跑层发车
  async function tbRunUndergroundPatrol() {
    const save = readSave();
    if (!save || !state.data) return;
    const now = Date.now();
    const q = underQuota(save, now);
    if (!q || !q.open) return;
    const hasReady = q.slots.some(s => s && s.end <= now);
    const hasIdleQuota = q.slots.length < q.bays && q.left > 0;
    if (!hasReady && !hasIdleQuota) return;

    state.tbLastUnderAt = now;
    await tbWithLock('地下通道自动巡检', async () => {
      const ugTab = document.querySelector('#tabs button[data-screen="underground"]');
      if (!ugTab || !tbClickable(ugTab)) return;
      ugTab.click();
      const root = await tbWaitFor(() => document.querySelector('#ug-root, #screen-underground.active'), 2800, 100);
      if (!root) return;
      await sleep(300);
      let claimed = 0, launched = 0, repicked = 0;
      const ugScope = () => document.querySelector('#ug-root') || document.querySelector('#screen-underground');
      const scope0 = ugScope();
      if (scope0) {
        // 1. 优先精准按官方 data-ug-take 领奖
        const takeBtns = [...scope0.querySelectorAll('button[data-ug-take]')];
        for (const b of takeBtns) {
          if (tbClickable(b)) { b.click(); claimed++; await sleep(480); }
        }
        // 文本兜底
        for (const b of (ugScope() || scope0).querySelectorAll('button')) {
          if (b.closest('[data-pcopt]') || b.hasAttribute('data-ug-take')) continue;
          if (tbClickable(b) && /领取|收获|收集|领奖|claim|collect|récup/i.test((b.textContent || '').trim())) {
            b.click(); claimed++; await sleep(450);
          }
        }
        // 2. 若有 2+ 空闲槽同时待发，先做多坑防内耗全局统筹配队，避免 1 号槽吃干所有主力
        const maxBays = underQuota(readSave())?.bays || 2;
        const teamSize = state.data.cfg?.UNDERGROUND?.TEAM ?? 3;
        const ugThemes = state.data.cfg?.UNDERGROUND?.THEMES || [];
        const prePlan = new Map();
        if (state.tbAutoUnderOpt) {
          const sNow = readSave();
          const idleList = [];
          for (let bi = 0; bi < maxBays; bi++) {
            const bayEl = ugScope()?.querySelector('.ug-bay.idle[data-bay="' + bi + '"]');
            if (!bayEl) continue;
            const tKey = sNow?.under?.next?.[bi];
            const th = ugThemes.find(t => t.key === tKey);
            if (th) idleList.push({ bayIdx: bi, theme: th });
          }
          if (idleList.length >= 2) {
            for (const [k, v] of tbPlanUndergroundBays(sNow, idleList)) prePlan.set(k, v);
          }
        }
        for (let bayIdx = 0; bayIdx < maxBays; bayIdx++) {
          const curQ = underQuota(readSave());
          if (!curQ || curQ.left <= 0) break;
          const sc = ugScope();
          const bay = sc?.querySelector('.ug-bay.idle[data-bay="' + bayIdx + '"]') || sc?.querySelectorAll('.ug-bay.idle')?.[bayIdx];
          if (!bay || !bay.classList.contains('idle')) continue;
          let go = bay.querySelector('button.mp-go[data-ug-go]');
          const filled = bay.querySelectorAll('.ug-slot.full').length;
          let chosenTheme = prePlan.get(bayIdx)?.theme || null;
          let chosenTeam = prePlan.get(bayIdx)?.team || null;
          if (state.tbAutoUnderOpt && (filled < teamSize || !tbClickable(go) || chosenTeam?.length === teamSize)) {
            const slotBtn = bay.querySelector('button.ug-slot[data-ug-slot]');
            if (slotBtn && tbClickable(slotBtn)) {
              slotBtn.click();
              const ctx = await tbWaitFor(() => undergroundContext(), 2500, 100);
              if (ctx && ctx.theme) {
                chosenTheme = ctx.theme;
                const pickTeam = (chosenTeam?.length === teamSize && prePlan.get(bayIdx)?.theme?.key === ctx.theme.key)
                  ? chosenTeam
                  : tbPickUndergroundTeam(readSave(), ctx.theme, bayIdx);
                if (pickTeam.length > 0) {
                  chosenTeam = pickTeam;
                  await applyToEventPicker(pickTeam);
                  repicked++;
                  await sleep(220);
                }
              }
              const closeBtn = document.querySelector('#evt-pick.open [data-evt-close], #evt-pop [data-evt-close], #evt-pop .close, #evt-pop .dc-x');
              if (closeBtn) closeBtn.click();
              else document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
              await sleep(350);
            }
          }
          // 自动按该槽位队伍真实 1v1 实力切换收益最高且不暴毙的起跑层（如 150 / 100 / 75 / 50 / 1）
          const bayMid = ugScope()?.querySelector('.ug-bay.idle[data-bay="' + bayIdx + '"]') || bay;
          const fromSel = bayMid?.querySelector('select[data-ug-from]');
          if (state.tbAutoUnderOpt && fromSel && fromSel.options.length > 1) {
            const freshSave = readSave();
            if (!chosenTheme) {
              const tKey = freshSave?.under?.next?.[bayIdx];
              chosenTheme = ugThemes.find(t => t.key === tKey) || null;
            }
            if (!chosenTeam) {
              const uids = freshSave?.eventTeams?.['under:' + bayIdx] || [];
              chosenTeam = uids.map(u => monByUid(freshSave, u)).filter(Boolean);
            }
            if (chosenTheme && chosenTeam?.length === teamSize) {
              const plan = tbBestUndergroundStart(freshSave, chosenTeam, chosenTheme, 18);
              const wantVal = String(plan.bestStart);
              if ([...fromSel.options].some(o => o.value === wantVal) && fromSel.value !== wantVal) {
                fromSel.value = wantVal;
                fromSel.dispatchEvent(new Event('change', { bubbles: true }));
                await sleep(260);
              }
              tbAddLog(`⛏ 槽${bayIdx + 1} ${zhUgTheme(chosenTheme)}：自动选 ${plan.bestStart} 层起跑（预计 ${plan.avgGuards.toFixed(1)} 守卫至 ~${Math.round(plan.avgFloor)} 层）`);
            }
          }
          const bayAfter = ugScope()?.querySelector('.ug-bay.idle[data-bay="' + bayIdx + '"]') || bayMid;
          go = bayAfter?.querySelector('button.mp-go[data-ug-go]');
          if (tbClickable(go)) { go.click(); launched++; await sleep(480); }
        }
      }
      if (claimed || launched || repicked) {
        tbAddLog('⛏ 地下巡检：领奖 ' + claimed + '，重配 ' + repicked + '，发车 ' + launched);
      }
      await tbGoAdventure();
    }, 36000);
  }

  // 零打扰培育屋自动收蛋/孵蛋（纯内存监测 hatchAt <= now，完成后秒回冒险页）
  async function tbRunPensionHatch() {
    const save = readSave();
    if (!save) return;
    const now = Date.now();
    const readyEggs = (save.pension?.eggs || []).filter(e => e && e.hatchAt && e.hatchAt <= now);
    if (!readyEggs.length) return;
    state.tbLastHatchAt = now;
    await tbWithLock('培育屋自动孵蛋', async () => {
      const penTab = document.querySelector('#tabs button[data-screen="pension"]');
      if (!penTab || !tbClickable(penTab)) return;
      penTab.click();
      const eggTab = await tbWaitFor(() => document.querySelector('#pen-tabs [data-pen-tab="egg"]'), 2500, 100);
      if (eggTab) { eggTab.click(); await sleep(280); }
      let hatched = 0;
      for (let guard = 0; guard < 6; guard++) {
        const eggBtn = await tbWaitFor(() => document.querySelector('#pen-eggs .pen-egg.ready[data-egg]:not([disabled])'), 1200, 100);
        if (!eggBtn) break;
        eggBtn.click();
        hatched++;
        await sleep(750);
        // 清理孵化过场动画或弹窗
        const fx = document.querySelector('.rc-fx');
        if (fx && tbVisible(fx)) { fx.click(); await sleep(260); }
        const ok = document.querySelector('#modal-root.open .modal-actions.solo > button, #modal-root.open button.dc-x');
        if (ok && tbClickable(ok)) { ok.click(); await sleep(220); }
      }
      if (hatched) tbAddLog('🥚 培育屋自动孵化：完成 ' + hatched + ' 颗蛋');
      await tbGoAdventure();
    }, 24000);
  }

  // 零打扰智能练级伙伴切换（3档策略：smart 不亏糖智能均衡[默认] / max 满100级再切 / lowest 始终最低级）
  function tbPickBuddyTarget(save) {
    if (!save || !state.data) return null;
    const cap = state.data.cfg?.MAX_LEVEL ?? 100;
    const byUid = new Map((save.mons || []).map(m => [String(m.uid), m]));
    const teamMons = (save.team || []).map((u, idx) => ({ idx, mon: byUid.get(String(u)) })).filter(x => x.mon);
    const needTrain = teamMons
      .filter(x => (x.mon.level || 0) < cap)
      .sort((a, b) => (a.mon.level || 0) - (b.mon.level || 0) || (a.mon.xp || 0) - (b.mon.xp || 0));
    if (!needTrain.length) return null;
    const lowest = needTrain[0];
    const curUid = save.buddy?.uid ? String(save.buddy.uid) : '';
    const curBuddy = curUid ? byUid.get(curUid) : null;
    const curInTeam = !!(curBuddy && teamMons.some(x => String(x.mon.uid) === curUid));
    if (!curBuddy || !curInTeam || (curBuddy.level || 0) >= cap) {
      return { target: lowest, why: !curBuddy ? '未设伙伴' : (curBuddy.level >= cap ? '原伙伴已满级' : '原伙伴离队') };
    }
    if (String(lowest.mon.uid) === curUid) return null;
    const gap = (curBuddy.level || 0) - (lowest.mon.level || 0);
    const ko = +(save.buddy?.ko || 0);
    const mode = state.tbBuddyMode || 'smart';
    if (mode === 'lowest' && gap >= 1) return { target: lowest, why: '落后' + gap + '级(最低级模式)' };
    if (mode === 'smart' && gap >= 2 && ko <= 5) return { target: lowest, why: '落后' + gap + '级且ko=' + ko + '(不亏糖均衡)' };
    return null;
  }

  async function tbRunAutoBuddy() {
    const save = readSave();
    const pick = tbPickBuddyTarget(save);
    if (!pick) return;
    const { target, why } = pick;
    state.tbLastBuddyAt = Date.now();
    await tbWithLock('自动切换练级伙伴', async () => {
      const teamTab = document.querySelector('#tabs button[data-screen="team"]');
      if (!teamTab || !tbClickable(teamTab)) return;
      teamTab.click();
      const ready = await tbWaitFor(() => document.querySelectorAll('#team-slots .slot.filled').length > target.idx, 2500, 100);
      if (!ready) { await tbGoAdventure(); return; }
      const slotEl = document.querySelectorAll('#team-slots .slot.filled')[target.idx];
      if (slotEl) {
        slotEl.click();
        const bBtn = await tbWaitFor(() => document.querySelector('.dexcard.mon-card button.dc-buddy'), 2000, 100);
        if (bBtn && bBtn.getAttribute('aria-pressed') !== 'true' && !bBtn.classList.contains('on')) {
          bBtn.click();
          await sleep(180);
          tbAddLog('❤️ 自动设伙伴：' + displayName(target.mon.id) + ' (Lv.' + target.mon.level + ' · ' + why + ')');
        }
        tbCloseDialog(document.querySelector('.dexcard.mon-card'));
        await sleep(140);
      }
      await tbGoAdventure();
    }, 18000);
  }

  // 升阶 / 能量方块 What-if 投资收益模拟（严格按游戏真实宝石档位 + a.TASTES 单向 +20% 上限 + 实盘库存测算）
  const TB_TASTE_META = {
    atk: { zh: '红/物攻', key: 'taste-spicy' },
    def: { zh: '黄/物防', key: 'taste-sour' },
    spa: { zh: '蓝/特攻', key: 'taste-dry' },
    spd: { zh: '绿/特防', key: 'taste-bitter' },
    spe: { zh: '粉/速度', key: 'taste-sweet' },
  };
  function renderWhatIfHtml(key) {
    const w = state.tbWhatIf;
    if (!w || w.key !== key) return '';
    if (w.error) return `<div class="pcopt-err" style="margin-top:4px">${esc(w.error)}</div>`;
    const rows = (w.rows || []).map(r => {
      const sign = r.delta >= 0 ? '+' : '';
      const color = r.delta >= 3 ? '#4ade80' : (r.delta > 0 ? '#93c5fd' : '#94a3b8');
      return `<div style="font-size:11.5px;line-height:1.45;display:flex;justify-content:space-between;gap:8px;border-bottom:1px dashed rgba(148,163,184,.18);padding:1px 0">
        <span><b>${esc(r.name)}</b> · ${esc(r.action)}</span>
        <span><b style="color:${color}">${(r.rate * 100).toFixed(1)}% (${sign}${r.delta.toFixed(1)}%)</b> <span class="pcopt-mut">${esc(r.cost)}</span></span>
      </div>`;
    }).join('');
    return `<div style="margin-top:6px;padding:6px 8px;border:1px solid var(--line);border-radius:6px;background:rgba(15,23,42,.35)">
      <div style="font-size:12px;font-weight:600;margin-bottom:3px">📈 What-if 投资收益排行（基线 <b>${(w.baseRate * 100).toFixed(1)}%</b> · ${w.runs}场/项）</div>
      ${rows || '<div class="pcopt-mut" style="font-size:11.5px">当前队伍各项已接近满配或无明显提升</div>'}
    </div>`;
  }
  async function runWhatIfSim(mode, ctx) {
    if (state.busy) return;
    startRun();
    const key = mode === 'legend' ? ('legend:' + ctx.zone.id + ':' + ctx.tier) : ('eliteLeague:' + ctx.regionKey + ':' + ctx.tier);
    try {
      await ensureData();
      const save = requireSave();
      if (!save) return;
      const cap = state.data.cfg?.MAX_LEVEL ?? 100;
      const rankMax = state.data.cfg?.UNDERGROUND?.RANK_MAX ?? 5;
      const T = state.data.cfg?.TASTES || { MAX: 25, CAP: 0.2 };
      const rawUids = mode === 'legend'
        ? (pickerTeamUids(ctx.teamKey).length ? pickerTeamUids(ctx.teamKey) : (state.legTeam || []).map(t => t.mon.uid))
        : (pickerTeamUids(ctx.eventKey).length ? pickerTeamUids(ctx.eventKey) : (state.elTeam || []).map(t => t.mon.uid));
      const uids = [...new Set(rawUids.map(String))].filter(Boolean);
      if (!uids.length) {
        state.tbWhatIf = { key, error: '请先点「优化+」或在槽位中放入队伍再测算收益', at: Date.now() };
        state.busy = false; refreshUi(); return;
      }
      const plan = mode === 'eliteLeague' ? eliteLeaguePlan(state.data, ctx.regionKey, ctx.tier) : null;
      const runs = 80;
      const evalWithSave = sObj => {
        const effTier = (mode === 'legend' && ctx.zone?.mega && !ctx.tier) ? 1 : (+ctx.tier || 0);
        const cands = projectCandidates(state.engine, state.data, sObj, cap,
          { anyRegion: true, branches: false, only: uids, realLevel: true, linkStash: false,
            eliteTier: effTier, noHpBoost: mode === 'legend' && !ctx.zone?.mch });
        if (!cands.length) return 0;
        if (mode === 'legend') return legendOdds(ctx.zone, effTier, cands, state.engine, state.data, sObj, runs)?.winChance ?? 0;
        return simulateChapter(cands, plan, cap, runs)?.rate ?? 0;
      };
      const baseRate = evalWithSave(save);
      await sleep(0);
      const gems = save.under?.gems || {};
      const items = save.items || {};
      const rows = [];
      for (const uid of uids) {
        const m = monByUid(save, uid);
        if (!m || !state.data.species[m.id]) continue;
        const sp = state.data.species[m.id];
        const curRank = m.rank || 0;
        // 1. 测试 +1 阶
        if (curRank < rankMax) {
          const tt = tradeTier(state.data, m.id);
          const gTier = tt === 5 ? 4 : Math.max(0, Math.min(3, tt));
          const need = curRank + 1;
          const types = [...new Set(sp.types || [])];
          const have = types.reduce((a, t) => a + (+gems[t + ':' + gTier] || 0), 0);
          const mod = { ...m, rank: curRank + 1, level: cap };
          delete mod.hp;
          const fakeSave = { ...save, mons: save.mons.map(x => String(x.uid) === uid ? mod : x) };
          const rate = evalWithSave(fakeSave);
          await sleep(0);
          const typesZh = types.map(t => (typeof ZH_TYPES !== 'undefined' && ZH_TYPES[t]) || t).join('/');
          rows.push({
            name: displayName(m.id),
            action: 'R' + curRank + '→R' + (curRank + 1),
            rate, delta: (rate - baseRate) * 100,
            cost: need + '×' + typesZh + '·' + (TB_GEM_TIERS[gTier] || gTier) + '(存' + have + (have >= need ? '✅' : '❌') + ')'
          });
        }
        // 2. 测试单向满口味 +20%（优先主攻属性，避开讨厌属性 h）
        const upVals = Object.values(m.taste?.up || {});
        const curMaxUp = upVals.length ? Math.max(...upVals) : 0;
        if (curMaxUp < (T.MAX || 25) * 0.92) {
          const offStat = (sp.stats?.spa || 0) > (sp.stats?.atk || 0) ? 'spa' : 'atk';
          const hated = m.taste?.h || null;
          const targetStat = hated === offStat ? 'spd' : offStat;
          const meta = TB_TASTE_META[targetStat];
          const cubeQty = +(items[meta.key] || 0);
          const needUnlock = !m.taste;
          const mod = { ...m, level: Math.max(m.level || 0, cap), taste: { h: hated || (targetStat === 'def' ? 'spe' : 'def'), n: 16, sw: {}, up: { [targetStat]: T.MAX || 25 } } };
          delete mod.hp;
          const fakeSave = { ...save, mons: save.mons.map(x => String(x.uid) === uid ? mod : x) };
          const rate = evalWithSave(fakeSave);
          await sleep(0);
          rows.push({
            name: displayName(m.id),
            action: '满' + meta.zh + '(+20%)' + (hated === offStat ? '[避讨厌]' : ''),
            rate, delta: (rate - baseRate) * 100,
            cost: (needUnlock ? '先开1彩虹+' : '') + '存' + cubeQty + (cubeQty >= 16 ? '✅' : '⚠')
          });
        }
      }
      rows.sort((a, b) => b.delta - a.delta || b.rate - a.rate);
      state.tbWhatIf = { key, baseRate, runs, rows: rows.slice(0, 8), at: Date.now() };
      tbAddLog('📈 What-if 测算完成（基线 ' + (baseRate * 100).toFixed(1) + '%，共测 ' + rows.length + ' 项）');
    } catch (e) {
      logError('whatif: failed', e);
      state.tbWhatIf = { key, error: '收益模拟错误：' + (e?.message || e), at: Date.now() };
    }
    state.busy = false;
    refreshUi();
  }

  // 4. 精英开荒「首通自动接力队列」+ 被踢自愈 + 标签页进度标题
  const tbSaveEliteQueue = () => { try { localStorage.setItem('pcopt-elite-queue', JSON.stringify(state.tbEliteQueue)); } catch {} };
  const tbSaveTrainQueue = () => { try { localStorage.setItem('pcopt-train-queue', JSON.stringify(state.tbTrainQueue)); } catch {} };
  function tbParseEliteKey(key) {
    const s = String(key || '');
    if (s.startsWith('Z:')) return { key: s, kind: 'Z', id: +s.slice(2) };
    if (s.startsWith('L:')) return { key: s, kind: 'L', id: s.slice(2) };
    return null;
  }
  function tbEliteCleared(save, item) {
    if (!save || !item) return 0;
    if (item.kind === 'Z') {
      const e = save.elite?.[item.id];
      return typeof e === 'number' ? e : (+e?.t || +e?.r?.t || 0);
    }
    return +(save.eliteLeague?.[item.id]?.t || 0);
  }
  function tbEliteTargetLabel(save, key) {
    const item = tbParseEliteKey(key);
    if (!item) return String(key);
    const nextT = Math.min(5, tbEliteCleared(save, item) + 1);
    if (item.kind === 'Z') {
      const sp = state.data?.species?.[item.id];
      const gType = sp?.types?.[0] ? ((typeof ZH_TYPES !== 'undefined' && ZH_TYPES[sp.types[0]]) || sp.types[0]) : '';
      return displayName(item.id) + ' 精英' + (ELITE_ROMAN[nextT] || nextT) + (gType ? '(' + gType + ':3)' : '');
    }
    return capText(item.id) + '联盟 精英' + (ELITE_ROMAN[nextT] || nextT) + '(自选:3)';
  }
  // 精英可打矿脉雷达（类似攻略站「劳动所得」内置实盘版）：自动扫描全图已解锁且未通的精英神兽与精英联盟，给出真实胜率、掉落传说宝石属性与一键入队
  async function scanEliteMines(saveArg = null) {
    if (state.tbEliteMinesBusy) return state.tbEliteMines;
    await ensureData();
    const save = saveArg || readSave();
    if (!save || !state.data || !state.engine) return null;
    state.tbEliteMinesBusy = true;
    state.tbEliteMinesProg = '准备中…';
    refreshUi();
    const started = Date.now();
    const data = state.data, eng = state.engine;
    const cap = data.cfg?.MAX_LEVEL ?? 100;
    const eliteItems = data.cfg?.ELITE?.ITEMS || {};
    const itemRewardFor = (id, tier) => {
      for (const [itemKey, pair] of Object.entries(eliteItems)) {
        if (Array.isArray(pair) && +pair[0] === +id && +pair[1] === +tier) return displayItem(itemKey);
      }
      return null;
    };
    const targets = [];
    for (const r of data.regions || []) {
      if (!r?.key || !r.dex) continue;
      const cleared = tbEliteCleared(save, { kind: 'L', id: r.key });
      if (cleared >= 5) continue;
      const plan = eliteLeaguePlan(data, r.key, cleared + 1);
      if (!plan.length) continue;
      targets.push({ kind: 'L', id: r.key, key: 'L:' + r.key, tier: cleared + 1 });
    }
    for (const z of state.legends?.zones || []) {
      if (!z || z.uncatchable || z.mch) continue;
      if (!tbIsCaught(save, z.id)) continue;
      const cleared = tbEliteCleared(save, { kind: 'Z', id: z.id });
      if (cleared >= 5) continue;
      targets.push({ kind: 'Z', id: z.id, key: 'Z:' + z.id, tier: cleared + 1, zone: z });
    }
    const rows = [];
    const legOpts = { species: true, maxLegends: data.cfg?.ELITE?.LEGENDS ?? 1, maxMegas: 1 };
    let lastUiAt = Date.now();
    try {
      for (let idx = 0; idx < targets.length; idx++) {
        const tg = targets[idx];
        state.tbEliteMinesProg = `${idx + 1}/${targets.length}`;
        if (Date.now() - lastUiAt >= 180) { refreshUi(); lastUiAt = Date.now(); }
        await sleep(0);
        if (tg.kind === 'L') {
          const plan = eliteLeaguePlan(data, tg.id, tg.tier);
          const foes = eliteLeagueFoes(data, tg.id, tg.tier);
          let cands = projectCandidates(eng, data, save, cap, { region: tg.id, branches: false, linkStash: false, eliteTier: tg.tier });
          const hi = cands.filter(c => (c.mon.level || 0) >= 90);
          if (hi.length >= 6) cands = hi;
          if (!cands.length) continue;
          const scored = scoreCandidates(eng, data, foes, cands, cap, true);
          rankCandidates(scored, state.preset);
          const pool = scored.slice(0, 32);
          const buildSeed = anchor => {
            const out = anchor.slice();
            for (const c of pool) {
              if (out.length >= 6) break;
              if (out.some(x => x.mon.uid === c.mon.uid)) continue;
              if (isTeamLegal(out.concat([c]), data, legOpts)) out.push(c);
            }
            return out;
          };
          const seeds = [buildSeed([])];
          for (const lg of pool.filter(c => legendSp(c.species)).slice(0, 3)) seeds.push(buildSeed([lg]));
          for (const mg of pool.filter(c => isMegaSp(c.species, data)).slice(0, 2)) seeds.push(buildSeed([mg]));
          let bestT = seeds[0], bestR = -1;
          const seenS = new Set();
          for (const s of seeds) {
            if (!s?.length) continue;
            const sk = s.map(c => c.mon.uid).sort().join('|');
            if (seenS.has(sk)) continue;
            seenS.add(sk);
            const r = simulateChapter(s, plan, cap, 36);
            if ((r?.rate ?? 0) > bestR) { bestR = r?.rate ?? 0; bestT = s; }
          }
          const isFrame = (data.cfg?.ELITE?.LEAGUE?.FRAMES || [3, 5]).includes(tg.tier);
          rows.push({
            key: tg.key, kind: 'L', id: tg.id, tier: tg.tier,
            name: capText(tg.id) + '联盟 ' + (ELITE_ROMAN[tg.tier] || tg.tier),
            winRate: Math.max(0, bestR), rounds: null,
            isGem: true, gemType: 'any',
            reward: isFrame ? '自选传说宝石 + 边框' : '自选传说宝石',
            teamNames: (bestT || []).map(c => displayName(c.species.id) + (c.mon.shiny ? '✨' : '') + (c.mon.rank ? 'R' + c.mon.rank : '')),
          });
        } else {
          const z = tg.zone;
          const prevOnlyMax = state.legOnlyMaxLv;
          state.legOnlyMaxLv = true;
          const cands = legendCandidates(z, tg.tier);
          state.legOnlyMaxLv = prevOnlyMax;
          if (!cands.length) continue;
          let bestT = pickLegendTeam(cands, z, tg.tier, eng, data);
          if (!bestT.length) continue;
          let crn = legendEvalCRN(bestT, z, tg.tier, eng, data, 40);
          if (crn.winRate < 0.95) {
            const ref = refineLegendTeam(bestT, cands, z, tg.tier, eng, data, 75, 'win');
            if (ref?.team?.length && ref.crn && ref.crn.winRate > crn.winRate) {
              bestT = ref.team; crn = ref.crn;
            }
          }
          const sp = data.species[z.id];
          const gType = sp?.types?.[0] || '';
          const gZh = (typeof ZH_TYPES !== 'undefined' && ZH_TYPES[gType]) || gType;
          const spItem = itemRewardFor(z.id, tg.tier);
          const isGem = !spItem && tg.tier < 5;
          const reward = spItem ? ('专属道具·' + spItem) : (tg.tier === 5 ? '专属边框(开闪光试炼)' : (gZh + '传说宝石'));
          rows.push({
            key: tg.key, kind: 'Z', id: z.id, tier: tg.tier,
            name: displayName(z.id) + ' ' + (ELITE_ROMAN[tg.tier] || tg.tier),
            winRate: crn.winRate || 0,
            rounds: crn.winRate > 0 ? Math.round(crn.avgWinRounds || 0) : null,
            isGem, gemType: gType, reward,
            teamNames: bestT.map(c => displayName(c.species.id) + (c.mon.shiny ? '✨' : '') + (c.mon.rank ? 'R' + c.mon.rank : '')),
          });
        }
      }
      rows.sort((a, b) => (b.winRate - a.winRate) || (a.tier - b.tier) || ((b.isGem ? 1 : 0) - (a.isGem ? 1 : 0)));
      state.tbEliteMines = { at: Date.now(), ms: Date.now() - started, total: targets.length, rows };
      const solid = rows.filter(r => r.winRate >= 0.3).length;
      const grind = rows.filter(r => r.winRate >= 0.05 && r.winRate < 0.3).length;
      tbAddLog(`💎 精英矿脉扫描完成（${targets.length} 关，${((Date.now() - started) / 1000).toFixed(1)}s）：稳过 ${solid} 关 · 可凹 ${grind} 关`);
    } catch (e) {
      logError('scanEliteMines: failed', e);
      tbAddLog('精英矿脉扫描出错：' + e.message);
    } finally {
      state.tbEliteMinesBusy = false;
      state.tbEliteMinesProg = '';
      refreshUi();
    }
    return state.tbEliteMines;
  }
  function tbUpdateTabTitle(save) {
    try {
      const base = state.tbOrigTitle || "Poke'Catch";
      if (state.tbEliteRunning && state.tbEliteActive) {
        const a = state.tbEliteActive;
        const name = a.kind === 'Z' ? displayName(a.id) : (capText(a.id) + '联盟');
        document.title = '[精英 ' + name + (ELITE_ROMAN[a.wantTier] || a.wantTier) + ' #' + (a.tries || 1) + '] ' + base;
      } else if (state.tbDailyActive) {
        const lbl = state.tbDailyActive.kind === 'bloc' ? '方块Boss' : (state.tbDailyActive.kind === 'candy' ? '糖果工厂' : ('每日团战·' + capText(state.tbDailyActive.reg || '')));
        document.title = '[日常 ' + lbl + '] ' + base;
      } else if (save?.adv?.zone?.mch) {
        document.title = '[超级团战 ' + displayItem(save.adv.zone.mch).replace(/进化石$/, '石') + '] ' + base;
      } else if (state.tbMegaStoneRunning && state.tbMegaStoneCur) {
        document.title = '[超级石 ' + displayItem(state.tbMegaStoneCur).replace(/进化石$/, '石') + '] ' + base;
      } else if (state.tbLegRunning && state.tbLegQueue.length) {
        document.title = '[传说 ' + displayName(state.tbLegQueue[0]) + '] ' + base;
      } else if (document.title !== base) {
        document.title = base;
      }
    } catch {}
  }
  async function tbEnterEliteTarget(key) {
    const item = tbParseEliteKey(key);
    const save0 = readSave();
    if (!item || !save0 || !state.data) return false;
    const wantTier = tbEliteCleared(save0, item) + 1;
    if (wantTier > 5) return false;
    state.tbEliteBusy = true;
    let entered = false;
    const label = tbEliteTargetLabel(save0, key);
    try {
      await tbWithLock('进入' + label, async () => {
        if (!await gotoMapScreen(12)) return;
        await tbWaitFor(() => document.querySelector('#screen-map button.mp-row, #map-root .pg-regions'), 2500, 100);
        const regionKey = item.kind === 'L' ? item.id : (state.legends?.zones?.find(z => +z.id === item.id)?.region || '');
        if (regionKey) {
          const regZh = capText(regionKey);
          const regBtns = $$('#screen-map button, #screen-map [data-region]').filter(b => !b.closest('[data-pcopt], .pcopt-det, .pcopt-card'));
          const rBtn = regBtns.find(b => b.dataset?.rg === regionKey || b.dataset?.region === regionKey || (b.textContent || '').includes(regZh));
          if (rBtn && !rBtn.classList.contains('active')) { rBtn.click(); await sleep(260); }
        }
        if (item.kind === 'Z') {
          const row = await tbWaitFor(() => document.querySelector('#screen-map button.mp-row[data-ch="Z' + item.id + '"]'), 1800, 100);
          if (!row || !tbVisible(row)) {
            state.tbEliteSkipUntil[key] = Date.now() + 90e3;
            tbAddLog('跳过「' + label + '」（未捕获或未解锁精英，90s后重试）');
            return;
          }
          row.click(); await sleep(260);
          const curSave = readSave();
          if (state.tbLegAutoOpt && tbLegendTeamNeedsFill(curSave, item.id)) {
            const editBtn = document.querySelector('#screen-map button[data-lz-team="' + item.id + '"]');
            if (editBtn && tbClickable(editBtn)) {
              editBtn.click();
              const optBtn = await tbWaitFor(() => document.querySelector('#evt-pick.open #evt-opt, #evt-pop #evt-opt, #evt-pop [data-pcopt="elite-opt"]'), 2200, 100);
              if (optBtn && tbClickable(optBtn)) { optBtn.click(); await sleep(350); }
              const closeBtn = document.querySelector('#evt-pick.open [data-evt-close], #evt-pop [data-evt-close], #evt-pop .close, #evt-pop .dc-x');
              if (closeBtn) closeBtn.click(); else document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
              await sleep(240);
            }
          }
          const goBtn = await tbWaitFor(() => document.querySelector('#screen-map button.mp-go[data-zone="' + item.id + '"][data-tier="' + wantTier + '"]:not([disabled])'), 1800, 100);
          if (!goBtn || !tbClickable(goBtn)) {
            state.tbEliteSkipUntil[key] = Date.now() + 90e3;
            tbAddLog('跳过「' + label + '」（精英挑战按钮不可用，90s后重试）');
            return;
          }
          goBtn.click();
        } else {
          const lRow = await tbWaitFor(() => document.querySelector('#screen-map button.mp-row[data-ch="L"]'), 1800, 100);
          if (!lRow || !tbVisible(lRow)) {
            state.tbEliteSkipUntil[key] = Date.now() + 90e3;
            tbAddLog('跳过「' + label + '」（未找到联盟入口，90s后重试）');
            return;
          }
          lRow.click(); await sleep(260);
          const elTab = await tbWaitFor(() => document.querySelector('#screen-map button[data-lg-view="elite"]'), 1600, 100);
          if (elTab && !elTab.classList.contains('on')) { elTab.click(); await sleep(260); }
          const goBtn = await tbWaitFor(() => document.querySelector('#screen-map button.mp-go[data-league="' + item.id + '"][data-tier="' + wantTier + '"]:not([disabled])'), 1800, 100);
          if (!goBtn || !tbClickable(goBtn)) {
            state.tbEliteSkipUntil[key] = Date.now() + 90e3;
            tbAddLog('跳过「' + label + '」（精英联盟按钮不可用，90s后重试）');
            return;
          }
          goBtn.click();
        }
        await tbWaitFor(tbOnAdv, 2500, 100);
        const prevTries = state.tbEliteActive?.key === key ? (state.tbEliteActive.tries || 0) : 0;
        state.tbEliteActive = { ...item, wantTier, enteredAt: Date.now(), tries: prevTries + 1 };
        state.tbEliteOutSince = 0;
        delete state.tbEliteSkipUntil[key];
        tbAddLog('⚔️ 已进入 ' + label + (prevTries ? '（被踢后自动重进第 ' + (prevTries + 1) + ' 次）' : ''));
        entered = true;
      }, 28000);
      return entered;
    } finally {
      state.tbEliteBusy = false;
    }
  }
  function tbTickEliteQueue(save, now, force = false) {
    if ((!state.tbEliteRunning && !force) || state.tbEliteBusy) return false;
    // 1. 检测当前目标是否已首通拿宝石！
    if (state.tbEliteActive) {
      const act = state.tbEliteActive;
      const curTier = tbEliteCleared(save, act);
      if (curTier >= act.wantTier) {
        tbPlayBeep();
        tbAddLog('🏆 首通达成：' + (act.kind === 'Z' ? displayName(act.id) : (capText(act.id) + '联盟')) + ' 精英' + (ELITE_ROMAN[act.wantTier] || act.wantTier) + '（已拿传说宝石！）');
        state.tbEliteQueue = state.tbEliteQueue.filter(k => k !== act.key);
        tbSaveEliteQueue();
        state.tbEliteActive = null;
        state.tbEliteOutSince = 0;
        refreshUi();
      }
    }
    // 清理已满 5 阶的无效项
    const before = state.tbEliteQueue.length;
    state.tbEliteQueue = state.tbEliteQueue.filter(k => {
      const it = tbParseEliteKey(k);
      return it && tbEliteCleared(save, it) < 5;
    });
    if (state.tbEliteQueue.length !== before) tbSaveEliteQueue();
    if (!state.tbEliteQueue.length) {
      state.tbEliteRunning = false;
      state.tbEliteActive = null;
      tbPlayBeep();
      tbAddLog('🎉 精英首通接力队列已全部打完！');
      refreshUi();
      return true;
    }
    // 2. 若已在目标精英战斗中，清零掉线计时
    if (state.tbEliteActive) {
      const act = state.tbEliteActive;
      const inTarget = act.kind === 'Z'
        ? (save.adv?.zone && +save.adv.zone.id === act.id && +(save.adv.zone.elite || 0) >= act.wantTier)
        : (save.adv?.league && save.adv.league.reg === act.id && +(save.adv.league.tier || 0) >= act.wantTier);
      if (inTarget) { state.tbEliteOutSince = 0; return true; }
      // 被踢出或异常切回普通章超过 8s，自动重进防空转！
      if (!state.tbEliteOutSince) { state.tbEliteOutSince = now; return true; }
      if (now - state.tbEliteOutSince < 8000) return true;
      state.tbEliteOutSince = 0;
      tbEnterEliteTarget(act.key).catch(() => { state.tbEliteBusy = false; });
      return true;
    }
    // 3. 启动队首可进目标
    const nextKey = state.tbEliteQueue.find(k => (state.tbEliteSkipUntil?.[k] || 0) <= now);
    if (!nextKey) return true;
    tbEnterEliteTarget(nextKey).catch(() => { state.tbEliteBusy = false; });
    return true;
  }

  // 5. 1 带 5 练级替补队列（保留 1 号位主力，2–6 号位谁满 Lv.100 自动换上下一只排队胚子）
  async function tbRunTrainSwap() {
    const save = readSave();
    if (!save || !state.data || !state.tbTrainQueue.length) return;
    const cap = state.data.cfg?.MAX_LEVEL ?? 100;
    const byUid = new Map((save.mons || []).map(m => [String(m.uid), m]));
    const away = awayUids(save);
    // 清理队列中已满级或已不存在的项
    const cleanQ = state.tbTrainQueue.filter(u => {
      const m = byUid.get(String(u));
      return m && (m.level || 0) < cap;
    });
    if (cleanQ.length !== state.tbTrainQueue.length) {
      state.tbTrainQueue = cleanQ;
      tbSaveTrainQueue();
    }
    const teamUids = (save.team || []).map(String);
    if (teamUids.length < 2) return;
    const inTeam = new Set(teamUids);
    const waiting = state.tbTrainQueue.filter(u => !inTeam.has(u) && !away.has(u));
    if (!waiting.length) {
      // 检查是否队内 2–6 号位也都满级了
      const anyLow = teamUids.slice(1).some(u => (byUid.get(u)?.level || 0) < cap);
      if (!anyLow && state.tbAutoTrainSwap) {
        state.tbAutoTrainSwap = false;
        try { localStorage.setItem('pcopt-auto-train-swap', '0'); } catch {}
        tbPlayBeep();
        tbAddLog('🎓 练级队列与队内徒弟已全部满 Lv.' + cap + '！');
        refreshUi();
      }
      return;
    }
    // 查找 2–6 号位（idx 1..5）中已满级的槽位
    const nextTeamUids = teamUids.slice();
    let swapped = 0;
    const swappedNames = [];
    for (let i = 1; i < nextTeamUids.length && waiting.length; i++) {
      const m = byUid.get(nextTeamUids[i]);
      if (!m || (m.level || 0) >= cap) {
        const pickIdx = waiting.findIndex(u => {
          const candMon = byUid.get(u);
          if (!candMon || !canJoinTeam(save, candMon)) return false;
          const trial = nextTeamUids.slice();
          trial[i] = u;
          const trialMons = trial.map(x => byUid.get(x)).filter(Boolean);
          return isTeamLegal(trialMons, state.data, { species: false, maxLegends: Infinity, maxMegas: 1 });
        });
        if (pickIdx >= 0) {
          const subUid = waiting.splice(pickIdx, 1)[0];
          const subMon = byUid.get(subUid);
          nextTeamUids[i] = subUid;
          swapped++;
          swappedNames.push(displayName(subMon.id) + '(Lv.' + subMon.level + ')');
        }
      }
    }
    if (!swapped) return;
    const desired = nextTeamUids.map(u => {
      const m = byUid.get(u);
      return m ? { mon: m, species: state.data.species[m.id] || { id: m.id } } : null;
    }).filter(Boolean);
    if (desired.length < 2) return;
    state.tbLastTrainSwapAt = Date.now();
    await tbWithLock('练级满级自动换替补', async () => {
      const res = await applyTeam(desired);
      if (res?.ok) tbAddLog('🔄 1带5替补换入：' + swappedNames.join('、'));
      await tbGoAdventure();
    }, 30000);
    if (state.tbAutoBuddy) { state.tbLastBuddyAt = 0; }
  }

  // 6. 超级石全自动巡逻：判断掉落达标 + 安全切回章节 + 天气超级团战自动进场 + 野生/定点多目标接力
  const tbSaveMegaStoneQueue = () => { try { localStorage.setItem('pcopt-mstone-queue', JSON.stringify(state.tbMegaStoneQueue)); } catch {} };
  function tbMegaStoneDone(save, key, mode = state.tbMegaStopMode || 'plain') {
    const inv = save?.mega || {};
    const hasBag = bag => { const v = inv?.[bag]?.[key]; return Array.isArray(v) ? (+v[0] || 0) + (+v[1] || 0) > 0 : false; };
    const pending = inv?.wait && typeof inv.wait === 'object' && Object.prototype.hasOwnProperty.call(inv.wait, key);
    if (mode === 'both') return (hasBag('g') || pending) && hasBag('s');
    return hasBag('g') || pending;
  }

  // 安全进入/切回普通章节（强制点 [data-ch-tab="chapter"]，既退出超级团战又绝不误入团战）
  async function tbEnterChapterSafe(ch) {
    if (ch == null || ch < 0) return false;
    let ok = false;
    await tbWithLock('切回普通章节 ' + chapLabelAt(ch), async () => {
      if (!await gotoMapScreen(12)) return;
      const row = await openChapterRow(ch);
      if (!row) return;
      row.click();
      await sleep(240);
      const chTab = document.querySelector('.mp-det.ch-det [data-ch-tab="chapter"]');
      if (chTab && !chTab.classList.contains('on')) { chTab.click(); await sleep(240); }
      const lg = state.data?.chapters?.[ch]?.league;
      const first = lg ? leagueChapters(state.data, ch)[0] : ch;
      const btn = await tbWaitFor(() =>
        document.querySelector('.mp-go[data-go="' + (lg ? 'L' : ch) + '"]:not([disabled])')
        || document.querySelector('.mp-restart[data-restart="' + first + '"]'), 2200, 100);
      if (btn && tbClickable(btn)) {
        btn.click();
        await tbWaitFor(tbOnAdv, 2500, 100);
        ok = true;
      }
    }, 20000);
    return ok;
  }

  // 自动进入指定天气超级团战（强制点 [data-ch-tab="raid"] + 进场前检查补满6人队 + 点击开打）
  async function tbEnterMegaRaid(rd) {
    if (!rd || !state.data) return false;
    const zoneId = MEGA_RAID_ZONE_BASE + +rd.mega;
    const label = displayItem(rd.key);
    state.tbMegaRaidBusy = true;
    let entered = false;
    try {
      await tbWithLock('进入超级团战 ' + label, async () => {
        if (!await gotoMapScreen(12)) return;
        const row = await openChapterRow(rd.ch);
        if (!row) {
          state.tbMegaRaidSkipUntil[rd.key] = Date.now() + 90e3;
          tbAddLog('跳过超级团战「' + label + '」（未找到章节行，90s 后重试）');
          return;
        }
        row.click();
        await sleep(260);
        const rTab = await tbWaitFor(() => document.querySelector('.mp-det.ch-det [data-ch-tab="raid"]'), 1600, 100);
        if (!rTab) {
          state.tbMegaRaidSkipUntil[rd.key] = Date.now() + 90e3;
          tbAddLog('跳过超级团战「' + label + '」（窗口已结束或未刷新）');
          return;
        }
        if (!rTab.classList.contains('on')) { rTab.click(); await sleep(260); }
        // 进场前自动检查并补满 6 人队
        const curSave = readSave();
        if (state.tbLegAutoOpt && tbLegendTeamNeedsFill(curSave, zoneId)) {
          const teamBtn = document.querySelector('.mp-det.ch-det [data-lz-team="' + zoneId + '"]');
          if (teamBtn && tbClickable(teamBtn)) {
            teamBtn.click();
            const pickReady = await tbWaitFor(() => document.querySelector('#evt-team .slot, #evt-pop #evt-opt'), 2400, 100);
            if (pickReady) {
              let applied = 0;
              if (state.engine) {
                const mz = megaRaidZone(rd, readSave(), state.data, !!rd.shiny);
                const opt = tbPickFastStableLegendTeam(mz, readSave(), 0);
                if (opt?.team?.length) {
                  applied = await applyToEventPicker(opt.team);
                  if (applied >= 6) {
                    tbAddLog('✨ 超级团战 2.0 配好「' + label + '」稳速队（胜率 ' + Math.round(opt.win * 100) + '% · ~' + opt.rounds + '回合）');
                  }
                }
              }
              if (applied < 6) {
                const optBtn = document.querySelector('#evt-pick.open #evt-opt, #evt-pop #evt-opt');
                if (optBtn && tbClickable(optBtn)) {
                  optBtn.click();
                  await sleep(320);
                  tbAddLog('超级团战进场前已补满「' + label + '」6 人队');
                }
              }
            }
            const closeBtn = document.querySelector('#evt-pick.open [data-evt-close], #evt-pop [data-evt-close], #evt-pop .close, #evt-pop .dc-x');
            if (closeBtn) closeBtn.click();
            else document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
            await sleep(260);
          }
        }
        const goBtn = await tbWaitFor(() =>
          document.querySelector('.mp-det.ch-det .mr-act button.mp-go[data-zone="' + zoneId + '"]:not([disabled])')
          || document.querySelector('.mp-det.ch-det button.mp-go[data-zone]:not([disabled])'), 1800, 100);
        if (!goBtn || !tbClickable(goBtn)) {
          state.tbMegaRaidSkipUntil[rd.key] = Date.now() + 90e3;
          tbAddLog('跳过超级团战「' + label + '」（挑战按钮不可用，90s 后重试）');
          return;
        }
        goBtn.click();
        await tbWaitFor(tbOnAdv, 2500, 100);
        delete state.tbMegaRaidSkipUntil[rd.key];
        tbAddLog('🔥 已进入超级团战：' + label + '（窗口至 ' + hhmm(new Date(rd.until)) + '）');
        entered = true;
      }, 28000);
      return entered;
    } finally {
      state.tbMegaRaidBusy = false;
    }
  }

  function tbTickMegaRaid(save, now, force = false) {
    if (!state.data || state.tbMegaRaidBusy) return false;
    const mch = save.adv?.zone?.mch;
    // 1. 当前已在超级团战内：一旦目标超级石出货，立刻蜂鸣并切回原挂机章！
    if (mch) {
      if ((state.tbMegaRaidAuto || force) && tbMegaStoneDone(save, mch, state.tbMegaStopMode)) {
        const backCh = save.adv.zone.back ?? state.tbMegaRaidBackCh ?? 0;
        tbPlayBeep();
        tbAddLog('🎉 超级团战出货：' + displayItem(mch) + '！自动切回原挂机章');
        state.tbMegaRaidBusy = true;
        tbEnterChapterSafe(backCh).finally(() => { state.tbMegaRaidBusy = false; });
        return true;
      }
      return true;
    }
    if (!state.tbMegaRaidAuto && !force) return false;
    const board = megaRaidBoard(state.data, save, now) || [];
    const filter = state.tbMegaRaidFilter || [];
    const cand = board.find(r =>
      r.live && r.open && r.unlocked && r.can
      && !tbMegaStoneDone(save, r.key, state.tbMegaStopMode)
      && (!filter.length || filter.includes(r.key))
      && (state.tbMegaRaidSkipUntil?.[r.key] || 0) <= now
    );
    if (!cand) return false;
    // 若正在跑普通野生/定点超级石循环，先温和暂停，等 1 小时限时团战打完再自动接续
    if (state.loop?.running) state.loop.stop('优先切入限时超级团战：' + displayItem(cand.key));
    state.tbMegaRaidBackCh = save.adv?.chapter ?? 0;
    tbEnterMegaRaid(cand).catch(() => { state.tbMegaRaidBusy = false; });
    return true;
  }

  // 查找某颗野生/定点超级石当前是否条件成立（'now'）
  function tbPickMegaStoneWork(save, key, now = Date.now()) {
    if (!state.data?.megaStones || !save?.adv) return null;
    const rows = megaStoneSources(state.data, save);
    const ctx = gemCtx(state.data, save, now, rows);
    const r = rows.find(x => x.key === key);
    if (!r) return null;
    const chs = gemChannels(state.data, r, ctx, save);
    const wildCh = chs.find(c => c.key === 'wild' && c.level === 'now');
    if (wildCh) return { sec: 'wild', r };
    const spotCh = chs.find(c => c.key === 'spot' && (c.level === 'now' || c.coolOnly));
    if (spotCh) return { sec: 'spot', r };
    return null;
  }

  function tbTickMegaStoneQueue(save, now, force = false) {
    if ((!state.tbMegaStoneRunning && !force) || !state.data?.megaStones) return false;
    // 1. 清理已达标的超级石并响铃播报
    const doneNow = state.tbMegaStoneQueue.filter(k => tbMegaStoneDone(save, k, state.tbMegaStopMode));
    if (doneNow.length) {
      state.tbMegaStoneQueue = state.tbMegaStoneQueue.filter(k => !tbMegaStoneDone(save, k, state.tbMegaStopMode));
      tbSaveMegaStoneQueue();
      tbPlayBeep();
      tbAddLog('💎 超级石到手：' + doneNow.map(displayItem).join('、') + '，自动推进队列');
      if (state.loop?.running && doneNow.includes(state.tbMegaStoneCur)) {
        state.loop.stop('目标超级石已到手');
        state.tbMegaStoneCur = '';
      }
      refreshUi();
    }
    if (!state.tbMegaStoneQueue.length) {
      state.tbMegaStoneRunning = false;
      state.tbMegaStoneCur = '';
      if (state.loop?.running) state.loop.stop('超级石队列全部刷完');
      tbPlayBeep();
      tbAddLog('🏆 野生/定点超级石队列已全部刷完！');
      refreshUi();
      return true;
    }
    // 2. 若循环器正在跑队内某颗石头：若它当前在干等天气且队列里另一颗正好可刷，自动切换不空等！
    if (state.loop?.running && state.tbMegaStoneCur && state.tbMegaStoneQueue.includes(state.tbMegaStoneCur)) {
      const waitingPhase = state.loop.status === 'waiting' && /等待/.test(state.loop.last || '');
      if (waitingPhase) {
        const alt = state.tbMegaStoneQueue.find(k => k !== state.tbMegaStoneCur && tbPickMegaStoneWork(save, k, now));
        if (alt) {
          const hit = tbPickMegaStoneWork(save, alt, now);
          state.loop.stop('当前目标天气未到，切去刷 ' + displayItem(alt));
          const why = startGemLoop(alt, hit.sec);
          if (!why) {
            state.tbMegaStoneCur = alt;
            tbAddLog('🔀 切换超级石目标：' + displayItem(alt) + '（' + (hit.sec === 'spot' ? '定点' : '野生') + '）');
          }
          refreshUi();
        }
      }
      return true;
    }
    // 3. 挑选队列中第一颗此刻条件成立的超级石启动循环
    if (state.loop?.running) return false;
    for (const key of state.tbMegaStoneQueue) {
      const hit = tbPickMegaStoneWork(save, key, now);
      if (!hit) continue;
      const why = startGemLoop(key, hit.sec);
      if (!why) {
        state.tbMegaStoneCur = key;
        tbAddLog('▶ 启动超级石循环：' + displayItem(key) + '（' + (hit.sec === 'spot' ? '定点' : '野生') + '）');
        refreshUi();
        return true;
      }
    }
    state.tbMegaStoneCur = '';
    return false;
  }

  // 7. 每日全自动一条龙日程队列（方块Boss 2/2 → 糖果工厂 2/2 → 已手动抽签确认的每日团体战；每项进场均主动优化阵容）
  function tbBlocQuota(save, now = Date.now()) {
    const today = parisDayStr(now);
    const perDay = 1 + (megaRaidUnlocked(state.data, save) ? 1 : 0);
    const done = save?.bloc?.played === today ? (+save.bloc.runs || 1) : 0;
    const unlocked = (save?.adv?.unlocked ?? 0) >= 82 || !!save?.bloc?.played;
    return { perDay, done, left: Math.max(0, perDay - done), unlocked };
  }
  function tbCandyQuota(save, now = Date.now()) {
    const today = parisDayStr(now);
    const perDay = 1 + (megaRaidUnlocked(state.data, save) ? 1 : 0);
    const done = save?.candy?.played === today ? (+save.candy.runs || 1) : 0;
    const running = save?.adv?.tower?.kind === 'candy';
    const unlocked = (save?.adv?.unlocked ?? 0) >= 47 || !!save?.candy?.played;
    return { perDay, done, left: Math.max(0, perDay - done), running, unlocked };
  }
  function tbDailyRaidStatus(save, now = Date.now()) {
    const today = parisDayStr(now);
    const drawn = !!(save?.dayDraw?.day === today && save?.dayDraw?.reg);
    const reg = drawn ? save.dayDraw.reg : '';
    const done = !!(drawn && save?.raids?.done?.[reg + '|' + today]);
    const pity = drawn ? +(save?.raids?.pity?.[reg]?.date === today ? (save.raids.pity[reg].n || 0) : 0) : 0;
    const running = !!save?.adv?.event?.raid;
    return { drawn, reg, done, ready: drawn && !done, pity, running };
  }

  // 通用事件选人窗主动优化（团战调用 runRaidClear；糖果工厂调用真引擎 pickCandyFactoryTeam；方块Boss调用 pickBlocBossTeam）
  async function tbOptimizeEventPicker(mode, expectedSize = 6) {
    const ready = await tbWaitFor(() => document.querySelector('#evt-team .slot, #evt-pop #evt-opt, #evt-pick.open'), 2600, 100);
    if (!ready) return false;
    let optimized = false;
    if (mode === 'raid') {
      const rc = await tbWaitFor(() => raidContext(), 1800, 100);
      if (rc) {
        await runRaidClear(rc);
        optimized = true;
        await sleep(320);
      }
    } else if (mode === 'candy' && state.data && state.engine) {
      const cf = candyFactoryContext();
      const dayType = cf?.dayType || document.querySelector('#evt-pick-head .evt-meta .type[data-type], #evt-pop .evt-meta .type[data-type]')?.dataset?.type || 'normal';
      const res = pickCandyFactoryTeam(dayType, readSave(), expectedSize);
      if (res?.team?.length) {
        const applied = await applyToEventPicker(res.team);
        if (applied >= Math.min(expectedSize, res.team.length)) {
          optimized = true;
          tbAddLog('🍬 糖果工厂已按今日属性(' + ((typeof ZH_TYPES !== 'undefined' && ZH_TYPES[dayType]) || dayType) + ')优配 6 人队（预计 ~' + Math.round(res.sim.avgFloor) + ' 层）');
          await sleep(220);
        }
      }
    } else if (mode === 'bloc' && state.data && state.engine) {
      const bb = blocBossContext();
      const res = pickBlocBossTeam(bb?.bossId || null, bb?.taste || '', readSave(), expectedSize);
      if (res?.team?.length) {
        const applied = await applyToEventPicker(res.team);
        if (applied >= Math.min(expectedSize, res.team.length)) {
          optimized = true;
          tbAddLog('🧊 方块Boss 已优配 150s 总伤最高 10 人队');
          await sleep(220);
        }
      }
    }
    if (!optimized) {
      const optBtn = document.querySelector('#evt-pick.open #evt-opt, #evt-pop #evt-opt');
      if (optBtn && tbClickable(optBtn)) {
        optBtn.click();
        optimized = true;
        await sleep(480);
      }
      // 二次校验：若槽位仍未满，按当前盒子高阶/高战力自动补满（严格避开外出宠）
      const filledNow = $$('#evt-team .slot[data-uid]').length;
      if (filledNow < expectedSize && state.data && state.engine) {
        const curSave = readSave();
        const cap = state.data.cfg?.MAX_LEVEL ?? 100;
        const cands = projectCandidates(state.engine, state.data, curSave, cap, { anyRegion: true, branches: false, realLevel: true, linkStash: false });
        const dayType = document.querySelector('#evt-pick-head .evt-meta .type[data-type], #evt-pop .evt-meta .type[data-type]')?.dataset?.type || '';
        cands.sort((a, b) => {
          const effA = dayType ? Math.max(...(a.species.types || []).map(t => state.chart?.[t]?.[dayType] ?? 1)) : 1;
          const effB = dayType ? Math.max(...(b.species.types || []).map(t => state.chart?.[t]?.[dayType] ?? 1)) : 1;
          const pA = ((a.mon.rank || 0) * 180 + bstOf(state.data, a.species.id)) * (effA > 1 ? 1.25 : 1) * (a.mon.level >= cap ? 1 : 0.6);
          const pB = ((b.mon.rank || 0) * 180 + bstOf(state.data, b.species.id)) * (effB > 1 ? 1.25 : 1) * (b.mon.level >= cap ? 1 : 0.6);
          return pB - pA;
        });
        const fallbackOpts = { species: false, maxLegends: mode === 'raid' ? (state.data.cfg?.RAID?.LEGENDS ?? 1) : Infinity, maxMegas: 1 };
        const picked = [];
        for (const c of cands) {
          if (picked.length >= expectedSize) break;
          if ((mode === 'candy' || mode === 'bloc') && !canUseForCandyOrBloc(curSave, c.mon)) continue;
          if (!isTeamLegal(picked.concat([c]), state.data, fallbackOpts)) continue;
          picked.push(c);
        }
        if (picked.length) {
          await applyToEventPicker(picked);
          optimized = true;
          await sleep(260);
        }
      }
    }
    const closeBtn = document.querySelector('#evt-pick.open [data-evt-close], #evt-pop [data-evt-close], #evt-pop .close, #evt-pop .dc-x');
    if (closeBtn) closeBtn.click();
    else document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await tbWaitFor(() => !document.querySelector('#evt-pick.open'), 1800, 80);
    await sleep(180);
    return optimized;
  }

  async function tbOpenRaidSubPage(pageName) {
    const raidTab = document.querySelector('#tabs button[data-screen="raid"]');
    if (!raidTab || !tbClickable(raidTab)) return false;
    raidTab.click();
    await tbWaitFor(() => document.querySelector('#screen-raid.active'), 2500, 100);
    await sleep(220);
    // 若已在其他活动子页，先点返回回到活动首页
    const back = document.querySelector('#screen-raid .rh-back[data-raid-page="home"]');
    if (back && tbClickable(back)) { back.click(); await sleep(240); }
    const card = await tbWaitFor(() => document.querySelector('#screen-raid [data-raid-page="' + pageName + '"]'), 2400, 100);
    if (!card || !tbClickable(card)) return false;
    card.click();
    await sleep(320);
    return true;
  }

  async function tbStartDailyBloc() {
    state.tbDailyBusy = true;
    let started = false;
    try {
      await tbWithLock('日常·启动能量方块Boss', async () => {
        if (!await tbOpenRaidSubPage('bloc')) {
          state.tbDailySkipUntil.bloc = Date.now() + 90e3;
          tbAddLog('跳过能量方块Boss（活动页未就绪，90s 后重试）');
          return;
        }
        await tbWaitFor(() => document.querySelector('[data-bb-team], [data-bb-go]'), 2800, 100);
        // 进场前主动优化 10 人阵容
        const teamBtn = document.querySelector('button[data-bb-team]');
        if (teamBtn && tbClickable(teamBtn)) {
          teamBtn.click();
          await tbOptimizeEventPicker('bloc', 10);
          tbAddLog('🧊 方块Boss 进场前已主动优化 10 人队');
        }
        const goBtn = await tbWaitFor(() => document.querySelector('button[data-bb-go]:not([disabled])'), 2000, 100);
        if (!goBtn || !tbClickable(goBtn)) {
          state.tbDailySkipUntil.bloc = Date.now() + 90e3;
          tbAddLog('跳过能量方块Boss（挑战按钮不可用，90s 后重试）');
          return;
        }
        const beforeDone = tbBlocQuota(readSave()).done;
        goBtn.click();
        await sleep(350);
        state.tbDailyActive = { kind: 'bloc', since: Date.now(), runsBefore: beforeDone };
        tbAddLog('🧊 已开打能量方块Boss（约需 2.5 分钟，期间不切屏打断）');
        started = true;
      }, 30000);
      return started;
    } finally {
      state.tbDailyBusy = false;
    }
  }

  async function tbStartDailyCandy() {
    state.tbDailyBusy = true;
    let started = false;
    try {
      await tbWithLock('日常·启动糖果工厂', async () => {
        if (!await tbOpenRaidSubPage('candy')) {
          state.tbDailySkipUntil.candy = Date.now() + 90e3;
          tbAddLog('跳过糖果工厂（活动页未就绪，90s 后重试）');
          return;
        }
        await tbWaitFor(() => document.querySelector('[data-cr-team], [data-cr-go]'), 2800, 100);
        // 仅新开一轮时主动优化 6 人阵容（恢复中断中的旧局则直接点继续）
        if (!readSave()?.candy?.run) {
          const teamBtn = document.querySelector('[data-cr-team]');
          if (teamBtn && tbClickable(teamBtn)) {
            teamBtn.click();
            await tbOptimizeEventPicker('candy', 6);
            tbAddLog('🍬 糖果工厂进场前已主动优化 6 人队');
          }
        }
        const goBtn = await tbWaitFor(() => document.querySelector('button[data-cr-go]:not([disabled])'), 2000, 100);
        if (!goBtn || !tbClickable(goBtn)) {
          state.tbDailySkipUntil.candy = Date.now() + 90e3;
          tbAddLog('跳过糖果工厂（出发按钮不可用，90s 后重试）');
          return;
        }
        const beforeDone = tbCandyQuota(readSave()).done;
        goBtn.click();
        await tbWaitFor(tbOnAdv, 2500, 100);
        state.tbDailyActive = { kind: 'candy', since: Date.now(), runsBefore: beforeDone };
        tbAddLog('🍬 已启动每日糖果工厂全自动推塔');
        started = true;
      }, 30000);
      return started;
    } finally {
      state.tbDailyBusy = false;
    }
  }

  async function tbStartDailyRaid(reg) {
    state.tbDailyBusy = true;
    let started = false;
    try {
      await tbWithLock('日常·启动每日团体战(' + capText(reg) + ')', async () => {
        // 严格二次确认：绝不代用户自动抽签，只打已手动确认好的地区
        const sCheck = tbDailyRaidStatus(readSave());
        if (!sCheck.ready || sCheck.reg !== reg) return;
        if (!await tbOpenRaidSubPage('chroma')) {
          state.tbDailySkipUntil.raid = Date.now() + 90e3;
          tbAddLog('跳过每日团体战（活动页未就绪，90s 后重试）');
          return;
        }
        await tbWaitFor(() => document.querySelector('[data-raid-edit="' + reg + '"], [data-raid-go="' + reg + '"]'), 2800, 100);
        // 进场前调用「⚡ 最快通关」主动优化我方 2 人 + 最强 2 名队友
        const editBtn = document.querySelector('button[data-raid-edit="' + reg + '"]');
        if (editBtn && tbClickable(editBtn)) {
          editBtn.click();
          await tbOptimizeEventPicker('raid', 2);
          tbAddLog('⚔️ 每日团体战进场前已主动优化最高 DPS 阵容与队友');
        }
        const goBtn = await tbWaitFor(() => document.querySelector('button[data-raid-go="' + reg + '"]:not([disabled])'), 2200, 100);
        if (!goBtn || !tbClickable(goBtn)) {
          state.tbDailySkipUntil.raid = Date.now() + 90e3;
          tbAddLog('跳过每日团体战（开打按钮不可用，90s 后重试）');
          return;
        }
        goBtn.click();
        await tbWaitFor(tbOnAdv, 2500, 100);
        state.tbDailyActive = { kind: 'raid', since: Date.now(), reg };
        tbAddLog('⚔️ 已启动每日团体战：' + capText(reg) + '（刷到出闪自动返回）');
        started = true;
      }, 32000);
      return started;
    } finally {
      state.tbDailyBusy = false;
    }
  }

  function tbTickDailyQueue(save, now, force = false) {
    if (state.tbDailyBusy || !state.data) return false;
    const blocQ = tbBlocQuota(save, now);
    const candyQ = tbCandyQuota(save, now);
    const raidSt = tbDailyRaidStatus(save, now);

    // 1. 监控正在执行中的日常长任务（不占锁，等游戏自然结算）
    if (state.tbDailyActive) {
      const act = state.tbDailyActive;
      if (act.kind === 'bloc') {
        if (blocQ.done > act.runsBefore) {
          const got = save.bloc?.last?.got || 0;
          const rb = save.bloc?.last?.rb || 0;
          state.tbDailyActive = null;
          tbPlayBeep();
          tbAddLog('🧊 方块Boss 结算完成（本次约获 ' + got + ' 单色 + ' + rb + ' 彩虹方块，今日 ' + blocQ.done + '/' + blocQ.perDay + '）');
          refreshUi();
        } else if (now - act.since > 260000) {
          state.tbDailyActive = null;
          tbAddLog('⚠️ 方块Boss 等待超时(4.3分)，自动继续后续日程');
          refreshUi();
        } else {
          return true; // 战斗演出中（~2.5分钟），严禁切屏打断！
        }
      } else if (act.kind === 'candy') {
        if (candyQ.running) return true;
        if (candyQ.done > act.runsBefore || now - act.since > 20000) {
          const g = save.candy?.last?.got || {};
          state.tbDailyActive = null;
          tbPlayBeep();
          tbAddLog('🍬 糖果工厂结算完成（神奇+' + (g['rare-candy'] || 0) + ' / XL+' + (g['exp-candy-xl'] || 0) + ' / Big+' + (g['exp-candy-big'] || 0) + '，今日 ' + candyQ.done + '/' + candyQ.perDay + '）');
          refreshUi();
        } else {
          return true;
        }
      } else if (act.kind === 'raid') {
        if (raidSt.done) {
          state.tbDailyActive = null;
          tbPlayBeep();
          tbAddLog('✨ 每日团体战(' + capText(act.reg) + ')已出闪通关！');
          refreshUi();
        } else if (raidSt.running) {
          return true;
        } else if (now - act.since > 20000) {
          state.tbDailyActive = null;
          refreshUi();
        } else {
          return true;
        }
      }
    }

    if (!state.tbDailyAuto && !force) return false;

    // 2. 按顺序调度未完成的日常：方块Boss → 糖果工厂 → 已手动确认抽签的每日团体战
    const needBloc = state.tbDailyBloc && blocQ.unlocked && blocQ.left > 0 && (state.tbDailySkipUntil.bloc || 0) <= now;
    const needCandy = state.tbDailyCandy && candyQ.unlocked && (candyQ.left > 0 || candyQ.running) && (state.tbDailySkipUntil.candy || 0) <= now;
    const needRaid = state.tbDailyRaid && raidSt.ready && (state.tbDailySkipUntil.raid || 0) <= now;

    if (!needBloc && !needCandy && !needRaid) {
      // 全部日常已打完：如果先前是从某个普通章切出来的，安全切回原挂机章继续练级
      if (state.tbDailyBackCh != null && !save.adv?.event && !save.adv?.tower && !save.adv?.zone) {
        const back = state.tbDailyBackCh;
        state.tbDailyBackCh = null;
        if (save.adv?.chapter !== back || !tbOnAdv()) {
          tbAddLog('📅 今日日常日程全部完成，切回原挂机章');
          tbEnterChapterSafe(back);
          return true;
        }
      }
      return false;
    }

    if (state.tbDailyBackCh == null && !save.adv?.event && !save.adv?.tower && !save.adv?.zone && !save.adv?.league) {
      state.tbDailyBackCh = save.adv?.chapter ?? 0;
    }
    if (state.loop?.running) state.loop.stop('切入每日自动日程');

    if (needBloc) { tbStartDailyBloc(); return true; }
    if (needCandy) { tbStartDailyCandy(); return true; }
    if (needRaid) { tbStartDailyRaid(raidSt.reg); return true; }
    return false;
  }

  // 8. 统一优先级总控调度器（所有挂机项目共享统一排程 + 自由上下排序 + 高优安全抢占 + 默认挂机章兜底）
  const TB_SCHED_META = {
    mraid: { icon: '🔥', name: '天气超级团战', cfgTab: 'mega', tip: '如愤怒之湖暴鲤龙等 10 颗限时 1h 天气团战，刷出自动进场，出货或到点自动切走' },
    daily: { icon: '📅', name: '每日一条龙', cfgTab: 'daily', tip: '方块Boss(2/2) → 糖果工厂(2/2) → 已手动抽签确认的每日团体战（每项自动优化队）' },
    roam: { icon: '🧭', name: '游走神兽追猎', cfgTab: 'elite', tip: '监测到白名单内未捕获游走刷新时自动切去追猎' },
    elite: { icon: '⚔️', name: '精英首通接力', cfgTab: 'elite', tip: '按精英队列挂首通拿传说宝石（进行中不粗暴抢占）' },
    legend: { icon: '🐉', name: '传说洞窟抓宠', cfgTab: 'elite', tip: '按定点传说队列自动补满6人队连抓，抓完自动接力' },
    mstone: { icon: '💎', name: '野生/定点超级石', cfgTab: 'mega', tip: '按超级石队列自动卡天气/时段循环刷石（绝不误入团战）' },
    home: { icon: '🎓', name: '默认挂机章兜底', cfgTab: 'sched', tip: '上面高优项目都没活干或天气未到时，稳稳回到此章挂机练级' },
  };
  const tbSaveSchedItems = () => { try { localStorage.setItem('pcopt-sched-items', JSON.stringify(state.tbSchedItems)); } catch {} };

  function tbTickLegendQueue(save, now, force = false) {
    if ((!state.tbLegRunning && !force) || state.tbLegBusy) return false;
    const beforeLen = state.tbLegQueue.length;
    const caughtNow = state.tbLegQueue.filter(id => tbIsCaught(save, id));
    state.tbLegQueue = state.tbLegQueue.filter(id => !tbIsCaught(save, id));
    if (state.tbLegQueue.length !== beforeLen) {
      tbSaveQueue();
      state.tbLegEnteredId = null;
      state.tbLegOutSince = 0;
      tbPlayBeep();
      tbAddLog('🎉 已捕获：' + caughtNow.map(displayName).join('、') + '，准备接力下一只');
      refreshUi();
    }
    if (!state.tbLegQueue.length) {
      state.tbLegRunning = false;
      tbSaveLegRunning();
      tbPlayBeep();
      tbAddLog('🏆 传说队列已全部捕获完成！');
      refreshUi();
      return false;
    }
    const curZ = save.adv?.zone;
    const inNormalZone = !!(curZ && !curZ.elite && !curZ.chroma && !curZ.mch);
    if (inNormalZone) {
      const curId = +curZ.id;
      const curZoneObj = (state.legends?.zones || []).find(z => +z.id === curId);
      const stillTarget = state.tbLegQueue.includes(curId) && !tbIsCaught(save, curId) && (!curZoneObj || tbLegendZoneOpenNow(curZoneObj, save, now).ok);
      if (stillTarget) {
        state.tbLegOutSince = 0;
        // 防止在洞窟内意外处于暂停态导致死等
        if (save.adv?.paused && tbOnAdv() && tbIdleMs() >= 15000) {
          const playBtn = document.querySelector('#adv-pause, #screen-adventure button[data-act="pause"], #screen-adventure .btn-pause');
          if (playBtn && tbClickable(playBtn)) { playBtn.click(); tbAddLog('▶ 检测到传说洞窟暂停，已自动恢复战斗'); }
        }
        return true;
      }
      // 当前所在洞窟已捕获、不在队列或已到点关闭：立刻放行切去下一只！
      state.tbLegEnteredId = null;
      state.tbLegOutSince = 0;
    }
    if (state.tbLegEnteredId != null) {
      if (!state.tbLegOutSince) state.tbLegOutSince = now;
      if (now - state.tbLegOutSince >= 5000) { state.tbLegEnteredId = null; state.tbLegOutSince = 0; }
      else return true;
    }
    const nextId = state.tbLegQueue.find(id => {
      if ((state.tbLegSkipUntil?.[id] || 0) > now) return false;
      const z = (state.legends?.zones || []).find(x => +x.id === +id);
      return !z || tbLegendZoneOpenNow(z, save, now).ok;
    });
    if (!nextId) {
      const soonest = Math.min(...state.tbLegQueue.map(id => (state.tbLegSkipUntil?.[id] || (now + 60000))));
      state.tbNote = '队列暂无此刻开放的传说洞窟，' + Math.max(1, Math.ceil((soonest - now) / 1000)) + 's 后复检';
      return false;
    }
    tbEnterLegendZone(nextId).catch(() => { state.tbLegBusy = false; });
    return true;
  }

  // 纯内存判定任意总控项目的实时就绪/运行/不可打断状态
  function tbSchedStatusOf(id, save, now = Date.now()) {
    if (!save || !state.data) return { ok: false, active: false, uninterruptible: false, badge: '数据加载中' };
    if (id === 'mraid') {
      const mch = save.adv?.zone?.mch;
      const active = !!mch;
      const board = megaRaidBoard(state.data, save, now) || [];
      const filter = state.tbMegaRaidFilter || [];
      const pool = board.filter(r => r.open && r.unlocked && r.can && !tbMegaStoneDone(save, r.key, state.tbMegaStopMode) && (!filter.length || filter.includes(r.key)));
      const live = pool.find(r => r.live && (state.tbMegaRaidSkipUntil?.[r.key] || 0) <= now);
      if (active) {
        const done = tbMegaStoneDone(save, mch, state.tbMegaStopMode);
        return { ok: true, active: true, uninterruptible: false, badge: done ? '🎉 已出货，撤离中' : ('🟢 团战中：' + displayItem(mch).replace(/进化石$/, '石')) };
      }
      if (live) return { ok: true, active: false, uninterruptible: false, badge: '🟢 就绪：' + displayItem(live.key).replace(/进化石$/, '石') + '(至' + hhmm(new Date(live.until)) + ')' };
      const nextUp = pool.filter(r => r.next).sort((a, b) => a.next - b.next)[0];
      return { ok: false, active: false, uninterruptible: false, badge: !pool.length ? '✅ 心愿已全齐' : (nextUp ? ('🟡 待命：' + hhmm(new Date(nextUp.next)) + ' ' + displayItem(nextUp.key).replace(/进化石$/, '石')) : '🟡 等待天气') };
    }
    if (id === 'daily') {
      const bq = tbBlocQuota(save, now), cq = tbCandyQuota(save, now), rs = tbDailyRaidStatus(save, now);
      const inBloc = state.tbDailyActive?.kind === 'bloc';
      const active = !!(state.tbDailyActive || cq.running || rs.running);
      const uninterruptible = !!(inBloc || cq.running);
      const needB = state.tbDailyBloc && bq.unlocked && bq.left > 0 && (state.tbDailySkipUntil.bloc || 0) <= now;
      const needC = state.tbDailyCandy && cq.unlocked && (cq.left > 0 || cq.running) && (state.tbDailySkipUntil.candy || 0) <= now;
      const needR = state.tbDailyRaid && rs.ready && (state.tbDailySkipUntil.raid || 0) <= now;
      const todo = [];
      if (needB) todo.push('方块' + bq.done + '/' + bq.perDay);
      if (needC) todo.push('糖果' + cq.done + '/' + cq.perDay);
      if (needR) todo.push('团战(' + capText(rs.reg) + ')');
      if (active) return { ok: true, active: true, uninterruptible, badge: '🟢 执行中：' + (inBloc ? '方块Boss' : (cq.running ? '糖果工厂' : '每日团战')) };
      if (todo.length) return { ok: true, active: false, uninterruptible: false, badge: '🟢 待打：' + todo.join(' · ') };
      return { ok: false, active: false, uninterruptible: false, badge: (!rs.drawn && state.tbDailyRaid) ? '✅ 方块/糖果已满(团战待手动抽签)' : '✅ 今日已全部完成' };
    }
    if (id === 'roam') {
      const active = !!state.hunt?.running;
      const actList = (roamList(save, now) || []).filter(r => r.until > now && !tbIsCaught(save, r.id));
      const allowed = state.tbRoamFilter.length ? actList.filter(r => state.tbRoamFilter.includes(+r.id)) : actList;
      if (active) return { ok: true, active: true, uninterruptible: false, badge: '🟢 追猎中：' + displayName(state.huntSel) };
      if (allowed.length) return { ok: true, active: false, uninterruptible: false, badge: '🟢 刷新中：' + displayName(allowed[0].id) + '(余' + Math.max(1, Math.round((allowed[0].until - now) / 60000)) + '分)' };
      const roamRemain = (state.legends?.zones || []).filter(z => z.roam && !tbIsCaught(save, z.id)).length;
      return { ok: false, active: false, uninterruptible: false, badge: roamRemain ? '🟡 待命中（暂无匹配游走刷新）' : '✅ 游走神兽全齐' };
    }
    if (id === 'elite') {
      const active = !!(save.adv?.league || save.adv?.zone?.elite || save.adv?.zone?.chroma);
      const validQ = state.tbEliteQueue.filter(k => { const it = tbParseEliteKey(k); return it && tbEliteCleared(save, it) < 5; });
      const nextK = validQ.find(k => (state.tbEliteSkipUntil?.[k] || 0) <= now);
      if (active) return { ok: true, active: true, uninterruptible: true, badge: '🟢 攻坚中（不可中途打断）' };
      if (nextK) return { ok: true, active: false, uninterruptible: false, badge: '🟢 排队中：' + tbEliteTargetLabel(save, nextK) + ' (' + validQ.length + '关)' };
      return { ok: false, active: false, uninterruptible: false, badge: validQ.length ? '🟡 冷却重试中' : '⚪ 队列为空（点⚙配置）' };
    }
    if (id === 'legend') {
      const curZ = save.adv?.zone;
      const inNorm = !!(curZ && !curZ.elite && !curZ.chroma && !curZ.mch);
      const uncaught = state.tbLegQueue.filter(zId => !tbIsCaught(save, zId));
      const openNow = zId => {
        if ((state.tbLegSkipUntil?.[zId] || 0) > now) return false;
        const z = (state.legends?.zones || []).find(x => +x.id === +zId);
        return !z || tbLegendZoneOpenNow(z, save, now).ok;
      };
      const active = !!(inNorm && uncaught.includes(+curZ.id) && openNow(+curZ.id));
      const nextId = uncaught.find(openNow);
      if (active) return { ok: true, active: true, uninterruptible: false, badge: '🟢 洞窟中：' + displayName(curZ.id) };
      if (nextId) return { ok: true, active: false, uninterruptible: false, badge: '🟢 排队中：' + displayName(nextId) + ' (' + uncaught.length + '只)' };
      return { ok: false, active: false, uninterruptible: false, badge: uncaught.length ? '🟡 时段/月相未开或冷却中' : '⚪ 队列为空（点⚙配置）' };
    }
    if (id === 'mstone') {
      const active = !!(state.loop?.running && (state.loop.target?.kind === 'gem' || state.loop.target?.kind === 'gem-spot'));
      const waitingW = active && state.loop.status === 'waiting' && /等待/.test(state.loop.last || '');
      const remain = state.tbMegaStoneQueue.filter(k => !tbMegaStoneDone(save, k, state.tbMegaStopMode));
      const hitKey = remain.find(k => tbPickMegaStoneWork(save, k, now));
      if (active && !waitingW) return { ok: true, active: true, uninterruptible: false, badge: '🟢 刷石中：' + displayItem(state.tbMegaStoneCur || state.loop.target?.item || '').replace(/进化石$/, '石') };
      if (hitKey) return { ok: true, active: false, uninterruptible: false, badge: '🟢 可刷：' + displayItem(hitKey).replace(/进化石$/, '石') + ' (' + remain.length + '颗)' };
      return { ok: false, active: false, uninterruptible: false, badge: remain.length ? ('🟡 队列天气未到 (' + remain.length + '颗)') : '⚪ 队列为空（点⚙配置）' };
    }
    // home fallback（若正开启愤怒之湖红暴鲤龙且尚未捕获，兜底优先刷愤怒之湖 ch=20；抓到后自动恢复原兜底章）
    const huntingRedG = !!(state.tbRedGyaraAuto && !save.adv?.gifts?.['red-gyarados']);
    const homeCh = huntingRedG ? 20 : (state.tbSchedHomeCh >= 0 ? state.tbSchedHomeCh : (save.adv?.chapter ?? 9));
    const onHome = !save.adv?.zone && !save.adv?.event && !save.adv?.league && !save.adv?.tower && onChapter(save, homeCh) && (!huntingRedG || hasLoop(save, 20));
    return { ok: true, active: onHome, uninterruptible: false, badge: huntingRedG ? '🔴 兜底刷红暴鲤龙：愤怒之湖(循环)' : ('🟢 兜底挂机：' + chapLabelAt(homeCh)) };
  }

  // 愤怒之湖必闪红色暴鲤龙（once: "red-gyarados"）自动开刷 + 捕获瞬间自动关循环并切回关都联盟/兜底章
  async function tbEnsureRedGyaradosRunning(save) {
    if (state.tbRedGyaraBusy) return false;
    state.tbRedGyaraBusy = true;
    try {
      const cur = save || readSave();
      if (!cur?.adv || cur.adv.gifts?.['red-gyarados']) return false;
      // 若当前已在愤怒之湖（ch=20）且只是没开循环，直接开 🔁 循环而不重开进度，避免清掉打到一半的步数
      if (!cur.adv.zone && onChapter(cur, 20) && !hasLoop(cur, 20)) {
        await tbWithLock('开启愤怒之湖循环', async () => {
          if (!await gotoMapScreen(12)) return;
          const row = await openChapterRow(20);
          if (row) await ensureChapterLoop(20, row);
          await tbGoAdventure();
        }, 22000);
        if (hasLoop(readSave(), 20)) tbAddLog('🔴 已为当前愤怒之湖（ch=20）开启 🔁 循环，保留进度继续等红暴鲤龙');
        return true;
      }
      if (cur.adv.zone) {
        await tbEnterChapterSafe(20);
        const afterExit = readSave();
        if (afterExit?.adv && !afterExit.adv.zone && onChapter(afterExit, 20) && !hasLoop(afterExit, 20)) {
          await tbWithLock('开启愤怒之湖循环', async () => {
            if (!await gotoMapScreen(12)) return;
            const row = await openChapterRow(20);
            if (row) await ensureChapterLoop(20, row);
            await tbGoAdventure();
          }, 22000);
        }
        return true;
      }
      await tbWithLock('开启愤怒之湖红暴鲤龙循环', async () => {
        const res = await restartChapterViaMap(20);
        if (res?.ok) tbAddLog('🔴 已进入愤怒之湖（ch=20）并开启循环，等抓必闪红暴鲤龙');
      }, 25000);
      return true;
    } finally {
      state.tbRedGyaraBusy = false;
      refreshUi();
    }
  }

  async function tbFinishRedGyarados() {
    state.tbRedGyaraBusy = true;
    try {
      const targetCh = state.tbSchedHomeCh >= 0 ? state.tbSchedHomeCh : 9;
      await tbWithLock('关闭愤怒之湖循环', async () => {
        if (hasLoop(readSave(), 20)) await dropChapterLoop(20);
      }, 22000);
      await tbEnterChapterSafe(targetCh);
      tbAddLog('✅ 已关闭愤怒之湖循环并切回 ' + chapLabelAt(targetCh) + ' 继续练级');
    } finally {
      state.tbRedGyaraBusy = false;
      refreshUi();
    }
  }

  function tbTickRedGyarados(save) {
    if (!save?.adv || state.tbRedGyaraBusy) return false;
    const caught = !!save.adv.gifts?.['red-gyarados'];
    if (!caught) {
      state.tbRedGyaraSeenUncaught = true;
      // 独立模式（未开总控）且用户开启了「自动挂红暴鲤龙」时，自动进入愤怒之湖 ch=20 并打开循环
      if (state.tbRedGyaraAuto && !state.tbSchedRunning && !save.adv.zone && !save.adv.event && !save.adv.league && !save.adv.tower
        && !state.loop?.running && !state.hunt?.running && !state.poke?.running && tbIdleMs() >= 5000) {
        if (!onChapter(save, 20) || !hasLoop(save, 20)) {
          tbEnsureRedGyaradosRunning(save);
          return true;
        }
      }
      return false;
    }
    // 已捕获 red-gyarados：无论是总控刷的、一键刷的还是手动挂愤怒之湖抓到的，只要刚从「未捕获→已捕获」且在愤怒之湖或开着开关，立刻收尾！
    const shouldFinish = state.tbRedGyaraAuto || (state.tbRedGyaraSeenUncaught && (onChapter(save, 20) || hasLoop(save, 20)));
    if (!shouldFinish) return false;
    state.tbRedGyaraAuto = false;
    state.tbRedGyaraSeenUncaught = false;
    try { localStorage.setItem('pcopt-red-gyara', '0'); } catch {}
    tbPlayBeep();
    tbAddLog('🎉 必闪红色暴鲤龙已捕获！正在自动关循环并切回兜底练级章…');
    tbFinishRedGyarados();
    return true;
  }

  // 平滑交接：切到新前台任务前先安全停掉旧循环
  function tbHandoffStop(nextId) {
    if (nextId !== 'mstone' && state.loop?.running) state.loop.stop('总控切至高优任务：' + (TB_SCHED_META[nextId]?.name || nextId));
    if (nextId !== 'roam' && state.hunt?.running) state.hunt.stop('总控切至高优任务：' + (TB_SCHED_META[nextId]?.name || nextId));
    if (nextId !== 'legend') { state.tbLegEnteredId = null; state.tbLegOutSince = 0; }
    if (nextId !== 'mstone') state.tbMegaStoneCur = '';
  }

  function tbTickScheduler(save, now) {
    if (!state.tbSchedRunning || !state.data) return false;
    const rows = state.tbSchedItems.map((it, idx) => ({ ...it, rank: idx + 1, st: tbSchedStatusOf(it.id, save, now) }));
    // 1. 若有不可中途打断的任务正在跑（方块Boss 2.5m / 糖果工厂 / 精英攻坚），绝不抢占，继续护航
    const lockedActive = rows.find(r => r.st.active && r.st.uninterruptible);
    let winner = lockedActive || rows.find(r => r.on && r.st.ok) || null;
    if (!winner) return false;

    // 2. 若当前任务仍在进行中且用户关闭了「高优自动抢占」，等当前任务自己结束再切
    if (!lockedActive && state.tbSchedCur && state.tbSchedCur !== winner.id) {
      const curRow = rows.find(r => r.id === state.tbSchedCur);
      if (curRow && curRow.on && curRow.st.ok && curRow.st.active && !state.tbSchedPreempt) {
        winner = curRow;
      }
    }

    // 3. 切换前台任务（含 15s 防抖，防止刚切完马上抖动）
    if (state.tbSchedCur !== winner.id) {
      const curRow = rows.find(r => r.id === state.tbSchedCur);
      const curStillOk = !!(curRow && curRow.on && curRow.st.ok && curRow.st.active);
      if (curStillOk && now - (state.tbSchedSwitchedAt || 0) < 15000) {
        winner = curRow;
      } else {
        const oldName = TB_SCHED_META[state.tbSchedCur]?.name || '待机';
        tbHandoffStop(winner.id);
        state.tbSchedCur = winner.id;
        state.tbSchedSwitchedAt = now;
        tbAddLog('🎛️ 总控调度：' + oldName + ' → #' + winner.rank + ' ' + (TB_SCHED_META[winner.id]?.name || winner.id));
        refreshUi();
      }
    }

    // 4. 分发执行胜出任务
    const homeCh = state.tbSchedHomeCh >= 0 ? state.tbSchedHomeCh : 9;
    const inNormalZone = !!(save.adv?.zone && !save.adv.zone.elite && !save.adv.zone.chroma && !save.adv.zone.mch);
    switch (winner.id) {
      case 'mraid':
        return tbTickMegaRaid(save, now, true);
      case 'daily':
        if (inNormalZone) { tbEnterChapterSafe(homeCh); return true; }
        return tbTickDailyQueue(save, now, true);
      case 'roam': {
        if (save.adv?.zone) { tbEnterChapterSafe(homeCh); return true; }
        if (state.hunt?.running) return true;
        const active = (roamList(save, now) || []).filter(r => r.until > now && !tbIsCaught(save, r.id));
        const allowed = state.tbRoamFilter.length ? active.filter(r => state.tbRoamFilter.includes(+r.id)) : active;
        if (allowed.length && now - (state.tbRoamLastTryAt || 0) >= 15000) {
          state.tbRoamLastTryAt = now;
          state.tbRoamStatus = '总控追猎：' + displayName(allowed[0].id);
          startRoamerHunt(allowed[0].id);
          refreshUi();
        }
        return true;
      }
      case 'elite':
        return tbTickEliteQueue(save, now, true);
      case 'legend':
        return tbTickLegendQueue(save, now, true);
      case 'mstone':
        if (save.adv?.zone) { tbEnterChapterSafe(homeCh); return true; }
        return tbTickMegaStoneQueue(save, now, true);
      case 'home': {
        const huntRedG = !!(state.tbRedGyaraAuto && !save.adv?.gifts?.['red-gyarados']);
        const targetCh = huntRedG ? 20 : homeCh;
        if (huntRedG && (save.adv?.zone || !onChapter(save, 20) || !hasLoop(save, 20))) {
          tbEnsureRedGyaradosRunning(save);
          return true;
        }
        if (save.adv?.zone || !onChapter(save, targetCh)) {
          tbEnterChapterSafe(targetCh);
        }
        return true;
      }
      default:
        return false;
    }
  }

  // 🛡️ 温和拟人节流 & 自动作息暂停核心时钟
  function tbAnyAutomationRunning() {
    return !!(state.tbSchedRunning || state.hunt?.running || state.loop?.running || state.poke?.running
      || state.tbLegRunning || state.tbEliteRunning || state.tbMegaStoneRunning
      || state.tbMegaRaidAuto || state.tbRoamAuto || state.tbDailyAuto || state.tbRedGyaraAuto
      || state.tbAutoUnder || state.tbAutoHatch || state.tbAutoBuddy || state.tbAutoTrainSwap);
  }
  function tbSafeStartManualBreak(now = Date.now()) {
    const bMin = Math.max(5, +state.tbSafeBreakMin || 25);
    const durMs = Math.round(bMin * 60000 * (0.9 + Math.random() * 0.2));
    state.tbSafeBreakUntil = now + durMs;
    state.tbSafeLastTick = now;
    tbAddLog(`🛡️ 已手动进入自动作息休眠（约 ${Math.round(durMs / 60000)} 分钟，期间停止切图/重启/收菜）`);
    refreshUi();
    return durMs;
  }
  function tbSafeEndBreak(now = Date.now()) {
    const was = tbSafeIsBreaking(now);
    state.tbSafeBreakUntil = 0;
    state.tbSafeWorkMs = 0;
    state.tbSafeWorkLimitMs = 0;
    state.tbSafeLastTick = now;
    if (was) tbAddLog('🛡️ 已提前结束休眠，平滑恢复自动挂机');
    refreshUi();
  }
  function tbSafeResetClock(now = Date.now()) {
    state.tbSafeWorkMs = 0;
    state.tbSafeWorkLimitMs = 0;
    state.tbSafeLastTick = now;
    tbAddLog('🛡️ 已归零连续挂机作息计时');
    refreshUi();
  }
  function tbSafeUpdateClock(now = Date.now(), inCritical = false) {
    if (state.tbSafeBreakUntil > 0) {
      if (now >= state.tbSafeBreakUntil) {
        state.tbSafeBreakUntil = 0;
        state.tbSafeWorkMs = 0;
        state.tbSafeWorkLimitMs = 0;
        state.tbSafeLastTick = now;
        tbAddLog('🛡️ 自动作息休眠结束，已平滑恢复挂机');
        refreshUi();
        return false;
      }
      state.tbSafeLastTick = now;
      return true;
    }
    const dt = state.tbSafeLastTick ? Math.max(0, now - state.tbSafeLastTick) : 0;
    state.tbSafeLastTick = now;
    if (dt >= 120000) {
      // 网页休眠或切走 ≥2 分钟视为自然休息，加速衰减疲劳计时
      state.tbSafeWorkMs = Math.max(0, (state.tbSafeWorkMs || 0) - dt * 2);
    } else if (tbAnyAutomationRunning()) {
      state.tbSafeWorkMs = (state.tbSafeWorkMs || 0) + dt;
    } else if (dt > 0) {
      state.tbSafeWorkMs = Math.max(0, (state.tbSafeWorkMs || 0) - dt * 2);
    }
    if (state.tbSafeRestOn && !inCritical && !state.tbLock && !state.busy) {
      if (!state.tbSafeWorkLimitMs) {
        const baseMs = Math.max(30, +state.tbSafeWorkMin || 150) * 60000;
        state.tbSafeWorkLimitMs = Math.round(baseMs * (0.9 + Math.random() * 0.2));
      }
      if (state.tbSafeWorkMs >= state.tbSafeWorkLimitMs) {
        const bMin = Math.max(5, +state.tbSafeBreakMin || 25);
        const durMs = Math.round(bMin * 60000 * (0.85 + Math.random() * 0.3));
        state.tbSafeBreakUntil = now + durMs;
        tbAddLog(`🛡️ 已连续自动挂机 ${Math.round(state.tbSafeWorkMs / 60000)} 分钟，进入自动作息休眠 ${Math.round(durMs / 60000)} 分钟`);
        refreshUi();
        return true;
      }
    }
    return false;
  }

  // 主稳定协调心跳（看门狗 + 清弹窗 + 宝石雷达 + 自动作息暂停 + 自动续树果 + 后台零打扰服务 + 总控优先级调度/独立模式）
  function tbTick() {
    const now = Date.now();
    // 0. 防死锁看门狗：state.busy (>45s) 或 tbLock (>35s) 意外卡住时自动强解
    if (state.busy) {
      if (!state.busySince) state.busySince = now;
      else if (now - state.busySince > 45000) {
        state.busy = false; state.busySince = 0;
        tbAddLog('🛡️ 看门狗：检测到优化器忙锁超时(45s)，已自动解锁恢复');
        refreshUi();
      }
    } else if (state.busySince) {
      state.busySince = 0;
    }
    if (state.tbLock) {
      if (!state.tbLockSince) state.tbLockSince = now;
      else if (now - state.tbLockSince > 35000) {
        state.tbLock = ''; state.tbLockSince = 0; state.tbLegBusy = false; state.tbEliteBusy = false; state.tbMegaRaidBusy = false; state.tbDailyBusy = false; state.tbRedGyaraBusy = false;
        tbAddLog('🛡️ 看门狗：检测到挂机锁超时(35s)，已自动释放');
        refreshUi();
      }
    } else if (state.tbLockSince) {
      state.tbLockSince = 0;
    }

    try { tbTryDismissPopups(); } catch {}
    if (state.busy || state.tbLock) return;
    const save = readSave();
    if (!save) return;

    tbUpdateTabTitle(save);
    try { tbCheckUnderShop(save); } catch {}

    const inBlocFight = state.tbDailyActive?.kind === 'bloc';
    const inCriticalMode = !!(save.adv?.event || save.adv?.league || save.adv?.tower || save.adv?.zone?.elite || save.adv?.zone?.chroma || inBlocFight);

    // 0.5 🛡️ 自动作息休眠检查：处于休眠窗口内暂停一切自动切图、重启、收菜与队列推进
    if (tbSafeUpdateClock(now, inCriticalMode)) return;

    // 冒险页原地自动续树果（零切屏，最高安全级）
    try { if (tbAutoEatBerries(save)) return; } catch {}

    // 1. 金蔓莓 Buff 提醒（仅非精英非超级团战的普通传说抓宠时提醒）
    if (save.adv?.zone && !save.adv.zone.elite && !save.adv.zone.chroma && !save.adv.zone.mch && !tbHasGoldenRazz(save) && now - (state.tbLastRazzTipAt || 0) >= 600e3) {
      state.tbLastRazzTipAt = now;
      tbAddLog('提醒：当前在传说区域未开「金色蔓莓果」');
    }

    // 2. 空闲自动回冒险页（方块Boss 2.5分钟演出期间严禁切回冒险页！）
    if (state.tbAutoReturnAdv && !tbOnAdv() && !inBlocFight && tbIdleMs() >= Math.max(20, state.tbIdleReturnSec) * 1000
      && !state.hunt?.running && !state.loop?.running && !state.poke?.running) {
      state.tbLastUserAt = now;
      tbWithLock('空闲自动回冒险页', async () => {
        if (await tbGoAdventure()) tbAddLog('空闲超 ' + state.tbIdleReturnSec + 's，已自动切回冒险页');
      }, 10000);
      return;
    }

    // 2.5 愤怒之湖必闪红色暴鲤龙自动监控（抓到瞬间自动关循环 + 切回关都联盟/兜底章）
    if (tbTickRedGyarados(save)) return;

    // 3. 后台零打扰穿插服务层（温和拟人模式额外叠加随机冷却抖动，避免机械整点周期触发）
    const bgJitter = state.tbSafeHuman ? (state.tbSafeBgJitterMs || (state.tbSafeBgJitterMs = Math.round(Math.random() * 28000))) : 0;
    const canBgPatrol = !inCriticalMode && !save.adv?.zone && !state.hunt?.running && !state.loop?.running && !state.poke?.running && tbIdleMs() >= (state.tbSafeHuman ? 18000 : 15000);
    if (state.tbAutoUnder && canBgPatrol && now - (state.tbLastUnderAt || 0) >= 120000 + bgJitter) {
      state.tbSafeBgJitterMs = Math.round(Math.random() * 28000);
      tbRunUndergroundPatrol();
      return;
    }
    if (state.tbAutoHatch && canBgPatrol && now - (state.tbLastHatchAt || 0) >= 60000 + bgJitter) {
      state.tbSafeBgJitterMs = Math.round(Math.random() * 28000);
      tbRunPensionHatch();
      return;
    }
    if (state.tbAutoTrainSwap && canBgPatrol && now - (state.tbLastTrainSwapAt || 0) >= 90000 + bgJitter) {
      state.tbSafeBgJitterMs = Math.round(Math.random() * 28000);
      tbRunTrainSwap();
      return;
    }
    if (state.tbAutoBuddy && !inCriticalMode && !save.adv?.zone && tbIdleMs() >= (state.tbSafeHuman ? 18000 : 15000) && now - (state.tbLastBuddyAt || 0) >= 60000 + bgJitter) {
      state.tbSafeBgJitterMs = Math.round(Math.random() * 28000);
      tbRunAutoBuddy();
      return;
    }

    // 4. 【统一优先级总控调度器】启用时全权按用户排列的 #1~#7 顺序统一调度与抢占！
    if (state.tbSchedRunning) {
      if (tbIdleMs() >= 10000 || state.tbDailyActive || save.adv?.zone || save.adv?.league || save.adv?.tower || save.adv?.event) {
        tbTickScheduler(save, now);
      }
      return;
    }

    // 5. 未启用总控时，兼容原有的独立开关模式
    if (state.tbEliteRunning && !state.hunt?.running && !state.loop?.running && !state.poke?.running) {
      tbTickEliteQueue(save, now);
      return;
    }
    const inEliteOrLeg = !!(save.adv?.league || save.adv?.zone?.elite || save.adv?.zone?.chroma || state.tbLegRunning || state.hunt?.running || state.poke?.running);
    if (!inEliteOrLeg && (state.tbDailyActive || (state.tbDailyAuto && !save.adv?.zone && !save.adv?.event && !save.adv?.tower && tbIdleMs() >= 15000))) {
      if (tbTickDailyQueue(save, now)) return;
    }
    if (!inCriticalMode && !state.tbLegRunning && !state.hunt?.running && !state.poke?.running
      && (save.adv?.zone?.mch || (state.tbMegaRaidAuto && !save.adv?.zone && tbIdleMs() >= 15000))) {
      if (tbTickMegaRaid(save, now)) return;
    }
    if (state.tbMegaStoneRunning && !inCriticalMode && !save.adv?.zone && !state.tbLegRunning && !state.hunt?.running && !state.poke?.running) {
      tbTickMegaStoneQueue(save, now);
    }
    if (state.tbRoamAuto && !state.tbLegRunning && !state.hunt?.running && !state.loop?.running && !state.poke?.running) {
      const blocked = !!(save.adv?.event || save.adv?.zone || save.adv?.league || save.adv?.tower);
      const active = (roamList(save, now) || []).filter(r => r.until > now && !tbIsCaught(save, r.id));
      const allowed = state.tbRoamFilter.length ? active.filter(r => state.tbRoamFilter.includes(+r.id)) : active;
      if (blocked) state.tbRoamStatus = '暂停（当前在活动/洞窟/联盟/塔内）';
      else if (!allowed.length) state.tbRoamStatus = active.length ? '刷新的游走不在白名单内' : '待命中（无未捕获游走刷新）';
      else if (now - (state.tbRoamLastTryAt || 0) >= 30000) {
        const next = allowed[0];
        state.tbRoamLastTryAt = now;
        state.tbRoamStatus = '自动追猎：' + displayName(next.id) + '（第 ' + (next.ch + 1) + ' 章）';
        tbAddLog('🧭 发现未捕获游走 ' + displayName(next.id) + '，启动追猎');
        startRoamerHunt(next.id);
        refreshUi();
      }
    }
    if (state.tbLegRunning && !state.hunt?.running && !state.loop?.running) {
      tbTickLegendQueue(save, now);
    }
  }

  // v1.20.9-lite.16：清晰版「🎒 道具与特殊宝可梦」渲染（含基格尔德细胞、花岩怪灵魂/抓花岩怪、剧情道具、特殊宝可梦一键开刷）
  function renderFarmItemsHtml(save, now = Date.now()) {
    const data = state.data;
    if (!data || !save) return '<div class="pcopt-mut">数据加载中…</div>';
    const adv = save.adv;
    const loop = state.loop;
    const pokeRun = state.poke;
    // 不再用快捷刷取锁死「一键开刷」——点任何道具/特殊宠都直接瞬切开刷！
    const lockNote = '';

    const farm = farmTargets(data, save);
    const farmLeft = farm.filter(t => !t.done);
    const curLoopKey = loop?.running && loop.target ? farmKey(loop.target) : '';
    const itemCards = farmLeft.length
      ? `<div class="pcopt-item-list">${farmLeft.map(t => {
          const key = farmKey(t);
          const isRun = curLoopKey === key;
          const chap = chapLabelAt(t.ch);
          const regTag = chapterRegionTag(data, t.ch);
          const zonesZh = (t.zones || []).map(zhZoneName).join(' → ');
          const title = t.kind === 'spiritomb' ? '👻 花岩怪（灵魂之塔定点）'
            : t.kind === 'soul' ? '👻 花岩怪灵魂'
              : t.kind === 'cell' ? '🧬 基格尔德细胞'
                : displayItem(t.item);
          let curN = 0, needN = 0, statTag = '', progHtml = '';
          if (t.kind === 'cell') {
            curN = keyHeld(save, t.item); needN = t.upTo || 100;
            const left = Math.max(0, needN - curN);
            statTag = `<span class="pcopt-tag ${isRun ? 'ok' : 'wild'}">${curN} / ${needN}（约还需 ${Math.ceil(left / (t.p || 0.05))} 场野战）</span>`;
            progHtml = `<div class="pcopt-prog"><i style="width:${Math.min(100, Math.round(curN / needN * 100))}%"></i></div>`;
          } else if (t.kind === 'soul') {
            curN = itemCount(save, t.item); needN = t.upTo || 108;
            const left = Math.max(0, needN - curN);
            statTag = `<span class="pcopt-tag ${isRun ? 'ok' : 'wild'}">${curN} / ${needN}（约还需 ${Math.ceil(left / (t.p || 0.2))} 只幽灵）</span>`;
            progHtml = `<div class="pcopt-prog"><i style="width:${Math.min(100, Math.round(curN / needN * 100))}%"></i></div>`;
          } else if (t.kind === 'spiritomb') {
            const nightNow = gameNight(data, save, now);
            statTag = `<span class="pcopt-tag ${nightNow ? 'ok' : 'wait'}">${nightNow ? '🟢 夜晚开放中' : '⏳ 等 20:00 夜晚'}</span>`;
          } else if (t.kind === 'quest') {
            curN = save.items?.[t.item] || 0; needN = t.upTo || 1;
            statTag = `<span class="pcopt-tag wild">${curN} / ${needN}</span>`;
            progHtml = `<div class="pcopt-prog"><i style="width:${Math.min(100, Math.round(curN / needN * 100))}%"></i></div>`;
          } else if (t.kind === 'loot') {
            statTag = `<span class="pcopt-tag">${Math.round((t.p || 0) * 100)}% 掉落</span>`;
          } else {
            statTag = '<span class="pcopt-tag">一次性剧情</span>';
          }
          const subLine = `第 ${t.ch + 1} 章${regTag} ${chap}${zonesZh ? ' · ' + zonesZh : ''}`;
          const noteLine = t.blocked ? `<div style="font-size:11px;color:#fde047">🔒 ${esc(t.why)}</div>`
            : (t.note ? `<div class="pcopt-mut" style="font-size:11px">${esc(t.note)}</div>` : '');
          const btnHtml = isRun
            ? `<button class="btn small" data-item-go="${esc(key)}">⏹ 停刷（${loop.status === 'restarting' ? '切图中…' : '第 ' + Math.max(1, loop.attempts) + ' 轮'}）</button>`
            : `<button class="btn small ${t.blocked ? 'ghost' : ''}" data-item-go="${esc(key)}" ${t.blocked ? 'disabled' : ''}>${t.kind === 'spiritomb' ? '⚡ 去抓花岩怪' : '▶ 一键开刷'}</button>`;
          return `<div class="pcopt-ms-card${isRun ? ' live' : ''}${t.blocked ? ' lock' : ''}">
            <div class="pcopt-ms-top">
              <div class="pcopt-ms-ico"><img src="${esc(itemSrc(t.item))}" alt="" data-fb-ico="1"></div>
              <div class="pcopt-ms-main">
                <div class="pcopt-ms-title"><b>${esc(title)}</b> ${statTag}</div>
                <div class="pcopt-ms-sub">${esc(subLine)}</div>
                ${progHtml}
              </div>
            </div>
            ${noteLine}
            <div class="pcopt-ms-acts">${btnHtml}</div>
          </div>`;
        }).join('')}</div>`
      : '<div class="pcopt-mut">所有收集素材与剧情道具已全部获得 ✓</div>';

    const loopStatusLine = loop?.running
      ? `🟢 循环运行中：${esc(zhStatus(loop.status))} · 第 ${Math.max(1, loop.attempts)} 轮${loop.last ? ' · ' + esc(loop.last) : ''}${loopProgress(loop.target, save) ? ' · ' + esc(loopProgress(loop.target, save)) : ''}`
      : (loop?.last ? `上次状态：${esc(loop.last)}` : '点任意道具卡的「▶ 一键开刷」自动截断循环，集齐自动停止并响铃提醒');

    const poke = specialSpawns(data, save, now);
    const curPokeKey = pokeRun?.running && pokeRun.target ? pokeKey(pokeRun.target) : '';
    const pokeCards = poke.length
      ? `<div class="pcopt-item-list">${poke.map(t => {
          const key = pokeKey(t);
          const isRun = curPokeKey === key;
          const chap = chapLabelAt(t.ch);
          const regTag = chapterRegionTag(data, t.ch);
          const zonesZh = (t.zones || []).map(zhZoneName).join('、');
          const conds = t.window?.src ? condsText(t.window.src) : stageConds(t.stage);
          const w = t.window;
          const openNow = !!(w && w.from <= now);
          const whenTag = !w ? '<span class="pcopt-tag">3天内无窗口</span>'
            : openNow ? '<span class="pcopt-tag ok">🟢 窗口开放中</span>'
              : `<span class="pcopt-tag wait">⏰ ${esc(dhm(w.from - now))}后（${esc(hhmm(new Date(w.from)))}）</span>`;
          const btnHtml = isRun
            ? `<button class="btn small" data-poke-go="${esc(key)}">⏹ 停止捕捉</button>`
            : `<button class="btn small ${t.blocked || !openNow ? 'ghost' : ''}" data-poke-go="${esc(key)}" ${t.blocked ? 'disabled' : ''}>▶ 一键捕捉</button>`;
          return `<div class="pcopt-ms-card${isRun ? ' live' : ''}${t.blocked ? ' lock' : ''}">
            <div class="pcopt-ms-top">
              <div class="pcopt-ms-ico">${sprOf(t.id, 30)}</div>
              <div class="pcopt-ms-main">
                <div class="pcopt-ms-title"><b>${esc(pokeName(data, t.id))}</b> ${whenTag}</div>
                <div class="pcopt-ms-sub">第 ${t.ch + 1} 章${esc(regTag)} ${esc(chap)} · ${esc(zonesZh)}${conds ? ' · ' + esc(conds) : ''}</div>
              </div>
            </div>
            ${t.why ? `<div style="font-size:11px;color:#fde047">🔒 ${esc(t.why)}</div>` : ''}
            <div class="pcopt-ms-acts">${btnHtml}</div>
          </div>`;
        }).join('')}</div>`
      : '<div class="pcopt-mut">暂无缺失的天气/时段特殊宝可梦 ✓</div>';

    const pokeStatusLine = pokeRun?.running
      ? `🟢 捕捉运行中：${esc(zhStatus(pokeRun.status))} · ${esc(pokeName(data, pokeRun.target?.id))}${pokeRun.attempts ? ' · 第 ' + pokeRun.attempts + ' 轮' : ''}${pokeRun.last ? ' · ' + esc(pokeRun.last) : ''}`
      : (pokeRun?.last ? `上次状态：${esc(pokeRun.last)}` : '缺失的天气/时段限定宝可梦，点击「▶ 一键捕捉」自动切图循环');

    const foldItems = !!state.tbFarmFoldItems;
    const foldPoke = !!state.tbFarmFoldPoke;
    const cellItem = farmLeft.find(t => t.kind === 'cell');
    const soulItem = farmLeft.find(t => t.kind === 'soul');
    const itemPills = [];
    if (loop?.running && loop.target && loop.target.kind !== 'gem' && loop.target.kind !== 'gem-spot') {
      const rName = loop.target.kind === 'cell' ? '细胞' : loop.target.kind === 'soul' ? '灵魂' : loop.target.kind === 'spiritomb' ? '花岩怪' : displayItem(loop.target.item);
      itemPills.push(`<span class="pcopt-tag ok">🟢 刷${esc(rName)}·第${Math.max(1, loop.attempts)}轮</span>`);
    }
    if (foldItems) {
      if (soulItem) itemPills.push(`<span class="pcopt-tag wild">👻 ${itemCount(save, soulItem.item)}/${soulItem.upTo || 108}</span>`);
      if (cellItem) itemPills.push(`<span class="pcopt-tag wild">🧬 ${keyHeld(save, cellItem.item)}/${cellItem.upTo || 100}</span>`);
    }
    const openPokeCnt = poke.filter(t => t.window && t.window.from <= now && !t.blocked).length;
    const pokePills = [];
    if (pokeRun?.running) {
      pokePills.push(`<span class="pcopt-tag ok">🟢 捕捉中:${esc(pokeName(data, pokeRun.target?.id))}</span>`);
    } else if (foldPoke && openPokeCnt > 0) {
      pokePills.push(`<span class="pcopt-tag ok">🟢 当前可抓 ${openPokeCnt} 只</span>`);
    }

    return `<div style="display:flex;flex-direction:column;gap:8px">
      ${lockNote}
      <div class="pcopt-tb-card">
        <div class="pcopt-tb-h" data-farm-fold="items" style="cursor:pointer;user-select:none" title="点击折叠或展开本区块">
          <span style="display:inline-flex;align-items:center;gap:5px;flex-wrap:wrap"><span>${foldItems ? '▶' : '▼'}</span><span>🎒 收集素材 & 剧情道具一键刷取（待刷 ${farmLeft.length} 项）</span>${itemPills.join('')}</span>
          <span style="display:inline-flex;align-items:center;gap:6px">
            ${loop?.running ? '<button class="btn small" data-act="stop-loop">⏹ 停止当前循环</button>' : ''}
            <span class="pcopt-mut" style="font-weight:400;font-size:11px">${foldItems ? '展开' : '收起'}</span>
          </span>
        </div>
        ${foldItems ? '' : `<div class="pcopt-mut" style="font-size:11.5px">${loopStatusLine}${adv?.paused ? ' · ⚠ 冒险已暂停' : ''}</div>${itemCards}`}
      </div>
      <div class="pcopt-tb-card">
        <div class="pcopt-tb-h" data-farm-fold="poke" style="cursor:pointer;user-select:none" title="点击折叠或展开本区块">
          <span style="display:inline-flex;align-items:center;gap:5px;flex-wrap:wrap"><span>${foldPoke ? '▶' : '▼'}</span><span>✨ 特殊天气 / 时段宝可梦捕捉器（缺失 ${poke.length} 只）</span>${pokePills.join('')}</span>
          <span style="display:inline-flex;align-items:center;gap:6px">
            ${pokeRun?.running ? '<button class="btn small" data-act="stop-poke">⏹ 停止捕捉</button>' : ''}
            <span class="pcopt-mut" style="font-weight:400;font-size:11px">${foldPoke ? '展开' : '收起'}</span>
          </span>
        </div>
        ${foldPoke ? '' : `<div class="pcopt-mut" style="font-size:11.5px">${pokeStatusLine}</div>${pokeCards}`}
      </div>
    </div>`;
  }

  // v1.20.9-lite.16：彻底重做的「💎 超级石中心」（清晰中文名 + 对应超级形态 + 精确开放时间/条件 + 筛选搜索 + 单击直接开打/开刷/排队列）
  function renderMegaCenterHtml(save, now = Date.now()) {
    const data = state.data;
    if (!data?.megaStones) return '<div class="pcopt-mut">游戏数据里还没有 Mega 石表</div>';
    if (megaGemMenuLocked(save)) {
      return '<div class="pcopt-lock">游戏的超级石菜单还锁着：存档解锁卡洛斯后这里自动开放。</div>';
    }
    const rows = megaStoneSources(data, save || {});
    const ctx = gemCtx(data, save, now, rows);
    const doneBoth = r => (r.ready + r.used) > 0 && (r.sReady + r.sUsed) > 0;
    const nonLegends = rows.filter(r => !r.legend);
    const pendingRows = nonLegends.filter(r => r.pending != null);
    const curLoopGem = (state.loop?.running && (state.loop.target?.kind === 'gem' || state.loop.target?.kind === 'gem-spot'))
      ? state.loop.target.item : '';

    // 推算野生/定点超级石在未来 48 小时内的下一次开放时间（支持昼夜与具体天气）
    const SLOT_MS = data.cfg?.WEATHER?.SLOT_MS ?? 36e5;
    const gemNextOpenMs = (when, at) => {
      if (!when) return null;
      const curSlot = Math.floor(now / SLOT_MS);
      const places = gemPlaces(ctx, at).filter(p => p.ch <= ctx.unlocked);
      for (let i = 1; i <= 48; i++) {
        const t = (curSlot + i) * SLOT_MS;
        if (when === 'day' || when === 'night') {
          if (phaseKey(data, t) === when) return t;
        } else if (SEASON_KEYS.includes(when)) {
          if (seasonAt(t) === when) return t;
        } else if (data.cfg?.WEATHER?.TYPES?.[when]) {
          if (!places.length || places.some(({ ch, step }) => weatherAt(data, save, { ch, step }, t) === when)) return t;
        } else return null;
      }
      return null;
    };

    // 为每颗超级石整理「主渠道 + 清晰时间/地点 + 排序权重」
    const items = nonLegends.map(r => {
      const done = doneBoth(r);
      const hasPlain = (r.ready + r.used) > 0;
      const hasShiny = (r.sReady + r.sUsed) > 0;
      const chs = gemChannels(data, r, ctx, save);
      const primary = chs.slice().sort((a, b) => (GEM_LEVEL_ORDER[a.level] ?? 9) - (GEM_LEVEL_ORDER[b.level] ?? 9))[0] || null;
      const sec = primary ? (GEM_SECTION_OF[primary.key] || 'other') : 'other';
      const raidRow = r.raid ? ctx.board.get(r.key) : null;
      const stoneName = displayItem(r.key);
      const megaName = r.mega ? displayName(r.mega) : '传说形态';
      const isLiveRaid = !!(raidRow && raidRow.live && raidRow.open && raidRow.unlocked && raidRow.can && !done);
      const isNow = !done && (r.pending != null || primary?.level === 'now' || (sec === 'spot' && primary?.coolOnly));
      const isRunning = curLoopGem === r.key || save.adv?.zone?.mch === r.key;

      // 生成一看就懂的「渠道 + 开放时间 + 地点」描述
      let kindBadge = '', timeLine = '', locLine = '';
      if (r.pending != null) {
        kindBadge = '<span class="pcopt-tag wait">🎁 待领取</span>';
        timeLine = '<span style="color:#fde047;font-weight:700">已掉落待领取！点右侧按钮直跳超级石面板</span>';
      } else if (done) {
        kindBadge = '<span class="pcopt-tag done">✅ 两版已齐</span>';
        timeLine = '普通版 + 闪光版均已收集完毕';
      } else if (sec === 'raid' && raidRow) {
        kindBadge = '<span class="pcopt-tag raid">🔥 天气超级团战</span>';
        const chStr = raidRow.ch >= 0 ? `第 ${raidRow.ch + 1} 章${chapterRegionTag(data, raidRow.ch)} ${chapLabelAt(raidRow.ch)}` : zhChapterName(r.raid?.chapter || '');
        const condStr = raidRow.when ? `需${zhCond(raidRow.when)}` : '';
        locLine = chStr + (condStr ? ` · ${condStr}` : '');
        if (!ctx.gate || !raidRow.unlocked) {
          timeLine = `<span class="pcopt-mut">🔒 ${esc(primary?.need || '未解锁')}</span>`;
        } else if (raidRow.live) {
          timeLine = `<span style="color:#4ade80;font-weight:700" data-tb-mraid-cd="${esc(r.key)}">🟢 开放中${raidRow.rowapExt ? '✨雾莲延2h' : ''} · 剩余 ${mmss(Math.max(0, raidRow.until - now))}（至 ${hhmm(new Date(raidRow.until))}）</span> <span class="pcopt-tag">🍇雾莲果可延2h</span>`;
        } else if (raidRow.next != null) {
          timeLine = `<span style="color:#fde047">⏰ ${esc(dhm(Math.max(0, raidRow.next - now)))}后开放（${hhmm(new Date(raidRow.next))}）</span> <span class="pcopt-tag">🍇雾莲果可延2h</span>`;
        } else {
          timeLine = `<span class="pcopt-mut">🌙 未来 24h 无开放窗口</span>`;
        }
      } else if (sec === 'wild' && r.wild) {
        kindBadge = '<span class="pcopt-tag wild">🌿 野外掉落</span> <span class="pcopt-tag ok" title="v0.6.33 修复：榴石果群战 5 只全部独立判定超级石">🍒 榴石果×5</span>';
        const wRate = r.wild.rateNow || r.wild.rate;
        const spots = primary?.rank?.place || gemSpots(data, ctx, r.wild.at).zones.join('、') || '全地区野外';
        const famLine = (r.wild.fam || []).slice(0, 3).map(displayName).join('/');
        locLine = `${spots}（刷 ${famLine} · 掉率 ${gemPct(wRate)}）`;
        if (primary?.level === 'now') {
          timeLine = `<span style="color:#4ade80;font-weight:700">🟢 现在可刷${r.wild.when ? '（当前满足' + zhCond(r.wild.when) + '）' : '（全天候）'}</span>`;
        } else if (primary?.level === 'wait') {
          const nextT = gemNextOpenMs(r.wild.when, r.wild.at);
          timeLine = nextT != null
            ? `<span style="color:#fde047">⏰ ${esc(dhm(Math.max(0, nextT - now)))}后开放（${hhmm(new Date(nextT))} · 需${esc(zhCond(r.wild.when))}）</span>`
            : `<span style="color:#fde047">⏳ 未来48h无窗口（需${esc(zhCond(r.wild.when))}，可先排入队列）</span>`;
        } else {
          timeLine = `<span class="pcopt-mut">🔒 ${esc(primary?.need || '未解锁')}</span>`;
        }
      } else if (sec === 'spot' && r.spot) {
        kindBadge = '<span class="pcopt-tag wild">📍 定点到访</span>';
        const spots = gemSpots(data, ctx, r.spot.at).full.join('、') || gemPlace(r.spot.at);
        const needTeam = (r.spot.team || []).map(displayName).join('+');
        locLine = `${spots}（每 ${r.spot.every} 场判定 · ${gemPct(r.spot.rate)}${needTeam ? ' · 需带 ' + needTeam : ''}）`;
        if (primary?.level === 'now') {
          timeLine = '<span style="color:#4ade80;font-weight:700">🟢 条件已满足，现在可刷</span>';
        } else if (primary?.coolOnly) {
          timeLine = `<span style="color:#7dd3fc">⚡ 战斗计数还差 ${r.cool} 场（可先开刷或自动接力）</span>`;
        } else {
          const nextT = r.spot.when && !gemCondNow(ctx, data, save, r.spot.when, r.spot.at) ? gemNextOpenMs(r.spot.when, r.spot.at) : null;
          timeLine = nextT != null
            ? `<span style="color:#fde047">⏰ ${esc(dhm(Math.max(0, nextT - now)))}后开放（${hhmm(new Date(nextT))} · ${esc(primary?.need || '需' + zhCond(r.spot.when))}）</span>`
            : `<span style="color:#fde047">⏳ ${esc(primary?.need || primary?.chip || '条件未满足')}</span>`;
        }
      } else if (primary) {
        const subKey = primary.sub || primary.key;
        const ms = gemMilestone(data, save, r, subKey, primary.shiny);
        const label = GEM_CH_LABEL[subKey] || subKey;
        const place = GEM_PLACE_OF[subKey] || '对应界面';
        kindBadge = `<span class="pcopt-tag">📦 ${esc(label)}</span>`;
        locLine = `${place}${ms?.detail ? ' · ' + ms.detail : ''}`;
        timeLine = primary.level === 'lock'
          ? `<span class="pcopt-mut">🔒 ${esc(primary.need || primary.chip)}</span>`
          : `<span style="color:#7dd3fc">${esc(ms?.text || primary.chip)}</span>`;
      }

      // 排序权重：运行中(0) → 待领取(1) → 团战开放中(2) → 野生/定点现在可刷(3) → 其他可推进(4) → 团战即将开放(5, 按next升序) → 野生/定点等待(6) → 团战今日无窗(7) → 未解锁(8) → 已齐(9)
      let order = 8, tie = 0;
      if (isRunning) { order = 0; }
      else if (r.pending != null) { order = 1; }
      else if (done) { order = 9; }
      else if (isLiveRaid) { order = 2; tie = raidRow.until || 0; }
      else if ((sec === 'wild' || sec === 'spot') && isNow) { order = 3; }
      else if (sec === 'other' && primary?.level === 'now') { order = 4; }
      else if (sec === 'raid' && raidRow?.next != null) { order = 5; tie = raidRow.next; }
      else if (primary?.level === 'wait') { order = 6; }
      else if (sec === 'raid') { order = 7; }

      return { r, done, hasPlain, hasShiny, chs, primary, sec, raidRow, stoneName, megaName, isLiveRaid, isNow, isRunning, kindBadge, timeLine, locLine, order, tie };
    });

    items.sort((a, b) => a.order - b.order || a.tie - b.tie || a.stoneName.localeCompare(b.stoneName, 'zh'));

    const uncomp = items.filter(x => !x.done);
    const cntAll = uncomp.length;
    const cntNow = uncomp.filter(x => x.isNow).length;
    const cntRaid = uncomp.filter(x => x.sec === 'raid').length;
    const cntLiveRaid = uncomp.filter(x => x.isLiveRaid).length;
    const cntWS = uncomp.filter(x => x.sec === 'wild' || x.sec === 'spot').length;
    const cntOther = uncomp.filter(x => x.sec === 'other').length;

    const flt = state.tbMegaFilter || 'all';
    const q = (state.tbMegaSearch || '').trim().toLowerCase();
    const visible = items.filter(x => {
      if (!state.tbMegaShowDone && x.done) return false;
      if (flt === 'now' && !x.isNow) return false;
      if (flt === 'raid' && x.sec !== 'raid') return false;
      if (flt === 'wildspot' && x.sec !== 'wild' && x.sec !== 'spot') return false;
      if (flt === 'other' && x.sec !== 'other') return false;
      return true;
    });
    const hayOf = x => (x.stoneName + ' ' + x.megaName + ' ' + x.r.key + ' ' + x.locLine).toLowerCase();

    // 排队中的野生/定点芯片
    const msQHtml = state.tbMegaStoneQueue.length
      ? state.tbMegaStoneQueue.map((k, i) => `<span style="display:inline-flex;align-items:center;gap:4px;padding:1px 6px;border:1px solid ${state.tbMegaStoneCur === k ? '#4ade80' : 'var(--line)'};border-radius:4px;font-size:11.5px">${i + 1}. ${esc(displayItem(k).replace(/进化石$/, '石'))} <a href="#" data-tb-msdel="${esc(k)}" style="color:#f87171;text-decoration:none">×</a></span>`).join(' ')
      : '<span class="pcopt-mut" style="font-size:11.5px">野生/定点接力队列为空（点下方卡片「➕ 排入接力」或「+ 全部入队」）</span>';

    const raidFilterCount = (state.tbMegaRaidFilter || []).length;
    const topAutoBar = `
      <div class="pcopt-tb-card" style="gap:5px">
        <div class="pcopt-tb-h">
          <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap">
            <label style="display:inline-flex;align-items:center;gap:4px;cursor:pointer;font-size:12px" title="开启后，只要天气超级团战开放（勾选心愿则仅打心愿，未勾则见开就打）立刻自动进场补满6人开刷">
              <input type="checkbox" data-tb="mraid-auto" ${state.tbMegaRaidAuto ? 'checked' : ''}> 🔥 自动巡逻天气团战${raidFilterCount ? `（心愿 ${raidFilterCount} 颗）` : '（全选）'}
            </label>
            <label style="font-weight:400;font-size:12px;display:inline-flex;align-items:center;gap:4px">停手条件
              <select data-tb="mega-stop" style="padding:1px 4px;border-radius:4px;font-size:11.5px">
                <option value="plain" ${state.tbMegaStopMode !== 'both' ? 'selected' : ''}>拿到普通石即停</option>
                <option value="both" ${state.tbMegaStopMode === 'both' ? 'selected' : ''}>普通+闪光两版全齐</option>
              </select>
            </label>
          </div>
          <div style="display:flex;gap:5px;flex-wrap:wrap">
            <button class="btn small ${state.tbMegaStoneRunning ? '' : 'ghost'}" data-tb="mstoggle">${state.tbMegaStoneRunning ? '⏹ 停止野生接力' : '▶ 启动野生接力'}</button>
            <button class="btn small ghost" data-tb="msaddall" title="将全部未齐的野生/定点超级石批量加入自动接力队列">+ 全部野生入队</button>
          </div>
        </div>
        <div style="display:flex;gap:5px;flex-wrap:wrap;align-items:center">${msQHtml}</div>
        ${pendingRows.length ? `<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding:4px 8px;border:1px solid #facc15;border-radius:6px;background:rgba(250,204,21,.12);font-size:12px">
          <span>🎁 <b>待领取超级石</b>：${esc(pendingRows.map(r => displayItem(r.key)).join('、'))}</span>
          <button class="btn small" data-ms-act="goto" data-screen="gems">前往领取 ›</button>
        </div>` : ''}
        ${state.gemNote ? `<div class="pcopt-lock" style="margin:0">${esc(state.gemNote)}</div>` : ''}
      </div>`;

    const filterBtns = [
      ['all', `全部未齐 (${cntAll})`],
      ['now', `🟢 现在可刷 (${cntNow})`],
      ['raid', `🔥 超级团战 (${cntLiveRaid ? cntLiveRaid + '开/' : ''}${cntRaid})`],
      ['wildspot', `🌿 野生&定点 (${cntWS})`],
      ['other', `📦 其他途径 (${cntOther})`],
      ['tuesday', '🗓️ 周二传说']
    ].map(([k, lbl]) => `<button type="button" class="chip${flt === k ? ' on' : ''}" data-ms-flt="${k}">${lbl}</button>`).join('');

    const filterBar = `
      <div class="pcopt-ms-bar">
        ${filterBtns}
        ${flt !== 'tuesday' ? `<label style="display:inline-flex;align-items:center;gap:3px;font-size:11.5px;cursor:pointer;margin-left:2px"><input type="checkbox" data-tb="m-showdone" ${state.tbMegaShowDone ? 'checked' : ''}> 含已齐</label>
        <input type="search" class="pcopt-ms-search" data-tb-msearch value="${esc(state.tbMegaSearch || '')}" placeholder="🔍 搜索石名 / 宝可梦 / 章节…">` : ''}
      </div>`;

    let bodyHtml = '';
    if (flt === 'tuesday') {
      const tue = megaTuesdayInfo(data, save || {}, now);
      if (!tue) {
        bodyHtml = '<div class="pcopt-mut">未读取到周二传说超级团体战轮换表</div>';
      } else {
        const v = tuesdayView(data, save, tue, now);
        bodyHtml = `<div class="pcopt-mut" style="font-size:11.5px;margin-bottom:4px">${esc(v.windowLine)} · 奖励：${esc(v.rail)}</div>
          <div class="pcopt-ms-list">${v.rows.map(r => {
            const lv = v.levelOf(r);
            const chip = v.chipOf(r, lv);
            const picked = v.pickBoss === r.id;
            const zoneZh = zhZoneName(r.zone?.zone || '对应分区');
            return `<div class="pcopt-ms-card${picked ? ' live' : ''}${lv === 'lock' ? ' lock' : ''}">
              <div class="pcopt-ms-top">
                <div class="pcopt-ms-ico">${sprOf(r.id, 30)}</div>
                <div class="pcopt-ms-main">
                  <div class="pcopt-ms-title"><b>${esc(displayName(r.id))}</b> ${picked ? `<span class="pcopt-tag ok">${esc(v.pickMark + v.pickWord)}</span>` : ''} <span class="pcopt-tag">${esc(chip)}</span></div>
                  <div class="pcopt-ms-sub">${esc(zoneZh)} · ${esc(v.gemsOf(r.id))}</div>
                </div>
              </div>
              <div class="pcopt-ms-acts">
                <button class="btn small ${lv === 'now' ? '' : 'ghost'}" data-ms-act="goto" data-screen="raid" ${ctx.menu?.raid ? 'disabled' : ''}>➡️ 前往活动页</button>
                <span class="pcopt-mut" style="font-size:11px">${esc(v.needOf(r, lv) || (lv === 'now' ? '今日周二可挑战' : '已完成'))}</span>
              </div>
            </div>`;
          }).join('')}</div>`;
      }
    } else if (!visible.length) {
      bodyHtml = '<div class="pcopt-mut" data-ms-empty style="padding:10px 4px">当前筛选条件下没有超级石（可切换上方筛选或清空搜索词）。</div>';
    } else {
      let shownCnt = 0;
      const cardsHtml = visible.map(x => {
        const { r, done, hasPlain, hasShiny, primary, sec, raidRow, stoneName, megaName, isLiveRaid, isNow, isRunning, kindBadge, timeLine, locLine } = x;
        const hay = hayOf(x);
        const matchQ = !q || hay.includes(q);
        if (matchQ) shownCnt++;
        const verTag = done ? '<span class="pcopt-tag done">普通+闪全齐</span>'
          : hasPlain ? '<span class="pcopt-tag wait">追闪光版✦</span>'
            : '<span class="pcopt-tag">普通未得</span>';
        const acts = [];
        if (r.pending != null) {
          acts.push(`<button class="btn small" data-ms-act="goto" data-screen="gems">🎁 去领取</button>`);
        } else if (!done) {
          if (sec === 'raid' && raidRow) {
            const pinned = (state.tbMegaRaidFilter || []).includes(r.key);
            if (isLiveRaid) {
              acts.push(`<button class="btn small" data-ms-act="raidgo" data-key="${esc(r.key)}">⚡ 立即开打</button>`);
            }
            acts.push(`<button class="btn small ghost" data-ms-act="raidpin" data-key="${esc(r.key)}" title="勾选后，开启「自动巡逻天气团战」时优先/只打心愿列表">${pinned ? '★ 已在巡逻心愿' : '☆ 预约巡逻'}</button>`);
          } else if (sec === 'wild' || sec === 'spot') {
            const inQ = state.tbMegaStoneQueue.includes(r.key);
            if (curLoopGem === r.key) {
              acts.push(`<button class="btn small" data-ms-act="loopstop" data-key="${esc(r.key)}">⏹ 停刷</button>`);
            } else if (isNow) {
              acts.push(`<button class="btn small" data-ms-act="loopgo" data-key="${esc(r.key)}" data-sec="${esc(sec)}">▶ 立即开刷</button>`);
            }
            acts.push(`<button class="btn small ghost" data-ms-act="qpin" data-key="${esc(r.key)}">${inQ ? '✓ 已排接力' : '➕ 排入接力'}</button>`);
          } else if (primary && primary.level !== 'lock') {
            const [scr] = GEM_JUMP[primary.sub || primary.key] || [];
            if (scr && !ctx.menu?.[scr]) {
              acts.push(`<button class="btn small ghost" data-ms-act="goto" data-screen="${esc(scr)}">➡️ 前往界面</button>`);
            }
          }
        }
        const expanded = state.tbMegaExpand === r.key;
        acts.push(`<button class="btn small ghost" data-ms-act="detail" data-key="${esc(r.key)}" style="margin-left:auto">${expanded ? '收起' : '详情'}</button>`);
        const detHtml = expanded ? `<div style="border-top:1px dashed var(--line);padding-top:4px;margin-top:2px;font-size:11px;line-height:1.45" class="pcopt-mut">
          <div>拥有：普通 ${r.ready ? '在手 ' + r.ready : r.used ? '已用掉' : '未得'} · 闪光 ${hasShiny ? '已得' : '未得'}</div>
          ${x.chs.map(c => `<div>• <b>${esc(GEM_CH_LABEL[c.sub || c.key] || c.key)}</b>：${esc(c.why || c.chip)}${c.rank?.full ? '｜各章效率：' + esc(c.rank.full) : ''}</div>`).join('')}
        </div>` : '';
        const cls = isRunning || isLiveRaid || (isNow && (sec === 'wild' || sec === 'spot')) ? ' live'
          : r.pending != null ? ' pend'
            : done ? ' done'
              : primary?.level === 'lock' ? ' lock' : '';
        return `<div class="pcopt-ms-card${cls}" data-ms-hay="${esc(hay)}"${matchQ ? '' : ' style="display:none"'}>
          <div class="pcopt-ms-top">
            <div class="pcopt-ms-ico"><img src="${esc(itemSrc(r.key))}" alt="" data-fb-ico="1">${hasPlain && !hasShiny ? '<i class="pcopt-shiny" aria-hidden="true"></i>' : ''}</div>
            <div class="pcopt-ms-main">
              <div class="pcopt-ms-title"><b>${esc(stoneName)}</b> <span class="pcopt-mut">${esc(megaName)}</span> ${verTag} ${kindBadge}</div>
              <div class="pcopt-ms-sub">${timeLine}${locLine ? ' · ' + esc(locLine) : ''}</div>
            </div>
          </div>
          <div class="pcopt-ms-acts">${acts.join('')}</div>
          ${detHtml}
        </div>`;
      }).join('');
      bodyHtml = `<div class="pcopt-ms-list">${cardsHtml}</div><div class="pcopt-mut" data-ms-empty style="padding:10px 4px;${shownCnt ? 'display:none' : ''}">没有匹配「${esc(state.tbMegaSearch || '')}」的超级石。</div>`;
    }

    return `<div style="display:flex;flex-direction:column;gap:8px">${topAutoBar}${filterBar}${bodyHtml}</div>`;
  }

  // 联网版本比对与自动更新检测（支持 GitHub Pages / Raw / jsDelivr 三源热备，离线静默不报错）
  function tbCompareVer(a, b) {
    const parse = s => {
      const m = String(s || '').trim().match(/^(\d+)\.(\d+)\.(\d+)(?:-[a-z]+\.?(\d+))?/i);
      return m ? [+m[1], +m[2], +m[3], +(m[4] || 0)] : [0, 0, 0, 0];
    };
    const pa = parse(a), pb = parse(b);
    for (let i = 0; i < 4; i++) if (pa[i] !== pb[i]) return pa[i] > pb[i] ? 1 : -1;
    return 0;
  }
  function tbFetchJsonQuick(url, timeoutMs = 7000) {
    return new Promise((resolve, reject) => {
      const sep = url.includes('?') ? '&' : '?';
      const u = url + sep + 't=' + Date.now();
      if (typeof GM_xmlhttpRequest === 'function') {
        GM_xmlhttpRequest({
          method: 'GET', url: u, timeout: timeoutMs,
          onload: r => {
            if (r.status >= 200 && r.status < 300) {
              try { resolve(JSON.parse(r.responseText)); } catch (e) { reject(e); }
            } else reject(new Error('HTTP ' + r.status));
          },
          onerror: () => reject(new Error('network')),
          ontimeout: () => reject(new Error('timeout'))
        });
      } else if (typeof fetch === 'function') {
        fetch(u, { cache: 'no-store' }).then(r => r.ok ? r.json() : Promise.reject(new Error('HTTP ' + r.status))).then(resolve, reject);
      } else reject(new Error('no http'));
    });
  }
  async function tbCheckScriptUpdate(force = false) {
    if (state.tbUpdBusy) return null;
    const now = Date.now();
    if (!force) {
      try {
        const cached = JSON.parse(localStorage.getItem('pcopt-upd-cache') || 'null');
        if (cached && cached.at && now - cached.at < 30 * 60 * 1000) {
          if (cached.info) state.tbUpdInfo = cached.info;
          return cached.info || null;
        }
      } catch {}
    }
    state.tbUpdBusy = true;
    if (force) { state.tbUpdStatus = '正在联网检查新版本…'; refreshUi(); }
    let info = null;
    for (const url of UPDATE_META_URLS) {
      try {
        const j = await tbFetchJsonQuick(url, 7000);
        if (j && typeof j.version === 'string' && /^\d+\.\d+\.\d+/.test(j.version)) {
          info = { version: j.version.trim(), note: String(j.note || ''), url: String(j.url || UPDATE_SCRIPT_URL), updatedAt: String(j.updatedAt || '') };
          break;
        }
      } catch {}
    }
    state.tbUpdBusy = false;
    if (info) {
      state.tbUpdInfo = info;
      try { localStorage.setItem('pcopt-upd-cache', JSON.stringify({ at: now, info })); } catch {}
      const newer = tbCompareVer(info.version, SCRIPT_VER) > 0;
      state.tbUpdStatus = newer ? ('发现新版本 v' + info.version) : ('当前已是最新 v' + SCRIPT_VER);
      if (newer && force) { state.tbUpdDismiss = ''; try { localStorage.removeItem('pcopt-upd-dismiss'); } catch {} }
      if (newer) tbAddLog('🆕 检测到脚本新版本 v' + info.version + (info.note ? '：' + info.note.slice(0, 40) : ''));
    } else if (force) {
      state.tbUpdStatus = '检查失败（请确认 GitHub 仓库与 Pages 已开启或网络连通）';
    }
    refreshUi();
    return info;
  }

  function tbApplyMegaSearchDom(root, rawVal) {
    if (!root) return;
    const q = String(rawVal || '').trim().toLowerCase();
    let shown = 0;
    root.querySelectorAll('.pcopt-ms-card[data-ms-hay]').forEach(card => {
      const hit = !q || (card.dataset.msHay || '').includes(q);
      card.style.display = hit ? '' : 'none';
      if (hit) shown++;
    });
    const emptyEl = root.querySelector('[data-ms-empty]');
    if (emptyEl) {
      emptyEl.style.display = shown ? 'none' : '';
      if (!shown) emptyEl.textContent = q ? `没有匹配「${rawVal.trim()}」的超级石。` : '当前筛选条件下没有超级石（可切换上方筛选或清空搜索词）。';
    }
  }

  function mountToolbox(host = document.querySelector('#screen-map')) {
    if (!host) return;
    const save = readSave();
    if (!save) return;
    // 用户正在超级石搜索框输入/中文拼音组词时，绝不重建 DOM 避免打断输入法！
    const existingTb = host.querySelector?.('[data-pcopt="toolbox"]');
    const activeEl = document.activeElement;
    if (existingTb && (state.tbSearchComposing || (activeEl && activeEl.matches?.('[data-tb-msearch]') && existingTb.contains(activeEl)))) {
      return;
    }
    const adv = save.adv;
    const nowMs = Date.now();
    const hasData = !!state.data;
    const inLegNoRazz = !!(hasData && adv?.zone && !adv.zone.elite && !adv.zone.chroma && !adv.zone.mch && !tbHasGoldenRazz(save));
    const missingZones = hasData ? (state.legends?.zones || []).filter(z => !z.roam && !tbIsCaught(save, z.id)) : [];
    const cap = state.data?.cfg?.MAX_LEVEL ?? 100;
    const byUid = new Map((save.mons || []).map(m => [String(m.uid), m]));
    const roamAll = hasData ? (state.legends?.zones || []).filter(z => z.roam && !tbIsCaught(save, z.id)) : [];
    const liveRoamList = hasData ? (roamList(save, nowMs) || []) : [];
    const roamActiveMap = new Map(liveRoamList.filter(r => r.until > nowMs).map(r => [+r.id, r]));
    const roamChips = roamAll.length
      ? roamAll.map(z => {
          const act = roamActiveMap.get(+z.id), picked = state.tbRoamFilter.includes(+z.id);
          const minLeft = act ? Math.max(1, Math.round((act.until - nowMs) / 60000)) : 0;
          const badge = act ? '🟢刷新中(' + minLeft + '分)' : '⚪未刷';
          return '<label style="display:inline-flex;align-items:center;gap:3px;padding:2px 6px;border:1px solid ' + (act ? '#4ade80' : 'var(--line)') + ';border-radius:4px;font-size:12px;cursor:pointer" title="不勾=见谁追谁；勾选=仅追白名单"><input type="checkbox" data-tb-roam="' + z.id + '" ' + (picked ? 'checked' : '') + '> ' + esc(displayName(z.id)) + ' <span class="pcopt-mut">' + badge + '</span></label>';
        }).join(' ')
      : '<span class="pcopt-mut">游走神兽已全部捕获</span>';
    const roamRunNote = state.hunt?.running ? '🟢 正在追猎：' + esc(displayName(state.huntSel)) + ' · ' + esc(zhStatus(state.hunt.status)) + ' · 第 ' + state.hunt.attempts + ' 次'
      : (state.tbRoamAuto ? esc(state.tbRoamStatus || '待命中…') : '未开启自动巡逻（也可点下方实时游走卡片单追）');
    const dexPlan = !hasData ? { totalMissing: 0, regions: [], items: [] }
      : (state.tbDexCache && nowMs - state.tbDexCache.at < 15000 && state.tbDexCache.onlyNow === state.tbOnlyNow
          ? state.tbDexCache.plan
          : (state.tbDexCache = { at: nowMs, onlyNow: state.tbOnlyNow, plan: computeMissingDexPlan(save, state.data, state.tbOnlyNow) }).plan);
    const regLine = dexPlan.regions.map(r => esc(r.zh) + ' ' + r.have + '/' + r.total).join(' · ');
    const missPreview = dexPlan.items.slice(0, 18).map(x =>
      '<div style="font-size:12px;line-height:1.45">' + (x.legend ? '★ ' : '') + '<b>#' + x.id + ' ' + esc(x.name) + '</b> ' + (x.spot ? '<span class="pcopt-mut">→ ' + esc(x.spot.regZh) + '·' + esc(x.spot.zone) + '（' + (x.spot.share * 100).toFixed(1) + '%）</span>' : '<span class="pcopt-mut">（特殊/未开/当前时段无）</span>') + '</div>'
    ).join('');
    // 精英首通候选下拉
    const elChoices = [];
    if (hasData) {
      for (const r of state.data.regions || []) {
        const k = 'L:' + r.key;
        if (tbEliteCleared(save, { kind: 'L', id: r.key }) < 5) elChoices.push({ key: k, label: '🏆 ' + tbEliteTargetLabel(save, k) });
      }
      for (const z of state.legends?.zones || []) {
        if (!tbIsCaught(save, z.id)) continue;
        const k = 'Z:' + z.id;
        if (tbEliteCleared(save, { kind: 'Z', id: z.id }) < 5) elChoices.push({ key: k, label: '⚔ ' + tbEliteTargetLabel(save, k) });
      }
    }
    const elOpts = elChoices.map(c => '<option value="' + esc(c.key) + '">' + esc(c.label) + '</option>').join('');
    const elQHtml = state.tbEliteQueue.length
      ? state.tbEliteQueue.map((k, i) => '<span style="display:inline-flex;align-items:center;gap:4px;padding:2px 6px;border:1px solid ' + (state.tbEliteActive?.key === k ? '#facc15' : 'var(--line)') + ';border-radius:4px;font-size:12px">' + (i + 1) + '. ' + esc(tbEliteTargetLabel(save, k)) + ' <a href="#" data-tb-eldel="' + esc(k) + '" style="color:#f87171;text-decoration:none">×</a></span>').join(' ')
      : '<span class="pcopt-mut">队列为空（可点右侧一键导入 R5 推荐单）</span>';
    // 练级替补候选下拉
    const trainCands = (save.mons || [])
      .filter(m => (m.level || 0) < cap && !state.tbTrainQueue.includes(String(m.uid)))
      .sort((a, b) => (b.rank || 0) - (a.rank || 0) || (b.level || 0) - (a.level || 0) || a.id - b.id)
      .slice(0, 60);
    const trOpts = trainCands.map(m => '<option value="' + esc(m.uid) + '">' + esc(displayName(m.id)) + ' Lv.' + m.level + (m.rank ? ' R' + m.rank : '') + (m.shiny ? '★' : '') + '</option>').join('');
    const trQHtml = state.tbTrainQueue.length
      ? state.tbTrainQueue.map((u, i) => {
          const m = byUid.get(String(u));
          const lbl = m ? (displayName(m.id) + ' Lv.' + m.level + (m.rank ? ' R' + m.rank : '')) : '已不在盒中';
          return '<span style="display:inline-flex;align-items:center;gap:4px;padding:2px 6px;border:1px solid var(--line);border-radius:4px;font-size:12px">' + (i + 1) + '. ' + esc(lbl) + ' <a href="#" data-tb-trdel="' + esc(u) + '" style="color:#f87171;text-decoration:none">×</a></span>';
        }).join(' ')
      : '<span class="pcopt-mut">暂无替补（1号位主力不动，2–6号位满级自动换入）</span>';
    const qHtml = state.tbLegQueue.length
      ? state.tbLegQueue.map((id, i) => '<span style="display:inline-flex;align-items:center;gap:4px;padding:2px 6px;border:1px solid var(--line);border-radius:4px;font-size:12px">' + (i + 1) + '. ' + esc(displayName(id)) + ' <a href="#" data-tb-qdel="' + id + '" style="color:#f87171;text-decoration:none">×</a></span>').join(' ')
      : '<span class="pcopt-mut">队列为空</span>';
    const addOpts = missingZones.slice(0, 40).map(z => '<option value="' + z.id + '">' + esc(capText(z.region)) + ' · ' + esc(displayName(z.id)) + '</option>').join('');
    const lastOptLine = state.tbLegLastOpt
      ? '<div class="pcopt-mut" style="margin-top:4px">最新推荐（' + esc(state.tbLegLastOpt.name) + '）：<b>' + esc(state.tbLegLastOpt.team.join(' / ')) + '</b> · 胜率 ' + Math.round(state.tbLegLastOpt.win * 100) + '%</div>' : '';
    const logHtml = state.tbLogs.length
      ? state.tbLogs.slice(0, 16).map(l => '<div style="font-size:11.5px;line-height:1.5;opacity:.88;border-bottom:1px dashed rgba(148,163,184,.14);padding:1px 0">' + esc(l) + '</div>').join('')
      : '<div class="pcopt-mut" style="font-size:12px">暂无操作日志（看门狗运行中）</div>';
    const lockTag = state.tbLock ? ' <span style="color:#38bdf8">[忙:' + esc(state.tbLock) + ']</span>' : (state.busy ? ' <span style="color:#facc15">[计算中]</span>' : '');
    const allMegaRows = hasData && state.data.megaStones ? megaStoneSources(state.data, save) : [];
    const wildSpotRows = allMegaRows.filter(r => (r.wild || r.spot) && !tbMegaStoneDone(save, r.key, state.tbMegaStopMode));
    const blocQ = hasData ? tbBlocQuota(save, nowMs) : { done: 0, perDay: 2 };
    const candyQ = hasData ? tbCandyQuota(save, nowMs) : { done: 0, perDay: 2 };
    const raidSt = hasData ? tbDailyRaidStatus(save, nowMs) : { done: false, drawn: false, pity: 0, reg: '' };

    const activeFarm = hasData ? activeFarmPicks(save) : [];
    const loopRunningItem = !!(state.loop?.running && state.loop.target?.kind !== 'gem' && state.loop.target?.kind !== 'gem-spot');
    const loopRunningGem = !!(state.loop?.running && (state.loop.target?.kind === 'gem' || state.loop.target?.kind === 'gem-spot'));
    const runLine = state.hunt?.running ? '游走追猎 · ' + displayName(state.huntSel)
      : loopRunningGem ? '超级石循环 · ' + displayItem(state.loop.target.item)
        : loopRunningItem ? '道具循环 · ' + displayItem(state.loop.target.item)
          : state.poke?.running ? '特殊宠捕捉 · ' + pokeName(state.data, state.poke.target?.id)
            : activeFarm.length ? '快捷刷取 · ' + activeFarm.map(p => p.label).join('/') : '';

    // 标题栏运行状态摘要芯片
    const safeBreaking = tbSafeIsBreaking(nowMs);
    const activePills = [];
    if (safeBreaking) activePills.push('🛡️休眠 ' + mmss(state.tbSafeBreakUntil - nowMs));
    else if (state.tbSafeHuman) activePills.push('🛡️拟人');
    if (state.tbSchedRunning) activePills.push('🎛️总控:' + (TB_SCHED_META[state.tbSchedCur]?.name || '待机'));
    if (!state.tbSchedRunning && state.tbDailyAuto) activePills.push('日常排班');
    if (state.tbAutoUnder) activePills.push('地下');
    if (state.tbAutoHatch) activePills.push('孵蛋');
    if (state.tbAutoBuddy) activePills.push('伙伴');
    if (state.tbAutoBerryPinap || state.tbAutoBerryRazz || state.tbAutoBerryLansat || state.tbAutoBerryStarf || state.tbAutoBerryRowap || state.tbAutoBerryPomeg) activePills.push('续果');
    if (!state.tbSchedRunning && state.tbEliteRunning) activePills.push('精英接力');
    if (!state.tbSchedRunning && (state.tbMegaRaidAuto || state.tbMegaStoneRunning || loopRunningGem)) activePills.push('超级石');
    if (!state.tbSchedRunning && state.tbLegRunning) activePills.push('传说队列');
    if (!state.tbSchedRunning && (state.tbRoamAuto || state.hunt?.running)) activePills.push('游走');
    if (loopRunningItem) activePills.push('刷' + displayItem(state.loop.target.item).slice(0, 6));
    if (state.poke?.running) activePills.push('抓特殊宠');
    const summaryPills = activePills.slice(0, 5).map(p => '<span class="pcopt-tb-pill">' + esc(p) + '</span>').join('')
      + (activePills.length > 5 ? '<span class="pcopt-tb-pill">+' + (activePills.length - 5) + '</span>' : '');

    // 统一 6 页签（彻底整合原「进阶仪表盘」所有能力！）
    const schedRows = state.tbSchedItems.map((it, idx) => ({ ...it, rank: idx + 1, meta: TB_SCHED_META[it.id] || { icon: '•', name: it.id, cfgTab: 'daily', tip: '' }, st: tbSchedStatusOf(it.id, save, nowMs) }));
    const tabDailyOn = !!(state.tbDailyAuto || state.tbAutoUnder || state.tbAutoHatch || state.tbAutoBuddy || state.tbAutoTrainSwap || state.tbAutoBerryPinap || state.tbAutoBerryRazz || activeFarm.length);
    const tabEliteOn = !!(state.tbEliteRunning || state.tbLegRunning || state.tbRoamAuto || state.hunt?.running);
    const tabFarmOn = !!(loopRunningItem || state.poke?.running);
    const tabMegaOn = !!(state.tbMegaRaidAuto || state.tbMegaStoneRunning || loopRunningGem || save.adv?.zone?.mch);
    const tbTabs = [
      ['sched', '🎛️ 总控队列', !!state.tbSchedRunning],
      ['daily', '🏠 日常与练级', tabDailyOn],
      ['elite', '⚔️ 精英与神兽', tabEliteOn],
      ['farm', '🎒 道具与特殊宠', tabFarmOn],
      ['mega', '💎 超级石', tabMegaOn],
      ['dex', '📖 缺宠与诊断' + (state.errors.length ? ` (${state.errors.length})` : ''), !!(state.tbLock || state.busy || state.errors.length)]
    ];
    const curTab = tbTabs.some(t => t[0] === state.tbTab) ? state.tbTab : (hasData ? 'sched' : 'dex');
    const tbTabBar = '<div class="pcopt-tb-tabs">' + tbTabs.map(([id, lbl, on]) =>
      '<button type="button" data-tbtab="' + id + '" class="' + (id === curTab ? 'on' : '') + '">' + lbl + (on ? ' <span style="color:#4ade80">●</span>' : '') + '</button>'
    ).join('') + '</div>';

    const homeChoices = [
      [9, '关都联盟 (练级最快)'],
      [83, '合众·巨大洞穴 (综合刷钱/糖)'],
      [96, '卡洛斯联盟'],
      [77, '合众联盟'],
      [60, '神奥联盟'],
      [43, '丰缘联盟'],
      [25, '城都联盟'],
      [-1, '保持当前所在章']
    ];
    const homeOpts = homeChoices.map(([ch, lbl]) => '<option value="' + ch + '" ' + (state.tbSchedHomeCh === ch ? 'selected' : '') + '>' + esc(lbl) + '</option>').join('');

    const statusBanner = `<div class="pcopt-banner" style="margin-bottom:6px">
      <span class="pcopt-mut">${state.events ? esc(zhChapterName(state.events.name)) + ' · 步骤 ' + (adv?.node ?? '-') + '/' + (adv?.nodes || []).length : '数据加载中'} · 等级上限 <b>${state.events?.cap ?? cap}</b> · ${state.eligible || 0} 只可上阵${state.roamer ? ` · 游走 <b>${esc(displayName(state.roamer.id))}</b> ${(state.roamer.catch * 100).toFixed(1)}%` : ''}</span>
      ${runLine || state.tbSchedRunning || state.tbLegRunning || state.tbEliteRunning || state.tbMegaStoneRunning ? `<span style="display:inline-flex;align-items:center;gap:6px"><span style="color:#4ade80;font-size:11.5px;font-weight:600">▶ ${esc(runLine || (state.tbSchedRunning ? '总控排程中' : state.tbLegRunning ? '传说队列中' : state.tbEliteRunning ? '精英接力中' : '超级石接力中'))}</span><button class="btn small" data-act="stopall" ${state.farmBusy ? 'disabled' : ''}>${state.farmBusy ? '⏳ 停止中…' : '⏹ 停止'}</button></span>` : ''}
    </div>`;

    let tabContent = '';
    if (curTab === 'sched') {
      const schedListHtml = schedRows.map((r, i) => {
        const isCur = state.tbSchedRunning && state.tbSchedCur === r.id;
        return `<div class="pcopt-sched-row${isCur ? ' cur' : ''}${r.on ? '' : ' off'}" title="${esc(r.meta.tip)}">
          <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">
            <input type="checkbox" data-sched-on="${esc(r.id)}" ${r.on ? 'checked' : ''} title="启用/停用此优先级槽位">
            <span style="display:inline-flex;gap:2px">
              <button type="button" class="btn small ghost" data-sched-up="${i}" ${i === 0 ? 'disabled' : ''} style="padding:0 5px;min-width:0" title="提高优先级">↑</button>
              <button type="button" class="btn small ghost" data-sched-dn="${i}" ${i === schedRows.length - 1 ? 'disabled' : ''} style="padding:0 5px;min-width:0" title="降低优先级">↓</button>
            </span>
            <b>#${r.rank} ${r.meta.icon} ${esc(r.meta.name)}</b>
            ${isCur ? '<span class="pcopt-tb-pill" style="margin-left:0">运行中</span>' : ''}
          </div>
          <div style="display:flex;align-items:center;gap:6px">
            <span class="pcopt-mut" style="font-size:11.5px">${esc(r.st.badge)}</span>
            ${r.meta.cfgTab !== 'sched' ? '<button type="button" class="btn small ghost" data-tbtab="' + esc(r.meta.cfgTab) + '" style="padding:1px 6px;font-size:11px">⚙ 配置</button>' : ''}
          </div>
        </div>`;
      }).join('');
      const redGNeed = !save.adv?.gifts?.['red-gyarados'];
      const redGBar = redGNeed
        ? `<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;padding:5px 8px;border:1px solid #f43f5e;border-radius:6px;background:rgba(244,63,94,.1);font-size:12px">
            <span>🔴 <b>愤怒之湖·必闪红色暴鲤龙</b>（未捕获 · 不卡天气 · 抓到自动关循环并切回兜底章）</span>
            <label style="cursor:pointer;display:inline-flex;align-items:center;gap:4px;font-weight:600">
              <input type="checkbox" data-tb="red-gyara" ${state.tbRedGyaraAuto ? 'checked' : ''}> 自动挂红暴鲤龙
            </label>
          </div>` : '';
      tabContent = `
        <div class="pcopt-tb-card">
          <div class="pcopt-tb-h">
            <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
              <button class="btn small" data-tb="sched-toggle">${state.tbSchedRunning ? '⏹ 停止总控排程' : '▶ 启动总控排程'}</button>
              <label style="font-weight:400;font-size:12px;cursor:pointer;display:inline-flex;align-items:center;gap:4px" title="勾选后：当高优先级任务（如愤怒之湖暴风雨、游走刷新）出现时，自动打断低优任务切过去，完事自动切回；方块Boss/糖果塔/精英攻坚中绝不中途打断">
                <input type="checkbox" data-tb="sched-preempt" ${state.tbSchedPreempt ? 'checked' : ''}> 高优自动抢占
              </label>
              <label style="font-weight:400;font-size:12px;display:inline-flex;align-items:center;gap:4px">兜底章
                <select data-tb="sched-home" style="padding:1px 4px;border-radius:4px;font-size:11.5px">${homeOpts}</select>
              </label>
            </div>
            <span class="pcopt-mut" style="font-weight:400;font-size:11px">从 #1 到 #7 依次找第一个「🟢就绪」的项目执行</span>
          </div>
          ${redGBar}
          <div style="display:flex;flex-direction:column;gap:5px">${schedListHtml}</div>
          <div class="pcopt-mut" style="font-size:11px">💡 后台服务（地下9/9、孵蛋、不亏糖伙伴、原地续果）独立并行；刷基格尔德细胞/花岩怪灵魂在「🎒 道具与特殊宠」，选超级石开刷在「💎 超级石」。</div>
        </div>`;
    } else if (curTab === 'daily') {
      const hunterRunning = !!(state.hunt?.running || state.loop?.running || state.poke?.running);
      tabContent = `
        <div class="pcopt-tb-grid">
          <div class="pcopt-tb-card">
            <div class="pcopt-tb-h"><span>🛡️ 稳定护盾 & 后台零打扰</span><span class="pcopt-mut" style="font-weight:400;font-size:11px">空闲 ≥15s 才切屏</span></div>
            <div class="pcopt-tb-opts">
              <label title="自动跳过过场动画、新宠卡、欢迎回来、战斗页残留资料卡"><input type="checkbox" data-tb="auto-dismiss" ${state.tbAutoDismiss ? 'checked' : ''}> 清安全弹窗</label>
              <label>
                <input type="checkbox" data-tb="auto-ret" ${state.tbAutoReturnAdv ? 'checked' : ''}> 空闲回冒险
                <select data-tb="idle-sec" style="padding:1px 4px;border-radius:4px;font-size:11px">
                  ${[30,60,120,180].map(s => '<option value="' + s + '" ' + (state.tbIdleReturnSec===s?'selected':'') + '>' + s + 's</option>').join('')}
                </select>
              </label>
              <label title="领奖后自动避开主队与今日已下井，跑满9/9（不动晶洞）"><input type="checkbox" data-tb="auto-under" ${state.tbAutoUnder ? 'checked' : ''}> 地下自动收派</label>
              <label title="出发灰掉或未满3人时自动打开选人窗重配最强3人"><input type="checkbox" data-tb="auto-under-opt" ${state.tbAutoUnderOpt ? 'checked' : ''}> 地下重配3人</label>
              <label title="纯内存监测 hatchAt <= now 自动孵化并秒回"><input type="checkbox" data-tb="auto-hatch" ${state.tbAutoHatch ? 'checked' : ''}> 培育屋自动孵蛋</label>
            </div>
          </div>
          <div class="pcopt-tb-card">
            <div class="pcopt-tb-h">
              <span>📅 每日一条龙排班</span>
              <label style="font-size:12px;cursor:pointer;display:inline-flex;align-items:center;gap:4px">
                <input type="checkbox" data-tb="daily-auto" ${state.tbDailyAuto ? 'checked' : ''}> 启用排班
              </label>
            </div>
            <div class="pcopt-tb-opts">
              <label title="进场主动优化10人队，~2.5分钟演出防打断"><input type="checkbox" data-tb="daily-bloc" ${state.tbDailyBloc ? 'checked' : ''}> ① 方块Boss(${blocQ.done}/${blocQ.perDay})</label>
              <label title="进场主动优化6人克制队，全自动推塔"><input type="checkbox" data-tb="daily-candy" ${state.tbDailyCandy ? 'checked' : ''}> ② 糖果工厂(${candyQ.done}/${candyQ.perDay})</label>
              <label title="绝不代抽签！只打已手动确认的地区，进场自动「最快通关」配队与队友"><input type="checkbox" data-tb="daily-raid" ${state.tbDailyRaid ? 'checked' : ''}> ③ 已抽签团战(${raidSt.done ? '✓' : (raidSt.drawn ? capText(raidSt.reg) + ' ' + raidSt.pity + '/150' : '待手动抽签')})</label>
            </div>
            ${state.tbDailyActive ? '<div style="font-size:11.5px;color:#fde047">▶ 当前执行中：' + esc(state.tbDailyActive.kind) + '（打完自动推进并回原挂机章）</div>' : '<div class="pcopt-mut" style="font-size:11px">每项进场主动优化阵容，打完自动切回原挂机章</div>'}
          </div>
          <div class="pcopt-tb-card">
            <div class="pcopt-tb-h"><span>❤️ 练级伙伴 & 🍓 原地续树果</span><span class="pcopt-mut" style="font-weight:400;font-size:11px">零切屏 · &lt;10分补</span></div>
            <div class="pcopt-tb-opts">
              <label>
                <input type="checkbox" data-tb="auto-buddy" ${state.tbAutoBuddy ? 'checked' : ''}> 切伙伴
                <select data-tb="buddy-mode" style="padding:1px 4px;border-radius:4px;font-size:11px">
                  <option value="smart" ${(state.tbBuddyMode||'smart')==='smart'?'selected':''}>不亏糖均衡(≥2级&amp;ko≤5)</option>
                  <option value="max" ${state.tbBuddyMode==='max'?'selected':''}>满100级再切</option>
                  <option value="lowest" ${state.tbBuddyMode==='lowest'?'selected':''}>始终最低级</option>
                </select>
              </label>
              <label>底线
                <select data-tb="berry-min" style="padding:1px 4px;border-radius:4px;font-size:11px">
                  ${[10,20,50].map(n => '<option value="' + n + '" ' + (state.tbBerryMinStock===n?'selected':'') + '>留' + n + '颗</option>').join('')}
                </select>
              </label>
            </div>
            <div class="pcopt-tb-opts">
              <label><input type="checkbox" data-tb="berry-razz" ${state.tbAutoBerryRazz ? 'checked' : ''}> 金蔓莓(${save.items?.['golden-razz-berry'] || 0})</label>
              <label><input type="checkbox" data-tb="berry-pinap" ${state.tbAutoBerryPinap ? 'checked' : ''}> 凰梨果(${save.items?.['pinap-berry'] || 0})</label>
              <label><input type="checkbox" data-tb="berry-lansat" ${state.tbAutoBerryLansat ? 'checked' : ''}> 兰萨果(${save.items?.['lansat-berry'] || 0})</label>
              <label><input type="checkbox" data-tb="berry-starf" ${state.tbAutoBerryStarf ? 'checked' : ''}> 星桃果(${save.items?.['starf-berry'] || 0})</label>
              <label title="v0.6.33：正在打未出货的章节超级团战时自动吃 1 颗雾莲果，将窗口从 1h 延至 2h"><input type="checkbox" data-tb="berry-rowap" ${state.tbAutoBerryRowap ? 'checked' : ''}> 🍇雾莲果(${save.items?.['rowap-berry'] || 0})</label>
              <label title="v0.6.33：循环刷野生超级石时自动续吃榴石果，群战 5 只全部独立判定超级石(效率×5)"><input type="checkbox" data-tb="berry-pomeg" ${state.tbAutoBerryPomeg ? 'checked' : ''}> 🍒榴石果(${save.items?.['pomeg-berry'] || 0})</label>
            </div>
          </div>
          <div class="pcopt-tb-card">
            <div class="pcopt-tb-h">
              <span>🎓 1 带 5 练级替补队列</span>
              <label style="font-size:12px;cursor:pointer;display:inline-flex;align-items:center;gap:4px">
                <input type="checkbox" data-tb="auto-train-swap" ${state.tbAutoTrainSwap ? 'checked' : ''}> 满级自动换人
              </label>
            </div>
            <div class="pcopt-row" style="gap:6px;flex-wrap:wrap">
              <select data-tb="trsel" style="padding:2px 6px;border-radius:4px;max-width:200px">${trOpts || '<option value="">箱内无未满级候选</option>'}</select>
              <button class="btn small ghost" data-tb="tradd">+ 排替补</button>
            </div>
            <div style="display:flex;gap:5px;flex-wrap:wrap">${trQHtml}</div>
          </div>
        </div>
        ${(() => {
          const workMin = Math.floor((state.tbSafeWorkMs || 0) / 60000);
          const limMin = Math.max(1, Math.round((state.tbSafeWorkLimitMs || ((+state.tbSafeWorkMin || 150) * 60000)) / 60000));
          const pct = Math.min(100, Math.round(workMin / limMin * 100));
          const paceSt = huntPacing.state(nowMs);
          const safeBadge = safeBreaking
            ? `<span class="pcopt-tag wait">🛡️ 休眠中 · 剩 ${esc(mmss(state.tbSafeBreakUntil - nowMs))}</span>`
            : `<span class="pcopt-tag ${state.tbSafeHuman ? 'ok' : ''}">近1h重启 ${paceSt.restartsLastHour}/${state.tbSafeHuman ? state.tbSafeMaxHr : HUNT_RESTARTS_PER_HOUR} · 连挂 ${workMin}/${limMin}分</span>`;
          return `<div class="pcopt-tb-card" style="margin-top:8px">
            <div class="pcopt-tb-h">
              <span>🛡️ 温和拟人节流 & 自动作息暂停</span>
              ${safeBadge}
            </div>
            <div class="pcopt-tb-opts">
              <label title="开启后：自动重启前增加 1.8~4.8 秒随机停顿、延长重启间隔并错开后台收菜周期（手动点按钮仍 0 延迟）">
                <input type="checkbox" data-tb="safe-human" ${state.tbSafeHuman ? 'checked' : ''}> 温和拟人节流
              </label>
              <label>每小时重启上限
                <select data-tb="safe-maxhr" style="padding:1px 4px;border-radius:4px;font-size:11px" ${state.tbSafeHuman ? '' : 'disabled'}>
                  ${[[45, '45次/h（极稳）'], [60, '60次/h（推荐）'], [80, '80次/h（均衡）'], [120, '120次/h（原速）']].map(([n, lbl]) => '<option value="' + n + '" ' + (+state.tbSafeMaxHr === n ? 'selected' : '') + '>' + lbl + '</option>').join('')}
                </select>
              </label>
            </div>
            <div class="pcopt-tb-opts">
              <label title="连续自动挂机达到设定时长后自动进入休眠（实际时长带 ±10%~15% 随机抖动），期间暂停一切切图、重启与后台收菜">
                <input type="checkbox" data-tb="safe-rest-on" ${state.tbSafeRestOn ? 'checked' : ''}> 自动作息休眠
              </label>
              <label>连挂
                <select data-tb="safe-workmin" style="padding:1px 4px;border-radius:4px;font-size:11px" ${state.tbSafeRestOn ? '' : 'disabled'}>
                  ${[[60, '1小时'], [120, '2小时'], [150, '2.5小时'], [180, '3小时'], [240, '4小时']].map(([n, lbl]) => '<option value="' + n + '" ' + (+state.tbSafeWorkMin === n ? 'selected' : '') + '>' + lbl + '</option>').join('')}
                </select>
              </label>
              <label>后休眠
                <select data-tb="safe-breakmin" style="padding:1px 4px;border-radius:4px;font-size:11px" ${state.tbSafeRestOn ? '' : 'disabled'}>
                  ${[[15, '15分'], [25, '25分'], [35, '35分'], [45, '45分']].map(([n, lbl]) => '<option value="' + n + '" ' + (+state.tbSafeBreakMin === n ? 'selected' : '') + '>' + lbl + '</option>').join('')}
                </select>
              </label>
              ${safeBreaking
                ? '<button class="btn small" data-tb="safe-resume">▶ 立即恢复</button>'
                : '<button class="btn small ghost" data-tb="safe-break-now">⏸ 立即休眠</button>'}
              <button class="btn small ghost" data-tb="safe-reset">🔄 归零计时</button>
            </div>
            ${state.tbSafeRestOn ? `<div class="pcopt-prog"><i style="width:${safeBreaking ? 100 : pct}%"></i></div>` : ''}
            <div class="pcopt-mut" style="font-size:11px">💡 仅做礼貌降频与自然作息停顿，绝不篡改任何游戏检测；刷细胞/灵魂夜间最稳仍推荐直接用游戏官方 8 小时离线挂机。</div>
          </div>`;
        })()}
        ${hasData ? `<details class="pcopt-det" data-det="tb-quickfarm" style="margin-top:8px"><summary style="cursor:pointer;font-weight:600;font-size:12.5px">⚡ 快捷刷取预设（金钱 / 经验 / 综合 / 糖果 / 树果）${activeFarm.length ? ' <span class="pcopt-tb-pill">运行中:' + esc(activeFarm.map(p => p.label).join('/')) + '</span>' : ''}</summary><div style="margin-top:6px">${farmPicksHtml(save, hunterRunning)}</div></details>` : ''}`;
    } else if (curTab === 'elite') {
      const m = cardSize();
      const liveRoamCards = liveRoamList.length
        ? `<div class="rp-pks" style="margin-top:4px">${liveRoamList.map(r => {
            const chName = chapLabelAt(r.ch);
            const left = mmss(r.until - nowMs) + (save?.roam?.at?.[r.id]?.x2 ? ' ×2' : '');
            const isHunting = state.hunt?.running && state.huntSel === r.id;
            return `<button class="rp-pk${isHunting ? ' in' : ''}" data-roam-go="${r.id}" data-roam="${r.id}" title="单击立即追猎/停止：${esc(displayName(r.id))} · 第 ${r.ch + 1} 章 ${esc(chName)} · 余 ${left}">
              <span class="dc-hero fr-mon" style="--m:${m}">${sprOf(r.id, m - 2)}</span>
              <small>${esc(displayName(r.id))} · ${left}</small>
              <span class="mine">${isHunting ? '⏹ 点此停追' : '▶ ' + esc(chName)}</span>
            </button>`;
          }).join('')}</div>` : '';
      tabContent = `
        <div style="display:flex;flex-direction:column;gap:8px">
          <div class="pcopt-tb-card">
            <div class="pcopt-tb-h"><span>⚔️ 精英开荒「首通接力队列」</span><span class="pcopt-mut" style="font-weight:400;font-size:11px">首通拿宝石切下关 · 被踢 8s 重进</span></div>
            <div class="pcopt-row" style="gap:6px;flex-wrap:wrap;align-items:center">
              <select data-tb="elsel" style="padding:2px 6px;border-radius:4px;max-width:220px">${elOpts || '<option value="">无未满5阶精英目标</option>'}</select>
              <button class="btn small ghost" data-tb="eladd">+ 入队</button>
              <button class="btn small" data-tb="eltoggle">${state.tbEliteRunning ? '⏹ 停止接力' : '▶ 启动接力'}</button>
              <button class="btn small ghost" data-tb="el-r5" title="一键导入焰白 R3→R5 省宝石路线">🔥 导入R5路线</button>
            </div>
            <div style="display:flex;gap:5px;flex-wrap:wrap">${elQHtml}</div>
          </div>
          ${(() => {
            const mData = state.tbEliteMines;
            const flt = state.tbEliteMinesFilter || '5';
            const minWr = flt === '30' ? 0.3 : (flt === '5' ? 0.05 : -1);
            const allRows = mData?.rows || [];
            const shown = allRows.filter(r => r.winRate >= minWr);
            const solidN = allRows.filter(r => r.winRate >= 0.3).length;
            const grindN = allRows.filter(r => r.winRate >= 0.05 && r.winRate < 0.3).length;
            const gemN = allRows.filter(r => r.winRate >= 0.05 && r.isGem).length;
            const sumLine = mData
              ? `<div class="pcopt-mut" style="font-size:11.5px;margin-top:3px">已扫 ${mData.total} 关（${(mData.ms / 1000).toFixed(1)}s）：<b style="color:#4ade80">稳过(≥30%) ${solidN} 关</b> · <b style="color:#facc15">可凹(5~29%) ${grindN} 关</b> · 可领传说宝石 <b>${gemN}</b> 颗</div>`
              : '<div class="pcopt-mut" style="font-size:11.5px;margin-top:3px">一键扫描你当前 Box 在全图未通精英神兽 & 精英联盟中的真实胜率，直接找现成可领的传说宝石。</div>';
            const listHtml = mData
              ? (shown.length
                  ? '<div style="max-height:220px;overflow:auto;display:flex;flex-direction:column;gap:4px;margin-top:5px">' + shown.slice(0, 45).map(r => {
                      const pct = Math.round(r.winRate * 100);
                      const col = r.winRate >= 0.5 ? '#4ade80' : (r.winRate >= 0.2 ? '#facc15' : (r.winRate >= 0.05 ? '#fb923c' : '#94a3b8'));
                      const inQ = state.tbEliteQueue.includes(r.key);
                      const tip = '推荐 6 人：' + r.teamNames.join(' / ');
                      return `<div style="display:flex;align-items:center;justify-content:space-between;gap:6px;padding:3px 6px;border:1px solid var(--line);border-radius:5px;font-size:12px" title="${esc(tip)}">
                        <span style="display:inline-flex;align-items:center;gap:5px;min-width:0;flex:1">
                          <b style="color:${col};min-width:38px">${pct}%</b>
                          <span style="font-weight:600;white-space:nowrap">${esc(r.name)}</span>
                          <span class="pcopt-mut" style="font-size:11px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${r.isGem ? '💎 ' : ''}${esc(r.reward)}${r.rounds ? ' · ' + r.rounds + '回' : ''}</span>
                        </span>
                        <button class="btn small ${inQ ? 'ghost' : ''}" data-tb-mine-add="${esc(r.key)}" ${inQ ? 'disabled' : ''} style="padding:1px 6px;font-size:11px;white-space:nowrap">${inQ ? '✓ 已在队列' : '+ 入队'}</button>
                      </div>`;
                    }).join('') + '</div>'
                  : '<div class="pcopt-mut" style="font-size:11.5px;margin-top:4px">当前筛选下没有命中目标（可切换「全部未满」查看）</div>')
              : '';
            return `<div class="pcopt-tb-card">
              <div class="pcopt-tb-h">
                <span>💎 精英可打矿脉雷达（实盘一键领传说宝石）</span>
                ${state.tbEliteMinesBusy ? `<span class="pcopt-tag wait">扫描中 ${esc(state.tbEliteMinesProg)}</span>` : ''}
              </div>
              <div class="pcopt-row" style="gap:6px;flex-wrap:wrap;align-items:center">
                <button class="btn small" data-tb="el-scan" ${state.tbEliteMinesBusy ? 'disabled' : ''}>${state.tbEliteMinesBusy ? '扫描中…' : '🔍 扫全图矿脉'}</button>
                <select data-tb="el-scan-filter" style="padding:2px 6px;border-radius:4px;font-size:12px">
                  <option value="5"${flt === '5' ? ' selected' : ''}>可打 (≥5%)</option>
                  <option value="30"${flt === '30' ? ' selected' : ''}>稳过优先 (≥30%)</option>
                  <option value="0"${flt === '0' ? ' selected' : ''}>全部未满</option>
                </select>
                <button class="btn small ghost" data-tb="el-scan-addall" ${solidN > 0 && !state.tbEliteMinesBusy ? '' : 'disabled'} title="将所有胜率 ≥30% 的未通精英一键加入上方精英接力队列">⚡ 稳过(${solidN})一键入队</button>
              </div>
              ${sumLine}
              ${listHtml}
            </div>`;
          })()}
          <div class="pcopt-tb-card">
            <div class="pcopt-tb-h"><span>🐉 传说洞窟抓宠队列（未捕获定点：${missingZones.length} 只）</span></div>
            <div class="pcopt-row" style="gap:6px;flex-wrap:wrap;align-items:center">
              <select data-tb="qsel" style="padding:2px 6px;border-radius:4px">${addOpts || '<option value="">全部定点已捕获</option>'}</select>
              <button class="btn small ghost" data-tb="qadd">+ 入队</button>
              <button class="btn small" data-tb="qtoggle">${state.tbLegRunning ? '⏹ 停止队列' : '▶ 启动队列'}</button>
              <button class="btn small ghost" data-tb="qopt">✨ 测算队首</button>
              <label style="display:inline-flex;align-items:center;gap:3px;font-size:12px;cursor:pointer" title="每次进传说洞窟前自动按该 Boss 算出高胜率且回合最少的 6 人最优队并替换"><input type="checkbox" data-tb="leg-auto-opt" ${state.tbLegAutoOpt ? 'checked' : ''}> 进洞自动优配(稳速6人)</label>
              <label style="display:inline-flex;align-items:center;gap:3px;font-size:12px;cursor:pointer"><input type="checkbox" data-tb="leg-beep" ${state.tbLegBeep ? 'checked' : ''}> 提示音</label>
            </div>
            <div style="display:flex;gap:5px;flex-wrap:wrap">${qHtml}</div>
            ${lastOptLine}
          </div>
          <div class="pcopt-tb-card">
            <div class="pcopt-tb-h">
              <span>🧭 游走神兽（未捕获：${roamAll.length} 只 · 当前刷新：${liveRoamList.length} 只）</span>
              <label style="font-size:12px;cursor:pointer;display:inline-flex;align-items:center;gap:4px">
                <input type="checkbox" data-tb="roam-auto" ${state.tbRoamAuto ? 'checked' : ''}> 自动追未捕获游走
              </label>
            </div>
            <div class="pcopt-mut" style="font-size:11.5px">${roamRunNote}</div>
            <div style="display:flex;gap:5px;flex-wrap:wrap">${roamChips}</div>
            ${liveRoamCards}
          </div>
        </div>`;
    } else if (curTab === 'farm') {
      tabContent = renderFarmItemsHtml(save, nowMs);
    } else if (curTab === 'mega') {
      tabContent = renderMegaCenterHtml(save, nowMs);
    } else {
      const missing = loadsMissing();
      const retryRow = missing || state.retryNote ? `<div class="pcopt-row" style="margin-top:4px">
          ${missing ? `<button class="btn small ghost" data-act="retry" ${retryBusy || state.busy ? 'disabled' : ''}>${retryBusy || state.busy ? '重试中…' : '重试加载'}</button>` : ''}
          <span class="pcopt-mut">${esc(state.retryNote || ('数据表已试 ' + loadTry.data.tries + ' 次（上限 ' + LOAD_TRY_MAX + ' 次），可点这里重试'))}</span>
        </div>` : '';
      tabContent = `
        <div class="pcopt-tb-grid">
          <div class="pcopt-tb-card">
            <div class="pcopt-tb-h">
              <span>📖 缺宠推荐（共缺 ${dexPlan.totalMissing} 种）</span>
              <div style="display:flex;gap:6px;align-items:center;font-weight:400">
                <label style="font-size:11.5px;cursor:pointer;display:inline-flex;align-items:center;gap:3px"><input type="checkbox" data-tb="only-now" ${state.tbOnlyNow ? 'checked' : ''}> 仅当前时段</label>
                <button class="btn small ghost" data-tb="copy-miss">复制清单</button>
              </div>
            </div>
            <div class="pcopt-mut" style="font-size:11.5px">${regLine}</div>
            <div style="max-height:170px;overflow:auto">${missPreview || '<div class="pcopt-mut">当前筛选下没有可推荐的野外缺宠</div>'}</div>
          </div>
          <div class="pcopt-tb-card">
            <div class="pcopt-tb-h">
              <span>📦 快照 / 心愿 / 看门狗</span>
              <button class="btn small ghost" data-tb="unlock" title="若任何自动化卡死，一键清空忙锁恢复">🛡️ 强制解锁</button>
            </div>
            <div class="pcopt-row" style="gap:6px;flex-wrap:wrap">
              <button class="btn small" data-tb="copy-snap">📋 复制快照</button>
              <button class="btn small ghost" data-tb="dl-snap">💾 下载 JSON</button>
              <button class="btn small ghost" data-tb="wish-edit">💎 商店心愿(${esc((state.tbGemWish || []).map(tbGemLabel).join('/') || '默认:3')})</button>
              <button class="btn small ghost" data-tb="check-upd" ${state.tbUpdBusy ? 'disabled' : ''}>${state.tbUpdBusy ? '🔄 检查中…' : '🔄 检查更新'}</button>
            </div>
            ${state.tbUpdStatus ? '<div class="pcopt-mut" style="font-size:11px">更新状态：' + esc(state.tbUpdStatus) + '</div>' : ''}
            <div class="pcopt-mut" style="font-size:11px">数据：${hasData ? Object.keys(state.data.species).length + ' 物种 · ' + (state.legends?.zones.length ?? 0) + ' 区域' : '未加载'} · 属性表 ${esc(state.chartSource || '-')} · 锁：${state.tbLock ? esc(state.tbLock) : (state.busy ? '计算中' : '空闲')}${state.tbNote ? ' · ' + esc(state.tbNote) : ''}</div>
            ${retryRow}${errLine()}
            <div style="max-height:150px;overflow:auto;font-family:monospace;border-top:1px solid var(--line);padding-top:4px">${logHtml}</div>
          </div>
        </div>
        ${hasData ? `<div style="margin-top:6px">${underExpHtml(save, nowMs)}</div>` : ''}`;
    }

    const updAvail = !!(state.tbUpdInfo && tbCompareVer(state.tbUpdInfo.version, SCRIPT_VER) > 0 && state.tbUpdDismiss !== state.tbUpdInfo.version);
    const updPill = updAvail ? ` <span class="pcopt-tb-pill" style="border-color:#facc15;color:#fde047;background:rgba(250,204,21,.15)">🆕 新版本 v${esc(state.tbUpdInfo.version)}</span>` : '';
    const updBanner = updAvail
      ? `<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;padding:5px 8px;margin-bottom:6px;border:1px solid #facc15;border-radius:6px;background:rgba(250,204,21,.12);font-size:12px">
          <span>🆕 <b>发现脚本新版本 v${esc(state.tbUpdInfo.version)}</b>${state.tbUpdInfo.note ? ' <span class="pcopt-mut">· ' + esc(state.tbUpdInfo.note) + '</span>' : ''}</span>
          <span style="display:inline-flex;gap:5px">
            <button class="btn small" data-tb="do-upd">⚡ 一键更新</button>
            <button class="btn small ghost" data-tb="dismiss-upd">稍后</button>
          </span>
        </div>` : '';

    const safeBreakBanner = safeBreaking
      ? `<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;padding:5px 8px;margin-bottom:6px;border:1px solid #f59e0b;border-radius:6px;background:rgba(245,158,11,.13);font-size:12px">
          <span>🛡️ <b>自动作息休眠中</b>（已暂停切图、重启与后台收菜）· 剩余 <b>${esc(mmss(state.tbSafeBreakUntil - nowMs))}</b> 后自动恢复</span>
          <button class="btn small" data-tb="safe-resume">▶ 立即结束休息</button>
        </div>` : '';

    const html = `
      <details class="pcopt-det" data-det="toolbox" style="margin:0 0 6px 0">
        <summary style="cursor:pointer;font-weight:600">🧰 全能挂机与日常助手 <small class="pcopt-mut">v${esc(SCRIPT_VER)}</small>${lockTag}${updPill}${summaryPills}${inLegNoRazz ? ' <span style="color:#facc15"> ⚠未开金蔓莓</span>' : ''}</summary>
        <div style="margin-top:4px">
          ${updBanner}
          ${safeBreakBanner}
          ${inLegNoRazz ? '<div style="padding:4px 8px;margin-bottom:6px;border:1px solid #facc15;border-radius:4px;font-size:12px;color:#facc15">提醒：当前在传说区域且未开「金色蔓莓果」（捕获率 1.2% → 1.8%）。</div>' : ''}
          ${statusBanner}
          ${tbTabBar}
          ${tabContent}
        </div>
      </details>`;
    const farmSig = curTab === 'farm' && hasData
      ? [keyHeld(save, 'zygarde-cell'), itemCount(save, 'soul'), !!save.adv?.gifts?.spiritomb,
          !!state.tbFarmFoldItems, !!state.tbFarmFoldPoke,
          state.loop?.running, state.loop?.target && farmKey(state.loop.target), state.loop?.attempts, state.loop?.status, state.loop?.last,
          state.poke?.running, state.poke?.target && pokeKey(state.poke.target), state.poke?.attempts, state.poke?.status, state.poke?.last,
          Math.floor(nowMs / 60000)]
      : null;
    const megaSig = curTab === 'mega' && hasData
      ? [state.tbMegaFilter, state.tbMegaShowDone, state.tbMegaExpand, state.gemNote,
          state.loop?.running && state.loop.target?.item, save.adv?.zone?.mch,
          Math.floor(nowMs / 60000), Object.keys(save.mega?.g || {}).length, Object.keys(save.mega?.s || {}).length, Object.keys(save.mega?.wait || {}).length]
      : null;
    const sig = JSON.stringify([curTab, hasData, adv?.chapter, adv?.node, adv?.paused, state.eligible, state.errors.length,
      state.tbSchedRunning, state.tbSchedPreempt, state.tbSchedHomeCh, state.tbSchedCur, state.tbRedGyaraAuto, !!save.adv?.gifts?.['red-gyarados'],
      schedRows.map(r => r.id + ':' + (r.on ? 1 : 0) + ':' + r.st.badge).join('|'),
      inLegNoRazz, state.tbAutoDismiss, state.tbAutoReturnAdv, state.tbIdleReturnSec, state.tbAutoUnder, state.tbAutoUnderOpt, state.tbAutoHatch, state.tbAutoBuddy, state.tbBuddyMode,
      state.tbDailyAuto, state.tbDailyBloc, state.tbDailyCandy, state.tbDailyRaid, state.tbDailyActive?.kind, blocQ.done, candyQ.done, raidSt.drawn, raidSt.done, raidSt.pity,
      state.tbAutoBerryRazz, state.tbAutoBerryPinap, state.tbAutoBerryLansat, state.tbAutoBerryStarf, state.tbAutoBerryRowap, state.tbAutoBerryPomeg, state.tbBerryMinStock,
      (state.tbGemWish || []).join(','), state.tbEliteRunning, state.tbEliteQueue.join(','), state.tbEliteActive?.key,
      state.tbEliteMinesBusy, state.tbEliteMinesProg, state.tbEliteMines?.at, state.tbEliteMinesFilter,
      state.tbAutoTrainSwap, state.tbTrainQueue.join(','),
      state.tbMegaStopMode, state.tbMegaRaidAuto, (state.tbMegaRaidFilter || []).join(','), state.tbMegaStoneRunning, state.tbMegaStoneQueue.join(','), state.tbMegaStoneCur,
      state.tbLegAutoOpt, state.tbLegBeep, state.tbOnlyNow, state.tbNote, state.tbLock, state.busy,
      state.tbLegRunning, state.tbLegQueue.join(','), state.tbLegLastOpt?.id, state.tbLegLastOpt?.win,
      state.tbRoamAuto, state.tbRoamFilter.join(','), state.tbRoamStatus, !!state.hunt?.running, state.huntSel,
      liveRoamList.map(r => r.id + ':' + r.ch + ':' + Math.floor((r.until - nowMs) / 60000)).join(','),
      activeFarm.map(p => p.key).join(','), state.farmBusy, state.farmStatus,
      farmSig, megaSig, curTab === 'dex' ? underUiSig(save, nowMs) : '',
      updAvail ? state.tbUpdInfo.version : '', state.tbUpdBusy, state.tbUpdStatus,
      state.tbSafeHuman, state.tbSafeMaxHr, state.tbSafeRestOn, state.tbSafeWorkMin, state.tbSafeBreakMin,
      Math.floor((state.tbSafeWorkMs || 0) / 60000), safeBreaking ? Math.ceil((state.tbSafeBreakUntil - nowMs) / 10000) : 0,
      curTab === 'daily' ? huntPacing.state(nowMs).restartsLastHour : 0,
      dexPlan.totalMissing, dexPlan.items.slice(0, 18).map(x => x.id).join(','), state.tbLogs[0] || '']);

    const el = mountBlock(host, 'toolbox', sig, html, el => {
      el.querySelectorAll('[data-tbtab]').forEach(b => b.onclick = () => {
        state.tbTab = b.dataset.tbtab;
        try { localStorage.setItem('pcopt-tb-tab', state.tbTab); } catch {}
        refreshUi();
      });
      el.querySelectorAll('img[data-fb-ico]').forEach(img => { img.onerror = () => { img.style.display = 'none'; }; });
      el.querySelector('[data-act="stopall"]')?.addEventListener('click', () => {
        let stoppedAny = false;
        if (state.tbSchedRunning) { state.tbSchedRunning = false; state.tbSchedCur = ''; try { localStorage.setItem('pcopt-sched-on', '0'); } catch {} stoppedAny = true; }
        if (state.tbLegRunning) { state.tbLegRunning = false; try { tbSaveLegRunning(); } catch {} stoppedAny = true; }
        if (state.tbEliteRunning) { state.tbEliteRunning = false; state.tbEliteActive = null; stoppedAny = true; }
        if (state.tbMegaStoneRunning) { state.tbMegaStoneRunning = false; state.tbMegaStoneCur = ''; stoppedAny = true; }
        if (state.tbRedGyaraAuto) { state.tbRedGyaraAuto = false; try { localStorage.setItem('pcopt-red-gyara', '0'); } catch {} stoppedAny = true; }
        for (const r of [state.hunt, state.loop, state.poke]) {
          if (r?.running) { r.stop('已手动停止'); stoppedAny = true; }
        }
        if (stoppedAny) {
          tbAddLog('⏹ 已一键停止所有运行中的挂机与循环');
          tbUpdateTabTitle(readSave());
          refreshUi();
          return;
        }
        const on = activeFarmPicks(readSave())[0];
        if (on) setFarmLoop(on).catch(e => logError('farm: set loop', e));
      });
      el.querySelector('[data-act="stop-loop"]')?.addEventListener('click', () => { state.loop?.stop('已手动停止'); });
      el.querySelector('[data-act="stop-poke"]')?.addEventListener('click', () => { state.poke?.stop('已手动停止'); });
      el.querySelector('[data-act="retry"]')?.addEventListener('click', () => retryLoads(true));
      // 快捷刷取预设（金钱/经验/综合/糖果/树果）
      el.querySelectorAll('[data-farm-pick]').forEach(b => b.onclick = () => {
        const pick = FARM_SECTIONS.flatMap(s => s.picks).find(p => p.key === b.dataset.farmPick);
        if (pick) setFarmLoop(pick).catch(e => logError('farm: set loop', e));
      });
      // 🎒 道具与特殊宠两区块折叠切换（自动记忆至 localStorage）
      el.querySelectorAll('[data-farm-fold]').forEach(h => h.onclick = e => {
        if (e.target && e.target.closest?.('button')) return;
        const which = h.dataset.farmFold;
        if (which === 'items') {
          state.tbFarmFoldItems = !state.tbFarmFoldItems;
          try { localStorage.setItem('pcopt-farm-fold-items', state.tbFarmFoldItems ? '1' : '0'); } catch {}
        } else if (which === 'poke') {
          state.tbFarmFoldPoke = !state.tbFarmFoldPoke;
          try { localStorage.setItem('pcopt-farm-fold-poke', state.tbFarmFoldPoke ? '1' : '0'); } catch {}
        }
        refreshUi();
      });
      // 🎒 道具与特殊宠一键开刷/停刷
      el.querySelectorAll('[data-item-go]').forEach(b => b.onclick = () => {
        tbStartItemLoopDirect(b.dataset.itemGo);
      });
      el.querySelectorAll('[data-poke-go]').forEach(b => b.onclick = () => {
        const k = b.dataset.pokeGo;
        if (state.poke?.running && state.poke.target && pokeKey(state.poke.target) === k) {
          state.poke.stop('已手动停止'); return;
        }
        if (state.poke?.running) state.poke.stop('切换特殊宠捕捉');
        if (state.loop?.running) state.loop.stop('切换特殊宠捕捉');
        startPokemonHunt(k);
      });
      // 实时游走卡片单击直追/停追
      el.querySelectorAll('[data-roam-go]').forEach(b => b.onclick = () => {
        const id = +b.dataset.roamGo;
        if (state.hunt?.running && state.huntSel === id) { state.hunt.stop('已手动停止'); return; }
        if (state.hunt?.running) state.hunt.stop('切换游走目标');
        startRoamerHunt(id);
      });
      // 💎 超级石中心筛选 / 搜索 / 单击行动按钮
      el.querySelectorAll('[data-ms-flt]').forEach(b => b.onclick = () => {
        state.tbMegaFilter = b.dataset.msFlt; state.gemNote = ''; refreshUi();
      });
      const cbDone = el.querySelector('[data-tb="m-showdone"]');
      if (cbDone) cbDone.onchange = () => { state.tbMegaShowDone = cbDone.checked; refreshUi(); };
      const inpSearch = el.querySelector('[data-tb-msearch]');
      if (inpSearch) {
        const stopKey = e => e.stopPropagation();
        inpSearch.addEventListener('keydown', stopKey);
        inpSearch.addEventListener('keyup', stopKey);
        inpSearch.addEventListener('keypress', stopKey);
        inpSearch.addEventListener('compositionstart', () => { state.tbSearchComposing = true; });
        inpSearch.addEventListener('compositionend', () => {
          state.tbSearchComposing = false;
          state.tbMegaSearch = inpSearch.value;
          tbApplyMegaSearchDom(el, state.tbMegaSearch);
        });
        inpSearch.addEventListener('input', e => {
          state.tbMegaSearch = inpSearch.value;
          if (e.isComposing || state.tbSearchComposing) return;
          tbApplyMegaSearchDom(el, state.tbMegaSearch);
        });
        inpSearch.addEventListener('blur', () => { state.tbSearchComposing = false; });
      }
      el.querySelectorAll('[data-ms-act]').forEach(b => b.onclick = () => {
        const act = b.dataset.msAct, key = b.dataset.key;
        state.gemNote = '';
        if (act === 'detail') {
          state.tbMegaExpand = state.tbMegaExpand === key ? '' : key;
          refreshUi(); return;
        }
        if (act === 'goto') {
          const why = gemGoto(b.dataset.screen);
          if (why) state.gemNote = why;
          refreshUi(); return;
        }
        if (act === 'raidgo') {
          const curSave = readSave();
          const row = (megaRaidBoard(state.data, curSave, Date.now()) || []).find(x => x.key === key);
          if (!row || !row.live) { state.gemNote = '该超级团战窗口刚结束或未开放。'; refreshUi(); return; }
          if (state.loop?.running) state.loop.stop('切入超级团战：' + displayItem(key));
          state.tbMegaRaidBackCh = curSave?.adv?.chapter ?? 0;
          tbEnterMegaRaid(row).catch(() => { state.tbMegaRaidBusy = false; });
          return;
        }
        if (act === 'raidpin') {
          if (state.tbMegaRaidFilter.includes(key)) state.tbMegaRaidFilter = state.tbMegaRaidFilter.filter(x => x !== key);
          else state.tbMegaRaidFilter.push(key);
          try { localStorage.setItem('pcopt-mraid-filter', JSON.stringify(state.tbMegaRaidFilter)); } catch {}
          const onNow = state.tbMegaRaidFilter.includes(key);
          tbAddLog((onNow ? '⭐ 已加入团战巡逻心愿：' : '移出团战巡逻心愿：') + displayItem(key));
          if (onNow && !state.tbMegaRaidAuto && !state.tbSchedRunning) {
            state.gemNote = `已预约「${displayItem(key)}」！勾选上方「🔥 自动巡逻天气团战」或启动总控排程后，一开放即自动进场开打。`;
          }
          refreshUi(); return;
        }
        if (act === 'loopgo') {
          const why = startGemLoop(key, b.dataset.sec || 'wild');
          if (why) state.gemNote = why;
          refreshUi(); return;
        }
        if (act === 'loopstop') {
          state.loop?.stop('已手动停止超级石循环');
          refreshUi(); return;
        }
        if (act === 'qpin') {
          if (state.tbMegaStoneQueue.includes(key)) {
            state.tbMegaStoneQueue = state.tbMegaStoneQueue.filter(x => x !== key);
            if (state.tbMegaStoneCur === key && state.loop?.running) { state.loop.stop('已移出超级石队列'); state.tbMegaStoneCur = ''; }
            tbAddLog('移出超级石接力队：' + displayItem(key));
          } else {
            state.tbMegaStoneQueue.push(key);
            tbAddLog('💎 加入超级石接力队：' + displayItem(key));
          }
          tbSaveMegaStoneQueue(); refreshUi(); return;
        }
      });
      // 总控优先级队列事件绑定
      const bSchedTog = el.querySelector('[data-tb="sched-toggle"]');
      if (bSchedTog) bSchedTog.onclick = () => {
        state.tbSchedRunning = !state.tbSchedRunning;
        try { localStorage.setItem('pcopt-sched-on', state.tbSchedRunning ? '1' : '0'); } catch {}
        if (!state.tbSchedRunning) {
          tbHandoffStop('');
          state.tbSchedCur = '';
        } else {
          state.tbSchedSwitchedAt = 0;
        }
        tbAddLog(state.tbSchedRunning ? '▶ 统一优先级总控排程已启动' : '⏹ 统一优先级总控排程已停止');
        tbUpdateTabTitle(readSave());
        refreshUi();
      };
      const cbPre = el.querySelector('[data-tb="sched-preempt"]');
      if (cbPre) cbPre.onchange = () => {
        state.tbSchedPreempt = cbPre.checked;
        try { localStorage.setItem('pcopt-sched-preempt', cbPre.checked ? '1' : '0'); } catch {}
        refreshUi();
      };
      const selHome = el.querySelector('[data-tb="sched-home"]');
      if (selHome) selHome.onchange = () => {
        state.tbSchedHomeCh = +selHome.value;
        try { localStorage.setItem('pcopt-sched-home', String(state.tbSchedHomeCh)); } catch {}
        refreshUi();
      };
      el.querySelectorAll('[data-sched-on]').forEach(cb => cb.onchange = () => {
        const it = state.tbSchedItems.find(x => x.id === cb.dataset.schedOn);
        if (it) { it.on = cb.checked; tbSaveSchedItems(); refreshUi(); }
      });
      el.querySelectorAll('[data-sched-up]').forEach(b => b.onclick = () => {
        const i = +b.dataset.schedUp;
        if (i > 0 && i < state.tbSchedItems.length) {
          const tmp = state.tbSchedItems[i - 1];
          state.tbSchedItems[i - 1] = state.tbSchedItems[i];
          state.tbSchedItems[i] = tmp;
          tbSaveSchedItems(); refreshUi();
        }
      });
      el.querySelectorAll('[data-sched-dn]').forEach(b => b.onclick = () => {
        const i = +b.dataset.schedDn;
        if (i >= 0 && i < state.tbSchedItems.length - 1) {
          const tmp = state.tbSchedItems[i + 1];
          state.tbSchedItems[i + 1] = state.tbSchedItems[i];
          state.tbSchedItems[i] = tmp;
          tbSaveSchedItems(); refreshUi();
        }
      });
      const bindCb = (attr, key, lsKey, extra) => {
        const cb = el.querySelector('[data-tb="' + attr + '"]');
        if (cb) cb.onchange = () => {
          state[key] = cb.checked;
          if (lsKey) try { localStorage.setItem(lsKey, cb.checked ? '1' : '0'); } catch {}
          if (extra) extra(cb.checked);
          refreshUi();
        };
      };
      bindCb('auto-dismiss', 'tbAutoDismiss', 'pcopt-auto-dismiss');
      bindCb('auto-ret', 'tbAutoReturnAdv', 'pcopt-auto-ret-adv');
      bindCb('auto-under', 'tbAutoUnder', 'pcopt-auto-under', v => { state.tbLastUnderAt = 0; if (v) tbAddLog('已开启地下通道全自动收派'); });
      bindCb('auto-under-opt', 'tbAutoUnderOpt', 'pcopt-auto-under-opt');
      bindCb('auto-hatch', 'tbAutoHatch', 'pcopt-auto-hatch', v => { state.tbLastHatchAt = 0; if (v) tbAddLog('已开启培育屋零打扰自动孵蛋'); });
      bindCb('auto-buddy', 'tbAutoBuddy', 'pcopt-auto-buddy', v => { state.tbLastBuddyAt = 0; if (v) tbAddLog('已开启智能练级伙伴切换'); });
      const selBuddyMode = el.querySelector('[data-tb="buddy-mode"]');
      if (selBuddyMode) selBuddyMode.onchange = () => {
        state.tbBuddyMode = selBuddyMode.value || 'smart';
        state.tbLastBuddyAt = 0;
        try { localStorage.setItem('pcopt-buddy-mode', state.tbBuddyMode); } catch {}
        tbAddLog('伙伴策略已切为：' + (state.tbBuddyMode === 'smart' ? '不亏糖智能均衡' : state.tbBuddyMode === 'lowest' ? '始终跟最低级' : '满100级再切'));
        refreshUi();
      };
      bindCb('daily-auto', 'tbDailyAuto', 'pcopt-daily-auto', v => { if (v) { state.tbDailySkipUntil = {}; tbAddLog('📅 已启用每日全自动一条龙排班'); } else { state.tbDailyActive = null; } });
      bindCb('daily-bloc', 'tbDailyBloc', 'pcopt-daily-bloc');
      bindCb('daily-candy', 'tbDailyCandy', 'pcopt-daily-candy');
      bindCb('daily-raid', 'tbDailyRaid', 'pcopt-daily-raid');
      bindCb('auto-train-swap', 'tbAutoTrainSwap', 'pcopt-auto-train-swap', v => { state.tbLastTrainSwapAt = 0; if (v) tbAddLog('已开启1带5满级自动换替补'); });
      bindCb('berry-razz', 'tbAutoBerryRazz', 'pcopt-berry-razz');
      bindCb('berry-pinap', 'tbAutoBerryPinap', 'pcopt-berry-pinap');
      bindCb('berry-lansat', 'tbAutoBerryLansat', 'pcopt-berry-lansat');
      bindCb('berry-starf', 'tbAutoBerryStarf', 'pcopt-berry-starf');
      bindCb('berry-rowap', 'tbAutoBerryRowap', 'pcopt-berry-rowap', v => { tbAddLog(v ? '🍇 已开启超级团战自动续雾莲果（1h → 2h）' : '已关闭自动续雾莲果'); });
      bindCb('berry-pomeg', 'tbAutoBerryPomeg', 'pcopt-berry-pomeg', v => { tbAddLog(v ? '🍒 已开启野生超级石自动续榴石果（群战×5）' : '已关闭自动续榴石果'); });
      // 🛡️ 温和拟人节流 + 自动作息暂停控件绑定
      bindCb('safe-human', 'tbSafeHuman', 'pcopt-safe-human', v => { tbAddLog(v ? '🛡️ 已开启温和拟人节流（随机停顿+温和上限）' : '已关闭温和拟人节流（恢复原速节流）'); });
      bindCb('safe-rest-on', 'tbSafeRestOn', 'pcopt-safe-rest-on', v => { state.tbSafeWorkLimitMs = 0; tbAddLog(v ? '🛡️ 已开启自动作息休眠' : '已关闭自动作息休眠'); });
      const selMaxHr = el.querySelector('[data-tb="safe-maxhr"]');
      if (selMaxHr) selMaxHr.onchange = () => {
        state.tbSafeMaxHr = +selMaxHr.value || 60;
        try { localStorage.setItem('pcopt-safe-maxhr', String(state.tbSafeMaxHr)); } catch {}
        tbAddLog('🛡️ 每小时重启上限已设为：' + state.tbSafeMaxHr + ' 次/h');
        refreshUi();
      };
      const selWorkMin = el.querySelector('[data-tb="safe-workmin"]');
      if (selWorkMin) selWorkMin.onchange = () => {
        state.tbSafeWorkMin = +selWorkMin.value || 150;
        state.tbSafeWorkLimitMs = 0;
        try { localStorage.setItem('pcopt-safe-workmin', String(state.tbSafeWorkMin)); } catch {}
        refreshUi();
      };
      const selBreakMin = el.querySelector('[data-tb="safe-breakmin"]');
      if (selBreakMin) selBreakMin.onchange = () => {
        state.tbSafeBreakMin = +selBreakMin.value || 25;
        try { localStorage.setItem('pcopt-safe-breakmin', String(state.tbSafeBreakMin)); } catch {}
        refreshUi();
      };
      el.querySelectorAll('[data-tb="safe-resume"]').forEach(b => b.onclick = () => tbSafeEndBreak());
      const bBreakNow = el.querySelector('[data-tb="safe-break-now"]');
      if (bBreakNow) bBreakNow.onclick = () => tbSafeStartManualBreak();
      const bResetSafe = el.querySelector('[data-tb="safe-reset"]');
      if (bResetSafe) bResetSafe.onclick = () => tbSafeResetClock();
      bindCb('leg-auto-opt', 'tbLegAutoOpt', 'pcopt-leg-auto-opt');
      bindCb('leg-beep', 'tbLegBeep', 'pcopt-leg-beep');
      const selIdle = el.querySelector('[data-tb="idle-sec"]');
      if (selIdle) selIdle.onchange = () => {
        state.tbIdleReturnSec = +selIdle.value || 60;
        try { localStorage.setItem('pcopt-idle-ret-sec', String(state.tbIdleReturnSec)); } catch {}
        refreshUi();
      };
      const selBMin = el.querySelector('[data-tb="berry-min"]');
      if (selBMin) selBMin.onchange = () => {
        state.tbBerryMinStock = +selBMin.value || 20;
        try { localStorage.setItem('pcopt-berry-min', String(state.tbBerryMinStock)); } catch {}
        refreshUi();
      };
      const bWish = el.querySelector('[data-tb="wish-edit"]');
      if (bWish) bWish.onclick = () => {
        const cur = (state.tbGemWish || []).join(', ');
        const raw = window.prompt('输入地下商店重点提醒的宝石 key（逗号分隔，例如 dragon:3, ice:3, normal:2；所有 :3 传说宝石默认也会提醒）：', cur);
        if (raw == null) return;
        state.tbGemWish = raw.split(/[,，\s]+/).map(s => s.trim().toLowerCase()).filter(s => /^[a-z]+:[0-4]$/.test(s));
        state.tbShopNotifiedAt = '';
        try { localStorage.setItem('pcopt-gem-wish', JSON.stringify(state.tbGemWish)); } catch {}
        tbAddLog('已更新地下商店心愿单：' + (state.tbGemWish.map(tbGemLabel).join(' / ') || '仅默认:3'));
        refreshUi();
      };
      const cbNow = el.querySelector('[data-tb="only-now"]');
      if (cbNow) cbNow.onchange = () => { state.tbOnlyNow = cbNow.checked; state.tbDexCache = null; refreshUi(); };
      const bCopySnap = el.querySelector('[data-tb="copy-snap"]');
      if (bCopySnap) bCopySnap.onclick = () => tbCopyText(JSON.stringify(buildFullBoxSnapshot()), '已复制完整 Box/缺口快照');
      const bDl = el.querySelector('[data-tb="dl-snap"]');
      if (bDl) bDl.onclick = () => tbDownloadJson(buildFullBoxSnapshot(), 'pokecatch-box-full.json');
      bindCb('red-gyara', 'tbRedGyaraAuto', 'pcopt-red-gyara', v => { if (v) tbAddLog('🔴 已开启愤怒之湖必闪红暴鲤龙自动挂机（抓到自动关循环回兜底章）'); });
      const bCheckUpd = el.querySelector('[data-tb="check-upd"]');
      if (bCheckUpd) bCheckUpd.onclick = () => tbCheckScriptUpdate(true);
      const bDoUpd = el.querySelector('[data-tb="do-upd"]');
      if (bDoUpd) bDoUpd.onclick = () => {
        const u = (state.tbUpdInfo?.url || UPDATE_SCRIPT_URL) + '?v=' + encodeURIComponent(state.tbUpdInfo?.version || Date.now());
        window.open(u, '_blank');
      };
      const bDisUpd = el.querySelector('[data-tb="dismiss-upd"]');
      if (bDisUpd) bDisUpd.onclick = () => {
        if (state.tbUpdInfo?.version) {
          state.tbUpdDismiss = state.tbUpdInfo.version;
          try { localStorage.setItem('pcopt-upd-dismiss', state.tbUpdDismiss); } catch {}
          refreshUi();
        }
      };
      const bUnlock = el.querySelector('[data-tb="unlock"]');
      if (bUnlock) bUnlock.onclick = () => {
        state.busy = false; state.busySince = 0; state.tbLock = ''; state.tbLockSince = 0; state.tbLegBusy = false; state.tbEliteBusy = false; state.tbMegaRaidBusy = false; state.tbDailyBusy = false; state.tbDailyActive = null; state.tbRedGyaraBusy = false;
        tbAddLog('已手动强制解锁');
        refreshUi();
      };
      // 超级石全自动中心事件绑定
      const selMStop = el.querySelector('[data-tb="mega-stop"]');
      if (selMStop) selMStop.onchange = () => {
        state.tbMegaStopMode = selMStop.value === 'both' ? 'both' : 'plain';
        try { localStorage.setItem('pcopt-mega-stop', state.tbMegaStopMode); } catch {}
        refreshUi();
      };
      bindCb('mraid-auto', 'tbMegaRaidAuto', 'pcopt-mraid-auto', v => { if (v) tbAddLog('🔥 已开启天气超级团战自动巡逻'); });
      const bMsAll = el.querySelector('[data-tb="msaddall"]');
      if (bMsAll) bMsAll.onclick = () => {
        let added = 0;
        for (const r of wildSpotRows) {
          if (!state.tbMegaStoneQueue.includes(r.key)) { state.tbMegaStoneQueue.push(r.key); added++; }
        }
        tbSaveMegaStoneQueue();
        tbAddLog('💎 已批量入队 ' + added + ' 颗野生/定点超级石');
        refreshUi();
      };
      el.querySelectorAll('[data-tb-msdel]').forEach(a => a.onclick = e => {
        e.preventDefault();
        const k = a.dataset.tbMsdel;
        state.tbMegaStoneQueue = state.tbMegaStoneQueue.filter(x => x !== k);
        if (state.tbMegaStoneCur === k && state.loop?.running) { state.loop.stop('已移出超级石队列'); state.tbMegaStoneCur = ''; }
        tbSaveMegaStoneQueue(); refreshUi();
      });
      const bMsTog = el.querySelector('[data-tb="mstoggle"]');
      if (bMsTog) bMsTog.onclick = () => {
        if (state.tbEliteRunning || state.tbLegRunning || state.hunt?.running) { tbAddLog('请先停止精英/传说/游走任务'); refreshUi(); return; }
        state.tbMegaStoneRunning = !state.tbMegaStoneRunning;
        if (!state.tbMegaStoneRunning && state.loop?.running) state.loop.stop('已手动停止超级石接力');
        if (!state.tbMegaStoneRunning) state.tbMegaStoneCur = '';
        tbAddLog(state.tbMegaStoneRunning ? '▶ 野生/定点超级石接力已启动' : '⏹ 野生/定点超级石接力已停止');
        tbUpdateTabTitle(readSave());
        refreshUi();
      };
      const bMiss = el.querySelector('[data-tb="copy-miss"]');
      if (bMiss) bMiss.onclick = () => {
        const p = computeMissingDexPlan(readSave(), state.data, false);
        const lines = p.items.map(x => '#' + x.id + ' ' + x.name + (x.spot ? ' -> ' + x.spot.regZh + '·' + x.spot.zone + '(' + (x.spot.share * 100).toFixed(1) + '%)' : ''));
        tbCopyText(lines.join('\n'), '已复制 ' + lines.length + ' 条缺口清单');
      };
      // 精英首通接力队列事件
      const bElAdd = el.querySelector('[data-tb="eladd"]');
      if (bElAdd) bElAdd.onclick = () => {
        const v = el.querySelector('[data-tb="elsel"]')?.value;
        if (v && !state.tbEliteQueue.includes(v)) {
          state.tbEliteQueue.push(v); tbSaveEliteQueue();
          tbAddLog('精英队列入队：' + tbEliteTargetLabel(readSave(), v));
          refreshUi();
        }
      };
      el.querySelectorAll('[data-tb-eldel]').forEach(a => a.onclick = e => {
        e.preventDefault();
        const k = a.dataset.tbEldel;
        state.tbEliteQueue = state.tbEliteQueue.filter(x => x !== k);
        if (state.tbEliteActive?.key === k) state.tbEliteActive = null;
        tbSaveEliteQueue(); refreshUi();
      });
      const bElTog = el.querySelector('[data-tb="eltoggle"]');
      if (bElTog) bElTog.onclick = () => {
        if (state.tbLegRunning || state.hunt?.running || state.loop?.running) { tbAddLog('请先停止其他循环/传说抓宠队列'); refreshUi(); return; }
        state.tbEliteRunning = !state.tbEliteRunning;
        state.tbEliteActive = null; state.tbEliteOutSince = 0; state.tbEliteSkipUntil = {};
        tbAddLog(state.tbEliteRunning ? '▶ 精英首通接力已启动' : '⏹ 精英首通接力已停止');
        tbUpdateTabTitle(readSave());
        refreshUi();
      };
      const bElR5 = el.querySelector('[data-tb="el-r5"]');
      if (bElR5) bElR5.onclick = () => {
        const curSave = readSave();
        const r5 = ['Z:144', 'Z:378', 'L:kanto', 'Z:64602', 'Z:384', 'L:hoenn', 'L:johto', 'L:kalos'];
        let added = 0;
        for (const k of r5) {
          const it = tbParseEliteKey(k);
          if (!it || state.tbEliteQueue.includes(k)) continue;
          if (it.kind === 'Z' && !tbIsCaught(curSave, it.id)) continue;
          if (tbEliteCleared(curSave, it) < 5) { state.tbEliteQueue.push(k); added++; }
        }
        tbSaveEliteQueue();
        tbAddLog('🔥 已导入 ' + added + ' 个焰白 R5 推荐精英目标');
        refreshUi();
      };
      // 精英可打矿脉雷达事件
      const bElScan = el.querySelector('[data-tb="el-scan"]');
      if (bElScan) bElScan.onclick = () => { scanEliteMines(); };
      const sElFlt = el.querySelector('[data-tb="el-scan-filter"]');
      if (sElFlt) sElFlt.onchange = () => { state.tbEliteMinesFilter = sElFlt.value; refreshUi(); };
      const bElAddAll = el.querySelector('[data-tb="el-scan-addall"]');
      if (bElAddAll) bElAddAll.onclick = () => {
        const rows = (state.tbEliteMines?.rows || []).filter(r => r.winRate >= 0.3);
        let added = 0;
        for (const r of rows) {
          if (!state.tbEliteQueue.includes(r.key)) { state.tbEliteQueue.push(r.key); added++; }
        }
        tbSaveEliteQueue();
        tbAddLog('⚡ 已将 ' + added + ' 个稳过精英矿脉加入精英接力队列');
        refreshUi();
      };
      el.querySelectorAll('[data-tb-mine-add]').forEach(btn => btn.onclick = () => {
        const k = btn.dataset.tbMineAdd;
        if (k && !state.tbEliteQueue.includes(k)) {
          state.tbEliteQueue.push(k); tbSaveEliteQueue();
          tbAddLog('💎 矿脉入队：' + tbEliteTargetLabel(readSave(), k));
          refreshUi();
        }
      });
      // 练级替补队列事件
      const bTrAdd = el.querySelector('[data-tb="tradd"]');
      if (bTrAdd) bTrAdd.onclick = () => {
        const uid = el.querySelector('[data-tb="trsel"]')?.value;
        if (uid && !state.tbTrainQueue.includes(uid)) {
          state.tbTrainQueue.push(uid); tbSaveTrainQueue();
          const m = monByUid(readSave(), uid);
          tbAddLog('练级替补入队：' + (m ? displayName(m.id) : uid));
          refreshUi();
        }
      };
      el.querySelectorAll('[data-tb-trdel]').forEach(a => a.onclick = e => {
        e.preventDefault();
        const u = a.dataset.tbTrdel;
        state.tbTrainQueue = state.tbTrainQueue.filter(x => x !== u);
        tbSaveTrainQueue(); refreshUi();
      });
      // 传说抓宠队列事件
      const bQadd = el.querySelector('[data-tb="qadd"]');
      if (bQadd) bQadd.onclick = () => {
        const sel = el.querySelector('[data-tb="qsel"]'), id = +(sel?.value || 0);
        if (id && !state.tbLegQueue.includes(id)) { state.tbLegQueue.push(id); tbSaveQueue(); tbAddLog('已入队：' + displayName(id)); refreshUi(); }
      };
      el.querySelectorAll('[data-tb-qdel]').forEach(a => a.onclick = e => {
        e.preventDefault();
        const id = +a.dataset.tbQdel;
        state.tbLegQueue = state.tbLegQueue.filter(x => x !== id);
        tbSaveQueue(); refreshUi();
      });
      const bQtog = el.querySelector('[data-tb="qtoggle"]');
      if (bQtog) bQtog.onclick = () => {
        if (state.tbEliteRunning || state.hunt?.running || state.loop?.running) { tbAddLog('已有其他循环在跑，请先停止'); refreshUi(); return; }
        state.tbLegRunning = !state.tbLegRunning;
        tbSaveLegRunning();
        state.tbLegEnteredId = null; state.tbLegOutSince = 0; state.tbLegSkipUntil = {};
        tbAddLog(state.tbLegRunning ? '▶ 传说队列已启动' : '⏹ 传说队列已停止');
        tbUpdateTabTitle(readSave());
        refreshUi();
      };
      const bQopt = el.querySelector('[data-tb="qopt"]');
      if (bQopt) bQopt.onclick = () => tbOptimizeQueueHead();
      const cbRoam = el.querySelector('[data-tb="roam-auto"]');
      if (cbRoam) cbRoam.onchange = () => {
        state.tbRoamAuto = cbRoam.checked; state.tbRoamLastTryAt = 0;
        state.tbRoamStatus = cbRoam.checked ? '已开启，检测刷新中…' : '';
        try { localStorage.setItem('pcopt-roam-auto', cbRoam.checked ? '1' : '0'); } catch {}
        if (cbRoam.checked) tbAddLog('已开启游走神兽自动巡逻');
        refreshUi();
      };
      el.querySelectorAll('[data-tb-roam]').forEach(cb => cb.onchange = () => {
        const id = +cb.dataset.tbRoam;
        if (cb.checked) { if (!state.tbRoamFilter.includes(id)) state.tbRoamFilter.push(id); }
        else state.tbRoamFilter = state.tbRoamFilter.filter(x => x !== id);
        state.tbRoamLastTryAt = 0;
        try { localStorage.setItem('pcopt-roam-filter', JSON.stringify(state.tbRoamFilter)); } catch {}
        refreshUi();
      });
    }, host.querySelector('[data-pcopt="dailybar"]') ? { after: '[data-pcopt="dailybar"]' } : { before: '#map-root', prepend: true });
    if (el) {
      if (hasData) {
        refreshHuntCards(el, save, nowMs);
        const cds = [...el.querySelectorAll('[data-tb-mraid-cd]')];
        if (cds.length) {
          const board = new Map((megaRaidBoard(state.data, save, nowMs) || []).map(r => [r.key, r]));
          for (const sp of cds) {
            const r = board.get(sp.dataset.tbMraidCd);
            if (r?.live) sp.textContent = `🟢 开放中 · 剩余 ${mmss(Math.max(0, r.until - nowMs))}（至 ${hhmm(new Date(r.until))}）`;
          }
        }
      }
    }
  }

  function boot() {
    log('info', 'boot', { version: VERSION + '-lite', bundle: bundleUrl()?.split('/').pop() || null });
    state.segments = store.get('segments', null);
    if (state.segments && !Array.isArray(state.segments.list)) state.segments = null;
    const candyMode = store.get('candyMode', null);
    if (CANDY_MODES.includes(candyMode)) state.candyMode = candyMode;
    cleanupLegacy();

    // 监听用户真实操作（忽略脚本合成事件），供空闲保护使用
    const markUser = (e) => { if (e && e.isTrusted === false) return; state.tbLastUserAt = Date.now(); };
    for (const ev of ['pointerdown', 'keydown', 'wheel']) {
      window.addEventListener(ev, markUser, { passive: true, capture: true });
    }

    // 零空转精准节流 MutationObserver（替代旧版 60fps requestAnimationFrame 空转）
    let uiTimer = null;
    const flushUi = () => {
      uiTimer = null;
      try { refreshUi(); } catch (e) { logError('ui: observer', e); }
    };
    new MutationObserver(() => {
      reassertLayTag();
      if (uiTimer) return;
      const wait = Math.max(0, UI_REFRESH_MIN_MS - (Date.now() - lastRefreshAt));
      uiTimer = setTimeout(flushUi, wait);
    }).observe(document.body, { childList: true, subtree: true });

    window.addEventListener('scroll', mountScrollTop, { passive: true });
    document.addEventListener('click', e => {
      const b = e.target.closest?.('#team-sets button[data-set]');
      if (!b || state.selfClick) return;
      state.manual = { idx: segmentIndex(readSave()), slot: +b.dataset.set, at: Date.now() };
    }, true);
    document.addEventListener('click', e => {
      const t = e.target.closest?.('[data-uid], [data-pc]');
      const uid = t?.dataset?.uid ?? t?.dataset?.pc;
      if (uid != null) {
        state.lastMonUid = uid;
        state.candyClick = { uid, at: Date.now() };
      }
    }, true);

    state.hunt = new RoamerHunt();
    state.poke = new PokemonHunter();
    refreshUi();
    ensureData().then(() => {
      refreshUi();
      tbAddLog('精简稳定版就绪（' + Object.keys(state.data?.species || {}).length + ' 物种 · v' + SCRIPT_VER + '）');
    }).catch(e => logError('boot: data', e));
    // 启动 3.5 秒后静默检查远端是否有新版本（带 30 分钟本地缓存，离线不报错）
    setTimeout(() => { try { tbCheckScriptUpdate(false); } catch {} }, 3500);

    // 精简协调定时器：分段切换 + 挂机稳定中心 + 低频面板同步
    setInterval(() => { try { switchSegment(); } catch (e) { logError('segments: switch', e); } }, 800);
    setInterval(() => { try { tbTick(); } catch (e) { logError('toolbox: tick', e); } }, 1200);
    setInterval(() => {
      if (state.busy || state.tbLock) return;
      try { refreshChapter(); refreshUi(); } catch (e) { logError('ui: refresh', e); }
    }, 5000);
  }

  const start = () => { try { boot(); } catch (e) { logError('boot', e); } };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();

  window.__pcopt = {
    state, ensureData, runOptimizer, buildLearnAll, makeEngine,
    chapterEnemies, chapterInfo, readSave, scoreCandidates, scoreFor,
    applyTeam, bundleUrl, httpGet, canJoinTeam,
    parseLegends, legendBoss, simulateLegend, pickLegendTeam, evaluateLegendTeam, runLegendOptimizer,
    legendFightOnce, legendOdds, legendParts, legendTeamScore, legendCandidates, refineLegendTeam, pickRosterCands, pickOddsLine, raidFightOnce, logs,
    carryFor, eliteTierChips, eliteNeeds, itemGateZone, cellsHtml,
    projectCandidates, evolvedBranches, refreshChapter,
    chapterPlan, segmentPlans, prepareSegments, switchSegment, freeTemplates, switchTemplate, simulateChapter, simulateChapterAtCap, searchChapterTeam, rollBattleFoes, simBattle, simAct, simOhko, simGeneric, simRiposte, autoScore,
    stageDepth, wildLevelBump, canEvolveMore, hordeOpen, statusResistOf, countStatusing, xpLowFactor,
    spawnPool, spawnRows, conditionalWild, poolHistory, weatherEncounterMult, weightedPool, spawnRowWeight,
    zoneKeyOf, zoneMatches, parisDayIndex, safariDayTypeOf, safariDay, safariFilterHabitat, safariFilterPool,
    daytimePhase, daytimeIndex, hourPhaseIndex, indoorNode, diurnalSpecies, levelAt, firstChapterOf, topPrevo,
    daytimeMatches, gameNight, gameStepWeather, legendSp, legendSpecies, poolOfNode,
    tradeTier, encShare, candyFamily, megaTargets, megaStoneSources, megaRaidZone, mraidParity, megaRaidBoard, megaRaidUnlocked, megaContentOpen, megaGemMenuLocked, gemCtx, gemStateOf, roamLevel, adventureTeam, rollStage, stageChain, dexFixup, dexEligible, foeSlots, leagueXpMult, buffMult,
    topStageAt, parentEdge,
    raidDps, raidBoss, raidPicks, raidRankScore, annotateRaidSuggestions, huntDecision, huntPlacement, roamList, huntPacing,
    farmTargets, loopPlan, loopDecision, startZoneLoop, ZoneLooper, navStep, restartStep,
    gemSpotLoopTarget, gemSpotTargetOf, gemSpotCool, gemSpotPending, gemTeamOk,
    gotoMapScreen, restartChapterViaMap,
    wHash, weatherAt, nextWindow, specialSpawns, pokeDecision, startPokemonHunt, PokemonHunter,
    undergroundContext, undergroundFoes, pickVsFoes, roamerBoss, zoneCounterMove, mountHeaderButton, setScores, banContext, banEval, optimizeBans, gameAttackValue,
    awayUids, regAlias, canUseForRegion, undergroundBlocked, UNDERGROUND_REGION,
    undergroundLock, undergroundLockedRows, lockedScoreRows, parisDayEnds, storyStaticLevel,
    underDay, underQuota, underFloor, underLevelCap, underWallMs, underFloorMs, underMult, underBand,
    underExpect, underTaken, underProgress, underUiSig, underExpHtml, zhUgTheme,
    planCandies, candyXpFor, candyNeedFor, applyCandyPlan, currentRegion, openRegionKeys, levelCap,
    displayName, zhFormOf, zhFormName, zhZoneName, zhChapterName, zhBadgeName,
    simPlanSeed, simSeedRun, mulberry32, q, qri, SAFE_RATE, SAFE_PROBE_RUNS, atLevel, findSafeLevel, findSafeLevelAsync,
    oddsText, mraidByBoss, MEGA_RAID_ZONE_BASE, gemFarmTarget, gemPlaces, GEM_MENU_SCREENS,
    hhmm, log, esc, cardSize, displayItem, chapterRegionTag, chapLabelAt,
    reassertLayTag, retryLoads, loadDue, loadTry, LOAD_TRY_MAX, loadsMissing, mountDashboard, englishData,
    gemWildRank, gemVerOf, gemHas, gemChasingShiny, gemLoopTarget, gemLoopDone, gemWhenHolds,
    startGemLoop, gemLoopClick, startGemTarget, GEM_CH_LABEL, gemCondBlock, raidChipOf,
    WILD_RANK_SLOTS, WILD_RANK_NODES, megaGemsHtml, gemChannels, gemMilestone, gemTueDetailHtml, tuesdayView,
    megaTuesdayInfo, dayFile, freshDayFile, parisDayStr, parseFormHours,
    templateCandidates, runTemplateTest,
    eliteLeaguePlan, eliteLeagueFoes, summarizeEliteLeagueSim, runEliteLeagueOptimizer,
    buildFullBoxSnapshot, computeMissingDexPlan, tbGemReadable, tbGemLabel, tbCheckUnderShop, tbAutoEatBerries,
    tbTryDismissPopups, tbWithLock, tbBestUndergroundStart, tbPickUndergroundTeam, tbRunUndergroundPatrol, tbRunPensionHatch,
    tbRunAutoBuddy, tbPickBuddyTarget, tbRunTrainSwap, tbEnterEliteTarget, tbTickEliteQueue, tbEliteCleared, tbEliteTargetLabel,
    tbMegaStoneDone, tbEnterChapterSafe, tbEnterMegaRaid, tbTickMegaRaid, tbPickMegaStoneWork, tbTickMegaStoneQueue,
    tbBlocQuota, tbCandyQuota, tbDailyRaidStatus, tbOptimizeEventPicker, tbStartDailyBloc, tbStartDailyCandy, tbStartDailyRaid, tbTickDailyQueue,
    tbTickLegendQueue, tbSchedStatusOf, tbHandoffStop, tbTickScheduler, tbEnsureRedGyaradosRunning, tbTickRedGyarados, tbFinishRedGyarados,
    tbMoonPhase, tbLegendZoneOpenNow, tbPickFastStableLegendTeam, tbEnterLegendZone, mountChapter,
    candyFactoryContext, candyFactoryPool, simCandyFactoryFloor, pickCandyFactoryTeam, runCandyFactoryOptimizer,
    blocBossContext, pickBlocBossTeam, runBlocBossOptimizer,
    runWhatIfSim, mountDailyBar, mountToolbox, renderFarmItemsHtml, renderMegaCenterHtml, tbStartItemLoopDirect, activeFarmPicks,
    SCRIPT_VER, tbCompareVer, tbCheckScriptUpdate,
    tbSafeIsBreaking, tbSafeHumanDelayMs, tbSafeUpdateClock, tbSafeStartManualBreak, tbSafeEndBreak, tbSafeResetClock, tbPaceText,
    worldBossContext, pickWorldBossTeam, runWorldBossOptimizer, parseBundle,
    legendEvalCRN, scoreLegendCRN, optimizeUndergroundTeam, simBlocBossExact, tbIdleGemShards,
    megaRaidBoard, mraidRoamCoversSlot, runEliteLeagueOptimizer, refineLegendTeam, pickLegendTeam, legendCandidates, legendOdds,
    singleOfId, teamIdentityKey, isTeamLegal, canUseForCandyOrBloc,
    teamBossAura, candyRunRewardOf, tbPlanUndergroundBays, scanEliteMines
  };
  try { if (typeof unsafeWindow !== 'undefined') unsafeWindow.__pcopt = window.__pcopt; } catch {}
})();
