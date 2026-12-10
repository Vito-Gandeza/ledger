"use strict";
// Part of Ledger. Loaded after render.js and before app.js, as a plain classic script.
// The Camera tab: a what-if for buying a camera on BillEase, and then a tracker once it is bought.
//
// The question it answers: "If I take this plan, does my money ever go below zero?"
// It walks every day from today, not every week, because a payment due on a Sunday and an
// allowance landing on a Monday can dip below zero in between and a weekly total hides that.
//
// BillEase's flexible plan, measured on checkout.billease.ph (26 Nov 2026) by driving the
// down-payment and term sliders: 60 quotes, term 6/9/12/18/24 months, weekly and every 2
// weeks, down payment in steps of PHP 100. Every one is reproduced to the peso by an
// amortised loan at 0.96% a week (1.92% for the fortnightly plan), 4 weekly or 2 fortnightly
// payments per month, the payment rounded UP. That is 3.84% a month on the amount financed.
// BillEase can change it; check the number it shows at checkout against the one here.

const BE = {
  rate: {week: 0.0096, "2weeks": 0.0192},
  perMonth: {week: 4, "2weeks": 2},
  terms: [6, 9, 12, 18, 24],
  days: {week: 7, "2weeks": 14},
  label: {week: "weekly", "2weeks": "every 2 weeks"},
};
const bePay = (financed, months, freq) => {
  if(!(financed > 0)) return 0;
  const r = BE.rate[freq], n = months * BE.perMonth[freq];
  return Math.ceil(financed * r / (1 - Math.pow(1 + r, -n)) - 1e-9);
};

const CAM_DEF = {name:"Sony A6400", price:49999, down:0, months:24, freq:"week", start:"", cushion:1000,
                 expect:0, loanId:"", committed:false};
const camTop = price => Math.max(0, Math.floor(price / 100) * 100);

// What is stored is whatever the person last typed; this is what the rest of the code reads.
function camOf(){
  const c = {...CAM_DEF, ...(S.camera || {})};
  c.price = r2(c.price) > 0 ? r2(c.price) : CAM_DEF.price;
  c.down = Math.min(camTop(c.price), Math.max(0, Math.round((Number(c.down) || 0) / 100) * 100));
  c.months = BE.terms.includes(+c.months) ? +c.months : 12;
  if(!BE.perMonth[c.freq]) c.freq = "week";
  c.cushion = Math.max(0, r2(c.cushion));
  c.expect = [0, 1, 2, 4, 8].includes(+c.expect) ? +c.expect : 0;
  if(!/^\d{4}-\d\d-\d\d$/.test(c.start || "")) c.start = "";
  c.name = String(c.name || "").trim() || CAM_DEF.name;
  c.committed = !!c.committed && !!loan(c.loanId);
  c.ext = !!c.downExt;
  // What actually leaves the wallets today. Once the plan is a real loan the down payment is
  // behind you (the wallet balance is whatever you last typed), and it can be ticked as coming
  // from outside the wallets, in which case it never touches them.
  c.simDown = c.committed || c.ext ? 0 : c.down;
  return c;
}
function camPlan(c){
  const financed = r2(c.price - c.down), per = BE.perMonth[c.freq], step = BE.days[c.freq];
  const pay = bePay(financed, c.months, c.freq), n = pay > 0 ? c.months * per : 0;
  const start = c.start || addDays(today(), step);
  const dates = Array.from({length:n}, (_, i) => addDays(start, i * step));
  return {financed, pay, n, step, start, dates, total:r2(c.down + pay * n), interest:r2(pay * n - financed)};
}

// ---------- the walk through the days ----------
const CAM_H = 740;                         // days looked at: a little over two years
function camBase(camLoanId){
  const t0 = today(), A = S.allowance, last = A?.lastAdded || "";
  const inn = new Array(CAM_H).fill(0), oth = new Array(CAM_H).fill(0), cam = new Array(CAM_H).fill(0);
  const who = Array.from({length:CAM_H}, () => []);
  if(A){
    // an allowance already added (or auto-added) is in the balance; only later ones are income
    const first = (A.weekday - new Date(t0 + "T00:00:00").getDay() + 7) % 7;
    for(let i = first; i < CAM_H; i += 7) if(addDays(t0, i) > last) inn[i] += A.amount;
  }
  for(const L of S.loans) for(const it of unpaid(L)){
    const d = daysTo(it.due); if(d < 0 || d >= CAM_H) continue;
    if(L.id === camLoanId) cam[d] += it.amount; else oth[d] += it.amount;
    who[d].push({n:L.label, a:it.amount});
  }
  // overdue payments are one backlog that has to be found first, so they come off today's money
  const liq0 = r2(S.accounts.reduce((s, a) => s + a.bal, 0) - arrearsTotal());
  return {t0, inn, oth, cam, liq0, who};
}
const camOffsets = (dates) => dates.map(d => Math.max(0, daysTo(d))).filter(d => d < CAM_H);
// Dues are taken before the allowance lands on the same day, so the low point is the honest one.
function camSim(B, down, pay, offs, full, arrAt = -1, arrAmt = 0){
  let bal = B.liq0 - down, min = bal, minDay = -1, p = 0;
  const end = full ? [] : null, low = full ? [] : null;
  for(let i = 0; i < CAM_H; i++){
    if(i === arrAt) bal += arrAmt;
    bal -= B.oth[i] + B.cam[i];
    while(p < offs.length && offs[p] === i){ bal -= pay; p++; }
    if(bal < min){ min = bal; minDay = i; }
    if(full) low.push(bal);
    bal += B.inn[i];
    if(full) end.push(bal);
  }
  return {min:r2(min), minDay, end, low, open:r2(B.liq0 - down)};
}
const camWhen = d => d < 0 ? today() : addDays(today(), d);

// The cheapest plan (least paid in all) that never goes below the cushion, over every
// down payment, term and frequency. If none works, the one that comes closest.
function camBest(c, B){
  // Down payment from outside the wallets: keep the one chosen and only choose term and frequency.
  const cap = c.ext ? c.down : Math.min(camTop(c.price), Math.max(0, Math.floor((B.liq0 - c.cushion) / 100) * 100));
  let safe = null, near = null;
  for(const freq of Object.keys(BE.perMonth)) for(const months of BE.terms){
    const step = BE.days[freq], start = c.start || addDays(today(), step), per = BE.perMonth[freq];
    for(let down = c.ext ? c.down : 0; down <= cap; down += 100){
      const pay = bePay(c.price - down, months, freq), n = pay > 0 ? months * per : 0;
      const offs = camOffsets(Array.from({length:n}, (_, i) => addDays(start, i * step)));
      const s = camSim(B, c.ext ? 0 : down, pay, offs, false, c.expect > 0 ? 7 * c.expect : -1, c.expect > 0 ? owedToMeRaw() : 0), cost = down + pay * n, ok = s.min >= c.cushion;
      const cand = {down, months, freq, pay, n, cost, min:s.min, ok};
      if(ok && (!safe || cost < safe.cost || (cost === safe.cost && s.min > safe.min))) safe = cand;
      if(!near || s.min > near.min) near = cand;
    }
  }
  return safe || near;
}

// ---------- the person's own state ----------
let camMsg = "", camT = 0;
function camSet(patch, soft){
  S.camera = {...(S.camera || {}), ...patch};
  if(soft){ renderCamera(); clearTimeout(camT); camT = setTimeout(()=>{ save(); renderSyncBtn(); queuePush(); pushHistory(); }, 350); }
  else render();
}
const camPhp = n => (n < 0 ? "-" : "") + "₱" + Math.abs(Math.round(n)).toLocaleString("en-PH");
const camSigned = n => (n < 0 ? "−" : "+") + "₱" + Math.abs(Math.round(n)).toLocaleString("en-PH");
const camMonth = ym => new Date(ym + "-01T00:00:00").toLocaleDateString("en-PH", {month:"short", year:"numeric"});

// ---------- drawing ----------
function renderCamera(){
  const root = document.querySelector('[data-view="camera"]'); if(!root) return;
  // Like renderCash: worked out only while the tab is open (switching to it draws it), so an edit
  // on any other tab doesn't pay for a full simulation.
  if(document.body.dataset.tab !== "camera") return;
  const c = camOf(), done = c.committed, L = done ? loan(c.loanId) : null;
  const Breal = camBase(done ? c.loanId : ""), WI = wiActive(), scen = WI.length > 0, planOn = wiPlanOn();
  let B = planOn ? camBaseWith(Breal, WI) : Breal; const P = camPlan(c);
  const offs = done ? [] : camOffsets(P.dates);
  const W = owedToMeRaw(), e = c.expect;
  let R = camSim(B, c.simDown, P.pay, offs, true, e > 0 ? 7 * e : -1, e > 0 ? W : 0);
  const ok = R.min >= c.cushion;
  const A = S.allowance;

  // -- the controls keep their focus while you drag, so only their values are touched
  const setV = (id, v) => { const el = $(id); if(el && document.activeElement !== el) el.value = v; };
  setV("#camName", c.name); setV("#camPrice", c.price); setV("#camStart", P.start); setV("#camCushion", c.cushion);
  const rg = $("#camDown"); rg.max = camTop(c.price); if(document.activeElement !== rg) rg.value = c.down;
  setV("#camDownNum", c.down);
  $("#camDownExt").checked = c.ext;
  $("#camDownMax").textContent = camPhp(camTop(c.price));
  $("#camDownPct").textContent = c.price ? Math.round(c.down / c.price * 100) + "% of the price" : "";
  document.querySelectorAll('input[name="camTerm"]').forEach(i => i.checked = +i.value === c.months);
  document.querySelectorAll('input[name="camFreq"]').forEach(i => i.checked = i.value === c.freq);
  $("#camFields").disabled = done;
  $("#camState").textContent = done ? "On your Loans tab" : "Not bought yet";
  // once the plan is in Loans this tab is a tracker, not a planner
  ["camSecPlan", "camSecResult", "camSecOpts"].forEach(id => $("#" + id).hidden = done);
  $("#camSecDash").hidden = !done;

  // -- the answer, first
  let head, sub, pill;
  if(done){
    const rest = unpaid(L), paid = (L.items || []).length - rest.length;
    head = !rest.length ? "Paid off." : ok ? `On track: you stay above ${camPhp(c.cushion)} every week.`
      : R.min < 0 ? `Heads up: you'd run short around ${nice(camWhen(R.minDay))}.` : `Heads up: you'd dip under your ${camPhp(c.cushion)} cushion.`;
    sub = !rest.length ? "" : ok
      ? `${paid} of ${L.items.length} payments made, the last on ${niceY(rest[rest.length - 1].due)}. The least you'd have at any point is ${camPhp(R.min)}, on ${nice(camWhen(R.minDay))}.`
      : `The least you'd have is ${camPhp(R.min)}, on ${nice(camWhen(R.minDay))}. Keep about ${camPhp(c.cushion - R.min)} more in your wallets before then to stay above ${camPhp(c.cushion)}.`;
    pill = ok ? ["on", "On track"] : [R.min < 0 ? "bad" : "warn", R.min < 0 ? "Goes negative" : "Tight"];
  } else if(!A){
    head = "Set your allowance first.";
    sub = "Without a weekly allowance this assumes no income at all, so nothing can look safe.";
    pill = ["warn", "No income set"];
  } else if(ok){
    head = `You stay above ${camPhp(c.cushion)} the whole way.`;
    sub = `The least you'd have at any point is ${camPhp(R.min)}, on ${nice(camWhen(R.minDay))}, ${c.ext ? `with the ${camPhp(c.down)} down payment coming from elsewhere, then` : `after ${camPhp(c.down)} down and`} ${camPhp(P.pay)} ${BE.label[c.freq]} for ${P.n} payments.`;
    pill = ["on", "Safe"];
  } else {
    const first = R.low.findIndex(v => v < c.cushion);
    head = R.min < 0 ? `You'd run short around ${nice(camWhen(R.minDay))}.` : `You'd dip under your ${camPhp(c.cushion)} cushion.`;
    sub = R.minDay < 0
      ? `The ${camPhp(c.down)} down payment alone is more than the ${camPhp(B.liq0)} you hold today.`
      : `The least you'd have is ${camPhp(R.min)}, on ${nice(camWhen(R.minDay))}; you first go under your cushion on ${nice(camWhen(first))}.`;
    pill = [R.min < 0 ? "bad" : "warn", R.min < 0 ? "Goes negative" : "Tight"];
  }
  $("#camVerdict").innerHTML = `<div class="verdict">
    <div class="vmain">
      <div class="eyebrow">${esc(c.name)} on BillEase ${W > 0 ? `· ${money(W)} owed to you, ${e ? `counted from week ${e}` : "not counted"}` : ""}</div>
      <h2 class="vhead">${head}</h2>
      <p class="sub vsub">${sub}${planOn ? ` <b>Counting ${WI.length} what-if${WI.length > 1 ? "s" : ""}.</b>` : ""}${camMsg ? ` <b>${camMsg}</b>` : ""}</p>
      <div class="acts">
        <span class="pill ${pill[0]}">${pill[1]}</span>
        ${done ? `${unpaid(L).length ? `<button class="btn primary" data-mark-paid="${L.id}:${L.items.findIndex(i => !i.paid)}">Mark next payment paid</button>` : ""}<button class="btn ghost bad" data-cam-remove>Remove from Loans</button>`
               : `<button class="btn ${ok ? "" : "primary"}" data-cam-best>Find the best plan</button>
                  <button class="btn ${ok ? "primary" : ""}" data-cam-commit ${P.pay > 0 ? "" : "disabled"}>Add to my loans</button>`}
      </div>
    </div>
    <div class="vfig">
      <div><span class="eyebrow">In your wallets ${done ? "now" : "today"}</span><b class="num">${camPhp(B.liq0 + (done ? arrearsTotal() : 0))}</b>${B.wiNow ? `<span class="sub">incl. ${camPhp(B.wiNow)} what-if</span>` : ""}</div>
      ${done ? (() => { const nx = unpaid(L)[0]; return `<div><span class="eyebrow">Next payment</span><b class="num">${nx ? camPhp(nx.amount) : "—"}</b><span class="sub">${nx ? "due " + nice(nx.due) : ""}</span></div>`; })()
        : `<div><span class="eyebrow">Paying BillEase</span><b class="num">${P.pay ? camPhp(P.pay) : "—"}<small> ${P.pay ? BE.label[c.freq] : ""}</small></b></div>`}
      <div><span class="eyebrow">Least you'd have</span><b class="num ${R.min < 0 ? "bad" : ""}">${camPhp(R.min)}</b><span class="sub">on ${nice(camWhen(R.minDay))}</span></div>
    </div>
  </div>`;

  // -- the figures for the chosen plan
  if(done){
    const rest = unpaid(L);
    $("#camResult").innerHTML = `<div class="camfacts">
      <div class="fact"><span>Still to pay</span><b class="num">${money(r2(rest.reduce((s, i) => s + i.amount, 0)))}</b></div>
      <div class="fact"><span>Paid so far</span><b class="num">${money(r2((L.items || []).filter(i => i.paid).reduce((s, i) => s + i.amount, 0)))}</b></div>
      <div class="fact"><span>Last payment</span><b class="num">${rest.length ? niceY(rest[rest.length - 1].due) : "—"}</b></div>
    </div>
    <p class="sub camnote">Mark each payment paid on the Loans tab. The ${camPhp(c.down)} down payment is treated as already paid, so the figures here start from the wallet balances you have set.</p>`;
  } else {
    const apr = P.n ? loanAPR({freq:c.freq, items:P.dates.map(d => ({due:d, amount:P.pay}))}, P.financed) : null;
    $("#camResult").innerHTML = `<div class="camhero"><b class="num">${camPhp(P.pay)}</b><span> ${BE.label[c.freq]} for ${c.months} months</span></div>
    <p class="sub">${P.n} payments${P.n ? `, the first on ${niceY(P.start)}, the last on ${niceY(P.dates[P.n - 1])}` : ""}.</p>
    <dl class="camfacts">
      <div class="fact"><dt>Down payment today${c.ext ? " (from elsewhere)" : ""}</dt><dd class="num">${camPhp(c.down)}</dd></div>
      <div class="fact"><dt>BillEase finances</dt><dd class="num">${camPhp(P.financed)}</dd></div>
      <div class="fact"><dt>Interest</dt><dd class="num">${camPhp(P.interest)}</dd></div>
      <div class="fact"><dt>You pay in all</dt><dd class="num"><b>${camPhp(P.total)}</b></dd></div>
      <div class="fact"><dt>Same as a yearly rate of</dt><dd class="num">${apr == null ? "—" : Math.round(apr) + "%"}</dd></div>
    </dl>
    <p class="sub camnote">BillEase charges about 3.84% a month on what it finances. Checked against its checkout on 26 Nov 2026: if the figure there differs from this one, trust BillEase.</p>`;
  }

  // -- every term and frequency at this down payment
  let opts = `<div class="ogrid"><span></span><b>Weekly</b><b>Every 2 weeks</b>`;
  for(const months of BE.terms){
    opts += `<span class="olab">${months} months</span>`;
    for(const freq of ["week", "2weeks"]){
      const pay = bePay(c.price - c.down, months, freq), n = pay > 0 ? months * BE.perMonth[freq] : 0;
      const start = c.start || addDays(today(), BE.days[freq]);
      const s = camSim(B, c.simDown, pay, camOffsets(Array.from({length:n}, (_, i) => addDays(start, i * BE.days[freq]))), false, e > 0 ? 7 * e : -1, e > 0 ? W : 0);
      const good = s.min >= c.cushion, on = !done && months === c.months && freq === c.freq;
      opts += `<button type="button" class="ocell ${on ? "on" : ""}" data-cam-pick="${months}|${freq}" aria-pressed="${on}" ${done ? "disabled" : ""}>
        <b class="num">${camPhp(pay)}</b><span class="${good ? "ok" : "bad"}">${good ? "Safe · low " + camPhp(s.min) : s.min < 0 ? "Short " + camPhp(-s.min) : "Under cushion · low " + camPhp(s.min)}</span>
        <span class="dim">${camPhp(c.down + pay * n)} in all</span></button>`;
    }
  }
  // With the plan already in Loans its payments are part of the baseline, so trying others on top would count it twice.
  $("#camOpts").innerHTML = done ? `<div class="empty">The plan is on your Loans tab. Remove it from Loans to compare other terms.</div>` : opts + "</div>";
  $("#camOptsNote").textContent = `At ${camPhp(c.down)} down, keeping ${camPhp(c.cushion)} spare`;

  // -- what-ifs: with "plan around these" on they are already in the baseline above; either way the card shows
  // what they change, and the charts and tables below show them whenever they are planned around or switched on
  const arrA = e > 0 ? 7 * e : -1, arrB = e > 0 ? W : 0;
  const Bscen = scen ? (planOn ? B : camBaseWith(Breal, WI)) : Breal;
  const Rscen = scen ? camSim(Bscen, c.simDown, P.pay, offs, true, arrA, arrB) : R, Rreal = scen ? camSim(Breal, c.simDown, P.pay, offs, false, arrA, arrB) : R;
  whatifRender($("#camWhatif"), {real:Rreal, scen:Rscen, cushion:c.cushion, any:scen, plan:planOn});
  const WIshow = scen && (planOn || wiOf().show);
  if(WIshow){ B = Bscen; R = Rscen; }

  // -- week by week: solid = money you would have, hatched = still owed to you
  const lastOff = done ? (unpaid(L).length ? daysTo(unpaid(L)[unpaid(L).length - 1].due) : 0) : (offs.length ? offs[offs.length - 1] : 0);
  // Weeks start on the allowance day (Monday, say) and end the day before the next one; the first
  // is whatever is left of this week. Without an allowance they are plain 7-day blocks from today.
  const first = A ? (A.weekday - new Date(today() + "T00:00:00").getDay() + 7) % 7 : 0;
  const blocks = [];
  for(let a = 0, b = first > 0 ? first - 1 : 6; a < CAM_H; a = b + 1, b = a + 6) blocks.push({i0:a, i1:Math.min(b, CAM_H - 1)});
  const lastBlock = Math.max(0, blocks.findIndex(b => b.i1 >= lastOff));
  const weeks = Math.min(blocks.length, Math.max(12, lastBlock + 4));
  const pts = blocks.slice(0, weeks).map((b, w) => ({w, bal:r2(R.end[b.i1]), wait: e > 0 && b.i1 >= 7 * e ? 0 : W}));
  const hi = Math.max(1, ...pts.map(p => p.bal + p.wait)), lo = Math.min(0, ...pts.map(p => p.bal));
  const VW = 720, VH = 190, pad = 8, span = hi - lo, y = v => pad + (VH - 2 * pad) * (hi - v) / span, y0 = y(0);
  const bw = VW / pts.length;
  const bars = pts.map((p, i) => {
    const x = (i * bw + bw * 0.16).toFixed(1), w = (bw * 0.68).toFixed(1);
    const hat = p.wait > 0 ? `<rect class="hat" x="${x}" y="${y(p.bal + p.wait).toFixed(1)}" width="${w}" height="${Math.max(1, y(p.bal) - y(p.bal + p.wait)).toFixed(1)}"/>` : "";
    const top = Math.min(y(p.bal), y0), h = Math.max(1, Math.abs(y(p.bal) - y0));
    return hat + `<rect class="${p.bal < c.cushion ? (p.bal < 0 ? "neg" : "low") : "pos"}" x="${x}" y="${top.toFixed(1)}" width="${w}" height="${h.toFixed(1)}"/>`;
  }).join("");
  const cut = c.cushion > 0 ? `<line class="cut" x1="0" x2="${VW}" y1="${y(c.cushion).toFixed(1)}" y2="${y(c.cushion).toFixed(1)}"/>` : "";
  $("#camChart").innerHTML = `<div class="camchartwrap"><svg viewBox="0 0 ${VW} ${VH}" role="img" aria-label="Money at the end of each of the next ${weeks} weeks">
      <defs><pattern id="camHatch" width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><line x1="0" y1="0" x2="0" y2="7" stroke="currentColor" stroke-width="2.4"/></pattern></defs>
      ${bars}${cut}<line class="zero" x1="0" x2="${VW}" y1="${y0.toFixed(1)}" y2="${y0.toFixed(1)}"/></svg>
    <div class="wkaxis"><span>${nice(today())}</span><span class="${R.min < 0 ? "bad" : ""}">least you'd have: ${camPhp(R.min)}, ${nice(camWhen(R.minDay))}</span><span>${nice(addDays(today(), blocks[weeks - 1].i1))}</span></div>
    <div class="camkey"><span><svg viewBox="0 0 14 14" aria-hidden="true"><rect class="pos" width="14" height="14" rx="3"/></svg>Money you'd have, end of each week</span>
      ${W > 0 ? `<span><svg viewBox="0 0 14 14" aria-hidden="true"><rect class="hat" x="1" y="1" width="12" height="12" rx="3"/></svg>Still owed to you, ${e ? `expected in ${e} week${e > 1 ? "s" : ""}` : "not counted"}</span>` : ""}
      <span><svg viewBox="0 0 14 14" aria-hidden="true"><rect class="neg" width="14" height="14" rx="3"/></svg>Below zero</span></div></div>`;
  $("#camChartNote").textContent = (A ? `${money(A.amount)} allowance every ${WEEKDAYS[A.weekday]} counted` : "No allowance counted") + (WIshow ? " · with your what-ifs" : "");

  // -- who still owes you
  const byP = new Map();
  for(const o of receivables()){ const k = o.personId || "?"; byP.set(k, r2((byP.get(k) || 0) + owedAmount(o))); }
  const rows = [...byP.entries()].sort((a, b) => b[1] - a[1]);
  $("#camWait").innerHTML = rows.length ? `<div class="owedviz">
      <div class="eyebrow">Still coming back to you</div><div class="catchbig ok num">${money(W)}</div>
      <p class="sub">${e ? `Counted as arriving in week ${e}, so every figure here includes it from then. If they are late, the plan can look safer than it is.` : "None of it is counted until you say when it arrives."}</p>
      ${rows.map(([id, amt]) => { const p = person(id); return `<div class="owedrow"><span class="lbl">${esc(p ? p.name : "Someone")}</span>
        <span class="track"><i class="pos" style="width:${Math.round(amt / W * 100)}%"></i></span><span class="num">${money(amt)}</span></div>`; }).join("")}
    </div>
    <div class="row"><label class="grow" for="camExpect" style="margin:0">If they pay me back</label>
      <select id="camExpect" class="inline">${[[0, "Don't count it"], [1, "Within 1 week"], [2, "Within 2 weeks"], [4, "Within 4 weeks"], [8, "Within 8 weeks"]]
        .map(([v, t]) => `<option value="${v}" ${v === e ? "selected" : ""}>${t}</option>`).join("")}</select></div>`
    : `<div class="empty">Nobody owes you anything right now.</div>`;

  // -- the allowance that makes this work
  $("#camAllow").innerHTML = A ? `<div class="row"><div class="grow"><div class="name">${money(A.amount)} every ${WEEKDAYS[A.weekday]}</div>
      <div class="sub">${A.auto ? "Added to " + esc(incomeAcc()?.name || "your wallet") + " automatically, no confirming." : "You confirm it each week on Today."}</div></div>
      <label class="switch" style="margin:0"><input type="checkbox" id="camAuto" ${A.auto ? "checked" : ""}><span class="sl" aria-hidden="true"></span><span class="lb">Automatic</span></label>
      <button class="btn mini" data-cam-allow>Change</button></div>`
    : `<div class="row"><div class="grow"><div class="name">No allowance set</div><div class="sub">Set one so the weeks ahead count your income.</div></div>
      <button class="btn primary mini" data-cam-allow>Set it up</button></div>`;

  // -- week by week: each week opens to show every line of it, with what is left after each one
  const dn = d => new Date(d + "T00:00:00").toLocaleDateString("en-PH", {weekday:"short", month:"short", day:"numeric"});
  const wLabel = (bk, w) => {
    const f = addDays(today(), bk.i0), t = addDays(today(), bk.i1);
    return {title: bk.i0 === 0 ? `Today to ${dn(t)}` : `${dn(f)} to ${dn(t)}`, end: dn(t), tag: w === 0 ? "This week" : w === 1 ? "Next week" : `In ${w} weeks`};
  };
  const dShort = d => new Date(d + "T00:00:00").toLocaleDateString("en-PH", {weekday:"short", day:"numeric"});
  const wk = blocks.slice(0, Math.min(blocks.length, lastBlock + 2)).map((bk, w) => {
    const lines = [], raw = r2(B.liq0 + arrearsTotal());
    let bal = bk.i0 === 0 ? raw : R.end[bk.i0 - 1];
    const open = bal;
    const line = (day, text, amt, kind) => { bal = r2(bal + amt); lines.push({day, text, amt, kind, left:bal}); };
    if(bk.i0 === 0){
      if(arrearsTotal() > 0) line("", "Overdue payments cleared first", -arrearsTotal(), "out");
      if(c.simDown && P.n) line("", `${c.name} down payment, taken from your wallets`, -c.down, "cam");
    }
    for(let i = bk.i0; i <= bk.i1; i++){
      const d = addDays(today(), i);
      if(e > 0 && i === 7 * e) line(d, "People pay you back", W, "in");
      const items = B.who[i].map(x => ({n:x.n, a:x.a, cam: done && x.n === L.label}));
      if(offs.includes(i)) items.push({n:`${c.name} (BillEase)`, a:P.pay, cam:true});
      for(const x of items) line(d, x.n, -x.a, x.a < 0 ? "in" : x.cam ? "cam" : "out");
      if(B.inn[i]) line(d, "Allowance", B.inn[i], "in");
    }
    return {w, open, end:R.end[bk.i1], lines, label:wLabel(bk, w)};
  });
  const wrow = r => `<details class="wkw ${r.w === 0 ? "now" : ""}" id="camwk-${r.w}"><summary>
      <span class="chev">&rsaquo;</span>
      <span class="wkt"><b>${r.label.title}</b><span class="sub">${r.label.tag}${r.lines.length ? ` · ${r.lines.length} line${r.lines.length > 1 ? "s" : ""}` : ""}</span></span>
      <span class="wkn"><span class="bal num ${r.end < 0 ? "bad" : ""}">${camPhp(r.end)}</span><span class="sub">left at week end</span></span></summary>
    <div class="wkb">
      <div class="wkl sum"><span class="d"></span><span class="t">${r.w === 0 ? "In your wallets today" + (B.wiNow ? ` (including ${camPhp(B.wiNow)} of what-if money)` : "") : "Left from last week"}</span><span class="m num">${camPhp(r.w === 0 ? B.liq0 + arrearsTotal() : r.open)}</span></div>
      ${r.lines.map(x => `<div class="wkl ${x.kind === "in" ? "inc" : ""}"><span class="d">${x.day ? dShort(x.day) : ""}</span><span class="t">${esc(x.text)}</span>
        <span class="m num">${x.amt < 0 ? "−" : "+"}${money(Math.abs(x.amt))}</span><span class="r num ${x.left < 0 ? "bad" : ""}">${camPhp(x.left)}</span></div>`).join("") || `<div class="empty" style="padding:12px 0 4px">Nothing due this week.</div>`}
      <div class="wkl sum"><span class="d"></span><span class="t">Left at end of week</span><span class="m num ${r.end < 0 ? "bad" : ""}"><b>${camPhp(r.end)}</b></span></div>
    </div></details>`;
  const WSHOW = 12, wrest = wk.slice(WSHOW);
  $("#camWeeks").innerHTML = `<div class="camread">${WIshow ? wiNote(WI, planOn) : ""}<p><b>How to read this.</b> Each week runs from your allowance day to the day before the next one. <b>Left at week end</b> is the money in all your wallets once that week's allowance has come in and every payment due that week has been taken off. Tap a week to see each line and what is left after it.</p></div>` +
    wk.slice(0, WSHOW).map(wrow).join("") +
    (wrest.length ? `<details class="fold"><summary class="foldhead"><span class="chev">&rsaquo;</span><span class="grow">${wrest.length} more weeks, to ${wrest[wrest.length - 1].label.end}</span></summary>${wrest.map(wrow).join("")}</details>` : "") +
    `<p class="sub camnote">It starts from ${camPhp(B.liq0 + arrearsTotal())} in your wallets today${arrearsTotal() > 0 ? `, less ${camPhp(arrearsTotal())} overdue` : ""}${c.simDown && !done ? `, less the ${camPhp(c.down)} down payment` : ""}. Money people owe you only counts from the week you pick under Waiting on people.</p>`;

  // -- the bird's-eye view of the plan being paid: progress, and one square for every week of it
  if(done){
    const items = L.items || [], rest = unpaid(L), cost = loanCost(L);
    const paidN = items.length - rest.length, pct = items.length ? Math.round(paidN / items.length * 100) : 0;
    const paidAmt = r2(items.filter(i => i.paid).reduce((s2, i) => s2 + i.amount, 0)), toPay = r2(rest.reduce((s2, i) => s2 + i.amount, 0));
    const stat = wk.filter(r => r.w <= lastBlock).map(r => {
      const bk = blocks[r.w]; let m = Infinity;
      for(let i = bk.i0; i <= bk.i1; i++) m = Math.min(m, R.low[i]);
      return {w:r.w, m, st: m < 0 ? "bad" : m < c.cushion ? "warn" : "ok", label:r.label};
    });
    const bad = stat.filter(x => x.st !== "ok");
    $("#camDashSub").textContent = rest.length ? `${rest.length} of ${items.length} payments to go` : "All paid";
    $("#camDash").innerHTML = `<div class="dashtop"><div class="camhero" style="padding:0"><b class="num">${camPhp(items[0] ? items[0].amount : 0)}</b><span> ${BE.label[c.freq]} for ${c.months} months</span></div>
        <div class="bar" role="progressbar" aria-valuemin="0" aria-valuemax="${items.length}" aria-valuenow="${paidN}" aria-label="Payments made"><i style="width:${pct}%"></i></div>
        <p class="sub">${paidN} of ${items.length} paid (${money(paidAmt)}), ${money(toPay)} to go${rest.length ? `, the last on ${niceY(rest[rest.length - 1].due)}` : ""}.</p></div>
      <dl class="camfacts">
        <div class="fact"><dt>Camera price</dt><dd class="num">${camPhp(c.price)}</dd></div>
        <div class="fact"><dt>Down payment</dt><dd class="num">${camPhp(c.down)}</dd></div>
        <div class="fact"><dt>Interest</dt><dd class="num">${cost ? camPhp(cost.interest) : "—"}</dd></div>
        <div class="fact"><dt>You pay in all</dt><dd class="num"><b>${camPhp(cost ? cost.total : loanScheduled(L))}</b></dd></div>
      </dl>
      <div class="strip"><div class="eyebrow">Every week of the plan, from your allowance day</div>
        <div class="squares">${stat.map(x => `<button type="button" class="sq ${x.st} ${x.w === 0 ? "now" : ""}" data-wk="${x.w}" title="${esc(x.label.title)}: least ${camPhp(x.m)}" aria-label="${esc(x.label.title)}, the least you'd have is ${camPhp(x.m)}"></button>`).join("")}</div>
        <div class="camkey"><span><svg viewBox="0 0 14 14" aria-hidden="true"><rect class="sqk ok" width="14" height="14" rx="3"/></svg>Stays above ${camPhp(c.cushion)}</span>
          <span><svg viewBox="0 0 14 14" aria-hidden="true"><rect class="sqk warn" width="14" height="14" rx="3"/></svg>Under your cushion</span>
          <span><svg viewBox="0 0 14 14" aria-hidden="true"><rect class="sqk bad" width="14" height="14" rx="3"/></svg>Below zero</span></div>
        <p class="sub" style="margin-top:8px">${bad.length ? `${bad.length} week${bad.length > 1 ? "s" : ""} to watch, the first being ${bad[0].label.title}. Tap a square to see that week.` : "Every week stays above your cushion. Tap a square to see that week."}</p>
      </div>`;
  }

  // -- month by month
  const months = new Map(), t0 = today();
  for(let i = 0; i < CAM_H; i++){
    const d = addDays(t0, i), ym = d.slice(0, 7);
    if(!months.has(ym)) months.set(ym, {ym, inn:0, oth:0, cam:0, end:0, low:Infinity, last:0});
    const m = months.get(ym);
    m.inn += B.inn[i]; m.oth += B.oth[i]; m.cam += B.cam[i] + (offs.includes(i) ? P.pay : 0);
    m.end = R.end[i]; m.low = Math.min(m.low, R.low[i]); m.last = i;
    if(e > 0 && i === 7 * e) m.back = W;
  }
  if(c.simDown && P.n) months.get(t0.slice(0, 7)).cam += c.down;
  const lastYm = (done ? (unpaid(L).length ? unpaid(L)[unpaid(L).length - 1].due : t0) : (P.dates[P.n - 1] || t0)).slice(0, 7);
  const list = [...months.values()].filter(m => m.ym <= lastYm || m.ym === lastYm);
  const mrow = m => `<div class="mrow"><span class="mm">${camMonth(m.ym)}${m.back ? `<small class="ok">people pay you back +${camPhp(m.back)}</small>` : ""}</span>
      <span class="num ok" data-l="Allowance in">${m.inn ? camSigned(m.inn) : "—"}</span>
      <span class="num" data-l="Other payments">${m.oth ? camSigned(-m.oth) : "—"}</span>
      <span class="num" data-l="Camera">${m.cam ? camSigned(-m.cam) : "—"}</span>
      <span class="num end ${m.end < 0 ? "bad" : ""}" data-l="Left at month end"><b>${camPhp(m.end)}</b>${m.low < c.cushion && m.low < m.end - 1 ? `<small class="${m.low < 0 ? "bad" : "dim"}">dips to ${camPhp(m.low)}</small>` : ""}</span></div>`;
  // a two-year plan is 24 rows; the first eight are the ones that matter, the rest fold away
  const SHOW = 8, rest = list.slice(SHOW);
  const startBits = [`${camPhp(B.liq0 + arrearsTotal())} in your wallets today`];
  if(arrearsTotal() > 0) startBits.push(`${camPhp(arrearsTotal())} overdue to clear first`);
  if(c.simDown && !done) startBits.push(`${camPhp(c.down)} down payment taken out`);
  const why = [];
  if(!done && !c.ext && c.down > 0) why.push(`This takes the ${camPhp(c.down)} down payment out of your wallets today. If it will come from somewhere else, tick that under Down payment.`);
  if(done) why.push("The down payment is treated as already paid, so this starts from the wallet balances you have set.");
  if(S.assumePaid && W > 0) why.push(`Today's weekly outlook counts the ${money(W)} owed to you because "Count as already paid" is on. Here it is only counted if you pick a week under Waiting on people.`);
  why.push("Today's weekly outlook groups its weeks from today's date; the weeks here run from your allowance day, so the two group the same payments differently.");
  $("#camMonths").innerHTML = `<div class="camread">${WIshow ? wiNote(WI, planOn) : ""}<p><b>How to read this.</b> Left at month end is what is in all your wallets on the month's last day: it starts from ${startBits.join(", ")}, adds the allowance, and takes off every payment due that month, including the camera. If it dips under your cushion on some day in the month, the row says "dips to". Money people owe you is not counted.</p>
      ${why.map(t => `<p class="sub">${t}</p>`).join("")}</div>
    <div class="mrow mhead"><span>Month</span><span>Allowance in</span><span>Other payments</span><span>Camera</span><span>Left at month end</span></div>` +
    list.slice(0, SHOW).map(mrow).join("") +
    (rest.length ? `<details class="fold"><summary class="foldhead"><span class="chev">&rsaquo;</span><span class="grow">${rest.length} more month${rest.length > 1 ? "s" : ""}, to ${camMonth(rest[rest.length - 1].ym)}</span></summary>${rest.map(mrow).join("")}</details>` : "") +
    (W > 0 ? `<p class="sub camnote">${e ? `Includes the ${money(W)} owed to you from week ${e}.` : `Add ${money(W)} to any month once the people who owe you have paid.`}</p>` : "");
}

// ---------- events ----------
const camOn = (sel, ev, fn) => { const el = $(sel); if(el) el.addEventListener(ev, fn); };
camOn("#camName", "input", e => camSet({name:e.target.value}, true));
camOn("#camPrice", "input", e => { const v = parseFloat(e.target.value); if(v > 0) camSet({price:v}, true); });
camOn("#camDown", "input", e => camSet({down:+e.target.value}, true));
camOn("#camDownNum", "change", e => camSet({down:Math.round((parseFloat(e.target.value) || 0) / 100) * 100}));
camOn("#camStart", "change", e => camSet({start:e.target.value}));
camOn("#camCushion", "input", e => camSet({cushion:Math.max(0, parseFloat(e.target.value) || 0)}, true));
camOn("#camDownExt", "change", e => { camMsg = ""; camSet({downExt:e.target.checked}); });
document.querySelectorAll('input[name="camTerm"]').forEach(i => i.addEventListener("change", () => { camMsg = ""; camSet({months:+i.value}); }));
document.querySelectorAll('input[name="camFreq"]').forEach(i => i.addEventListener("change", () => { camMsg = ""; camSet({freq:i.value, start:""}); }));
document.querySelector('[data-view="camera"]').addEventListener("change", e => {
  if(e.target.id === "camExpect") camSet({expect:+e.target.value});
  if(e.target.id === "camAuto"){ applyAllowance({weekday:S.allowance.weekday, amount:S.allowance.amount, auto:e.target.checked}); render(); }
});
document.querySelector('[data-view="camera"]').addEventListener("click", async e => {
  const t = e.target.closest("button"); if(!t) return;
  const c = camOf();
  if(t.dataset.camPick){ const [m, f] = t.dataset.camPick.split("|"); camMsg = ""; camSet({months:+m, freq:f, start:""}); }
  if(t.hasAttribute("data-cam-allow")) askAllowance();
  if(t.dataset.wk != null){
    const d = $("#camwk-" + t.dataset.wk); if(!d) return;
    const fold = d.parentElement.closest("details"); if(fold) fold.open = true;
    d.open = true; d.scrollIntoView({block:"center", behavior:matchMedia("(prefers-reduced-motion:reduce)").matches ? "auto" : "smooth"});
  }
  if(t.hasAttribute("data-cam-best")){
    const B = wiPlanBase(camBase("")), b = camBest(c, B);
    camMsg = b.ok ? `Picked the cheapest safe plan: ${camPhp(b.down)} down, ${b.months} months ${BE.label[b.freq]}.`
                   : `No plan keeps you above ${camPhp(c.cushion)}. This one comes closest.`;
    camSet({down:b.down, months:b.months, freq:b.freq, start:""});
  }
  if(t.hasAttribute("data-cam-commit")){
    const P = camPlan(c); if(!(P.pay > 0)) return;
    const Ln = {id:uid(), provider:"BillEase", label:c.name, ref:"", freq:c.freq, fromPerson:false, principal:P.financed, items:gen(P.start, P.n, c.freq, P.pay)};
    S.loans.push(Ln);
    S.camera = {...(S.camera || {}), loanId:Ln.id, committed:true, price:c.price, down:c.down, months:c.months, freq:c.freq, start:P.start};
    logIt(`Added ${c.name}: ${camPhp(P.pay)} ${BE.label[c.freq]} x ${P.n} on BillEase, ${camPhp(c.down)} down`);
    camMsg = ""; render();
  }
  if(t.hasAttribute("data-cam-remove") && await sheetConfirm("Remove the camera from Loans? Payments you marked paid go with it.", "Remove")){
    S.loans = S.loans.filter(x => x.id !== c.loanId);
    S.accounts.forEach(a => { if(a.loanId === c.loanId) a.loanId = ""; });
    S.camera = {...(S.camera || {}), loanId:"", committed:false};
    logIt(`Removed ${c.name} from loans`); render();
  }
});
function askAllowance(){
  const a = S.allowance;
  const f = [
    {name:"aday", label:"Which day", type:"select", value:a ? a.weekday : 1, options:WEEKDAYS.map((w, i) => ({v:i, t:"Every " + w}))},
    {name:"aamt", label:"How much", type:"number", value:a ? a.amount : 2000, required:1},
    {name:"aauto", label:"When it arrives", type:"select", value:(a ? a.auto : true) ? "1" : "0",
      options:[{v:"1", t:"Add it for me automatically"}, {v:"0", t:"I confirm it each week"}]}];
  f.hint = "Automatic starts with your next allowance. This week's is assumed to be in your balance already.";
  ask("Weekly allowance", f, (v, d) => { if(v !== "ok") return; applyAllowance({weekday:d.aday, amount:d.aamt, auto:d.aauto === "1"}); render(); });
}
