(function () {
    'use strict';

    var form = document.getElementById('bin-form');
    var input = document.getElementById('bin-input');
    var button = document.getElementById('search-button');
    var statusEl = document.getElementById('status');
    var resultEl = document.getElementById('result');
    var emptyEl = document.getElementById('empty');
    var emptyText = document.getElementById('empty-text');
    var rangeCheckEl = document.getElementById('range-check');

    var indexPromise = null;
    var rangesPromise = null;
    var fileCache = new Map();
    var requestSeq = 0;

    var SCHEMES = {
        visa: { zh: 'Visa', en: 'Visa', tag: 'VISA' },
        mastercard: { zh: '万事达卡', en: 'Mastercard', tag: 'MASTERCARD' },
        unionpay: { zh: '银联', en: 'UnionPay', tag: 'UNIONPAY' },
        amex: { zh: '美国运通', en: 'American Express', tag: 'AMEX' },
        jcb: { zh: 'JCB', en: 'JCB', tag: 'JCB' },
        diners: { zh: '大来卡', en: 'Diners Club', tag: 'DINERS CLUB' },
        discover: { zh: '发现卡', en: 'Discover', tag: 'DISCOVER' },
        maestro: { zh: '万事达 Maestro', en: 'Maestro', tag: 'MAESTRO' },
        rupay: { zh: 'RuPay', en: 'RuPay', tag: 'RUPAY' }
    };

    var TYPES = {
        'DEBIT': ['借记卡', 'Debit'],
        'CREDIT': ['信用卡', 'Credit'],
        'CHARGE CARD': ['签账卡', 'Charge card'],
        'PREPAID': ['预付卡', 'Prepaid']
    };

    var LEVELS = [
        ['INFINITE', '无限卡', 'Infinite'],
        ['WORLD ELITE', '世界精英卡', 'World Elite'],
        ['WORLD BLACK', '世界黑卡', 'World Black'],
        ['WORLD', '世界卡', 'World'],
        ['SIGNATURE', 'Signature 卡', 'Signature'],
        ['PLATINUM', '白金卡', 'Platinum'],
        ['TITANIUM', '钛金卡', 'Titanium'],
        ['BLACK', '黑卡', 'Black'],
        ['GOLD', '金卡', 'Gold'],
        ['CLASSIC', '普卡', 'Classic'],
        ['STANDARD', '标准卡', 'Standard'],
        ['PREMIUM', '高端卡', 'Premium'],
        ['ENHANCED', '增强卡', 'Enhanced'],
        ['TRADITIONAL', '传统卡', 'Traditional'],
        ['ELECTRON', 'Electron 卡', 'Electron'],
        ['RUPAY SELECT', 'RuPay Select', 'RuPay Select'],
        ['BUSINESS', '商务卡', 'Business'],
        ['CORPORATE', '公司卡', 'Corporate'],
        ['COMMERCIAL', '商务卡', 'Commercial'],
        ['PURCHASING', '采购卡', 'Purchasing'],
        ['FLEET', '车队卡', 'Fleet'],
        ['PREPAID', '预付卡', 'Prepaid'],
        ['GIFT', '礼品卡', 'Gift'],
        ['ATM CARD', 'ATM 卡', 'ATM'],
        ['V PAY', 'V PAY', 'V PAY'],
        ['VPAY', 'V PAY', 'V PAY'],
        ['DANKORT', 'Dankort', 'Dankort']
    ];

    var COMMERCIAL_RE = /(BUSINESS|CORPORATE|COMMERCIAL|B2B|PURCHASING|FLEET|GOVERNMENT|WORKPLACE|SMALL BUSINESS|EXECUTIVE|PROFESSIONAL|T&E)/;
    var PREPAID_RE = /(PREPAID|GIFT|PAYROLL|MEAL|BENEFIT|INCENTIVE|TRAVEL MONEY|HSA|FSA)/;
    var NO_LEVEL_RE = /^(PERSONAL|PERSONAL CORE|BUSINESS|BUSINESS CARD|CORPORATE|COMMERCIAL|B2B|GOVERNMENT|GOVERNMENT COMMERCIAL|PREPAID|DEBIT|CREDIT|PRIVATE LABEL|MIXED PRODUCT|MIXED BIN|OTHER)$/;

    var regionNames = null;
    try {
        regionNames = new Intl.DisplayNames(['zh-CN'], { type: 'region' });
    } catch (e) {
        regionNames = null;
    }

    var regionOverrides = {
        TW: '中国台湾',
        HK: '中国香港',
        MO: '中国澳门'
    };

    function setStatus(message, isError) {
        statusEl.textContent = message || '';
        statusEl.classList.toggle('is-error', !!isError);
    }

    function setBusy(busy) {
        button.disabled = busy;
        button.textContent = busy ? '查询中' : '查询';
    }

    function normalize(raw) {
        return String(raw || '').replace(/\D/g, '');
    }

    function titleCase(raw) {
        return String(raw || '')
            .toLowerCase()
            .replace(/\b[a-z]/g, function (ch) { return ch.toUpperCase(); });
    }

    function missing(sub) {
        return { main: '未收录', sub: sub || 'Not recorded', missing: true };
    }

    function fetchJson(url) {
        if (fileCache.has(url)) return fileCache.get(url);

        var promise = fetch(url).then(function (response) {
            if (!response.ok) throw new Error('HTTP ' + response.status + ' · ' + url);
            return response.json();
        });

        fileCache.set(url, promise);
        promise.catch(function () { fileCache.delete(url); });
        return promise;
    }

    function getIndex() {
        if (!indexPromise) {
            indexPromise = fetchJson('./data/index.json').catch(function (error) {
                indexPromise = null;
                throw error;
            });
        }
        return indexPromise;
    }

    function getOfficialRanges() {
        if (!rangesPromise) {
            rangesPromise = fetchJson('./data/official-ranges.json').catch(function (error) {
                rangesPromise = null;
                throw error;
            });
        }
        return rangesPromise;
    }

    function checkOfficialRange(scheme, bin) {
        return getOfficialRanges().then(function (data) {
            var net = data && data.networks && data.networks[scheme];
            if (!net || !net.blocks || !net.blocks.length) {
                return { status: 'unconfigured' };
            }

            var prefix = Number(String(bin).slice(0, 6));
            for (var i = 0; i < net.blocks.length; i += 1) {
                var block = net.blocks[i];
                if (prefix >= Number(block[0]) && prefix <= Number(block[1])) {
                    return {
                        status: 'match',
                        net: net,
                        label: (data.blockLabels && data.blockLabels[block.join('-')]) || net.display
                    };
                }
            }

            return { status: 'mismatch', net: net };
        });
    }

    function updateRangeCheck(found, seq) {
        var org = schemeInfo(found.scheme);
        rangeCheckEl.hidden = false;
        rangeCheckEl.className = 'range-check';
        rangeCheckEl.textContent = '号段校验 · 读取中…';

        checkOfficialRange(found.scheme, found.bin).then(function (result) {
            if (seq !== requestSeq) return;

            if (result.status === 'match') {
                rangeCheckEl.className = 'range-check';
                rangeCheckEl.textContent =
                    '号段校验 · 命中 ' + org.zh + ' 官方公布号段（' + result.label + '）';
                return;
            }

            if (result.status === 'mismatch') {
                rangeCheckEl.className = 'range-check is-warn';
                rangeCheckEl.textContent =
                    '号段校验 · ' + found.bin + ' 不在 ' + org.zh +
                    ' 官方公布号段内；可能是双标/共品牌卡，或公开数据有偏差。';
                return;
            }

            rangeCheckEl.className = 'range-check is-muted';
            rangeCheckEl.textContent = '号段校验 · 暂未收录 ' + org.zh + ' 的官方号段。';
        }).catch(function () {
            if (seq !== requestSeq) return;
            rangeCheckEl.className = 'range-check is-muted';
            rangeCheckEl.textContent = '号段校验 · 暂时无法读取官方号段表。';
        });
    }

    function regionInfo(code, country) {
        var c = String(code || '').toUpperCase();
        var raw = String(country || '').toUpperCase();

        if (regionOverrides[c]) {
            return { main: regionOverrides[c] + ' · ' + c, sub: raw || '' };
        }

        if (raw === 'TAIWAN') return { main: '中国台湾 · TW', sub: raw };
        if (raw === 'HONG KONG') return { main: '中国香港 · HK', sub: raw };
        if (raw === 'MACAU' || raw === 'MACAO') return { main: '中国澳门 · MO', sub: raw };

        if (c && regionNames) {
            try {
                var label = regionNames.of(c);
                if (label && label !== c) {
                    return { main: label + ' · ' + c, sub: raw || '' };
                }
            } catch (e) {
                /* 一些非标准地区码会直接抛错，退回原始值 */
            }
        }

        if (raw) {
            return { main: titleCase(raw) + (c ? ' · ' + c : ''), sub: '' };
        }

        return missing();
    }

    function typeInfo(raw) {
        var key = String(raw || '').toUpperCase();
        if (!key) return missing();

        var item = TYPES[key];
        if (item) return { main: item[0], sub: item[1] };

        return { main: titleCase(raw), sub: String(raw).toUpperCase() };
    }

    function categoryInfo(raw) {
        var key = String(raw || '').toUpperCase();
        if (!key) return missing();

        if (COMMERCIAL_RE.test(key)) return { main: '商务/公司卡', sub: 'Commercial' };
        if (PREPAID_RE.test(key)) return { main: '预付卡', sub: 'Prepaid' };
        return { main: '个人卡', sub: 'Personal' };
    }

    function levelInfo(raw) {
        var key = String(raw || '').toUpperCase();
        if (!key) return missing();

        for (var i = 0; i < LEVELS.length; i += 1) {
            if (key.indexOf(LEVELS[i][0]) !== -1) {
                return { main: LEVELS[i][1], sub: LEVELS[i][2] };
            }
        }

        if (NO_LEVEL_RE.test(key)) return missing();

        return { main: '未标注', sub: '原始分类 ' + key };
    }

    function setFact(id, data) {
        var dd = document.getElementById(id);
        dd.textContent = '';

        var main = document.createElement('span');
        main.textContent = data.main || '未收录';
        if (data.missing) main.className = 'missing';
        dd.appendChild(main);

        if (data.sub) {
            var sub = document.createElement('span');
            sub.className = 'sub';
            sub.textContent = data.sub;
            dd.appendChild(sub);
        }
    }

    function schemeInfo(key) {
        if (SCHEMES[key]) return SCHEMES[key];
        return { zh: titleCase(key), en: String(key).toUpperCase(), tag: String(key).toUpperCase() };
    }

    async function lookup(digits) {
        var target = digits.slice(0, 8);
        var prefix = target.slice(0, 2);
        var index = await getIndex();
        var candidates = (index.prefixes && index.prefixes[prefix]) || [];

        if (!candidates.length) {
            return { notFound: true, target: target };
        }

        var matches = await Promise.all(candidates.map(async function (scheme) {
            try {
                var data = await fetchJson('./data/' + scheme + '/' + prefix + '.json');
                var eight = target.length === 8 ? data[target] : null;
                if (eight) return { scheme: scheme, bin: target, rec: eight };

                var six = target.slice(0, 6);
                if (data[six]) return { scheme: scheme, bin: six, rec: data[six] };
            } catch (e) {
                /* 某个卡组织的号段文件缺失时，继续尝试其它候选 */
            }
            return null;
        }));

        for (var i = 0; i < matches.length; i += 1) {
            if (matches[i]) return matches[i];
        }

        return { notFound: true, target: target };
    }

    function renderResult(found) {
        var org = schemeInfo(found.scheme);
        var rec = found.rec;

        rangeCheckEl.hidden = true;
        rangeCheckEl.className = 'range-check';
        rangeCheckEl.textContent = '';
        var type = typeInfo(rec[0]);
        var category = categoryInfo(rec[1]);
        var level = levelInfo(rec[1]);
        var area = regionInfo(rec[3], rec[4]);
        var bank = rec[2]
            ? { main: rec[2], sub: '' }
            : missing();

        document.getElementById('matched-bin').textContent =
            'BIN ' + found.bin + ' · 匹配前 ' + found.bin.length + ' 位';
        document.getElementById('result-title').textContent = org.zh;
        document.getElementById('org-en').textContent = org.en;
        document.getElementById('scheme-tag').textContent = org.tag;

        setFact('fact-org', {
            main: org.zh,
            sub: org.en !== org.zh ? org.en + (org.tag !== org.en.toUpperCase() ? ' · ' + org.tag : '') : ''
        });
        setFact('fact-bank', bank);
        setFact('fact-area', area);
        setFact('fact-type', type);
        setFact('fact-category', category);
        setFact('fact-level', level);

        resultEl.hidden = false;
        emptyEl.hidden = true;
    }

    function showEmpty(target) {
        resultEl.hidden = true;
        emptyEl.hidden = false;
        emptyText.textContent =
            '没有找到以 ' + target.slice(0, 6) + ' 开头的记录。可能是新号段、8 位 BIN 未收录，' +
            '或不在当前数据集的覆盖范围内；也可以只输入前 6 位再试一次。';
    }

    function updateUrl(bin) {
        try {
            var url = new URL(window.location.href);
            url.searchParams.set('bin', bin);
            history.replaceState(null, '', url.pathname + url.search);
        } catch (e) {
            /* 老浏览器或本地预览环境不支持时忽略 */
        }
    }

    function revealResult() {
        var reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        var top = resultEl.getBoundingClientRect().top;

        if (top > window.innerHeight * 0.55) {
            resultEl.scrollIntoView({
                behavior: reduceMotion ? 'auto' : 'smooth',
                block: 'start'
            });
        }
    }

    async function runQuery(raw) {
        var digits = normalize(raw);
        var seq = ++requestSeq;

        resultEl.hidden = true;
        emptyEl.hidden = true;

        if (digits.length < 6) {
            setBusy(false);
            setStatus('请输入至少 6 位数字。BIN 码通常是卡号的前 6–8 位。', true);
            input.setAttribute('aria-invalid', 'true');
            input.focus();
            return;
        }

        input.removeAttribute('aria-invalid');
        setStatus('正在查询…', false);
        setBusy(true);

        try {
            var found = await lookup(digits);
            if (seq !== requestSeq) return;

            if (found.notFound) {
                showEmpty(found.target);
                setStatus('', false);
            } else {
                renderResult(found);
                updateRangeCheck(found, seq);
                setStatus('', false);
                updateUrl(found.bin);
                setTimeout(function () {
                    if (seq === requestSeq) revealResult();
                }, 40);
            }
        } catch (error) {
            if (seq !== requestSeq) return;
            setStatus(
                window.location.protocol === 'file:'
                    ? '本地直接打开时浏览器会拦截数据读取，请通过 HTTP 访问本页。'
                    : '查询失败，请确认 data 目录完整后重试。',
                true
            );
        } finally {
            if (seq === requestSeq) setBusy(false);
        }
    }

    form.addEventListener('submit', function (event) {
        event.preventDefault();
        runQuery(input.value);
    });

    input.addEventListener('input', function () {
        input.removeAttribute('aria-invalid');
        if (statusEl.classList.contains('is-error')) setStatus('', false);
    });

    getIndex().then(function (index) {
        var counts = index.counts || {};
        var total = Object.keys(counts).reduce(function (sum, key) {
            return sum + (Number(counts[key]) || 0);
        }, 0);

        document.getElementById('data-count').textContent = total.toLocaleString('zh-CN');
        document.getElementById('scheme-count').textContent = Object.keys(counts).length;
    }).catch(function () {
        document.getElementById('data-count').textContent = '—';
        document.getElementById('scheme-count').textContent = '—';
    });

    var initial = new URLSearchParams(window.location.search).get('bin');
    if (initial) {
        input.value = initial;
        runQuery(initial);
    }
})();
