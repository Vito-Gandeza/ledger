"use strict";
// Part of Ledger. Loaded after render.js and before camera.js / cash.js, as a plain classic script.
// What-ifs: money that is not in the ledger yet (cash held somewhere unlisted, a sale, a gift) or a cost
// that is not listed yet. They are a scenario laid over the real numbers: the Camera tab's charts and weeks
// can show them, and the card says how much they change the lowest point, but they are never part of the
// verdict, the options, or the search for the best mix, so a hope can't make a plan look safe.
//
// S.whatif = {items:[{id, label, amt (+ money in, - money out), date, rep, count, on}], show}

const WI_REP = {once:"once", week:"every week", "2weeks":"every 2 weeks", month:"every month"};

function wiOf(){
  const w = S.whatif || {};
  const items = (Array.isArray(w.items) ? w.items : []).filter(x => x && x.id).map(x => ({
    id:String(x.id), label:String(x.label || "What if").slice(0, 60), amt:r2(x.amt),
    date:x.id === "quick" || !/^\d{4}-\d\d-\d\d$/.test(x.date || "") ? today() : x.date,
    rep:WI_REP[x.rep] ? x.rep : "once", count:Math.max(1, Math.min(60, Math.round(+x.count || 1))), on:x.on !== false,
  }));
  return {items, show:w.show !== false, plan:w.plan !== false};
}
const wiActive = () => wiOf().items.filter(x => x.on && x.amt !== 0);
// With "plan around these" on (the default) the what-ifs are part of the baseline the answer, the options and the
// best mix are worked out on, so extra money can mean borrowing less. Off, those stay on the real numbers.
const wiPlanOn = () => wiActive().length > 0 && wiOf().plan;
// Money from what-ifs that is in hand by the day the cash arrives can go towards the camera itself, so less is borrowed.
function wiInHand(d0){
  let t = 0;
  for(const x of wiActive()) if(x.amt > 0) for(const d of wiDates(x)){ const off = daysTo(d); if(off >= 0 && off <= d0) t += x.amt; }
  return r2(t);
}
const wiPlanBase = B => wiPlanOn() ? camBaseWith(B, wiActive()) : B;
function wiDates(x){
  const n = x.rep === "once" ? 1 : x.count, out = [];
  for(let k = 0; k < n; k++) out.push(x.rep === "month" ? addMonths(x.date, k) : x.rep === "week" ? addDays(x.date, 7 * k) : x.rep === "2weeks" ? addDays(x.date, 14 * k) : x.date);
  return out;
}
// The real baseline with the what-ifs laid over it. The original is never touched.
function camBaseWith(B, items){
  if(!items.length) return B;
  const inn = B.inn.slice(), oth = B.oth.slice(), who = B.who.map(a => a.slice());
  let liq0 = B.liq0, wiNow = 0;
  for(const x of items) for(const d of wiDates(x)){
    const off = daysTo(d); if(off < 0 || off >= inn.length) continue;
    // money that drops in today is in hand today: part of the starting balance, not of tonight's income
    if(x.amt > 0 && off === 0){ liq0 = r2(liq0 + x.amt); wiNow = r2(wiNow + x.amt); continue; }
    if(x.amt > 0) inn[off] += x.amt; else oth[off] += -x.amt;
    who[off].push({n:"What if: " + x.label, a:-x.amt});
  }
  return {...B, inn, oth, who, liq0, wiNow};
}
const wiNote = (items, plan) => `<p class="sub"><b>Including your what-ifs</b> (${items.map(x => esc(x.label)).join(", ")}). ${plan ? "The best mix and the answer count them too, so they only hold if the what-ifs happen." : "They are only shown here, never in the answer at the top or in the best mix."} Switch them off or change this in the What if card.</p>`;

const WI_QMAX = 60000;
function whatifRender(el, info){
  if(!el) return;
  // the slider is built once, so dragging it is never interrupted by a redraw
  if(!el.dataset.built){
    el.dataset.built = "1";
    el.innerHTML = `<div class="wiquick"><div class="downrow"><label class="eyebrow" for="${el.id}-q" style="margin:0">If extra money drops in right now</label>
        <input id="${el.id}-q" type="number" inputmode="numeric" min="0" step="500" data-wi-q></div>
      <input id="${el.id}-qr" type="range" min="0" max="${WI_QMAX}" step="500" aria-label="Extra money arriving today" data-wi-qr style="width:100%">
      <div class="sliderends"><span>&#8369;0</span><span>${camPhp(WI_QMAX)}</span></div></div><div class="wibody"></div>`;
  }
  const w = wiOf(), fmt = n => (n < 0 ? "−" : "+") + "₱" + Math.abs(Math.round(n)).toLocaleString("en-PH");
  const quick = w.items.find(x => x.id === "quick"), qv = quick && quick.on ? quick.amt : 0;
  const qn = el.querySelector("[data-wi-q]"), qr = el.querySelector("[data-wi-qr]");
  if(document.activeElement !== qn) qn.value = qv || "";
  if(document.activeElement !== qr) qr.value = Math.min(WI_QMAX, qv);
  const when = x => x.rep === "once" ? nice(x.date) : `${WI_REP[x.rep]} from ${nice(x.date)}, ${x.count} times`;
  const list = w.items.filter(x => x.id !== "quick");
  let sum = "";
  if(info.any){
    const a = info.real, b = info.scen, ok = b.min >= info.cushion, diff = b.min - a.min;
    sum = `<div class="wisum"><span class="pill ${ok ? "on" : b.min < 0 ? "bad" : "warn"}">${ok ? "Safe" : b.min < 0 ? "Goes negative" : "Tight"}</span>
      <span>${info.extra ? info.extra + "<br>" : ""}With these, the least you'd have is <b class="num ${b.min < 0 ? "bad" : ""}">${camPhp(b.min)}</b> on ${nice(camWhen(b.minDay))}, against ${camPhp(a.min)} without them${Math.abs(diff) >= 1 ? ` (${fmt(diff)})` : ""}.</span></div>`;
  }
  el.querySelector(".wibody").innerHTML = `${list.map(x => `<div class="row wirow">
      <label class="switch" style="margin:0"><input type="checkbox" data-wi-on="${x.id}" ${x.on ? "checked" : ""}><span class="sl" aria-hidden="true"></span><span class="sr">Include ${esc(x.label)}</span></label>
      <div class="grow"><div class="name">${esc(x.label)}</div><div class="sub">${when(x)}</div></div>
      <div class="amt num ${x.amt < 0 ? "" : "ok"}">${fmt(x.amt)}</div>
      <button type="button" class="linkbtn" data-wi-edit="${x.id}">Edit</button></div>`).join("")}
    ${sum}
    <div class="row" style="gap:10px"><button type="button" class="btn mini" data-wi-add="in">+ Money in</button><button type="button" class="btn mini" data-wi-add="out">+ Money out</button>
      </div>
    ${w.items.length ? `<div class="row wiplan"><label class="switch" style="margin:0"><input type="checkbox" data-wi-plan ${w.plan ? "checked" : ""}><span class="sl" aria-hidden="true"></span><span class="lb"><b>Plan around these</b>: the best mix and the answer count them, so you may borrow less</span></label></div>
      ${w.plan ? "" : `<div class="row"><label class="switch" style="margin:0"><input type="checkbox" data-wi-show ${w.show ? "checked" : ""}><span class="sl" aria-hidden="true"></span><span class="lb">Still show them in the charts and weeks</span></label></div>`}` : ""}
    <p class="sub camnote" style="padding-top:2px">${w.items.length ? (w.plan ? "They only help if they really happen. Switch this off to see the plan on your real numbers." : "Not counted in the best mix or the answer at the top.") : "Slide it, or add money that isn't in your wallets, or a cost that isn't listed, to see how it would change what you need to borrow."}</p>`;
}

function askWhatif(item, dir){
  const f = [
    {name:"label", label:"What is it", value:item ? item.label : "", required:1, placeholder:"e.g. Cash in my other account"},
    {name:"dir", label:"Is it", type:"select", value:item ? (item.amt < 0 ? "out" : "in") : dir, options:[{v:"in", t:"Money coming in"}, {v:"out", t:"Money going out"}]},
    {name:"amt", label:"How much", type:"number", value:item ? Math.abs(item.amt) : "", required:1},
    {name:"date", label:"On", type:"date", value:item ? item.date : today(), required:1},
    {name:"rep", label:"How often", type:"select", value:item ? item.rep : "once", options:Object.keys(WI_REP).map(k => ({v:k, t:k === "once" ? "Just once" : WI_REP[k][0].toUpperCase() + WI_REP[k].slice(1)}))},
    {name:"count", label:"How many times (if it repeats)", type:"number", value:item ? item.count : 4},
  ];
  if(item) f.del = "Delete this what-if?";
  ask(item ? "Edit what-if" : (dir === "out" ? "A cost that isn't listed" : "Money that isn't listed"), f, (v, d) => {
    const items = wiOf().items.slice();
    if(v === "del"){ wiSave(items.filter(x => x.id !== item.id)); return; }
    if(v !== "ok") return;
    const amt = r2(Math.abs(d.amt)); if(!(amt > 0)) return;
    const ni = {id:item ? item.id : uid(), label:d.label.trim() || "What if", amt:d.dir === "out" ? -amt : amt, date:d.date || today(), rep:d.rep, count:Math.max(1, Math.round(+d.count || 1)), on:item ? item.on : true};
    const i = item ? items.findIndex(x => x.id === item.id) : -1;
    if(i >= 0) items[i] = ni; else items.push(ni);
    wiSave(items);
  });
}
function wiSave(items, show, plan){ const cur = wiOf(); S.whatif = {items, show:show === undefined ? cur.show : show, plan:plan === undefined ? cur.plan : plan}; render(); }
// the slider: extra money arriving today. Redrawn softly while dragging, saved when you pause.
let wiT = 0;
function wiQuick(v){
  v = Math.max(0, Math.round((+v || 0) / 100) * 100);
  const items = wiOf().items.filter(x => x.id !== "quick");
  if(v > 0) items.unshift({id:"quick", label:"Extra money today", amt:v, date:today(), rep:"once", count:1, on:true});
  S.whatif = {items, show:true, plan:wiOf().plan};
  renderCamera(); renderCash();
  clearTimeout(wiT); wiT = setTimeout(() => { save(); renderSyncBtn(); queuePush(); pushHistory(); }, 350);
}

document.addEventListener("click", e => {
  const t = e.target.closest("[data-wi-add],[data-wi-edit]"); if(!t) return;
  if(t.dataset.wiAdd) askWhatif(null, t.dataset.wiAdd);
  else { const it = wiOf().items.find(x => x.id === t.dataset.wiEdit); if(it) askWhatif(it); }
});
document.addEventListener("input", e => { if(e.target.matches && e.target.matches("[data-wi-qr]")) wiQuick(e.target.value); });
document.addEventListener("change", e => {
  const t = e.target;
  if(t.matches && t.matches("[data-wi-q]")){ wiQuick(t.value); return; }
  if(t.dataset && t.dataset.wiOn){ wiSave(wiOf().items.map(x => x.id === t.dataset.wiOn ? {...x, on:t.checked} : x)); }
  else if(t.dataset && t.hasAttribute("data-wi-show")) wiSave(wiOf().items, t.checked);
  else if(t.dataset && t.hasAttribute("data-wi-plan")) wiSave(wiOf().items, undefined, t.checked);
});
