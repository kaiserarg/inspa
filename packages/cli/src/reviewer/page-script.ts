/**
 * Runs first in each page of a design in reviewer mode. None of it keeps the design in: that is server.ts.
 *
 * For the person's comfort:
 * - A link to another site does nothing: the frame may not go there, and would show the browser's error page.
 * - Chrome can start a page in a frame of another site before it has a size, and doesn't say when it gets one. A page
 *   that measures itself is told.
 *
 * For comments, whose pins are drawn by the reviewer's page, which can't look into this one: it asks what is at a point
 * and where the parts are that have a pin, and this answers (editor `reviewer/comments/pageTalk.ts` has the messages).
 * The design's own code could answer in its place. So an answer is checked there, only ever shown as text, and never a
 * reason to do anything. What people wrote is not told to the page.
 */
const COMFORT = `addEventListener("click",function(e){var a=e.target&&e.target.closest&&e.target.closest("a[href]");if(a&&/^https?:$/.test(a.protocol)&&a.origin!==location.origin)e.preventDefault()},true);if(!innerWidth)(function f(){innerWidth?dispatchEvent(new Event("resize")):requestAnimationFrame(f)})();`;

// String.raw, and no backslash before a quote: this is the script as the browser gets it.
const TALK = String.raw`(function(){
if(parent===self)return;
var NAME="inspa-review",parts=null,found={},last="",looked=0,loop=0;
function say(m){m.from=NAME;parent.postMessage(m,"*")}
function at(){
var p=new URLSearchParams(location.search).get("inspa-route")||location.pathname.replace(/^\/s\/[^\/]+\/app(?=\/|$)/,"");
p=p.split(/[?#]/)[0].replace(/(^|\/)index\.html$/,"$1").replace(/(.)\/$/,"$1")||"/";
return (p+(/^#!?\//.test(location.hash)?location.hash:"")).slice(0,500)}
function words(e){
var t=e.getAttribute("aria-label")||e.getAttribute("alt")||e.getAttribute("placeholder")||e.innerText||e.textContent||"";
return String(t).replace(/\s+/g," ").trim().slice(0,80).replace(/[\uD800-\uDBFF]$/,"").trim()}
function own(id){return /^[A-Za-z][\w-]{0,80}$/.test(id)}
function partOf(e){
var steps=[],n=e,id;
while(n&&n!==document.body){
if(own(n.id)&&document.getElementById(n.id)===n){id=n.id;break}
for(var k=1,s=n;s=s.previousElementSibling;)if(s.localName===n.localName)k++;
steps.unshift(n.localName+":"+k);n=n.parentElement}
if(!n||e===document.body)return null;
var p={steps:steps.join("/"),tag:e.localName,text:words(e)};if(id)p.id=id;return p}
function follow(p){
var n=p.id?document.getElementById(p.id):document.body;
String(p.steps).split("/").forEach(function(s){
if(!s||!n)return;var a=s.split(":"),k=+a[1],c=n.firstElementChild;
while(c&&!(c.localName===a[0]&&!--k))c=c.nextElementSibling;n=c});
return n&&n.localName===p.tag?n:null}
function find(p){
var n=follow(p);if(n&&(!p.text||words(n)===p.text))return n;
if(p.text&&p.text.length<80){
var all=document.getElementsByTagName(p.tag),same=[];
for(var i=0;i<all.length&&i<1500&&same.length<2;i++)if(words(all[i])===p.text)same.push(all[i]);
if(same.length===1)return same[0]}
return n}
function box(e){var r=e.getBoundingClientRect();function f(v){return Math.round(v*10)/10}return r.width||r.height?[f(r.left),f(r.top),f(r.width),f(r.height)]:null}
function look(now){
if(!parts){loop=0;return}loop=requestAnimationFrame(look);
var again=now-looked>500,spots={};if(again)looked=now;
parts.forEach(function(p){
var e=found[p.key];
if(!e||!e.isConnected)e=found[p.key]=again?find(p.part):null;
spots[p.key]=e?box(e):null});
var m={at:at(),spots:spots},s=JSON.stringify(m);if(s!==last){last=s;say(m)}}
function at0(x,y){var e=document.elementFromPoint(x,y);if(!e)return null;e=e.closest("svg")||e;return e.closest("button,a[href],[role=button],select")||e}
addEventListener("message",function(e){
var m=e.data;if(e.source!==parent||!m||m.to!==NAME)return;
e.stopImmediatePropagation();
if(m.ask==="track"){parts=m.parts;found={};last="";looked=-1e9;cancelAnimationFrame(loop);loop=requestAnimationFrame(look)}
else if(m.ask==="at"){var t=at0(m.x,m.y),p=t&&partOf(t);say({n:m.n,at:at(),part:p,box:p?box(t):null})}
else if(m.ask==="show"){var s=found[m.key];if(s)s.scrollIntoView({block:"center",inline:"nearest",behavior:"instant"})}
else if(m.ask==="scroll"){
for(var c=document.elementFromPoint(m.x,m.y);c;c=c.parentElement){
var o=getComputedStyle(c),d=c===document.scrollingElement,v=d||/auto|scroll/.test(o.overflowY),h=d||/auto|scroll/.test(o.overflowX),T=c.scrollTop,L=c.scrollLeft;
c.scrollBy({left:h?m.dx:0,top:v?m.dy:0,behavior:"instant"});if(c.scrollTop!==T||c.scrollLeft!==L)break}}
});
say({ready:1,at:at()});
})();`;

export const PAGE_SCRIPT = `<script data-inspa-review>${COMFORT}${TALK.replaceAll("\n", "")}</script>`;
