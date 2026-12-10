"use strict";
// Part of Ledger. Loaded after camera.js and before app.js, as a plain classic script.
// The Cash loans mode of the Camera tab: a second-hand camera cannot be bought on instalment,
// so the money has to come from cash loans. This finds the cheapest mix of lenders that reaches
// the price, walks every day from today to check the wallets never drop below a cushion, and
// compares borrowing today against waiting a week or more for an allowance.
//
// What a lender asks is entered as quotes (borrow X over N months, pay Y each month or week),
// because that is how the apps show it. A quote gives a rate for its term; other amounts are
// scaled from it, so a figure for an amount nobody has quoted is an estimate, and one that
// matches a quote exactly is that quote. Check the real offer in the lender's app before taking it.

const CASH_KEYS = ["lazada", "atome", "billease"];
let cashQid = 0;
const cashQ = (lender, amount, term, pay) => ({id:"q" + (++cashQid), lender, amount, term, pay});
const CASH_DEF = {
  item:"Fujifilm X-T3 + XF 18-55mm", target:45000, ownCap:null, wallets:{}, custom:false, delay:0, cushion:0, minLoan:3000, spend:0,
  lenders:{
    lazada:{name:"Lazada", per:"month", on:true, max:15000, ranges:{}},
    // Atome only offers 9 months above PHP 20,000, and 6 months up to it; the 30,000 ceiling is a guess
    atome:{name:"Atome", per:"month", on:true, max:30000, ranges:{3:[1000, 10000], 6:[1000, 20000], 9:[20100, 30000]}},
    billease:{name:"BillEase", per:"week", on:true, max:9800, ranges:{}},
  },
  quotes:[
    cashQ("lazada", 15000, 12, 1801.25), cashQ("lazada", 15000, 9, 2296.67), cashQ("lazada", 15000, 6, 3242.5),
    cashQ("atome", 20100, 9, 3218.26), cashQ("atome", 25000, 9, 4002.78), cashQ("atome", 15000, 6, 3400), cashQ("atome", 10000, 3, 3993.34),
    cashQ("billease", 9800, 6, 503), cashQ("billease", 9800, 5, 588), cashQ("billease", 9800, 4, 715),
  ],
  mix:{lazada:{amt:0, term:12}, atome:{amt:0, term:9}, billease:{amt:0, term:6}},
  committed:false, loanIds:[],
  // someone (Dad) paying a share of the price straight to the seller, on the day their money comes
  help:{on:false, who:"Dad", pct:50, date:""},
};

function cashOf(){
  const s = S.cash || {}, c = {...CASH_DEF, ...s};
  c.lenders = {};
  for(const k of CASH_KEYS){
    const d = CASH_DEF.lenders[k], o = (s.lenders || {})[k] || {};
    c.lenders[k] = {...d, ...o, ranges:{...d.ranges, ...(o.ranges || {})}, max:Math.max(0, r2(o.max ?? d.max))};
  }
  c.quotes = Array.isArray(s.quotes) ? s.quotes.filter(q => q && q.lender && CASH_KEYS.includes(q.lender)) : CASH_DEF.quotes;
  c.mix = {};
  for(const k of CASH_KEYS){
    const m = (s.mix || {})[k] || {}, terms = cashTerms(c, k);
    const term = terms.includes(+m.term) ? +m.term : (terms.includes(CASH_DEF.mix[k].term) ? CASH_DEF.mix[k].term : terms[terms.length - 1] || CASH_DEF.mix[k].term);
    c.mix[k] = {amt:Math.max(0, Math.round((Number(m.amt) || 0) / 100) * 100), term};
  }
  c.price = Math.max(0, r2(c.target)) || CASH_DEF.target;
  // With help on, the camera is bought the day the helper's money comes, and only "your part" is
  // searched: their share never passes through your wallets.
  const h = {...CASH_DEF.help, ...(s.help || {})}, hd = /^\d{4}-\d{2}-\d{2}$/.test(h.date || "") ? h.date : "";
  c.help = {on:!!h.on, who:String(h.who || "").trim() || "Dad", pct:Math.min(100, Math.max(0, Math.round(+h.pct || 0))), date:hd};
  c.helpAmt = c.help.on ? Math.round(c.price * c.help.pct / 100 / 100) * 100 : 0;
  c.target = Math.max(0, c.price - c.helpAmt);
  c.base = c.help.on && hd ? Math.max(0, daysTo(hd)) : 0;
  // The money I could add comes from the wallets themselves: every wallet that holds something counts
  // unless it is switched off, and an optional cap can only lower it. (An older saved ownMax acts as a cap.)
  const off = s.wallets || {};
  c.pool = r2(S.accounts.filter(a => off[a.id] !== false).reduce((t, a) => t + Math.max(0, a.bal), 0));
  c.delay = [0, 1, 2, 3, 4].includes(+c.delay) ? +c.delay : 0;
  c.d0 = c.base + c.delay * 7;
  c.wiIn = wiPlanOn() ? wiInHand(c.d0) : 0;
  c.pool = r2(c.pool + c.wiIn);
  c.ownCap = s.ownCap != null && s.ownCap !== "" ? Math.max(0, r2(s.ownCap)) : (s.ownMax > 0 ? r2(s.ownMax) : null);
  c.ownMax = Math.max(0, Math.floor(Math.min(c.pool, c.ownCap == null ? Infinity : c.ownCap) / 100) * 100);
  c.cushion = Math.max(0, r2(c.cushion));
  c.minLoan = Math.max(0, Math.round((+c.minLoan || 0) / 100) * 100);
  c.spend = Math.max(0, Math.round(+c.spend || 0));
  c.custom = false; // the mix is always worked out; you set the limits, not the amounts
  c.loanIds = (Array.isArray(c.loanIds) ? c.loanIds : []).filter(id => loan(id));
  c.committed = !!c.committed && c.loanIds.length > 0;
  c.item = String(c.item || "").trim() || CASH_DEF.item;
  return c;
}
let cashT = 0;
function cashSet(patch, soft){
  S.cash = {...(S.cash || {}), ...patch};
  if(soft){ renderCash(); clearTimeout(cashT); cashT = setTimeout(() => { save(); renderSyncBtn(); queuePush(); pushHistory(); }, 350); }
  else render();
}
// Until you change an amount or a term yourself the mix on screen IS the best one, worked out live from the
// limits, the wallets, the cushion and the day the cash arrives. Editing makes it yours; one tap goes back.
const CASH_SPARE = 2000;
let cashMixNow = null, cashBestSig = "", cashBestRes = null, cashSafestRes = null, cashWaitText = "";
const cashSigOf = (cs, B, arrAt, arrAmt) => JSON.stringify([cs.target, cs.cushion, cs.minLoan, cs.ownMax, cs.d0, cs.quotes, cs.lenders, B.liq0,
  B.inn.reduce((s, v) => s + v, 0), B.oth.reduce((s, v) => s + v, 0), B.cam.reduce((s, v) => s + v, 0), arrAt, arrAmt]);

// ---------- what a quote means ----------
const cashN = (cs, k, term) => cs.lenders[k].per === "week" ? term * 4 : term;
function cashTermsAll(cs, k){
  return [...new Set((cs.quotes || []).filter(x => x.lender === k && x.amount > 0 && x.pay > 0).map(x => +x.term))].sort((a, b) => a - b);
}
// the terms the search may use: the quoted ones you haven't ruled out
const cashTerms = (cs, k) => cashTermsAll(cs, k).filter(t => !((cs.lenders[k] || {}).skip || []).includes(t));
function cashMult(cs, k, term){
  const q = cs.quotes.filter(x => x.lender === k && +x.term === +term && x.amount > 0 && x.pay > 0).pop();
  return q ? q.pay * cashN(cs, k, term) / q.amount : 0;
}
function cashRange(cs, k, term){
  const L = cs.lenders[k], r = L.ranges[term] || [1000, L.max];
  // a loan smaller than minLoan isn't worth another app, another due date and its fees
  return [Math.max(100, r[0], cs.minLoan || 0), Math.min(r[1], L.max)];
}
const cashValid = (cs, k, term, amt) => { const [lo, hi] = cashRange(cs, k, term); return amt >= lo && amt <= hi && cashMult(cs, k, term) > 0; };
function cashPay(cs, k, amt, term){
  const ex = cs.quotes.find(x => x.lender === k && +x.term === +term && x.amount === amt);
  if(ex) return +ex.pay;
  const raw = amt * cashMult(cs, k, term) / cashN(cs, k, term);
  return cs.lenders[k].per === "week" ? Math.ceil(raw - 1e-9) : Math.round(raw * 100) / 100;
}
// Days from today of each payment: monthly lenders every month from the day the cash arrives, weekly ones every 7 days.
function cashDays(cs, k, term, d0){
  const out = [], n = cashN(cs, k, term);
  if(cs.lenders[k].per === "week"){ for(let j = 1; j <= n; j++){ const d = d0 + 7 * j; if(d < CAM_H) out.push(d); } }
  else { const start = addDays(today(), d0); for(let j = 1; j <= n; j++){ const d = daysTo(addMonths(start, j)); if(d < CAM_H) out.push(d); } }
  return out;
}

// ---------- the cheapest safe mix ----------
// Two lenders are searched on a grid and the third takes what is left; the part nobody lends comes from
// your wallets (up to ownMax). Every candidate is walked day by day, dues before the allowance that lands
// the same day. The coarse grid finds the neighbourhood; a fine pass at PHP 100 steps then polishes the best few.
function cashSolve(cs, B, o){
  const keys = CASH_KEYS.filter(k => cs.lenders[k].on && cashTerms(cs, k).length);
  if(!keys.length) return null;
  const rem = keys.slice().sort((a, b) => cs.lenders[b].max - cs.lenders[a].max)[0];
  const free = keys.filter(k => k !== rem), target = cs.target;
  const dayCache = {}, daysOf = (k, t) => dayCache[k + "|" + t] || (dayCache[k + "|" + t] = cashDays(cs, k, t, o.d0));
  const pay = new Float64Array(CAM_H);
  let bestSafe = null, bestNear = null, safeList = [], nearList = [], count = 0;

  function leaf(parts, own){
    let total = 0, last = 0; const touched = [], pms = [];
    for(const p of parts){ const pm = cashPay(cs, p.k, p.amt, p.term); pms.push(pm); total += pm * daysOf(p.k, p.term).length; }
    const interest = total - (target - own);
    if(!o.safest && bestSafe && interest >= bestSafe.interest - 0.005) return;
    parts.forEach((p, j) => { for(const d of daysOf(p.k, p.term)){ pay[d] += pms[j]; touched.push(d); if(d > last) last = d; } });
    let bal = B.liq0, min = Infinity, minDay = -1;
    for(let i = 0, end = Math.max(last, o.d0); i <= end; i++){
      if(i === o.d0) bal -= own;
      if(i === o.arrAt) bal += o.arrAmt;
      bal -= B.oth[i] + B.cam[i] + pay[i];
      if(bal < min){ min = bal; minDay = i; }
      bal += B.inn[i];
    }
    for(const d of touched) pay[d] = 0;
    count++;
    const cand = {parts:parts.map(p => ({...p})), own, interest, total, min, minDay};
    if(o.safest){
      if(!bestNear || min > bestNear.min + 0.005 || (Math.abs(min - bestNear.min) <= 0.005 && interest < bestNear.interest)) bestNear = cand;
      nearList.push(cand); if(nearList.length > 3000){ nearList.sort((a, b) => b.min - a.min); nearList.length = 300; }
      return;
    }
    if(min >= cs.cushion - 1e-9){
      if(!bestSafe || interest < bestSafe.interest - 0.005 || (Math.abs(interest - bestSafe.interest) <= 0.005 && min > bestSafe.min)) bestSafe = cand;
      safeList.push(cand); if(safeList.length > 3000){ safeList.sort((a, b) => a.interest - b.interest); safeList.length = 300; }
    } else {
      if(!bestNear || min > bestNear.min + 0.005 || (Math.abs(min - bestNear.min) <= 0.005 && interest < bestNear.interest)) bestNear = cand;
      nearList.push(cand); if(nearList.length > 3000){ nearList.sort((a, b) => b.min - a.min); nearList.length = 300; }
    }
  }
  function emit(slots, own){
    const parts = slots.map(s => ({k:s.k, amt:s.amt, term:0}));
    const tr = j => { if(j === slots.length){ leaf(parts, own); return; } for(const t of slots[j].opts){ parts[j].term = t; tr(j + 1); } };
    tr(0);
  }
  function scan(grids, ownGrid){
    const go = (i, sum, slots) => {
      if(i === free.length){
        for(const own of ownGrid){
          const aR = target - sum - own; if(aR < 0) continue;
          let s2 = slots;
          if(aR > 0){
            const opts = cashTerms(cs, rem).filter(t => cashValid(cs, rem, t, aR)); if(!opts.length) continue;
            s2 = slots.concat([{k:rem, amt:aR, opts}]);
          }
          emit(s2, own);
        }
        return;
      }
      const k = free[i];
      for(const a of grids[k]){
        if(sum + a > target) break;
        if(a === 0){ go(i + 1, sum, slots); continue; }
        const opts = cashTerms(cs, k).filter(t => cashValid(cs, k, t, a)); if(!opts.length) continue;
        go(i + 1, sum + a, slots.concat([{k, amt:a, opts}]));
      }
    };
    go(0, 0, []);
  }
  const uniq = arr => [...new Set(arr)].sort((a, b) => a - b);
  const grids = {};
  for(const k of free){
    const L = cs.lenders[k], lo = Math.min(...cashTerms(cs, k).map(t => cashRange(cs, k, t)[0])), v = [0, lo];
    for(let a = Math.ceil(lo / o.step) * o.step; a <= L.max; a += o.step) v.push(a);
    v.push(L.max); grids[k] = uniq(v).filter(a => a <= L.max);
  }
  // own money: fine steps for the first PHP 1,000 (a small shortfall is common), coarse ones after
  const ownGrid = uniq([0, o.ownMax, ...(o.step >= 1000 ? [200, 500, 1000] : Array.from({length:11}, (_, i) => i * 100)),
    ...Array.from({length:Math.floor(o.ownMax / Math.max(o.step, 1000)) + 1}, (_, i) => i * Math.max(o.step, 1000))].filter(v => v <= o.ownMax));
  scan(grids, ownGrid);

  if(o.refine){
    const seeds = (bestSafe ? safeList.sort((a, b) => a.interest - b.interest) : nearList.sort((a, b) => b.min - a.min)).slice(0, bestSafe ? 8 : 4);
    for(const sd of seeds){
      const g2 = {};
      for(const k of free){
        const a = (sd.parts.find(p => p.k === k) || {amt:0}).amt, v = [];
        for(let x = Math.max(0, a - 400); x <= Math.min(cs.lenders[k].max, a + 400); x += 100) v.push(x);
        g2[k] = uniq(v);
      }
      const og = []; for(let x = Math.max(0, sd.own - 400); x <= Math.min(o.ownMax, sd.own + 400); x += 100) og.push(x);
      scan(g2, uniq(og.length ? og : [0]));
    }
  }
  if(o.safest) return {best:bestNear, safe:!!bestNear && bestNear.min >= cs.cushion - 1e-9, count};
  return {best:bestSafe || bestNear, safe:!!bestSafe, count};
}

// ---------- walking a chosen mix, with every line kept for the tables ----------
function cashEvents(cs, mix, d0){
  const evs = [];
  for(const k of CASH_KEYS){
    const m = mix[k]; if(!(m.amt > 0) || !cashValid(cs, k, m.term, m.amt)) continue;
    const pm = cashPay(cs, k, m.amt, m.term), ds = cashDays(cs, k, m.term, d0), n = cashN(cs, k, m.term);
    ds.forEach((d, j) => evs.push({day:d, amt:pm, name:`${cs.lenders[k].name} cash loan ${camPhp(pm)} (${j + 1} of ${n})`, k}));
  }
  return evs.sort((a, b) => a.day - b.day);
}
function cashWalk(B, evs, own, d0, arrAt, arrAmt){
  const pay = new Float64Array(CAM_H); for(const e of evs) pay[e.day] += e.amt;
  let bal = B.liq0, min = Infinity, minDay = -1;
  const end = [], low = [];
  for(let i = 0; i < CAM_H; i++){
    if(i === d0) bal -= own;
    if(i === arrAt) bal += arrAmt;
    bal -= B.oth[i] + B.cam[i] + pay[i];
    if(bal < min){ min = bal; minDay = i; }
    low.push(bal); bal += B.inn[i]; end.push(bal);
  }
  return {min:r2(min), minDay, end, low};
}

// ---------- drawing ----------
const cashDn = d => new Date(d + "T00:00:00").toLocaleDateString("en-PH", {weekday:"short", month:"short", day:"numeric"});
let cashSig = "", cashTok = 0, cashTermsSig = "", cashRealSig = "", cashRealRes = null;

function cashBuildMix(){
  const el = $("#cashMix"); if(!el || el.dataset.built) return;
  el.dataset.built = "1";
  el.innerHTML = `<div class="lend lendtop"><div class="downrow"><label class="eyebrow" for="cashMinLoan" style="margin:0">Smallest loan worth taking</label><input id="cashMinLoan" type="number" inputmode="numeric" min="0" step="500"></div>
      <p class="sub">Each loan is another app, due date and fee, so the best mix won't split off anything smaller than this.</p></div>` + CASH_KEYS.map(k => `<div class="lend" data-k="${k}">
      <div class="lend-h"><label class="switch" style="margin:0"><input type="checkbox" data-on="${k}"><span class="sl" aria-hidden="true"></span><span class="lb"><b id="lname-${k}"></b></span></label>
        <button type="button" class="btn mini ghost" data-limits="${k}">Limits</button></div>
      <div class="lend-body">
        <div class="downrow"><label class="eyebrow" for="max-${k}" style="margin:0">Most they'll lend me</label><input id="max-${k}" type="number" inputmode="numeric" min="0" step="100"></div>
        <div class="termrow"><span class="eyebrow">Terms I'd take</span><span class="tchips" id="terms-${k}" role="group" aria-label="Terms I'd take"></span></div>
      </div>
      <div class="lend-res" id="line-${k}"></div></div>`).join("") + `<div class="mixfoot" id="mixfoot"></div>`;
}

function renderCash(){
  const root = $("#camCashWrap"); if(!root) return;
  // Only worked out while the Camera tab is open (switching to it draws it), so other tabs stay quick
  // and merely opening the app never starts a search or saves a suggestion.
  if(document.body.dataset.tab !== "camera") return;
  const mode = (S.camera && S.camera.mode) || "cash";
  document.querySelectorAll('input[name="camMode"]').forEach(i => i.checked = i.value === mode);
  $("#camBillWrap").hidden = mode === "cash";
  root.hidden = mode !== "cash";
  if(mode !== "cash") return;
  cashBuildMix();

  const cs = cashOf(), done = cs.committed, d0 = cs.d0, cam = camOf(), W = owedToMeRaw(), e = cam.expect;
  const A = S.allowance, Breal = cashWithSpend(camBase(""), cs.spend, A), WI = wiActive(), scen = WI.length > 0, planOn = wiPlanOn();
  const B = planOn ? camBaseWith(Breal, WI) : Breal;
  const arrAt = e > 0 ? 7 * e : -1, arrAmt = e > 0 ? W : 0;
  const setV = (id, v) => { const el = $(id); if(el && document.activeElement !== el) el.value = v; };
  const oc = $("#cashOwnMax"); if(oc) oc.placeholder = "All " + camPhp(cs.pool);
  setV("#cashSpend", cs.spend || ""); setV("#cashItem", cs.item); setV("#cashTarget", cs.price); setV("#cashOwnMax", cs.ownCap == null ? "" : cs.ownCap); setV("#cashCushion", cs.cushion);
  document.querySelectorAll('input[name="cashDelay"]').forEach(i => i.checked = +i.value === cs.delay);
  $("#cashFields").disabled = done;
  $("#cashState").textContent = done ? "Loans are in your ledger" : "Not taken yet";
  $("#cashOwedAmt").textContent = W > 0 ? `(${money(W)} in all)` : "(nobody owes you)";
  const ex = $("#cashExpect"); if(ex){ ex.value = String(e); ex.disabled = W <= 0; }
  const hp = cs.help, who = esc(hp.who);
  $("#cashDelayNote").textContent = hp.on
    ? `You buy on ${cashDn(addDays(today(), d0))}${cs.delay ? `, ${cs.delay} week${cs.delay > 1 ? "s" : ""} after ${hp.who}'s money comes` : `, the day ${hp.who}'s money comes`}. Any loan is taken that day, so its first payment is a month later (a week for BillEase).`
    : cs.delay === 0 ? "The cash arrives today, so the first payments are a month away (a week for BillEase)."
    : `The cash arrives on ${cashDn(addDays(today(), d0))}, so every payment moves back ${cs.delay} week${cs.delay > 1 ? "s" : ""} and the allowances in between land first.`;
  $("#cashDelayL").textContent = hp.on ? `When you buy` : "When the cash arrives";
  const r0 = document.querySelector('input[name="cashDelay"][value="0"]'); if(r0) r0.nextElementSibling.textContent = hp.on ? `${hp.who}'s day` : "Today";
  // the helper's share
  const hOn = $("#cashHelpOn"); if(hOn) hOn.checked = hp.on;
  $("#cashHelpBody").hidden = !hp.on;
  setV("#cashHelpWho", hp.who); setV("#cashHelpDate", hp.date); setV("#cashHelpPct", hp.pct);
  $("#cashHelpVal").textContent = `${hp.pct}% · ${camPhp(cs.helpAmt)}`;
  $("#cashHelpNote").innerHTML = hp.on ? `${who} pays <b>${camPhp(cs.helpAmt)}</b> straight to the seller${hp.date ? ` on ${cashDn(hp.date)}` : " (set the day)"}. <b>Your part is ${camPhp(cs.target)}</b>: your wallets first, a loan only for what they can't safely cover.` : "";

  // -- a BillEase plan added from the other mode still sits in Loans and still counts
  const banner = [];
  if(S.camera && S.camera.committed && loan(S.camera.loanId)){
    const L0 = loan(S.camera.loanId), nx = unpaid(L0)[0];
    const nm = esc(camOf().name);
    banner.push(`<div class="cashnote"><div><b>The ${nm} BillEase plan is still in your Loans.</b> It takes ${nx ? camPhp(nx.amount) : "its payment"} ${L0.freq === "week" ? "every week" : "each time"} and is counted in everything below. If you've dropped it, remove it.</div><button class="btn mini" data-cash-dropa>Remove that plan</button></div>`);
  }
  if(!A) banner.push(`<div class="cashnote"><div><b>No weekly allowance is set.</b> Without one nothing below counts any income.</div><button class="btn mini" data-cam-allow>Set it up</button></div>`);
  $("#cashBanner").innerHTML = banner.join("");

  // -- which mix is on screen: the best one, unless it has been changed by hand
  const live = !cs.custom && !done;
  const sigNow = cashSigOf(cs, B, arrAt, arrAmt);
  if(!done && sigNow !== cashBestSig){
    cashBestSig = sigNow; cashWaitText = "";
    cashBestRes = cashSolve(cs, B, {d0, step:500, ownMax:cs.ownMax, refine:true, arrAt, arrAmt});
    // the safer mix: the cheapest one that keeps CASH_SPARE more than the cushion (offered as a higher cushion)
    const sr = cashSolve({...cs, cushion:cs.cushion + CASH_SPARE}, B, {d0, step:500, ownMax:cs.ownMax, refine:true, arrAt, arrAmt});
    cashSafestRes = sr && sr.safe ? sr : null;
  }
  let mixNow = cs.mix;
  if(live && cashBestRes && cashBestRes.best){
    mixNow = {}; for(const k of CASH_KEYS) mixNow[k] = {amt:0, term:cs.mix[k].term};
    for(const p of cashBestRes.best.parts) mixNow[p.k] = {amt:p.amt, term:p.term};
  }
  cashMixNow = mixNow;
  $("#cashMixNote").textContent = done ? "" : "The best mix is worked out from these";

  // -- the lenders: you set what each will do, the search decides how much to take from each
  const sumAmt = CASH_KEYS.reduce((s, k) => s + (cs.lenders[k].on ? mixNow[k].amt : 0), 0);
  const own = cs.target - sumAmt;
  setV("#cashMinLoan", cs.minLoan); $("#cashMinLoan").disabled = done;
  CASH_KEYS.forEach(k => {
    const L = cs.lenders[k], m = mixNow[k], all = cashTermsAll(cs, k), allowed = cashTerms(cs, k);
    $("#lname-" + k).textContent = L.name;
    document.querySelector(`[data-on="${k}"]`).checked = L.on;
    const mx = $("#max-" + k); if(document.activeElement !== mx) mx.value = L.max;
    $("#terms-" + k).innerHTML = all.length ? all.map(t => `<button type="button" class="tchip" data-term="${k}|${t}" aria-pressed="${allowed.includes(t)}" ${L.on && !done ? "" : "disabled"}>${t} mo</button>`).join("")
      : `<span class="sub">No quotes yet: add one below.</span>`;
    const lend = document.querySelector(`.lend[data-k="${k}"]`); lend.classList.toggle("off", !L.on || done);
    lend.classList.toggle("used", L.on && m.amt > 0);
    mx.disabled = !L.on || done;
    let line;
    if(!L.on) line = `<span class="dim">Switched off. The best mix won't borrow from ${L.name}.</span>`;
    else if(!allowed.length) line = `<span class="dim">No term to choose from, so ${L.name} is left out.</span>`;
    else if(!(m.amt > 0)) line = `<span class="dim">Not needed: the best mix is cheaper without ${L.name}.</span>`;
    else {
      const pm = cashPay(cs, k, m.amt, m.term), n = cashN(cs, k, m.term), tot = pm * n, exact = cs.quotes.some(x => x.lender === k && +x.term === m.term && x.amount === m.amt);
      line = `<div class="lres-h"><span class="eyebrow">Best mix takes</span><b class="num">${camPhp(m.amt)}</b><span>over ${m.term} months</span></div>
        <span class="sub"><b class="num">${money(pm)}</b> ${L.per === "week" ? "a week" : "a month"} × ${n} · repay ${money(tot)} · interest ${money(tot - m.amt)} (${((tot / m.amt - 1) * 100).toFixed(1)}%)${exact ? "" : " · estimated from your quotes"}</span>`;
    }
    $("#line-" + k).innerHTML = line;
  });
  // how your part is covered, as one bar: each loan, then your wallets
  const segs = CASH_KEYS.filter(k => cs.lenders[k].on && mixNow[k].amt > 0).map(k => ({n:cs.lenders[k].name, a:mixNow[k].amt, c:"s-" + k}));
  if(own > 0) segs.push({n:"Your wallets", a:own, c:"s-own"});
  const tot = Math.max(1, segs.reduce((t, s) => t + s.a, 0));
  $("#mixfoot").innerHTML = cs.target > 0 ? `<div class="eyebrow">${cs.helpAmt ? `Your ${camPhp(cs.target)} part` : `The ${camPhp(cs.target)}`}, covered by</div>
    <div class="stackbar" role="img" aria-label="${segs.map(s => `${s.n} ${camPhp(s.a)}`).join(", ")}">${segs.map(s => `<i class="${s.c}" style="width:${(s.a / tot * 100).toFixed(2)}%"></i>`).join("")}</div>
    <div class="stackkey">${segs.map(s => `<span><i class="${s.c}"></i>${s.n} <b class="num">${camPhp(s.a)}</b></span>`).join("")}</div>` : `<p class="sub">${esc(cs.help.who)} covers the whole price.</p>`;
  $("#cashSecMix").hidden = done;

  // -- the walk
  const evs = done ? [] : cashEvents(cs, mixNow, d0);
  const anyBad = !done && CASH_KEYS.some(k => cs.lenders[k].on && mixNow[k].amt > 0 && !cashValid(cs, k, mixNow[k].term, mixNow[k].amt));
  const ownNow = done ? 0 : own;
  const R = cashWalk(B, evs, ownNow, d0, arrAt, arrAmt);
  const ok = R.min >= cs.cushion;
  const sf0 = cashSafe(R, cashBlocks(A), cs.cushion), cashSafeNow = {week:sf0.free[0], steady:sf0.steady};
  const loansTotal = done ? cs.loanIds.reduce((s, id) => s + r2(unpaid(loan(id)).reduce((t, i) => t + i.amount, 0)), 0) : evs.reduce((s, x) => s + x.amt, 0);
  const borrowed = done ? cs.loanIds.reduce((s, id) => s + (loan(id).principal || 0), 0) : sumAmt;

  let head, sub, pill;
  if(done){
    head = ok ? `On track: you stay above ${camPhp(cs.cushion)} every week.` : `Heads up: you'd run short around ${nice(camWhen(R.minDay))}.`;
    sub = ok ? `${money(loansTotal)} still to pay across ${cs.loanIds.length} loan${cs.loanIds.length > 1 ? "s" : ""}. The least you'd have is ${camPhp(R.min)}, on ${nice(camWhen(R.minDay))}.`
      : `The least you'd have is ${camPhp(R.min)}, on ${nice(camWhen(R.minDay))}. Keep about ${camPhp(cs.cushion - R.min)} more in your wallets before then.`;
    pill = ok ? ["on", "On track"] : [R.min < 0 ? "bad" : "warn", R.min < 0 ? "Goes negative" : "Tight"];
  } else if(!sumAmt){
    if(live && own > 0 && cashBestRes && cashBestRes.best && cashBestRes.best.parts.length === 0){
      head = ok ? "You wouldn't need a loan." : "Your wallets can't quite cover it.";
      sub = `${camPhp(own)} from your wallets${cs.wiIn > 0 ? " and what-if money" : ""} covers ${cs.helpAmt ? `your ${camPhp(cs.target)} part` : `the ${camPhp(cs.target)}`}. The least you'd have is ${camPhp(R.min)}, on ${nice(camWhen(R.minDay))}.`;
      pill = ok ? ["on", "No loan"] : [R.min < 0 ? "bad" : "warn", R.min < 0 ? "Goes negative" : "Tight"];
    } else { head = "No lender to borrow from."; sub = "Switch on at least one lender that has a quote, or set an amount for one below."; pill = ["warn", "Nothing chosen"]; }
  } else if(anyBad){
    head = "Check the amounts."; sub = "One of the loans is outside what that lender offers for the months chosen."; pill = ["warn", "Check amounts"];
  } else if(ok){
    head = live ? `The best mix keeps you above ${camPhp(cs.cushion)}.` : `Your mix keeps you above ${camPhp(cs.cushion)}.`;
    sub = `${camPhp(sumAmt)} borrowed${own > 0 ? ` and ${camPhp(own)} from your wallets` : ""}. You'd repay ${money(loansTotal)}, ${money(loansTotal - sumAmt)} of it interest. The least you'd have is ${camPhp(R.min)}, on ${nice(camWhen(R.minDay))}.`;
    pill = ["on", "Safe"];
  } else {
    head = live ? `No mix keeps you above ${camPhp(cs.cushion)} ${cs.delay ? "then" : "today"}.` : (R.min < 0 ? `You'd run short around ${nice(camWhen(R.minDay))}.` : `You'd dip under your ${camPhp(cs.cushion)} cushion.`);
    sub = `${live ? "The closest one is below. " : ""}The least you'd have is ${camPhp(R.min)}, on ${nice(camWhen(R.minDay))}.${live ? "" : " The best mix may do better."} <span id="cashWaitHint">${cashWaitText}</span>`;
    pill = [R.min < 0 ? "bad" : "warn", R.min < 0 ? "Goes negative" : "Tight"];
  }
  // what the mix leaves to spare, and what a safer or cheaper one would trade
  const bestR = cashBestRes && cashBestRes.best, safeR = cashSafestRes && cashSafestRes.best;
  const partsTxt = ps => ps.map(p => `${cs.lenders[p.k].name} ${camPhp(p.amt)} over ${p.term} months`).join(" + ") + (ps.own > 0 ? ` + ${camPhp(ps.own)} of your own` : "");
  let notes = "";
  if(!done && ok && !anyBad){
    const spare = R.min - cs.cushion, keep = cs.cushion + CASH_SPARE;
    if(spare < CASH_SPARE && bestR && safeR && safeR.min - bestR.min >= 200)
      notes += `<p class="sub notep"><b>Only ${camPhp(spare)} to spare at the tightest point (${nice(camWhen(R.minDay))}).</b> Keeping at least ${camPhp(keep)} costs <b>${camPhp(safeR.interest - bestR.interest)}</b> more in interest: ${partsTxt(Object.assign(safeR.parts.map(p => ({...p})), {own:safeR.own}))}. <button type="button" class="linkbtn" data-cash-cushion="${keep}">Keep ${camPhp(keep)}</button></p>`;
    else if(spare < 500) notes += `<p class="sub notep"><b>Only ${camPhp(spare)} to spare at the tightest point (${nice(camWhen(R.minDay))}).</b> Payments for amounts you weren't quoted are estimates, so a few hundred pesos of margin is worth keeping.</p>`;
  }
  // why only part of the wallet money is used
  const ownNote = live && bestR && bestR.own < cs.ownMax - 99 && sumAmt
    ? `The best mix uses ${camPhp(bestR.own)} of it. Using more would leave you under ${camPhp(cs.cushion)} around ${nice(camWhen(bestR.minDay))}, when the loan payments are due before your allowance catches up, so the rest stays in your wallets as the cushion that keeps you safe.` : "";
  // the loans, spelled out where the answer is
  const mixRows = CASH_KEYS.filter(k => cs.lenders[k].on && mixNow[k].amt > 0 && cashValid(cs, k, mixNow[k].term, mixNow[k].amt)).map(k => {
    const L = cs.lenders[k], m = mixNow[k], pm = cashPay(cs, k, m.amt, m.term);
    return `<div class="mixrow"><b>${L.name}</b><span class="num">${camPhp(m.amt)}</span><span>${m.term} months</span><span class="num">${money(pm)} ${L.per === "week" ? "a week" : "a month"}</span></div>`;
  });
  if(own > 0) mixRows.push(`<div class="mixrow own"><b>My wallets</b><span class="num">${camPhp(own)}</span><span></span><span class="dim">no interest</span></div>`);
  const mixHTML = done || (!sumAmt && !(own > 0)) ? "" : `<div class="mixlist"><div class="eyebrow">Best mix for your limits</div>${mixRows.join("")}</div>`;
  $("#cashVerdict").innerHTML = `<div class="verdict">
    <div class="vmain">
      <div class="eyebrow">${esc(cs.item)} · ${camPhp(cs.price)} in cash${cs.helpAmt ? ` · ${who} pays ${camPhp(cs.helpAmt)}${hp.date ? ` on ${nice(hp.date)}` : ""}, your part ${camPhp(cs.target)}` : ""} ${W > 0 ? `· ${money(W)} owed to you, ${e ? `counted from week ${e}` : "not counted"}` : ""}</div>
      <h2 class="vhead">${head}</h2>
      <p class="sub vsub">${sub}${planOn ? ` <b>Counting ${WI.length} what-if${WI.length > 1 ? "s" : ""}.</b>` : ""}${cashMsg ? ` <b>${cashMsg}</b>` : ""}</p>
      ${mixHTML}
      ${notes}
      <div class="acts"><span class="pill ${pill[0]}">${pill[1]}</span>
        ${done ? `<button class="btn ghost bad" data-cash-remove>Remove these loans</button>`
               : `<button class="btn ${ok && sumAmt && !anyBad ? "primary" : ""}" data-cash-commit ${sumAmt && !anyBad ? "" : "disabled"}>Add these loans to my ledger</button>`}</div>
      ${done ? "" : walletBar(cs, ownNote)}
    </div>
    <div class="vfig">
      <div><span class="eyebrow">In your wallets today</span><b class="num">${camPhp(B.liq0 + arrearsTotal())}</b>${B.wiNow ? `<span class="sub">incl. ${camPhp(B.wiNow)} what-if</span>` : ""}</div>
      <div><span class="eyebrow">${done ? "Still to pay" : "You'd repay"}</span><b class="num">${loansTotal ? camPhp(loansTotal) : "—"}</b>${!done && loansTotal ? `<span class="sub">${camPhp(loansTotal - sumAmt)} interest</span>` : ""}</div>
      <div><span class="eyebrow">Least you'd have</span><b class="num ${R.min < 0 ? "bad" : ""}">${camPhp(R.min)}</b><span class="sub">on ${nice(camWhen(R.minDay))}</span></div>
      <div><span class="eyebrow">Safe to spend</span><b class="num ok">${camPhp(cashSafeNow.week)}</b><span class="sub">this week, or ${camPhp(cashSafeNow.steady)} every week</span></div>
    </div></div>`;

  // -- loans already in the ledger
  $("#cashSecLoans").hidden = !done;
  if(done){
    $("#cashLoans").innerHTML = cs.loanIds.map(id => {
      const L = loan(id), items = L.items || [], rest = unpaid(L), paidN = items.length - rest.length;
      return `<div class="row"><div class="grow"><div class="name">${esc(L.label)}</div><div class="sub">${paidN} of ${items.length} paid${rest.length ? ` · next ${camPhp(rest[0].amount)} on ${nice(rest[0].due)}` : ""} · ${L.freq === "week" ? "weekly" : "monthly"}</div>
        <div class="bar" style="margin-top:8px"><i style="width:${items.length ? Math.round(paidN / items.length * 100) : 0}%"></i></div></div>
        <div class="amt num">${camPhp(L.principal || 0)}</div></div>`;
    }).join("") + `<p class="sub camnote" style="padding-top:12px">Mark each payment paid on the Loans tab. The cash you borrowed went straight to the seller, so your wallet balances here are unchanged.</p>`;
  }

  // what-ifs: with "plan around these" on they are already in the baseline (so the mix can borrow less);
  // either way the card shows what they change, and the charts and weeks show them whenever they count or are switched on
  const B2 = scen ? (planOn ? B : camBaseWith(Breal, WI)) : Breal, R2 = scen ? cashWalk(B2, evs, ownNow, d0, arrAt, arrAmt) : R;
  const Rreal = scen ? cashWalk(Breal, evs, ownNow, d0, arrAt, arrAmt) : R;
  let extra = "";
  if(planOn && !done && sumAmt){
    const sg = cashSigOf(cs, Breal, arrAt, arrAmt);
    if(sg !== cashRealSig){ cashRealSig = sg; cashRealRes = cashSolve(cs, Breal, {d0, step:500, ownMax:cs.ownMax, refine:true, arrAt, arrAmt}); }
    const rb = cashRealRes && cashRealRes.best;
    if(rb){ const rs = rb.parts.reduce((t, p) => t + p.amt, 0), mine = live && cashBestRes && cashBestRes.best ? cashBestRes.best : null;
      extra = !cashRealRes.safe ? "Without them no mix would keep you above " + camPhp(cs.cushion) + "."
        : mine && rs > sumAmt + 49 ? `Without them the best mix would borrow <b>${camPhp(rs)}</b>, <b>${camPhp(rs - sumAmt)} more</b>, and cost ${camPhp(rb.interest)} in interest.` : ""; }
  }
  whatifRender($("#cashWhatif"), {real:Rreal, scen:R2, cushion:cs.cushion, any:scen, plan:planOn, extra});
  const WIshow = scen && (planOn || wiOf().show);
  cashTables(cs, WIshow ? B2 : B, WIshow ? R2 : R, evs, ownNow, d0, W, e, A, done, WIshow ? WI : null, planOn);
  cashCompare(cs, B, arrAt, arrAmt, W, done);
  cashSplit(cs, B, arrAt, arrAmt, done);
  cashQuotesCard(cs);
}
let cashMsg = "";

// The wallets "Find the best mix" may draw from, switched on and off right where the answer is.
function walletBar(cs, ownNote){
  const off = (S.cash && S.cash.wallets) || {};
  const list = S.accounts.filter(a => a.bal > 0 || off[a.id] === false);
  if(!list.length && !(cs.wiIn > 0)) return `<div class="walletbar"><span class="sub">None of your wallets hold anything to add.</span></div>`;
  return `<div class="walletbar"><span class="eyebrow">Money I could add from my wallets</span>
    <div class="wchips" role="group" aria-label="Wallets I could add money from">${list.map(a => `<button type="button" class="wchip" data-cash-wallet="${a.id}" aria-pressed="${off[a.id] !== false}">${esc(a.name)} <b class="num">${camPhp(a.bal)}</b></button>`).join("")}${cs.wiIn > 0 ? `<span class="wchip wi">What-if money <b class="num">+${camPhp(cs.wiIn)}</b></span>` : ""}</div>
    <span class="sub">Up to <b class="num">${camPhp(cs.ownMax)}</b> from the ones switched on${cs.wiIn > 0 ? " and your what-if money" : ""}${cs.ownCap != null ? `, capped at ${camPhp(cs.ownCap)}` : ""}. The best mix uses it only where it saves interest and keeps you above ${camPhp(cs.cushion)}.${ownNote ? " " + ownNote : ""}</span></div>`;
}

// Safe to spend. Spending X on some day lowers every balance after it by X, so what is safe to spend from
// day i on is the lowest balance from day i to the end, less the cushion ("if you spend nothing else").
// The steady weekly budget is the most you could spend at the start of every week, week after week,
// and still never go under the cushion: for each day, (lowest balance - cushion) / weeks begun by then.
// weeks run from allowance day to the day before the next one
function cashBlocks(A){
  const first = A ? (A.weekday - new Date(today() + "T00:00:00").getDay() + 7) % 7 : 0, blocks = [];
  for(let a = 0, b = first > 0 ? first - 1 : 6; a < CAM_H; a = b + 1, b = a + 6) blocks.push({i0:a, i1:Math.min(b, CAM_H - 1)});
  return blocks;
}
// Day-to-day spending (food, fares) isn't in the ledger. Set, it is taken out once a week, the day after the
// allowance (today for this week), so the best mix and everything below plan around it.
function cashWithSpend(B, spend, A){
  if(!(spend > 0)) return B;
  const oth = B.oth.slice(), who = B.who.map(a => a.slice());
  cashBlocks(A).forEach((b, w) => { const d = w === 0 ? 0 : Math.min(b.i1, b.i0 + 1); oth[d] += spend; who[d].push({n:"Day-to-day spending", a:spend}); });
  return {...B, oth, who};
}
function cashSafe(R, blocks, cushion){
  const n = R.low.length, suf = new Float64Array(n + 1); suf[n] = Infinity;
  for(let i = n - 1; i >= 0; i--) suf[i] = Math.min(suf[i + 1], R.low[i]);
  const free = blocks.map(b => Math.max(0, Math.floor(suf[b.i0] - cushion)));
  let k = 0, bi = 0, steady = Infinity;
  for(let i = 0; i < n; i++){
    while(bi < blocks.length && blocks[bi].i0 <= i){ k++; bi++; }
    steady = Math.min(steady, (R.low[i] - cushion) / Math.max(1, k));
  }
  return {free, steady:Math.max(0, Math.floor(steady))};
}

// the chart, the weeks and the months, the same way the BillEase plan draws them
function cashTables(cs, B, R, evs, own, d0, W, e, A, done, wi, planOn){
  const lastEv = evs.length ? evs[evs.length - 1].day : 0;
  let lastLoan = 0; if(done) cs.loanIds.forEach(id => unpaid(loan(id)).forEach(i => { lastLoan = Math.max(lastLoan, daysTo(i.due)); }));
  const lastOff = Math.max(lastEv, lastLoan, d0);
  const blocks = cashBlocks(A);
  const lastBlock = Math.max(0, blocks.findIndex(b => b.i1 >= lastOff));
  const weeks = Math.min(blocks.length, Math.max(12, lastBlock + 4));
  const SF = cashSafe(R, blocks, cs.cushion);
  const pts = blocks.slice(0, weeks).map((b, w) => ({w, bal:r2(R.end[b.i1]), wait: e > 0 && b.i1 >= 7 * e ? 0 : W, free:SF.free[w]}));
  const hi = Math.max(1, ...pts.map(p => p.bal + p.wait)), lo = Math.min(0, ...pts.map(p => p.bal));
  const VW = 720, VH = 200, pad = 8, padT = 20, span = hi - lo, y = v => padT + (VH - padT - pad) * (hi - v) / span, y0 = y(0), bw = VW / pts.length;
  const bars = pts.map((p, i) => {
    const x = (i * bw + bw * 0.16).toFixed(1), w = (bw * 0.68).toFixed(1);
    const hat = p.wait > 0 ? `<rect class="hat" x="${x}" y="${y(p.bal + p.wait).toFixed(1)}" width="${w}" height="${Math.max(1, y(p.bal) - y(p.bal + p.wait)).toFixed(1)}"/>` : "";
    const top = Math.min(y(p.bal), y0), h = Math.max(1, Math.abs(y(p.bal) - y0));
    const fr = p.bal > 0 && p.free > 0 ? `<rect class="free" x="${x}" y="${y(p.bal).toFixed(1)}" width="${w}" height="${Math.max(1, y(p.bal - Math.min(p.free, p.bal)) - y(p.bal)).toFixed(1)}"/>` : "";
    return hat + `<rect class="${p.bal < cs.cushion ? (p.bal < 0 ? "neg" : "low") : "pos"}" x="${x}" y="${top.toFixed(1)}" width="${w}" height="${h.toFixed(1)}"/>` + fr;
  }).join("");
  const cut = cs.cushion > 0 ? `<line class="cut" x1="0" x2="${VW}" y1="${y(cs.cushion).toFixed(1)}" y2="${y(cs.cushion).toFixed(1)}"/>` : "";
  // the week you buy, and the top of the scale, so the bars can be read without hovering
  const bi = !done && d0 > 0 ? blocks.findIndex(b => b.i0 <= d0 && d0 <= b.i1) : -1;
  const buy = bi >= 0 && bi < weeks ? `<line class="buy" x1="${(bi * bw + bw / 2).toFixed(1)}" x2="${(bi * bw + bw / 2).toFixed(1)}" y1="16" y2="${VH}"/><text class="lbl" x="${(bi * bw + bw / 2 + 4).toFixed(1)}" y="12">Buy ${nice(addDays(today(), d0))}</text>` : "";
  const scale = `<line class="top" x1="0" x2="${VW}" y1="${y(hi).toFixed(1)}" y2="${y(hi).toFixed(1)}"/><text class="lbl" x="${VW - 2}" y="12" text-anchor="end">top ${camPhp(hi)}</text>`;
  $("#cashChart").innerHTML = `<div class="camchartwrap"><svg viewBox="0 0 ${VW} ${VH}" role="img" aria-label="Money at the end of each of the next ${weeks} weeks, and how much of it is safe to spend">
      <defs><pattern id="camHatch" width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><line x1="0" y1="0" x2="0" y2="7" stroke="currentColor" stroke-width="2.4"/></pattern></defs>
      ${bars}${cut}${buy}${scale}<line class="zero" x1="0" x2="${VW}" y1="${y0.toFixed(1)}" y2="${y0.toFixed(1)}"/></svg>
    <div class="wkaxis"><span>${nice(today())}</span><span class="${R.min < 0 ? "bad" : ""}">least you'd have: ${camPhp(R.min)}, ${nice(camWhen(R.minDay))}</span><span>${nice(addDays(today(), blocks[weeks - 1].i1))}</span></div>
    <div class="camkey"><span><svg viewBox="0 0 14 14" aria-hidden="true"><rect class="pos" width="14" height="14" rx="3"/></svg>Spoken for: payments still to come</span>
      <span><svg viewBox="0 0 14 14" aria-hidden="true"><rect class="free" width="14" height="14" rx="3"/></svg>Safe to spend that week</span>
      ${W > 0 ? `<span><svg viewBox="0 0 14 14" aria-hidden="true"><rect class="hat" x="1" y="1" width="12" height="12" rx="3"/></svg>Still owed to you, ${e ? `expected in ${e} week${e > 1 ? "s" : ""}` : "not counted"}</span>` : ""}
      <span><svg viewBox="0 0 14 14" aria-hidden="true"><rect class="neg" width="14" height="14" rx="3"/></svg>Below zero</span></div></div>`;
  $("#cashChartNote").textContent = (A ? `${money(A.amount)} allowance every ${WEEKDAYS[A.weekday]} counted` : "No allowance counted") + (wi ? " · with your what-ifs" : "");

  // weeks that open to every line
  const evBy = new Map(); evs.forEach(x => { if(!evBy.has(x.day)) evBy.set(x.day, []); evBy.get(x.day).push(x); });
  const label = (bk, w) => { const f = addDays(today(), bk.i0), t = addDays(today(), bk.i1);
    return {title: bk.i0 === 0 ? `Today to ${cashDn(t)}` : `${cashDn(f)} to ${cashDn(t)}`, end:cashDn(t), tag: w === 0 ? "This week" : w === 1 ? "Next week" : `In ${w} weeks`}; };
  const dShort = d => new Date(d + "T00:00:00").toLocaleDateString("en-PH", {weekday:"short", day:"numeric"});
  const wk = blocks.slice(0, Math.min(blocks.length, lastBlock + 2)).map((bk, w) => {
    const lines = []; let bal = bk.i0 === 0 ? r2(B.liq0 + arrearsTotal()) : R.end[bk.i0 - 1];
    const open = bal, line = (day, text, amt, kind) => { bal = r2(bal + amt); lines.push({day, text, amt, kind, left:bal}); };
    if(bk.i0 === 0 && arrearsTotal() > 0) line("", "Overdue payments cleared first", -arrearsTotal(), "out");
    for(let i = bk.i0; i <= bk.i1; i++){
      const d = addDays(today(), i);
      if(i === d0 && own) line(d, own > 0 ? `${cs.item}: ${cs.helpAmt ? "your part" : "the part"} from your wallets` : "Borrowed cash left over", -own, "cam");
      if(e > 0 && i === 7 * e) line(d, "People pay you back", W, "in");
      for(const x of B.who[i]) line(d, x.n, -x.a, x.a < 0 ? "in" : "out");
      for(const x of (evBy.get(i) || [])) line(d, x.name, -x.amt, "cam");
      if(B.inn[i]) line(d, "Allowance", B.inn[i], "in");
    }
    return {w, open, end:R.end[bk.i1], free:SF.free[w], lines, label:label(bk, w)};
  });
  const wrow = r => `<details class="wkw ${r.w === 0 ? "now" : ""}"><summary><span class="chev">&rsaquo;</span>
      <span class="wkt"><b>${r.label.title}</b><span class="sub">${r.label.tag}${r.lines.length ? ` · ${r.lines.length} line${r.lines.length > 1 ? "s" : ""}` : ""}</span></span>
      <span class="wkn"><span class="bal num ${r.end < 0 ? "bad" : ""}">${camPhp(r.end)}</span><span class="sub">left at week end</span>
        <span class="safebar" aria-hidden="true"><i style="width:${r.end > 0 ? Math.min(100, r.free / r.end * 100).toFixed(1) : 0}%"></i></span>
        <span class="safe num ${r.free > 0 ? "" : "none"}">${r.free > 0 ? `${camPhp(r.free)} safe to spend` : "nothing safe to spend"}</span></span></summary>
    <div class="wkb"><div class="wkl sum"><span class="d"></span><span class="t">${r.w === 0 ? "In your wallets today" + (B.wiNow ? ` (including ${camPhp(B.wiNow)} of what-if money)` : "") : "Left from last week"}</span><span class="m num">${camPhp(r.open)}</span></div>
      ${r.lines.map(x => `<div class="wkl ${x.kind === "in" ? "inc" : ""}"><span class="d">${x.day ? dShort(x.day) : ""}</span><span class="t">${esc(x.text)}</span>
        <span class="m num">${x.amt < 0 ? "−" : "+"}${money(Math.abs(x.amt))}</span><span class="r num ${x.left < 0 ? "bad" : ""}">${camPhp(x.left)}</span></div>`).join("") || `<div class="empty" style="padding:12px 0 4px">Nothing due this week.</div>`}
      <div class="wkl sum"><span class="d"></span><span class="t">Left at end of week</span><span class="m num ${r.end < 0 ? "bad" : ""}"><b>${camPhp(r.end)}</b></span></div>
      <div class="wkl sum safe"><span class="d"></span><span class="t">Safe to spend this week${r.end > r.free ? `, keeping ${camPhp(Math.max(0, r.end - r.free))} for what's due later` : ""}</span><span class="m num"><b>${camPhp(r.free)}</b></span></div></div></details>`;
  const SH = 12, rest = wk.slice(SH);
  const thru = nice(addDays(today(), blocks[Math.min(blocks.length - 1, lastBlock)].i1));
  $("#cashWeeks").innerHTML = `<div class="safesum">
      <div><span class="eyebrow">Safe to spend this week</span><b class="num">${camPhp(SF.free[0])}</b><span class="sub">${cs.spend ? `on top of your ${camPhp(cs.spend)} a week, ` : ""}if you spend nothing else after it</span></div>
      <div><span class="eyebrow">Steady weekly budget</span><b class="num">${camPhp(SF.steady)}<small> a week</small></b><span class="sub">${cs.spend ? `extra, on top of your ${camPhp(cs.spend)}, ` : ""}every week, and still above ${camPhp(cs.cushion)} through ${thru} and after</span></div>
      ${!cs.spend ? `<p class="sub safehint">${SF.steady < 500 ? "<b>This plan leaves almost nothing to live on.</b> " : ""}Set what you spend a week on food and fares under <b>What you're buying</b>, and the best mix will plan around it.</p>` : ""}
    </div>
    <div class="camread">${wi ? wiNote(wi, planOn) : ""}<p><b>Safe to spend</b> is what you could spend that week and still cover every payment after it without going under ${camPhp(cs.cushion)}. It's shared, not weekly pocket money: whatever you spend comes off every week after. If you want the same amount each week, use the <b>steady weekly budget</b>. ${cs.spend ? `Your ${camPhp(cs.spend)} a week of day-to-day spending is already taken out.` : "Food, fares and other day-to-day spending aren't in your ledger, so they come out of these amounts."}</p>
    <p><b>How to read this.</b> Each week runs from your allowance day to the day before the next one. <b>Left at week end</b> is the money in all your wallets once that week's allowance has come in and every payment due that week, the new loans included, has been taken off. Tap a week to see each line and what is left after it.</p></div>` +
    wk.slice(0, SH).map(wrow).join("") +
    (rest.length ? `<details class="fold"><summary class="foldhead"><span class="chev">&rsaquo;</span><span class="grow">${rest.length} more weeks, to ${rest[rest.length - 1].label.end}</span></summary>${rest.map(wrow).join("")}</details>` : "") +
    `<p class="sub camnote">It starts from ${camPhp(B.liq0 + arrearsTotal())} in your wallets today${arrearsTotal() > 0 ? `, less ${camPhp(arrearsTotal())} overdue` : ""}${own > 0 ? `, less ${camPhp(own)} of your own money on ${cashDn(addDays(today(), d0))}` : ""}. Money people owe you only counts from the week you pick.</p>`;

  // months
  const months = new Map(), t0 = today(), ownMonth = addDays(t0, d0).slice(0, 7);
  for(let i = 0; i < CAM_H; i++){
    const ym = addDays(t0, i).slice(0, 7);
    if(!months.has(ym)) months.set(ym, {ym, inn:0, oth:0, nw:0, end:0, low:Infinity});
    const m = months.get(ym);
    m.inn += B.inn[i]; m.oth += B.oth[i] + B.cam[i]; m.end = R.end[i]; m.low = Math.min(m.low, R.low[i]);
  }
  evs.forEach(x => { months.get(addDays(t0, x.day).slice(0, 7)).nw += x.amt; });
  if(own > 0 && months.get(ownMonth)) months.get(ownMonth).nw += own;
  const lastYm = addDays(t0, Math.max(lastOff, 1)).slice(0, 7);
  const list = [...months.values()].filter(m => m.ym <= lastYm);
  const mrow = m => `<div class="mrow"><span class="mm">${camMonth(m.ym)}</span>
      <span class="num ok" data-l="Allowance in">${m.inn ? camSigned(m.inn) : "—"}</span><span class="num" data-l="Other payments">${m.oth ? camSigned(-m.oth) : "—"}</span>
      <span class="num" data-l="New loans">${m.nw ? camSigned(-m.nw) : "—"}</span>
      <span class="num end ${m.end < 0 ? "bad" : ""}" data-l="Left at month end"><b>${camPhp(m.end)}</b>${m.low < cs.cushion && m.low < m.end - 1 ? `<small class="${m.low < 0 ? "bad" : "dim"}">dips to ${camPhp(m.low)}</small>` : ""}</span></div>`;
  const SM = 8, mrest = list.slice(SM);
  $("#cashMonths").innerHTML = `<div class="mrow mhead"><span>Month</span><span>Allowance in</span><span>Other payments</span><span>New loans</span><span>Left at month end</span></div>` +
    list.slice(0, SM).map(mrow).join("") +
    (mrest.length ? `<details class="fold"><summary class="foldhead"><span class="chev">&rsaquo;</span><span class="grow">${mrest.length} more month${mrest.length > 1 ? "s" : ""}, to ${camMonth(mrest[mrest.length - 1].ym)}</span></summary>${mrest.map(mrow).join("")}</details>` : "");
}

// what waiting, or adding a little of your own money, would do. Worked out after the page paints, and only again when something it depends on changes.
function cashCompare(cs, B, arrAt, arrAmt, W, done){
  const wEl = $("#cashWhen"), oEl = $("#cashOwn");
  if(done){ wEl.innerHTML = oEl.innerHTML = `<div class="empty">The loans are already in your ledger.</div>`; $("#cashSecWhen").hidden = $("#cashSecOwn").hidden = true; return; }
  $("#cashSecWhen").hidden = $("#cashSecOwn").hidden = false;
  const sig = cashSigOf(cs, B, arrAt, arrAmt);
  if(sig === cashSig) return;
  cashSig = sig; const tok = ++cashTok;
  wEl.innerHTML = oEl.innerHTML = `<div class="empty">Working it out…</div>`;
  setTimeout(() => {
    if(tok !== cashTok) return;
    const solve = (delay, ownMax) => cashSolve(cs, B, {d0:cs.base + delay * 7, step:1000, ownMax, refine:false, arrAt: arrAt < 0 ? -1 : arrAt, arrAmt});
    const rowOf = (r, extra) => !r ? `<span class="dim">no lender is set up</span>` : r.safe
      ? `<span class="ok">Safe</span> · interest <b class="num">${camPhp(r.best.interest)}</b> · least ${camPhp(r.best.min)}${extra || ""}`
      : `<span class="bad">Short ${camPhp(cs.cushion - r.best.min)}</span> at the best · least ${camPhp(r.best.min)}`;
    // waiting
    let w = `<div class="cmprows">`, firstSafe = -1;
    const liveBest = !cs.custom && cashBestRes && cashBestRes.best ? cashBestRes : null;
    for(let d = 0; d <= 4; d++){
      const r = d === cs.delay && liveBest ? liveBest : solve(d, cs.ownMax);
      if(firstSafe < 0 && r && r.safe) firstSafe = d;
      w += `<button type="button" class="cmprow ${d === cs.delay ? "on" : ""}" data-cash-delay="${d}" aria-pressed="${d === cs.delay}"><span class="cl"><b>${d === 0 ? (cs.help.on ? `${esc(cs.help.who)}'s day` : "Today") : cs.help.on ? `${d} week${d > 1 ? "s" : ""} later` : `In ${d} week${d > 1 ? "s" : ""}`}</b><span class="sub">${cashDn(addDays(today(), cs.base + d * 7))}</span></span><span class="cr">${rowOf(r)}</span></button>`;
    }
    cashWaitText = firstSafe > cs.delay ? `Taking the loans ${firstSafe === 0 ? "today" : "in " + firstSafe + " week" + (firstSafe > 1 ? "s" : "")} would make a safe mix possible: see "What if I wait?".` : "";
    const hint = $("#cashWaitHint"); if(hint) hint.textContent = cashWaitText;
    wEl.innerHTML = w + `</div><p class="sub camnote" style="padding-top:12px">The cheapest mix that keeps you above ${camPhp(cs.cushion)} for each day you could take the loans. Tap one to see its weeks above.</p>`;
    if(tok !== cashTok) return;
    // own money
    const all = Math.floor(cs.pool / 100) * 100;
    const opts = [...new Set([0, 500, 1000, 2000, 3000, 5000].filter(v => v < all).concat(all > 0 ? [all] : []))];
    const base = solve(cs.delay, 0);
    let o = `<div class="cmprows">`;
    for(const v of opts){
      const isAll = v === all && v > 0, cur = isAll ? cs.ownCap == null : cs.ownCap === v;
      const r = cur && liveBest ? liveBest : v === 0 ? base : solve(cs.delay, v);
      const saved = r && base && r.safe && base.safe ? base.best.interest - r.best.interest : null;
      o += `<button type="button" class="cmprow ${cur ? "on" : ""}" data-cash-own="${isAll ? "all" : v}" aria-pressed="${cur}"><span class="cl"><b>${isAll ? "All my wallets" : v ? "Add up to " + camPhp(v) : "Loans only"}</b><span class="sub">${isAll ? "up to " + camPhp(v) : v ? "of your own money" : "borrow all of it"}</span></span><span class="cr">${rowOf(r, saved > 0.5 ? ` · saves <b class="ok num">${camPhp(saved)}</b>` : "")}</span></button>`;
    }
    oEl.innerHTML = o + `</div><p class="sub camnote" style="padding-top:12px">A little of your own money can avoid a longer, dearer loan. It only helps if your wallets can spare it, which is what the "least" figure checks. Tap one to cap what you'd add; "All my wallets" lets the best mix use whatever it can.</p>`;
  }, 30);
}

// If the helper pays more or less than planned: what your part becomes, and whether the wallets cover it
// or which loan would. Worked out after the page paints, like the waiting table.
let cashSplitSig = "", cashSplitTok = 0;
const cashSplitPart = (cs, p) => Math.max(0, cs.price - Math.round(cs.price * p / 100 / 100) * 100);
function cashSplitRow(cs, B, p, arrAt, arrAmt, known){
  const need = cashSplitPart(cs, p), cs2 = {...cs, target:need};
  const walk = cashWalk(B, [], need, cs.d0, arrAt, arrAmt);
  if(need <= cs.ownMax && walk.min >= cs.cushion - 1e-9) return {p, need, loan:0, own:need, interest:0, min:walk.min, minDay:walk.minDay, safe:true, parts:[]};
  const r = known || cashSolve(cs2, B, {d0:cs.d0, step:500, ownMax:cs.ownMax, refine:true, arrAt, arrAmt});
  if(!r || !r.best) return {p, need, none:true, min:walk.min, minDay:walk.minDay, safe:false, parts:[]};
  const b = r.best, loan = b.parts.reduce((t, x) => t + x.amt, 0);
  return {p, need, loan, own:b.own, interest:b.interest, min:b.min, minDay:b.minDay, safe:r.safe, parts:b.parts};
}
function cashSplit(cs, B, arrAt, arrAmt, done){
  const sec = $("#cashSecSplit"), el = $("#cashSplit"); if(!sec || !el) return;
  sec.hidden = done || !cs.help.on;
  if(sec.hidden){ cashSplitSig = ""; return; }
  $("#cashSplitH").textContent = `If ${cs.help.who} pays more or less`;
  const sig = cashSigOf(cs, B, arrAt, arrAmt) + "|" + cs.price + "|" + cs.help.pct;
  if(sig === cashSplitSig) return;
  cashSplitSig = sig; const tok = ++cashSplitTok;
  el.innerHTML = `<div class="empty">Working it out…</div>`;
  setTimeout(() => {
    if(tok !== cashSplitTok) return;
    const shares = [...new Set([30, 40, 50, 60, 70, cs.help.pct])].sort((a, b) => a - b);
    const rows = shares.map(p => {
      const r = cashSplitRow(cs, B, p, arrAt, arrAmt, p === cs.help.pct && !cs.custom ? cashBestRes : null), on = p === cs.help.pct;
      const tail = ` · least ${camPhp(r.min)}${r.minDay >= 0 ? `, ${nice(camWhen(r.minDay))}` : ""}`;
      const res = r.none ? `<span class="bad">Short ${camPhp(cs.cushion - r.min)}</span> and no lender is switched on`
        : !r.safe ? `<span class="bad">Short ${camPhp(cs.cushion - r.min)}</span> even with loans${tail}`
        : !r.loan ? `<span class="ok">No loan needed</span> · all from your wallets${tail}`
        : `Borrow <b class="num">${camPhp(r.loan)}</b> (${r.parts.map(x => `${cs.lenders[x.k].name} ${camPhp(x.amt)}, ${x.term} mo`).join(" + ")}) · interest <b class="num">${camPhp(r.interest)}</b>${tail}`;
      return `<button type="button" class="cmprow ${on ? "on" : ""}" data-cash-pct="${p}" aria-pressed="${on}"><span class="cl"><b>${esc(cs.help.who)} ${p}%</b><span class="sub">${camPhp(cs.price - r.need)} · you ${camPhp(r.need)}</span></span><span class="cr">${res}</span></button>`;
    });
    const on = CASH_KEYS.filter(k => cs.lenders[k].on).map(k => cs.lenders[k].name);
    el.innerHTML = `<div class="cmprows">${rows.join("")}</div><p class="sub camnote" style="padding-top:12px">Each row buys on ${cashDn(addDays(today(), cs.d0))} and pays your part from your wallets first; a loan only covers what they can't spare without dipping under ${camPhp(cs.cushion)}. Loans already in your ledger are counted in every row. ${on.length ? `Lenders used: ${on.join(", ")} (switch them in The mix).` : "No lender is switched on, so only your wallets are tried."} Tap a row to plan with it.</p>`;
  }, 40);
}

function cashQuotesCard(cs){
  $("#cashQuotes").innerHTML = CASH_KEYS.map(k => {
    const L = cs.lenders[k], qs = cs.quotes.filter(x => x.lender === k).sort((a, b) => a.term - b.term || a.amount - b.amount);
    return `<div class="qgroup"><div class="qhead"><b>${L.name}</b><span class="sub">${L.on ? "up to " + camPhp(L.max) + (L.per === "week" ? ", paid weekly" : ", paid monthly") : "not used"}</span>
        <button type="button" class="btn mini ghost" data-limits="${k}">Limits</button><button type="button" class="btn mini" data-quote-add="${k}">Add a quote</button></div>
      ${qs.length ? qs.map(q => `<div class="qrow"><span>${camPhp(q.amount)} over ${q.term} months</span><span class="num">${money(q.pay)} ${L.per === "week" ? "a week" : "a month"}</span><button type="button" class="linkbtn" data-quote-edit="${q.id}">Edit</button></div>`).join("")
        : `<div class="empty" style="padding:8px 0">No quotes yet. Add one from the ${L.name} app.</div>`}</div>`;
  }).join("") + `<p class="sub camnote" style="padding-top:12px">Each quote sets the rate for its number of months; other amounts are scaled from it. Prices change, so confirm the real offer in the app before you take it.</p>`;
}

// ---------- doing things ----------
function askLimits(k){
  const cs = cashOf(), L = cs.lenders[k], terms = cashTermsAll(cs, k);
  const f = [{name:"on", label:"Use this lender", type:"select", value:L.on ? "1" : "0", options:[{v:"1", t:"Yes"}, {v:"0", t:"No, leave it out"}]},
             {name:"max", label:"Most they will lend you", type:"number", value:L.max, required:1}];
  terms.forEach(t => { const [lo, hi] = cashRange(cs, k, t); f.push({name:"lo" + t, label:`${t} months: smallest loan`, type:"number", value:lo}, {name:"hi" + t, label:`${t} months: largest loan`, type:"number", value:hi}); });
  f.hint = "Atome only offers 9 months above ₱20,000; set that here if its rules change.";
  ask(L.name + " limits", f, (v, d) => {
    if(v !== "ok") return;
    const ranges = {}; terms.forEach(t => { ranges[t] = [Math.max(100, r2(d["lo" + t])), Math.max(100, r2(d["hi" + t]))]; });
    cashSet({lenders:{...(S.cash?.lenders || {}), [k]:{...(S.cash?.lenders?.[k] || {}), on:d.on === "1", max:Math.max(0, r2(d.max)), ranges}}});
  });
}
function askQuote(k, q){
  const cs = cashOf(), per = cs.lenders[k].per === "week" ? "week" : "month";
  const f = [{name:"lender", label:"Lender", type:"select", value:k, options:CASH_KEYS.map(x => ({v:x, t:cs.lenders[x].name}))},
             {name:"amount", label:"Amount you borrow", type:"number", value:q ? q.amount : "", required:1},
             {name:"term", label:"Months to pay", type:"number", value:q ? q.term : "", required:1},
             {name:"pay", label:`What you pay each ${per}`, type:"number", value:q ? q.pay : "", required:1}];
  if(q) f.del = "Delete this quote?";
  ask(q ? "Edit quote" : "Add a quote", f, (v, d) => {
    const quotes = cs.quotes.slice();
    if(v === "del"){ cashSet({quotes:quotes.filter(x => x.id !== q.id)}); return; }
    if(v !== "ok") return;
    const nq = {id:q ? q.id : "q" + uid(), lender:d.lender, amount:r2(d.amount), term:Math.round(+d.term), pay:r2(d.pay)};
    if(!(nq.amount > 0 && nq.term > 0 && nq.pay > 0)) return;
    const i = q ? quotes.findIndex(x => x.id === q.id) : -1;
    if(i >= 0) quotes[i] = nq; else quotes.push(nq);
    cashSet({quotes});
  });
}
function cashCommit(){
  const cs = cashOf(), d0 = cs.d0, ids = [], mix = cashMixNow || cs.mix;
  for(const k of CASH_KEYS){
    const m = mix[k]; if(!cs.lenders[k].on || !(m.amt > 0) || !cashValid(cs, k, m.term, m.amt)) continue;
    const L = cs.lenders[k], pm = cashPay(cs, k, m.amt, m.term), n = cashN(cs, k, m.term), start = addDays(today(), d0);
    const first = L.per === "week" ? addDays(start, 7) : addMonths(start, 1);
    const Ln = {id:uid(), provider:L.name, label:`${L.name} cash loan, ${cs.item}`, ref:"", freq:L.per === "week" ? "week" : "month", fromPerson:false, principal:m.amt, items:gen(first, n, L.per === "week" ? "week" : "month", pm)};
    S.loans.push(Ln); ids.push(Ln.id);
    logIt(`Added ${L.name} cash loan ${camPhp(m.amt)}: ${camPhp(pm)} x ${n}`);
  }
  if(!ids.length) return;
  cashMsg = ""; cashSet({committed:true, loanIds:ids, mix});
}

// ---------- events ----------
const cashOn = (sel, ev, fn) => { const el = $(sel); if(el) el.addEventListener(ev, fn); };
cashOn("#cashItem", "input", e => cashSet({item:e.target.value}, true));
cashOn("#cashTarget", "change", e => { const v = parseFloat(e.target.value); if(v > 0) cashSet({target:v}); });
cashOn("#cashOwnMax", "change", e => cashSet({ownMax:0, ownCap:e.target.value.trim() === "" ? null : Math.max(0, parseFloat(e.target.value) || 0)}));
cashOn("#cashCushion", "change", e => cashSet({cushion:Math.max(0, parseFloat(e.target.value) || 0)}));
cashOn("#cashSpend", "change", e => cashSet({spend:Math.max(0, parseFloat(e.target.value) || 0)}));
cashOn("#cashExpect", "change", e => camSet({expect:+e.target.value}));
const cashHelpSet = (patch, soft) => { cashMsg = ""; cashSet({help:{...cashOf().help, ...patch}}, soft); };
cashOn("#cashHelpOn", "change", e => cashHelpSet({on:e.target.checked}));
cashOn("#cashHelpWho", "input", e => cashHelpSet({who:e.target.value}, true));
cashOn("#cashHelpDate", "change", e => cashHelpSet({date:e.target.value}));
cashOn("#cashHelpPct", "input", e => { const cs = cashOf(), p = +e.target.value; $("#cashHelpVal").textContent = `${p}% · ${camPhp(cs.price - cashSplitPart(cs, p))}`; });
cashOn("#cashHelpPct", "change", e => cashHelpSet({pct:+e.target.value}));
document.querySelectorAll('input[name="cashDelay"]').forEach(i => i.addEventListener("change", () => { cashMsg = ""; cashSet({delay:+i.value}); }));
document.querySelectorAll('input[name="camMode"]').forEach(i => i.addEventListener("change", () => camSet({mode:i.value})));
const cashLender = (k, patch) => cashSet({lenders:{...(S.cash?.lenders || {}), [k]:{...(S.cash?.lenders?.[k] || {}), ...patch}}});
const cashMixEl = $("#cashMix");
if(cashMixEl){
  cashMixEl.addEventListener("change", e => {
    const t = e.target; cashMsg = "";
    if(t.id === "cashMinLoan") cashSet({minLoan:Math.max(0, parseFloat(t.value) || 0)});
    else if(t.id && t.id.startsWith("max-")){ const k = t.id.slice(4); cashLender(k, {max:Math.max(0, Math.round((parseFloat(t.value) || 0) / 100) * 100)}); }
    else if(t.dataset && t.dataset.on){ const k = t.dataset.on, cs = cashOf(); cashSet({lenders:{...(S.cash?.lenders || {}), [k]:{...(S.cash?.lenders?.[k] || {}), on:t.checked}}}); }
  });
}
$("#camCashWrap")?.addEventListener("click", async e => {
  const t = e.target.closest("button"); if(!t) return;
  if(t.dataset.term){ const [k, tm] = t.dataset.term.split("|"), skip = (cashOf().lenders[k].skip || []).slice(), i = skip.indexOf(+tm);
    if(i >= 0) skip.splice(i, 1); else skip.push(+tm);
    cashLender(k, {skip}); }
  if(t.hasAttribute("data-cash-commit")) cashCommit();
  if(t.hasAttribute("data-cash-remove") && await sheetConfirm("Remove these loans from your ledger? Payments you marked paid go with them.", "Remove")){
    const cs = cashOf(); S.loans = S.loans.filter(x => !cs.loanIds.includes(x.id));
    S.accounts.forEach(a => { if(cs.loanIds.includes(a.loanId)) a.loanId = ""; });
    logIt("Removed the camera cash loans"); cashSet({committed:false, loanIds:[]});
  }
  if(t.hasAttribute("data-cash-dropa") && await sheetConfirm(`Remove the ${camOf().name} BillEase plan from Loans? Payments you marked paid go with it.`, "Remove")){
    const id = S.camera.loanId; S.loans = S.loans.filter(x => x.id !== id); S.accounts.forEach(a => { if(a.loanId === id) a.loanId = ""; });
    logIt(`Removed the ${camOf().name} BillEase plan from loans`); camSet({loanId:"", committed:false});
  }
  if(t.dataset.cashPct != null) cashHelpSet({pct:+t.dataset.cashPct});
  if(t.dataset.cashDelay != null){ cashMsg = ""; cashSet({delay:+t.dataset.cashDelay}); }
  if(t.dataset.cashOwn != null) cashSet({ownMax:0, ownCap:t.dataset.cashOwn === "all" ? null : +t.dataset.cashOwn});
  if(t.dataset.cashWallet){ const w = {...((S.cash && S.cash.wallets) || {})}; w[t.dataset.cashWallet] = w[t.dataset.cashWallet] === false; cashSet({wallets:w}); }
  if(t.dataset.limits) askLimits(t.dataset.limits);
  if(t.hasAttribute("data-cash-cushion")) cashSet({cushion:+t.dataset.cashCushion});
  if(t.dataset.quoteAdd) askQuote(t.dataset.quoteAdd, null);
  if(t.dataset.quoteEdit){ const q = cashOf().quotes.find(x => x.id === t.dataset.quoteEdit); if(q) askQuote(q.lender, q); }
});
