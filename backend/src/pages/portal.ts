/** Temporary hosted Portal UI (clock + family photo slideshow) shown by the bootstrap app until the full app is installed remotely. */
export const portalPage = () => `<!doctype html>
<html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Portal Home</title>
<style>
  html,body{margin:0;height:100%;background:#000;color:#f6efe4;font-family:Roboto,system-ui,sans-serif;overflow:hidden}
  .ph{position:absolute;top:0;left:0;width:100%;height:100%;object-fit:cover;opacity:0;transition:opacity 2s}
  .ph.on{opacity:1}
  #clock{position:absolute;left:5vw;top:5vh;font-size:22vh;font-weight:300;line-height:1;text-shadow:0 2px 18px rgba(0,0,0,.7)}
  #date{position:absolute;left:5.4vw;top:29vh;font-size:5vh;text-shadow:0 2px 12px rgba(0,0,0,.8)}
  #cap{position:absolute;left:0;right:0;bottom:0;padding:10vh 5vw 5vh;font-size:4.6vh;background:linear-gradient(transparent,rgba(0,0,0,.75))}
  #from{font-size:3.4vh;opacity:.8;margin-top:1vh}
</style></head><body>
<img class="ph" id="a"><img class="ph" id="b">
<div id="clock"></div><div id="date"></div><div id="cap"><div id="t"></div><div id="from"></div></div>
<script>
var info = {}; try { info = JSON.parse(window.PortalNative ? PortalNative.info() : "{}"); } catch (e) {}
var lang = (navigator.language || "fr").slice(0, 2);
function tick(){ var d = new Date();
  document.getElementById("clock").textContent = d.toLocaleTimeString(lang, {hour:"2-digit", minute:"2-digit"});
  document.getElementById("date").textContent = d.toLocaleDateString(lang, {weekday:"long", day:"numeric", month:"long"}); }
tick(); setInterval(tick, 5000);
var items = [], i = 0, front = "a";
function load(){
  var x = new XMLHttpRequest(); x.open("GET", "/api/device/feed?limit=300");
  x.setRequestHeader("Authorization", "Bearer " + (info.deviceToken || ""));
  x.onload = function(){ try { items = JSON.parse(x.responseText).items.filter(function(p){ return p.kind === "photo" && p.url; }); } catch (e) {} };
  x.send();
}
function next(){
  if (!items.length) return;
  var p = items[i++ % items.length], back = front === "a" ? "b" : "a", el = document.getElementById(back);
  el.onload = function(){ el.className = "ph on"; document.getElementById(front).className = "ph"; front = back;
    document.getElementById("t").textContent = p.caption || p.text || "";
    document.getElementById("from").textContent = p.sender ? "— " + p.sender : ""; };
  el.src = p.url;
}
load(); setInterval(load, 5 * 60000); setTimeout(next, 1500); setInterval(next, 12000);
</script></body></html>`;
