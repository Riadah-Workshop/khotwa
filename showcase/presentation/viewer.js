/* The presentation viewer of /presentation: shows one 1920 x 1080 slide at a time, scaled to the window. */
(function () {
"use strict";
var $ = function (s, r) { return (r || document).querySelector(s); };
var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
document.documentElement.classList.add("js");
var rtl = document.documentElement.dir === "rtl";
var slides = $$(".pvsl"), box = $("#pv-box"), stage = $("#pv-stage"), notesEl = $("#pv-notes"), noteText = $("#pv-notes p");
var prevB = $("#pv-prev"), nextB = $("#pv-next"), count = $("#pv-count"), jump = $("#pv-jump"), notesB = $("#pv-notesb"), fullB = $("#pv-full"), langA = $("#pv-lang");
var cur = 0, ids = slides.map(function (s) { return s.getAttribute("data-id"); });

function groups(sl) {
  var m = {};
  $$(".fragment", sl).forEach(function (e) { var k = Number(e.getAttribute("data-fragment-index") || 0); (m[k] = m[k] || []).push(e); });
  return Object.keys(m).map(Number).sort(function (a, b) { return a - b; }).map(function (k) { return m[k]; });
}
function setFrag(i, n) {
  groups(slides[i]).forEach(function (els, j) { els.forEach(function (e) { e.classList.toggle("visible", j < n); e.classList.toggle("current-fragment", j === n - 1); }); });
  slides[i]._n = n;
}
function note(i) { var a = $("section > aside", slides[i]); return a ? a.textContent.trim() : ""; }
function layout() {
  var open = !notesEl.hidden, h = window.innerHeight - 52 - (open ? notesEl.offsetHeight : 0), s = Math.min(window.innerWidth / 1920, h / 1080);
  if (!(s > 0)) return;
  box.style.width = Math.floor(1920 * s) + "px"; box.style.height = Math.floor(1080 * s) + "px";
  stage.style.transform = "scale(" + s + ")";
  $("#pv-view").style.bottom = open ? notesEl.offsetHeight + "px" : "0px";
}
function update() {
  count.textContent = (cur + 1) + " / " + slides.length;
  jump.value = ids[cur];
  prevB.disabled = cur === 0 && !(slides[cur]._n > 0);
  nextB.disabled = cur === slides.length - 1 && !(slides[cur]._n < groups(slides[cur]).length);
  noteText.textContent = note(cur);
  try { history.replaceState(null, "", "#" + ids[cur]); } catch (e) { /* ignore */ }
  if (langA) langA.setAttribute("href", langA.getAttribute("data-base") + "#" + ids[cur]);
  if (!notesEl.hidden) layout();
}
function show(i, end) {
  i = Math.max(0, Math.min(slides.length - 1, i));
  slides[cur].classList.remove("on");
  cur = i; slides[cur].classList.add("on");
  setFrag(cur, end ? groups(slides[cur]).length : 0);
  update();
}
function next() { var n = slides[cur]._n || 0; if (n < groups(slides[cur]).length) { setFrag(cur, n + 1); update(); } else if (cur < slides.length - 1) show(cur + 1); }
function prev() { var n = slides[cur]._n || 0; if (n > 0) { setFrag(cur, n - 1); update(); } else if (cur > 0) show(cur - 1, true); }
function fromHash() { var i = ids.indexOf(decodeURIComponent((location.hash || "").slice(1))); return i < 0 ? 0 : i; }
function toggleNotes() { notesEl.hidden = !notesEl.hidden; notesB.setAttribute("aria-pressed", String(!notesEl.hidden)); layout(); }
function toggleFull() {
  var d = document;
  try { if (d.fullscreenElement) d.exitFullscreen(); else d.documentElement.requestFullscreen(); } catch (e) { /* ignore */ }
}

prevB.addEventListener("click", prev); nextB.addEventListener("click", next);
jump.addEventListener("change", function () { show(ids.indexOf(jump.value)); jump.blur(); });
notesB.addEventListener("click", toggleNotes);
if (document.documentElement.requestFullscreen) fullB.addEventListener("click", toggleFull); else fullB.hidden = true;
document.addEventListener("keydown", function (e) {
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  var tag = e.target && e.target.tagName, k = e.key;
  if (tag === "SELECT" || tag === "INPUT" || tag === "TEXTAREA") return;
  if (k === "ArrowRight") { e.preventDefault(); if (rtl) prev(); else next(); }
  else if (k === "ArrowLeft") { e.preventDefault(); if (rtl) next(); else prev(); }
  else if (k === "PageDown" || (k === " " && tag !== "BUTTON" && tag !== "A")) { e.preventDefault(); next(); }
  else if (k === "PageUp") { e.preventDefault(); prev(); }
  else if (k === "Home") { e.preventDefault(); show(0); }
  else if (k === "End") { e.preventDefault(); show(slides.length - 1, true); }
  else if (k === "n" || k === "N") toggleNotes();
  else if ((k === "f" || k === "F") && document.documentElement.requestFullscreen) toggleFull();
});
var tx = null;
document.addEventListener("touchstart", function (e) { tx = e.touches.length === 1 ? e.touches[0].clientX : null; }, { passive: true });
document.addEventListener("touchend", function (e) {
  if (tx === null || !e.changedTouches.length) return;
  var dx = e.changedTouches[0].clientX - tx; tx = null;
  if (Math.abs(dx) < 60) return;
  if ((dx < 0) !== rtl) next(); else prev();
}, { passive: true });
window.addEventListener("resize", layout);
window.addEventListener("hashchange", function () { var i = fromHash(); if (i !== cur) show(i); });
window.addEventListener("beforeprint", function () { slides.forEach(function (s, i) { setFrag(i, groups(s).length); }); });

/* The icon and arrow elements the slides use. */
var P = __ICONS__;
var SH = { "arrow-right": "polygon(0 35%,60% 35%,60% 0,100% 50%,60% 100%,60% 65%,0 65%)", "arrow-left": "polygon(100% 35%,40% 35%,40% 0,0 50%,40% 100%,40% 65%,100% 65%)", "arrow-down": "polygon(35% 0,65% 0,65% 60%,100% 60%,50% 100%,0 60%,35% 60%)", "arrow-up": "polygon(35% 100%,65% 100%,65% 40%,100% 40%,50% 0,0 40%,35% 40%)" };
function def(n, c) { if (!customElements.get(n)) customElements.define(n, c); }
def("x-icon", class extends HTMLElement { connectedCallback() { var g = P[this.getAttribute("name")] || '<circle cx="12" cy="12" r="9"/>'; this.style.display = "inline-flex"; this.style.flex = "none"; this.innerHTML = '<svg viewBox="0 0 24 24" width="100%" height="100%" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + g + "</svg>"; } });
def("x-shape", class extends HTMLElement { connectedCallback() { this.style.display = "block"; var c = SH[this.getAttribute("kind")]; if (c) this.style.clipPath = c; } });

cur = fromHash(); slides[cur].classList.add("on"); setFrag(cur, 0);
layout(); update();
})();
