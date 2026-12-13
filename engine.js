/* ==========================================================================
   연말정산 카드 최적화 — 계산 엔진 (engine.js)
   대상: 2026년 귀속(2026.1.1.~12.31. 사용분) 신용카드 등 사용금액 소득공제
   근거 법령:
     · 조세특례제한법 제126조의2 (법률 제21467호, 2026.9.18. 시행)
     · 조세특례제한법 시행령 제121조의2
     · 소득세법 제55조 기본세율, 지방세법 제103조의13(개인지방소득세 10%)
   계산 방식:
     ① 최저사용금액(총급여 25%)을 공제율이 낮은 결제수단부터 차감
        신용카드(15%) → 직불·현금영수증·문화체육(30%) → 전통시장·대중교통(40%)
     ② 남은 금액에 결제수단별 공제율을 곱해 소득공제액 산출
     ③ 기본한도(자녀 수 가산) → 초과분에 추가한도(전통시장·대중교통·문화체육)
   의존성 없음. 브라우저(window.YearendCard)와 Node(module.exports) 모두 동작.
   ========================================================================== */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.YearendCard = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  /* ------------------------------------------------------------------------
     RULES — 2026년 귀속 확정 기준
     ------------------------------------------------------------------------ */
  var RULES = {
    version: '2026.12',
    asOf: '2026-12-13',
    basis: '2026년 귀속(2026.1.1.~12.31. 사용분) · 2027년 1~2월 연말정산 적용',
    lawName: '조세특례제한법 제126조의2',

    threshold: 0.25,               // 최저사용금액 = 총급여 × 25%

    rates: {
      credit: 0.15,                // 신용카드
      debit: 0.30,                 // 직불·체크·선불카드, 현금영수증
      culture: 0.30,               // 문화체육사용분 (총급여 7천만원 이하만)
      market: 0.40,                // 전통시장
      transit: 0.40                // 대중교통
    },

    grossBreak: 70000000,          // 7천만원 이하 / 초과

    // 기본한도 — 2025.12.23. 개정(부칙 제47조): 2026.1.1. 이후 사용분부터 자녀 수 가산
    baseLimit: {
      low: { 0: 3000000, 1: 3500000, 2: 4000000 },   // 총급여 7천만원 이하
      high: { 0: 2500000, 1: 2750000, 2: 3000000 }   // 총급여 7천만원 초과
    },
    // 추가한도 (전통시장·대중교통, 7천만원 이하는 문화체육 포함)
    extraCap: { low: 3000000, high: 2000000 },

    localRate: 0.10,               // 개인지방소득세 = 소득세의 10%

    // 소득세법 제55조 기본세율 (2023년 귀속분부터 유지, 2026년 귀속 동일)
    brackets: [
      { upTo: 14000000, rate: 0.06, label: '6.6%', desc: '과세표준 1,400만원 이하' },
      { upTo: 50000000, rate: 0.15, label: '16.5%', desc: '1,400만원 초과 ~ 5,000만원 이하' },
      { upTo: 88000000, rate: 0.24, label: '26.4%', desc: '5,000만원 초과 ~ 8,800만원 이하' },
      { upTo: 150000000, rate: 0.35, label: '38.5%', desc: '8,800만원 초과 ~ 1억5,000만원 이하' },
      { upTo: 300000000, rate: 0.38, label: '41.8%', desc: '1억5,000만원 초과 ~ 3억원 이하' },
      { upTo: 500000000, rate: 0.40, label: '44%', desc: '3억원 초과 ~ 5억원 이하' },
      { upTo: 1000000000, rate: 0.42, label: '46.2%', desc: '5억원 초과 ~ 10억원 이하' },
      { upTo: Infinity, rate: 0.45, label: '49.5%', desc: '10억원 초과' }
    ]
  };

  /* ------------------------------------------------------------------------
     유틸
     ------------------------------------------------------------------------ */
  function num(v) {
    var n = Number(v);
    if (!isFinite(n) || n < 0) return 0;
    return Math.round(n);
  }

  function tier(children) {
    var c = num(children);
    if (c >= 2) return 2;
    if (c === 1) return 1;
    return 0;
  }

  function limits(gross, children) {
    var g = num(gross);
    var low = g <= RULES.grossBreak;
    var t = tier(children);
    var set = low ? RULES.baseLimit.low : RULES.baseLimit.high;
    return {
      baseLimit: set[t],
      extraCap: low ? RULES.extraCap.low : RULES.extraCap.high,
      cultureEligible: low,
      childTier: t,
      band: low ? 'low' : 'high'
    };
  }

  function comma(n) {
    var s = String(Math.round(Number(n) || 0));
    return s.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  }

  function fmtWon(n) {
    return comma(n) + '원';
  }

  /** 만원 단위 표기: 1234만5000원 → "1,234.5만원" (1만원 미만은 원 단위) */
  function fmtMan(n) {
    var v = Number(n) || 0;
    if (Math.abs(v) < 10000) return fmtWon(v);
    var man = Math.round(v / 1000) / 10;
    var s = man.toFixed(1);
    var p = s.split('.');
    var ip = p[0].replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    return (p[1] === '0' ? ip : ip + '.' + p[1]) + '만원';
  }

  function fmtPct(r, digits) {
    var d = typeof digits === 'number' ? digits : 1;
    var v = (Number(r) || 0) * 100;
    var s = v.toFixed(d);
    if (s.indexOf('.') >= 0) s = s.replace(/0+$/, '').replace(/\.$/, '');
    return s + '%';
  }

  /* ------------------------------------------------------------------------
     기본 계산 — 신용카드 등 소득공제액
     input: { gross, children, credit, debit, market, transit, culture, cultureMeans }
       · gross      : 총급여 (원)
       · children   : 자녀 등 수 (0 / 1 / 2 이상)
       · credit     : 신용카드 사용액 (원)
       · debit      : 체크·직불·선불카드 + 현금영수증 사용액 (원)
       · market     : 전통시장 사용액 (원)
       · transit    : 대중교통 사용액 (원)
       · culture    : 문화체육(도서·공연·영화·박물관·미술관·수영장·체력단련장) 사용액 (원)
       · cultureMeans: 'credit' | 'debit' — 총급여 7천만원 초과 시 문화체육 결제수단
     ------------------------------------------------------------------------ */
  function calc(input) {
    input = input || {};
    var gross = num(input.gross);
    if (gross <= 0) {
      return { ok: false, reason: 'gross', message: '총급여를 1만원 이상 입력해 주세요.' };
    }

    var lim = limits(gross, input.children);

    var credit = num(input.credit);
    var debit = num(input.debit);
    var market = num(input.market);
    var transit = num(input.transit);
    var cultureInput = num(input.culture);
    var culture = 0;
    var cultureFolded = 0;
    var cultureMeans = input.cultureMeans === 'debit' ? 'debit' : 'credit';

    if (lim.cultureEligible) {
      culture = cultureInput;                       // 별도 30% 구간
    } else if (cultureInput > 0) {
      // 총급여 7천만원 초과자는 문화체육을 결제수단(신용 15% / 체크·현금 30%)에 합산
      cultureFolded = cultureInput;
      if (cultureMeans === 'debit') debit += cultureInput;
      else credit += cultureInput;
    }

    var threshold = gross * RULES.threshold;
    var total = credit + debit + culture + market + transit;

    // ① 최저사용금액 차감 — 공제율이 낮은 수단부터
    var absorbedCredit = Math.min(credit, threshold);
    var absorbedDebit = Math.min(debit + culture, Math.max(0, threshold - absorbedCredit));
    var absorbedRest = Math.min(
      market + transit,
      Math.max(0, threshold - absorbedCredit - absorbedDebit)
    );

    var creditAbove = Math.max(0, credit - absorbedCredit);
    var debitAbove = Math.max(0, debit + culture - absorbedDebit);

    // 전통시장·대중교통에 남은 문턱 차감액을 사용액 비율로 나눠 표시용으로만 배분
    var restSum = market + transit;
    var absorbedMarket = restSum > 0 ? absorbedRest * (market / restSum) : 0;
    var absorbedTransit = restSum > 0 ? absorbedRest * (transit / restSum) : 0;
    var marketAbove = Math.max(0, market - absorbedMarket);
    var transitAbove = Math.max(0, transit - absorbedTransit);

    var rawDeduction = 0;
    if (total > threshold) {
      rawDeduction =
        creditAbove * RULES.rates.credit +
        debitAbove * RULES.rates.debit +
        (marketAbove + transitAbove) * RULES.rates.market;
    }

    // ② 기본한도
    var baseApplied = Math.min(rawDeduction, lim.baseLimit);
    var excess = Math.max(0, rawDeduction - baseApplied);

    // ③ 추가한도 (전통시장·대중교통, 7천만원 이하는 문화체육 포함)
    var extraPool =
      market * RULES.rates.market +
      transit * RULES.rates.transit +
      culture * RULES.rates.culture;
    var extraEligible = Math.min(excess, extraPool);
    var extraApplied = Math.min(extraEligible, lim.extraCap);

    var deduction = Math.round(baseApplied + extraApplied);

    return {
      ok: true,
      input: {
        gross: gross,
        children: num(input.children),
        credit: num(input.credit),
        debit: num(input.debit),
        market: market,
        transit: transit,
        culture: cultureInput,
        cultureMeans: cultureMeans
      },
      gross: gross,
      children: tier(input.children),
      limits: lim,
      band: lim.band,
      cultureEligible: lim.cultureEligible,
      cultureFolded: cultureFolded,
      cultureMeansUsed: cultureMeans,
      buckets: {
        credit: credit,
        debit: debit,
        culture: culture,
        market: market,
        transit: transit
      },
      rates: RULES.rates,
      threshold: threshold,
      total: total,
      gap: Math.max(0, threshold - total),
      over: Math.max(0, total - threshold),
      thresholdMet: total > threshold,
      absorbed: {
        credit: absorbedCredit,
        debit: absorbedDebit,
        rest: absorbedRest
      },
      above: {
        credit: creditAbove,
        debit: debitAbove,
        market: marketAbove,
        transit: transitAbove,
        total: creditAbove + debitAbove + marketAbove + transitAbove
      },
      rawDeduction: rawDeduction,
      baseLimit: lim.baseLimit,
      baseApplied: baseApplied,
      excess: excess,
      extraPool: extraPool,
      extraEligible: extraEligible,
      extraCap: lim.extraCap,
      extraApplied: extraApplied,
      deduction: deduction,
      // 남은 여지
      remainingToThreshold: Math.max(0, threshold - total),
      remainingBase: Math.max(0, lim.baseLimit - baseApplied),
      remainingExtra: Math.max(0, Math.min(excess, lim.extraCap, extraPool) - extraApplied)
    };
  }

  /* ------------------------------------------------------------------------
     세금 효과 — 소득공제 1원이 줄여 주는 세금
     한계세율(소득세) × (1 + 지방소득세 10%)
     ------------------------------------------------------------------------ */
  function saving(deduction, taxRate) {
    var d = Number(deduction) || 0;
    var r = Number(taxRate);
    if (!isFinite(r) || r < 0) r = 0;
    var income = d * r;
    var incomeRounded = Math.round(income);
    var localRounded = Math.round(income * RULES.localRate);
    return {
      taxRate: r,
      incomeTax: incomeRounded,
      localTax: localRounded,
      total: incomeRounded + localRounded
    };
  }

  /** 소득세 한계세율 구간 찾기 */
  function bracketOf(taxable) {
    var t = Number(taxable) || 0;
    for (var i = 0; i < RULES.brackets.length; i++) {
      if (t <= RULES.brackets[i].upTo) return RULES.brackets[i];
    }
    return RULES.brackets[RULES.brackets.length - 1];
  }

  /**
   * 총급여로 소득세 한계세율을 추정한다. (참고용)
   * 과세표준 ≈ 총급여 − 근로소득공제 − 기본공제(본인+부양가족) − 연금·건강보험료
   * 실제 과세표준은 주택·연금계좌 등 다른 공제에 따라 달라진다.
   */
  function estimateRate(gross, children) {
    var g = num(gross);
    if (g <= 0) return { taxable: 0, rate: RULES.brackets[0].rate, bracket: RULES.brackets[0], estimated: true };

    var labor;
    if (g <= 5000000) labor = g * 0.7;
    else if (g <= 15000000) labor = 3500000 + (g - 5000000) * 0.4;
    else if (g <= 45000000) labor = 7500000 + (g - 15000000) * 0.15;
    else if (g <= 100000000) labor = 12000000 + (g - 45000000) * 0.05;
    else labor = 14750000 + (g - 100000000) * 0.02;
    if (labor > 20000000) labor = 20000000;

    var dep = 1 + tier(children);              // 본인 + 자녀
    if (dep > 3) dep = 3;
    var basicDeduction = 1500000 * dep;
    var insurance = g * (0.045 + 0.03545 + 0.004591);  // 국민연금·건강보험·장기요양 근로자 부담

    var taxable = g - labor - basicDeduction - insurance;
    if (taxable < 0) taxable = 0;
    taxable = Math.round(taxable);

    var b = bracketOf(taxable);
    return { taxable: taxable, rate: b.rate, bracket: b, estimated: true };
  }

  /* ------------------------------------------------------------------------
     12월 막차 최적 배분
     plan: { spend, market, transit }
       · spend   : 12월 남은 기간 쓸 돈 (원)
       · market  : 그중 전통시장에서 쓸 금액 (원, 상한)
       · transit : 그중 대중교통에서 쓸 금액 (원, 상한)
     배분 원칙:
       1) 문턱이 남아 있으면 신용카드(15%)로 먼저 채운다 — 문턱은 낮은 공제율부터 깎인다
       2) 남은 돈은 공제율이 높은 순서로: 전통시장·대중교통(40%) → 체크·현금(30%)
     ------------------------------------------------------------------------ */
  function planDecember(input, plan) {
    plan = plan || {};
    var base = calc(input);
    if (!base.ok) return base;

    var R = num(plan.spend);
    var marketBudget = Math.min(num(plan.market), R);
    var transitBudget = Math.min(num(plan.transit), Math.max(0, R - marketBudget));
    var flexible = Math.max(0, R - marketBudget - transitBudget);

    // 문턱을 신용카드로 먼저 채운다 — 단, 이미 체크·현금 등으로 문턱을 넘었다면 신용카드 배분은 0
    var remainingThreshold = Math.max(0, base.threshold - base.total);
    var creditFill = Math.min(flexible, remainingThreshold);
    var debitAdd = flexible - creditFill;

    var after = calc({
      gross: base.gross,
      children: base.children,
      credit: base.buckets.credit + creditFill,
      debit: base.buckets.debit + debitAdd,
      market: base.buckets.market + marketBudget,
      transit: base.buckets.transit + transitBudget,
      culture: base.cultureEligible ? base.buckets.culture : 0,
      cultureMeans: base.cultureMeansUsed
    });

    // 비교: 12월 지출을 모두 신용카드로 썼을 때
    var allCredit = calc({
      gross: base.gross,
      children: base.children,
      credit: base.buckets.credit + R,
      debit: base.buckets.debit,
      market: base.buckets.market,
      transit: base.buckets.transit,
      culture: base.cultureEligible ? base.buckets.culture : 0,
      cultureMeans: base.cultureMeansUsed
    });

    return {
      ok: true,
      base: base,
      optimized: after,
      allCredit: allCredit,
      spend: R,
      allocation: {
        credit: creditFill,
        debit: debitAdd,
        market: marketBudget,
        transit: transitBudget
      },
      deltaDeduction: after.deduction - base.deduction,
      deltaVsAllCredit: after.deduction - allCredit.deduction,
      thresholdAfter: after.threshold,
      gapAfter: after.gap,
      metAfter: after.thresholdMet,
      thresholdMetBefore: base.thresholdMet,
      thresholdFilledByCredit: creditFill
    };
  }

  /** 지금 상태에서 100만원을 더 써도 공제가 늘지 않는가 (한도 포화) */
  function isSaturated(res) {
    if (!res || !res.ok) return false;
    var probeDebit = calc({
      gross: res.gross, children: res.children,
      credit: res.buckets.credit, debit: res.buckets.debit + 1000000,
      market: res.buckets.market, transit: res.buckets.transit,
      culture: res.cultureEligible ? res.buckets.culture : 0,
      cultureMeans: res.cultureMeansUsed
    });
    var probeMarket = calc({
      gross: res.gross, children: res.children,
      credit: res.buckets.credit, debit: res.buckets.debit,
      market: res.buckets.market + 1000000, transit: res.buckets.transit,
      culture: res.cultureEligible ? res.buckets.culture : 0,
      cultureMeans: res.cultureMeansUsed
    });
    return probeDebit.deduction <= res.deduction && probeMarket.deduction <= res.deduction;
  }

  /** 다음 10만원을 체크·현금으로 썼을 때 늘어나는 공제·절세 (0이면 포화) */
  function nextStep(res, taxRate) {
    if (!res || !res.ok) return { deductionGain: 0, savingGain: 0 };
    var probe = calc({
      gross: res.gross, children: res.children,
      credit: res.buckets.credit, debit: res.buckets.debit + 100000,
      market: res.buckets.market, transit: res.buckets.transit,
      culture: res.cultureEligible ? res.buckets.culture : 0,
      cultureMeans: res.cultureMeansUsed
    });
    var gain = Math.max(0, probe.deduction - res.deduction);
    return {
      deductionGain: gain,
      savingGain: saving(gain, taxRate).total
    };
  }

  /* ------------------------------------------------------------------------
     복사용 요약문
     ------------------------------------------------------------------------ */
  function summaryText(result, opts) {
    opts = opts || {};
    if (!result || !result.ok) return '계산 결과가 없습니다.';
    var r = result;
    var s = r.saving || saving(r.deduction, opts.taxRate || 0.15);
    var lines = [];

    lines.push('[2026년 귀속 연말정산 카드 소득공제 — 내 계산 결과]');
    lines.push(
      '· 총급여 ' + fmtMan(r.gross) + ' · 자녀 ' + (r.children >= 2 ? '2명 이상' : r.children + '명') +
      ' → 기본한도 ' + fmtMan(r.baseLimit) + ' / 추가한도 ' + fmtMan(r.extraCap)
    );
    lines.push(
      '· 올해 사용: 신용 ' + fmtMan(r.buckets.credit) +
      ' + 체크·현금 ' + fmtMan(r.buckets.debit) +
      ' + 전통시장 ' + fmtMan(r.buckets.market) +
      ' + 대중교통 ' + fmtMan(r.buckets.transit) +
      (r.cultureEligible ? ' + 문화체육 ' + fmtMan(r.buckets.culture) : '') +
      ' = ' + fmtMan(r.total)
    );
    lines.push(
      '· 25% 문턱 ' + fmtMan(r.threshold) + ' → ' +
      (r.thresholdMet
        ? '넘음 (' + fmtMan(r.over) + ' 초과)'
        : '아직 ' + fmtMan(r.gap) + ' 부족')
    );
    lines.push(
      '· 지금까지 예상 소득공제 ' + fmtWon(r.deduction) +
      ' → 예상 절세 ' + fmtWon(s.total) +
      ' (한계세율 ' + fmtPct((s.taxRate || 0) * 1.1) + ' 지방소득세 포함)'
    );

    var plan = opts.plan;
    if (plan && plan.ok) {
      var a = plan.allocation;
      var opt = plan.optimized;
      var optSaving = saving(opt.deduction, s.taxRate);
      lines.push(
        '· 12월 ' + fmtMan(plan.spend) + ' 배분: 신용 ' + fmtMan(a.credit) +
        ' · 체크·현금 ' + fmtMan(a.debit) +
        (a.market ? ' · 전통시장 ' + fmtMan(a.market) : '') +
        (a.transit ? ' · 대중교통 ' + fmtMan(a.transit) : '')
      );
      lines.push(
        '· 최적 배분 시 소득공제 ' + fmtWon(opt.deduction) +
        ' (+' + fmtWon(plan.deltaDeduction) + '), 예상 절세 ' + fmtWon(optSaving.total) +
        ' (전액 신용카드 대비 +' + fmtWon(saving(plan.deltaVsAllCredit, s.taxRate).total) + ')'
      );
      if (opt.gap > 0) {
        lines.push('· 12월까지 ' + fmtMan(opt.gap) + '을 더 써도 25% 문턱을 못 넘어 소득공제는 0원입니다.');
      }
    }

    if (opts.url) lines.push('· 내 조건으로 다시 계산: ' + opts.url);
    lines.push('※ ' + RULES.asOf + ' 기준 ' + RULES.lawName + '로 계산한 추정치입니다. 실제 공제액은 부양가족·연금계좌·주택자금 등 다른 공제와 함께 정해집니다.');
    return lines.join('\n');
  }

  return {
    RULES: RULES,
    limits: limits,
    calc: calc,
    planDecember: planDecember,
    saving: saving,
    bracketOf: bracketOf,
    estimateRate: estimateRate,
    isSaturated: isSaturated,
    nextStep: nextStep,
    summaryText: summaryText,
    fmtWon: fmtWon,
    fmtMan: fmtMan,
    fmtPct: fmtPct,
    comma: comma
  };
});
