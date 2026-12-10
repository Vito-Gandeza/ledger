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
