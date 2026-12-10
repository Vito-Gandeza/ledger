"use strict";
// Part of Ledger. Loaded as a plain classic script in index.html, in order:
// data -> render -> app. No modules and no build step, so the file still opens from disk.

const PESO = "₱";
const $ = s => document.querySelector(s);
const money = n => PESO + (n<0?"-":"") + Math.abs(n).toLocaleString("en-PH",{minimumFractionDigits:2,maximumFractionDigits:2});
const r2 = n => Math.round((Number(n)||0)*100)/100;
const uid = () => Math.random().toString(36).slice(2,9);
const esc = s => String(s).replace(/[&<>"]/g, c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));

// Local calendar date. toISOString() would shift PH (UTC+8) back a day before 8am.
const iso = d => `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`;
const today = () => iso(new Date());
const daysTo = d => Math.round((new Date(d+"T00:00:00") - new Date(today()+"T00:00:00"))/864e5);
const nice = d => new Date(d+"T00:00:00").toLocaleDateString("en-PH",{month:"short",day:"2-digit"});
const niceY = d => new Date(d+"T00:00:00").toLocaleDateString("en-PH",{month:"short",day:"2-digit",year:"numeric"});
const monthName = d => new Date(d+"T00:00:00").toLocaleDateString("en-PH",{month:"long",year:"numeric"});

const addDays = (s,n) => { const d=new Date(s+"T00:00:00"); d.setDate(d.getDate()+n); return iso(d); };
// Clamps to end of month: Jan 31 + 1 month = Feb 28, not Mar 3.
function addMonths(s,n){
  const d = new Date(s+"T00:00:00"), day = d.getDate();
  d.setDate(1); d.setMonth(d.getMonth()+n);
  d.setDate(Math.min(day, new Date(d.getFullYear(), d.getMonth()+1, 0).getDate()));
  return iso(d);
}
const dayOf = (s,day) => s.slice(0,8) + String(day).padStart(2,"0");

function gen(start, count, freq, amount){
  const out = []; let d = start;
  for(let i=0;i<count;i++){
    out.push({due:d, amount:r2(amount), paid:false});
    d = freq==="month" ? addMonths(d,1) : addDays(d, freq==="2weeks"?14:7);
  }
  return out;
}
// Credit-card cycle: a purchase on or after the statement day lands on NEXT month's statement.
// Buy Aug 05 (sDay 9) -> billed Aug 09, due Aug 19. Buy Aug 11 -> billed Sep 09, due Sep 19.
// A due day at or before the statement day falls in the month after (billed 25th, due 5th).
// Days past a month's end are its last day: billed on the 31st is the 28th in February.
function cycleFor(date, sDay, dDay){
  const lastDay = m => new Date(+m.slice(0,4), +m.slice(5,7), 0).getDate();
  const on = (m, d) => dayOf(m, Math.min(d, lastDay(m)));
  let m = date.slice(0,7) + "-01";
  if(+date.slice(8,10) >= Math.min(sDay, lastDay(m))) m = addMonths(m,1);
  return {stmt: on(m, sDay), due: on(dDay > sDay ? m : addMonths(m,1), dDay)};
}
// A card's statements are derived from its purchases, so they can never drift apart.
// ---------- what a loan costs ----------
// Everything the schedule asks of you, including money already handed over on part-paid
// instalments, which otherwise vanishes from the row once the remainder shrinks.
const loanScheduled = L => r2((L.items||[]).reduce((s,i)=>s + i.amount + (i.partPaid||0), 0));
// Interest needs the amount actually received: a schedule alone cannot tell interest from
// principal. A loan from a person is interest-free, so it always costs nothing extra.
function loanCost(L){
  const total = loanScheduled(L);
  if(L.fromPerson) return {total, principal:total, interest:0, markup:0, apr:0};
  const principal = r2(L.principal);
  if(!(principal > 0) || !(total > 0)) return null;
  const interest = r2(total - principal);
  return {total, principal, interest, markup: interest / principal * 100, apr: loanAPR(L, principal)};
}
// Effective yearly rate: the rate at which the repayments are worth exactly what you were
// given. A markup on its own hides time — 5% over a month and 5% over a year are very
// different loans. Assumes the money arrived one payment period before the first due date,
// which is how instalment lenders schedule it.
function loanAPR(L, principal){
  const items = (L.items||[]).filter(i => i.amount + (i.partPaid||0) > 0);
  if(!items.length) return null;
  const first = items.map(i=>i.due).sort()[0];
  const t0 = L.freq==="month" ? addMonths(first,-1) : addDays(first, L.freq==="2weeks" ? -14 : -7);
  const base = new Date(t0+"T00:00:00");
  const flows = items.map(i => ({amt: i.amount + (i.partPaid||0),
    yrs: (new Date(i.due+"T00:00:00") - base) / 864e5 / 365}));
  // Present value grows with the rate, so bisect for where it meets what you received.
  const npv = a => principal - flows.reduce((s,f)=>s + f.amt / Math.pow(1+a, f.yrs), 0);
  let lo = -0.9999, hi = 1e6;
  if(!(npv(lo) < 0 && npv(hi) > 0)) return null;
  for(let k=0; k<200; k++){ const mid = (lo+hi)/2; if(npv(mid) > 0) hi = mid; else lo = mid; }
  return (lo+hi) / 2 * 100;
}

function rebuildCard(L){
  // Carry the whole previous row forward, not just its paid flag — it also holds where the
  // payment came from, which is what lets "mark unpaid" put the money back.
  const prev = Object.fromEntries((L.items||[]).flatMap(i=>[[i.due, i], ...(i.stmt ? [["s"+i.stmt, i]] : [])]));
  const by = new Map();
  for(const p of L.purchases){
    const c = cycleFor(p.date, L.sDay, L.dDay);
    if(!by.has(c.due)){
      const was = prev[c.due] || prev["s"+c.stmt];
      by.set(c.due, {due:c.due, stmt:c.stmt, amount:0, paid:!!was?.paid,
        ...(was?.paidFrom ? {paidFrom:was.paidFrom, paidAmt:r2(was.paidAmt)} : {}),
        ...(was?.carryId  ? {carryId:was.carryId} : {})});
    }
    by.get(c.due).amount = r2(by.get(c.due).amount + p.amount);
  }
  L.items = [...by.values()].filter(i=>i.amount!==0).sort((a,b)=> a.due<b.due?-1:1);
  return L;
}
const isCard = L => L.freq === "card";
const purchasesIn = (L,due) => L.purchases.filter(p=>cycleFor(p.date,L.sDay,L.dDay).due===due)
                                          .sort((a,b)=> a.date<b.date?-1:1);
const outstanding = L => r2(unpaid(L).reduce((s,i)=>s+i.amount,0));
const available = L => r2(L.limit - outstanding(L));

const COLORS = ["#5b9dff","#3ecf9a","#e0a44f","#ff6b60","#b38cff","#4fd1e0"];

// A starting colour per provider so a new card is not born grey. These are eyeballed
// approximations, not official brand values — every one is editable per card and per
// wallet, and anything not listed falls back to a stable colour derived from the name.
const BRAND_HINT = {
  atome:"#f0355f", gotyme:"#f5b301", gcash:"#1f7aec", maya:"#18e08b",
  billease:"#f2761b", seabank:"#f5502d", unionbank:"#ef7622", bpi:"#b3131f", landbank:"#0f7a3d",
};
function brandOf(x){
  if(x?.brand) return x.brand;
  const key = String(x?.provider || x?.name || "").toLowerCase().replace(/[^a-z]/g,"");
  for(const k in BRAND_HINT) if(key.includes(k)) return BRAND_HINT[k];
  let h = 0; for(const ch of key) h = (h*31 + ch.charCodeAt(0)) % 360;
  return `hsl(${h} 58% 45%)`;
}
// Logos ride along inside the synced JSON, so they are downscaled hard before storage.
function shrinkImage(file, max){
  return new Promise((res,rej)=>{
    const img = new Image(), url = URL.createObjectURL(file);
    img.onload = ()=>{
      URL.revokeObjectURL(url);
      const k = Math.min(1, max / Math.max(img.width, img.height));
      const c = document.createElement("canvas");
      c.width = Math.max(1, Math.round(img.width*k)); c.height = Math.max(1, Math.round(img.height*k));
      c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
      res(c.toDataURL("image/webp", .82));
    };
    img.onerror = ()=>{ URL.revokeObjectURL(url); rej(new Error("could not read that image")); };
    img.src = url;
  });
}
// 1st, 2nd, 3rd, 4th … 11th/12th/13th are the exceptions.
const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;
function ord(n){
  const v = Math.abs(Number(n) || 0);
  const suffix = (v % 100 >= 11 && v % 100 <= 13) ? "th"
    : ["th","st","nd","rd"][v % 10] || "th";
  return v + suffix;
}
const brandMark = (x, fallback) => x?.logo
  ? `<img class="mark" src="${esc(x.logo)}" alt="">`
  : `<span class="mark txt">${esc(fallback)}</span>`;
const colorOf = L => COLORS[Math.max(0,S.loans.findIndex(x=>x.id===L.id)) % COLORS.length];

// ---------- data ----------
const DATA_V = 7;
// A debt linked to a non-card purchase stores this in place of a card id.
const BUYS_ID = "buys";
const blank = () => ({v:DATA_V, accounts:[], loans:[], log:[], wish:[], owed:[], people:[], buys:[], me:null});

function starter(){
  const main = uid();
  return {v:DATA_V, accounts:[
    {id:main,  parent:null, name:"GoTyme Main",  kind:"gotyme", bal:0, loanId:""},
    {id:uid(), parent:main, name:"Myself",       kind:"gotyme", bal:0, loanId:"income"},
    {id:uid(), parent:null, name:"GCash",        kind:"gcash",  bal:0, loanId:""},
    {id:uid(), parent:null, name:"Cash on hand", kind:"cash",   bal:0, loanId:""},
  ], loans:[], log:[], wish:[], owed:[], people:[], buys:[], me:null};
}

// Fictional numbers, purely so a first-time visitor can see how the pieces fit.
function demoData(){
  const main=uid(), a=uid(), b=uid(), card=uid(), pur=uid(), sam=uid(), alex=uid(), bm=uid();
  return {v:DATA_V, accounts:[
    {id:main,  parent:null, name:"Main bank",    kind:"gotyme", bal:250,  loanId:""},
    {id:uid(), parent:main, name:"Myself",       kind:"gotyme", bal:2000, loanId:"income"},
    {id:uid(), parent:main, name:"Groceries plan", kind:"gotyme", bal:300, loanId:a},
    {id:uid(), parent:main, name:"Laptop plan",  kind:"gotyme", bal:0,    loanId:b},
    {id:uid(), parent:main, name:"Card",         kind:"gotyme", bal:0,    loanId:card},
    {id:uid(), parent:null, name:"E-wallet",     kind:"gcash",  bal:420,  loanId:""},
    {id:uid(), parent:null, name:"Cash on hand", kind:"cash",   bal:180,  loanId:""},
  ], loans:[
    {id:a, provider:"Instalment", label:"Groceries plan", ref:"#DEMO-1", freq:"week",
     items: gen(addDays(today(),3), 10, "week", 65)},
    {id:b, provider:"Instalment", label:"Laptop plan", ref:"#DEMO-2", freq:"2weeks",
     items: gen(addDays(today(),10), 4, "2weeks", 1250)},
    rebuildCard({id:card, provider:"Card", label:"Credit card", ref:"", freq:"card",
     limit:8000, sDay:9, dDay:19, items:[],
     purchases:[{id:pur, date:addDays(today(),-2), label:"Subscription", amount:1410.39}]}),
  ], log:[], allowance:{weekday:new Date().getDay(), amount:2500, lastAdded:today()},
  people:[{id:sam, name:"Sam", brand:"#b38cff"}, {id:alex, name:"Alex", brand:"#4fd1e0"}],
  owed:[{id:uid(), personId:sam, amount:0, share:0.5, note:"", loanId:card, purchaseId:pur, settled:false},
        {id:uid(), personId:alex, amount:400, note:"Lunch", loanId:"", purchaseId:"", settled:false},
        {id:uid(), personId:alex, amount:250, note:"Concert ticket", loanId:"", purchaseId:"", settled:false},
        {id:uid(), personId:alex, amount:0, share:0.5, note:"", loanId:BUYS_ID, purchaseId:bm, settled:false}],
  buys:[{id:bm, date:addDays(today(),-1), label:"Banh mi", amount:398, via:"GCash"},
        {id:uid(), date:addDays(today(),-4), label:"Groceries", amount:1250, via:"Cash"}],
  wish:[
    {id:uid(), name:"Mechanical keyboard", cost:4800, brand:"#2997ff", logo:""},
    {id:uid(), name:"Weekend trip", cost:12000, brand:"#3ecf9a", logo:""},
  ]};
}

// Saved data survives upgrades — balances you already edited are never overwritten.
// Every field is coerced to its expected type: a corrupted or hand-edited backup should
// degrade to sane defaults, never poison the render pipeline with undefined/NaN.
function migrate(s){
  if(!s || typeof s !== "object") s = {};
  if(!Array.isArray(s.accounts)) s.accounts = [];
  if(!Array.isArray(s.loans))    s.loans = [];
  if(!Array.isArray(s.log))      s.log = [];
  // People who owe you money. A debt points at a profile rather than carrying a name, so
  // renaming someone or giving them a colour happens once instead of per debt.
  s.people = Array.isArray(s.people) ? s.people.filter(x => x && typeof x === "object" && x.id).map(x => ({
    ...x, name:String(x.name ?? "Someone"), brand: typeof x.brand === "string" ? x.brand : "",
  })) : [];
  // An amount and a description are only stored for debts that are NOT on a card; a linked
  // one reads both straight off the purchase, so the two can never drift apart.
  s.owed = Array.isArray(s.owed) ? s.owed.filter(o => o && typeof o === "object" && o.id).map(o => ({
    ...o, amount:r2(o.amount),
    note: typeof o.note === "string" ? o.note : "",
    // Their share of a linked purchase: 1 is the whole thing, 0.5 half, and 0 means the
    // amount is kept explicitly instead. Absent on older data, which predates splitting
    // and therefore always meant the whole purchase.
    share: Number.isFinite(+o.share) ? +o.share : 1,
    personId:   typeof o.personId   === "string" ? o.personId   : "",
    loanId:     typeof o.loanId     === "string" ? o.loanId     : "",
    purchaseId: typeof o.purchaseId === "string" ? o.purchaseId : "",
    settled: !!o.settled,
  })) : [];
  // Older data stored the name on the debt itself; promote each distinct name to a profile.
  // This also catches a debt whose profile has since been deleted.
  const pids = new Set(s.people.map(x => x.id));
  for(const o of s.owed){
    if(o.personId && pids.has(o.personId)) continue;
    const nm = String(o.who || "Someone").trim() || "Someone";
    let who = s.people.find(x => x.name.toLowerCase() === nm.toLowerCase());
    if(!who){ who = {id:uid(), name:nm, brand:""}; s.people.push(who); pids.add(who.id); }
    o.personId = who.id;
  }
  for(const o of s.owed){ delete o.who; delete o.due; }

  // Progress on a wish is measured against every wallet, so it carries no balance of its
  // own — only what it costs and what somebody else is putting toward it.
  s.wish = Array.isArray(s.wish) ? s.wish.filter(w => w && typeof w === "object" && w.id).map(w => ({
    ...w, name:String(w.name ?? "Untitled"), cost:r2(w.cost),
    // Clamped: a negative or over-100 figure would invert the target or turn it into a refund.
    helpPct: Math.min(100, Math.max(0, r2(w.helpPct) || 0)),
    brand: typeof w.brand === "string" ? w.brand : "",
    logo:  typeof w.logo  === "string" ? w.logo  : "",
  })) : [];
  s.accounts = s.accounts.filter(a=>a && typeof a==="object" && a.id).map(a=>({
    ...a, name:String(a.name ?? "Untitled"), bal:r2(a.bal),
    parent:a.parent || null, loanId:a.loanId ?? "", kind:a.kind || "gotyme",
    brand: typeof a.brand === "string" ? a.brand : "",
    logo: typeof a.logo === "string" ? a.logo : "",
  }));
  // An orphan (parent id pointing at a deleted account) would vanish from the UI entirely,
  // since it is neither a parent nor anyone's child. Promote it to top level instead.
  const ids = new Set(s.accounts.map(a=>a.id));
  for(const a of s.accounts) if(a.parent && !ids.has(a.parent)) a.parent = null;
  for(const w of s.wish) if(w.accId && !ids.has(w.accId)) w.accId = "";
  // Things you paid for outside any card — cash, e-wallet, a transfer. A record only: wallet
  // balances are kept by hand, so these never move money. They exist so a debt can point at
  // a real purchase and take its amount, description and split from it, as card ones do.
  s.buys = Array.isArray(s.buys) ? s.buys.filter(b => b && typeof b === "object" && b.id).map(b => ({
    ...b, label:String(b.label ?? "Purchase"), amount:r2(b.amount),
    date: typeof b.date === "string" && b.date ? b.date : iso(new Date()),
    via:  typeof b.via  === "string" ? b.via : "",
  })) : [];
  // Your own payment QR, kept as the decoded text rather than an image: a few hundred bytes
  // that sync everywhere, and redrawn cleanly whenever a summary image is made.
  s.me = s.me && typeof s.me === "object" && typeof s.me.qr === "string" && s.me.qr
    ? {qr:s.me.qr, name: typeof s.me.name === "string" ? s.me.name : ""} : null;
  // A purchase that has since been deleted must not leave a dangling link behind.
  for(const o of s.owed){
    if(!o.purchaseId) continue;
    const ok = o.loanId === BUYS_ID
      ? s.buys.some(b => b.id === o.purchaseId)
      : (L => L && isCard(L) && (L.purchases||[]).some(pp => pp.id === o.purchaseId))(s.loans.find(x => x.id === o.loanId));
    if(!ok){ o.loanId = ""; o.purchaseId = ""; }
  }
  s.loans = s.loans.filter(L => L && typeof L === "object" && L.id);
  for(const L of s.loans){
    if(typeof L.brand !== "string") L.brand = "";
    if(typeof L.logo !== "string") L.logo = "";
    if(isCard(L)){
      if(!Array.isArray(L.purchases)) L.purchases = [];
      // Amounts come back from JSON as whatever was in the file; an un-coerced string or
      // null here turns every derived statement total into NaN.
      // A carried remainder is a balance moved between statements, not new spending.
      // Older data only marks it by its label, so recognise that too.
      L.purchases = L.purchases.filter(x => x && x.id).map(x => ({...x, amount:r2(x.amount),
        carry: !!x.carry || /^Carried from /.test(String(x.label || ""))}));
      L.sDay = +L.sDay || 9; L.dDay = +L.dDay || 19; L.limit = r2(L.limit); rebuildCard(L);
    } else {
      L.items = Array.isArray(L.items)
        ? L.items.filter(i => i && i.due).map(i => ({...i, amount:r2(i.amount), paid:!!i.paid,
            ...(i.partPaid ? {partPaid:r2(i.partPaid)} : {})}))
        : [];
      L.fromPerson = !!L.fromPerson;          // lent by a person: interest-free by definition
      L.principal = r2(L.principal) || 0;     // what you actually received; 0 = not given
    }
  }
  s.assumePaid = !!s.assumePaid;
  // Saved before automatic allowances existed: an allowance that never misses should not need
  // confirming, so it becomes automatic once. This week's is assumed to be in the balance already
  // (that is what confirming it meant), so nothing is added twice.
  const hadAuto = !!s.allowance && typeof s.allowance === "object" && "auto" in s.allowance;
  s.allowance = normAllowance(s.allowance);
  if(s.allowance && !hadAuto){
    s.allowance.auto = true;
    const latest = allowanceDateFor(s.allowance.weekday);
    if((s.allowance.lastAdded || "") < latest) s.allowance.lastAdded = latest;
  }
  s.camera = s.camera && typeof s.camera === "object" && !Array.isArray(s.camera) ? {...s.camera} : null;
  s.cash = s.cash && typeof s.cash === "object" && !Array.isArray(s.cash) ? {...s.cash} : null;
  s.whatif = s.whatif && typeof s.whatif === "object" && !Array.isArray(s.whatif) ? {...s.whatif} : null;
  s.v = DATA_V;
  return s;
}

// S.allowance = {weekday:0-6 (Sun=0), amount, lastAdded:"YYYY-MM-DD"|""} | null
const WEEKDAYS = ["Sunday","Monday","Tuesday","Wednesday","Thursday","Friday","Saturday"];
// Anything partial, out-of-range, or non-numeric collapses to null (= "no schedule"),
// so downstream math can trust weekday is 0-6 and amount is a real number.
function normAllowance(a){
  if(!a || typeof a !== "object") return null;
  const weekday = Number(a.weekday), amount = r2(a.amount);
  if(!Number.isInteger(weekday) || weekday < 0 || weekday > 6) return null;
  if(!Number.isFinite(amount) || amount <= 0) return null;
  return {weekday, amount, lastAdded: typeof a.lastAdded === "string" ? a.lastAdded : "", auto: !!a.auto};
}
// One place that changes the allowance, for the wallet dialog and the Camera tab alike.
// A new schedule set mid-week must not immediately offer the occurrence that already passed:
// that money is either in the balance already or was never coming. Turning auto on, or moving
// the day, works the same way: it starts with the NEXT allowance, so nothing is added twice.
function applyAllowance(x){
  const was = S.allowance;
  const next = normAllowance({weekday:x.weekday, amount:x.amount, auto:x.auto, lastAdded:was?.lastAdded || ""});
  if(!next){ if(was){ S.allowance = null; logIt("Allowance schedule cleared"); } return; }
  const prev = allowanceDateFor(next.weekday);
  if(!was){ if(prev !== today() || next.auto) next.lastAdded = prev; }
  else if(next.auto && (!was.auto || was.weekday !== next.weekday)) next.lastAdded = prev;
  S.allowance = next;
  logIt(`Allowance set: ${money(next.amount)} every ${WEEKDAYS[next.weekday]}${next.auto ? ", added automatically" : ""}`);
}
// When the allowance never misses, nobody should have to confirm it. Each date that has passed
// since the last one is added to the allowance wallet, once. Runs once per day and again
// whenever a synced copy replaces this one, and at most 8 missed weeks are caught up at a time.
let autoDay = "";
function runAutoAllowance(){
  if(autoDay === today()) return;
  autoDay = today();
  const a = S.allowance, acc = incomeAcc();
  if(!a || !a.auto || !acc) return;
  const last = lastAllowanceDate();
  if(!a.lastAdded){ a.lastAdded = last; return; }
  const dates = [];
  for(let day = last; day > a.lastAdded && dates.length < 8; day = addDays(day, -7)) dates.push(day);
  if(!dates.length) return;
  const sum = r2(a.amount * dates.length);
  acc.bal = r2(acc.bal + sum); a.lastAdded = last;
  logIt(`Allowance added automatically: ${money(sum)}${dates.length > 1 ? ` for ${dates.length} weeks` : ""} to ${acc.name}`);
}
// The most recent scheduled allowance date on or before today — "this week's" allowance.
// Returns today itself when today is the scheduled weekday.
const allowanceDateFor = wd => addDays(today(), -(((new Date().getDay() - wd) + 7) % 7));
function lastAllowanceDate(){ return S.allowance ? allowanceDateFor(S.allowance.weekday) : null; }
// Has the allowance for the current week already been added to the balances?
// lastAdded is a plain YYYY-MM-DD, so a string compare is a date compare.
function allowanceClaimed(){
  const d = lastAllowanceDate();
  return !!d && (S.allowance.lastAdded || "") >= d;
}
// Claimable whenever this week's allowance has not been added yet — not only on the day
// itself. Missing the exact weekday used to make the prompt vanish for a whole week.
function isAllowanceDay(){ return !!S.allowance && !allowanceClaimed(); }
// Days until the next scheduled allowance — the window "safe to spend" and the weekly
// outlook both use. No schedule set = a plain 7-day week, same idea without the exact date.
function daysUntilAllowance(){
  if(!S.allowance) return 7;
  const delta = (S.allowance.weekday - new Date().getDay() + 7) % 7;
  return delta === 0 ? 7 : delta; // today IS allowance day: the relevant horizon is the week starting now
}

// ?demo opens the demo ledger without reading or writing this browser's saved data or the cloud.
const DEMO = /[?&]demo\b/.test(location.search);
let S = load();
function load(){
  if(DEMO) return demoData();
  try{ const raw = localStorage.getItem("ledger");
       if(raw) return migrate(JSON.parse(raw)); }
  catch(e){ console.warn("unreadable save, starting blank", e); }
  return blank();
}
const save = () => { if(DEMO) return; try{ localStorage.setItem("ledger", JSON.stringify(S)); }
                     catch(e){ console.warn("could not save", e); } };

// ---------- cloud sync ----------
// The sync code is a random UUID generated on-device — it never touches any
// server until you paste it into a second device. It is the sole credential:
// the database has no table listing or auth, only "give the exact code back".
const SUPA_URL = "https://fzdaszlzelrtsrzffpnm.supabase.co";
const SUPA_KEY = "sb_publishable_L3ygAIqbM71V1Hnm_c56xQ_MlQW_oTH";
const syncCode = () => DEMO ? "" : localStorage.getItem("syncCode") || "";
const rpc = (fn, body, keepalive) => fetch(`${SUPA_URL}/rest/v1/rpc/${fn}`, {
  method:"POST", keepalive:!!keepalive,
  headers:{ "content-type":"application/json", apikey:SUPA_KEY, authorization:`Bearer ${SUPA_KEY}` },
  body: JSON.stringify(body),
}).then(r=>{ if(!r.ok) throw new Error("sync request failed ("+r.status+")"); return r.json(); });

let syncTimer = null;
// Nothing may be pushed until a pull has succeeded: a copy that has not seen the cloud could
// be days old, and pushing it would overwrite whatever the other device did since.
let syncReady = false, syncBusy = false;
function setSyncNote(t){ const el = $("#syncNote"); if(el) el.textContent = t; }

// "What was last in sync" is a fingerprint of the JSON, kept across reloads, so a reload with
// nothing new sends nothing, and an edit that never reached the cloud is still known about.
const fp = str => { let h = 0x811c9dc5; for(let i = 0; i < str.length; i++){ h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(36); };
const unsent = () => fp(JSON.stringify(S)) !== localStorage.getItem("syncHash");
const markSynced = json => localStorage.setItem("syncHash", fp(json));

async function pushCloud(keepalive){
  const code = syncCode(); if(!code || !syncReady) return;
  const json = JSON.stringify(S);
  setSyncNote("Syncing…");
  try{
    const stamp = await rpc("ledger_push", { p_code:code, p_data:S }, keepalive && json.length < 60000);
    localStorage.setItem("syncStamp", stamp); markSynced(json);
    setSyncNote("Synced just now");
  } catch(e){ console.warn(e); setSyncNote("Not synced yet — will send when back online"); }
}
// Waits for a clean, settled frame before a big DOM rewrite lands — mutating mid
// momentum-scroll is what was producing the smeared/ghosted text on iPhone.
const renderNextFrame = ()=> requestAnimationFrame(()=> requestAnimationFrame(render));

// What to do with the cloud copy. stamp: when we last saw it. unsentHere: edits this device
// has not sent. Both sides changed is a conflict: the cloud wins, this device's copy is kept aside.
function syncPlan(row, stamp, unsentHere){
  if(!row) return "push";                                   // a fresh code with nothing on it
  if(row.updated_at === stamp) return unsentHere ? "push" : "keep";
  return unsentHere ? "conflict" : "adopt";
}
// Runs on boot, whenever the app comes back to the screen, and when the connection returns.
// Last-write-wins between one person's devices, but never blind: it looks before it writes.
async function bootSync(){
  const code = syncCode(); if(!code){ syncReady = true; return; }
  if(syncBusy) return; syncBusy = true;
  setSyncNote("Checking sync…");
  try{
    const row = await pullCloud(code);
    // First run after this check was added: there is no fingerprint yet, so nothing here can be
    // told apart as unsent. Treat this copy as the synced one rather than cry conflict.
    if(localStorage.getItem("syncHash") === null) markSynced(JSON.stringify(S));
    const plan = syncPlan(row, localStorage.getItem("syncStamp"), unsent());
    syncReady = true;
    if(plan === "adopt" || plan === "conflict"){
      if(plan === "conflict") localStorage.setItem("ledgerConflict", JSON.stringify(S));
      S = migrate(row.data); localStorage.setItem("syncStamp", row.updated_at); markSynced(JSON.stringify(S));
      // the undo history belongs to the copy that was just replaced
      undoStack = []; autoDay = "";
      renderNextFrame();
      if(plan === "conflict") setTimeout(() => window.toast?.("Your other device changed things while this one had unsent edits. Showing the newer copy.",
        {ms:12000, action:{label:"Use this device's", run:restoreConflict}}), 600);
      else setSyncNote("Updated from your other device");
    } else {
      if(plan === "push") await pushCloud();
      setSyncNote("Synced across your devices");
    }
  } catch(e){
    console.warn("sync check failed", e);
    setSyncNote("Offline — changes are kept here and sent later");
  } finally { syncBusy = false; }
}
function restoreConflict(){
  const raw = localStorage.getItem("ledgerConflict"); if(!raw) return;
  S = migrate(JSON.parse(raw)); localStorage.removeItem("ledgerConflict");
  logIt("Kept this device's version over the other device's"); render();
}
// Debounced: typing several edits in a row should send one request, not one per keystroke.
// Nothing is sent when nothing changed since the last sync.
function queuePush(){
  if(!syncCode() || !syncReady || !unsent()) return;
  clearTimeout(syncTimer);
  syncTimer = setTimeout(pushCloud, 1200);
}
if(!DEMO){
  // Closing or hiding the app must not strand an edit still waiting out the debounce.
  const flush = () => { if(syncTimer){ clearTimeout(syncTimer); syncTimer = null; pushCloud(true); } };
  addEventListener("pagehide", flush);
  document.addEventListener("visibilitychange", () => {
    if(document.visibilityState === "hidden") flush();
    else if(syncCode()) bootSync();          // back on screen: someone may have changed things elsewhere
  });
  addEventListener("online", () => { if(syncCode()) bootSync(); });
  // Another tab of this app saved: take its copy, or the next edit here would overwrite it.
  addEventListener("storage", e => {
    if(e.key !== "ledger" || !e.newValue) return;
    try{ S = migrate(JSON.parse(e.newValue)); undoStack = []; renderNextFrame(); }catch(err){}
  });
}
async function pullCloud(code){
  const [row] = await rpc("ledger_pull", { p_code:code });
  return row || null; // null = a fresh code with nothing saved to it yet
}
async function setupSync(){
  const has = syncCode();
  ask(has ? "Sync code" : "Turn on sync", [
    {name:"code", label: has ? "This device's code — enter it on another device to link them"
                              : "Paste a code from another device, or leave blank to generate a new one",
     value: has}], async (v,d)=>{
    if(v!=="ok") return;
    if(has && d.code===has) return; // unchanged
    let code = (d.code||"").trim();
    if(code && !/^[0-9a-f-]{36}$/i.test(code)) return alert("That does not look like a sync code.");
    if(!code){ code = crypto.randomUUID(); localStorage.setItem("syncCode", code); syncReady = true; await pushCloud(); return renderSyncBtn(); }
    setSyncNote("Connecting…");
    try{
      const row = await pullCloud(code);
      localStorage.setItem("syncCode", code); syncReady = true;
      if(row){ localStorage.setItem("syncStamp", row.updated_at);
        S = migrate(row.data); markSynced(JSON.stringify(S)); undoStack = []; autoDay = ""; renderNextFrame(); }
      else await pushCloud(); // brand-new code with nothing on it yet: seed it with what's here
      renderSyncBtn();
    } catch(e){ alert("Could not reach sync: "+e.message); }
  });
}
function renderSyncBtn(){
  const b = $("#syncBtn"); if(!b) return;
  const has = syncCode();
  b.textContent = has ? "Synced ⇄" : "Set up sync";
  const b2 = $("#syncBtn2"); if(b2) b2.textContent = has ? "Synced ⇄" : "Set up sync";
  setSyncNote(has ? "Synced across your devices" : "Stored only in this browser");
}

// The funding window, read off the segmented control.
const horizon = () => Number(document.querySelector('input[name="hz"]:checked')?.value) || 14;

const acc = id => S.accounts.find(a=>a.id===id);
const loan = id => S.loans.find(L=>L.id===id);
const parents = () => S.accounts.filter(a=>!a.parent);
const kidsOf = id => S.accounts.filter(a=>a.parent===id);
const mainAcc = () => S.accounts.find(a=>a.kind==="gotyme" && !a.parent) || parents()[0];
const envelopes = () => kidsOf(mainAcc()?.id).filter(a=>a.loanId && a.loanId!=="income");
const incomeAcc = () => S.accounts.find(a=>a.loanId==="income") || mainAcc();
const groupTotal = a => r2(a.bal + kidsOf(a.id).reduce((s,k)=>s+k.bal,0));
const envelopeFor = loanId => S.accounts.find(a=>a.loanId===loanId);
const unpaid = L => (L.items||[]).filter(i=>!i.paid);
const LOG_MAX = 600;
const logIt = t => { S.log.unshift({id:uid(), t, when:new Date().toISOString()}); S.log = S.log.slice(0,LOG_MAX); window.sfx?.log(t); };

function dues(days, L){
  const out = [];
  for(const x of (L?[L]:S.loans)) for(const it of (x.items||[]))
    if(!it.paid && daysTo(it.due) <= days) out.push({L:x, it});
  return out.sort((a,b)=> a.it.due < b.it.due ? -1 : 1);
}

// How far this envelope's balance stretches down its own schedule.
function coverage(env){
  const L = loan(env.loanId); if(!L) return null;
  let bal = env.bal, n = 0, through = null;
  for(const it of unpaid(L)){
    if(bal + 1e-9 >= it.amount){ bal = r2(bal - it.amount); n++; through = it.due; }
    else return {n, through, shortNext:r2(it.amount-bal), nextDue:it.due, done:false};
  }
  return {n, through, shortNext:0, nextDue:null, done:true};
}

// One line telling you exactly how far this envelope goes and what closes the gap.
function covText(env){
  const L = loan(env.loanId);
  if(!L) return `<span class="dim">not linked to a loan</span>`;
  const left = unpaid(L), n = left.length;
  if(!n) return `<span class="ok">${esc(L.label)} is fully paid off</span>`;
  const total = r2(left.reduce((s,i)=>s+i.amount,0));
  const c = coverage(env), gap = r2(total - env.bal);
  if(c.done) return `<span class="ok">Covers ${n}/${n} — all funded</span>`
    + (env.bal>total ? ` <span class="dim">· ${money(r2(env.bal-total))} spare</span>` : "");
  const all = `<span class="warn">${money(gap)} more covers all ${n}</span>`;
  return c.n
    ? `Covers <b>${c.n}/${n}</b> · ${all}`
    : `<span class="bad">Covers 0/${n}</span> · ${money(c.shortNext)} short for ${nice(c.nextDue)} · ${all}`;
}

// Top up each envelope to cover its own dues in the window. Pull from Myself, then the main wallet.
function fundingPlan(days){
  const srcs = [incomeAcc(), mainAcc()].filter((a,i,arr)=>a && arr.indexOf(a)===i);
  const pool = r2(srcs.reduce((s,a)=>s+a.bal,0));
  const rows = [];
  for(const env of envelopes()){
    const need = r2(dues(days, loan(env.loanId)).reduce((s,d)=>s+d.it.amount,0));
    const gap = r2(need - env.bal);
    if(gap > 0) rows.push({env, need, gap});
  }
  rows.sort((a,b)=>{
    const da = unpaid(loan(a.env.loanId))[0]?.due || "9999", db = unpaid(loan(b.env.loanId))[0]?.due || "9999";
    return da<db?-1:1;
  });
  let left = pool, short = 0;
  for(const r of rows){ r.give = r2(Math.min(left, r.gap)); left = r2(left - r.give); short = r2(short + r.gap - r.give); }
  const orphanNeed = r2(S.loans.filter(L=>!envelopeFor(L.id))
    .reduce((s,L)=>s+dues(days,L).reduce((t,d)=>t+d.it.amount,0),0));
  return {rows, short, pool, orphanNeed, srcs};
}

// Puts a wallet section at position idx among its siblings (what dragging a row does).
function moveTo(id, idx){
  const a = acc(id); if(!a) return false;
  const sibs = kidsOf(a.parent), from = sibs.indexOf(a);
  if(from === idx || idx < 0 || idx >= sibs.length) return false;
  S.accounts.splice(S.accounts.indexOf(a), 1);
  const rest = sibs.filter(x => x !== a);
  const at = idx >= rest.length ? S.accounts.indexOf(rest[rest.length - 1]) + 1 : S.accounts.indexOf(rest[idx]);
  S.accounts.splice(at, 0, a);
  return true;
}
// Money moved between two of your own wallets: one change, both balances, nothing lost or made.
function transfer(fromId, toId, amt){
  const f = acc(fromId), t = acc(toId);
  if(!f || !t || f === t || !(amt > 0)) return false;
  f.bal = r2(f.bal - amt); t.bal = r2(t.bal + amt);
  return true;
}
// A top-up you made in your bank app: the envelope gains it and the sources lose it, in the
// order the funding plan draws on them. Never takes a source below zero; returns what moved.
function fundEnv(env, amt, srcs){
  let left = r2(amt);
  for(const s of srcs){
    if(s === env || left <= 0) continue;
    const take = r2(Math.min(left, Math.max(0, s.bal)));
    s.bal = r2(s.bal - take); left = r2(left - take);
  }
  const got = r2(amt - left);
  env.bal = r2(env.bal + got);
  return got;
}
// Money fields do sums: 1200+350, 3*450, 10000/3. Only digits, the four operators, brackets and
// a decimal point get through the filter, so the expression can be nothing else. null = not a number.
function calc(raw){
  // leading zeros go first: strict mode reads 0500 as a broken octal number
  const s = String(raw ?? "").replace(/[₱,\s]/g, "").replace(/[x×]/gi, "*").replace(/÷/g, "/").replace(/(^|[^\d.])0+(?=\d)/g, "$1");
  if(s === "") return "";
  if(!/^[\d.+\-*/()]+$/.test(s)) return null;
  try{ const v = Function(`"use strict";return (${s})`)(); return Number.isFinite(v) ? Math.round(v * 100) / 100 : null; }
  catch(e){ return null; }
}
