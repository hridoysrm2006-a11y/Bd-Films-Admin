import { initializeApp } from "https://www.gstatic.com/firebasejs/11.6.1/firebase-app.js";
import { getAuth, onAuthStateChanged, signInWithEmailAndPassword, signOut } from "https://www.gstatic.com/firebasejs/11.6.1/firebase-auth.js";
import { getFirestore, collection, doc, getDoc, getDocs, addDoc, setDoc, deleteDoc, query, orderBy, serverTimestamp } from "https://www.gstatic.com/firebasejs/11.6.1/firebase-firestore.js";
import { firebaseConfig } from "./firebase-config.js";
import { searchMovies, discoverMovies, movieDetails, movieToContent, imageUrl } from "./tmdb-api.js";

const $ = (s, root=document) => root.querySelector(s);
const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const validUrl = value => { try { return new URL(value).protocol === "https:"; } catch { return false; } };
const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);
let currentUser = null, route = "dashboard", contentCache = [], noticeCache = [], updateCache = null;
let tmdbResults=[], tmdbPage=1, tmdbMode="popular", bulkRows=[];
const titles = { dashboard:"Dashboard", content:"Movies / Series / Anime", import:"TMDb Search & Bulk Import", banners:"Popup & Facebook banners", update:"App update" };

function toast(message, error=false) {
  const node=document.createElement("div"); node.className="toast"+(error?" toast-error":""); node.textContent=message;
  $("#toasts").append(node); setTimeout(()=>node.remove(),3500);
}
function showAuth(show) { $("#authScreen").hidden=!show; $("#appShell").hidden=show; }
function requireConfig() {
  return !firebaseConfig.apiKey.startsWith("PASTE_") && !firebaseConfig.appId.startsWith("PASTE_");
}
function setMenu(open) { document.body.classList.toggle("nav",open); }
async function verifyAdmin(user) {
  const snap=await getDoc(doc(db,"admins",user.uid));
  return snap.exists() && snap.data().enabled === true;
}
async function loadData() {
  const c=await getDocs(query(collection(db,"content"),orderBy("createdAt","desc")));
  contentCache=c.docs.map(s=>({id:s.id,...s.data()}));
  let n=await getDoc(doc(db,"app_config","notices"));
  if(!n.exists()){
    await setDoc(doc(db,"app_config","notices"),{isPublished:true,notices:[],updatedAt:serverTimestamp()});
    n=await getDoc(doc(db,"app_config","notices"));
  }
  noticeCache=n.exists() ? (n.data().notices || []) : [];
  let u=await getDoc(doc(db,"app_config","update"));
  if(!u.exists()){
    await setDoc(doc(db,"app_config","update"),{isPublished:true,isEnabled:false,latestVersionCode:1,latestVersionName:"1.0",title:"Update Available",changelog:"",updateUrl:"",isForceUpdate:false,updatedAt:serverTimestamp()});
    u=await getDoc(doc(db,"app_config","update"));
  }
  updateCache=u.exists()?u.data():null;
}
function nav() {
  const next=location.hash.slice(1); route=titles[next]?next:"dashboard";
  $("#heading").textContent=titles[route]; setMenu(false); render();
}
function render() {
  if(!currentUser) return;
  $("#adminName").textContent=currentUser.email || "Admin";
  document.querySelectorAll("nav a").forEach(a=>a.classList.toggle("on",a.dataset.route===route));
  const view=$("#view");
  if(route==="dashboard") view.innerHTML=dashboardView();
  if(route==="content") view.innerHTML=contentView();
  if(route==="import") view.innerHTML=importView();
  if(route==="banners") view.innerHTML=bannersView();
  if(route==="update") view.innerHTML=updateView();
  window.lucide?.createIcons();
  if(route==="import" && !tmdbResults.length) loadTmdbResults();
}
function dashboardView() {
  const visible=contentCache.filter(x=>x.isVisible===true).length;
  const movies=contentCache.filter(x=>x.type==="movie").length;
  const series=contentCache.filter(x=>x.type==="series"||x.type==="anime").length;
  return `<div class="stats">
    <div class="stat"><b>${contentCache.length}</b>Total content</div>
    <div class="stat"><b>${visible}</b>Published titles</div>
    <div class="stat"><b>${movies}</b>Movies</div>
    <div class="stat"><b>${series}</b>Series & Anime</div>
    <div class="stat"><b>${noticeCache.length}</b>App banners / notices</div>
    <div class="stat"><b>${updateCache?.isEnabled?"ON":"OFF"}</b>App update</div>
  </div><div class="panel"><h2>Production database connected</h2><p class="muted">Changes saved here are written to Cloud Firestore. The Android app still needs its Firestore listener implementation and a successful build before end-to-end sync can be considered complete.</p><div class="actions"><a class="btn primary" href="#content">Manage content</a><a class="btn" href="#banners">Manage banners</a></div></div>`;
}
function contentView() {
  const rows=contentCache.map(x=>`<article class="item">
    <img src="${esc(x.posterUrl)}" alt="" onerror="this.style.display='none'">
    <div class="info"><h3>${esc(x.title)}</h3><span class="tag">${esc(x.type)}</span><span class="tag ${x.isVisible?"live":"inactive"}">${x.isVisible?"published":"hidden"}</span>
    <p class="muted">${esc(x.year)} · ${esc(x.genres)}</p><div class="actions">
    <button class="btn" data-edit-content="${esc(x.id)}">Edit</button><button class="btn" data-episodes="${esc(x.id)}">Seasons / Episodes</button><button class="btn danger" data-delete-content="${esc(x.id)}">Delete</button></div></div></article>`).join("");
  return `<div class="toolbar"><input id="contentSearch" type="search" placeholder="Search titles"><button class="btn primary" id="addContent">Add content</button></div><div id="contentList">${rows||'<div class="empty">No content yet. Add your first title.</div>'}</div>`;
}
function bannersView() {
  const cards=noticeCache.map((n,i)=>`<article class="item"><img src="${esc(n.imageUrl)}" alt="" onerror="this.style.display='none'"><div class="info"><h3>${esc(n.title)}</h3>
    <span class="tag">${n.isFacebookGroup?"Facebook":"Popup"}</span><span class="tag ${n.isEnabled?"live":"inactive"}">${n.isEnabled?"enabled":"disabled"}</span>
    <p class="muted">Frequency: ${esc(n.frequency)} · Priority: ${Number(n.priority)||0}</p>
    <div class="actions"><button class="btn" data-edit-notice="${i}">Edit</button><button class="btn danger" data-delete-notice="${i}">Delete</button></div></div></article>`).join("");
  return `<div class="toolbar"><button class="btn primary" id="addPopup">Add popup banner</button><button class="btn" id="addFacebook">Add Facebook banner</button></div>
    <p class="muted">These notices are saved in Firestore at app_config/notices and are intended for in-app display, not push notifications.</p><div id="noticeList">${cards||'<div class="empty">No banners configured.</div>'}</div>`;
}
function updateView() {
 const u=updateCache||{};
 return `<form id="updateForm" class="panel fields">
 ${field("Version name","latestVersionName",u.latestVersionName||"")}
 ${field("Version code","latestVersionCode",u.latestVersionCode||1,'type="number" min="1"')}
 ${field("Minimum supported version code","minVersionCode",u.minVersionCode||1,'type="number" min="1"')}
 ${field("APK download URL","updateUrl",u.updateUrl||"",'type="url" class="full"')}
 ${field("Update title","title",u.title||"Update Available",'class="full"')}
 ${area("What's new / Changelog","changelog",u.changelog||"")}
 ${check("Force update","isForceUpdate",!!u.isForceUpdate)}
 ${check("Enable this update","isEnabled",!!u.isEnabled)}
 <div class="actions full"><button class="btn primary">Save update configuration</button></div></form>`;
}
function field(label,name,value="",attrs="") { return `<label>${label}<input name="${name}" value="${esc(value)}" ${attrs}></label>`; }
function area(label,name,value="") { return `<label class="full">${label}<textarea name="${name}" rows="4">${esc(value)}</textarea></label>`; }
function check(label,name,on) { return `<label class="check"><input type="checkbox" name="${name}" ${on?"checked":""}>${label}</label>`; }
function openDialog(html) { const m=$("#modal"); m.innerHTML=html; m.showModal(); return m; }

function contentForm(item={}) {
 const isEdit=!!item.id;
 const m=openDialog(`<h2>${isEdit?"Edit":"Add"} content</h2><form id="contentForm" class="fields">
 ${field("Title","title",item.title||"",'required class="full"')}
 <label>Type<select name="type"><option value="movie" ${item.type==="movie"?"selected":""}>Movie</option><option value="series" ${item.type==="series"?"selected":""}>Series</option><option value="anime" ${item.type==="anime"?"selected":""}>Anime</option></select></label>
 ${field("Poster image URL","posterUrl",item.posterUrl||"",'type="url" required')}
 ${field("Banner image URL","bannerUrl",item.bannerUrl||"",'type="url"')}
 ${field("Year","year",item.year||"")}
 ${field("Rating","rating",item.rating||"")}
 ${field("Duration","duration",item.duration||"")}
 ${field("Genres (comma separated)","genres",item.genres||"")}
 ${field("Languages (comma separated)","languages",item.languages||"")}
 ${field("OTT platform","ottPlatform",item.ottPlatform||"")}
 ${field("Stream URL","streamUrl",item.streamUrl||"",'type="url"')}
 ${field("Download URL","downloadUrl",item.downloadUrl||"",'type="url"')}
 ${area("Description","description",item.description||"")}
 ${check("Pin this title","isPinned",!!item.isPinned)}
 ${check("Show in Recently Uploaded","isRecentlyUploaded",item.isRecentlyUploaded!==false)}
 ${check("Publish / visible in app","isVisible",item.isVisible!==false)}
 <div class="error full" id="contentError"></div><div class="actions full"><button class="btn primary">Save content</button><button type="button" class="btn" data-close>Cancel</button></div></form>`);
 m.querySelector("#contentForm").onsubmit=async e=>{
  e.preventDefault(); const f=e.currentTarget, d=Object.fromEntries(new FormData(f));
  for(const k of Object.keys(d)) if(typeof d[k]==="string") d[k]=d[k].trim();
  for(const k of ["isPinned","isRecentlyUploaded","isVisible"]) d[k]=f[k].checked;
  if(!d.title||!validUrl(d.posterUrl)){ $("#contentError",m).textContent="Enter a title and a valid HTTPS poster URL.";return; }
  if(d.bannerUrl&&!validUrl(d.bannerUrl)){ $("#contentError",m).textContent="Banner URL must use HTTPS.";return; }
  if(d.streamUrl&&!validUrl(d.streamUrl)){ $("#contentError",m).textContent="Stream URL must use HTTPS.";return; }
  if(d.downloadUrl&&!validUrl(d.downloadUrl)){ $("#contentError",m).textContent="Download URL must use HTTPS.";return; }
  try{
   const payload={...d,updatedAt:serverTimestamp()};
   if(isEdit) await setDoc(doc(db,"content",item.id),payload,{merge:true});
   else {payload.createdAt=serverTimestamp(); await addDoc(collection(db,"content"),payload);}
   m.close(); await refresh(); toast("Content saved to Firestore");
  }catch(err){ $("#contentError",m).textContent=err.message; }
 };
}
function episodeManager(contentId) {
 const item=contentCache.find(x=>x.id===contentId); if(!item)return;
 openDialog(`<h2>Seasons & episodes · ${esc(item.title)}</h2><div id="seasonEditor" class="fields">
 ${field("Season number","seasonNumber",1,'type="number" min="1"')}
 ${field("Season title","seasonTitle","Season 1")}
 <div class="actions full"><button class="btn primary" id="saveSeason">Save season</button></div></div>
 <hr><div id="seasonList" class="full">Loading seasons…</div><div class="actions"><button class="btn" data-close>Close</button></div>`);
 const m=$("#modal");
 async function loadSeasons(){
  const snap=await getDocs(collection(db,"content",contentId,"seasons"));
  const list= snap.docs.map(d=>({id:d.id,...d.data()}));
  $("#seasonList",m).innerHTML=list.map(s=>`<section class="panel"><h3>${esc(s.title||"Season "+s.seasonNumber)}</h3><div class="actions"><button class="btn" data-add-episode="${esc(s.id)}">Add episode</button></div><div id="episodes-${esc(s.id)}" class="episode-list">Loading episodes…</div></section>`).join("")||'<p class="muted">No seasons added.</p>';
  for(const s of list){
   const eps=await getDocs(collection(db,"content",contentId,"seasons",s.id,"episodes"));
   $("#episodes-"+CSS.escape(s.id),m).innerHTML=eps.docs.map(e=>{const x=e.data();return `<div class="episode-row">E${x.episodeNumber} · ${esc(x.title)} <button class="btn danger" data-delete-episode="${esc(s.id)}|${esc(e.id)}">Delete</button></div>`;}).join("")||'<p class="muted">No episodes.</p>';
  }
 }
 $("#saveSeason",m).onclick=async()=>{
  const f=$("#seasonEditor",m),n=Number(f.seasonNumber.value),title=f.seasonTitle.value.trim();
  if(!Number.isInteger(n)||n<1||!title)return toast("Enter a valid season number and title",true);
  await setDoc(doc(db,"content",contentId,"seasons",String(n)),{seasonNumber:n,title,updatedAt:serverTimestamp()},{merge:true}); await loadSeasons();toast("Season saved");
 };
 m.addEventListener("click",async e=>{
  const add=e.target.closest("[data-add-episode]"); if(add) episodeForm(contentId,add.dataset.addEpisode,loadSeasons);
  const del=e.target.closest("[data-delete-episode]"); if(del){const [sid,eid]=del.dataset.deleteEpisode.split("|");if(confirm("Delete this episode?")){await deleteDoc(doc(db,"content",contentId,"seasons",sid,"episodes",eid));await loadSeasons();}}
 });
 loadSeasons().catch(err=>toast(err.message,true));
}
function episodeForm(contentId,seasonId,onSaved) {
 const m=openDialog(`<h2>Add episode</h2><form id="episodeForm" class="fields">
 ${field("Episode number","episodeNumber",1,'type="number" min="1"')}
 ${field("Episode title","title","",'required')}
 ${field("Thumbnail URL","thumbnailUrl","",'type="url"')}
 ${field("Duration","duration","")}
 ${field("Stream URL","streamUrl","",'type="url" required class="full"')}
 ${field("Download URL","downloadUrl","",'type="url" class="full"')}
 ${area("Description","description","")}
 <div class="error full" id="episodeError"></div><div class="actions full"><button class="btn primary">Save episode</button></div></form>`);
 $("#episodeForm",m).onsubmit=async e=>{
  e.preventDefault();const f=e.currentTarget,d=Object.fromEntries(new FormData(f));d.episodeNumber=Number(d.episodeNumber);
  if(!Number.isInteger(d.episodeNumber)||d.episodeNumber<1||!d.title.trim()||!validUrl(d.streamUrl)){ $("#episodeError",m).textContent="Episode number, title and HTTPS stream URL are required.";return; }
  if(d.thumbnailUrl&&!validUrl(d.thumbnailUrl)||d.downloadUrl&&!validUrl(d.downloadUrl)){ $("#episodeError",m).textContent="Image and download URLs must use HTTPS.";return; }
  try{await addDoc(collection(db,"content",contentId,"seasons",seasonId,"episodes"),{...d,createdAt:serverTimestamp(),updatedAt:serverTimestamp()});m.close();await onSaved();toast("Episode saved");}
  catch(err){ $("#episodeError",m).textContent=err.message; }
 };
}
function noticeForm(index=null,type="popup") {
 const old=index===null?{}:noticeCache[index]; const fb=type==="facebook";
 const m=openDialog(`<h2>${old?"Edit":"Add"} ${fb?"Facebook":"popup"} banner</h2><form id="noticeForm" class="fields">
 ${field("Title","title",old.title||"",'required class="full"')}
 ${field("Image URL (HTTPS)","imageUrl",old.imageUrl||"",'type="url" class="full"')}
 ${field("Message","message",old.message||"",'class="full"')}
 ${field("Button text","buttonText",old.buttonText||"")}
 ${field("Action URL","actionUrl",old.actionUrl||"",'type="url"')}
 ${field("Priority","priority",old.priority??(fb?100:0),'type="number"')}
 <label>Frequency<select name="frequency">${["ONCE_PER_DAY","TWICE_PER_DAY","THREE_PER_DAY","FOUR_PER_DAY","EVERY_TIME"].map(x=>`<option ${(old.frequency||"ONCE_PER_DAY")===x?"selected":""}>${x}</option>`).join("")}</select></label>
 ${check("Enabled","isEnabled",old.isEnabled!==false)}
 <div class="error full" id="noticeError"></div><div class="actions full"><button class="btn primary">Save banner</button><button type="button" class="btn" data-close>Cancel</button></div></form>`);
 $("#noticeForm",m).onsubmit=async e=>{
  e.preventDefault();const f=e.currentTarget,d=Object.fromEntries(new FormData(f));d.priority=Number(d.priority)||0;d.isEnabled=f.isEnabled.checked;d.isFacebookGroup=fb;
  d.id=old.id||("notice_"+Date.now());
  if(!d.title.trim()||!validUrl(d.imageUrl)||d.actionUrl&&!validUrl(d.actionUrl)){ $("#noticeError",m).textContent="Title, HTTPS image URL and valid optional action URL are required.";return; }
  try{const next=[...noticeCache];if(index===null)next.push(d);else next[index]=d;await setDoc(doc(db,"app_config","notices"),{isPublished:true,notices:next,updatedAt:serverTimestamp()},{merge:true});m.close();await refresh();toast("Banner saved to Firestore");}
  catch(err){ $("#noticeError",m).textContent=err.message; }
 };
}

function importView() {
 return `<section class="panel import-panel">
  <h2>TMDb Movie Search</h2>
  <p class="muted">Search or browse TMDb movies. Select a title, add its M3U8 stream URL, then save directly to Firestore.</p>
  <div class="toolbar import-toolbar">
   <input id="tmdbSearch" type="search" placeholder="Search movie title…">
   <button class="btn primary" id="tmdbSearchBtn">Search</button>
   <select id="tmdbCategory"><option value="popular">Popular</option><option value="trending">Trending</option><option value="top_rated">Top Rated</option><option value="upcoming">Upcoming</option></select>
   <button class="btn" id="tmdbBrowseBtn">Browse</button>
  </div>
  <div id="tmdbStatus" class="muted">Loading popular movies…</div>
  <div id="tmdbGrid" class="tmdb-grid">${tmdbCards()}</div>
  <div class="actions"><button class="btn" id="tmdbPrev" ${tmdbPage<=1?"disabled":""}>Previous</button><span class="muted">Page ${tmdbPage}</span><button class="btn" id="tmdbNext">Next</button></div>
 </section>
 <section class="panel bulk-panel">
  <h2>Bulk Movie Import</h2>
  <p class="muted">One movie per line: <code>Movie title | https://video.example/movie.m3u8</code>. TMDb metadata and posters are matched automatically. Review before publishing.</p>
  <textarea id="bulkInput" rows="8" placeholder="Avengers Doomsday | https://example.com/avengers.m3u8&#10;The Raid | https://example.com/raid.m3u8"></textarea>
  <div class="actions"><button class="btn primary" id="bulkMatchBtn">Match & Preview</button><button class="btn" id="bulkClearBtn">Clear</button></div>
  <div id="bulkStatus" class="muted"></div><div id="bulkPreview"></div>
 </section>`;
}
function tmdbCards(){
 return tmdbResults.map(m=>`<article class="tmdb-card">
  <img src="${esc(imageUrl(m.poster_path))}" alt="" onerror="this.style.visibility='hidden'">
  <div class="tmdb-card-info"><b>${esc(m.title||m.original_title)}</b><small>${esc((m.release_date||"").slice(0,4))} · ★ ${Number(m.vote_average||0).toFixed(1)}</small>
  <button class="btn primary" data-tmdb-select="${esc(m.id)}">Select movie</button></div></article>`).join("") || '<div class="empty">No TMDb results.</div>';
}
async function loadTmdbResults(){
 const status=$("#tmdbStatus"); if(status) status.textContent="Loading TMDb…";
 try{
  const q=$("#tmdbSearch")?.value.trim();
  const data=q?await searchMovies(q,tmdbPage):await discoverMovies(tmdbMode,tmdbPage);
  tmdbResults=data.results||[];
  const grid=$("#tmdbGrid"); if(grid) grid.innerHTML=tmdbCards();
  if(status) status.textContent=(data.total_results||0)+" TMDb results · Page "+tmdbPage;
  const prev=$("#tmdbPrev"); if(prev) prev.disabled=tmdbPage<=1;
  const next=$("#tmdbNext"); if(next) next.disabled=tmdbPage>=(data.total_pages||1);
 }catch(err){if(status)status.textContent=err.message;toast(err.message,true);}
}
async function selectTmdbMovie(id){
 try{
  const m=await movieDetails(id), item=movieToContent(m);
  if(contentCache.some(x=>String(x.tmdbId||"")===String(m.id))){toast("This TMDb movie is already in Firestore.",true);return;}
  const modal=openDialog(`<h2>Add TMDb movie</h2><article class="item"><img src="${esc(item.posterUrl)}" alt=""><div class="info"><h3>${esc(item.title)}</h3><p class="muted">${esc(item.year)} · ★ ${esc(item.rating)}</p><p>${esc(item.description)}</p></div></article>
   <form id="tmdbAddForm" class="fields">
    ${field("M3U8 stream URL","streamUrl","","required type=\"url\" class=\"full\"")}
    ${field("Optional download URL","downloadUrl","","type=\"url\" class=\"full\"")}
    <div class="error full" id="tmdbAddError"></div><div class="actions full"><button class="btn primary">Add Movie to Firestore</button><button type="button" class="btn" data-close>Cancel</button></div>
   </form>`);
  $("#tmdbAddForm",modal).onsubmit=async e=>{
   e.preventDefault();const fd=new FormData(e.currentTarget),url=String(fd.get("streamUrl")||"").trim(),download=String(fd.get("downloadUrl")||"").trim();
   if(!validUrl(url)||download&&!validUrl(download)){ $("#tmdbAddError",modal).textContent="Enter valid HTTPS stream and optional download URLs.";return;}
   try{await addDoc(collection(db,"content"),{...item,streamUrl:url,downloadUrl:download,createdAt:serverTimestamp(),updatedAt:serverTimestamp()});modal.close();await refresh();toast("Movie added to Firestore");}
   catch(err){$("#tmdbAddError",modal).textContent=err.message;}
  };
 }catch(err){toast(err.message,true);}
}
function parseBulkRows(raw){
 return raw.split(/\r?\n/).map(line=>line.trim()).filter(Boolean).map((line,i)=>{
  const parts=line.split("|");return {line:i+1,title:(parts[0]||"").trim(),streamUrl:(parts.slice(1).join("|")||"").trim(),match:null,status:"pending"};
 });
}
async function matchBulkRows(){
 bulkRows=parseBulkRows($("#bulkInput")?.value||"");
 if(!bulkRows.length){toast("Paste at least one title and M3U8 URL.",true);return;}
 if(bulkRows.some(x=>!x.title||!validUrl(x.streamUrl))){toast("Every line must contain a title and valid HTTPS stream URL separated by |.",true);return;}
 const status=$("#bulkStatus");status.textContent="Matching "+bulkRows.length+" movies with TMDb…";
 for(let i=0;i<bulkRows.length;i++){
  const row=bulkRows[i];
  try{
   const data=await searchMovies(row.title,1), list=data.results||[];
   const norm=x=>String(x||"").toLowerCase().replace(/[^a-z0-9]+/g," ").trim();
   row.match=list.find(m=>norm(m.title)===norm(row.title))||list[0]||null;
   row.status=row.match?"matched":"not-found";
  }catch(e){row.status="error";row.error=e.message;}
  status.textContent="Matched "+(i+1)+" / "+bulkRows.length;
  renderBulkPreview();
 }
 status.textContent="Preview ready. Check each match before publishing.";
}
function renderBulkPreview(){
 const host=$("#bulkPreview");if(!host)return;
 host.innerHTML=`<div class="bulk-table-wrap"><table class="bulk-table"><thead><tr><th>Input title</th><th>TMDb match</th><th>Stream URL</th><th>Status</th></tr></thead><tbody>${bulkRows.map((r,i)=>`<tr><td>${esc(r.title)}</td><td>${r.match?`<img class="mini-poster" src="${esc(imageUrl(r.match.poster_path))}"><b>${esc(r.match.title)}</b><small>${esc((r.match.release_date||"").slice(0,4))}</small>`:"No match"}</td><td class="url-cell">${esc(r.streamUrl)}</td><td>${esc(r.status)}</td></tr>`).join("")}</tbody></table></div><div class="actions"><button class="btn primary" id="bulkPublishBtn" ${bulkRows.some(r=>!r.match)?"disabled":""}>Publish matched movies (${bulkRows.length})</button></div>`;
}
async function publishBulkMovies(){
 const btn=$("#bulkPublishBtn");if(btn)btn.disabled=true;
 let added=0,skipped=0,failed=0;
 const knownIds=new Set(contentCache.map(x=>String(x.tmdbId||"")).filter(Boolean));
 for(let i=0;i<bulkRows.length;i++){
  const r=bulkRows[i];
  try{
   if(knownIds.has(String(r.match.id))){skipped++;continue;}
   const details=await movieDetails(r.match.id),payload=movieToContent(details,r.streamUrl);
   await addDoc(collection(db,"content"),{...payload,createdAt:serverTimestamp(),updatedAt:serverTimestamp()});knownIds.add(String(r.match.id));added++;
  }catch(e){failed++;r.error=e.message;}
  if(btn)btn.textContent="Publishing… "+(i+1)+"/"+bulkRows.length;
 }
 await refresh();
 const status=$("#bulkStatus");if(status)status.textContent=`Finished: ${added} added · ${skipped} duplicates skipped · ${failed} failed.`;
 toast(`Bulk import complete: ${added} added, ${skipped} skipped, ${failed} failed.`,failed>0);
}

async function refresh(){await loadData();render();}
async function deleteContentTree(contentId){
 const seasons=await getDocs(collection(db,"content",contentId,"seasons"));
 for(const season of seasons.docs){
  const episodes=await getDocs(collection(db,"content",contentId,"seasons",season.id,"episodes"));
  for(const episode of episodes.docs) await deleteDoc(episode.ref);
  await deleteDoc(season.ref);
 }
 await deleteDoc(doc(db,"content",contentId));
}
$("#loginForm").addEventListener("submit",async e=>{
 e.preventDefault();$("#loginError").textContent="";
 if(!requireConfig()){ $("#loginError").textContent="Firebase Web config is missing. Complete firebase-config.js using FIREBASE_SETUP.md.";return; }
 const f=e.currentTarget;try{await signInWithEmailAndPassword(auth,f.email.value.trim(),f.password.value);}
 catch(err){$("#loginError").textContent=err.code==="auth/invalid-credential"?"Email or password is incorrect.":err.message;}
});
onAuthStateChanged(auth,async user=>{
 currentUser=user;
 if(!user){showAuth(true);return;}
 try{
  if(!requireConfig()) throw new Error("Firebase Web config is not set. Edit firebase-config.js.");
  if(!await verifyAdmin(user)){await signOut(auth);throw new Error("This account is not an enabled administrator. Ask the project owner to check admins/{UID}.");}
  await refresh();showAuth(false);nav();
 }catch(err){showAuth(true);$("#loginError").textContent=err.message;console.error(err);}
});
$("#logoutBtn").onclick=()=>signOut(auth).catch(e=>toast(e.message,true));
$("#menuBtn").onclick=()=>setMenu(!document.body.classList.contains("nav"));
$("#backdrop").onclick=()=>setMenu(false);
window.addEventListener("hashchange",nav);
document.addEventListener("click",async e=>{
 const t=e.target;
 if(t.matches("[data-close]")){$("#modal").close();return;}
 if(t.id==="addContent")contentForm();
 if(t.id==="tmdbSearchBtn"){tmdbPage=1;loadTmdbResults();}
 if(t.id==="tmdbBrowseBtn"){tmdbMode=$("#tmdbCategory").value;$("#tmdbSearch").value="";tmdbPage=1;loadTmdbResults();}
 if(t.id==="tmdbPrev"){tmdbPage=Math.max(1,tmdbPage-1);loadTmdbResults();}
 if(t.id==="tmdbNext"){tmdbPage++;loadTmdbResults();}
 if(t.matches("[data-tmdb-select]"))selectTmdbMovie(t.dataset.tmdbSelect);
 if(t.id==="bulkMatchBtn")matchBulkRows();
 if(t.id==="bulkClearBtn"){$("#bulkInput").value="";bulkRows=[];$("#bulkPreview").innerHTML="";$("#bulkStatus").textContent="";}
 if(t.id==="bulkPublishBtn")publishBulkMovies();
 if(t.matches("[data-edit-content]")){const x=contentCache.find(v=>v.id===t.dataset.editContent);if(x)contentForm(x);}
 if(t.matches("[data-episodes]"))episodeManager(t.dataset.episodes);
 if(t.matches("[data-delete-content]")){if(confirm("Permanently delete this title and all its seasons and episodes?")){await deleteContentTree(t.dataset.deleteContent);await refresh();toast("Title and episodes deleted");}}
 if(t.id==="addPopup")noticeForm(null,"popup");
 if(t.id==="addFacebook")noticeForm(null,"facebook");
 if(t.matches("[data-edit-notice]"))noticeForm(Number(t.dataset.editNotice),noticeCache[Number(t.dataset.editNotice)]?.isFacebookGroup?"facebook":"popup");
 if(t.matches("[data-delete-notice]")){const i=Number(t.dataset.deleteNotice);if(confirm("Delete this banner?")){const next=noticeCache.filter((_,j)=>j!==i);await setDoc(doc(db,"app_config","notices"),{isPublished:true,notices:next,updatedAt:serverTimestamp()},{merge:true});await refresh();toast("Banner deleted");}}
});
document.addEventListener("input",e=>{
 if(e.target.id==="contentSearch"){const q=e.target.value.toLowerCase();$("#contentList").innerHTML=contentCache.filter(x=>x.title?.toLowerCase().includes(q)).map(x=>`<article class="item"><img src="${esc(x.posterUrl)}" alt=""><div class="info"><h3>${esc(x.title)}</h3><span class="tag">${esc(x.type)}</span><div class="actions"><button class="btn" data-edit-content="${esc(x.id)}">Edit</button><button class="btn" data-episodes="${esc(x.id)}">Seasons / Episodes</button><button class="btn danger" data-delete-content="${esc(x.id)}">Delete</button></div></div></article>`).join("")||'<div class="empty">No matches.</div>';}
});
$("#view").addEventListener("submit",async e=>{
 if(e.target.id!=="updateForm")return;e.preventDefault();const f=e.target,d=Object.fromEntries(new FormData(f));
 d.latestVersionCode=Number(d.latestVersionCode);d.minVersionCode=Number(d.minVersionCode);d.isForceUpdate=f.isForceUpdate.checked;d.isEnabled=f.isEnabled.checked;
 if(!d.latestVersionName||!d.title||!Number.isInteger(d.latestVersionCode)||d.latestVersionCode<1||!Number.isInteger(d.minVersionCode)||d.minVersionCode<1||d.minVersionCode>d.latestVersionCode||d.isEnabled&&!validUrl(d.updateUrl)){toast("Check version fields and enter a valid HTTPS APK URL before enabling.",true);return;}
 try{await setDoc(doc(db,"app_config","update"),{...d,isPublished:true,updatedAt:serverTimestamp()},{merge:true});await refresh();toast("Update configuration saved");}catch(err){toast(err.message,true);}
});
if(!requireConfig()) $("#loginError").textContent="Setup required: add Firebase Web app values in firebase-config.js (see FIREBASE_SETUP.md).";
