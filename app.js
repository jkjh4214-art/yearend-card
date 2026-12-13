/* ==========================================================================
   카드플랜 — 화면 동작 (app.js)
   계산은 engine.js(YearendCard)가 전담하고, 여기서는 입력·표시·공유만 다룬다.
   ========================================================================== */
(function () {
  'use strict';

  var E = window.YearendCard;
  var MAN = 10000;

  function $(id) { return document.getElementById(id); }
  function has(id) { return !!document.getElementById(id); }

  var state = { child: 0 };

  /* ── 입력 읽기 ───────────────────────────────────────── */
  function readNum(id) {
    var el = $(id);
    if (!el) return 0;
    var v = Number(String(el.value).replace(/,/g, ''));
    if (!isFinite(v) || v < 0) return 0;
    return v;
  }

  function readMan(id) {
    return Math.round(readNum(id) * MAN);
  }

  function currentInput() {
    return {
      gross: readMan('gross'),
      children: state.child,
      credit: readMan('credit'),
      debit: readMan('debit'),
      market: readMan('market'),
      transit: readMan('transit'),
      culture: readMan('culture'),
      cultureMeans: $('culture-means') ? $('culture-means').value : 'credit'
    };
  }

  function currentPlan() {
    return {
      spend: readMan('spend'),
      market: readMan('plan-market'),
      transit: readMan('plan-transit')
    };
  }

  function resolveRate(gross) {
    var sel = $('rate').value;
    if (!sel || sel === 'auto') return E.estimateRate(gross, state.child).rate;
    var r = Number(sel);
    return isFinite(r) ? r : 0.15;
  }

  /* ── 공통 표시 도우미 ────────────────────────────────── */
  function setText(id, text) {
    var el = $(id);
    if (el) el.textContent = text;
  }

  function pct(x) {
    if (!isFinite(x)) return 0;
    return Math.max(0, Math.min(100, x * 100));
  }

  /* ── 12월 지출이 공제로 돌아오는 한계 ────────────────── */
  function usefulSpend(input, plan) {
    var unit = 10 * MAN;                       // 10만원 단위
    var cap = Math.min(plan.spend, 5000 * MAN);
    var prev = 0;
    var last = 0;
    for (var s = unit; s <= cap; s += unit) {
      var p = E.planDecember(input, {
        spend: s,
        market: Math.min(plan.market, s),
        transit: Math.min(plan.transit, Math.max(0, s - plan.market))
      });
      if (p.deltaDeduction > prev) { prev = p.deltaDeduction; last = s; }
    }
    return { amount: last, gain: prev };
  }

  /* ── 렌더 ────────────────────────────────────────────── */
  function render() {
    var input = currentInput();
    var planIn = currentPlan();
    var base = E.calc(input);

    // 문화체육 결제수단 칸 — 총급여 7,000만원 초과일 때만 의미가 있다
    var meansField = $('culture-means-field');
    if (meansField) meansField.hidden = !(input.gross > 70000000);

    if (!base.ok) {
      setText('result-sub', '총급여를 입력하면 계산이 시작됩니다.');
      var flag0 = $('status-flag');
      flag0.hidden = false;
      flag0.className = 'flag flag-warn';
      flag0.innerHTML = '<span>총급여를 1만원 이상 입력해 주세요. 총급여는 과세 대상 급여 총액입니다.</span>';
      ['kpi-threshold', 'kpi-deduction', 'kpi-saving', 'kpi-extra'].forEach(function (id) { setText(id, '-'); });
      setText('kpi-threshold-sub', '-');
      setText('kpi-deduction-sub', '-');
      setText('kpi-saving-sub', '-');
      setText('kpi-extra-sub', '전액 신용카드 대비');
      return;
    }

    var plan = E.planDecember(input, planIn);
    var rate = resolveRate(base.gross);
    var baseSaving = E.saving(base.deduction, rate);
    var optSaving = E.saving(plan.optimized.deduction, rate);
    var allSaving = E.saving(plan.allCredit.deduction, rate);
    var deltaExtra = optSaving.total - allSaving.total;
    var saturated = E.isSaturated(base);
    var saturatedAfter = E.isSaturated(plan.optimized);

    setText('result-sub', '총급여 ' + E.fmtMan(base.gross) + ' · 자녀 ' +
      (base.children >= 2 ? '2명 이상' : base.children + '명') +
      ' · 기본한도 ' + E.fmtMan(base.baseLimit) + ' · 추가한도 ' + E.fmtMan(base.extraCap));

    /* 상태 배너 */
    var flag = $('status-flag');
    var msg;
    if (!base.thresholdMet) {
      if (plan.spend === 0) {
        flag.className = 'flag flag-danger';
        msg = '<span><b>아직 25% 문턱 아래입니다.</b> 문턱 ' + E.fmtMan(base.threshold) + '까지 ' + E.fmtMan(base.gap) +
          '이 모자랍니다. 12월에 쓸 돈을 입력하면 문턱을 넘을 수 있는지, 얼마를 신용카드로 채워야 하는지 계산합니다.</span>';
      } else if (plan.optimized.gap > 0) {
        flag.className = 'flag flag-danger';
        msg = '<span><b>아직 25% 문턱 아래입니다.</b> 문턱 ' + E.fmtMan(base.threshold) +
          '까지 ' + E.fmtMan(base.gap) + '이 모자랍니다. 12월 지출 ' + E.fmtMan(plan.spend) +
          '을 다 써도 ' + E.fmtMan(plan.optimized.gap) + '이 남으면 <b>올해 카드 소득공제는 0원</b>입니다. ' +
          '이때는 적립·할인·캐시백이 큰 카드로 결제하는 편이 낫습니다.</span>';
      } else {
        flag.className = 'flag flag-ok';
        msg = '<span><b>12월 지출로 문턱을 넘습니다.</b> 문턱까지 ' + E.fmtMan(base.gap) +
          '이 남았는데 12월에 ' + E.fmtMan(plan.spend) + '을 쓰니, 앞의 ' +
          E.fmtMan(Math.min(plan.spend, base.gap)) + '은 신용카드로 채우는 게 유리합니다.</span>';
      }
    } else if (saturated) {
      flag.className = 'flag flag-warn';
      msg = '<span><b>이미 소득공제 한도를 모두 채웠습니다.</b> 기본한도 ' + E.fmtMan(base.baseLimit) +
        ' + 추가한도 ' + E.fmtMan(base.extraApplied) + ' = ' + E.fmtMan(base.deduction) +
        '으로, 12월에 더 써도 <b>추가 절세는 0원</b>입니다. 12월은 적립·할인 카드가 이득입니다.</span>';
    } else if (base.remainingBase <= 0 && base.remainingExtra <= 0) {
      flag.className = 'flag flag-warn';
      msg = '<span><b>기본한도는 이미 찼습니다.</b> 지금 사용액 기준으로는 추가한도 여유도 없어, 12월에 체크·현금으로 써도 공제가 늘지 않습니다. ' +
        '전통시장·대중교통에서 쓸 돈이 있다면 추가한도(최대 ' + E.fmtMan(base.extraCap) + ')가 열립니다.</span>';
    } else {
      flag.className = 'flag flag-ok';
      msg = '<span><b>25% 문턱을 넘었습니다.</b> 문턱 ' + E.fmtMan(base.threshold) + '을 ' +
        E.fmtMan(base.over) + ' 초과했습니다. 남은 한도(기본 ' + E.fmtMan(base.remainingBase) +
        ' + 추가 ' + E.fmtMan(base.remainingExtra) + ')까지는 <b>체크카드·현금영수증 30%</b>가 신용카드 15%보다 유리합니다.</span>';
    }
    flag.hidden = false;
    flag.innerHTML = msg;

    /* KPI */
    if (base.thresholdMet) {
      setText('kpi-threshold', '+' + E.fmtMan(base.over));
      setText('kpi-threshold-sub', '문턱 ' + E.fmtMan(base.threshold) + ' 넘김');
    } else {
      setText('kpi-threshold', E.fmtMan(base.gap) + ' 남음');
      setText('kpi-threshold-sub', '문턱 ' + E.fmtMan(base.threshold) + ' · 사용 ' + E.fmtMan(base.total));
    }
    setText('kpi-deduction', E.fmtMan(base.deduction));
    setText('kpi-deduction-sub',
      base.extraApplied > 0
        ? '기본 ' + E.fmtMan(base.baseApplied) + ' + 추가 ' + E.fmtMan(base.extraApplied)
        : (base.rawDeduction > base.baseLimit ? '기본한도에서 멈춤' : '한도 여유 ' + E.fmtMan(base.remainingBase)));
    setText('kpi-saving', E.fmtMan(baseSaving.total));
    setText('kpi-saving-sub', '한계세율 ' + E.fmtPct(rate * 1.1) + ' (지방세 포함)');

    var planGainSaving = optSaving.total - baseSaving.total;
    if (plan.spend === 0) {
      setText('kpi-extra', '-');
      setText('kpi-extra-sub', '12월 지출을 입력하세요');
    } else if (planGainSaving > 0) {
      setText('kpi-extra', '+' + E.fmtMan(planGainSaving));
      if (deltaExtra > 0) {
        setText('kpi-extra-sub', '전액 신용카드보다 ' + E.fmtMan(deltaExtra) + ' 더');
      } else {
        setText('kpi-extra-sub', '12월 ' + E.fmtMan(plan.spend) + ' 배분 · 전액 신용과 동일');
      }
    } else {
      setText('kpi-extra', '0원');
      if (!base.thresholdMet && !plan.metAfter) {
        setText('kpi-extra-sub', '문턱 미달 — 공제 0원');
      } else if (saturated || saturatedAfter || base.remainingBase <= 0) {
        setText('kpi-extra-sub', '한도 포화 — 세금 효과 없음');
      } else {
        setText('kpi-extra-sub', '한도 여유를 넘는 지출');
      }
    }

    /* 게이지 */
    var afterTotal = plan.optimized.total;
    var maxV = Math.max(base.threshold * 1.55, afterTotal * 1.05, base.threshold + 1);
    setText('gauge-val', E.fmtMan(base.total) + ' / ' + E.fmtMan(base.threshold) +
      ' (' + Math.round((base.total / base.threshold) * 100) + '%)');
    $('gauge-now').style.width = pct(base.total / maxV) + '%';
    var afterEl = $('gauge-after');
    var from = pct(base.total / maxV);
    var to = pct(afterTotal / maxV);
    afterEl.style.left = from + '%';
    afterEl.style.width = Math.max(0, to - from) + '%';
    $('gauge-mark').style.left = pct(base.threshold / maxV) + '%';
    setText('gauge-foot-left', '지금까지 ' + E.fmtMan(base.total));
    setText('gauge-foot-right', '12월까지 ' + E.fmtMan(afterTotal) + ' · 문턱 ' + E.fmtMan(base.threshold));

    /* 전략 */
    var a = plan.allocation;
    setText('alloc-credit-val', E.fmtMan(a.credit));
    setText('alloc-debit-val', E.fmtMan(a.debit));
    setText('alloc-market-val', E.fmtMan(a.market));
    setText('alloc-transit-val', E.fmtMan(a.transit));
    ['credit', 'debit', 'market', 'transit'].forEach(function (k) {
      var el = $('alloc-' + k);
      if (el) el.classList.toggle('zero', !a[k]);
    });

    var lead;
    if (plan.spend === 0) {
      lead = '12월에 쓸 돈을 입력하면, 그 돈을 어디로 보내야 공제가 가장 커지는지 계산합니다.';
    } else if (!plan.metAfter && plan.optimized.gap > 0) {
      lead = '12월 ' + E.fmtMan(plan.spend) + '으로는 문턱을 넘지 못합니다. 이번 달 카드 사용은 세금과 무관하니 적립·할인 카드로 결제하세요.';
    } else if (saturated) {
      lead = '이미 한도를 다 채워서 12월 ' + E.fmtMan(plan.spend) + '은 공제에 영향이 없습니다. 세금보다 카드 혜택을 보세요.';
    } else if (plan.deltaDeduction > 0) {
      var parts = [];
      if (a.credit > 0) parts.push('신용카드 ' + E.fmtMan(a.credit));
      if (a.debit > 0) parts.push('체크·현금 ' + E.fmtMan(a.debit));
      if (a.market > 0) parts.push('전통시장 ' + E.fmtMan(a.market));
      if (a.transit > 0) parts.push('대중교통 ' + E.fmtMan(a.transit));
      lead = '12월 ' + E.fmtMan(plan.spend) + '을 ' + parts.join(' + ') + '으로 나누면 공제가 ' +
        E.fmtMan(plan.deltaDeduction) + ' 늘어납니다.' +
        (plan.deltaVsAllCredit > 0 ? ' 전액 신용카드로 쓸 때보다 ' + E.fmtMan(plan.deltaVsAllCredit) + ' 더 받습니다.' : '');
    } else if (base.remainingBase <= 0 && base.remainingExtra <= 0) {
      lead = '12월 ' + E.fmtMan(plan.spend) + '을 체크·현금으로 써도 공제는 늘지 않습니다. 기본한도가 이미 찼고 추가한도 여유도 없기 때문입니다. 전통시장·대중교통에서 쓸 돈이 있다면 그때 추가한도가 열립니다.';
    } else {
      lead = '12월 ' + E.fmtMan(plan.spend) + '을 써도 소득공제는 늘지 않습니다. 한도가 이미 찼기 때문입니다.';
    }
    setText('strategy-lead', lead);

    var notes = [];
    if (plan.optimized.gap > 0) {
      notes.push('문턱을 넘지 못하면 결제수단을 바꿔도 공제는 0원입니다. 문턱 ' + E.fmtMan(plan.optimized.gap) + '이 남아 있습니다.');
    }
    if (plan.thresholdMetBefore && a.credit === 0 && plan.spend > 0 && plan.deltaDeduction > 0) {
      notes.push('이미 체크·현금 사용으로 <b>25% 문턱을 넘었습니다.</b> 12월 ' + E.fmtMan(plan.spend) + '은 전부 체크카드·현금영수증으로 쓰세요. 신용카드는 15%만 공제되지만 체크·현금은 30%입니다.');
    } else if (a.credit > 0 && plan.deltaDeduction > 0) {
      notes.push('12월 지출 중 <b>' + E.fmtMan(a.credit) + '은 신용카드</b>로 채우세요. 문턱(25%)은 공제율이 낮은 신용카드 사용분부터 차감되기 때문입니다.');
    }
    if (a.debit > 0 && plan.deltaDeduction > 0) {
      notes.push('문턱을 넘긴 <b>' + E.fmtMan(a.debit) + '은 체크카드·현금영수증</b>이 좋습니다. 신용카드 15%의 두 배인 30%가 공제됩니다.');
    }
    if ((a.market + a.transit) > 0) {
      notes.push('전통시장·대중교통 <b>' + E.fmtMan(a.market + a.transit) + '은 40%</b>로 가장 유리합니다. 다만 그런 곳에서 쓸 돈이 실제로 있을 때만 가능합니다.');
    } else if (plan.spend > 0 && plan.optimized.gap <= 0) {
      notes.push('전통시장·대중교통에서 쓸 돈이 있다면 그쪽이 40%로 가장 유리합니다. 위 입력칸에 넣으면 배분을 다시 계산합니다.');
    }
    if (!saturated && plan.spend > 0) {
      var u = usefulSpend(input, planIn);
      if (u.amount > 0 && u.amount < plan.spend) {
        notes.push('한도 때문에 <b>' + E.fmtMan(u.amount) + '까지만</b> 공제가 늘고, 그 뒤 ' + E.fmtMan(plan.spend - u.amount) + '은 공제에 반영되지 않습니다.');
      }
      if (base.excess <= 0) {
        notes.push('한도: 기본한도 여유 ' + E.fmtMan(base.remainingBase) + '. 기본한도(' + E.fmtMan(base.baseLimit) + ')를 넘는 사용분이 생기면 전통시장·대중교통으로 추가한도(최대 ' + E.fmtMan(base.extraCap) + ')가 열립니다.');
      } else {
        notes.push('한도 여유: 기본한도 ' + E.fmtMan(base.remainingBase) + ' + 추가한도 ' + E.fmtMan(base.remainingExtra) + ' (현재 기준)');
      }
    }
    if (saturated || saturatedAfter) {
      notes.push('한도가 찼으므로 12월에는 <b>적립·할인·캐시백</b>이 큰 카드나 페이가 실질적으로 더 이득입니다.');
    }
    $('strategy-notes').innerHTML = notes.map(function (n) { return '<li>' + n + '</li>'; }).join('');

    /* 비교 표 */
    setText('cmp-now-ded', E.fmtMan(base.deduction));
    setText('cmp-now-save', E.fmtMan(baseSaving.total));
    setText('cmp-all-ded', E.fmtMan(plan.allCredit.deduction));
    setText('cmp-all-save', E.fmtMan(allSaving.total));
    setText('cmp-all-diff', diffText(plan.allCredit.deduction - base.deduction));
    setText('cmp-opt-ded', E.fmtMan(plan.optimized.deduction));
    setText('cmp-opt-save', E.fmtMan(optSaving.total));
    setText('cmp-opt-diff', diffText(plan.optimized.deduction - base.deduction));

    var cmpNote = '12월 ' + E.fmtMan(plan.spend) + '을 쓴 뒤 기준입니다. 차이는 "지금까지 사용액 그대로" 대비 소득공제 증가분입니다.';
    if (plan.deltaVsAllCredit > 0) {
      cmpNote += ' 최적 배분은 전액 신용카드보다 절세액이 ' + E.fmtMan(E.saving(plan.deltaVsAllCredit, rate).total) + ' 많습니다.';
    }
    setText('compare-note', cmpNote);

    /* 한도 */
    $('bar-base').style.width = pct(base.baseApplied / base.baseLimit) + '%';
    $('bar-extra').style.width = pct(base.extraApplied / base.extraCap) + '%';
    setText('val-base', E.fmtMan(base.baseApplied) + ' / ' + E.fmtMan(base.baseLimit) +
      (base.remainingBase > 0 ? ' (여유 ' + E.fmtMan(base.remainingBase) + ')' : ' (포화)'));
    var extraTail;
    if (base.extraApplied >= base.extraCap) extraTail = ' (포화)';
    else if (base.excess <= 0) extraTail = ' (기본한도 넘으면 최대 ' + E.fmtMan(base.extraCap) + ')';
    else if (base.remainingExtra > 0) extraTail = ' (여유 ' + E.fmtMan(base.remainingExtra) + ')';
    else extraTail = ' (여유 없음)';
    setText('val-extra', E.fmtMan(base.extraApplied) + ' / ' + E.fmtMan(base.extraCap) + extraTail);

    /* 결제수단별 내역 */
    renderBreakdown(base);

    /* 요약문 갱신용 보관 */
    lastResult = {
      base: base, plan: plan, rate: rate, baseSaving: baseSaving,
      optSaving: optSaving, allSaving: allSaving
    };
  }

  function diffText(delta) {
    if (delta > 0) return '+' + E.fmtMan(delta);
    if (delta < 0) return '−' + E.fmtMan(-delta);
    return '0원';
  }

  var lastResult = null;

  function renderBreakdown(res) {
    var rows = [];
    var b = res.buckets;

    // 체크·현금과 문화체육은 같은 30% 구간이라, 문턱 차감은 체크·현금부터 채운 것으로 본다
    var culture = res.cultureEligible ? b.culture : 0;
    var absorbedDebitAll = res.absorbed.debit;
    var absorbedDebit = Math.min(b.debit, absorbedDebitAll);
    var absorbedCulture = Math.max(0, absorbedDebitAll - absorbedDebit);
    var debitAbove = Math.max(0, b.debit - absorbedDebit);
    var cultureAbove = Math.max(0, culture - absorbedCulture);

    function row(name, amount, absorbed, above, rate) {
      if (amount <= 0) return;
      rows.push('<tr>' +
        '<td>' + name + '</td>' +
        '<td>' + E.fmtMan(amount) + '</td>' +
        '<td>' + E.fmtMan(Math.round(absorbed)) + '</td>' +
        '<td>' + E.fmtMan(above) + '</td>' +
        '<td>' + E.fmtPct(rate, 0) + '</td>' +
        '<td>' + E.fmtMan(above * rate) + '</td>' +
        '</tr>');
    }
    var foldedNote = res.cultureFolded > 0 ? ' <span class="dim">(문화체육 ' + E.fmtMan(res.cultureFolded) + ' 포함)</span>' : '';
    row('신용카드' + (res.cultureFolded > 0 && res.cultureMeansUsed === 'credit' ? foldedNote : ''),
      b.credit, res.absorbed.credit, res.above.credit, E.RULES.rates.credit);
    row('체크·현금영수증' + (res.cultureFolded > 0 && res.cultureMeansUsed === 'debit' ? foldedNote : ''),
      b.debit, absorbedDebit, debitAbove, E.RULES.rates.debit);
    if (culture > 0) {
      row('문화체육 (도서·공연·영화·수영장·헬스장)', culture, absorbedCulture, cultureAbove, E.RULES.rates.culture);
    }
    var restSum = b.market + b.transit;
    row('전통시장', b.market, restSum > 0 ? res.absorbed.rest * (b.market / restSum) : 0, res.above.market, E.RULES.rates.market);
    row('대중교통', b.transit, restSum > 0 ? res.absorbed.rest * (b.transit / restSum) : 0, res.above.transit, E.RULES.rates.transit);

    if (!rows.length) {
      rows.push('<tr><td colspan="6" class="dim">아직 사용액이 없습니다.</td></tr>');
    }
    rows.push('<tr><td><b>합계</b></td><td><b>' + E.fmtMan(res.total) + '</b></td><td>' +
      E.fmtMan(Math.round(res.absorbed.credit + res.absorbed.debit + res.absorbed.rest)) +
      '</td><td>' + E.fmtMan(res.above.total) + '</td><td></td><td><b>' + E.fmtMan(res.deduction) + '</b></td></tr>');
    $('bd-body').innerHTML = rows.join('');

    setText('updated-note', '지금까지 사용액 기준입니다. 2026년 12월 13일 확인한 조세특례제한법 제126조의2 적용 · 국외 사용분과 자동차 구입 등은 제외됩니다.');
  }

  /* ── 공유 링크 ───────────────────────────────────────── */
  function shareUrl() {
    var input = currentInput();
    var plan = currentPlan();
    var params = [];
    function add(k, v) { if (v) params.push(k + '=' + v); }
    add('g', Math.round(input.gross / MAN));
    add('ch', input.children);
    add('c', Math.round(input.credit / MAN));
    add('d', Math.round(input.debit / MAN));
    add('m', Math.round(input.market / MAN));
    add('t', Math.round(input.transit / MAN));
    add('cu', Math.round(input.culture / MAN));
    if (input.gross > 70000000 && input.culture > 0) add('cm', input.cultureMeans);
    add('s', Math.round(plan.spend / MAN));
    add('sm', Math.round(plan.market / MAN));
    add('st', Math.round(plan.transit / MAN));
    var sel = $('rate').value;
    if (sel !== 'auto') add('rt', Math.round(Number(sel) * 100));
    var base = location.href.split('?')[0].split('#')[0];
    return params.length ? base + '?' + params.join('&') : base;
  }

  function applyParams() {
    var q = new URLSearchParams(location.search);
    function set(id, key) {
      if (q.has(key)) {
        var v = Number(q.get(key));
        if (isFinite(v) && v >= 0 && $(id)) $(id).value = String(v);
      }
    }
    set('gross', 'g');
    set('credit', 'c');
    set('debit', 'd');
    set('market', 'm');
    set('transit', 't');
    set('culture', 'cu');
    set('spend', 's');
    set('plan-market', 'sm');
    set('plan-transit', 'st');
    if (q.has('ch')) {
      var ch = Number(q.get('ch'));
      state.child = ch >= 2 ? 2 : (ch === 1 ? 1 : 0);
      syncChildButtons();
    }
    if (q.has('cm') && $('culture-means')) {
      $('culture-means').value = q.get('cm') === 'debit' ? 'debit' : 'credit';
    }
    if (q.has('rt')) {
      var rt = String(Number(q.get('rt')) / 100);
      var opts = $('rate').options;
      for (var i = 0; i < opts.length; i++) {
        if (opts[i].value === rt) { $('rate').value = rt; break; }
      }
    }
  }

  /* ── 복사 ────────────────────────────────────────────── */
  function toast(text) {
    var el = $('toast');
    el.textContent = text;
    el.classList.add('show');
    clearTimeout(toast._timer);
    toast._timer = setTimeout(function () { el.classList.remove('show'); }, 2200);
  }

  function copyText(text, okMsg) {
    function fallback() {
      var ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.top = '-1000px';
      document.body.appendChild(ta);
      ta.select();
      try { document.execCommand('copy'); toast(okMsg); }
      catch (e) { toast('복사가 막혔습니다. 길게 눌러 복사해 주세요.'); }
      document.body.removeChild(ta);
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(function () { toast(okMsg); }, fallback);
    } else {
      fallback();
    }
  }

  /* ── 이벤트 ──────────────────────────────────────────── */
  function syncChildButtons() {
    var buttons = document.querySelectorAll('#child-group .seg');
    for (var i = 0; i < buttons.length; i++) {
      var v = Number(buttons[i].getAttribute('data-child'));
      buttons[i].setAttribute('aria-pressed', v === state.child ? 'true' : 'false');
    }
  }

  var debounceTimer;
  function scheduleRender() {
    clearTimeout(debounceTimer);
    debounceTimer = setTimeout(render, 120);
  }

  function init() {
    applyParams();

    var form = $('calc-form');
    form.addEventListener('input', scheduleRender);
    form.addEventListener('change', function (e) {
      if (e.target && e.target.id === 'rate') render();
      else scheduleRender();
    });
    form.addEventListener('submit', function (e) { e.preventDefault(); });

    $('child-group').addEventListener('click', function (e) {
      var btn = e.target.closest ? e.target.closest('.seg') : null;
      if (!btn) return;
      state.child = Number(btn.getAttribute('data-child'));
      syncChildButtons();
      render();
    });

    $('reset-btn').addEventListener('click', function () {
      setTimeout(function () {
        state.child = 0;
        syncChildButtons();
        $('rate').value = 'auto';
        render();
      }, 0);
    });

    $('copy-summary').addEventListener('click', function () {
      if (!lastResult) return;
      var text = E.summaryText(lastResult.base, {
        taxRate: lastResult.rate,
        plan: lastResult.plan,
        url: shareUrl()
      });
      copyText(text, '결과 요약을 복사했습니다');
    });

    $('copy-link').addEventListener('click', function () {
      copyText(shareUrl(), '조건이 담긴 링크를 복사했습니다');
    });

    $('theme-toggle').addEventListener('click', function () {
      var root = document.documentElement;
      var cur = root.getAttribute('data-theme');
      if (!cur) {
        var dark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
        cur = dark ? 'dark' : 'light';
      }
      root.setAttribute('data-theme', cur === 'dark' ? 'light' : 'dark');
    });

    syncChildButtons();
    render();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
