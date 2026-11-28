/*!
 * peak-valley-feeds.js — 联网数据源（校时 + 法定节假日日历），浏览器 / Node 共用
 *
 * 抽出这个模块的直接原因：同一套「HTTP 校时 + 节假日报表解析与校验」原本在网页和服务端各写一份，
 * 上一轮修日期格式校验时不得不改两处 —— 重复的代价已经出现过了。
 *
 * 浏览器：<script src="peak-valley-feeds.js"></script>  →  window.PeakValleyFeeds
 * Node：  const Feeds = require('./peak-valley-feeds.js')
 */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (typeof root !== 'undefined' && root) root.PeakValleyFeeds = api;
}(typeof globalThis !== 'undefined' ? globalThis : (typeof self !== 'undefined' ? self : this), function () {
  'use strict';

  var VERSION = '1.1.0';
  var DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
  var MAX_NAME = 40;
  var isBrowser = typeof window !== 'undefined' && typeof window.document !== 'undefined';
  var globalFetch = (typeof fetch === 'function') ? fetch : null;

  // 浏览器不能直接访问 NTP（UDP），因此用 HTTP 服务器时间：
  // 1) 本站响应头的 Date（同源，不依赖第三方）
  // 2) Cloudflare 边缘 trace 里的 ts（CORS 开放）
  // 两者都只到秒级，靠往返时延补偿，足够峰谷钟使用。
  var TIME_SOURCES = [
    {
      label: '本站 Date 头',
      kind: 'date-header',
      browserOnly: true
    },
    {
      label: 'Cloudflare 边缘',
      kind: 'cloudflare-trace',
      url: 'https://www.cloudflare.com/cdn-cgi/trace'
    },
    {
      label: 'Cloudflare 1.1.1.1',
      kind: 'cloudflare-trace',
      url: 'https://1.1.1.1/cdn-cgi/trace'
    }
  ];

  var HOLIDAY_API = 'https://timor.tech/api/holiday/year/';

  function requestInit() {
    // 浏览器里不能自定义 User-Agent（禁用头），Node 里加上以示礼貌
    return isBrowser
      ? { cache: 'no-store', mode: 'cors' }
      : { cache: 'no-store', headers: { 'User-Agent': 'peak-valley-feeds/' + VERSION } };
  }

  // 统一带超时的请求，避免任何一个源卡死整个流程。
  // 注意：不能只依赖 fetch 实现遵守 AbortSignal —— 这里用显式竞速兜底，
  // 即使底层忽略 signal，超时也一定会生效。
  function fetchResponse(url, init, timeoutMs, fetchImpl) {
    var doFetch = fetchImpl || globalFetch;
    if (!doFetch) return Promise.reject(new Error('当前环境没有可用的 fetch'));
    var ms = timeoutMs || 5000;
    var ctrl = (typeof AbortController === 'function') ? new AbortController() : null;
    var options = {};

    if (init) {
      for (var key in init) {
        if (Object.prototype.hasOwnProperty.call(init, key)) options[key] = init[key];
      }
    }
    if (ctrl) options.signal = ctrl.signal;

    var req = doFetch(url, options).then(function (res) {
      if (!res.ok) throw new Error('HTTP ' + res.status);
      return res;
    });
    req.catch(function () { /* 竞速结束后原始 promise 的失败不应成为 unhandled rejection */ });

    var timer = null;
    var timeout = new Promise(function (_, reject) {
      timer = setTimeout(function () {
        if (ctrl) ctrl.abort();
        reject(new Error('请求超时（' + ms + 'ms）'));
      }, ms);
    });
    return Promise.race([req, timeout]).finally(function () { clearTimeout(timer); });
  }

  function fetchJson(url, timeoutMs, fetchImpl) {
    var sep = url.indexOf('?') >= 0 ? '&' : '?';
    return fetchResponse(url + sep + '_=' + Date.now(), requestInit(), timeoutMs, fetchImpl)
      .then(function (res) { return res.json(); });
  }

  function fetchText(url, timeoutMs, fetchImpl) {
    var sep = url.indexOf('?') >= 0 ? '&' : '?';
    return fetchResponse(url + sep + '_=' + Date.now(), requestInit(), timeoutMs, fetchImpl)
      .then(function (res) { return res.text(); });
  }

  function parseCloudflareTrace(text) {
    var match = /(?:^|\n)ts=([0-9]+(?:\.[0-9]+)?)/.exec(String(text || ''));
    if (!match) throw new Error('trace 中没有 ts');
    var seconds = Number(match[1]);
    if (!isFinite(seconds) || seconds <= 0) throw new Error('trace 时间无效');
    return seconds * 1000;
  }

  function fetchDateHeader(timeoutMs, fetchImpl) {
    if (!isBrowser || typeof location === 'undefined') {
      return Promise.reject(new Error('仅浏览器支持同源 Date'));
    }
    var url = location.href.split('#')[0];
    var sep = url.indexOf('?') >= 0 ? '&' : '?';
    return fetchResponse(url + sep + '_ts=' + Date.now(), {
      method: 'HEAD',
      cache: 'no-store'
    }, timeoutMs, fetchImpl).then(function (res) {
      var header = res.headers.get('date');
      var ms = header ? Date.parse(header) : NaN;
      if (!isFinite(ms)) throw new Error('响应没有可解析的 Date 头');
      return ms;
    });
  }

  function fetchSourceTime(src, timeoutMs, fetchImpl) {
    if (src.kind === 'date-header') return fetchDateHeader(timeoutMs, fetchImpl);
    if (src.kind === 'cloudflare-trace') {
      return fetchText(src.url, timeoutMs, fetchImpl).then(parseCloudflareTrace);
    }
    return Promise.reject(new Error('未知授时源'));
  }

  // ---------------------------------------------------------------- 校时

  // 依次尝试各授时源，返回统一结果（调用方只负责记录/赋值，不重复实现逻辑）
  function syncClock(options) {
    options = options || {};
    var order = (options.sources || TIME_SOURCES).filter(function (src) {
      return !src.browserOnly || isBrowser;
    });
    var timeout = options.timeoutMs || 5000;
    var attempts = [];

    function tryAt(i) {
      if (i >= order.length) {
        return Promise.resolve({ synced: false, offsetMs: 0, source: null, rtt: null, attempts: attempts });
      }
      var src = order[i];
      var t0 = Date.now();
      return fetchSourceTime(src, timeout, options.fetchImpl).then(function (server) {
        var t1 = Date.now();
        if (!isFinite(server) || server <= 0) throw new Error('返回内容无法解析');
        var rtt = t1 - t0;
        attempts.push({ label: src.label, ok: true, rtt: rtt });
        // 用往返时延的一半补偿，now = Date.now() + offsetMs
        return { synced: true, offsetMs: server + rtt / 2 - t1, source: src.label, rtt: rtt, attempts: attempts };
      }).catch(function (err) {
        attempts.push({ label: src.label, ok: false, message: String((err && err.message) || err) });
        return tryAt(i + 1);
      });
    }
    return tryAt(0);
  }

  // ---------------------------------------------------------------- 节假日

  // 外部数据一律校验后再入库：日期必须是该年份的 YYYY-MM-DD，异常键直接丢弃，
  // 避免第三方接口用 __proto__ / constructor 之类的键污染日历对象
  function parseHolidayPayload(json, year) {
    var cal = {};
    cal[year] = { holidays: {}, workdays: {} };
    var count = 0, skipped = 0;
    var list = (json && json.holiday) || {};
    for (var k in list) {
      if (!Object.prototype.hasOwnProperty.call(list, k)) continue;
      var v = list[k];
      var date = v && typeof v.date === 'string' ? v.date : '';
      if (date.slice(0, 4) !== String(year) || !DATE_RE.test(date)) { skipped++; continue; }
      var name = (v.name && typeof v.name === 'string' && v.name.trim()) ? v.name.trim().slice(0, MAX_NAME) : '';
      if (v.holiday) cal[year].holidays[date] = name || '节假日';
      else cal[year].workdays[date] = name || '调休上班';
      count++;
    }
    return { cal: cal, count: count, skipped: skipped };
  }

  function mergeCalendar(target, src) {
    var n = 0;
    for (var y in src) {
      if (!Object.prototype.hasOwnProperty.call(src, y)) continue;
      if (!target[y]) target[y] = { holidays: {}, workdays: {} };
      for (var k in src[y].holidays) { target[y].holidays[k] = src[y].holidays[k]; n++; }
      for (var k2 in src[y].workdays) { target[y].workdays[k2] = src[y].workdays[k2]; n++; }
    }
    return n;
  }

  function calendarYears(cal) {
    var out = [];
    for (var y in cal) {
      if (Object.prototype.hasOwnProperty.call(cal, y) && cal[y] && cal[y].holidays && Object.keys(cal[y].holidays).length) out.push(y);
    }
    return out.sort();
  }

  // 返回 { ok: [{year,count,skipped}], empty: [year], failed: [{year,message}], cal }
  // ok 只包含真的拿到数据的年份；请求成功但接口暂无该年数据（如尚未公布）计入 empty
  function syncHolidays(options) {
    options = options || {};
    if (!options.years) return Promise.reject(new Error('syncHolidays 需要 years'));
    var timeout = options.timeoutMs || 6000;
    var results = options.years.map(function (year) {
      return fetchJson(HOLIDAY_API + year + '/', timeout, options.fetchImpl).then(function (json) {
        var parsed = parseHolidayPayload(json, year);
        return { year: year, ok: true, count: parsed.count, skipped: parsed.skipped, cal: parsed.cal };
      }).catch(function (err) {
        return { year: year, ok: false, message: String((err && err.message) || err) };
      });
    });
    return Promise.all(results).then(function (list) {
      var ok = [], empty = [], failed = [], cal = {};
      for (var i = 0; i < list.length; i++) {
        var r = list[i];
        if (!r.ok) failed.push({ year: r.year, message: r.message });
        else if (r.count > 0) { ok.push({ year: r.year, count: r.count, skipped: r.skipped }); mergeCalendar(cal, r.cal); }
        else empty.push(r.year);
      }
      return { ok: ok, empty: empty, failed: failed, cal: cal };
    });
  }

  // 以北京时间取「当前年 ±1」
  function yearsAround(nowMs, cstOffsetMin) {
    var d = new Date(nowMs + (cstOffsetMin || 480) * 60000);
    var y = d.getUTCFullYear();
    return [y - 1, y, y + 1];
  }

  return {
    VERSION: VERSION,
    syncClock: syncClock,
    parseHolidayPayload: parseHolidayPayload,
    mergeCalendar: mergeCalendar,
    calendarYears: calendarYears,
    syncHolidays: syncHolidays,
    yearsAround: yearsAround
  };
}));
