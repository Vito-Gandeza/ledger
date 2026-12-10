"use strict";
// Part of Ledger. Loaded last, after app.js, as a plain classic script.
// The feel of the app: sounds for the moments that matter, a staggered entrance when a tab opens,
// numbers that count to their new value, the sliding selection in the sidebar, and the Glance rail
// that uses the room a wide screen leaves on the right. Everything here is decoration: if any of it
// fails, the ledger itself still works.

const reduceMotion = () => matchMedia("(prefers-reduced-motion:reduce)").matches;

// ---------- sound ----------
// Synthesised with Web Audio, so there are no files to load. A sound only plays within a moment of
// something you did (a tap or a key), so syncing, the automatic allowance and the self-tests stay quiet.
const sfx = (() => {
  let ctx = null, master = null, gest = -1e9, last = {};
  let on = (() => { try{ return localStorage.getItem("sound") !== "off"; }catch(e){ return true; } })();
  const ensure = () => {
    if(!ctx){
      try{
        ctx = new (window.AudioContext || window.webkitAudioContext)();
        master = ctx.createGain(); master.gain.value = 0.9;
        const lp = ctx.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.value = 6500;
        master.connect(lp).connect(ctx.destination);
      }catch(e){ ctx = null; }
    }
    if(ctx && ctx.state === "suspended") ctx.resume();
    return ctx;
  };
  addEventListener("pointerdown", () => { gest = performance.now(); if(on) ensure(); }, true);
  // a drag can outlast the window, so letting go counts as a fresh touch too
  addEventListener("pointerup", () => { gest = performance.now(); }, true);
  addEventListener("keydown", () => { gest = performance.now(); }, true);
  const fresh = () => performance.now() - gest < 1500;
  function tone(f, at, dur, o = {}){
    const t0 = ctx.currentTime + at, osc = ctx.createOscillator(), g = ctx.createGain();
    osc.type = o.type || "sine"; osc.frequency.setValueAtTime(f, t0);
    if(o.to) osc.frequency.exponentialRampToValueAtTime(o.to, t0 + dur * 0.8);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(o.gain || 0.05, t0 + (o.attack || 0.005));
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(g).connect(master); osc.start(t0); osc.stop(t0 + dur + 0.03);
  }
  const SOUNDS = {
    tick:   () => tone(1750, 0, 0.035, {gain:0.03}),
    slide:  v => tone(1100 + 900 * Math.max(0, Math.min(1, v)), 0, 0.03, {gain:0.018}),
    nav:    () => { tone(1250, 0, 0.05, {gain:0.025}); tone(1680, 0.03, 0.06, {gain:0.02}); },
    tap:    () => tone(520, 0, 0.09, {to:820, gain:0.05}),
    on:     () => tone(820, 0, 0.08, {to:1230, type:"triangle", gain:0.045}),
    off:    () => tone(1230, 0, 0.08, {to:820, type:"triangle", gain:0.04}),
    open:   () => tone(660, 0, 0.12, {to:990, gain:0.035}),
    close:  () => tone(990, 0, 0.1, {to:660, gain:0.03}),
    // a soft two-note glass chime for something saved
    success:() => { tone(1318.5, 0, 0.22, {type:"triangle", gain:0.045}); tone(2637, 0, 0.12, {gain:0.012}); tone(1760, 0.075, 0.38, {type:"triangle", gain:0.05}); tone(3520, 0.075, 0.18, {gain:0.01}); },
    remove: () => { tone(740, 0, 0.12, {type:"triangle", gain:0.04}); tone(494, 0.07, 0.22, {type:"triangle", gain:0.04}); },
    warn:   () => { tone(330, 0, 0.11, {type:"square", gain:0.014}); tone(330, 0.14, 0.11, {type:"square", gain:0.014}); },
  };
  function play(name, arg, force){
    if(!on || !(force || fresh()) || !SOUNDS[name]) return;
    const now = performance.now(), gap = name === "slide" ? 35 : 70;
    if(now - (last[name] || 0) < gap) return;
    last[name] = now;
    // a light tap under the finger too, where the phone supports it (Android; iPhone browsers don't)
    const buzz = {nav:6, tap:8, on:6, success:[8, 50, 12], remove:14, warn:[18, 40, 18]}[name];
    if(buzz && navigator.vibrate && navigator.userActivation?.hasBeenActive !== false) try{ navigator.vibrate(buzz); }catch(e){}
    if(!ensure()) return;
    try{ SOUNDS[name](arg); }catch(e){}
  }
  return {
    play,
    get on(){ return on; },
    set(v){ on = !!v; try{ localStorage.setItem("sound", on ? "on" : "off"); }catch(e){} if(on){ ensure(); play("on", null, true); } },
    // called from logIt: every change that lands in the log is a change that matters
    log(t){ play(/^(Removed|Deleted|Erased|Unmarked)/i.test(t) ? "remove" : "success"); window.toastLogged?.(t); },
    fresh,
  };
})();
window.sfx = sfx;

// what makes which sound
document.addEventListener("change", e => {
  const t = e.target;
  if(t.type === "checkbox") sfx.play(t.checked ? "on" : "off");
  else if(t.type === "radio") sfx.play("tick");
}, true);
document.addEventListener("input", e => {
  const t = e.target;
  if(t.type === "range"){ const lo = +t.min || 0, hi = +t.max || 100; sfx.play("slide", (+t.value - lo) / ((hi - lo) || 1)); }
}, true);
document.addEventListener("click", e => {
  const b = e.target.closest("button, [role=button], summary"); if(!b || b.disabled) return;
  if(b.matches("summary")) sfx.play(b.parentElement.open ? "close" : "open");
  else if(b.matches(".btn.primary")) sfx.play("tap");
  else if(b.matches(".cmprow, .tchip, .wchip, .linkbtn, [data-day], .btn")) sfx.play("tick");
}, true);
// a dialog that asks before deleting: a warning tone as it opens
new MutationObserver(ms => {
  for(const m of ms) if(m.target.matches?.("dialog[open]") && m.attributeName === "open") sfx.play("open");
}).observe(document.body, {subtree:true, attributes:true, attributeFilter:["open"]});

const soundBtn = $("#soundBtn");
function paintSoundBtn(){
  if(!soundBtn) return;
  soundBtn.setAttribute("aria-pressed", String(sfx.on));
  soundBtn.title = soundBtn.ariaLabel = sfx.on ? "Sounds are on" : "Sounds are off";
  soundBtn.classList.toggle("muted", !sfx.on);
}
if(soundBtn){ soundBtn.onclick = () => { sfx.set(!sfx.on); paintSoundBtn(); }; paintSoundBtn(); }

// ---------- the entrance: a tab's sections rise in one after another ----------
let enterT = 0;
function motionEnter(){
  if(reduceMotion()) return;
  const v = document.querySelector(`.view[data-view="${document.body.dataset.tab}"]`); if(!v) return;
  const flat = el => [...el.children].flatMap(c => c.matches(".stack, .camwrap:not([hidden])") ? flat(c) : c.matches(".camwrap[hidden]") ? [] : [c]);
  flat(v).forEach((k, i) => k.style.setProperty("--i", Math.min(i, 9)));
  document.body.classList.remove("enter"); void document.body.offsetWidth;
  document.body.classList.add("enter");
  clearTimeout(enterT); enterT = setTimeout(() => document.body.classList.remove("enter"), 1400);
}

// ---------- the sidebar's selection slides to the tab you pick ----------
const tabsNav = $("#tabs"), ind = document.createElement("span");
ind.className = "ind"; ind.setAttribute("aria-hidden", "true");
if(tabsNav) tabsNav.prepend(ind);
function moveInd(){
  const a = tabsNav && tabsNav.querySelector("a[aria-current]"); if(!a) return;
  // the first placement jumps straight there; after that it slides
  if(!ind.dataset.ready){ ind.style.transition = "none"; ind.dataset.ready = "1"; requestAnimationFrame(() => requestAnimationFrame(() => { ind.style.transition = ""; })); }
  ind.style.transform = `translateY(${a.offsetTop}px)`; ind.style.height = a.offsetHeight + "px";
}

// tab changes: sound, entrance, selection, date line
const _setTab = setTab;
setTab = function(t){
  const before = document.body.dataset.tab;
  _setTab(t);
  if(document.body.dataset.tab !== before){ sfx.play("nav"); motionEnter(); }
  moveInd(); renderGlance();
};
addEventListener("resize", moveInd);
const dateLine = $("#tabDate");
if(dateLine) dateLine.textContent = new Date().toLocaleDateString("en-PH", {weekday:"long", month:"long", day:"numeric"});

// ---------- numbers that count to their new value ----------
const numMem = new Map();
function countUp(els, prefix){
  if(reduceMotion()) return;
  els.forEach((el, i) => {
    const node = el.firstChild; if(!node || node.nodeType !== 3) return;
    const m = node.data.match(/(-|−)?₱([\d,]+(?:\.\d+)?)/); if(!m) return;
    const to = (m[1] ? -1 : 1) * parseFloat(m[2].replace(/,/g, "")), dec = (m[2].split(".")[1] || "").length;
    const key = prefix + i, from = numMem.get(key); numMem.set(key, to);
    if(from == null || from === to) return;
    const tpl = node.data, fmt = x => (x < 0 ? "-" : "") + "₱" + Math.abs(x).toLocaleString("en-PH", {minimumFractionDigits:dec, maximumFractionDigits:dec});
    const t0 = performance.now(), dur = 700;
    const step = t => {
      if(!node.isConnected) return;
      const k = Math.min(1, (t - t0) / dur), e = 1 - Math.pow(1 - k, 4);
      node.data = tpl.replace(m[0], fmt(from + (to - from) * e));
      if(k < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  });
}
if(typeof renderCash === "function"){
  const _rc = renderCash;
  renderCash = function(){
    _rc.apply(this, arguments);
    countUp([...document.querySelectorAll("#cashVerdict .vfig b")], "v");
    countUp([...document.querySelectorAll("#cashWeeks .safesum > div > b")], "s");
  };
}

// ---------- Glance: the room on the right of a wide screen, at a glance from every tab ----------
const glance = $("#glance");
function renderGlance(){
  if(!glance || document.body.dataset.state !== "ready" || !matchMedia("(min-width:1500px)").matches) return;
  const safe = Number($("#safe")?.dataset.v || 0);
  const A = S.allowance, nextA = A ? addDays(today(), (A.weekday - new Date(today() + "T00:00:00").getDay() + 7) % 7 || 7) : "";
  // what is due next, across every loan and card
  const dues = [];
  for(const L of S.loans) for(const it of unpaid(L)) dues.push({L, it, d:daysTo(it.due)});
  dues.sort((a, b) => a.d - b.d);
  const soon = dues.slice(0, 6), week = dues.filter(x => x.d <= 7), weekSum = r2(week.reduce((s, x) => s + x.it.amount, 0));
  const dayBox = d => { const dt = new Date(d + "T00:00:00"); return `<span class="gdate"><small>${dt.toLocaleDateString("en-PH", {month:"short"})}</small><b class="num">${dt.getDate()}</b></span>`; };
  const when = d => d < 0 ? `<span class="bad">${-d} day${d < -1 ? "s" : ""} overdue</span>` : d === 0 ? "today" : d === 1 ? "tomorrow" : `in ${d} days`;
  // wallets: top-level ones with what their sections hold
  const tops = S.accounts.filter(a => !a.parent).map(a => ({a, bal:r2(a.bal + S.accounts.filter(c => c.parent === a.id).reduce((s, c) => s + c.bal, 0))})).filter(x => x.bal !== 0);
  const total = r2(tops.reduce((s, x) => s + x.bal, 0)), maxB = Math.max(1, ...tops.map(x => Math.abs(x.bal)));
  const W = typeof owedToMeRaw === "function" ? owedToMeRaw() : 0;
  // the camera plan, when someone is paying their share on a date
  let cam = "";
  const c = S.cash || {};
  if(c.help && c.help.on && c.help.date){
    const d = daysTo(c.help.date), price = +c.target || 0, part = price - Math.round(price * (c.help.pct || 0) / 100 / 100) * 100;
    const pct = Math.max(0, Math.min(1, 1 - d / 30)), R = 26, C = 2 * Math.PI * R;
    cam = `<a class="gcard gcam" href="#/camera"><div class="geyebrow">Camera</div>
      <div class="gcamrow"><svg viewBox="0 0 64 64" class="gring" aria-hidden="true"><circle cx="32" cy="32" r="${R}" class="trk"/><circle cx="32" cy="32" r="${R}" class="val" style="stroke-dasharray:${(C * pct).toFixed(1)} ${C.toFixed(1)}"/></svg>
        <div><b class="gbig num">${d > 0 ? d : 0}<small> day${d === 1 ? "" : "s"}</small></b><span class="sub">until ${esc(c.help.who || "Dad")}'s money, ${nice(c.help.date)}</span></div></div>
      <span class="sub">${esc(c.item || "Camera")} · your part <b class="num">${money(part)}</b></span></a>`;
  }
  glance.innerHTML = `
    <a class="gcard ghero" href="#/today"><div class="geyebrow">Safe to spend</div>
      <b class="gbig num ${safe < 0 ? "bad" : "ok"}">${money(safe)}</b>
      <span class="sub">until your allowance${nextA ? ` on ${new Date(nextA + "T00:00:00").toLocaleDateString("en-PH", {weekday:"long"})}` : ""}</span></a>
    <div class="gcard"><div class="ghead"><span class="geyebrow">Next up</span><span class="sub">${week.length ? `${money(weekSum)} this week` : "nothing this week"}</span></div>
      ${soon.length ? soon.map(x => `<a class="gdue ${x.d < 0 ? "late" : ""}" href="#/${x.L.freq === "card" ? "cards" : "loans"}">${dayBox(x.it.due)}
        <span class="gdt"><b>${esc(x.L.label || x.L.provider || "Payment")}</b><span class="sub">${esc(x.L.provider || "")}${x.L.provider ? " · " : ""}${when(x.d)}</span></span>
        <b class="num gamt">${money(x.it.amount)}</b></a>`).join("") : `<div class="sub">Nothing is scheduled.</div>`}</div>
    ${cam}
    <div class="gcard"><div class="ghead"><span class="geyebrow">Wallets</span><b class="num">${money(total)}</b></div>
      ${tops.map(x => `<a class="gwal" href="#/wallets"><span class="gwn">${esc(x.a.name)}</span><b class="num">${money(x.bal)}</b>
        <span class="gwbar"><i style="width:${(Math.abs(x.bal) / maxB * 100).toFixed(1)}%;${x.a.brand ? `background:${esc(x.a.brand)}` : ""}"></i></span></a>`).join("")}
      ${W > 0 ? `<a class="gwal" href="#/people"><span class="gwn">Owed to you</span><b class="num ok">${money(W)}</b></a>` : ""}</div>`;
}
window.renderGlance = renderGlance;
matchMedia("(min-width:1500px)").addEventListener?.("change", renderGlance);

// first paint
requestAnimationFrame(() => { moveInd(); renderGlance(); motionEnter(); });
// the first paint can land before this file loads (or before synced data arrives): catch up shortly after
addEventListener("load", () => setTimeout(() => { renderGlance(); moveInd(); }, 300));
setTimeout(renderGlance, 1500);

// ---------- the showcase layer: rings, the wallet shelf, tilt, confetti ----------
// Activity rings in the hero, like the Watch's: each closes as that part of your week is done.
//   outer: the envelopes funded for the window · middle: safe to spend against the allowance ·
//   inner: how much of every instalment loan is paid off.
function ringData(){
  const days = typeof horizon === "function" ? horizon() : 14;
  const need = r2(dues(days).reduce((s, d) => s + d.it.amount, 0));
  const gap = r2(fundingPlan(days).rows.reduce((s, r) => s + r.gap, 0));
  const safe = Number($("#safe")?.dataset.v || 0), allow = S.allowance?.amount || 0;
  let paid = 0, all = 0;
  for(const L of S.loans) if(!isCard(L)) for(const i of L.items || []){ const v = i.amount + (i.partPaid || 0); all += v; if(i.paid) paid += v; else paid += i.partPaid || 0; }
  const clamp = x => Math.max(0, Math.min(1, x));
  return [
    {k:"fund", c:"#0a84ff", label:"Envelopes funded", p:need ? clamp((need - gap) / need) : 1, v:need ? `${money(r2(need - gap))} of ${money(need)}` : "nothing due"},
    {k:"safe", c:"#30d158", label:"Safe to spend", p:allow ? clamp(safe / allow) : safe > 0 ? 1 : 0, v:allow ? `${money(safe)} of ${money(allow)}` : money(safe)},
    {k:"debt", c:"#ff375f", label:"Debt paid off", p:all ? clamp(paid / all) : 1, v:all ? `${Math.round(paid / all * 100)}% of ${money(r2(all))}` : "no loans"},
  ];
}
function renderRings(){
  const box = $("#rings"); if(!box) return;
  const d = ringData(), R = [44, 32, 20];
  if(!box.firstChild){
    box.innerHTML = `<svg viewBox="0 0 100 100" class="rsvg" aria-hidden="true">${d.map((x, i) => `
      <circle cx="50" cy="50" r="${R[i]}" pathLength="100" class="rtrk" style="stroke:${x.c}"/>
      <circle cx="50" cy="50" r="${R[i]}" pathLength="100" class="rval" data-k="${x.k}" style="stroke:${x.c}; stroke-dasharray:0 100"/>`).join("")}</svg>
      <div class="rleg">${d.map(x => `<div class="rrow" data-k="${x.k}"><i style="background:${x.c}"></i><span class="rl">${x.label}</span><b class="num rv"></b></div>`).join("")}</div>`;
  }
  // closes from wherever it was, so a change you make visibly tightens or opens a ring
  requestAnimationFrame(() => d.forEach(x => {
    box.querySelector(`.rval[data-k="${x.k}"]`).style.strokeDasharray = `${(x.p * 100).toFixed(2)} 100`;
    box.querySelector(`.rrow[data-k="${x.k}"] .rv`).textContent = x.v;
  }));
  box.setAttribute("aria-label", d.map(x => `${x.label}: ${x.v}`).join(". "));
  // the hero's light follows how the week looks
  const safe = Number($("#safe")?.dataset.v || 0);
  $(".hero")?.style.setProperty("--mood", safe < 0 ? "var(--bad)" : d[0].p < 1 ? "var(--warn)" : "var(--good)");
}

// The wallet shelf: every top-level wallet as a card, like the Wallet app's stack.
function renderShelf(){
  const box = $("#shelf"); if(!box) return;
  const tops = S.accounts.filter(a => !a.parent);
  const total = r2(tops.reduce((s, a) => s + groupTotal(a), 0));
  const t = $("#shelfTotal"); if(t) t.innerHTML = `All together <b class="num">${money(total)}</b>`;
  const KIND = {gotyme:"Bank", gcash:"E-wallet", cash:"Cash"};
  box.innerHTML = tops.map((a, k) => {
    const kids = kidsOf(a.id).length, g = groupTotal(a);
    return `<button type="button" class="wcard tilt" data-shelf="${a.id}" style="--b:${brandOf(a)}; --k:${k}" aria-label="${esc(a.name)}, ${money(g)}">
      <span class="wtop"><span class="wname">${esc(a.name)}</span>${a.logo ? `<img class="wlogo" src="${esc(a.logo)}" alt="">` : `<span class="wkind">${KIND[a.kind] || "Wallet"}</span>`}</span>
      <span class="wemv" aria-hidden="true"></span>
      <span class="wbot"><span><span class="wlab">${kids ? "Wallet and sections" : "Balance"}</span><b class="wbal num">${money(g)}</b></span>
        <span class="wsub">${kids ? plural(kids, "section") : ""}</span></span>
    </button>`;
  }).join("");
}
document.addEventListener("click", e => {
  const c = e.target.closest("[data-shelf]"); if(!c) return;
  const row = document.querySelector(`[data-edit-acc="${c.dataset.shelf}"]`)?.closest(".row"); if(!row) return;
  row.scrollIntoView({block:"center", behavior:reduceMotion() ? "auto" : "smooth"});
  row.classList.remove("flash"); void row.offsetWidth; row.classList.add("flash");
});

// Tilt: a card leans toward the pointer and a sheen follows it, like light on plastic.
if(matchMedia("(hover:hover) and (pointer:fine)").matches && !reduceMotion()){
  document.addEventListener("pointermove", e => {
    const el = e.target.closest?.(".tilt, .ccband"); if(!el) return;
    const b = el.getBoundingClientRect(), x = (e.clientX - b.left) / b.width, y = (e.clientY - b.top) / b.height;
    el.style.setProperty("--mx", (x * 100).toFixed(1) + "%"); el.style.setProperty("--my", (y * 100).toFixed(1) + "%");
    if(el.classList.contains("tilt")){ el.style.setProperty("--ry", ((x - .5) * 14).toFixed(2) + "deg"); el.style.setProperty("--rx", ((.5 - y) * 12).toFixed(2) + "deg"); }
  }, {passive:true});
  document.addEventListener("pointerout", e => {
    const el = e.target.closest?.(".tilt"); if(!el || el.contains(e.relatedTarget)) return;
    el.style.setProperty("--rx", "0deg"); el.style.setProperty("--ry", "0deg");
  }, {passive:true});
}

// Confetti, for the moment a loan is paid off. Drawn on one canvas for under two seconds.
function confetti(colors){
  if(reduceMotion()) return;
  const cv = document.createElement("canvas"), dpr = Math.min(2, devicePixelRatio || 1);
  cv.className = "confetti"; cv.width = innerWidth * dpr; cv.height = innerHeight * dpr;
  document.body.append(cv);
  const g = cv.getContext("2d"); g.scale(dpr, dpr);
  const ps = Array.from({length:140}, (_, i) => ({
    x:innerWidth / 2 + (Math.random() - .5) * 120, y:innerHeight * .35,
    vx:(Math.random() - .5) * 14, vy:-Math.random() * 13 - 5, r:Math.random() * Math.PI, vr:(Math.random() - .5) * .4,
    w:6 + Math.random() * 6, h:3 + Math.random() * 4, c:colors[i % colors.length]}));
  const t0 = performance.now();
  const step = t => {
    const k = (t - t0) / 1900; g.clearRect(0, 0, innerWidth, innerHeight);
    for(const p of ps){
      p.vy += .38; p.vx *= .985; p.x += p.vx; p.y += p.vy; p.r += p.vr;
      g.save(); g.globalAlpha = Math.max(0, 1 - k * k); g.translate(p.x, p.y); g.rotate(p.r);
      g.fillStyle = p.c; g.fillRect(-p.w / 2, -p.h / 2, p.w, p.h * Math.abs(Math.cos(p.r * 2))); g.restore();
    }
    if(k < 1) requestAnimationFrame(step); else cv.remove();
  };
  requestAnimationFrame(step);
}
let paidOff = null;
function watchPayoffs(){
  const now = new Set(S.loans.filter(L => !isCard(L) && (L.items || []).length && !unpaid(L).length).map(L => L.id));
  if(paidOff && sfx.fresh()){
    const fresh = S.loans.filter(L => now.has(L.id) && !paidOff.has(L.id));
    if(fresh.length){
      confetti(["#0a84ff", "#30d158", "#ff375f", "#ffd60a", "#bf5af2", ...fresh.map(brandOf)]);
      const debtFree = !S.loans.some(L => !isCard(L) && unpaid(L).length);
      setTimeout(() => window.toast?.(debtFree ? "That was the last one. You're free of instalment debt." : `${fresh[0].label || fresh[0].provider} is paid off.`, {undo:true, ms:6000}), 250);
    }
  }
  paidOff = now;
}

window.renderShow = function(){
  if(document.body.dataset.state !== "ready") return;
  try{ renderRings(); renderShelf(); watchPayoffs(); }catch(e){ console.warn(e); }
};
requestAnimationFrame(() => window.renderShow());
