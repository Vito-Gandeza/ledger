"use strict";
// Part of Ledger. Loaded after app.js, before motion.js, as a plain classic script.
// The app's own versions of what the browser used to do for it: a confirm sheet instead of
// confirm(), a toast (with Undo) instead of alert() and silence, money fields that do sums,
// and a command palette (Ctrl/Cmd+K) that finds anything and goes there.

// ---------- toast ----------
const toastEl = document.createElement("div");
toastEl.className = "toast"; toastEl.setAttribute("role", "status"); toastEl.setAttribute("aria-live", "polite");
document.body.append(toastEl);
let toastT = 0;
function toast(text, opt = {}){
  const act = opt.action || (opt.undo ? {label:"Undo", run:() => { undo(); window.sfx?.play("remove"); }} : null);
  toastEl.innerHTML = `<span class="tt">${esc(text)}</span>${act ? `<button type="button" class="tundo">${esc(act.label)}</button>` : ""}`;
  toastEl.classList.toggle("bad", !!opt.bad);
  const u = toastEl.querySelector(".tundo");
  if(u) u.onclick = () => { hideToast(); act.run(); };
  // re-show from the start, so a second toast is noticed
  toastEl.classList.remove("show"); void toastEl.offsetWidth; toastEl.classList.add("show");
  clearTimeout(toastT); toastT = setTimeout(hideToast, opt.ms || (opt.undo ? 5500 : 4000));
}
window.toast = toast;
const hideToast = () => toastEl.classList.remove("show");
toastEl.addEventListener("pointerenter", () => clearTimeout(toastT));
toastEl.addEventListener("pointerleave", () => { toastT = setTimeout(hideToast, 2500); });
// Notices that used to stop everything with a browser alert now say their piece and get out of the way.
window.alert = msg => { toast(String(msg), {bad:true, ms:5000}); window.sfx?.play("warn", null, true); };

// Every change that is logged gets an Undo, but only when you just did it: not for sync or the allowance.
function toastLogged(t){
  if(!window.sfx?.fresh?.() || /^Synced /.test(t)) return;
  // the change is undoable once render() has pushed it onto the history
  requestAnimationFrame(() => toast(t, {undo:!$("#undoBtn")?.disabled}));
}

// ---------- confirm sheet ----------
const cfm = document.createElement("dialog");
cfm.id = "cfm"; cfm.className = "cfm";
document.body.append(cfm);
// Resolves true or false. danger paints the action red, as a delete should be.
function sheetConfirm(msg, ok = "OK", danger = true){
  return new Promise(res => {
    cfm.innerHTML = `<p class="cmsg">${esc(msg)}</p>
      <div class="cact"><button type="button" class="btn" data-v="0">Cancel</button>
      <button type="button" class="btn ${danger ? "danger" : "primary"}" data-v="1">${esc(ok)}</button></div>`;
    let v = false;
    cfm.querySelectorAll("[data-v]").forEach(b => b.onclick = () => { v = b.dataset.v === "1"; cfm.close(); });
    cfm.onclose = () => res(v);
    cfm.showModal(); window.sfx?.play("warn");
    cfm.querySelector('[data-v="0"]').focus();
  });
}

// ---------- money fields that do sums ----------
// calc() is in data.js.
const isSum = v => /\d\s*[-+*/x×÷]\s*[\d(]/.test(String(v).replace(/^-/, ""));
function calcCheck(inp){
  const v = calc(inp.value), out = inp.parentElement.querySelector(".calcout");
  inp.setCustomValidity(v === null ? "Enter a number, or a sum like 1200+350" : "");
  if(out) out.textContent = v !== null && v !== "" && isSum(inp.value) ? "= " + money(v) : "";
}
document.addEventListener("input", e => { if(e.target.matches?.("[data-calc]")) calcCheck(e.target); }, true);
document.addEventListener("change", e => {
  const t = e.target; if(!t.matches?.("[data-calc]")) return;
  const v = calc(t.value); if(v !== null){ t.value = v; calcCheck(t); }
}, true);
// Before a form's data is read, every sum in it becomes its answer.
const settleCalc = root => root.querySelectorAll("[data-calc]").forEach(i => { const v = calc(i.value); if(v !== null) i.value = v; });

// ---------- phone: sheets come up from the bottom and swipe away ----------
document.addEventListener("pointerdown", e => {
  const d = e.target.closest?.("dialog[open]");
  if(!d || !matchMedia("(max-width:767px)").matches || e.target.closest("input, select, textarea, button, label")) return;
  if(e.clientY - d.getBoundingClientRect().top > 56) return;       // only the top edge is the handle
  const y0 = e.clientY; let dy = 0;
  d.style.transition = "none";
  const mv = ev => { dy = Math.max(0, ev.clientY - y0); d.style.transform = `translateY(${dy}px)`; };
  const up = () => {
    removeEventListener("pointermove", mv); removeEventListener("pointerup", up); removeEventListener("pointercancel", up);
    d.style.transition = ""; d.style.transform = "";
    if(dy > 90) d.close("cancel");
  };
  addEventListener("pointermove", mv); addEventListener("pointerup", up); addEventListener("pointercancel", up);
});

// ---------- command palette ----------
const pal = document.createElement("dialog");
pal.id = "pal"; pal.className = "pal"; pal.setAttribute("aria-label", "Search");
pal.innerHTML = `<div class="palin"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/></svg>
  <input type="search" id="palQ" placeholder="Search wallets, loans, people, or do something…" autocomplete="off" spellcheck="false"
    role="combobox" aria-expanded="true" aria-controls="palList" aria-autocomplete="list"><kbd>esc</kbd></div>
  <div class="pallist" id="palList" role="listbox"></div>`;
document.body.append(pal);
const palQ = pal.querySelector("#palQ"), palList = pal.querySelector("#palList");
let palItems = [], palSel = 0;

// Everything the palette can reach. "sel" finds the thing on its tab so it can be shown.
function palIndex(){
  const out = [], kid = a => a.parent ? `in ${acc(a.parent)?.name || "a wallet"}` : "Wallet";
  for(const [k, v] of Object.entries(TABS)) out.push({g:"Go to", t:v, s:`Tab ${Object.keys(TABS).indexOf(k) + 1}`, run:() => { location.hash = "#/" + k; }});
  document.querySelectorAll("#newMenu [data-new]").forEach(b => out.push({g:"New", t:b.firstChild.textContent.trim(), s:b.querySelector("span")?.textContent || "", run:() => b.click()}));
  out.push({g:"Do", t:"Undo the last change", s:"Ctrl+Z", run:() => { if(!$("#undoBtn").disabled) undo(); }});
  out.push({g:"Do", t:window.sfx?.on ? "Turn sounds off" : "Turn sounds on", s:"", run:() => $("#soundBtn")?.click()});
  out.push({g:"Do", t:"Sync settings", s:"", run:() => $("#syncBtn")?.click()});
  out.push({g:"Do", t:"Keyboard shortcuts", s:"?", run:() => showKeys()});
  for(const a of S.accounts) out.push({g:"Wallets", t:a.name, s:kid(a), m:a.bal + S.accounts.filter(c => c.parent === a.id).reduce((s, c) => s + c.bal, 0), sel:`[data-edit-acc="${a.id}"]`});
  for(const L of S.loans){
    const left = r2(unpaid(L).reduce((s, i) => s + i.amount, 0));
    out.push({g:L.freq === "card" ? "Cards" : "Loans", t:L.label || L.provider, s:L.provider || "", m:left, sel:`[data-edit-card="${L.id}"], [data-edit-loan="${L.id}"], [data-edit-inst="${L.id}"]`});
  }
  for(const p of S.people || []) out.push({g:"People", t:p.name, s:"Person", sel:`[data-edit-person="${p.id}"]`});
  for(const o of S.owed || []) if(!o.settled) out.push({g:"Owed to you", t:o.note || person(o.personId)?.name || "Debt", s:person(o.personId)?.name || "", m:owedAmount(o), sel:`[data-edit-owed="${o.id}"]`});
  for(const b of S.buys || []) out.push({g:"Purchases", t:b.label, s:niceY(b.date), m:b.amount, sel:`[data-edit-buy="${b.id}"]`});
  for(const w of S.wish || []) out.push({g:"Wishes", t:w.name, s:"Wish", m:w.cost, sel:`[data-edit-wish="${w.id}"]`});
  return out;
}
// Subsequence match, scored so word starts and early hits rank first.
function palScore(q, s){
  s = s.toLowerCase(); let i = 0, sc = 0, last = -2;
  for(const ch of q){
    const j = s.indexOf(ch, i); if(j < 0) return -1;
    sc += (j === 0 || s[j - 1] === " " ? 6 : 1) + (j === last + 1 ? 3 : 0) - j * 0.02;
    last = j; i = j + 1;
  }
  return sc;
}
function palRender(){
  const q = palQ.value.trim().toLowerCase(), all = palIndex();
  const sum = calc(palQ.value);
  palItems = q ? all.map(x => ({x, sc:palScore(q, `${x.t} ${x.s} ${x.g}`)})).filter(r => r.sc >= 0).sort((a, b) => b.sc - a.sc).slice(0, 40).map(r => r.x)
               : all.filter(x => x.g === "Go to" || x.g === "New");
  if(sum !== null && sum !== "" && isSum(palQ.value)) palItems.unshift({g:"Calculator", t:"= " + money(sum), s:"Copy", run:() => navigator.clipboard?.writeText(String(sum)).then(() => toast(`Copied ${money(sum)}`))});
  palSel = Math.min(palSel, Math.max(0, palItems.length - 1));
  let g = "";
  palList.innerHTML = palItems.map((x, i) => `${x.g !== g ? `<div class="palg">${esc(g = x.g)}</div>` : ""}<div class="pali${i === palSel ? " on" : ""}" role="option" id="pal${i}" data-i="${i}" aria-selected="${i === palSel}">
      <span class="palt">${esc(x.t)}</span><span class="pals">${esc(x.s || "")}</span>${x.m != null && Number.isFinite(+x.m) ? `<b class="num">${money(r2(+x.m))}</b>` : ""}</div>`).join("")
    || `<div class="palnone">Nothing matches “${esc(palQ.value)}”.</div>`;
  palQ.setAttribute("aria-activedescendant", palItems.length ? "pal" + palSel : "");
}
function palGo(x){
  if(!x) return;
  pal.close();
  if(x.run) return x.run();
  const el = document.querySelector(x.sel); if(!el) return;
  const v = el.closest(".view")?.dataset.view; if(v && v !== document.body.dataset.tab) location.hash = "#/" + v;
  // folded away? open every fold around it, then bring it into view and point at it
  for(let d = el.closest("details"); d; d = d.parentElement?.closest("details")) d.open = true;
  setTimeout(() => {
    const row = el.closest(".row, .card, .acct, .loan, .lrow, li, tr") || el;
    row.scrollIntoView({block:"center", behavior:matchMedia("(prefers-reduced-motion:reduce)").matches ? "auto" : "smooth"});
    row.classList.remove("flash"); void row.offsetWidth; row.classList.add("flash");
    setTimeout(() => row.classList.remove("flash"), 1900);
  }, 120);
}
function openPal(){
  if(document.body.dataset.state !== "ready" || pal.open) return;
  palQ.value = ""; palSel = 0; palRender(); pal.showModal(); palQ.focus(); window.sfx?.play("open");
}
palQ.addEventListener("input", () => { palSel = 0; palRender(); });
palQ.addEventListener("keydown", e => {
  if(e.key === "ArrowDown" || e.key === "ArrowUp"){
    e.preventDefault(); if(!palItems.length) return;
    palSel = (palSel + (e.key === "ArrowDown" ? 1 : palItems.length - 1)) % palItems.length; palRender();
    pal.querySelector(".pali.on")?.scrollIntoView({block:"nearest"}); window.sfx?.play("tick");
  } else if(e.key === "Enter"){ e.preventDefault(); palGo(palItems[palSel]); }
});
palList.addEventListener("click", e => { const r = e.target.closest(".pali"); if(r) palGo(palItems[+r.dataset.i]); });
pal.addEventListener("click", e => { if(e.target === pal) pal.close(); });   // tap outside closes
addEventListener("keydown", e => {
  const k = e.key.toLowerCase();
  if((e.metaKey || e.ctrlKey) && k === "k"){ e.preventDefault(); pal.open ? pal.close() : openPal(); return; }
  if(k === "/" && !e.target.closest?.("input, textarea, select, [contenteditable]") && !document.querySelector("dialog[open]")){ e.preventDefault(); openPal(); }
});
$("#searchBtn")?.addEventListener("click", openPal);

// ---------- move money between your own wallets ----------
function askMove(fromId = "", toId = ""){
  if(S.accounts.length < 2) return alert("Add a second wallet or section first.");
  const opts = S.accounts.map(a => ({v:a.id, t:`${a.parent ? "   " : ""}${a.name} (${money(a.bal)})`}));
  const main = mainAcc()?.id || S.accounts[0].id;
  ask("Move money", Object.assign([
    {name:"from", label:"From", type:"select", value:fromId || main, options:opts},
    {name:"to", label:"To", type:"select", value:toId || S.accounts.find(a => a.id !== (fromId || main))?.id, options:opts},
    {name:"amt", label:"Amount", type:"number", required:1}],
    {hint:"For money you moved in your bank or e-wallet app: both balances change here at once."}),
    (v, d) => {
      if(v !== "ok") return;
      const amt = r2(d.amt);
      if(d.from === d.to) return alert("Pick two different wallets.");
      if(!transfer(d.from, d.to, amt)) return alert("Enter an amount above zero.");
      logIt(`Moved ${money(amt)} from ${acc(d.from).name} to ${acc(d.to).name}`); render();
    });
}
$("#moveMoney")?.addEventListener("click", () => askMove());

// "Moved" on a top-up in Fund the envelopes: the envelope gains it, Myself (then the main wallet) loses it.
document.body.addEventListener("click", e => {
  const one = e.target.closest("[data-fund]"), all = e.target.closest("[data-fund-all]");
  if(!one && !all) return;
  const {rows, srcs} = fundingPlan(horizon());
  const todo = one ? rows.filter(r => r.env.id === one.dataset.fund.split(":")[0]) : rows.filter(r => r.give > 0);
  let moved = 0;
  for(const r of todo) moved = r2(moved + fundEnv(r.env, r.give, srcs));
  if(!moved) return alert(`${srcs[0]?.name || "Your wallets"} has nothing left to move.`);
  logIt(todo.length === 1 ? `Moved ${money(moved)} into ${todo[0].env.name}` : `Topped up ${todo.length} envelopes with ${money(moved)}`);
  render();
});

// ---------- swipe a row: left does it (Paid, Settled, Moved), right edits ----------
const SW_DONE = "[data-mark-paid],[data-mark-card],[data-owed-settle],[data-fund],[data-unpay],[data-unpay-card],[data-owed-unsettle]";
const SW_EDIT = "[data-edit-inst],[data-edit-owed],[data-edit-acc],[data-edit-wish],[data-edit-buy],[data-edit-person],[data-edit-loan]";
let sw = null, swEatClick = 0;
const swLabel = b => b.matches("[data-mark-paid],[data-mark-card]") ? "Paid"
  : b.matches("[data-unpay],[data-unpay-card],[data-owed-unsettle]") ? "Undo"
  : (b.textContent.trim().split(/\s+/)[0] || "Done").replace(/^./, c => c.toUpperCase());
document.addEventListener("pointerdown", e => {
  if(e.pointerType === "mouse" || sw || e.target.closest("input, select, textarea, .grip, summary, .chartwrap, .camchartwrap")) return;
  const row = e.target.closest(".inst, .row, .move, .cyc"); if(!row) return;
  const L = row.querySelector(SW_DONE), R = row.querySelector(SW_EDIT);
  if(!L && !R) return;
  sw = {row, L, R, x0:e.clientX, y0:e.clientY, dx:0, on:false, armed:false, id:e.pointerId};
}, {passive:true});
addEventListener("pointermove", e => {
  if(!sw || e.pointerId !== sw.id) return;
  let dx = e.clientX - sw.x0; const dy = e.clientY - sw.y0, {row} = sw;
  if(!sw.on){
    if(Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx)){ sw = null; return; }   // a scroll, not a swipe
    if(Math.abs(dx) < 14) return;
    sw.on = true; row.classList.remove("swback"); row.classList.add("swiping");
  }
  if((dx < 0 && !sw.L) || (dx > 0 && !sw.R)) dx = 0;
  const W = row.offsetWidth, th = Math.min(120, W * 0.32);
  if(Math.abs(dx) > th) dx = Math.sign(dx) * (th + (Math.abs(dx) - th) * 0.35);  // rubber band past the line
  sw.dx = dx;
  row.style.setProperty("--dx", dx + "px"); row.style.setProperty("--w", Math.abs(dx) + "px");
  const b = dx < 0 ? sw.L : sw.R;
  row.dataset.sw = b ? (dx < 0 ? swLabel(b) : "Edit") : "";
  row.classList.toggle("swl", dx < 0); row.classList.toggle("swr", dx > 0);
  row.classList.toggle("undo", !!b && dx < 0 && swLabel(b) === "Undo");
  const armed = Math.abs(dx) >= th;
  if(armed !== sw.armed){ sw.armed = armed; row.classList.toggle("armed", armed); if(armed) window.sfx?.play("tick"); }
}, {passive:true});
function swEnd(e, cancel){
  if(!sw || e.pointerId !== sw.id) return;
  const {row, on, armed, dx, L, R} = sw; sw = null;
  if(!on) return;
  swEatClick = performance.now();
  row.classList.add("swback"); row.style.setProperty("--dx", "0px"); row.style.setProperty("--w", "0px");
  setTimeout(() => row.classList.remove("swiping", "swback", "swl", "swr", "armed", "undo"), 420);
  if(armed && !cancel) (dx < 0 ? L : R)?.click();
}
addEventListener("pointerup", e => swEnd(e, false));
addEventListener("pointercancel", e => swEnd(e, true));
// the tap that ends a swipe must not also press whatever was under the finger
addEventListener("click", e => { if(e.isTrusted && performance.now() - swEatClick < 350){ swEatClick = 0; e.stopPropagation(); e.preventDefault(); } }, true);

// ---------- drag a wallet section by its grip to reorder (or arrow keys on the grip) ----------
document.addEventListener("pointerdown", e => {
  const g = e.target.closest("[data-grip]"); if(!g || e.button) return;
  e.preventDefault();
  const rows = [...document.querySelectorAll(`[data-grip][data-par="${g.dataset.par}"]`)].map(x => x.closest(".row"));
  const me = g.closest(".row"), from = rows.indexOf(me);
  const box = rows.map(r => { const b = r.getBoundingClientRect(); return {top:b.top, h:b.height}; });
  const y0 = e.clientY, h = box[from].h;
  let to = from, moved = false;
  g.setPointerCapture(e.pointerId);
  const mv = ev => {
    const dy = ev.clientY - y0;
    if(!moved){ if(Math.abs(dy) < 4) return; moved = true; me.classList.add("dragging"); document.body.classList.add("dragmode"); rows.forEach(r => r !== me && r.classList.add("shift")); }
    const lo = box[0].top - box[from].top, hi = box[box.length - 1].top - box[from].top;
    const y = Math.max(lo - 12, Math.min(hi + 12, dy));
    me.style.transform = `translateY(${y}px)`;
    const mid = box[from].top + y + h / 2;
    let n = 0; rows.forEach((r, i) => { if(i !== from && box[i].top + box[i].h / 2 < mid) n++; });
    if(n !== to){ to = n; window.sfx?.play("tick"); }
    rows.forEach((r, i) => {
      if(i === from) return;
      r.style.transform = i > from && i <= to ? `translateY(${-h}px)` : i < from && i >= to ? `translateY(${h}px)` : "";
    });
  };
  const up = () => {
    g.removeEventListener("pointermove", mv); g.removeEventListener("pointerup", up); g.removeEventListener("pointercancel", up);
    document.body.classList.remove("dragmode");
    rows.forEach(r => { r.style.transform = ""; r.classList.remove("shift", "dragging"); });
    if(moved && to !== from && moveTo(g.dataset.grip, to)){ logIt(`Moved ${acc(g.dataset.grip).name} in the list`); render(); }
  };
  g.addEventListener("pointermove", mv); g.addEventListener("pointerup", up); g.addEventListener("pointercancel", up);
});
document.addEventListener("keydown", e => {
  const g = e.target.closest?.("[data-grip]"); if(!g || (e.key !== "ArrowUp" && e.key !== "ArrowDown")) return;
  e.preventDefault();
  const a = acc(g.dataset.grip), i = kidsOf(a.parent).indexOf(a);
  if(moveTo(a.id, i + (e.key === "ArrowUp" ? -1 : 1))){
    logIt(`Moved ${a.name} ${e.key === "ArrowUp" ? "up" : "down"}`); render();
    setTimeout(() => document.querySelector(`[data-grip="${a.id}"]`)?.focus(), 60);
  }
});

// ---------- every shortcut, on ? ----------
function showKeys(){
  const k = (keys, what) => `<span>${keys.map(x => `<kbd>${x}</kbd>`).join(" ")}</span><span>${what}</span>`;
  info("Keyboard shortcuts", `<div class="keys">
    ${k(["Ctrl K", "/"], "Search anything, or do something")}
    ${k(["1", "–", "6"], "Switch tabs")}
    ${k(["N"], "Start something new")}
    ${k(["Ctrl Z"], "Undo the last change")}
    ${k(["↑", "↓"], "On a section's grip: move it up or down")}
    ${k(["Esc"], "Close a sheet or the search")}
    ${k(["?"], "This list")}</div>
    <p class="sub" style="margin-bottom:16px">On a phone: swipe a payment left to mark it paid, right to edit it. Hold a section's grip to drag it. Swipe a sheet down to close it. Any money field takes a sum, like 1200+350.</p>`);
}
addEventListener("keydown", e => {
  if(e.key === "?" && !e.target.closest?.("input, textarea, select, [contenteditable]") && !document.querySelector("dialog[open]") && document.body.dataset.state === "ready"){ e.preventDefault(); showKeys(); }
});
